# 多式联运企业权益

[权益工作台与详情](../../admin/benefits/index.tsx)按当前会话范围和路由对象隔离办理弹窗、筛选及原操作状态；读取结果核对企业、规则或原分摊及返还归属。刷新、占位、暂停或失败时不展示旧资料作为当前结果，恢复后可沿原入口重读；原操作未知时仍保留原号核对。已打开的办理表单保留输入，提交继续由原服务核权及比较修订。

新积分兑换把当次积分规则ID、版本和实扣积分随原券保存；原积分扣减流水、券及操作收据参加同一事务。客户原结果和前后台券列表显示这份快照，不以当前兑换规则重算。原券后续使用、到期或撤回不能修改扣分快照；旧券未保存时明确保留缺失，不反推或补写历史。响应丢失仍只沿原操作号查结果，缺少完整兑换依据不触发重新扣分或发券。

规则、券、积分余额及占用详情读取结束前再次核当前企业或客户读取权限，空结果也不绕过复权；本人原号读取在投影原结果后使用相同当前收据权威。这里不以当前可领取资格重算历史，不执行到期或发行，也不增加原事务。

[客户原领取／兑换收据](receipts.ts)核对券来源、动作和原操作号，按当次保存时间投影。后续到期不会改写原领取结果；当前可用状态仍由本人券列表按读取时钟展示。

[根业务来源](../business-sources.ts) → [原订单读取权威](order-sources.ts) → [权益服务](service.ts)／[同事务参加者](transactions.ts) → 原[仓储](mysql.ts)。报价、成交占用、返还继续使用原权益账，不创建资金执行器或第二价格算法。

`createBenefitOrderSources`在调用时取得原订单服务，同一store／access／principal核当前报价、客户及合同读取权限；构造时不访问业务。占用及返还详情由[read-authority.ts](read-authority.ts)核原关联，只以当前授权决定是否可读，不用当前报价替代成交快照。原线路与建议奖励来源仍由根保留。

[取消来源](trunk-failure-source.ts)的sourceId必须是已存的release_trunk_failure原操作号。来源核解除根收据、运输子收据、准确订单／项目／份额历史与成交权益，只接受无实收、无保管责任且按原条款无责解除的完整未履行合同。缺来源不返还，零费用行不产生返还；已实收退回或一般部分减量仍需对应原事实，不按货量推算取消金额。

原transactions.returnForCancellation按当前订单及客户复权，同号只回读已存返还。首次办理沿[原行和逐券分摊](return-allocation.ts)追加本次取消差额；历史返还不倒减、不重算。原100元费用、30元优惠的全量取消可形成70元退费基数，但它不是已付金额或原路退款结果。资金与税票仍由原财务域办理。

调用方必须在原解除Native保存根收据后、提交前消费返还，失败整体回滚；本来源和根装配本身不执行解除、不启用定时任务，也不说明原动作已完成该消费。普通读取沿原HTTP／Guard，原号恢复不能重新取消或返还。

必要源码验证使用仓库已有check-selected-prisma-types入口；原方法内存核对不能替代真实SQL、HTTP、页面、退款及税务验收。

## 本人积分流水

[CustomerBenefitsLedgerService](customer-ledger.ts)读取原积分流水和对应批次，已由原权益服务的`customerLedger`属性使用同一`BenefitsExecution`和时钟构造，不增加表、写入或权限。`page(principal, enterpriseId, customerId, query)`走原只读事务；`pageIn(principal, store, access, enterpriseId, customerId, query)`供同Native参加者调用。查询只接offset/limit，原仓储在分页前同时限定企业、客户及当前userId；读取前后均沿MM02当前客户成员复权，停用新增业务不抹除获权历史。

[纯投影合同](customer-ledger-contracts.ts)分别返回不可变发生额、当时本批次余量、原记录指纹/发生时间，以及当前批次修订、来源更新时间、可用/已消费/到期/撤回/待追回额。规则名称与版本读取原获奖批次快照，不读取当前配置。已到期但尚未登记到期流水的批次，可用积分为零并明确待登记；本入口不会为了展示补写到期流水。返回字段不含企业预算、内部依据、办理人或其他成员。

中心装配接点：

- 将[HTTP贡献](customer-ledger-http.ts)`MULTIMODAL_BENEFITS_LEDGER_CLIENT_HTTP`并入原client路由。`selfBenefitPointsLedger`调用`benefits.customerLedger.page`，沿原`benefits:self`、client受众及当前Native，不能映射为营运全量ledger方法。服务入口固定时须同时纳入`customer-ledger.ts`与`customer-ledger-contracts.ts`，不能只固定新增属性而遗漏直接依赖。
- [客户端适配](customer-ledger-client.ts)`createBenefitsLedgerClientPort(http)`消费原公共请求端口；`pointsLedger`为只读load。以`withLedgerEntry(existingBenefitsLoad)`给原“我的优惠与积分”加入入口，原领取/兑换actionBasis及动作保持原样。
- 将[官网页面贡献](../../../../apps/multimodal-web/src/finance/points-ledger.ts)`pointsLedgerClientRoutes(port.pointsLedger)`并入原ClientContribution。页面ID为`finance-points-ledger`，参数为当前获权`enterpriseId/customerId`及可选offset。正式包窄出口、client准入/缓存与宿主注册由中心维护。

原后台积分流水仍使用`benefitPointsLedger`及其企业权限，本人投影没有经营写动作，也不替代建议工单的当前读取权。真实数据库、HTTP和官网入口须随中心固定候选验证，模块类型或内存冒烟不代表整Core验收。

发行及本人领取／兑换选项使用同一办理时点选已到生效期的最新发布版本。提前发布明天生效的后继，不让今天有效的原版本消失；后继一旦生效，停用或到期均不自动恢复旧版本发行。规则编辑仍按全部历史的最新版本创建后继，跨版本数量与预算仍按原编码累计。[仓储接点](ports.ts)的`latestRule`以`releasedOnly=true`和第四参数`releasedAt`读取原发布／停用历史，[MySQL参加者](mysql.ts)按原JSON日期完整选择，不新增迁移、HTTP或操作账。已发券、占用、成交及领取／兑换原收据继续使用当时的规则快照。

## 到期批次与原收据

[到期办理](service.ts)按原报价占用整组释放，原收据记录本次实际变化的全部券和占用。收据最多容纳200张券；整组放不下时保持该占用及其券原状，留待后续批次，不先变更再省略结果。占用到期可将尚未到期的券恢复为可用，券自身到期才清除原预算占用；原规则、报价和金额快照不改写。同号恢复返回原批次收据，不继续处理后续批次；当前权益岗位撤销后仍拒绝。后台沿原办理表单提示整组处理与原号核对，没有新增任务、权限或操作账。

领取／兑换原操作重放先核当前客户成员及原收据范围，再返回当时的规则、券状态和扣分依据。客户暂停新增业务后，已有获权原结果仍可读取；新领取／兑换继续核当前客户、企业、规则和预算资格。当前成员撤销后原号也不可读。客户原收据投影按当次保存时间生成，后续到期不会改写旧领取结果；本人券列表按当前时间显示到期状态。
