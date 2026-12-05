# 询价、报价和合同

本模块承担MM05的客户需求、份额分派、企业受理、报价版本、客户接受、合同签署及独立服务履行。入口为[service.ts](service.ts)，通过[ports.ts](ports.ts)参加原Core事务；[mysql.ts](mysql.ts)保存业务版本、关系及唯一原收据。[http.ts](http.ts)提供显式路由定义及处理器，[后台贡献](../../admin/orders/index.tsx)和[客户业务适配](client.ts)是直接消费者。中心注册、真实依赖和迁移执行仍由专项负责人维护，当前源码不代表集成验收通过。

## 已定义的边界

- 同租户运输需求由原客户身份拥有，询价对象单独关联企业，不把公共待受理需求伪造为某企业业务。报价明确企业、原客户档案及真实询价关联，不向竞争企业投影其他报价。
- `validateDemandSplit`按原货物／服务行和单位核数量守恒；所有子份额完整覆盖父份额，父份额随后须在原事务停止独立成交。`payloadForShare`只投影本份额，部分拆量时不复制整份货值或不明重量体积。
- `validateQuoteForReview`核签约主体、客户、收款账户、时限、明细和付款节点。运价直接消费MM16 `BillingCalculationSchema`；优惠直接消费MM19 `BenefitReservationSchema`，不自建第二计价、权益或账务算法。
- `assertQuoteAcceptable`只检查已批准、未失效的明确版本和当前未成交份额。持久成交必须在同一原事务锁需求／份额、核当前资格与客户关系、核优惠、生成或确认唯一订单、固化快照、保存唯一原收据；不能只对报价行加锁。
- `evaluateContractGates`独立表达客户接受、真实签署、合同生效付款条件、发运付款门槛。净收款只接受原财务同范围事实；缺观察保持待核，付款不会自动签署或发运。独立服务无运输主单／运单，服务回执含争议部分在核清前继续占用合同范围。
- `repeatDemandDraft`只复制货物／服务、地址及偏好到待完善草稿，重新生成行标识并清空时间，不复制订单、报价、优惠、运单、付款、保险或税票成功状态。

## 原模块接口

`MultimodalOrdersService(execution, dependencies, clock?)`的`OrdersExecution.run`请求为`Omit<ExecutionRequest,'permission'> & {permission: OrderPermission}`。回调接原`OrdersStore`（Enterprise/Billing/Benefits同事务仓储及`orders`、`transportResources`）和`OrdersAccess`（原范围及当前`orderPermissions`、原计费和权益权限）。原宿主仍锁当前身份、授权及本Core租户，提交前复权；模块份额`FOR UPDATE`、CAS和`UNIQUE(tenant_id,accepted_share_id)`共同保证跨企业唯一成交。不能另建Runtime或绕过原围栏。

MM16计价直接调用其已实现的`calculateIn(store,access,enterpriseId,input)`，不调用会开启另一执行边界的`calculate`。报价接受读取已审核销售快照，不按当前价格重算，也不要求普通客户获得企业计价权限。各费用销售税务主体须与签约企业相同。

MM19使用`BenefitsTransactions.reserveForQuote/acceptForOrder/releaseForQuote`同事务参加者。[sources.ts](sources.ts)导出的`orderBenefitSources.quote/acceptance`供原权益服务装配，实际从同事务持久对象读取；接受事实须同时匹配原份额、明确报价、原受理订单及当前客户。先保存本次事务内接受事实，再核销原权益，任一步失败回滚。无券时不会伪造权益占用；有券必须原权益参加者及当前权限就绪。`customerUserId`只沿原需求提出方，不由企业另指定获奖人。

`ordersOpenApiSchema`显式映射QuoteSchema、OrderSchema、OrderPriceSnapshot及包含它们的OrderDocumentSchema、OrdersPage；仍复用原计费／权益映射。其他合同交公共转换器。计费待核行的严格null校验保持不变，不以普通对象或零金额替换。

`dependencies.events.appendIn(context,event)`须由MM20在本次事务持久记录真实业务事件、受众和收件去重。事件含原租户、可空企业、操作号、对象版本、原需求拥有者、类型、时间及依据。需求提交、询价分派、报价批准发布、接受报价、服务回执提交／确认都会调用；缺供给拒绝并回滚，不返回“已通知”。

`dependencies.payments.observeIn(context,order)`须由MM10提供`OriginalPaymentGateFacts`，包含本租户／企业／订单、CNY、known或unknown、净已核实收款或null及原证据。缺观察保持待核，不视为零或已支付。合同与发运门槛分开，独立服务不允许配置虚构的发运门槛。该观察仍须在正式发运事务重读，当前GET投影不授权发运。

`MysqlOrdersRepository(tx,tenantId,writable,{enterprise,audit})`只用同一SQL事务。`decodeOrdersReceipt`与`OrdersReceiptSchema`保持闭合；中央原operations读取须先按`orders_result`分派，再以本次真实principal、store、access调用`assertReceipt`，不能先用企业必填合同解析公共需求。`ordersAuditProjection`供原审计消费。其他模块占用同一操作号一律`operation_conflict`；公共需求收据不编造企业。

事件`occurredAt`来自本次收据第一对象已存且同修订的`updatedAt`，不单独取时钟。仓储`version(kind,id,revision)`只读原不可变历史，缺该版本返回undefined；中心从原收据重建事件时不能拿当前版本替代。

[schema.sql](schema.sql)为后续迁移草稿，依赖001～008，由专项负责人分配正式序号后迁入。它追加业务当前／不可变版本／关系三表，并扩展原operations结果CHECK，保留原公共资源、安全及消息结果分支；不创建第二本操作账。正式迁移入口不能引用本草稿。

后台`ordersPages()`提供企业入口、列表、详情办理、报价编辑和需求池分派，沿CorePage/CoreList/useCoreForm/RecordDetailLayout/RecordFacts及公共原操作恢复。`createOrdersClientPort({request})`消费宿主已绑定的公共HTTP与ClientLifetime，返回供[transportClientRoutes](../../../../apps/multimodal-web/src/transport/index.ts)使用的实际load/prepare/readReceipt。宿主需经正式包出口导出此接点并声明`@rental-os/platform-client-contracts`可选依赖，不能深导源码。该适配不创建HTTP实例、令牌或缓存；对客只读取CustomerQuote/CustomerOrder字段投影，未审核报价、内部审核说明和权益原券均不输出。原操作持久与unknown恢复仍由公共ClientOperations管理。

## 后续实施

客户适配的`readReceipt`只读`/my/transport/operations/:operationId`，由中心按client、orders:self及原本人收据复权；不会请求operator的全领域`/operations/:operationId`。

尚需根权限、Guard/HTTP、原收据、仓储、菜单及客户贡献装配，MM20事件、MM10净收款与MM19原事务的真实组合验证；客户首版入口可保存单行运输或服务需求、提交、接受、签署、核对服务回执，尚需扩展客户多行编辑、拆份额、周期模板编辑／生成及重复需求流程。后端已提供这些领域动作和合同，不能以只读模板列表替代其客户验收。

需求拆分／撤回使原份额不能继续成交，竞争报价的原券占用不伪称自动释放；仍须与原权益生命周期完成即时释放接续。已成交合同数量、地址和时间变更、实际取消成本及差额确认属于与MM09等后续原规则的集成，当前不提供通用改状态或无依据退款。MM06～09履约、MM17方案、MM22工具尚需继续实现并与本模块连接。

验证入口为本树原TypeScript源合同noEmit、全部导出schema及HTTP的原OpenAPI转换、正式mysqlStructureFromMigrations与所引外键类型核对。已有包prelint/prebuild会构建其他包，不能当作默认离线入口。未运行数据库迁移、真实HTTP或浏览器；类型／结构解释通过不代替并发持久化、撤权、通知及整Core业务验收。
