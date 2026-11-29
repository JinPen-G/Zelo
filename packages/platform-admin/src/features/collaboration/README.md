# 跨 Core 协作管理

从 `@rental-os/platform-admin/collaboration` 导入 `CollaborationPage`，通过应用工厂的可选 `collaborationPage` 登记。页面使用原后台身份、主题、语言与 UI 适配，服务接线见 [公共协作模块](../../../../platform-server/src/modules/collaboration/README.md)。

`/settings/collaboration` 展示当前获权协作与显式关系；详情显示冻结的来源、目标、映射版本、每步原动作与原结果。保存前明确输入双方原对象编号和当前版本，不以联系方式自动匹配。关系冲突须修正或停用多余关系，确认采用仅作用于尚未派发的协作。

浏览器仅按租户、当前成员和操作用途保存最小原键。会话代次变化卸载旧页，迟到响应不得写回新页。保存结果未知时保留原键并只读核对；普通刷新不提交业务。已成功步骤保持原结果，后续失败按原步骤接续。
