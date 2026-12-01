# 外部系统接入页面

`@rental-os/platform-admin/external-integrations` 提供服务身份、双向Webhook、连接器目录和企业登录管理页。宿主在原 `createPlatformAdminApplication` 的 `externalIntegrationsPage` 选项启用；页面复用同一个 `AdminRuntime`、原会话查询缓存、UIArc和租户管理权限。未装配的宿主不增加导航或协议入口。

管理页使用 `/settings/external-integrations`，本人企业身份绑定使用 `/settings/enterprise-login`。服务身份范围和Webhook事件字段只从静态登记目录选择，服务端仍逐次核原租户、Core、对象和字段权威。SMTP配置、连接检查和投递结果转到原第三方集成及寄件入口，不建立第二份配置或消息账。

创建与轮换的凭据只在当前组件一次呈现；列表、查询缓存和浏览器存储不保存秘密。关闭显示、离开路由或切换身份后丢弃该组件状态。联邦更新只预填非秘密摘要，新版本重新提交完整可信配置。未保存的编辑须确认放弃；提交中的编辑不能当成已取消的业务操作。

写请求不自动刷新认证后重放。网络失应答显示结果待核并锁住再次提交，先刷新原记录或读取原回执；已收到成功回执后列表刷新失败仅提示重新读取，不把已确认写入改称未知。Webhook运输接收和业务结果分别展示，unknown只查询原键。

企业登录页需要同一浏览器会话工厂显式设置 `federation: true`，并由宿主开启相应服务端选装。`session.federation.exchange(signal?)` 与 `recover(input, signal?)` 只请求当前同源 `/api/auth/federation/exchange` 和 `/recovery`；票据只由HttpOnly cookie携带，不接页面token或任意登录URL。迟到响应不采用新身份；确实收到的新刷新凭据沿原logout撤销，网络失应答不谎称已撤销。维护恢复是显式入口，联邦失败不会自动回退密码。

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
