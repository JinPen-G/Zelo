# 服务身份

`@rental-os/platform-server/service-identities` 提供租户服务身份及静态 HTTP 操作。原人类会话管理它，实际调用使用独立的 `kind: service`、`audience: service` 主体；不会创建 User、签发人类 JWT，或把负责人填入当前 `userId`。客户、员工和 SaaS 入口不接受服务凭据。

## 装配与当前权威

从 [正式合同](../../../../core-contracts/src/service-identities.ts)登记 `CoreServiceIdentityAuthority`，分别实现同一原事务的 `assertGrant` 和 `assertCurrent`。负责人、当前 Core 开通、对象、字段、数据可读版本和批准仍由该 Core 判断；授权目录不证明已获调用权。`purpose: business` 用于新动作，`original_receipt` 只读原结果，不能借停用后的恢复发起新动作。

`createPlatformServiceIdentities({database, authentication, commerce, participants})` 消费原 Auth 仓储、同一数据库和正式 `PLATFORM_COMMERCE`。宿主在 `PlatformServerModule.register({commerce:{serviceIdentityAuthorities:[serviceIdentityCommerceAuthority()]}})` 登记服务身份占用事实，再把同一运行实例交给 `PlatformServiceIdentitiesModule`。默认缺经营政策返回 unavailable，旧订阅的 `managed:false` 不表示无限额度。创建/恢复、原占用和凭据同事务；超限整体回滚。撤销释放占用，轮换不改变原 `acquiredAt`。显式 `releaseExpired` 每轮至多处理20项，保存原审计和结果引用。

`ServiceHttpOperation` 由宿主静态给出精确 Core、操作、版本、输入解析和 `invoke(originalTx, lease, value)`。`withServiceIdentityGuard` 只处理登记的 POST 路由 `/api/integrations/services/:core/:operation/v:version`，其他路径保留原 Guard 并拒绝服务令牌。执行前后核当前服务身份和原 Core 权限；业务必须调用已有正式动作和幂等收据，不能增加第二执行账。

公共 selected 宿主通过 `PlatformHostContribution.serviceIdentities` 接入，默认不挂载服务路由。配置管理在 `/api/platform/service-identities`，要求当前租户完整 `system:integration:manage`。管理页沿同源 [HTTP](http.ts) 与 [OpenAPI](openapi.ts)；`catalog` 只发现已静态登记操作。

平台来源单独登记 `participants.platform: PlatformServiceIdentityAuthority[]`。其范围使用 `{kind:"platform", source, operation, version, fields, objects}`，Core原范围仍使用 `coreId`；`platform:commerce` 仅是内部索引，不能传入Core授权。正式经营事件可从同一 `PLATFORM_COMMERCE` 的 `events.serviceIdentityAuthority()` 登记7种事件type/version和原4字段；它在同一事务复核管理者、负责人当前 `rental-os:subscription:view`、对象与原事实。负责人只代表委托读权，调用和审计仍是独立service主体。静态HTTP动作继续只接受原明确Core路由，平台来源并未获得通用HTTP执行权。

## 凭据和恢复

创建/轮换只返回一次 `zsi1` 令牌，数据库仅保存摘要；最长90天，旧钥过渡最多10分钟，再次轮换不会累计旧钥。更新负责人或范围撤销全部旧凭据，必须显式轮换。撤销后即时按当前原账拒绝；恢复也只发新钥，不复活旧令牌。请求须携带唯一 `Authorization: Bearer …` 和 `X-Zelo-Tenant`，租户字段仅用于定位，不能授予访问权。

创建、轮换和恢复在开启事务前沿[公共有界异步派生](../../common/password.ts)准备随机凭据，事务内仍复核管理者、当前版本、期限和权益后才持久化；计算失败不开始业务写入。静态HTTP入口在事务外调用 `prepareCredential`，Guard与Controller仅在同一请求、同一令牌和租户下复用计算结果，调用前移除请求缓存。每次事务通过 `withPreparedCredential` 重新读取租户、身份、凭据摘要/撤销/期限、负责人、范围及Core权威，执行前后原复权与审计保留。准备句柄只被创建它的服务实例识别，不包含授权，不接受客户端自报摘要；请求结束后不跨请求缓存身份或权限。

自定义宿主使用同样的“事务外准备→原事务内复权与执行”接点。旧 `withCredential` 保留同步计算以兼容既有调用者，不应把异步队列放进已持锁事务。原 `zsi1` 格式与摘要算法保持，现存凭据无需重发或迁移；共享队列满或等待到期返回503，不自动重做业务动作。

`prepareCredential(authorization, tenantId)`先用无行锁的短查询筛除不存在、撤销、到期或停用租户的凭据，结束查询事务后再占用公共计算队列；执行事务仍重读全部当前权威。这会增加一次只读查询，不将查询结果当授权。旧端口也保留先拒绝无效记录再计算的顺序；随机凭据ID不会触发昂贵派生。

HTTP适配保留Node原始请求的 `rawHeaders` 或 `headersDistinct`，在Guard分流及服务调用前拒绝重复的认证／租户头。Node默认会丢弃重复 `Authorization`，只转交规范化 `headers` 的自定义适配必须先在原请求处完成唯一性校验，不能以剩下的单个值证明未发生重复。[Node请求头规则](https://nodejs.org/docs/latest-v24.x/api/http.html#messageheaders)

审计使用 `serviceId`、凭据或连接引用、Core/操作/版本和对象引用摘要，原业务执行人不会被伪装成人类负责人。列表不返回令牌摘要。Webhook 的连接认证沿 `withConnection` 复用同一身份、占用和 Core 权威，没有第二凭据权限表。

列表仍按身份ID分页，每页最多50项；每项凭据历史按创建时间、ID倒序最多20条，空历史保留空数组。沿同一管理事务先取得本页，再用MySQL 8.4的[LATERAL派生表](https://dev.mysql.com/doc/refman/8.4/en/lateral-derived-tables.html)逐项限量读取，保留与原历史索引相配的租户/身份筛选和排序，并以绑定的[JSON成员判断](https://dev.mysql.com/doc/refman/8.4/en/json-search-functions.html#function_json-contains)限定原页ID；不拉取整租户历史或令牌摘要。非空页固定3次数据查询，空页1次，另加原管理身份的前后检查；共用一次数据库时钟投影状态。查询次数减少不代表实际SQL延时或整个平台的加速倍率，真实执行计划和负载须单独核验。

服务身份、凭据、经营占用和原操作/通知/事件账须一致备份。恢复默认停外发，先核原租户/成员/Core授权、经营政策及 SecretBox；unknown 只读原收据。仅恢复身份行不证明旧外部动作未执行，不换键补做。

持久化随公共数据 `0.1.14` 第19迁移交付：`service_identities` 与 `service_identity_credentials`。服务ID/凭据ID及token摘要唯一；原负责人外键和连接/版本引用阻止直接删除被使用身份。撤销/到期释放额度但保留历史身份与审计，旧令牌不会被恢复。主体永久删除须先由所属业务解除原连接/结果引用，不能用TTL删除代替撤销。
