# 外部系统接入页面

## 租户第三方登录

宿主选装 `FederationSettingsPage`、`FederationLoginPage`、`EnterpriseAccountPage`，并给唯一浏览器会话启用 `federation`。将前者传入原应用的 `federationSettingsPage`，在 `/settings/social-login` 提供独立管理入口；另外两项沿下方示例传入。设置页在原租户集成管理权限下提供Google、Apple、微信网站登录及GitHub参数和启停；最多启用三种，每种一个应用。企业OIDC/SAML单独管理。普通成员通过“登录账号绑定”证明已有本地账号，不需要管理配置的权限。

只有带租户编码的URL显示该租户实际启用的社交按钮；通用登录页保留密码登录，不显示预览占位按钮。回调返回固定租户登录页，显式完成一次票据交换；失败不清除另一现有会话，不自动重试。延迟返回、取消、切账号和宿主销毁均不能接纳旧身份；已获得的孤儿回执沿原注销撤销。配置表单、按钮状态、错误提示和容器均使用底座UI/token。

`@rental-os/platform-admin/external-integrations` 提供服务身份、双向Webhook、连接器目录、当前宿主接口文档和企业登录管理页。宿主在原 `createPlatformAdminApplication` 的 `externalIntegrationsPage` 选项启用；页面复用同一个 `AdminRuntime`、原会话查询缓存、UIArc和租户管理权限。未装配的宿主不增加导航或协议入口。

管理页使用 `/settings/external-integrations`，本人企业身份绑定使用 `/settings/enterprise-login`。服务身份范围和Webhook事件字段只从静态登记目录选择，服务端仍逐次核原租户、Core、对象和字段权威。SMTP配置、连接检查和投递结果转到原第三方集成及寄件入口，不建立第二份配置或消息账。

连接器的配置入口携带能力／提供方，直接定位当前原目录中的配置抽屉；投递结果进入 `/tenant/dispatch`，仍由原寄件服务核权。入口显示与点击时均核当前会话，租户配置和结果页各自使用原权限规则。外部接入页要求原租户成员的完整数据范围和集成管理权限，不沿当前Core权限或页面参数放行。

宿主可通过静态 `sections` 属性只贡献实际装配的页签，例如 `<ExternalIntegrationsPage sections={["connectors", "api"]} />`；默认提供服务身份、Webhook、连接器、接口文档及企业登录五个页签。参数不装配服务端、不授予权限，也不能从查询参数启用未选装页签。当前普通Rental＋CRM宿主登记SMTP连接器读取、原配置／结果路径及当前API文档，服务身份和Webhook仍按原显式选装条件开启。

## 当前宿主接口文档

`?view=api` 通过原 `AdminRuntime.request("/openapi.json", { responseFormat: "raw-json", signal })` 读取同一API宿主的原始OpenAPI。公共浏览器请求支持此GET选项，默认业务信封解包不变；自定义Runtime也须实现该选项，否则文档页保持读取失败。页面复核当前租户集成管理权限、会话代次和取消，不读取凭据或建立第二个HTTP客户端。

[目录与详情](ApiDocumentation.tsx)支持按名称／路径／操作标识搜索、按调用身份及HTTP方法筛选，并显示原声明的不可用和schema缺项。服务身份分类只认明确的service声明；授权范围目录不生成HTTP路径。未选装服务接口时显示“当前宿主未声明服务凭据接口”，不会把内部operator接口当成服务调用入口。目录可见只是公开合同资料，实际部署、Core、对象、字段和原身份仍由每次调用核验。

查看合同使用当前目录中的精确方法和路径，刷新保留定位；缺失或重复定位参数返回明确提示。详情展示原参数、请求体字段、响应码、认证／权限及完整定义，不代发调用。复制只包含当前接口、路径级参数、安全声明和可达的组件定义；[投影器](api-document.ts)有界遍历本地引用，保留循环schema，不访问远程引用。缺件或外部引用会列出并停用完整合同复制，不能误报已齐备。文档中的路径、HTML和URL始终只作文本／JSON呈现，不作为执行入口。

服务接口使用独立令牌和`X-Zelo-Tenant`，不能复制浏览器登录token作为服务凭据。业务超时、取消、5xx及unknown仍按原操作号、requestId和原收据核对，不换键重发。页面查看、资料复制、静态编译和浏览器验证均不证明外部服务已连接或完整调用链已通过。

## 凭据与提交恢复

### Webhook原记录接手

出站投递和入站回执列表的编号进入单条详情，地址为`?view=webhooks&section=deliveries&record=<原投递UUID>`或`section=receipts&record=<原回执UUID>`。完整刷新仍读取同一记录；读取不依赖列表当前页，也不因当前连接版本更新而改写历史目标版。重复、非法或与连接配置混用的定位参数显示明确提示，不发详情请求。没有装配Webhook的宿主仍不出现此入口。

详情沿当前会话、同一HTTP和原租户完整集成管理权读取`/platform/webhooks/deliveries/:id`或`/receipts/:id`。出站分别显示运输和业务结果、原目标版本、原因代码、次数、HTTP状态、时间及接收方回执编号；入站显示原发送投递、事件和业务处理状态。接收方回执编号只作原外部引用，不拼成本地回执路由。页面不返回报文、签名密钥或业务结果引用。

“刷新原记录”只读平台持久账；“查询原结果”沿原核对操作，仍需当前服务与对象权限。入站“处理已接收报文”须显式确认，并复用原派发标记；已派发unknown只读原动作键。详情不提供新键重发或自动推进。服务端撤权、缺记录和读取失败显示原错误，不将失败当作无业务结果。前端unknown保护和读取证据不代替真实外部协议或持久业务链验收。

### 一次凭据与命令

创建与轮换的凭据只在当前组件一次呈现；列表、查询缓存和浏览器存储不保存秘密。关闭显示、离开路由或切换身份后丢弃该组件状态。联邦更新只预填非秘密摘要，新版本重新提交完整可信配置。未保存的编辑须确认放弃；服务凭据轮换／恢复及签名密钥导入／轮换也沿公共未保存和在途离页保护，成功回执后才清理草稿。提交中的编辑不能当成已取消的业务操作。

写请求不自动刷新认证后重放。异步回调实际派发前再次核原会话、权限和页面寿命；排队期间换身份、撤权或离页的操作不会发出。网络失应答同步锁住旧回调的再次提交，并显示结果待核，先刷新原记录或读取原回执；已收到成功回执后列表刷新失败仅提示重新读取，不把已确认写入改称未知。Webhook运输接收和业务结果分别展示，unknown只查询原键。

企业登录页需要同一浏览器会话工厂显式设置 `federation: true`，并由宿主开启相应服务端选装。`session.federation.exchange(signal?, tenantCode?)` 未给租户编码时只请求当前同源 `/api/auth/federation/exchange`，租户专页则请求精确的 `/api/auth/federation/tenant/<编码>/exchange`；`recover(input, signal?)` 使用原 `/api/auth/federation/recovery`。票据只由HttpOnly cookie携带，不接页面token或任意登录URL。迟到响应不采用新身份；确实收到的新刷新凭据沿原logout撤销，网络失应答不谎称已撤销。维护恢复是显式入口，联邦失败不会自动回退密码。

## 宿主启用三个页面

在原宿主创建唯一会话和公共应用的位置增加以下贡献，保留原 `storageKey`、品牌、Core页面及其它选装项。三个页面分别提供管理、本人绑定和协议返回后的登录；只设置 `externalIntegrationsPage` 不会自动注册后两项。

```tsx
import { createBrowserAdminSession } from "@rental-os/platform-admin/runtime";
import { createPlatformAdminApplication } from "@rental-os/platform-admin/application";
import {
  ExternalIntegrationsPage, EnterpriseAccountPage, FederationLoginPage
} from "@rental-os/platform-admin/external-integrations";

// 沿宿主原有这一处创建，不另外新建 session、Router 或 token storage。
const session = createBrowserAdminSession({
  baseURL: "/api", storageKey: "zelo-admin", federation: true
});
const application = createPlatformAdminApplication({
  session, brandName: "Zelo", brand: "Zelo",
  externalIntegrationsPage: ExternalIntegrationsPage,
  enterpriseAccountPage: EnterpriseAccountPage,
  federationLoginPage: FederationLoginPage
});
```

示例中的 `storageKey` 和品牌替换为宿主原值，其余已有应用参数继续传入。后台与 `/api` 须同源；跨域API即使配置了CORS，也不满足联邦票据交换要求。服务端须同时显式选择 `federation` 并固定相同 `publicOrigin`；此页面配置不创建联邦提供方、租户权限或数据库表。

管理员在 `/settings/external-integrations` 选择“企业登录”，成员在 `/settings/enterprise-login` 发起本人绑定。普通 `/login` 显示企业入口；`?method=password` 仅显示原密码界面，服务端仍执行当前密码政策。回调 query 只决定显示绑定完成或票据交换页面，不是认证证据；只有原会话交换成功后才进入已登录状态。[Keycloak首次配置与绑定步骤](../../../../platform-server/src/modules/federation/README.md#首次接入从提供方配置到成员登录)

OIDC/SAML提供方、首次绑定、撤销及最长15分钟本地会话界限见[服务端联邦说明](../../../../platform-server/src/modules/federation/README.md)。本地页面渲染、真实IdP协议、正式数据迁移与目标环境启用是不同证据，不能互相替代。
