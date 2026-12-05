# 交接与场站作业

本模块维护双边交接、货物检验、企业场站能力、存储预留及场站作业。货物实存、预留、冻结和移动始终写原计划数量账；经营档案引用公共节点的准确版本，不把公共节点归给企业。箱货区间和轨迹已准备合同及纯规则，持久服务、正式联运单证和普通页面还未实现，不能据此判定 MM08 完成。

## 入口与事务

- [服务](service.ts)导出 `MultimodalHandoversService`，由中心提供 [HandoversExecution](ports.ts) 和同一个原 SQL 事务。`HandoversStore` 扩展原 `WaybillsStore`，只增加 `handovers` 仓储；当前授权投影增加 `handoverPermissions`。
- [交接流程](handover.ts)只接受已到达保管量。提交冻结，接收方确认后才转节点；短少留原保管量并冻结，破损实收进入节点隔离。平台双签要求不同实际办理人，未入驻方确认、拒收和反向更正均保留真实外部签署依据。更正可以请求、撤回、拒绝或双边确认；已有下游领用不能反改实收。
- [数量参加者](ledger.ts)只写原 `transportPlans` 仓储。`cargoBalances` 支持节点及运单保管上的冻结；出库预留和可分配量仍只来自节点。
- [检验](quality.ts)使用 MM18 原标准、适用货类/方式及真实采样时间。复检沿同一隔离来源，只有原权限下的通过结果可以释放；返工不会自动解除隔离，未接机械设备保持逻辑隔离。
- [场站存储](stations.ts)独立维护吨、立方米、箱位的预留。接收确认检查实际卸货量和实测容量，存储与原交接同时提交。未办理预留到期不视为已取消；已实收占用不因计划离库时间到达而自动释放。当前整份存储承诺在该批及其拆合后货物离站后释放，部分离站不自动缩减已承诺仓位。
- [场站作业](station-tasks.ts)维护卸货、分拣、打包、装车、返工及其人员、设备、时间、优先级和前序关系。小时处理能力与存储容量分别检查。接单/开始/暂停/恢复/进度/完成/取消均保留原记录；超时实绩保留超时标记，不改写成按时完成。当前开始和恢复仍须取得覆盖时段的有效排程。人员、培训、设备和资格均消费原目录/MM18，核查版本保存于作业原版本。

## 中心接点

1. [仓储](mysql.ts)的 `MysqlHandoversRepository(tx, tenantId, writable, original)` 使用原事务与租户写锁。`original.enterprise` 读取原企业；`original.audit` 接宿主原审计。对象按修订写不可变历史；`version(kind,id,revision)` 不回退当前版本。
2. [016正式迁移](../../migrations/016-handovers.sql)已纳入原链，依赖原订单/计划/运单表；模块导入不执行迁移，原加载器不得加载本目录草稿。唯一原 `multimodal_operations` 仅追加 `handover_result`。`enterprise_id/result` 对本模块仍必填；仅场站配置的业务 `orderId` 为 null，不改变原企业收据合同。其他领域占用同一操作号返回 `operation_conflict`。
3. 中心原收据查询在企业合同解析前识别 `handover_result`，使用 `decodeHandoversReceipt` 和 `service.assertReceipt(context,receipt)` 当前复权。确认/反向更正返回交接及存储两个准确记录引用；不得假定一次操作只有一个对象。`handoversAuditProjection` 提供原审计摘要。
4. [交接HTTP](http.ts)与[场站HTTP](station-http.ts)分别导出 `MULTIMODAL_HANDOVERS_HTTP/createHandoversHttpHandlers`、`MULTIMODAL_STATIONS_HTTP/createStationsHttpHandlers`。当前共28项显式路由定义，均为 operator 企业业务动作。列表/get 共用 `handovers` 按 kind 查询；没有另建 Runtime、权限体系或 HTTP 客户端。
5. `events.appendIn(context,event)` 须在同一事务参加 MM20。事件时间取本次已存准确版本的 `updatedAt`，原事件对象为 `event.record`；中心以 `operationId/type/kind/id/revision` 定位和复权。`assertReadIn(context,record,enterpriseId)` 是当前关系读取权威。缺事件参加者的正式业务动作不提交。
6. [原装载前置](departure.ts)由 `service.assertLoadIn(context: HandoversContext, waybill: Waybill, occurredAt: string): Promise<void>` 提供。MM07 `WaybillsDependencies.handovers.assertLoadIn(context: WaybillsContext, waybill: Waybill, occurredAt: string): Promise<void>` 已在全部运单 `lifecycle.load` 的原数量移动前调用；中心须供同事务扩展后的原 store/access。该参加者检查接收关系、未完工序及该运单真实装车实绩，不另开事务；缺参加者拒绝本次装载。原首接且无 MM08 实收关系的货物仍由既有 MM06/MM07 管理，不能以空成功适配器替代本模块查询。
7. [OpenAPI映射](openapi.ts)导出 `handoversOpenApiSchema`。公共转换器不支持 `ZodNull`，本模块只显式映射 `StationSchema.orderId`、对象联合及分页；运行时保留严格 null 校验，中心先用该映射，再用公共转换器。其余合同沿原 schema。

## 仍需完成的边界

[箱货合同](container-contracts.ts)与[区间规则](container-rules.ts)已准备唯一箱身份、箱使用授权、装拆区间容量及按发生时间过滤的轨迹投影；它们尚无仓储/服务接线，不能接受客户传入的时间范围作为读取授权。箱号/封志与真实装拆区间尚未接通，交接手填箱号及缺箱货证据的 TEU 实收不会被当作已验证箱位；轨迹客户入口及联运单证签发待同模块继续实现。场站初始收货位置、拆合后的作业重新定位、独立站点服务委托、排程改派和超时续排仍需补齐，不能把已有的下一运输段受托关系扩成任意站点经营授权。普通前后台将在模块合同完整后沿公共组件集中实现。

中心已装配父模块仓储、权限、收据、消息及28项HTTP；箱货后继参加者和普通页面仍待，尚未执行数据库迁移或真实宿主验证。源码类型、声明生成、结构解析与内存数量核对仅证明对应静态和领域行为；真实事务、撤权、接口与实页验收仍须沿原环境和验收门槛完成。
