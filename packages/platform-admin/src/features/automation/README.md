# 自动化管理页

正式出口 `@rental-os/platform-admin/automation` 提供 `AutomationPage`。宿主须同时选择同源受权 `/api/platform/automation` 后端和0.1.11数据计划，再在 `createPlatformAdminApplication` 传 `automationPage: AutomationPage`；默认不替宿主启worker。实际例为[records后台](../../../../example-records-core/host/admin/src/main.tsx)。

[页面](AutomationPage.tsx)沿原会话展示规则、执行、来源事件与本人通知；[表单](RuleForm.tsx)消费静态事件/动作目录、同源规则校验与现有表单组件。草稿保存、摘要校验、发布分开；不允许自由脚本、HTTP/SQL或任意动作。计划明确时区、DST缺失/重复时刻、有限补跑和重叠政策，可先预览。修改既有规则创建新发布版，原实例保留原版。

新建规则可从当前目录的配置建议开始。选择步骤后，“填入草稿”只重新读取当前获权建议并填写本地表单，不保存、发布或推进执行；已有修改、已保存草稿及失应答状态不被覆盖。建议按稳定ID和版本定位，撤权、依赖失败、目录变化、换会话及离页后的迟到结果均不填表。未登记建议的旧宿主和零Core组合继续使用原表单。填写完成后仍分别保存草稿、校验发布内容和明确发布。

`/settings/automation`仅当前获权租户运营账号可见。SaaS身份不会变成租户委托，前端可见性不替代API/Core当前授权。只读查询取消或迟到不发布其他会话结果；所有写请求关闭自动认证重试。保存/发布失应答须返回列表读当前记录，原动作unknown只读同键结果。按新版本重新处理另须确认新版本/摘要，先保存原请求定位，失应答后只读该请求；不存业务正文或令牌。

执行详情区分取消请求和已取消、明确失败和unknown、未派发恢复和原结果核对。推进一轮、暂停/恢复派发均需明确确认并等待真实Promise，worker默认关闭时页面如实显示。列表使用有界游标，可见页为空而仍有下一页，不把当前页当全部数据。中文/英文、窄屏布局、原主题及动效沿公共后台。

规则列表提供直接停用，当前Core或字段读取权已失效时仍可止损；同源 `AutomationRuleDisabledSchema` 只接受 id/revision/enabled/publishedVersion，不带定义、条件或动作字面值。完整定义必须从原读取入口重新复权。客户端不把停用响应拼成可编辑草稿。

完整权限、持久化、保留及恢复约束见[服务端说明](../../../../platform-server/src/modules/automation/README.md)。
