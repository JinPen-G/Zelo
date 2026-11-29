# 可选跨 Core 协作

此模块登记明确的对象关联，并投影同一个 `events/automation` 运行器的原步骤。零 Core 使用空目录；公共模块不加载 Rental、CRM，不根据姓名、电话或邮箱创建关联或业务主档。

正式合同位于 `@rental-os/core-contracts/collaboration`，HTTP 与 OpenAPI 位于同包 `/collaboration/http`；服务从 `@rental-os/platform-server/collaboration` 消费。后台以 `@rental-os/platform-admin/collaboration` 的 `CollaborationPage` 显式装配到 `createPlatformAdminApplication({ collaborationPage })`。所有 HTTP 操作沿原 operator 会话与 `system:integration:manage`，页面隐藏不替代服务端双边权限。

[对象参加者](objects.ts) → [版本化关系](mappings.ts) → [协作引用](runs.ts) → [受权观察与原恢复](runtime.ts) → [HTTP](http.ts)。宿主提供双方正式清单、事件、动作版本及 `CollaborationObjectParticipant.withObject`；回调在同一原事务核当前租户、成员、Core、对象、字段与容器范围，并在返回前复核。静态登记和映射历史都不是授权。

关系建立、修正和停用使用 `operationId + expectedRevision`。同键异内容拒绝；修正同时检查旧双方当前处置权和新双方处置权。映射版本不可变，已经采用的协作目标保持原版本。一个来源无有效关系或有多个有效关系时进入待人工，不能猜测客户；人工选定只允许尚未派发且当前唯一的关系。容器类型来自 Core 声明，不能把经营空间、门店或组织视为同一种范围。

四张表 `collaboration_mappings`、`collaboration_mapping_versions`、`collaboration_runs`、`collaboration_steps` 只持有关系、原操作和执行定位；步骤成功、attempt、租约、重试及 unknown 唯一读取 `AutomationExecution + AsyncJob`。各领域仍分别提交业务与原收据，不承诺跨 Core 原子事务。来源事件与规则、动作键、委托及每个提供的投影字段都核持久原账。后继事件必须具有原协作和因果引用，前步结果未确认时不得重复创建前步业务。

Core 参加者应在首步准备前，用当前来源读权将原事件/执行和既定关系定位提交到短事务，再在原准备/动作事务核当前双边权限。目标暂不可用时保留同一协作和操作键；定位事务不写领域业务或声明成功，实际动作失败仍按其原事务回滚。

对已派发的步骤只调用原 `reconcile`；未知、超时或取消不生成新键。未派发的步骤沿原 `resume` 及当前权限继续。Core 停用后的原结果通过参加者明确的 `original_receipt` 路径核读权，不能借观察用途创建新业务。删除前应将 `dependencies(transaction, tenantId, coreId)` 纳入原删除预检；存在历史关系或协作时保留结果读取器，不级联删除原事实。

迁移为第18前进材料 `20261129030000_public_collaboration`，需和前一公共数据基线串行登记。此源码阶段没有自行改写公共发行版本或旧 SQL，也不单独将未登记的迁移作为可安装发行。恢复后先停 worker，确认所选 Core、原对象、映射、Automation/AsyncJob 与每步业务收据的一致性；备份回滚不证明外部步骤未发生。

真实业务装配由独立 Core 提供。类型检查或静态注册通过不等于真实双 Core 数据库、权限、页面与恢复验收；具体固定组合须同时列明公共底座及两个行业仓库完整 SHA。
