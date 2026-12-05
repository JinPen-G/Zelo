# 实际结算接点

[入口](index.ts)导出合同、原收据投影、HTTP定义及[应用服务](service.ts)。[仓储](mysql.ts)使用传入的原 MySQL 事务；[正式迁移](../../migrations/013-settlements.sql)已纳入中心迁移链；这里只说明结构，导入模块不执行迁移。

宿主构造 `MultimodalSettlementService(execution, visibleEnterprise, sources, clock)`，在同一 `EnterpriseExecution` 回调供给 `SettlementStore.settlements`、当前 `SettlementAccess` 和原企业成员。写入共用 `multimodal_operations.settlement_result`、原企业快照、操作号冲突判定和同事务审计。不能为财务增加另一操作账或嵌套事务。

`charges`、`money`、`statements`、`closeout` 和 `customer` 分别办理费用与收入、真实收付核销退款、双方对账、结单版本及客户财务。业务依据只来自 [SettlementSources](ports.ts)：MM02主体账户、原订单／服务、履约、变更、直接成本和票据结单事实缺失时拒绝确认，不接受客户端补造金额依据。客户办理还须经过 `customerBusiness` 当前本人／获权企业客户范围。

历史结单、导出和原收据重放通过 `business` 重新核当前原业务范围，通过 `attachment(store, access, enterpriseId, attachmentId)` 返回的租户、企业、文件ID与名称复核附件。不得用保存时的附件快照绕过当前公共文件ACL；复权不重算或替换原报告金额。

## 原合同净收款

`service.payments.observeIn(context, order)` 不启新事务。`context` 为 `{ store: { settlements: SettlementRepository }, access: { tenantId: string } }`；`order` 为当前原订单服务已经复权取得的 `{ tenantId, enterpriseId, id, kind, currency, customerId }`。调用者在同一原订单事务传入真实仓储，订单参数不能来自未核权请求。

返回与订单 `OriginalPaymentGateFacts` 对应的 `{ tenantId, enterpriseId, orderId, currency, status, confirmedNetReceived, evidence }`。绑定合同的预收取原确认金额减实际成功退款；未绑定合同的款项只取本合同费用的净核销，不把同一笔预收与核销累计两次。缺记录、未确认款项或相关退款在途返回 `unknown/null`。已真实全退才可能是已知零额。此入口不确认到账、发运或合同生效，由调用方原规则处理门槛。

## 对账准备稿

`service.reconciliation.page/get/save(principal, enterpriseId, input)` 对应 [HTTP定义](http.ts) 的 `settlementReconciliationDrafts`、`settlementReconciliationDraft`、`saveSettlementReconciliationDraft`。`get` 的第三参数为原稿ID。

准备稿保留原款项、费用、可选账单、确定性候选金额和来源指纹，使用 `settlements:prepare`。保存不产生核销、退款或占用。读取返回来源是否变化；再次准备追加关联版本，核销只能人工转入原财务入口并重读余额。Agent T16调用同一服务，仅得到准备稿收据。

[后台贡献](../../admin/settlements/index.tsx)集中提供账务列表、详情、办理和结单页面；[客户合同](customer-contracts.ts)与[客户HTTP](customer-http.ts)不开放采购成本或营运权限。财务页面依赖中心将 `SettlementResultSchema` 加入原企业收据解析，再装配路由与权限；单独贡献页面不代表真实宿主已接通。

`createSettlementsClientPort(http)` 位于[客户适配](client.ts)，消费宿主原请求端口及 `ClientLifetime`。费用、原账户、对账、收款和退款草稿使用客户HTTP；核销行的 `availableRefundAmount` 由原账减去冲回和在途占用，前端不重算。安全操作定位只保留企业、客户、原业务引用；原收据带回 `business/movementId` 核对原目标。失应答、重复执行和未知结果只查询原操作，不换号重发。
