# 当前款项资金读取

[模块贡献](module.ts)通过[服务工厂](services.ts)复用根已有的 `settlementRunner` 和延迟 `settlementMoney()`，由[只读服务](service.ts)调用原 [money.detailIn／prepaidFundingIn](../money.ts)。根[服务工厂聚合](../../subdomains/services.ts)提供同一 `settlementMovementFunding` 实例；不访问私有runner、不创建执行器、仓储、账表或另一套资金计算。

[HTTP定义](http.ts)与 [Nest控制器](nest.ts)经根[静态登记](../../subdomains/registry.ts)提供唯一operator GET：`enterprises/:enterpriseId/settlements/movements/:recordId/funding`。输入只含原企业、款项ID，沿原 `settlements:read`、身份与Native；不接受排除退款、填写金额或执行业务。当前财务成员、政府监管和运营范围继续由原runner及[逐业务复权](../read-authority/index.ts)决定，原款项及核销／退款关联在返回前后复权。

## 金额与来源

[返回合同](contracts.ts)分别保留银行账未核销／可退余额、受益分配占用、已结转预收用途、当前未核销上限和当前可退上限。后两项取原资金消费者的结果，不以浏览器浮点相减，不改原银行金额、核销、退款或历史收据。

已核实普通客户收款必须取得同Native的 `SettlementSources.prepaid.funding`；缺来源、金额不守恒或同次用途版本不一致时读取失败。供应商付款与原理赔追偿不套客户预收用途。`pending`、`unknown`和 `rejected` 的上限及占用字段为 `null`，待核计算的零值不表示已确认可用金额。

银行资金指纹与用途指纹分别保留，并生成本次组合来源指纹。原用途接点没有更新时间时，组合更新时间为 `null`，不拿银行时间冒充完整来源时间。

## 原详情消费者

[款项详情](../../../admin/settlements/detail.tsx)保留原银行账事实，以[资金面板](../../../admin/settlements/movement-funding.tsx)显示当前上限。面板绑定原企业、款项ID、精确修订及银行指纹；原详情或资金请求占位、刷新、失败、暂停时隐藏当前金额，不使用缓存金额继续办理。新银行来源与详情不符时先重读原款项。

用途变动不一定改变银行指纹，因此资金查询立即过期，原详情重新读取后须再核用途。原退款、核销、余款退还／双签结转导航及办理权限保持；读取上限不批准资金动作，不表示原全部义务已结清。该面板沿原详情，不新增菜单或独立页面。
