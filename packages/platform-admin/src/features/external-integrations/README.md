# 外部系统接入页面

`@rental-os/platform-admin/external-integrations` 提供服务身份、双向Webhook、连接器目录和企业登录管理页。宿主在原 `createPlatformAdminApplication` 的 `externalIntegrationsPage` 选项启用；页面复用同一个 `AdminRuntime`、原会话查询缓存、UIArc和租户管理权限。未装配的宿主不增加导航或协议入口。

管理页使用 `/settings/external-integrations`，本人企业身份绑定使用 `/settings/enterprise-login`。服务身份范围和Webhook事件字段只从静态登记目录选择，服务端仍逐次核原租户、Core、对象和字段权威。SMTP配置、连接检查和投递结果转到原第三方集成及寄件入口，不建立第二份配置或消息账。

创建与轮换的凭据只在当前组件一次呈现；列表、查询缓存和浏览器存储不保存秘密。关闭显示、离开路由或切换身份后丢弃该组件状态。联邦更新只预填非秘密摘要，新版本重新提交完整可信配置。未保存的编辑须确认放弃；提交中的编辑不能当成已取消的业务操作。

写请求不自动刷新认证后重放。网络失应答显示结果待核并锁住再次提交，先刷新原记录或读取原回执；已收到成功回执后列表刷新失败仅提示重新读取，不把已确认写入改称未知。Webhook运输接收和业务结果分别展示，unknown只查询原键。

企业登录页需要同一浏览器会话工厂显式设置 `federation: true`，并由宿主开启相应服务端选装。`session.federation.exchange(signal?)` 与 `recover(input, signal?)` 只请求当前同源 `/api/auth/federation/exchange` 和 `/recovery`；票据只由HttpOnly cookie携带，不接页面token或任意登录URL。迟到响应不采用新身份；确实收到的新刷新凭据沿原logout撤销，网络失应答不谎称已撤销。维护恢复是显式入口，联邦失败不会自动回退密码。

OIDC/SAML提供方、首次绑定、撤销及最长15分钟本地会话界限见[服务端联邦说明](../../../../platform-server/src/modules/federation/README.md)。本地页面渲染、真实IdP协议、正式数据迁移与目标环境启用是不同证据，不能互相替代。
