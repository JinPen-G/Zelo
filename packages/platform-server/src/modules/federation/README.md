# 企业联邦登录

OIDC与SAML是原Auth的显式选装。仅现有tenant成员可登录；外部邮箱、姓名、角色claim不建本地账号、不合号、不赋角色，SaaS与员工/客户分面保持原入口。先通过原密码或原受权邀请取得本地账号，再在当前原会话发起绑定；邀请不直接等于外部身份授权。

## 宿主接入

从`@rental-os/platform-server/federation`调用`createFederationSessionBridge()`一次，将其`runtime`同时导入原`PlatformServerModule`及`PlatformFederationModule`。原公共模块的`authSessionExtension`工厂注入同一`token`，返回这一个`FederationSessionAuthority`。联邦HTTP工厂调用`createPlatformFederation`，明确供给同一原数据库、`PlatformAuthenticationRepository`、`PlatformAuthService`、`SecretBox`、上述sessions与固定`publicOrigin`。

宿主用`withFederationGuard(originalGuard)`只放行已登记协议入口，`withFederationHttpAccess`包原受权HTTP，`createPlatformFederationOpenApi`合并同源文档。公共宿主从`createSelectedPlatformAppModule`的`federation`静态选项装配；未选装没有联邦路由，也不查询联邦表。协议入口仍须原限流表；启用前须完成正式公共数据迁移。选装代码不从HTTP或清单加载，不创建第二JWT、账号或数据库权威。

同根的自动化、协作和维护诊断读取共享原 `PlatformAuthenticationRepository`，包括其联邦会话参加者；显式MySQL身份读口与登录/刷新一样拒绝缺参加者的 `zf1.` 会话，已装配时每次在原事务核当前绑定。身份一致不扩大权限：租户联邦成员仍须各入口原权限，不能读取要求SaaS及 `system:params:manage` 的维护诊断。旧默认主体读法继续核原会话撤销和绝对期限；自定义宿主须传同一个认证仓储，不能另建缺参加者的仓储读取联邦身份。

生产回调必须是固定HTTPS origin；SAML使用Secure、HttpOnly、SameSite=None浏览器状态cookie。OIDC使用Code＋S256＋state/nonce，SAML为SP发起、签名请求、双签名响应/断言、InResponseTo及持久NameID。回调只303到同源`/login`，短票据放HttpOnly cookie；页面随后同源POST`/api/auth/federation/exchange`，由原Auth创建会话。所有协议网络等待在数据库事务外，最终身份/配置/绑定再次在原事务复验。

## 配置、轮换和管理

管理前缀`/api/platform/federation`要求本租户原operator会话与`system:integration:manage`；本人绑定不要求管理权。`/api/openapi.json`提供同源请求约束。

- 新配置默认停用。管理员固定发行者、回调/客户端、最长900秒会话和最长30天元数据有效期；元数据真实拉取后核发行者、端点与证书，SecretBox加密保存私料。不得用不可信XML或浏览器传来的claims替代协议核验。
- 每次修改发布不可变配置版，要求当前revision；旧流程失效。换发行者须新建提供方和显式绑定，不能把旧subject转到新IdP。列表不返回客户端密钥、SP私钥、断言、外部subject或IdP token。
- OIDC仅同origin发现/token/JWKS并由成熟库校验签名；IdP轮换JWKS后按真实发布读取。SAML新/旧证书须均在当前受信元数据，最多2张，旧证书重叠最多24小时；证书有效期覆盖各自使用窗口。证书/SP私钥不匹配或过期拒绝。
- 管理员撤销绑定或停用提供方时，在同一原事务撤销关联`auth_sessions`。恢复只允许明确恢复原绑定、原成员和原稳定subject，不复活旧会话；成员仍须重新完成真实IdP登录。
- 本地联邦会话的绝对期限涵盖所有refresh，不能续成30天。会话ID的`zf1.`来源标记随刷新保留；关闭选装、关联缺失、当前绑定失效均拒绝，不能按普通密码会话接受。会话ID仍是原Auth的opaque标识，不充当业务授权或幂等键。

## 撤销与维护恢复边界

本地撤销即时沿原会话权威生效。首版不承诺IdP back-channel logout：外部停用在下一次IdP认证或本地绝对期限（最多15分钟）时阻断，页面须显示此界限。登出沿原会话撤销，不声称同时退出IdP。

启用`maintainers_only`密码政策前，必须明确登记1至5位仍有效的本租户维护成员，并已有可用企业登录；它撤销原普通operator会话。维护者通过显式`/api/auth/federation/recovery`携原密码恢复，沿原失败锁与审计；普通密码入口不自动降级，SaaS账号不借此取得租户身份。绑定/政策读取与撤销始终复核当前原身份，不能仅凭旧管理页面继续。

## 运输、数据与恢复

默认只允许公开HTTPS443，DNS解析拒绝私网/保留地址，实际连接固定已核IP，不跟重定向，不转发Cookie或代理凭据。独占合成环境可由静态宿主源码限定最多8个精确origin及IP；环境变量、租户配置和请求不能放宽生产规则。元数据、响应大小和等待均有界。公共协议入口沿原持久限流桶按实际代理政策确认的地址计数，存储失败不退回内存无限放行。

备份须一致包含提供方/不可变版本、稳定绑定/政策、原会话关联与SecretBox必要密钥；流程私料、协议重放和原会话不等于可恢复的长期凭据。恢复空目标先停协议登录，撤销恢复的联邦会话/流程，并重新核元数据与外部绑定后再开启；不能重放快照中的票据或把IdP当前角色代入历史授权。原用户、角色、审计与会话账不另建副本。

公共数据 `0.1.14` 第19迁移提供7个 `federation_*` 模型：providers、provider_versions、bindings、flows、sessions、policies、replay。稳定身份摘要按租户/提供方唯一，票据摘要唯一，会话关联指向原AuthSession；原用户与提供方/绑定依赖不能直接级联删除。`POST /api/platform/federation/prune` 接受空对象，沿当前管理会话与原Tenant锁每类至多50条，清理已过协议有效期且再保留1小时的流程/票据、重放项和已撤销或过期原会话的过期关联；不删活跃会话、稳定绑定、配置、政策或审计。联邦会话的 `zf1.` 标记仍使缺关联拒绝，清理不会恢复普通密码身份。永久删除须由原用户/租户生命周期核定依赖。

## 协议实现和许可

使用固定`openid-client@6.9.1`（[官方源码](https://github.com/panva/openid-client)，MIT）和`@node-saml/node-saml@5.2.0`（[官方源码](https://github.com/node-saml/node-saml)，MIT）；XML元数据仅用`xml2js@0.6.2`（MIT）做有界解析，签名和协议仍由node-saml负责。`@types/xml2js@0.4.14`仅用于类型。随npm锁保留这些包及传递依赖原LICENSE；其中`sax`为BlueOak-1.0.0，不把它改标MIT。

沿项目Node最低22.12和锁定24.13.0：openid-client为ESM，CommonJS的require(esm)要求Node22.12及以上；不能在更早Node仅凭TypeScript转译通过声称支持。独占真实IdP的协议验证、真实页面、数据库迁移和生产启用分别核收，离线XML/token不构成登录验收。
