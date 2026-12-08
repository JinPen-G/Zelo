# 原服务阶段净额核准

[普通服务](service.ts)让本企业财务从已提供服务的真实节点核准相应净额，再由原[收入确认](../charges.ts)办理。依据是需求7.1的“实际已提供服务、企业确认履约节点及相应金额”和任务中的阶段累计上限。核准不确认收入、到账、退款或开票，不增加收入账或金额算法。

## 原业务来源和金额

[原节点参加者](original.ts)先复用原费用和业务复权，再核准确成交合同、报价不可变修订及本费用范围。运输节点复用[原签收／交接参加者](../revenue-performance/original.ts)的实际移动、原确认修订和不可变收据；独立服务使用本客户已接受的原服务回执，核原版本、计量单位及累计验收不超合同。尚未签收或客户未接受的服务不出核准选项。

节点证明已提供服务；财务填写原条款、已提供阶段金额凭据和核准净额，不由数量比例、当前报价、收款、开票或预付额推导阶段金额。一次不可变核准绑定本企业、原费用／合同／对方、实际节点及其确认修订，保留核准单号及行号、办理人、时间和凭据。

不同节点核准总额与尚无核准的原收入共同受当前费用净额约束。给已有收入的节点补核准时，该核准包含本节点已有收入，同一净额只扣一次。当前费用冲减导致可核准净额不足时明确待核，原核准金额不改写。新收入仍同时核全部收入上限和该节点上限；收入冲减仍关联原确认及其已有依据。

当前只生产原销售运输或独立服务合同节点。供应商应收仍须原接受委托、本企业收费／价税映射及自身受托履约来源，不能复制采购方完整报价。本模块也不以理赔赔款、退回、认损或货物位置已处置冒作已提供服务。

## 持久化及同事务入口

[业务仓储](mysql.ts)追加不可变核准；[独立收据](operations.ts)使用统一操作索引中登记的 `revenue_stage_approval`。原号查询由[根仓储](../../mysql.ts)关联独立表并调用该域解码器。

[056 迁移](../../../migrations/056-revenue-stage-approvals.sql)增加阶段核准和独立收据两表，分别关联原费用及统一索引。保存沿原执行器的租户写锁；业务依据、索引、收据和审计共同提交，唯一键冲突不覆盖、不换号。

唯一[工厂](services.ts) `createRevenueStageApprovalServices` 输出 `revenueStageApprovals`，所需原依赖为：

```ts
{
  execution,                         // 原 SettlementExecution，保留 Native 及租户写锁
  runner: settlementRunner,
  dependencies: { contextIn, orders, exceptions, handovers },
  nativeIn,
  repositoriesIn,                    // 返回同 native／store／tenantId 及 records／operations
  basePerformance: settlementRevenuePerformance.performance
}
```

`basePerformance` 引用原完整履约实例的方法。原 `SettlementSources.performance` 将销售订单和独立服务的费用交给 `revenueStageApprovals.performance`，有核准时消费该不可变净额及当前节点；没有核准时交原完整履约来源。这一读取复用原 Native，不再次进入 execution。核准引用留在原 `RevenueRecognition.performanceBasis.approval`，历史没有此字段不补写。

`receiptIn(principal, store, access, storedReceipt, chargeId?)` 供根原号入口直接参加同事务，核原办理人、真实独立operation、不可变核准正文及当前原费用业务权，再投影公开收据；历史金额不按后来的收入、节点或余额重算。

## 普通办理

[HTTP](http.ts)及[薄控制器](nest.ts)聚合到[子域](module.ts)，均沿operator原身份：

- GET `enterprises/:enterpriseId/settlements/charges/:chargeId/revenue-stage-approvals`，`settlements:read`。
- POST 同路径，`settlements:revenue`，财务凭据核准阶段净额。
- GET 同路径 `/operations/:operationId`，`settlements:read`，按原号核对结果。

[后台页](../../../admin/settlements/revenue-stage-approvals.tsx)读取真实节点及当前净额，显式核准后保存不可变依据。刷新来源冲突保留输入，未知结果只查原号；撤写权而保留合法读取权时仍可核对原收据。中心登记 `revenueStageApprovalPages`／`createPages`；从已读原费用可使用 `revenueStageApprovalAction`，不凭筛选文字自造来源。

[原收入表单](../../../admin/settlements/form.tsx)嵌入[阶段选择](../../../admin/settlements/revenue-stage-picker.tsx)，明确选入已核准原节点后只填写 `performanceId` 并标脏。金额和日期仍由财务核实，最终收入、岗位、业务范围及上限由原服务决定。未刷新完成、占位、失败或当前撤权时不释放缓存选项。

## 验证和边界

实际原履约方法计算100吨中交付40吨、60吨仍在途，不供整行收入；本财务服务凭据核准阶段净额3,000元，原收入方法在一次原执行器内确认1,000元，当前阶段余2,000元，超阶段累计金额拒绝。第二实际20吨节点不能把核准总额推过原费用净额；后续收入及节点不改变同号核准原收据。补成交报价的租户／主体一致性核验后，必要stdin内存冒烟加载166份源码通过，无真实连接或落盘，没有按数量比例计价。

实际 SQL、HTTP／Guard 和页面验收须在原宿主核对。供应商本方阶段、核准更正／撤销及合同完整财务义务不在此入口办理。
