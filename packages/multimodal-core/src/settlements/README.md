# 实际结算接点

普通[费用准备表单](../../admin/settlements/form.tsx)在“分段委托”下通过[采购费用选择器](../../admin/settlements/commission-source.tsx)读取本企业已接受外委及[原行依据](../../admin/settlements/commission-selection.ts)，展示供应商、原净税价和逐行期限。缺双方或期限的费用行保持待核；刷新、换会话或失权撤销旧准备引用。选入只写原委托与行编号，实际入账仍由[中心采购来源](../finance-procurement-sources.ts)和[原费用服务](charges.ts)重新核权；缺 plans:read 时保留原编号路径，服务端权限不变。

原[业务权威端口](ports.ts)接受可选 `relation: { counterpartyId, direction }`，与[票据端口](../invoices/ports.ts)共用。原[收据与账单复权](receipt-authority/index.ts)、[款项保存](money.ts)、[银行导入](movement-import/service.ts)及[票据逐费用读取](../invoices/read-authority.ts)传入原对象保存的往来方和应收／应付；客户预收、退款关闭与分配原收款明确保留客户应收关系。未传关系的成本／整合同读取保持原销售语义。参数只定位候选，返回的租户、企业、合同、往来方与方向仍逐一核对；中心须在同 Native 由原订单／委托生产准确权威，不能按企业成员或供应商编号推定全量授权。

委托采购费用仍使用采购方本企业原 `purchase` 计算；供应商可读的[委托投影](../transport-plans/projections.ts)仅共享约定行名及净税价，不包含采购方内部科目／规则快照。供应商形成应收前须把原委托行关联到其本企业明确启用的[收费项／科目](../billing/contracts.ts)及核准价税依据；当前收费项配置可复用，但尚无“原委托行→供应商收费项／依据版本”的持久关联。缺该映射时保持待配置，不复制买方完整 `billing`、不拿当前目录改写历史法人、不另算委托价格；[费用准备](charges.ts)原快照归属及方向校验继续生效。

普通收付款凭证与账单可用[原费用主体选择](../../admin/settlements/charge-origin-picker.tsx)采用本企业已确认运输／服务费用的原合同、往来主体及方向。用户明确采用后只填原关联，凭证实际金额／付款收款人、银行核实和账单本次金额仍分别办理；已有账单行不由再次选择覆盖。理赔仍沿原赔付／追偿入口，未实收凭证不因采用费用变成到账。

普通[费用准备表单](../../admin/settlements/form.tsx)通过[原合同费用选择](../../admin/settlements/charge-source.tsx)读取本企业已成交运输／服务合同及已接受报价，选入原来源与费用行，展示原价税快照；提交仍由原费用服务重新核定真实来源、生效条件和到期日，不把报价显示当入账。核销、对账与[开票申请](../../admin/invoices/form.tsx)共用[已确认费用选择](../../admin/settlements/charge-select.tsx)，沿原分页／当前详情读取，账单按原方向与往来主体筛选。展示的未清额不替代款项资金上限或发票额度；申请不代表到账或已开票。没有目录读权的原办理入口仍保留编号输入，服务端权限不放宽。

从已确认款项详情进入[原核销表单](../../admin/settlements/form.tsx)时，款项编号与该次已读来源绑定，费用继续按原往来方和应收／应付过滤；表内复用[当前资金上限](../../admin/settlements/movement-funding.tsx)，分列已结转预收、受益分配占用和当前未核销资金。办理人可刷新原款项及占额而保留输入；款项版本变化沿原冲突提示重新核对。金额仍手填，保存仅调用原核销服务，由同Native重新核当前可用资金及每笔费用，不在前端相减或自动占额。

已提交的双方账单从[原详情](../../admin/settlements/detail.tsx)进入[关联替代草稿](../../admin/settlements/statement-replacement.ts)，重新读取当前租户、本企业原账单并固定原方向、往来方和替代引用；只带原费用编号，逐行金额和新依据由本次明确填写，不复制旧签名。保存仍是新草稿，正式提交才由原账单服务同事务将旧单标记为已替代；旧单确认和历史记录保留，核销与付款不重复执行。

[入口](index.ts)导出合同、原收据投影、HTTP定义及[应用服务](service.ts)。[仓储](mysql.ts)使用传入的原 MySQL 事务；[正式迁移](../../migrations/013-settlements.sql)已纳入中心迁移链；这里只说明结构，导入模块不执行迁移。

宿主构造 `MultimodalSettlementService(execution, visibleEnterprise, sources, clock)`，在同一 `EnterpriseExecution` 回调供给 `SettlementStore.settlements`、当前 `SettlementAccess` 和原企业成员。写入共用 `multimodal_operations.settlement_result`、原企业快照、操作号冲突判定和同事务审计。不能为财务增加另一操作账或嵌套事务。

`charges`、`money`、`statements`、`closeout` 和 `customer` 分别办理费用与收入、真实收付核销退款、双方对账、结单版本及客户财务。业务依据只来自 [SettlementSources](ports.ts)：MM02主体账户、原订单／服务、履约、变更、直接成本和票据结单事实缺失时拒绝确认，不接受客户端补造金额依据。客户办理还须经过 `customerBusiness` 当前本人／获权企业客户范围。

历史结单、导出和原收据重放通过 `business` 重新核当前原业务范围，通过 `attachment(store, access, enterpriseId, attachmentId)` 返回的租户、企业、文件ID与名称复核附件。不得用保存时的附件快照绕过当前公共文件ACL；复权不重算或替换原报告金额。

结单[原保存表单](../../admin/settlements/form.tsx)先读取本企业准确业务的当前报告，在[原事实复核区](../../admin/settlements/closeout-review.tsx)展示待处理事项与费用余额。首次已读依据绑定本次输入；刷新揭示变化后保留说明和附件，须明确采用已查看的当前依据。读取失败、占位、刷新或当前读权不足时停止新保存，原unknown仍只读同号收据。

[CreateCloseout](contracts.ts)的可选`sourceFingerprint`只约束新保存：原事务重新计算事实后逐字匹配，不一致返回修订冲突。未传字段的历史命令及指纹保持原样；同号重放先读原结果，不能按当前金额改写历史报告。当前报告和历史导出结束时复核企业可见性与财务读权，追加报告前后复核结清权限；事务中失去岗位时回滚本次追加。后台状态不替代服务端结清规则，真实SQL／HTTP／页面与完整来源仍须同版验收。

## 结单原成本

[普通成本入账](closeout.ts)在原成本追加后重新核全部分摊业务、当前企业及 `settlements:cost` 财务写权；权限撤销或企业关闭使原事务失败，成本和原收据一并回滚。此复核只读取当前授权，不重算原核准金额、税务及尾差，也不在原号回读时重新取当前价格来源。

成本更正先沿原历史读取器核完整前版，再在追加后逐版复核原分摊业务；被新版本移出的合同也属于本次更正影响范围。前版缺失、原归零收据不完整或历史业务撤权均使办理失败，不能仅凭新分摊仍可读替代旧账。核权沿原保存金额与分摊，不按当前比例重算历史。

[原结单](closeout.ts)通过[成本读取](closeout-costs.ts)消费[完整历史与归零收据](cost-reversals/history.ts)，逐版本核当前业务读权、原分摊及唯一后继；缺前版、缺归零原操作或范围变化时不能继续出具当前结单。当前本合同正金额份额仍按原税务状态显示暂估，已核归零及零份额保留历史税务原文，但不计入当前成本暂估提示。只核原分摊，不重新计价；报告指纹保留原当前成本构成，读取历史本身不重开报告，后续成本变化仍使原结清待处理。完整采购义务、未记账与迟来成本仍由原closeout来源给出，读取到空成本不能证明齐备。

## 结单附件

[CreateCloseout](contracts.ts)增加可选`attachments`，复用`CloseoutDetails.attachments`的原引用合同；未传字段的旧命令及原操作指纹保持不变。[原结单保存](closeout.ts)将人工引用与本次真实来源附件按原文件ID合并，同ID异名或合计超过200项拒绝。缺原明细时不能仅凭人工附件补造报告；人工附件不参与原事实指纹，不改变金额、财务状态或旧版本。

追加报告前调用现有`runner.assertCloseout(context, value, true)`，由原Native逐文件持有冻结版本；原收据和历史读取继续按当前业务及文件ACL复权，同号恢复不重读当前事实、不覆盖原报告。没有新增附件表、迁移、HTTP或中心接线。当前读取仍展示当前原事实；人工补充随其已保存报告版本和原收据保留。

[结单原表单](../../admin/settlements/form.tsx)与[嵌入字段](../../admin/settlements/attachments.tsx)使用`CloseoutAttachments`、`useOriginalAttachmentConnection`及准确`closeout_business/enterpriseId`，proof只转为原引用。附件dirty/busy合入父表单，选择前后核寿命；业务变化后旧选择不能直接保存。人工附件随原保存动作持久，不把上传完成当作财务结清。

必要stdin冒烟已调用真实`SettlementCloseoutService`和`SettlementContextRunner`，验证同事务逐文件持有后才追加、来源附件与人工附件合并、金额/状态/来源/旧版本不变、同号历史恢复、当前撤权拒绝、同号正文冲突、同ID异名及缺原明细拒绝。仅使用内存仓储，无实际HTTP/SQL/对象存储执行。[作者成果及中心验证边界](../invoices/README.md#原表单附件)与本节一并固定；中心已通过隔离其他WIP的前后端源码类型检查，实页和真实持久执行仍未验，不能据此提高整Core验收结论。

## 原合同净收款

`service.payments.observeIn(context, order)` 不启新事务。`context` 为 `{ store: { settlements: SettlementRepository }, access: { tenantId: string } }`；`order` 为当前原订单服务已经复权取得的 `{ tenantId, enterpriseId, id, kind, currency, customerId }`。调用者在同一原订单事务传入真实仓储，订单参数不能来自未核权请求。

返回与订单 `OriginalPaymentGateFacts` 对应的 `{ tenantId, enterpriseId, orderId, currency, status, confirmedNetReceived, evidence }`。绑定合同的预收取原确认金额减实际成功退款；未绑定合同的款项只取本合同费用的净核销，不把同一笔预收与核销累计两次。缺记录、未确认款项或相关退款在途返回 `unknown/null`。已真实全退才可能是已知零额。此入口不确认到账、发运或合同生效，由调用方原规则处理门槛。

[原费用确认表单](../../admin/settlements/form.tsx)和[费用详情](../../admin/settlements/detail.tsx)复用[原计费依据](../../admin/settlements/charge-basis.tsx)，直接展示该费用保存的往来关系、原价税、计费输入／期间、计量凭据、规则与税务发布版本及原计算步骤。确认／刷新／追加调整／抵扣办理仍调用原费用命令；表单不读取当前配置、不重新试算，不把报价输入标成已核现场实测。外部核准费用保留实际核准金额和本企业科目／税务映射，计算结果或计量缺失明确显示，不补零、默认税率或假sales计算。表单在原数据读取失败／刷新／占位或修订变化时不展示旧确认依据；原办理人与操作号及保存权限保持。

## 对账准备稿

`service.reconciliation.page/get/save(principal, enterpriseId, input)` 对应 [HTTP定义](http.ts) 的 `settlementReconciliationDrafts`、`settlementReconciliationDraft`、`saveSettlementReconciliationDraft`。`get` 的第三参数为原稿ID。

准备稿保留原款项、费用、可选账单、确定性候选金额和来源指纹，使用 `settlements:prepare`。保存不产生核销、退款或占用。读取返回来源是否变化；再次准备追加关联版本，核销只能人工转入原财务入口并重读余额。Agent T16调用同一服务，仅得到准备稿收据。

[后台贡献](../../admin/settlements/index.tsx)集中提供账务列表、详情、办理和结单页面；[客户合同](customer-contracts.ts)与[客户HTTP](customer-http.ts)不开放采购成本或营运权限。财务页面依赖中心将 `SettlementResultSchema` 加入原企业收据解析，再装配路由与权限；单独贡献页面不代表真实宿主已接通。

`createSettlementsClientPort(http)` 位于[客户适配](client.ts)，消费宿主原请求端口及 `ClientLifetime`。费用、原账户、对账、收款和退款草稿使用客户HTTP；核销行的 `availableRefundAmount` 由原账减去冲回和在途占用，前端不重算。安全操作定位只保留企业、客户、原业务引用；原收据带回 `business/movementId` 核对原目标。失应答、重复执行和未知结果只查询原操作，不换号重发。

[客户读取](customer.ts)在同一事务内记录本次已核准的企业、客户与原业务引用，返回前逐项重核当前业务及客户成员；空结果也复核原客户范围，付款总单涵盖每个原参与方。原收据和同号恢复同时核当前对象与当次结果的历史业务范围，结束复权不重算金额、不读取当前可退资格、不要求新办理岗位，也不覆盖当次版本。

客户投影的 `revision/sourceUpdatedAt` 只表示该原对象；费用和款项的 `balanceSource` 另标原调整、核销及退款构成的来源指纹与最后记录时间。原收据始终投影当次结果的版本和时间。历史账单行未保存费用修订、款项账户快照未保存来源时间时返回 `null`，不取当前配置或读取时间替代。客户导出的费用余额也标注独立来源，与原账单归集金额区分。

[退款关闭观察](refund-applications/closure.ts) 的 `RefundApplicationClosureReader(sources).observeIn({ principal, store, access }, { enterpriseId, customerId, business })` 供原客服事务调用。`sources` 消费本域原 `business/customerBusiness` 权威；`store` 是同一 Native 的 `RefundApplicationStore`，`access.communicationPermissions` 须含 `support:read`。每次前后核当前客户成员和精确 `business.kind/id`，仓储 `closureCandidates` 只从原款项／核销／费用与申请快照定位来源，不另开事务、不写资金。

返回 `complete/refundPending/reasons/reasonsTruncated/sourceFingerprint/sourceUpdatedAt`，原因上限50条，只含原因码及原对象ID/修订。草稿、待审、退回、批准未执行、unknown、失败待处理均保持阻断；申请标记 handled 也须读取原退款真正终态。缺来源时 `complete=false`，无已知阻断时 `refundPending=null`，调用方不能转成false。中心把它与原账务争议事实共同接入客服关闭门槛；本观察不授予完整账务读取、不释放退款占额。

T15 原账读取另消费 [独立运营投影](../reporting/operations/access.ts)：原宿主每次提供 `operationsRead + platform-operations:read + dataScope=all + operationsEnterpriseIds`。本域拒绝运营身份的经营草稿和写动作；跨企业付款总单及原收据逐子单核当前企业集合。普通财务与客户仍沿原成员／本人权威。HTTP Guard及原业务／文件来源须由中心保留同一独立读权，不能构造企业成员或 `supervisionRead`。

## 逐合同付款与受益分配

[付款服务](payment-orders/service.ts)和[受益服务](payment-orders/allocations.ts)分别由 `service.paymentOrders`、`service.paymentAllocations` 提供。[正式022迁移](../../migrations/022-payment-orders.sql)增加八张业务表，仍共用原 `settlement_result`，没有另一资金账或操作账。运行只消费清单登记的完整迁移链；`SettlementRepository.paymentOrders` 是必需仓储，[原仓储](mysql.ts)已在原事务构造它。原款项详情、核销和退款也读取这组共同占额，所以这组代码须与正式登记的新结构一起装配，不能只上线旧款项改动。

`SINGLE_LEAD` 子单仅清偿主承运销售债务，供应商走原应付与受益计划；`MULTI_DIRECT` 总单必须有同一真实项目和付款人，各子单冻结本企业商户、客户、合同、服务范围、费用/预收依据与金额。合计不改变销购主体，不生成平台运费收入。`SettlementFeeFact.project` 消费原 `Order.projectScope` 的 `FinancialProjectSnapshot` 窄投影；费用、客户及开票依据沿保存快照，旧记录缺失则为空。

准备不占待付额；确认须重核原合同、账户、债务指纹与付款人确认，随后与其他待付单共同占债务。`unknown` 不释放。`money.allocateIn` 扣除其他待付/分配占额，`money` 原退款与受益计划共用原收款余额；实际回退成功只恢复该资金可用额，客户退款仍走原退款。销售企业只能通过本方子单核真实到账并同事务核销本方债务，不能借总单读取其他卖方。客户全总单逐项重核当前客户财务成员及原业务；政府只有原读取能力。

| HTTP贡献ID | 原服务方法 |
| --- | --- |
| `settlementPaymentOrders` / `settlementPaymentOrder` | `paymentOrders.page/get` |
| `prepareSettlementPaymentOrder` / `confirmSettlementPaymentOrder` | `paymentOrders.prepare/confirm` |
| `decideSettlementPaymentOrder` / `observeSettlementPaymentOrder` | `paymentOrders.decide/observe` |
| `linkSettlementPaymentReceipt` | `paymentOrders.linkReceipt` |
| `settlementSellerPaymentItems` / `settlementSellerPaymentItem` | `paymentOrders.sellerPage/sellerItem` |
| `linkSettlementSellerPaymentReceipt` / `recordSettlementManualPaymentOutcome` | `paymentOrders.linkSellerReceipt/recordManualOutcome` |
| `settlementPaymentAllocations` / `settlementPaymentAllocation` | `paymentAllocations.page/get` |
| `prepareSettlementPaymentAllocation` / `decideSettlementPaymentAllocation` | `paymentAllocations.prepare/decide` |
| `prepareSettlementAllocationReversal` / `settlementAllocationReversal` / `decideSettlementAllocationReversal` | `paymentAllocations.prepareReversal/getReversal/decideReversal` |
| `customerPaymentOrder` / `prepareCustomerPaymentOrder` / `confirmCustomerPaymentOrder` | `customer.getPayment/preparePayment/confirmPayment` |

operator定义在 [PAYMENT_ORDER_HTTP](payment-orders/http.ts)，client定义在 [原客户HTTP](customer-http.ts)。方法参数沿原 `principal, enterpriseId, [customerId], [recordId], input`。`prepareIn(context,input)` / `confirmIn(context,id,input,customerConfirmation?)` 供原已核身份的客户事务使用，后者确认依据只能由服务端全项复权后构造，不能映射HTTP正文。客户原收据增加 `kind='payment_order'`；准备和确认均回读当次版本。`createSettlementsClientPort` 已包含付款消费者；后台集中在 [付款工作台](../../admin/settlements/payments.tsx)。

[中心付款来源](../finance-payment-sources.ts)与[原财务来源](../finance-sources.ts)同事务读取已接受合同、法律主体、当前本人关系和净收款。历史单主承运合同不补造项目；当前项目按原合同保存的范围投影，缺关联的报告不按一合同一项目计数。本人总单逐卖方重核原业务和客户成员；普通operator不因协调关系取得其他卖方总单权限。合同预收缺可靠净收款时当前可付额仍为null，已确认费用付款另按原债务和共同占额核算。18项营运动作、3项客户入口经原[HTTP消费者](../finance-http.ts)、Nest、Guard及官网固定允许表装配；未登记渠道保持未连接，普通人工方案沿原已核账户和付款人凭据办理。

## 底座支付参加边界

[业务绑定](payment-orders/integration.ts)按正式 `@rental-os/platform-server/integration-payment` 的 `ProviderPaymentResult` 和 `@rental-os/platform-contracts/tenant-integrations` 的产品/币种目录消费结果。CNY 不会借 Stripe 境外产品通过。当前公开运输提供签名、受控请求、查询与关闭；创建收款/退款的业务编排留在所属 Core，不能挪用 Rental 订单或退款账。底座配置CAS含私密字段，始终留在原集成参加者，Core只保存公开配置版本、原商户和不可变原号。

中心向 [PaymentOrderSources](payment-orders/ports.ts)供给：

- `contract`：原项目/合同、真实销购双方、服务范围、付款人授权和预收当前可付额；`merchant/channel`：已核企业商户、账户和真实产品能力，不能根据供应商名称推定合单。
- `integrationBinding(store, access, order, item, dispatchOperationId)`：原MM14事务核当前底座配置CAS和商户关系，返回 `PaymentIntegrationBinding`，不发网络。商户单号固定为原item UUID去连字符；外发后不能换配置、商户、金额或原号。当前配置恢复选择仍沿底座原规则。
- `result`：只读MM14已验签/查单验证且持久的结果；`normalizeIntegrationPaymentResult`严格核绑定、真实币种、精确分值和发生时间。公共运输目前金额为Number，超出能区分一分的数值范围拒绝；无记录、零占位、缺时间或金额冲突不能伪成功。
- `confirmation/authorizeOrder`：原付款人确认和跨企业全总单当前授权；客户直接确认由原客户事务完成。
- `allocationChannel/allocationResult/reversalResult`：原商户分配能力及确定结果，回退失败也要核原号才释放。渠道成功仍须匹配原真实供应商付款/退款。

`integration-payment` 当前没有多商户合单、受益分配/回退方法，这些是MM14需协调的具体公共缺口；普通人工及逐企业付款路径继续可办。客户已付12000、渠道分给供应商9000、银行只入3000的场景，仍缺原渠道清偿与净到账分别入账的生产者；不能拿3000银行款项核销12000，也不能虚构12000银行到账。原服务现只接受金额一致的真实款项绑定，该场景未完成验收。渠道发送、回调、原收据恢复、支付卡及最终宿主装配由中心完成；本模块没有外部资金或模型执行器。

## 理赔收付款与对账

[原财务表单](../../admin/settlements/form.tsx)的“原理赔赔付或追偿”沿[来源选择](../../admin/settlements/claim-movement.tsx)读取已确认的原理赔费用，由[纯投影](../../admin/settlements/claim-movement-source.ts)核租户、企业、费用、原合同、债务主体及方向。客户赔付选入原`payment/customer`，供应商追偿选入原`receipt/carrier`；保存体只增加原`MoneyMovementFields.claim`的ID／修订及已有合同、对方和方向，不带页面用途或费用检索字段。实际凭证金额、付款人、收款人及账户仍由财务按原银行事实填写，不以理赔金额自动填到账或可退额。

选入和显式切换用途沿公共表单`onValuesChange`标记未保存，切换只清原理赔／合同／对方／方向，保留已填凭证资料；已绑定理赔的原凭证继续显示原引用，不在页面改绑。读取刷新、占位、暂停、失败或失权时不提供旧来源选择；原表单／unknown／原号及离页保护保持。保存仍走原[money.saveIn](money.ts)和[理赔债务权威](claim-finance/authority.ts)，来源修订变化拒绝，成功保存仅为pending，银行核实与实际资金结果分别办理。

对账单提供客户／供应商两种显式目录选择，沿既有`PartyQuery.kind`和同范围分页，不按应收／应付排除真实理赔主体，也不把页面类型写入账单。原费用行、对方、方向和历史主体仍由[账单服务](statements.ts)复核。[目录控件](../../admin/settlements/shared.tsx)按当前会话、企业和类型隔离检索，核返回范围，刷新期间保留原关联值但不提供缓存选项。两份新增后台助手须随原表单纳入中心包资产；没有新增HTTP、权限、资金账或迁移，真实HTTP／页面／银行核实仍待固定宿主验收。

## 银行导入与当前资金读取

[银行凭证导入](movement-import/README.md)先逐行预检，再沿原money保存待核凭证；同来源原操作保持，不把保存或上传标成到账。原工作台嵌入导入面板；中心统一登记服务、HTTP、Nest及资产。

[当前款项资金读取](movement-funding/README.md)复用原资金消费者，分别展示银行余额、受益分配、预收用途后的当前上限。待核、读取失败、刷新或来源变化时不显示可用额，不能回退用银行余额代替当前可退额；真实运行与完整义务边界仍沿模块说明。


## 独立服务分次验收与收入依据

[createServiceDeliveryPerformanceSource](service-performance.ts)提供原`SettlementSources.performance`读取参加者。原费用的成交服务范围可以由多张客户已验收回执累计完成；10个单位分6／4验收时，第二张回执可给出该原费用的完整履约依据。读取一次完整原回执集合并核不可变版本、当前合同／客户／原计费行和逐对象读权；拒绝重复、跨主体、单位不符、超履行和无客户确认的记录。较早节点不借后来验收提前形成整行收入依据。

净额上限仍取原已确认费用及真实调整，由原`SettlementChargeService.recognize`核累计收入、原操作号并追加原收入流水；不按验收比例计算金额、不以收款或发票替代履约。未完整覆盖原费用范围时，本来源不提供部分收入净额；阶段净额及已有服务数量调整仍须原财务／合同来源核实，不推定固定价按数量同比减少。

中心构造参数为`{ contextIn: financeContext, orders: () => services().orders }`：contextIn须保留原store、access及access.principal，orders使用已构造的原订单服务。工厂只读，不另开execution或事务；原Native中存在orders／settlements仓储、订单读权和客户验收历史。将本工厂接入原服务费用的performance来源；运输或其他领域仍使用各自真实履约来源。没有新HTTP、权限、表或迁移，模块源码／声明资产和根装配由中心登记。

必要核对沿现有原源码类型入口及原服务的短stdin，实际SQL／HTTP／页面和完整收入确认链须随中心同版组合验收；读参加者存在不等于正式财务结清。

## 结单原来源与当前待处理事项

[中心结单来源](../finance-closeout-sources.ts)先核原合同、不可变版本与当前对象读权，运输履约复用原 `exceptions.fulfillmentIn`，再在同一 Native 组合[退款意图](closeout-refunds/README.md)、[待入账成本](closeout-cost-bases/README.md)与逐行对账争议，票据仍由原 `invoiceCloseout` 参加者补充。当前原订单没有全部采购义务、合同变更和迟来费用的完整确认依据，因此阶段报告可读取、保存和导出，正式财务结清保持阻断。单证与全部票据义务未知时保留待核；独立服务不借单费用收入上限认定整服务完成。运输项目的跨合同承接量不冒充首接量，保管交出不冒充项目最终交付。

[原资金结单读取](payment-orders/closeout.ts)逐项回读成功分配的原银行付款与成功回退的原退款，核准确企业、对方、金额、结果引用、时间及核实依据。退款失败不自动解除原申请意图，已核准但未入账／未替代的成本继续待处理。读取不重算原账、不执行退款或成本分摊，不把空记录当作全部义务齐备。来源变化使当前报告重新待处理，历史保存版与原操作号保留。

根服务使用同一个原财务 runner、成本依据服务及同 Native 仓储；没有新增 HTTP、权限、账本或迁移。数据库锁与回滚、真实 HTTP／页面以及完整义务来源仍需另行核收。

## 独立服务整合同履约

[createServiceContractFulfillmentSource](service-fulfillment.ts)读取本合同完整服务范围及全部客户回执，给出 `fulfillmentComplete/completedAt/sourceVersion/reasons`，供原结单来源的服务分支消费。所有原服务行均已由原客户验收且无待确认或争议回执，才表示整合同履约完成；分次验收可以累计，一笔费用已具备收入依据不能代表其他服务已完成。完成时间取最后一份有效客户验收时间，不取读取时间。

构造使用 `{ runner: settlementRunner, contextIn: financeContext, orders: () => services().orders }`。返回函数接原 `store/access/enterpriseId/business`，只读 `orders.get/version/deliveries`，复用原财务及订单读权，并核原成交报价、当前合同、完整回执集合和不可变版本。读取前后保持同一 store、access、principal；原宿主存在 `revalidate` 时一并复核，来源变化拒绝旧结果。没有新执行器、事务、资金动作或费用计算。

数量读取复用[原有效合同义务](../orders/contract-obligations.ts)。原[数量调整办理](../orders/contract-adjustments.ts)目前仅支持运输合同，服务变更／终止尚无相应原实施与验收处置来源时保留 `null`，不能借运输字段把服务义务降为零。完整原范围内尚未验收返回 `false`，缺原合同返回无来源；跨主体、重复、超量、历史缺失或当前撤权均拒绝。

中心将该结果并入[结单原来源](../finance-closeout-sources.ts)已有同Native服务分支和来源指纹，保留原 `financialSourceComplete/documentsComplete/invoicesComplete` 及退款、成本、争议和红冲检查。该参加者不授予正式财务结清，也不取消后续采购或开票义务。根装配及源码／声明资产由中心核收，真实 SQL、HTTP、页面和服务变更完整办理仍待验。

### 原合同按实计费参加者

`applyAcceptedOrderChargePricingIn(context, order, original)` 从[同一成交报价修订](order-charge-pricing.ts)读取原行的[合同价格性质](../billing/contract-line-pricing.ts)，返回原 `SettlementFeeFact` 并附 `contractPricing` 留存依据。`context` 使用原调用方的 `store/principal`，`original` 为其已核权原费用事实且不含推定到期日；本参加者不打开执行器或新事务。新费用的来源指纹与原账保存该依据，[普通费用准备与确认](charges.ts)仍核原企业、真实双方、价税及当前财务权限。原收据沿既有保存结果读取。

固定包干保留原价税；数量减少是否改总额沿原条款明确处理。按实入口目前支持运输合同的首接净重、吨计费和无原优惠分摊：逐行读取原合同或项目唯一货物仓储的首接记录，核原不可变版本及凭据，kg／tonne 精确换算；当前有效合同量须由原首接完整覆盖。申报100吨、首接99.6吨时，未接0.4吨仍待处理；在原双方减量已生效后按原120元含税单价计算11,952元。到站复磅、交接、损失或申报量不冒作首接量。已有已确认费用不再准备第二笔或覆盖旧金额，后续差额沿原调整入账。

[原报价行](../orders/contracts.ts)随成交保存 `contractPricing`，[正式原费用来源](../finance-sources.ts)在已核当前订单和双方后调用本参加者。历史缺项保留既有合同语义，新草稿或提交明确逐行定价条款。新正式报价须明确本行约定，参考估价不能发为无条件可接受的确定金额；本行期限直接来自该原条款，不能从多个付款节点擅选期限。采购委托不调用本入口，仍使用原采购来源和本企业映射。根资产和普通前后台入口沿原合同及原费用登记，未新增表或迁移。

已做原费用服务和 runner 的必要内存冒烟：参考估价和缺条款拒绝，固定12,000元保留，首接未齐拒绝，真实生效减量后99.6吨按原含税规则保存并确认11,952元，原计量与修订留存；原号回读不因随后首接来源缺失再计费。对应服务／后台及原声明的完整源码图14根2,689份、零诊断、零落盘，页面检测无项。第一次类型检查误用后端配置读取前端依赖，188项诊断保留为配置入口错误；随后沿原后台配置及声明核验通过。真实SQL、HTTP／Guard、页面、文件、优惠按实分摊及完整最终义务未验，不据此判MM10完成。

## 运输及独立服务收入节点

[原履约收入依据](revenue-performance/README.md)提供可装配的同Native来源及普通选择入口。运输按原签收或跨合同实收和对应货物移动／确认收据供给完成节点；独立服务复用原客户验收。累计上限取实际费用净额，当前可新增金额扣原收入及冲减，不按数量或当前价格重算。

[收入表单](../../admin/settlements/form.tsx)选入已核节点后仍由财务填写金额、日期及说明。新[收入及冲减](charges.ts)在原收入JSON留存已有 `performanceBasis`，原收据只读原依据；历史缺项不补。中心需登记唯一子域并将原 `SettlementSources.performance` 接其同事务方法。阶段净额及供应商本方履约来源、真实SQL／HTTP／页面和整Core验收仍未完成；本组不改变完整义务及正式结清状态。

[原阶段收入净额核准](revenue-stage-approvals/README.md)提供已提供阶段的财务凭据、不可变净额及普通办理入口，原收入服务消费该核准与真实节点。它复用同Native和原收入账，供应商本方履约、阶段核准更正及完整财务义务仍需相应原来源。根独立收据／索引、正式迁移和 `performance` 组合由中心接入，未装配或未验真实环境不记为普通运行完成。

## 将原对账建议带入核销

[对账建议详情](../../admin/settlements/detail.tsx)可把仍有效的原建议带入同一核销表单。已核实款项、往来方、方向和来源指纹一致时，预填建议的正金额行，办理人核对并补本次依据后提交。提交前重读原建议，来源变化保留表单输入并提示回旧建议重新准备。实际核销仍由原服务核定当前款项与费用。

原对账建议的当前来源同时核原费用、款项、账单和预收用途；建议可分配额扣除已结转通用预收，来源指纹包含共同资金占额及用途版本。核销仍走原金额服务，准备稿不占额、不确认到账。

## 从原理赔费用登记实际收付

已确认的客户赔付应付或供应商追偿应收，可从[原费用详情](../../admin/settlements/detail.tsx)进入[原收付表单](../../admin/settlements/form.tsx)。路由只携带已读费用编号；[理赔来源选择](../../admin/settlements/claim-movement.tsx)重新读取该费用，经[原债务映射](../../admin/settlements/claim-movement-source.ts)核企业、合同、往来主体及理赔修订后，由财务明确选入。链接不能给付金额或证明实际付款，原编号不能自授权。

凭证金额、企业账户、实际付款人和收款人、发生时间及凭据仍按真实银行材料填写，保存只生成待核实凭证；后续银行核实及同一理赔费用核销继续由原`SettlementMoneyService`执行。此入口不把理赔混入运输账单、运费收入或税票，也不新增账表、HTTP、权限或实际资金动作。

## 从原采购账单登记付款并核销

待确认、有异议或已确认的采购账单，在[原账单详情](../../admin/settlements/detail.tsx)提供“登记本账单实际付款”。[账单付款来源](../../admin/settlements/statement-payment.tsx)重新读取原账单和全部关联费用，沿[原费用主体投影](../../admin/settlements/charge-origin.ts)核本企业、原供应商和实际采购方向；草稿、已替代账单、理赔或不同交易双方不能由此选入。账单编号只是定位，只有当前获权读取后明确采用才带入原主体，不复制账单金额或双方确认。

单合同账单带入准确原合同，多合同账单保留原同供应商跨合同付款路径，不任选一个合同。实际金额、企业账户、付款人与收款人、时间及凭证仍由财务按银行原材料填写，保存继续原[款项服务](money.ts)，仅登记待核实凭证。银行核实后从原款项办理核销；[原核销表单](../../admin/settlements/form.tsx)将已绑定合同传给[费用选择](../../admin/settlements/charge-select.tsx)，无合同的预付款仍可按同一往来主体跨合同核销。服务端原合同、资金占用和费用余额限制不变。

入口源码已登记在[包清单](../manifest.ts)，表单和详情沿现有[后台贡献](../../admin/settlements/index.tsx)加载；读取、付款和核销继续调用原接口及同一款项账。真实SQL／HTTP／Guard、页面及银行付款仍待原环境验收。
