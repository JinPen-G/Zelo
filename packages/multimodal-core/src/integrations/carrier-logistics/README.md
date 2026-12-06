# 承运运输查询与历史差异核对

本模块为 MM14 提供原运输记录查询、历史版本窗口、原操作收据、原出站／作业结果及差异关闭依据。受托客服仍由原 MM20 保存工单、事件和操作收据。入口从 [index.ts](index.ts) 导出；普通后台和服务身份共用原来源、对象权限及字段投影。

## 入口与业务来源

| 入口 | 直接消费者和职责 |
| --- | --- |
| [createCarrierLogisticsSources](source.ts) | 原 [createCarrierManagement](../../carrier-management.ts) 使用此组合，合并原订单三项查询与 `logistics.current.read`、`logistics.history.read`、`logistics.result.read`。保留原企业账号、成员、服务身份与连接来源。 |
| [createCarrierLogisticsManagement](management.ts) | 由同一 `createCarrierManagement` 返回 `logistics`，使用原 `CarrierExecution` 和同一 `prepared` 来源，供普通 operator 办理。 |
| [createCarrierLogisticsHttpHandlers](http.ts) | 沿原 Guard / ALS 接入十一项 `MULTIMODAL_CARRIER_LOGISTICS_HTTP` 定义。参数、请求和响应使用同文件引用的 Zod 契约。 |
| [carrierLogisticsModule](module.ts) / [CarrierLogisticsController](nest.ts) / [createCarrierLogisticsServices](services.ts) | 静态贡献原服务工厂、十一项路由、两项原服务身份 HTTP 说明、必要 OpenAPI 投影和已有后台入口。业务工厂独立于声明聚合；控制器经公共服务／principal token 调用同一物流服务，所有响应禁用缓存，不自建身份、Guard 或业务实例。 |
| [createCarrierLogisticsParticipants](participants.ts) | 供原 service-identities 宿主装配，返回一个 `multimodal` authority 及 `carrier.query`、`carrier.logistics.original`；传入 `logistics` 时增加 `carrier.logistics.outbound` 只读操作。 |
| [createCarrierExchangeIntake](intake.ts) | 在中心原事务内调用 MM20 `createSupport`，由其保存工单、原事件和唯一操作收据。 |
| [createCarrierDelegatedSupportSource](support-sources.ts) | 组合原 `CommunicationSources.business`，只按有效原委托、供应商企业、计划段及合同确认受托方客服来源。卖方和客户继续原来源。 |
| [createCarrierLogisticsSupportParticipants](support-participants.ts) | 统一组合受托客服来源、原交换与原财务关闭依据、MM20差异受理及原收据读取。原 `createCarrierManagement.composeCommunicationSources` 使用同一已准备权威并安装受理参加者。 |
| [createCarrierExchangeClosure](closure.ts) / [createCarrierSupportClosure](support-closure.ts) | 前者核原交换、原领域收据、当前对象及修复关联；后者将此依据与原争议／退款事实组合给 MM20，自己不关闭工单。 |
| [createCarrierOutboundReader](outbound-reads.ts) / [createCarrierOutboundClosure](outbound-closure.ts) | 读取原 carriers outbox、事件、AsyncJob 与已持久双方结果；关闭核对复用同次已核证据，不调用厂商。 |
| [createCarrierCommandReader](command-reads.ts) | 从原命令对象及期望修订核当前合同／委托，读取已持久的命令结果窗口和同号结果。 |
| [createCarrierCommandClosure](command-closure.ts) | 将原命令、原作业及双方结果交同一原领域对象集合检查；未决命令不能被事件成功掩盖。 |
| [carrierLogisticsPages](../../../admin/integrations/carriers/logistics/index.tsx) | 两个公共后台页面及两个可嵌入面板，接线见[后台说明](../../../admin/integrations/carriers/logistics/README.md)。 |

来源依次为 [authority.ts](authority.ts) 的当前企业与销售合同／真实委托 → [reads.ts](reads.ts)、[results.ts](results.ts)、[differences.ts](differences.ts) → [mysql.ts](mysql.ts) 的原版本表与原领域仓储 → [projections.ts](projections.ts) 的获权字段。

[records.ts](records.ts) 逐项核对不可变原版本，保留五个领域 family。销售合同只观察本合同，受托方须有已签发的真实委托、供应商企业关系、对应计划与段。项目执行继续核真实合同和计划流，计划货量按本合同投影，受托方数量来自自己的委托／运单。[tracking.ts](tracking.ts) 复用原装拆箱与货物保管纯规则，当前已核的卸回、交接和拆箱终点继续约束历史位置释放。

## 中心装配接点

1. 原 [carrier-management.ts](../../carrier-management.ts) 的 `createCarrierManagement` 在同一 `repositoriesIn` 上供给 `plans: store.transportPlans`、`waybills: store.waybills`、`handovers: store.handovers`、`containers: store.containers`，并保留 `orders`、`directory`、`native` 与 `tenantId`。工厂继续核原事务实例和租户锁，仓储接口见 [ports.ts](ports.ts)。
2. 此工厂使用 `createCarrierLogisticsSources(options)` 的 `sources` 和 `operations` 构造原 `MultimodalCarrierService`，原 `assertServiceTransportIn` 宿主已挂载检查继续包裹 `assertConnectionIn`。`createCarrierSourceManagement` 消费同一 `prepared`，已有订单目录保持同源。`CarrierManagementHost.logistics` 仅供给六项原出站请求／结果读取及 `discrepancy`，不能替换本组合的身份或仓储；来源未装配时保留原不可用语义。
3. 原争议客服来源先经 `createCarrierDelegatedSupportSource({ logistics: options, sources: originalCommunicationSources, joinIn })` 组合。此处 `joinIn` 从原 `CommunicationContext` 返回同一仓储／事务和真实 `CarrierManagementContext`，不得重建权限或更换企业号。返回的 `assertBasisIn` 同时供受理与关闭使用，准确核本次委托；普通 MM20 的 `business` 则在至多 1000 条原委托中确认当前合同确有本企业有效受托关系。
4. `createCarrierManagement` 使用 `createCarrierExchangeClosure(prepared.logisticsAuthority, options)` 构造 `options.closure`，返回同一个 `exchangeClosure` 给中心组合；`options.outboundResultIn` 只能读取原出站权威已经持久的结果。再用 `createCarrierSupportClosure({ sources: delegated.sources, authority: prepared.logisticsAuthority, closure, logistics: options, joinIn, assertDelegatedBasisIn: delegated.assertBasisIn, delegatedBusinessClosure })` 组合 MM20 来源。`delegatedBusinessClosure` 只能来自受托责任方原争议／退款权威；未提供时关闭保持不完整。普通 MM20 和受理实例都消费同一组合，不能只给查询页装关闭检查。
5. 差异受理使用 `createCarrierExchangeIntake({ joinIn, sources, closure: sources.closure, assertDelegatedBasisIn })` 作为 `options.discrepancy`。这里的 `joinIn` 反向返回原执行器核定的 `CommunicationAccess`、同一 `store`、同一 `native` 和原人工 principal。原业务、附件、消息与受理／读取权限继续生效。缺关闭参加者时 `withCarrierExchangeClosure` 保留待核，不由普通订单关闭事实绕过交换依据。
6. 工厂返回的 `logistics` 使用同一 options、`closure` 和原 `prepared` 构造 `createCarrierLogisticsManagement`。中心 HTTP/Nest、OpenAPI、包出口和后台注册消费相应静态贡献。路径相对原 Core 前缀，均从 `enterprises/:enterpriseId/carrier-connections/:connectionId/logistics` 开始：`catalog`、`choices`、`query`、`original`、`exchanges`、`review`、`outbound`、`outbound-original`、`outbound-commands`、`outbound-command-original`、`intake`。前十项需要 `carrier-integrations:read`；受理需要 `carrier-integrations:operate` 及原客服权限。
7. 原服务身份宿主优先消费工厂返回的 `serviceIdentityParticipants<Tx>(assertBoundIn)`，由其将 `createCarrierLogisticsParticipants` 装到同一个 `multimodal` authority。此入口只发布 `carrier.query`、`carrier.logistics.original`、`carrier.logistics.outbound`，保留原错误转换、绑定检查、租户锁及读取前后租约复核。原两参数 `createCarrierServiceIdentityParticipants` 继续兼容只读订单查询；其可选第三参数须是同一物流来源与权威。中心显式组合 `CARRIER_LOGISTICS_SERVICE_HTTP` 和 `CARRIER_LOGISTICS_OUTBOUND_SERVICE_HTTP`，后者使用 `/api/integrations/services/multimodal/carrier.logistics.outbound/v1`，只允许 `result` 字段，输入区分 `history/original` 事件及 `command_history/command_original` 命令。
8. 新建工单后由原 `communications_result` 经公共 `/operations/:operationId` 返回 `CommunicationReceiptLookup`。中心原收据分派继续调用 MM20 `assertReceipt` 复权。工厂保留原承运商 `receiptIn`，并提供 `exchangeReceiptIn(current, operationId)` 转交同一 `discrepancy.originalIn`，复核原 MM20 操作号、租户及工单收据；未装配 MM20 参加者时拒绝读取，原号无收据时返回缺失。

中心可在构造原 MM20 实例前调用 `management.composeCommunicationSources({ sources, joinIn, joinCommunicationIn, delegatedBusinessClosure })`，统一完成第3～5项。两个 `join` 来自原执行边界，提供同一仓储、原人工主体及当前完整权限；组合还核原 Native 身份。返回的 `sources` 必须交给普通 MM20，`discrepancy` 已安装到同一物流 options，原受理、关闭和 `exchangeReceiptIn` 因而消费同一来源。已通过 `CarrierManagementHost.logistics.discrepancy` 装配的宿主继续原入口，不能再调用此方法覆盖已有参加者；未提供原受托争议／退款权威时，核齐交换也继续保持关闭依据不完整。

[module.ts](module.ts) 按原 `SubdomainModuleContribution` 提供 `carrier-logistics` 静态贡献，`createServices` 使用 [services.ts](services.ts) 的函数声明 `createCarrierLogisticsServices`。其 `CarrierLogisticsModuleContext` 只接原 `execution`、`clock` 和可选 `carrierHost`；工厂返回同一 `createCarrierManagement` 组合，缺原宿主时保持 `carrierManagement: undefined`。根业务工厂聚合仅消费此独立函数，不提前求值 HTTP／控制器声明，避免原仓储回读服务时形成模块初始化循环。根服务将其原物流实例提供为 `carrierLogistics`，根 Nest 将公共 `MULTIMODAL_HTTP_SERVICE`／`MULTIMODAL_HTTP_PRINCIPAL` token 绑定到同一原实例和身份来源。控制器只以 type 引用 `MultimodalService`，避免装饰器求值循环。HTTP、OpenAPI、控制器和资产由中心静态聚合；后台仍从已有 `adminEntry` 单独加载，不从服务端导入 React。权限继续消费已登记的 `carrier-integrations:read/operate`，本模块不重复登记。

`serviceHttp` 只登记原 `carrier.logistics.original/v1` 和 `carrier.logistics.outbound/v1` 的 HTTP 说明，方法、路径、输入和输出均复用 [participants.ts](participants.ts)，由中心共用的服务 OpenAPI 聚合器消费。它不挂凭据路由，也不注册新的服务身份权威。OpenAPI 显式投影 `LogisticsPage`、`LogisticsOriginal`、`ExchangeReview.original` 及 `CarrierQueryResult` 的获权字段字典和四种标量，保留严格对象、必填字段与原页长；服务出站输出只展开原四项结果联合。其他 schema 返回 `undefined`，交原转换器处理；运行时仍使用原完整 Zod 契约校验。

本组使用现有运输原版本表、`multimodal_carrier_inbox/outbox` 和 `multimodal_operations`；出站还读取原 `automation_events`，通过公共 [automation/store.ts](../../../../platform-server/src/modules/automation/store.ts) 联读 `automation_executions`、`AsyncJob` 与不可变规则版本。`receiver_order_id` 等双模式索引依赖原正式数据合同已安装。所有查询为参数化 SELECT，中心持原 Core 租户锁，不新增交换或客服业务账。

## 查询与恢复约定

- 合同／委托选择携 `{ kind, id, revision }`。服务查询还须通过原外部对象映射和当前租约，字段同时受连接、历史连接版本和当前服务授权限制。
- `current` 读取截止前的最后持久修订。`history` 读取 `[from, cutoffAt)`，单窗口最多 31 日，受连接 `historyFrom` 限制。补录以持久版本时间进入窗口，原发生时间和接收时间保留为业务字段。
- 单次来源扫描上限 1000 条，响应每页最多 99 条，服务响应另带一条 `logistics.window` 元数据。游标绑定截止、身份、连接版本、范围和完整原版本摘要。翻页携原截止，依据变化返回 `revision_conflict`。
- 超过扫描上限时普通后台得到 `complete: false`、空水位及未知总数；服务页拒绝把该窗口编码为完整结果。可指定原对象或缩小历史窗口。`complete` 只覆盖当前获权持久窗口，外部同步及在途清零需各自原证据。
- 原操作按五个 family 读取唯一操作投影，逐记录核原修订、当前合同／受托关系及历史起点。缺原投影返回 `unavailable`。轨迹原收据沿相同保管区间复核，更正状态保留。
- 历史交换分页保存原截止和扫描位置，可能返回空可见页及下一游标。核对绑定原交换摘要、原操作、连接修订及合同范围；摘要同时绑定原业务结果，不能沿用已变化的双方依据。只有双方完整且不重复的对象集合、原领域版本／状态和原业务接受依据一致才显示相符。状态比较读取原领域版本，字段投影不决定核对结论；交换含当前范围外或缺版本的对象时保留尚不可比较，不投影该次综合业务状态。受理使用原 MM20 幂等号，未知结果回到原操作读取。
- 正式业务拒绝也是可核的原结果：只有原领域收据及对象版本／状态对应时显示核对相符，不把拒绝说成业务完成。项目计划与轨迹使用和关闭检查相同的对象映射及保管权限；仓储返回的租户、对象号和修订必须准确命中请求，不能拿其他版本替代。

## 受托客服与关闭依据

- 受托来源必须是已签发且当前为 `pending`、`accepted` 或 `cancel_pending` 的 `delegated` 原委托，供应商目录与受托企业须相符。原委托、计划和段均核不可变版本；项目委托还核合同 flow、范围及配置修订。取消／失效、当前成员或权限撤回立即拒绝，不授予销售方订单权限。
- 新受理保存 [closure-contracts.ts](closure-contracts.ts) 的 v2 材料，关联原交换、核对摘要、原合同／委托版本、领域 family 和 MM20 受理操作号。关闭复核原工单第一版、不可变来源／材料和原创建收据；保留 v1 材料兼容，缺证据仍待核。办理时在同一原对象上重核当前关系，正常升版不自动使原工单永久失效。
- 关闭比较原入站、原连接与服务主体、同号领域收据、完整且不重复的对象集合、当前版本和状态；交换对象须匹配同一领域 family。重复对象不能按数量相同推定一一对应，仍保持 `pending_authority`。原结果为 unknown、未获批准或 unavailable 时同样待核。有明确差异可返回 `different`；核齐才返回 `ready`，这仅是关闭依据，不是 MM20 已关闭。
- 后继修复只处理已核出的 `different`，须同时有原交换因果 root／parent 和原领域修复引用（原交接撤销、`correctionOfId`、`baseCommissionId` 或 `basePlanId`）。原领域收据缺失、重复对象、当前对象不可核或 unknown 等 `pending_authority` 不得因后继新动作改成 ready；仍须先补齐原依据。同号升版或人工说明不能替代修复事实。修复候选最多扫描 1000 条；双向／出站连接另须核齐原交换及修复关联的事件与命令、原作业及双方业务终态，缺失或不完整保持待核。关联查询按原截止读取，不以入站时间排除更早的出站；缺命令来源不能当作空集合。
- 事件与命令关闭共用 [outbound-closure.ts](outbound-closure.ts) 的完整对象集合核对。`commandResultsForEventIn` 只读真实事件因果及准备／结果来源；已准备无结果、unknown 作业、缺事件或缺原收据均不产生关闭依据。核对摘要纳入相关原出站证明，双方结果变化时旧页面受理摘要失效，不能只因文字状态仍相同沿用旧依据。
- 交换一致仍不代表没有资金争议。销售方沿原 MM20 关闭来源；受托方必须读取自身原责任范围的争议／退款事实，缺源返回 `complete: false`。工单状态、关闭门槛、事件和操作收据始终由原 MM20 办理。

## 出站原结果

[outbound-contracts.ts](outbound-contracts.ts) 是后台可用契约；[outbound-evidence.ts](outbound-evidence.ts) 只在服务端复用原 `CarrierRemoteResult` 与 `CarrierBusinessOutcome`。

- 原 outbox 必须对应同租户／企业／连接版本和目标、原事件指纹及对象版本、原业务事件收据、已声明字段及来源链。作业沿保存的 `executionId/jobId/actionKey` 读取原 AsyncJob 和准确规则版本，不领取、不重试、不外发。
- `outboundResultIn` 返回同一 `tenantId/enterpriseId/connectionId/connectionRevision/outboxId/executionId/jobId/actionKey/operationId` 的原持久 `remote`、`local`、`recordedAt` 及观察所属 `attempt/fence`；远端与本地业务号必须仍为原号。未接入返回 `undefined`。不能从作业 success、人工注释或当前对象生成缺失回执。
- 作业结果引用尚未写回时，`outboundResultForIn` 可从上述持久 outbox／execution 绑定找回原操作号。页面标明原号来自持久出站结果；作业仍为 unknown 时继续待核。有原引用时只按该原号查，损坏引用不得被回退替换。
- 事件外发尚无任何观察时，`outboundRequestIn` 可从原 prepare 事务的准确请求读取原操作号，按同一出站、事件投影、规则和批准复核。页面显示原号来自发送前请求，派发情况仍看原作业；缺双方结果保持 unavailable。准备、作业或观察的原号冲突时拒绝查询，不换号恢复，也不因准备存在而宣称已发送。
- 出站关闭核对同号原领域收据的完整对象集合，不能只取其中一条相符记录。重复对象、收据遗漏及当前对象不可核均保持待核；只有已取得当前原对象且确有版本差异时才报告 `different`。
- 作业状态、技术接收和业务受理／完成／拒绝分别返回。作业 success 但缺业务收据时为 `unavailable`；作业 unknown 或终态与原双方结果不一致时业务继续 unknown。按原出站号只回读已存结果，缺失不会调用厂商或换号恢复。
- 原事件观察在作业进入后续尝试或原引擎已核待重试期间继续保留。原号、观察时间及双方历史业务结果仍可读；未对应当前派发的旧观察将综合技术／业务状态标为 unknown，并说明所属尝试，不能给当前尝试或差异关闭放行。
- 原结果同时投影原业务状态、受理／完成时间、规则码和处理要求。出站远端、本地原记录与最终核对状态分别显示；原记录已有拒绝码时如实保留，不由页面生成失败解释或新操作。此投影不带其他合同对象、完整收据或证据载荷，缺来源用 null 表示。
- 事件与命令的状态投影均逐项核远端／本地结果对象的原版本及当前合同／委托权限，源事件可读不代表整次结果可读。任一结果对象超出范围则不释放该条综合状态；缺原版本或不支持的对象类型使窗口保持不完整，不能当作完整空页。
- 历史窗口固定 `[from, cutoffAt)`、最多 31 日，保留原截止翻页；扫描上限 1000、每页至多 99。游标绑定当前身份、连接、合同／委托及原来源／结果摘要。超过上限或缺原事件／版本时 `complete: false`、水位及总数为空；只能缩小窗口或补齐原来源，不能用空页宣称核齐。
- 普通后台逐次核当前企业成员与原合同／委托；服务入口另核当前凭据、连接和租约，读取前后都 `revalidate`。连接改绑服务身份不会把旧身份历史转给新身份。停用连接只保留原获权结果读取，不取得新业务执行权。
- 命令沿 [command-contracts.ts](command-contracts.ts) 和 [command-reads.ts](command-reads.ts) 查询。窗口以发送前原准备时间固定，无准备来源的旧结果沿第一份观察时间，同样最多31日／1000条；游标绑定当前身份及全窗口原请求／结果。`coverage: persisted_command_sources` 覆盖已持久原准备及观察，准备记录存在不代表已发送。尚无双方结果仍显示原号、原作业和 unavailable。作业进入后续尝试或原引擎已核定待重试时，原观察与原号继续保留，综合技术／业务状态为 unknown，并明确原观察所属尝试；不能用旧终态表示当前尝试完成，也不在读取中触发重试。原命令对象及期望修订缺失时不根据回执反推权限。范围内每个结果对象须获权；其他领域命令不在运输页面投影。

## 最小依赖及未验边界

| 依赖 | 当前处理与下一入口 |
| --- | --- |
| 中心宿主、HTTP、公开包出口及页面注册 | 原 `createCarrierManagement` 提供物流管理、交换关闭依据、原 MM20 收据读取及同源服务身份组合入口；中心仍须在 `service.ts`、HTTP/Nest、OpenAPI、公开包及后台总入口消费，并核真实宿主。 |
| 受托企业客服装配 | [support-participants.ts](support-participants.ts) 与 `createCarrierManagement.composeCommunicationSources` 提供同一来源、关闭及受理组合；中心仍须提供原双向上下文 join，并将返回的 sources 交给普通 MM20。[order-communications.ts](../../order-communications.ts) 保留销售方来源，不能换企业号借用。 |
| 受托方原争议／退款关闭事实 | [support-closure.ts](../../support-closure.ts) 和 [finance-sources.ts](../../finance-sources.ts) 沿原销售订单财务来源。[RefundApplicationClosureReader](../../settlements/refund-applications/closure.ts) 也只接受本企业客户及原 `receivable` 业务，不能用供应商或受托企业替换客户范围；其不完整结果中的 `refundPending: null` 不代表无退款。最小接点为本模块 `delegatedBusinessClosure(context, support)`，须由原受托责任方财务域在同一 Native 下核当前委托／合同及责任主体，完整读取原争议、退款与申请，再返回 `{ complete, disputed, refundPending }`；任何缺源均不能返回 `complete: true`。该受托读取方尚缺，现阶段可受理但关闭待核，不用卖方无争议或空退款集合代替。 |
| 原出站双方业务结果持久来源 | [carrier-outbound-results](../carrier-outbound-results/README.md) 提供真实仓储／生产服务、独立 `createCarrierOutboundResultReader` 及迁移候选。中心核定正式持久来源后可先向 `CarrierManagementHost.logistics` 供给六项只读参加者，无需占位业务执行器；准备及结果生产仍须原领域办理／收据和原宿主权限。公共 [automation/queue.ts](../../../../platform-server/src/modules/automation/queue.ts) 只保存原号引用，不替代双方结果。未装配或原证据缺失时本读取继续 unavailable／待核。 |
| 历史修复的领域关联 | 已实现原交换／原收据／当前对象与修复关联检查；历史对象没有真实因果与修复引用时仍 pending_authority。现有事件常以自身为 root、`causeEventId: null`，不得由说明文字补造关联。 |
| 尚无结果观察的命令清单 | [requests.ts](../carrier-outbound-results/requests.ts) 已沿原 prepare 事务保存已核命令；`composeAuthority` 一并装配准备／结果参加者，`commandRequestIn` 为原 `loadIn` 提供同 execution/actionKey 的固定请求。中心须安装该准备入口；安装前既无原请求又无观察的旧历史仍待原来源补证，不能倒填准备时间或虚构出站号。 |
| 外发响应丢失的原事件号 | 同一 [requests.ts](../carrier-outbound-results/requests.ts) 已固定发送前事件投影；中心同时接入 `eventRequestIn` 到原恢复权威、`outboundRequestIn` 到本组查询，并安装事件请求迁移候选。只有 outbox／作业而缺原请求及观察的旧事件不能猜操作号，继续待核。 |
| 独立服务合同模式 | 沿原 `carrier-sources` 缺源拒绝边界，须由其正式交易模式合同补齐。 |
| 实际验证 | 必要源码类型检查、短 stdin 冒烟和结构核对记录由本对话交付供中心读取。真实 HTTP、SQL、浏览器与厂商联调由对应宿主阶段核收。 |

## 文件与验证入口

基础读取、授权和投影见 [authority.ts](authority.ts)、[contracts.ts](contracts.ts)、[queries.ts](queries.ts)、[reads.ts](reads.ts)、[mysql.ts](mysql.ts)、[records.ts](records.ts)、[results.ts](results.ts)、[projections.ts](projections.ts)、[tracking.ts](tracking.ts)、[record-access.ts](record-access.ts)。受理、关闭、出站和中心参加者见以上入口表及装配接点；后台实现见[后台说明](../../../admin/integrations/carriers/logistics/README.md)。

从仓库根执行既有内存检查器，`<deps>` 为已核定的只读依赖目录。

```powershell
node scripts/check-selected-prisma-types.cjs --deps <deps> --mode platform --config packages/multimodal-core/tsconfig.json packages/multimodal-core/src/integrations/carrier-logistics/index.ts
node scripts/check-selected-prisma-types.cjs --deps <deps> --mode platform --config packages/multimodal-core/admin/tsconfig.json packages/multimodal-core/admin/integrations/carriers/logistics/index.tsx packages/platform-admin/src/vite-env.d.ts
```

必要短 stdin 冒烟使用内存原仓储样本，调用实际参加者和 MM20：真实委托及取消／撤权、同号受理的一份事件与收据、原关闭依据及缺受托财务源待核、出站作业与业务终态分离、服务租约及改绑后的历史隔离。模拟闭合来源只证明组合路径，不证明生产财务／厂商来源存在。类型检查和短冒烟不替代真实 HTTP、SQL、浏览器及厂商验收；验证过程保持零磁盘产物。
