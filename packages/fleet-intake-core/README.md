# 车队进件 Core

Core ID：`fleet-intake`。从瞰車大車隊進件系统转换报价、审批、合约、进件、出货安装、CID/SIM 与业绩能力，使用 Zelo 同仓开发及统一宿主。

当前是 `0.1.0-dev.0` 开发源，只有已实现的领域入口，不提供可安装标准包或声明已完成的服务/UI。已有数据库与原服务器数据不在本轮迁移。

## 领域入口

- [pricing.ts](src/pricing.ts)：服务端当前方案的三层核价、安装/硬体门槛、审批顺序与附加价值。
- [money.ts](src/money.ts)：精确元转整数分、整元门槛及安全整数边界。未知成本保留为 `null`。
- [contract-period.ts](src/contract-period.ts)：合约到期/年度期数及原业绩口径；与报价的硬体合计口径差异有意保留。
- [quotes.ts](src/quotes.ts)：销售草稿/提交、当前指定主管逐级审批/退回、重提版本和不可变历史快照。
- [installations.ts](src/installations.ts)：原安装表按合约车数及设备要求校验、时段/场地枚举与日期。
- [sim-reconciliation.ts](src/sim-reconciliation.ts)：门号与卡号报表的八种比对状态；比对不直接改变业务占用。

权限、事务和原回执必须从底座当前成员/Core绑定取得；不得把前端发送的方案价格、角色或审核人作为可信授权。原 `admin` 是业务管理员职责，不自动授予底座 SaaS 管理权。

所有页面使用底座外壳、工作区、菜单选择、会话、表格/表单及 token，不复制原 HTML 外壳、全局颜色或第二套登录。标准包实现时明确登记源码/产物/数据迁移及资源，不包含源部署包或原服务器配置。

来源及迁入范围见 [SOURCE.md](SOURCE.md)。
