# 多式联运企业权益

[根业务来源](../business-sources.ts) → [原订单读取权威](order-sources.ts) → [权益服务](service.ts)／[同事务参加者](transactions.ts) → 原[仓储](mysql.ts)。报价、成交占用、返还继续使用原权益账，不创建资金执行器或第二价格算法。

`createBenefitOrderSources`在调用时取得原订单服务，同一store／access／principal核当前报价、客户及合同读取权限；构造时不访问业务。占用及返还详情由[read-authority.ts](read-authority.ts)核原关联，只以当前授权决定是否可读，不用当前报价替代成交快照。原线路与建议奖励来源仍由根保留。

[取消来源](trunk-failure-source.ts)的sourceId必须是已存的release_trunk_failure原操作号。来源核解除根收据、运输子收据、准确订单／项目／份额历史与成交权益，只接受无实收、无保管责任且按原条款无责解除的完整未履行合同。缺来源不返还，零费用行不产生返还；已实收退回或一般部分减量仍需对应原事实，不按货量推算取消金额。

原transactions.returnForCancellation按当前订单及客户复权，同号只回读已存返还。首次办理沿[原行和逐券分摊](return-allocation.ts)追加本次取消差额；历史返还不倒减、不重算。原100元费用、30元优惠的全量取消可形成70元退费基数，但它不是已付金额或原路退款结果。资金与税票仍由原财务域办理。

调用方必须在原解除Native保存根收据后、提交前消费返还，失败整体回滚；本来源和根装配本身不执行解除、不启用定时任务，也不说明原动作已完成该消费。普通读取沿原HTTP／Guard，原号恢复不能重新取消或返还。

必要源码验证使用仓库已有check-selected-prisma-types入口；原方法内存核对不能替代真实SQL、HTTP、页面、退款及税务验收。
