# Agent 工作台呈现

[AgentWorkbench](AgentWorkbench.tsx) 组合获权能力、目标输入与真实聊天插槽；[AgentResultWorkspace](AgentResultWorkspace.tsx) 通过 Portal 保留同一任务上下文，将内容呈现在共享成果面板。面板开合不创建第二份会话、订阅或执行器。普通 GUI 继续沿原登记路由独立使用。

当前 Rental 适配由 [NativeOperatorWorkspace](../../../../rental-core/admin/assistant/ai-operator/NativeOperatorWorkspace.tsx) 消费原会话、Admission、Task 快照和结果。身份及权限代次、能力、会话、轮次和任务共同隔离视图；Task 状态只引导计划、审批、成果和记录，不能证明计划已发布、提案可批准或业务已提交。正文、计划与收据分别由原读口核权，不从模型答案推算业务事实。

初次观察到关键阶段时可引导对应视图；用户手动切页或操作后，新阶段显示查看入口，不用普通轮询抢走页签、焦点或滚动。收起后保留同一编辑器实例，禁止隐藏控件发起新操作。重开只允许重新读取原材料，不自动批准、续跑或重放 unknown。

[原审批消费者](../../../../rental-core/admin/assistant/ai-native/ConversationResult.tsx) 将材料有效性与人工输入寿命分开。快照水位改变即撤回旧审批资格，问题和报价条件草稿按原字段规则保留，重新核对后才能提交；明确换任务、换身份、原依据改变或永久失权会撤下旧材料。原问题回答、决定、继续和 Core 收据保持各自原定位，不新增浏览器持久正文或执行账。

这些呈现约束由各 Core 的原适配实现；共享工作台不内置行业判断。无真实来源或材料不兼容时显示对应不可用状态，保留原业务入口。原类型与静态检查只验证源码契约；实际焦点、窄屏、审批、权限及恢复需要在配对宿主核验。

[共享计划读口](../../core/useAgentTaskPlan.ts) 通过可选 `presentationIdentity` 隔离纯视图偏好，显式包含 Core、当前授权范围、Admission 和任务；普通 Task 水位只撤回原正文并重新核对，不重置人工选中的运行和折叠项。不传时沿原 `identity` 处理。[Rental 原适配](../../../../rental-core/admin/task-center/TaskSavedPlans.tsx) 分别传入稳定视图归属与完整读取依据，不能从不透明字符串推测授权。折叠与换页保留选择，换身份、任务、Admission 或永久失权清空；业务结果重开按原 Admission 和水位重新读取，不续跑原动作。

[动态演示](AgentDemo.tsx) 仅使用固定虚构材料，与真实任务和模型服务分离。它沿共享动态偏好，支持逐段回放、明确批准当前演示版本、重规划和复位；停止、隐藏或切身份使迟到片段失效。人工切页、收起后不被后续片段抢回，待审阶段提供显式入口。演示走通不代表原业务执行或审批通过。
