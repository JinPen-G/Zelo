# 自动化管理页

正式出口 `@rental-os/platform-admin/automation` 提供 `AutomationPage`。宿主须同时选择同源受权 `/api/platform/automation` 后端和0.1.11数据计划，再在 `createPlatformAdminApplication` 传 `automationPage: AutomationPage`；默认不替宿主启worker。实际例为[records后台](../../../../example-records-core/host/admin/src/main.tsx)。

[页面](AutomationPage.tsx)沿原会话展示规则、执行、来源事件与本人通知；[表单](RuleForm.tsx)消费静态事件/动作目录、同源规则校验与现有表单组件。草稿保存、摘要校验、发布分开；不允许自由脚本、HTTP/SQL或任意动作。计划明确时区、DST缺失/重复时刻、有限补跑和重叠政策，可先预览。修改既有规则创建新发布版，原实例保留原版。

`/settings/automation`仅当前获权租户运营账号可见。SaaS身份不会变成租户委托，前端可见性不替代API/Core当前授权。只读查询取消或迟到不发布其他会话结果；所有写请求关闭自动认证重试。保存/发布失应答须返回列表读当前记录，原动作unknown只读同键结果。按新版本重新处理另须确认新版本/摘要，先保存原请求定位，失应答后只读该请求；不存业务正文或令牌。

执行详情区分取消请求和已取消、明确失败和unknown、未派发恢复和原结果核对。推进一轮、暂停/恢复派发均需明确确认并等待真实Promise，worker默认关闭时页面如实显示。列表使用有界游标，可见页为空而仍有下一页，不把当前页当全部数据。中文/英文、窄屏布局、原主题及动效沿公共后台。

完整权限、持久化、保留及恢复约束见[服务端说明](../../../../platform-server/src/modules/automation/README.md)。
