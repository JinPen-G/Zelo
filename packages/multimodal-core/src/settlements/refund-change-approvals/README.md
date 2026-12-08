# 企业退款金额核准

财务人员从已核实原收款选择一条原正向核销，填写原财务核准单号及行号、已核应退金额、业务调整及金额核准凭据。确认仍须当前企业 `settlements:refund`。原客户、合同、收费行、收款账户及办理人从本次原事务取得，不能由表单改写。同一企业的同一核准单号及行号只有一份不可变记录。运输变更接受和原资金上限只可供核对，批准金额由获权财务凭据确认。

[领域服务](service.ts)读取 [原款项资金](../money.ts)，同时限制实际可退款资金、选中原核销可退余额及已经核准而尚未用尽的金额。核准只写一份金额依据与审计收据。客户通过 [原款项和退款草稿](../refund-applications/README.md) 选择原依据，企业正式占额继续使用原退款。实际退款、失败、未知及反向核销由原钱款服务记录。未核销合同预收仍走 [完整最终义务及余款](../prepaid-balances/README.md)，本入口只核准已关联的正向核销。

## 接入现有中心

- [index.ts](index.ts) 导出 `RefundChangeApprovalService`。以原 `SettlementExecution`、同一 `SettlementContextRunner` 和 `SettlementMoneyService` 构造。`nativeIn` 返回原注册 Native，`repositoriesIn` 返回同一 `store/native/tenantId`、`records` 和 `operations`。`assertWriteIn` 须确认原退款写权限、准确操作号及原写锁。读取和正式核准不另开事务。
- [MysqlRefundChangeApprovalRecords](mysql.ts) 只追加业务表。[schema.sql](schema.sql) 是业务表候选，中心负责正式前进迁移、全域操作号登记及独立收据。`operations.operation` 查询全域操作号并明确 `absent/other/recorded`。`saveReceipt` 在同 Native 登记独立操作类别（建议 `refund_change_approval`）、不可变收据及审计。`receiptIn` 可从根原号在同一 Native 返回企业可读结果，核当前原办理人、原款项和不可变正文，无需新的办理权或重新核可退余额。业务行先追加，随后登记原号和独立收据；任一失败整笔回滚。业务表候选不对尚未登记的操作号添加即时外键。
- 在原 `SettlementSources.refundBases` 接此唯一实例的 `refundBases` 方法。来源只给本原收款已确认的使用范围与金额，原余款仍沿 `SettlementSources.refund`。该参加者不调用资金读或退款结果以形成循环。客户面仅投影可选编号、时间、范围及当前可申请上限。
- [HTTP](http.ts) 和 [Nest](nest.ts) 提供原款项下的读取、确认、按原号回读三个入口；`REFUND_CHANGE_APPROVAL_SERVICE` 注入上述同一实例。[后台](../../../admin/settlements/refund-change-approvals.tsx) 提供 `refundChangeApprovalPages()` 和 `refundChangeApprovalAction(enterpriseId, movement)`。在原资金详情传入已读真实款项并继承当前忙态。路由、权限、资产与正式包由中心一起登记。
