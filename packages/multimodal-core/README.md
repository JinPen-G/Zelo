# 多式联运 Core

在 Zelo 原公共后台内办理企业入驻。企业是当前市级租户内的法律主体，不是独立 SaaS 租户。当前 `0.1.0` 是开发候选，包含企业申请、政府审核、原账号授权核对后开通、停用／恢复新增业务、企业成员关系及原收据查询。运输、财务、客户、承运商、资格和 Agent 尚未交付，不代表完整业务版本。

## 接入与入口

- [HTTP 合同](src/http.ts) → [Nest 适配](src/nest.ts) → [领域服务](src/service.ts) → [MySQL 仓储](src/mysql.ts)。输入、API 文档和原 Guard 登记来自同一合同。
- [正式宿主适配](src/platform-host.ts)复用原 `PlatformPrincipalAuthority`、`PlatformCoreAccess`、Auth／ALS、权限及租户绑定。每次业务事务先核身份、租户授权、成员分配、部署准入、绑定和数据范围，再核企业关系；提交前复权。
- [后台贡献](admin/index.tsx)通过 `@rental-os/platform-admin/core` 使用原页面、列表、表单、请求及未保存保护；主题、登录、路由和 QueryClient 由底座管理。
- [API 宿主](../../apps/multimodal-api/README.md)和[后台宿主](../../apps/multimodal-admin/README.md)选择同一标准包、清单及部署锁。接入合同见[公共 Core 手册](../core-contracts/README.md)。

## 身份与业务规则

登记申请保存企业法定名称、信用代码、联系人和人工材料归档依据。审核未通过后，原办理人可补充资料并重新提交；旧审核结果保留在原收据，重提不会继承批准。联系人不会自动创建公共账号、客户身份或企业成员。信用代码只做格式和同租户唯一性检查；没有工商系统验证结果。

政府审核通过后保持“待账号开通”。已有公共账号管理人员在原入口准备账号、完成首次改密并分配本 Core，政府开通人员再核账号归属、企业读取权限、实际数据范围和企业委托证据，写本 Core 的管理员关系。目标账号无法读取该企业时拒绝开通，不能自动扩大其范围。此操作不创建账号、不赋 `system:user:manage`、不修改公共角色或租户。政府监管读取权限独立于审核、开通和停用权限，不能据此执行企业经营动作。

`enterprise:read` 仍受本人／组织范围及企业成员关系限制；全平台政府读取还要求 `dataScope=all` 和对应开通或监管权限。租户范围无法解释的空间／地点限制拒绝进入，不能回退为全量。没有 Core 授权、成员分配或绑定时拒绝业务。

[企业成员页面](admin/members.tsx)提供管理员、业务、调度、运输作业及财务关系的关联、角色变更和撤销。每次启用须核原账号及Core分配、可读取本企业的数据范围；只有当前企业管理员且具备 `members:read/manage` 可以办理，政府全局读取不获得此执行权。保留至少一名管理员；撤销只关闭当前关系，原委托依据和操作结果保留。企业角色限定职责，不授予任何公共权限。公共账号／组织标识按原不透明字符串读取，不假设为UUID。 页面沿Rental的公共交互模式：列表主操作在页头，企业档案使用RecordDetailLayout／RecordFacts，成员短编辑使用公共Modal侧窗、SaveButton及未保存保护；保存后完成侧窗退出即可继续办理，刷新始终读取原服务。

一次写入保存稳定操作号、请求摘要、对象修订、不可变原收据及平台审计。同号同内容返回原结果，同号不同内容冲突。网络失败保持未知，只核原收据；没有收据不证明未执行。停用企业不删除成员、历史或原责任。

## 数据和标准包

[初始迁移](migrations/001-enterprises.sql)与[成员迁移](migrations/002-members.sql)使用独立 `multimodal_*` 表，并沿原 `_prisma_migrations` 组合账。数据版本为 `0.1.1`；追加迁移扩展公共身份字段、成员角色与修订以及原成员操作快照，不覆盖初始SQL。旧成员的未知变更时间保留空值。正式结构观察由公共 `mysqlStructureFromMigrations`／`readMysqlPhysicalData` 核列、索引、约束、外键与 InnoDB 引擎；应用不自动建表或执行迁移。当前迁移依赖 MySQL 8 和部署环境默认 InnoDB；非 InnoDB 实际表不会通过准入。

Node 22.12～24、底座 `0.3.x`、Core 协议 `0.1.1` 是本候选声明范围；npm 工作区包元数据版本与协议版本不同。编译使用工作区锁定依赖，不复制其他树生成物。

```sh
npm run build -w @rental-os/multimodal-core
npm run lint:admin -w @rental-os/multimodal-core
node packages/multimodal-core/dist/metadata.js package <仓库HTTPS地址> <已提交完整SHA> <底座固定来源JSON> <新包.tgz>
```

打包入口沿本仓工单示范的 MIT 标准包收集方式，只取显式资产，生成清单、OpenAPI 和固定来源 `CORE_GUIDE.md`，检查迁移摘要和包闭合性；不会安装或执行包内脚本。不打包根私有 `docs/`。源码、标准包检查、类型检查均不能代替实际授权链、持久化、浏览器验收或生产放行。
