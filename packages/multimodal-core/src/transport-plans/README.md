# 运输计划、货物位置与分段委托

本模块承担MM06。入口为[service.ts](service.ts)，[plans.ts](plans.ts)管理计划版本及单证草稿，[cargo.ts](cargo.ts)管理合同余量、真实首接、同节点拆合、出库预留和隔离，[commissions.ts](commissions.ts)管理自营与双边外委。[mysql.ts](mysql.ts)参加原SQL事务，业务修订保存到当前索引和不可变历史，原收据仍只写`multimodal_operations`。[HTTP定义](http.ts)和[后台工作台](../../admin/transport-plans/index.tsx)是直接消费者。

## 业务边界

- 运输主合同直接消费MM05原订单、接受报价、当前客户与真实签署／收款门槛。企业不是租户；独立服务不生成运输计划。修改客户地点或交货承诺须先完成原合同变更，不能用计划编辑覆盖。
- 计划有连续版本、稳定段和有向批次流。每个下游批次保存来自前序批次的逐货物行数量，前序转出与下游转入分别守恒。100吨公铁公可表达5个20吨首发批次、1个100吨铁路批次、40／30／30吨末端批次，仍是一个100吨合同、三个段；计划本身不创建9张运单。不同货物行和单位不直接相加，路径不能成环，时间与节点版本须衔接。
- 保存草稿不占资源或实物。确认计划要求原合同生效、当前节点及经营资格，并参加原业务事件。替换已有计划须MM07真实执行观察；已执行段、已发委托、预留和其来源批次不可覆盖。缺观察不假定未执行。
- 首接用真实计量凭证保存不可变移动，受合同尚未首接余量限制；重量单位须匹配原净重，毛皮净重独立于合同申报和计费快照。同一计量来源／凭证／货物行不能重复首接。同节点拆合保留逐来源数量，不改变累计首接。
- 货物位置互斥：节点、运单保管、交付、退回、损失。当前已实现首接与节点拆合写入；MM07/08/09的装载、发运、到达、双边交接、逆向及确认损失仍须由后续真实参与者接入，不能由通用移动HTTP伪造。节点可用量等于实存减有效预留减冻结；冻结前须显式解除重叠计划预留，已转运单部分必须经原运单处置。
- 账投影分别显示合同、首接、未接、在库、保管、净交付、退回及损失。合同100吨只实收50吨时仍有50吨未接。`quantitySettled`只表示数量位置是否已处置，不能充当整单履约、异常或财务完成。
- 自营段不建立对自己的采购应付。外委引用MM02原合作方和真实企业关联，采购价格沿MM16 `calculateIn`。发出后由受托企业独立接受／拒绝／建议变更。平台内不允许整单方代接受；未入驻方必须登记真实外部签署人与时间，保持`not_connected`，不伪造平台双签。取消已接受委托先核原运单执行／预留，再取得相应双方确认。
- 受托列表与详情只投影本份双边服务、数量、约定价格、时限和责任，不暴露客户报价、其他段利润或采购规则内部配置；取消后保留合法历史读权，不继续授予新执行权。MM07仍需在每次执行时重新核原委托状态。
- 联运单证只形成草稿，关联已确认计划和实际首接证据。尚未收货时实收列表为空，不能用合同总量冒充已收；正式签发和原始承运单证关联留后续履约接续。

## 中心接线

`MultimodalTransportPlansService(execution, dependencies, clock?)`沿`PlansExecution.run`：请求是`Omit<ExecutionRequest,'permission'> & {permission: PlanPermission}`，工作回调接`PlansStore`和`PlansAccess`。前者扩展当前原`OrdersStore`并增加`transportPlans`，后者扩展`OrdersAccess`并增加`planPermissions`。原Guard、ALS、tenant/workspace/location/dataScope/audience和提交前复权仍由中心供给，不另建Runtime。

权限为`plans:read`、`plans:manage`、`plans:confirm`、`commissions:respond`。政府监管仅以当前完整范围读取；写动作还须真实企业成员及经营／调度／运营岗位。`MysqlTransportPlansRepository(tx,tenantId,writable,{enterprise,audit})`必须接同一原事务，保留租户写锁并按稳定ID锁货物位置；原业务CAS与唯一计划、后继委托、首接来源约束同时生效。

原`operations`查询须在企业Receipt解析前按`plans_result`分派，调用`decodePlansReceipt`和`PlansReceiptSchema`，再用当前真实principal/store/access调用`service.assertReceipt`。受托应答收据的`enterpriseId`是本次受托企业，原业务记录仍属于整单企业；只按真实共享委托关系复权。原审计调用`plansAuditProjection`。跨模块操作号冲突返回`operation_conflict`，不会把其他模块收据当未找到。

事件`occurredAt`严格取本次收据第一对象已存且同修订的`updatedAt`。仓储`version(kind,id,revision)`按精确修订读取原不可变历史，包含当时的受托企业关联；中心重建原事件时不使用当前版本。MM20接线的`requesterUserId`为null，不伪造客户。

[http.ts](http.ts)导出`MULTIMODAL_PLANS_HTTP`和`createTransportPlansHttpHandlers`。`plansOpenApiSchema`显式展开包含原计费待核null的委托、记录联合和分页；其他schema交公共转换器。后台导出`transportPlansPages()`，共用CorePage/CoreList/useCoreForm、RecordDetailLayout/RecordFacts、公共确认、错误、加载、未保存保护和原操作恢复。

`dependencies.billing`直接用原计费服务的`calculateIn`；`dependencies.payments`与MM05相同，在当前原事务观察合同原净收款，无数据保持待核。`dependencies.events.appendIn(context,event)`须接MM20原事务事件参加者；事件包含整单企业`enterpriseId`、本次办理企业`actorEnterpriseId`、可空受托企业、订单、操作号、plan/commission对象版本、真实依据及时间。类型为`plan_confirmed`、`commission_issued`、`commission_responded`、`commission_cancel_requested`，缺失拒绝并回滚原业务动作。事件持久不冒充外部送达。

`dependencies.executionFacts.planIn(context,plan)`须返回同租户／订单／计划的`known`或`not_connected`及实际已执行段ID；`commissionIn(context,commission)`须返回真实执行与预留事实。它们只参加原事务，不开启第二次执行。MM07未接入前，新增首版计划与首次委托可准备，但替换计划／取消已接受委托不能被恒假或恒真适配放行。

[schema.sql](schema.sql)仅为模块草稿，依赖正式001～008和orders正式迁移。它追加业务索引／不可变版本两表与原`plans_result`列，并约束企业原结果，保留原公共操作结果分支。由PM确定正式序号后迁入；正式迁移加载器不能读取此草稿。

## 验证与后续

模块验证沿现有TypeScript源noEmit、原OpenAPI转换和`mysqlStructureFromMigrations`，不新增测试脚本、依赖或框架。离线合同、类型和结构检查不代替真实SQL并发、事务回滚、宿主接线、当前撤权、事件收件和浏览器验收。

下一接点是MM07四类运单及同事务货物装载／保管阶段转换，MM08的交接入库／交付和箱分配，MM09的更正、返程、损失及合同变更，再由MM17消费同一货物／容量来源。MM06本模块还需实际库存计量调整与逆向更正、正式迁移和中心接线；当前不得标为原MM06验收通过。
# 同事务货物执行

[execution.ts](execution.ts)导出`CargoExecutionTransactions`供原MM07／08事务调用：`reserveIn/releaseIn`维护预留，`loadIn/unloadIn`唯一转移／逆转节点与运单保管量，`phaseIn`只推进保管阶段。调用者须先核当前任务授权、原委托和资源，不能把参加者作为通用移动HTTP。`TransportPlansRepository.page`的可选第四参数`executionOnly`在原SQL计数前筛出当前企业实际执行的委托；默认仍保持原整单／受托分页。
