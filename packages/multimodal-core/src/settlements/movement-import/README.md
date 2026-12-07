# 银行凭证导入

[领域服务](service.ts)沿原 `SettlementExecution`、[财务上下文](../context.ts)和 [money.saveIn](../money.ts)逐行保存待核凭证。预检、重复来源和原号恢复共用[纯合同](contracts.ts)；上传、预检或保存都不证明到账，核实仍进入原款项业务动作。金额使用原精确字符串，空值不作零。

## 根服务与普通入口

[根服务](../../service.ts)通过[独立工厂](../../subdomains/movement-import-services.ts)提供唯一 `settlementMovementImport` 实例。[子域贡献](../../subdomains/movement-import-module.ts)、[纯HTTP接点](../../subdomains/movement-import-http.ts)与 [Nest控制器](../../subdomains/movement-import-nest.ts)将两条原路由接到同一实例：

- `POST enterprises/:enterpriseId/settlements/movement-import/preview` 调用 `preview`，按原1～500行合同保留坏行并给出逐行反馈，不写业务。
- `POST enterprises/:enterpriseId/settlements/movement-import` 调用 `save`，一行进入一次原Native写事务、租户写锁及原操作收据。

两个入口要求当前operator的 `settlements:money`，领域再核当前财务岗位、企业及 `settlements:read`；监管与独立运营读权不授予导入。金融办理沿原生命周期，不创建新的运输业务。根实例直接消费原财务来源，不另在结算门面构造第二个导入实例。

## 原来源、保存与恢复

同企业、账户、收付方向和银行原流水号决定唯一原操作。预检返回原操作号和来源指纹；保存重读当前账户、主体、原业务／理赔依据及修订后核该指纹。同源异内容、重复行或已登记银行号拒绝，不覆盖既有款项。原流水号保留在凭证说明，`bankReference`和 `verifiedAt`仍为空，保存结果为第1版 `pending`。

原收据是当次历史。后续核实或改动不替换它；原指纹、企业、款项和当前业务权不足时不能把相同来源认作已保存。标准预检保留坏行，因此HTTP文档投影允许原始行值，保存仍使用完整严格单行合同。

[原收付工作台](../../../admin/settlements/index.tsx)挂载[导入面板](../../../admin/settlements/movement-import.tsx)，通过 [CSV解析](../../../admin/settlements/movement-import-csv.ts)及[顺序保存与恢复](../../../admin/settlements/movement-import-save.ts)先预检再逐行办理。失败或失应答停止后续行，原会话存储只留待核操作号，不保存CSV、账户正文或凭据。

当前原办理人用原 `/operations/:operationId` GET回读；它沿当前 `settlements:read`、原身份／企业／请求寿命和原收据目标，写权限锁不阻止合法回读。保存、预检及其响应继续要求原导入写权。没有记录、结果未知、撤权、旧寿命、收据不符或存储清除失败均保留原号，不生成新号或自动重发。

其他当前财务办理人可用[原文件预检恢复](../../../admin/settlements/movement-import-recovery.ts)核同源原文、原流水号及唯一已保存款项；通用原收据仍只向原actor开放。只有当前受权预检确认该原号对应唯一 `existing` 行才解除该号待核，预检 `ready` 不表示原操作未执行，也不自动保存下一行。

本模块不创建资金确认、银行渠道、导入账表或新的操作结果类型。宿主身份、Core授权／数据版本、Native事务和既有款项核实边界继续生效。
