# Rental Core 开发规则

本包已迁入 Zelo 同一个 Git 仓库和 workspace。先读 [根规则](../../AGENTS.md)、[同仓开发](../../README.zh-CN.md#同仓开发-rental-与-crm) 和 [Core 接入合同](../core-contracts/README.md)。业务实现归本包，宿主在 `apps/rental-api` / `apps/crm-api`，前端只通过底座公开组件和 token，不能另造外壳或修改公共颜色状态。

原独立仓与已发布 Tag、包、SQL、摘要和安装锁保留原身份；新开发在本仓提交。未合入的独立页面分支不等于本包主线，不得整树覆盖已迁入业务。迁移只能追加，unknown 沿原键核结果。所有提交、检查、PR、清理按根规则及负责人当次授权执行。
