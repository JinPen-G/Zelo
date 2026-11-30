# Zelo

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="packages/platform-admin/public/brand/zelo-logo-white.svg">
  <img src="packages/platform-admin/public/brand/zelo-logo-black.svg" alt="Zelo" width="240">
</picture>

**面向多 Core 协同与 AI Native 应用的开源多租户业务操作系统（Zelo OS）底座。**

*An open-source, multi-tenant Business OS foundation (Zelo OS) for interoperable Business Cores and AI-native applications.*

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Platform Base](https://img.shields.io/github/v/release/JinPen-G/Zelo?label=Base&color=0F766E)](https://github.com/JinPen-G/Zelo/releases/latest)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D22.12-339933.svg)](package.json)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.6-3178C6.svg)](tsconfig.base.json)
[![NestJS](https://img.shields.io/badge/NestJS-10-E0234E.svg)](apps/platform-api/README.md)
[![React](https://img.shields.io/badge/React-19-61DAFB.svg)](apps/platform-admin/README.md)
[![Prisma](https://img.shields.io/badge/Prisma-5.22-2D3748.svg)](apps/platform-api/README.md)

[English](README.md) | **简体中文**

---

**Zelo** 的定位不只是一个多租户脚手架，而是一个面向未来 **Zelo OS** 形态的开源业务操作系统底座——**让一家公司仅使用一个 Zelo，即可构建并运行公司内的全部对内与对外业务系统**。

在 Zelo OS 上，企业的不同业务领域以独立 **Core（业务包）** 形态按需装配——对内涵盖租赁（Rental）、客户关系（CRM）、运输调度（TMS）、仓储（WMS）、工单与售后等核心运营系统，对外延伸至品牌官网/预约商城、企业客户门户、客户与员工小程序及受控开放接口。底座统一承载身份认证、多租户与组织权限、SaaS 订阅、公共管理外壳、加密外部集成、**跨 Core 对象引用与可靠事件/自动化协作总线**、可选通用业务构件、受控 AI Native / MCP 引擎，以及标准化的 **Core 插件化接入与独立升级机制**。

**员工与用户无需退出系统，在同一底座上凭权限即可切换工作空间、直达不同业务领域**（例如销售人员在 CRM 跟进客户的同时，按受限权限直接查看关联工单或履约状态）。业务之间可以基于底座快速扩展、受控共享事实与高效协作，同时底座坚守核心原则：**承载多 Core 数据互通，绝不僭越任何 Core 的数据主权与业务裁决权**。

**底座默认零 Core 即可独立启动、打包与源码导出。** 本仓库内置轻量教学包 **Example Tickets Core** 与通用构件/自动化参考包 **Example Records Core**；首个完整行业业务包 **[Rental Core](#内置业务-core-示例)** 在 [JinPen-G/Zelo-rental-core](https://github.com/JinPen-G/Zelo-rental-core) 独立维护（含领域代码、API/后台宿主、预约网站、企业门户与客户/员工小程序），与演进中的 CRM Core 一起为社区构建 TMS、WMS、ERP、售后等多元 Core 生态提供完整范本。

> **快速导航**：[为什么是 Zelo OS](#平台定位为什么是-zelo-os一家公司一个底座互通而不僭越) · [为什么选择 Zelo](#为什么选择-zelo) · [底座核心能力](#底座核心能力) · [架构与 Core 模型](#架构与-core-扩展模型) · [五步接入业务 Core](#五步接入自己的业务-core) · [Core 生态与商业扩展](#共建-core-业务包生态与商业扩展) · [内置 Core 示例](#内置业务-core-示例) · [本地运行](#本地运行) · [项目组成](#项目组成) · [开发导读](#开发导读) · [验证改动](#验证改动) · [参与贡献](#参与贡献)

---

## 界面预览

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/media/zelo-agent-workbench-dark.png">
    <img src=".github/media/zelo-agent-workbench-light.png" alt="Zelo AI Native Agent 工作台 — 对话、受控任务轨迹与人工审批确认（自动适配明暗主题）" width="100%">
  </picture>
</p>
<p align="center"><em><b>AI Native Agent 工作台</b> — 支持 <code>Agent / Admin</code> 双模式无缝切换，内置工具调用、Model Gateway 预算记账、实时任务执行轨迹与人工审批确认门禁（上方主图随 GitHub 明暗主题自动切换）。</em></p>

| Agent 能力插件、MCP 工具与自动化任务 | 多租户公共管理工作台 |
| :---: | :---: |
| ![Agent 能力插件与自动化](.github/media/zelo-agent-plugins-light.png) | ![公共管理后台工作台](.github/media/zelo-dashboard-light.png) |
| *按租户授权与 RBAC 严格隔离的 Core 能力开关、审批策略与定时 Agent 工作流* | *统一多租户公共外壳，提供经营指标概览、高优任务队列与内置明/暗双主题* |

| 公共底座 — 加密外部集成与服务商管理 | 业务 Core 示例 — 资产与库存台账 |
| :---: | :---: |
| ![服务商集成](.github/media/zelo-service-providers-light.png) | ![业务 Core 列表](.github/media/zelo-core-assets-light.png) |
| *内置 SMTP、Stripe、S3/OSS/COS 与短信连接器及加密凭据管理* | *垂直业务包（`Rental Core`）无缝接入底座外壳与统一数据表格框架* |

<details>
<summary>展开查看暗色模式截图（Agent 工作台 &amp; 公共管理后台）</summary>

![Zelo Agent 工作台暗色模式](.github/media/zelo-agent-workbench-dark.png)

![Zelo 管理后台暗色模式](.github/media/zelo-dashboard-dark.png)

</details>

---

## 平台定位：为什么是 Zelo OS？（一家公司，一个底座，互通而不僭越）

### 一家公司，仅用一个 Zelo，构建全部对内与对外业务系统

现实中，一家成长中的公司往往被迫同时采购或自研五六套彼此割裂的系统：对内有 CRM、业务主系统、工单售后、调度 TMS、仓储 WMS、财务对账，对外还有官网预约端、企业客户自助门户与移动端小程序。结果是员工每天在多个系统间反复登录、复制单号，客户和资产数据散落各处，既难以快速扩展新业务，又随时面临权限失控风险。

**Zelo OS 的目标，就是让一家公司只需部署一个 Zelo 底座，即可统一承载全部对内与对外业务系统：**

- **一个底座、随业务生长按需扩展**：公司可以先从 1 个核心业务 Core 起步，随着业务扩张随时在同一底座上插装 CRM、工单、TMS、WMS 等新 Core；新业务天生复用同一套账号、组织、权限、集成、文件与消息底座，数据得以快速扩展与受控共享。
- **不退系统，按权限无缝切换工作空间与业务域**：员工与用户只需一次登录，即可在同一个 Zelo 界面内，按自身获授的租户 Core 权限、成员角色与数据范围，直接切换工作空间与业务领域——**彻底告别多系统反复登录与切号**。
- **同底座下的精细化跨业务权限协同**（看得到需要的，碰不到越权的）：
  - **销售人员**：日常主工作区在 **CRM Core** 管理客户与商机，同时在底座授权下直接拥有 **工单 Core** 的受限查看权限（实时掌握名下客户的售后维修进展，避免客户投诉而销售不知情）以及 **租赁/订单 Core** 的只读履约摘要——不用退出系统找人截屏，也无法越权修改工单结论或查看他人的财务与客户数据。
  - **车队与调度主管**：主战场在 **TMS Core** 做运力排班与车辆精细化管理，同时在同界面内按权限查看 **Rental Core** 的待送车/待归还单据与 **工单 Core** 的车辆维保记录，一站式完成调度协同。
  - **外部客户与合作伙伴**：通过挂在同一底座上的**品牌预约官网、企业客户门户与微信小程序**自助下单、报修、查账单与履约进度；外部请求实时联动内部业务，同时严格锁死在本人或本企业受权字段投影内，绝不触达任何内部营运权限。

| 架构形态 | 模块演进与装配 | 员工体验与跨业务联动 | 权限与数据主权边界 |
| --- | --- | --- | --- |
| **巨石一体 ERP / SaaS** | 所有模块强耦合，升级锁死 | 同一数据库直连耦合 | 容易跨模块直读直写，职责边界模糊，权限难以细拆 |
| **孤立多系统 + 胶水同步** | 各系统独立但体验割裂 | 员工反复切账号登录；靠导表或脆弱 Webhook 同步 | 鉴权分散，易出现脏数据、重复动作与越权泄漏 |
| **Zelo OS（操作系统内核 + 独立 Core）** | 一家公司一个底座，按需插拔多个 Core，底座与单 Core 独立升级 | **不退系统切换工作空间与业务域**；底座统一承载跨 Core 对象引用、可靠事件与自动化流转 | **数据互通但不僭越**：全公司权限由底座统一管控，业务表、校验与写入权威严格留在各 Core 内部 |

### 底座如何做到“互通数据”却“不僭越数据”？

这不是口号，而是已经写进 Zelo 公共契约与运行时边界的四条工程铁律：

1. **零行业入侵的数据主权**：底座维护 48 个行业无关的平台模型与 16 份基础迁移；每个 Core 独享自己的 MySQL 业务表、原始 SQL 迁移、领域规则与写入权威。底座**不建行业表、不重算业务金额/库存/运价、不绕过 Core 写入业务数据**。
2. **统一对象定位，但“引用 ≠ 权限”**：底座通过 [`CoreObjectReference`](packages/core-contracts/src/reference.ts)（租户 + Core ID + 容器 + 对象类型 + 对象 ID + 修订号）为跨 Core 关联提供统一坐标，避免各 Core 互传裸 ID 或私自拼库表。但引用本身绝不是访问凭证——任何跨 Core 投影读取或联动动作，都必须实时复核当前操作人/委托人在**源 Core 与目标 Core 双侧的成员资格、对象 ACL 与字段权限**；只要源侧撤权或停用，目标侧即刻停止释放源引用。
3. **同事务事实交接 + 幂等原操作收据**：通过底座内置的[可靠事件与自动化引擎](packages/platform-server/src/modules/automation/README.md)（`@rental-os/core-contracts/events`、`/automation`），源 Core 只在原业务事务内向外确认并交接最小受权事实；目标 Core 按显式发布的不可变规则与固定幂等键执行自身原动作并留存原收据。遇到超时、断线或结果不明（`unknown`）时，只按原键核对原收据，绝不盲目重试或伪造成功。
4. **统一入口体验与受控 AI 编排**：所有已装配的 Core 共用同一套登录会话、多租户导航外壳、主题/国际化与可选 AI Native / MCP 控制面。跨 Core 的业务流转和 AI 任务编排在底座中天然连贯，而每一次真实读取与正式业务写入始终由对应 Core 亲自鉴权、审批与落账。

### 多 Core 协同场景示例

在 Zelo OS 形态下，企业无需在一开始就买下一整套臃肿系统，而是像给操作系统装应用一样按阶段叠加 Core，并让它们自然协作：

- **Rental Core × CRM Core（租赁履约 × 客户深度经营与分析）**：Rental Core 专注租赁全流程（器材/车辆库存、计价报价、订单履约、押金结算）；当一笔租赁订单结算完成后，Rental 在原事务内向底座交接“服务完成事实”与对象引用。CRM Core 经租户授权与显式客户主关联映射后，自动沉淀服务时间线、生成跟进待办，并在 CRM 内对租赁客户做**价值分层、复购周期分析、客单趋势追踪与沉默客户唤醒**——同时 CRM 既无法越权窥探未授权租户/订单明细，也绝不能篡改 Rental 的租金与结算账本。
- **Rental Core × TMS Core（车辆/重型装备租赁 × 车队运力与运输精细化管理）**：Rental Core 管理车辆或工程机械的租期合同、租费结算与交付单；当订单涉及送车上门、异地取还或跨仓调拨时，租赁侧只将受权的对象引用与调度事实交由底座流转，由 TMS Core 接手**车队排班、运输路线规划、在途轨迹跟踪、司机任务、运费核算与车辆精细化调度维保**，履约完毕后回传原操作收据。租约账务始终归 Rental，运力与车辆精细运营始终归 TMS，互不越界。
- **Rental / CRM Core × 工单与售后服务 Core（业务履约 × 维修整备与客诉闭环）**：租赁设备归还验收发现故障待修，或 CRM 收到大客户售后投诉时，通过底座可靠事件自动在工单 Core 拉起维修/整备/客诉工单；售后工程师仅凭工单权限与最小受权上下文即可推进处理，处理进度与完结收据按权限回映原业务视图，无需向售后团队敞开全量财务和客户隐私数据。
- **CRM / 订单 Core × WMS / ERP / 财务 Core（商机赢单 × 仓储履约 × 业财协同）**：CRM 赢单或业务 Core 确认正式履约后，经受控规则自动触发 WMS 备货出库，出库确认后再触发财务/ERP Core 生成应收与开票任务；库存扣减权威留在 WMS，资金与凭证权威留在财务 Core，底座保障全链路幂等与因果追踪，彻底消除重复扣库存或重复开票。
- **多 Core × 统一 AI Native Agent / MCP（跨系统受控智能协同）**：在同一租户下，Agent 工作台与 MCP 服务依据当前操作人的真实多 Core 授权，跨多个 Core 串联读取受权事实并编排复杂任务（例如：“识别本月租约即将到期的高价值客户（CRM）→ 核对在租车辆的在途调度与整备状态（Rental + TMS）→ 起草续租沟通与回访任务待人工审批”）。模型只做理解与编排，真实事实、权限裁决、人工审批与原操作收据始终归属底座与各自 Core。

> **当前能力与生态演进边界**：上述底座核心机制——零 Core 独立运行、两级 Core 授权与独立升级、`CoreObjectReference`、可靠事件与自动化（`/events`、`/automation`）、可选通用业务构件（`/business-components`）及受控 AI Native / MCP 控制面——**均已在主仓落地**。`Example Tickets Core`、`Example Records Core` 与独立仓 `Rental Core` 可作为现成范本，`CRM Core` 正在独立仓推进客户与跨 Core 窄协作验证；`TMS`、`WMS`、`ERP` 等更多垂直 Core 面向开源社区与行业伙伴持续共建。

---

## 为什么选择 Zelo

- **零 Core 独立运行与一键导出**：提供独立的 `platform-api` 与 `platform-admin`，开箱即用 48 个公共模型与 16 份基础迁移；运行 `npm run export:platform` 即可导出一份完全不含行业业务的纯净底座源码包。
- **多 Core 互通而不僭越数据主权**：内置跨模块对象引用（`CoreObjectReference`）、同事务可靠事件与自动化规则引擎（`/events`、`/automation`）以及可选通用业务构件（`/business-components`），支撑多 Core 在严格双侧权限复核与幂等原收据下协同运转。
- **标准化 Core 契约与独立升级**：所有业务 Core 通过 `@rental-os/core-contracts` 声明清单、权限、页面、OpenAPI 与 SQL 迁移；SaaS 后台内置 **Core 包管理（`/platform/core-packages`）**，支持按 GitHub Topic（`zelo-core`）在线发现、校验 Release 摘要、生成固定部署锁，实现**底座与每个 Core 各自独立升级与安全回退**。
- **多租户与公共后台**：内置 SaaS / 租户两级身份、组织与角色权限、成员邮箱邀请、安全基线、字典与编号、订阅期限、AES-GCM 凭据加密、邮件/短信/文件/支付基础服务，以及基于 React 19 + UIArc 的现代化公共管理外壳。
- **按需选装、严格受控的 AI Native 与 MCP**：AI 是可选能力层（不装 AI 亦可完整运行普通业务）。启用后复用统一任务编排与恢复、Model Gateway、预算单账、知识库 ACL、人工审批与原操作收据核对，并支持标准 OAuth 保护的 MCP Server 与 Harness 客户端消费。
- **为开发者与 AI 编程助手设计**：提供[五步快速接入手册](packages/core-contracts/README.md#五步快速接入)、安全最小 Core 生成器（`create.js`）、可直接复制的 [Agent 任务模板](packages/core-contracts/README.md#交给开发agent的任务模板)、标准包静态校验器（`check.js`）以及统一能力索引 CLI（`capabilities.js`），一条命令即可查清底座已有的组件、页面、API 与公共导出。

---

## 底座核心能力

Zelo 将“跨行业复用的公共 SaaS 底座”与“按需装配的行业业务 Core”彻底拆分：

### 1. 零 Core 底座开箱即用能力

| 能力域 | 公共底座内置实现 | 源码模块 |
| --- | --- | --- |
| **身份、多租户与安全** | SaaS / 租户两级账号、JWT 刷新与撤销、首次改密、租户创建与停启、组织架构、角色权限树、登录限流与安全基线 | [platform-server](packages/platform-server/README.md) · [platform-contracts](packages/platform-contracts/README.md) |
| **公共管理后台与 UI** | 统一应用外壳、自适应侧栏与空态面板、主题（明/暗/系统）与品牌主色、中英文切换、本人资料、租户/人员/组织/安全/订阅/集成设置页，以及 Core 页面框架（`CorePage` / `useCoreForm` / `CoreList` / `useCoreRequest`） | [platform-admin](packages/platform-admin/README.md) · [UIArc](packages/ui-arc/README.md) |
| **订阅与平台工具** | 租户订阅目录与期限控制、字典与自动编号规则、筛选预设、官网演示申请与持久限流 | [platform-api](apps/platform-api/README.md) |
| **消息与基础集成** | 运营成员邮箱邀请与公开接受页、SMTP / IMAP 寄件与客服邮件、AES-GCM 加密凭据保险箱、文件存储依赖核验、通知与异步任务台账、官方日历来源 | [platform-server](packages/platform-server/README.md) |
| **Core 生命周期与包管理** | 标准 Core 注册与版本兼容检查、SaaS 租户授权、租户成员分配、Core 绑定/停用/移除依赖检查、GitHub Topic 发现、固定 Release 校验与独立升级预检 | [core-contracts](packages/core-contracts/README.md) · [core-host](packages/core-host/README.md) · [platform-core-host](packages/platform-core-host/README.md) |
| **跨 Core 协作、可靠事件与通用构件** | 跨模块对象引用（`CoreObjectReference`）、同事务可靠事件与不可变自动化规则引擎（双侧实时复权与原收据恢复）、可选通用业务构件（扩展字段/导入导出/站内讨论与附件） | [可靠事件与自动化](packages/platform-server/src/modules/automation/README.md) · [通用业务构件](packages/platform-server/src/modules/business-components/README.md) · [对象引用合同](packages/core-contracts/src/reference.ts) |
| **可选 AI Native 与 MCP** | 任务编排与恢复、统一 Model Gateway、财务预算账本、知识库与记忆权限策略、审批关联与原收据核对；标准 RFC 9728 / 8414 受保护 MCP 传输与 Harness 插件 | [ai-native-server](packages/ai-native-server/README.md) · [ai-native-data](packages/ai-native-data/README.md) · [mcp-server](packages/mcp-server/README.md) · [harness-plugin](clients/harness-plugin/README.md) |

### 2. 底座与业务 Core 的职责边界

| 维度 | Zelo OS 公共底座负责 | 业务 Core 负责 |
| --- | --- | --- |
| **身份与多租户** | 账号、会话、租户、组织、公共角色及可信请求上下文 | 定义业务角色、业务容器（如空间/项目/门店）与细粒度数据范围 |
| **授权与订阅** | 部署准入、租户 Core 授权、成员 Core 分配、统一订阅期限与撤销 | 声明业务功能权限码、动作前置条件与权益边界 |
| **跨 Core 互通与边界** | 提供统一对象引用协议、可靠事件交接、自动化调度与双侧复权/原收据恢复框架 | 在原事务确认并释放最小业务事实、裁定本 Core 对象与字段 ACL、执行自身幂等原动作 |
| **管理后台** | 登录、侧栏/页头/面包屑、主题、语言、公共设置与会话缓存隔离 | 通过正式贡献声明业务路由、页面正文、主操作按钮与深链接 |
| **数据与升级** | 公共 48 模型与 16 份基础迁移链、部署锁校验、底座与 Core 独立升级预检 | 维护自身业务表与原始 SQL 迁移、历史只读兼容与在途业务收尾 |
| **AI Native** | Runtime 编排、Model Gateway、预算与用量记账、审批关联与恢复 | 提供可信业务事实、可选 AI 工具、正式业务执行与原操作收据 |
| **基础服务** | 文件原语、通知/邮件通道、加密集成、审计日志与作业接点 | 裁定业务文件 ACL、字段释放范围、消息正文与业务事件事实 |

---

## 架构与 Core 扩展模型

```mermaid
flowchart TD
    Internal[对内统一工作台 · 不退系统按权限切换工作空间与业务域] --> Identity
    External[对外业务触点 · 品牌官网 / 企业客户门户 / 小程序 / 受控 MCP] --> Identity
    subgraph Base[Zelo OS 公共底座内核 · 一家公司统一身份、权限与协作总线]
        Identity[统一身份认证 / 多租户 / 组织 RBAC & 细粒度数据边界] --> CoreHost[Core 宿主、两级授权与包管理]
        Console[公共后台外壳 / 订阅 / 工具 / 集成 / 业务构件] --> CoreHost
        Collab[跨 Core 对象引用 · 可靠事件 & 自动化协作总线] --> CoreHost
        AI[可选 AI Native Runtime / Model Gateway / MCP] --> CoreHost
        Data[公共平台数据层 · 48 模型 / 16 迁移]
    end
    CoreHost <-->|仅经受权事实、引用与原收据互通| Rental[Rental Core · 租赁业务包]
    CoreHost <-->|仅经受权事实、引用与原收据互通| CRM[CRM Core · 客户经营包]
    CoreHost <-->|仅经受权事实、引用与原收据互通| Ecosystem[TMS / WMS / ERP / 工单 / 你的 Core]
    Rental --> RentalData[自治租赁库表、计价规则与多端]
    CRM --> CrmData[自治客户库表、跟进时间线与分析]
    Ecosystem --> EcoData[各 Core 自治业务库表与独立 SQL 迁移]
```

### 运行形态与授权隔离

- **两级授权模型**：先由 SaaS 管理员在“租户 Core 授权”中决定某租户可使用哪些已装配 Core；再由租户管理员在“成员 Core 分配”中为成员分配 Core，并授予该 Core 登记的细粒度业务角色。
- **固定部署锁与独立升级**：宿主通过 `core.deployment.lock.json` 锁定底座版本、Core 标准包 SHA-256 摘要、合同版本及可选 AI 数据包。底座升级与单 Core 升级彼此独立，先经兼容与迁移预检，再保留既有业务数据、授权与历史操作收据平滑更新或回退。
- **AI 能力完全可选**：Core 可以不提供任何 AI 工具，普通业务页面与 API 照常运行；开启 AI 时，所有工具调用严格受当前身份、租户授权、成员分配、AI 策略与人工审批约束，结果不明（`unknown`）时只按原操作键读取原收据，绝不自动重发。

| 装配组合 | 实际表现 | 对应示例宿主 |
| --- | --- | --- |
| **无 Core（纯底座）** | 独立启动登录，完整使用租户/组织/角色/安全/订阅/字典编号/集成/消息/Core 管理，首页显示无 Core 引导空态 | [platform-api](apps/platform-api/README.md) + [platform-admin](apps/platform-admin/README.md) |
| **单 Core** | 仅加载所选单个 Core 及其数据迁移与页面，不携带其他行业代码 | [example-tickets-api](apps/example-tickets-api/README.md) / [rental-api](https://github.com/JinPen-G/Zelo-rental-core/blob/dfb929a71e9e5802c0077ca8552f38f7b301f604/workspace/apps/rental-api/README.md) |
| **多 Core 并存** | 同部署、同租户并行运行多个 Core，共享公共会话，各自权限、导航、数据与前端缓存严格隔离 | [独立 Rental 的双 Core 示例](https://github.com/JinPen-G/Zelo-rental-core#rental-与工单双-core-示例) |
| **停用与重开** | 停用单个 Core 时阻止新业务写入，保留既有数据、配置与历史收据，并允许在途收尾；重开后按当前权限恢复 | 内置标准 Core 生命周期 |

---

## 五步接入自己的业务 Core

开发新业务无需改动底座源码，沿 [五步快速接入手册](packages/core-contracts/README.md#五步快速接入) 即可完成接入（亦可直接将 [Agent 任务模板](packages/core-contracts/README.md#交给开发agent的任务模板) 与你的业务需求一起交给 AI 编程助手）：

1. **定义清单与数据迁移**：参考 [example-tickets-core](packages/example-tickets-core/README.md)，声明 Core ID、版本、兼容范围、权限码、入口及独立 SQL 迁移。
2. **编写领域服务与同源 HTTP / OpenAPI**：复用底座公共身份、授权与事务范围，由同一 Schema 生成接口校验与 OpenAPI 文档；AI 工具按需省略或提供。
3. **声明后台页面与主操作**：从 `@rental-os/platform-admin/core` 复用 `CorePage`、`useCoreForm`、`CoreList`、`useCoreRequest`，自动继承侧栏、面包屑、主题、表单校验、未保存提醒与缓存隔离（见 [页面接入指南](packages/platform-admin/src/core/README.md)）。
4. **构建并校验标准 Core 包**：生成包含 `core.manifest.json`、编译入口、`openapi.json`、`CORE_GUIDE.md`、`README.md`、`LICENSE` 与原始 SQL 迁移的标准 `.tgz` 包，用 `check.js` 核验零违规。
5. **在宿主装配并逐级授权**：将标准包与部署锁交给宿主，应用迁移、登记 Core 权限，最后由 SaaS 管理员开通租户、租户管理员分配成员即可使用。

### 开发者与 Agent 常用 CLI

```bash
npm run build -w @rental-os/core-contracts

# 1. 统一能力索引：按关键词 / 类型 / 归属查询底座已有的组件、页面、API 与公共导出
node packages/core-contracts/dist/capabilities.js --query SaveButton --json
node packages/core-contracts/dist/capabilities.js --query 工单 --kind page --json

# 2. 标准 Core 包校验：核验清单、路径、OpenAPI、许可与宿主版本兼容
node packages/core-contracts/dist/check.js <已解包Core目录> --host <宿主版本JSON> --json

# 3. 一键导出纯净零 Core 底座源码包（不含任何业务 Core，附独立锁文件与打包脚本）
npm run export:platform -- --repo . --repository https://github.com/JinPen-G/Nativark --commit <完整SHA> --out zelo-platform.tgz
```

> **公开 Core 在线发现与分发**：将你的独立业务 Core 仓库在 GitHub 设为公开并添加 Topic **`zelo-core`**，在 Release 中附上标准 `.tgz` 资产后，任何 Zelo 底座均可在 SaaS 后台 **Core 包管理（`/platform/core-packages`）** 中在线发现、核对兼容与 SHA-256 摘要并准备安装。[包管理接入说明](packages/platform-core-host/README.md#core-包管理接入) · [后台操作说明](packages/platform-admin/src/features/core-packages/README.md)

---

## 共建 Core 业务包生态与商业扩展

Zelo 开源公共底座的核心愿景，是不再让不同行业的研发团队反复重造身份认证、多租户、组织权限、订阅计费与公共管理后台。**我们诚挚欢迎来自各个垂直行业的开发者、独立团队与软件服务商加入进来，基于 Zelo 底座一起开发并开源更多行业 Core 业务包**（如 CRM、ERP、WMS、TMS、工单、预约、教培、医疗、设备运维、门店连锁等），共同扩大开源 SaaS 业务生态。

### 为什么适合在 Zelo 上打造自己的业务包

- **架构零耦合，自主演进**：每个 Core 独立维护自己的代码仓库、数据库迁移、后台页面与发版节奏，不依赖也不受限于 Zelo 底座升级周期。
- **开箱即获企业级底座**：无需自建多租户、组织权限树、订阅控制、凭据加密、消息集成及可选受控 AI Native / MCP 能力，把精力 100% 投入在行业领域模型与业务闭环。
- **多 Core 组合与生态网络效应**：你的 Core 不是孤岛——基于统一的对象引用与可靠事件契约，你开发的 TMS、CRM、WMS 或售后 Core 可以直接与已有的 Rental Core 或其他社区业务包在同一租户的 Zelo OS 中组合交付，相互放大产品价值而不破坏各自数据主权。
- **原生在线发现与分发**：公开业务包仓库只需在 GitHub 添加 **`zelo-core`** Topic 并随 Release 发布标准 `.tgz` 产物，即可直接进入全球 Zelo 底座后台的 Core 在线发现列表。

### 开放的商业化与扩展功能售卖

Zelo 公共底座采用宽松的 **[MIT License](LICENSE)**，**开发者对自己构建的业务 Core 拥有完全自主的许可协议与商业模式决定权**。我们鼓励开源共建，同时也完全支持并乐见开发者围绕自己的 Core 实现可持续的商业变现：

- **开源核心 + 售卖扩展功能（Open Core）**：开源基础版 Core 业务包以降低用户试用门槛、扩大行业影响力，同时自主售卖自有业务包的**高级扩展模块、行业增值插件、专属多端客户端（如小程序/App/门户）、深度第三方连接器（财务/ERP/硬件 IoT）或行业 AI 工作流扩展包**。
- **独立商业 Core 发行**：直接基于 Zelo 底座构建闭源或商业授权的行业 Core，以按租户授权、SaaS 订阅或企业私有化交付形式对外销售。
- **配套实施与托管服务**：围绕你维护的开源或商业 Core，面向企业客户提供私有化部署、二开定制、数据迁移与企业级 SLA 运维支持。

> 提示：只要遵守 MIT 许可证的版权声明保留要求与 Zelo 标准 Core 隔离规范，你可以自由为自己的 Core 及商业扩展模块设定许可协议、授权校验与定价体系。完成首个开源或 Open-Core 业务包后，欢迎打上 `zelo-core` Topic 并通过 Issue / Discussion 告知社区，让更多用户发现你的作品。

---

## 内置业务 Core 示例

Zelo 维护公共底座与工单教学示例。Rental 业务应用及 Rental 与工单的组合宿主由独立 Rental 仓维护：

### 1. Example Tickets Core（轻量教学示例）
- **定位**：最小化非租赁业务 Core 样板，仅按租户范围隔离，不引入门店、库存、资金或 AI 依赖。
- **演示能力**：工单创建 → 分派 → 开始处理 → 关闭，完整展示 3 张独立业务表迁移、幂等与原操作收据、服务端分页搜索、四页后台声明及停用重开边界。
- **入口**：[Core 源码](packages/example-tickets-core/README.md) · [单工单 API 宿主](apps/example-tickets-api/README.md) · [单工单 Web 宿主](apps/example-tickets-admin/README.md)

### 2. Example Records Core（通用业务构件与可靠事件/自动化范本）
- **定位**：由底座官方生成器创建并扩展的非租赁参考 Core，完整演示通用业务构件与底座事件/自动化协作接线的标准做法。
- **演示能力**：扩展字段与视图、有界 CSV/XLSX 导入导出、受控评论与附件绑定，以及「原业务提交 → 同事务事件交接 → 自动化规则触发动作/站内通知 → 原收据恢复」闭环。
- **入口**：[Records Core 源码与接线说明](packages/example-records-core/README.md)

### 3. Rental Core（官方生产级行业业务包）
- **定位**：Zelo 首个完整行业业务 Core，作为复杂业务接入底座的全景参考实现——**它是装在 Zelo OS 上的一个业务包，而非底座本体**。
- **演示能力**：覆盖摄影设备、露营装备、车辆载具与工程设备四品类租赁全链路（商品/资产/库存/计价策略/报价/订单/交付/归还/检查/结算/企业授信），支持无 AI 与选装 AI Native 两种组合，并附带租户官网、企业客户门户、客户与员工微信小程序四端消费示例；同时可作为多 Core 协同中的上游履约来源（如向 CRM 交接结算完成事实、向 TMS 交接车辆调度事实）。
- **独立仓库与发行**：同步开源于 **[JinPen-G/Zelo-rental-core](https://github.com/JinPen-G/Zelo-rental-core)**，标准发行包可从 [GitHub Releases](https://github.com/JinPen-G/Zelo-rental-core/releases) 获取，直接通过底座的 GitHub Topic（`zelo-core`）发现接入。
- **接入入口**：[Rental Core 包导读](https://github.com/JinPen-G/Zelo-rental-core/blob/78edf34dea4ca7ee7d20abe318f6f9696413beb2/README.md) · [Rental 独立 API 宿主](https://github.com/JinPen-G/Zelo-rental-core/blob/dfb929a71e9e5802c0077ca8552f38f7b301f604/workspace/apps/rental-api/README.md) · [独立仓的 Rental Web 宿主](https://github.com/JinPen-G/Zelo-rental-core/blob/5cef75a1814814a4a4ccc1172de15f16dc5ff74e/workspace/apps/rental-admin/README.md)

### 4. Multi-Core 组合宿主（多 Core 并存示范）
- **定位**：同时装配 **Rental Core** 与 **Example Tickets Core**，在同一套公共身份、数据库与管理后台中演示多 Core 独立授权、独立路由与缓存隔离。
- **普通开发**：按[独立 Rental 开发说明](https://github.com/JinPen-G/Zelo-rental-core#rental-与工单双-core-示例)固定两仓完整提交，选 `--profile multi-core`。在生成的工作区使用 `build:example-multi-core-api` 与 `build:example-multi-core-admin`，两端共用同一份含 Rental 和工单的固定部署锁。
- **历史构建、打包和回归**：旧单仓双 Core（含 AI）只在[完整历史检出 `46db0945…`](https://github.com/JinPen-G/Zelo/tree/46db0945dee92ac916f7265e95948943fc8b641d)沿原锁构建。旧打包使用 `npm run package:rental-host -- --host example-multi-core` 及该版要求的材料；`tests/rental-host-package.test.cjs`、`tests/admin-branding.test.cjs` 和 `tests/admin-copilot-style-boundary.test.cjs` 也在该检出运行。现行 `multi-core` 范围提供普通开发源码，其回执不能用于旧双 Core 打包或部署。

---

## 本地运行

你可以直接运行**纯净零 Core 底座**，也可以按需运行**单工单 / Rental / 多 Core 宿主**或**完整组合开发入口**。

### 1. 环境要求

| 工具 | 要求 | 说明 |
| --- | --- | --- |
| **Node.js** | 推荐 Node 22 LTS（`>= 22.12`） | 满足当前 Vite 8 与 TypeScript 工具链要求 |
| **npm** | 支持根 `package-lock.json` v3 | 随 Node 22 LTS 自带 |
| **MySQL** | MySQL 8.4（或通过 Docker Compose 拉起） | 平台与业务 Core 默认持久化数据库 |
| **Docker Compose** | 可选 | 用于本地快速启动 MySQL 与 Redis |

> 仅在二次开发 Rental 微信小程序示例端时，才需要额外安装微信开发者工具。

克隆仓库并安装锁定依赖：

```bash
git clone https://github.com/JinPen-G/Zelo.git
cd Zelo
npm ci
```

### 2. 配置独立环境

- **独立底座 / 独立 Core 宿主**（`platform-api`、`example-tickets-api`、`rental-api`）：显式从当前进程环境变量读取配置，不自动隐式读取 `.env`（PowerShell 使用 `$env:VAR = 'value'`，Bash 使用 `export VAR='value'`）。最少需要：
  - `DATABASE_URL`：独立开发 MySQL 连接串
  - `AUTH_TOKEN_SECRET`：自行生成的随机认证密钥（生产须至少 32 字节）
  - `SEED_PLATFORM_PASSWORD`：首次初始化 `platform / admin` 账号的口令（至少 8 位且含字母和数字）
  - 可选：`API_PORT`（默认 `3000`）、`CORE_PACKAGE_STORAGE_ROOT`（Core 包管理绝对存储根目录）
- **完整组合开发入口与 Docker Compose**：复制根目录模板并填写自己的本地口令与密钥（PowerShell 使用 `Copy-Item .env.example .env`）：
  ```bash
  cp .env.example .env
  ```
  统一环境加载器位于 [config/environment.cjs](config/environment.cjs)：进程变量优先级最高，支持通过 `RENTAL_ENV_FILE` 指定外部配置文件（Docker Compose 对应使用 `--env-file`）。[.env.example](.env.example) 默认将 `RENTAL_DEPLOYMENT_PROFILE` 设为 `personal-demo`（保留个人演示辅助项），常规开发可设 `development`，生产部署须同时设置 `NODE_ENV=production` 与 `RENTAL_DEPLOYMENT_PROFILE=production`。Web 端只接收显式声明的公开变量（如管理后台 `VITE_API_BASE_URL=/api`、租户网站同源留空 `VITE_API_BASE`），变动后需重新构建前端。

### 3. 方式 A：从仓库根目录启动零 Core 公共底座

先在本地 MySQL 准备一个独占空库及有权管理该库的开发账号。当前终端设置 `ZELO_PLATFORM_DATABASE_URL`，格式为 `mysql://<账号>:<口令>@127.0.0.1:<端口>/zelo_platform_<名称>`，并设置 `AUTH_TOKEN_SECRET` 和 `SEED_PLATFORM_PASSWORD`。公共根入口从进程取值，向公共宿主传入 `DATABASE_URL`。库名须匹配 `zelo_platform_*`，连接串可附单一 `connection_limit`。根目录 `.env` 用于方式 B。

```bash
npm run db:generate
npm run build
npm run db:migrate:deploy
npm run db:initialize
npm run dev
```

`db:generate` 生成本树的 `apps/platform-api/generated/client`，已有同 schema 的 Client 会复用。`db:migrate:deploy` 仅接受空库或原迁移收据与实际表结构一致的公共库。`db:initialize` 显式创建 `platform / admin` 初始账号。日常运行 `npm run dev`、`start-dev.cmd` 或 `./start-dev.ps1`，使用已迁移的公共库。Windows 启动器检查实际 API、前端模块和代理，日志在 `output/runtime/zelo-platform-dev`。公共库由开发者先准备。显式 `-ApplyMigrations` 在本树公共 API 停止后执行相同的迁移预检。

公共后台默认 `http://127.0.0.1:5176`，公共 API 默认 3091。可分别用 `ZELO_PLATFORM_WEB_PORT`、`ZELO_PLATFORM_API_PORT` 指定端口。登录完成首次改密后，可管理租户、组织、角色、订阅、集成及 `/platform/core-packages`。独立发行和直接 workspace 入口另用各自配置。[独立公共 API](apps/platform-api/README.md#默认零-core-的五步) · [无 Core 公共后台](apps/platform-admin/README.md#本地使用)

### 4. 方式 B：运行含业务 Core 的宿主或完整组合开发入口

- **按标准包运行宿主**：参考 [单工单五步](apps/example-tickets-api/README.md#单工单的五步)或[独立 Rental 宿主](https://github.com/JinPen-G/Zelo-rental-core/blob/main/workspace/apps/rental-api/README.md)。标准 Rental 组合使用独立仓的 API、后台、四端、Web 会话和领域包；配套构建须指定两仓完整提交。
- **历史组合入口**：当前 `dev:legacy`、`build:legacy` 和 `start-dev.ps1 -Legacy` 会停止并给出固定历史检出说明。复现旧组合须使用[完整固定检出 `46db0945…`](https://github.com/JinPen-G/Zelo/tree/46db0945dee92ac916f7265e95948943fc8b641d)、该版原锁、Client 与专用数据库，按该提交的 README 操作。当前 Rental 开发使用上面的独立工作区。

| 入口 | 默认地址 | 范围 |
| --- | --- | --- |
| **公共后台** | `http://127.0.0.1:5176` | 零 Core 底座控制台 |
| **公共 API 健康检查** | `http://127.0.0.1:3091/api/health` | 公共底座 API |
| **Rental 应用** | 按所选 Rental 工作区配置 | 独立 API、后台与四端 |

[历史镜像工作流](.github/workflows/nativark-release.yml)仅手动复建 [完整固定旧版](https://github.com/JinPen-G/Zelo/tree/46db0945dee92ac916f7265e95948943fc8b641d)。复建使用旧版自己的 Client、Dockerfile 和迁移材料；其 CI 不会放行已安装的定时更新器。现有旧库保留原迁移账，后续切换按[原部署入口](scripts/ops/deployment/README.md)核定。

固定提交的离线构建可用以下命令核验，不需要旧 Rental 路径、根测试目录或数据库。要核旧单仓分发，在同一分发命令上改用 `--legacy-single-repo --commit <原固定提交>`。已发行旧包应优先从原资产按记录的 SHA-256 核对。

```sh
node scripts/check-rental-package-build.cjs --platform-only --commit <Zelo完整SHA>
node scripts/verify-rental-distribution.cjs --commit <Zelo完整SHA> --core-repo <独立Rental仓> --core-commit <Rental完整SHA>
```

---

## 项目组成

主工程使用 **npm workspaces**，技术栈为 **TypeScript 5.6、NestJS 10、React 19、Vite 8、Tailwind CSS 4、UIArc、Prisma 5.22、MySQL 8.4**（依赖版本以 [package.json](package.json) 与 [package-lock.json](package-lock.json) 为准）。

```text
Zelo/
├── apps/
│   ├── platform-api/                 # [纯底座] 零 Core 独立公共 API 宿主（48 模型 / 16 迁移）
│   ├── platform-admin/               # [纯底座] 零 Core 独立公共 Web 后台宿主
│   ├── example-tickets-api/          # [示例宿主] 底座 + 工单 Core 独立 API
│   └── example-tickets-admin/        # [示例宿主] 底座 + 工单 Core 独立后台
├── packages/
│   ├── core-contracts/               # [底座] Core 清单/兼容/对象引用/事件与自动化合同、包校验与能力索引 CLI
│   ├── core-host/                    # [底座] Core 注册目录、生命周期与移除预检内核
│   ├── platform-contracts/           # [底座] 无行业依赖的公共身份、租户、人员与设置契约
│   ├── platform-server/              # [底座] 公共认证、管理、订阅、工具、消息、集成、文件、自动化与业务构件单源
│   ├── platform-core-host/           # [底座] 公共身份与标准 Core 授权/绑定/包管理宿主适配
│   ├── platform-admin/               # [底座] 公共后台外壳、设置页与 Core 页面框架（CorePage 等）
│   ├── ui-arc/ & ui-motiq/ & ui-tablecn/  # [底座 UI] 设计系统、动效与数据表格源库
│   ├── ai-native-server/ & ai-native-data/ & ai-native-admin/  # [可选 AI] AI Runtime、数据迁移与控制台
│   ├── mcp-server/                   # [可选 MCP] 受保护 MCP 传输与 OAuth 授权控制面
│   ├── example-tickets-core/         # [示例 Core] 轻量工单业务包
│   └── example-records-core/         # [示例 Core] 通用业务构件与可靠事件/自动化参考包
├── clients/
│   └── harness-plugin/               # [可选 MCP 客户端] Harness 标准 MCP 消费插件
├── config/                           # 统一环境加载与部署校验
├── scripts/                          # 独立运行包打包、Prisma 选择编译、契约校验与 scripts/ops
└── tests/                            # 底座、Core 契约、多租户、订阅、MCP 与内置业务回归测试
```

### A. 公共底座包与独立宿主

| 路径 | 职责说明 | 阅读入口 |
| --- | --- | --- |
| `apps/platform-api` | 默认零 Core 的独立公共 API 宿主（初始化、认证、管理、订阅、消息、集成、Core 包管理） | [宿主导读](apps/platform-api/README.md) |
| `apps/platform-admin` | 默认零 Core 的公共 Web 后台宿主（完整公共外壳、设置与 Core 授权/包管理） | [后台导读](apps/platform-admin/README.md) |
| `packages/core-contracts` | Core 接入清单、合同、包校验 CLI、能力索引 CLI、底座源码导出与五步接入手册 | [接入手册](packages/core-contracts/README.md) |
| `packages/core-host` | Core 目录、部署版本、兼容核验与移除依赖汇总内核 | [内核说明](packages/core-host/README.md) |
| `packages/platform-contracts` | 无行业依赖的公共身份、组织、角色与设置契约 | [契约说明](packages/platform-contracts/README.md) |
| `packages/platform-server` | 公共认证、管理、订阅、字典编号、集成、文件与消息服务的唯一服务端实现 | [服务端导读](packages/platform-server/README.md) |
| `packages/platform-core-host` | 公共身份、标准 Core 授权/绑定与 12 个 Core 包管理 HTTP 接口的宿主适配 | [宿主适配](packages/platform-core-host/README.md) |
| `packages/platform-admin` | 公共后台应用工厂、设置/Core 管理页及面向 Core 开发者的表单/列表/请求框架 | [前端导读](packages/platform-admin/README.md) · [Core 页面开发](packages/platform-admin/src/core/README.md) |
| `packages/ui-arc` 等 | UIArc、Motiq、Tablecn 组件源码、适配层与原始许可 | [UIArc](packages/ui-arc/README.md) · [Motiq](packages/ui-motiq/README.md) · [Tablecn](packages/ui-tablecn/README.md) |

### B. 可选 AI Native 与 MCP 扩展包

| 路径 | 职责说明 | 阅读入口 |
| --- | --- | --- |
| `packages/ai-native-server` | AI Runtime、任务与恢复、Model Gateway、预算与审批事务的单源实现 | [AI 服务端](packages/ai-native-server/README.md) |
| `packages/ai-native-data` | 可选 AI 数据模型、迁移字节与物理检查贡献 | [AI 数据包](packages/ai-native-data/README.md) |
| `packages/ai-native-admin` | AI Native 管理后台页面与控制台组件 | [AI 管理端](packages/ai-native-admin/README.md) |
| `packages/mcp-server` | 受控 MCP 传输、RFC 9728/8414 元数据与 OAuth 同意控制面 | [MCP Server](packages/mcp-server/README.md) |
| `clients/harness-plugin` | Harness 宿主通过标准 OAuth 消费受控 MCP 工具的插件 | [Harness 插件](clients/harness-plugin/README.md) |

### C. 内置业务 Core、多端示例与兼容入口

| 路径 | 职责说明 | 阅读入口 |
| --- | --- | --- |
| `packages/example-tickets-core` | 轻量工单 Core 示例包（非租赁最小参考） | [工单 Core](packages/example-tickets-core/README.md) · [API](apps/example-tickets-api/README.md) · [Web](apps/example-tickets-admin/README.md) |
| `packages/example-records-core` | 通用业务构件与可靠事件/自动化完整接手例 | [Records Core](packages/example-records-core/README.md) · [可靠事件与自动化](packages/platform-server/src/modules/automation/README.md) · [通用业务构件](packages/platform-server/src/modules/business-components/README.md) |
| 独立 Rental 仓：领域包及 `workspace/packages/rental-mcp-host` | 官方租赁业务 Core 包及显式选装的 Rental MCP 宿主 | [Rental Core](https://github.com/JinPen-G/Zelo-rental-core/blob/78edf34dea4ca7ee7d20abe318f6f9696413beb2/README.md) · [API](https://github.com/JinPen-G/Zelo-rental-core/blob/dfb929a71e9e5802c0077ca8552f38f7b301f604/workspace/apps/rental-api/README.md) · [独立 Web](https://github.com/JinPen-G/Zelo-rental-core/blob/5cef75a1814814a4a4ccc1172de15f16dc5ff74e/workspace/apps/rental-admin/README.md) · [MCP 宿主](https://github.com/JinPen-G/Zelo-rental-core/blob/78edf34dea4ca7ee7d20abe318f6f9696413beb2/workspace/packages/rental-mcp-host/README.md) |
| 独立 Rental 的 `multi-core` 开发组合 | Rental + 工单双 Core API 和后台 | [独立组合与历史入口](https://github.com/JinPen-G/Zelo-rental-core#rental-与工单双-core-示例) |
| 独立 Rental 的 `workspace/apps/` | 配套预约网站、企业门户、客户和员工微信小程序；以双仓 `full` 组合构建 | [四端开发与旧验证入口](https://github.com/JinPen-G/Zelo-rental-core/blob/main/README.md#源码开发工作区) |
| 历史组合应用；独立 Rental 的 `workspace/packages/shared` | 原应用沿固定历史提交保留；兼容总出口由 Rental 维护 | [API 装配](https://github.com/JinPen-G/Zelo/blob/46db0945dee92ac916f7265e95948943fc8b641d/apps/api/src/app.module.ts) · [Admin 规则](packages/platform-admin/AGENTS.md) · [shared 出口](https://github.com/JinPen-G/Zelo-rental-core/blob/78edf34dea4ca7ee7d20abe318f6f9696413beb2/workspace/packages/shared/src/index.ts) |
| [Zelo-website](https://github.com/JinPen-G/Zelo-website) | 独立维护的 Zelo 官网；底座构建不安装官网依赖 | [官网源码与许可](https://github.com/JinPen-G/Zelo-website) |

> **关于兼容命名**：品牌、主仓库与独立配套仓库已统一为 Zelo 命名体系（主仓 `JinPen-G/Zelo`、官方 Rental Core 仓 `JinPen-G/Zelo-rental-core`、官网仓 `JinPen-G/Zelo-website`），GitHub Core 发现标签已切换为 **`zelo-core`**。官方底座的新发行继续用 `https://github.com/JinPen-G/Nativark` 作为稳定的 `source.repository`（clone 与浏览源码使用 Zelo 地址），历史包、部署锁和来源收据保持原值；不得修改旧包或手改锁把来源替换为新名称，具体导出和旧安装更新步骤见[更名后的稳定发行来源](packages/core-contracts/README.md#stable-release-source)。为保障既有迁移、构建及客户端兼容，workspace 包名（`@rental-os/*`）及部分环境键（`RENTAL_*`）仍保留原前缀，不影响零 Core 底座的独立导出与运行。

---

## 开发导读

| 你的目标 | 推荐起始入口 |
| --- | --- |
| **接入一个全新业务 Core** | 先读 [五步快速接入](packages/core-contracts/README.md#五步快速接入)，用 `capabilities.js` 查现成组件/API，对照 [example-tickets-core](packages/example-tickets-core/README.md) 落地 |
| **单独导出纯净底座源码** | 阅读 [单独取出底座源码](packages/core-contracts/README.md#单独取出底座源码) 与 [独立公共 API 打包](apps/platform-api/README.md#独立后端运行包) |
| **扩展身份、多租户、订阅或公共设置** | 阅读 [platform-server](packages/platform-server/README.md) 与 [platform-contracts](packages/platform-contracts/README.md) |
| **定制公共后台外壳与 Core 页面组件** | 阅读 [platform-admin](packages/platform-admin/README.md)、[Core 页面开发说明](packages/platform-admin/src/core/README.md) 与 [后台规范](packages/platform-admin/AGENTS.md) |
| **接入或定制 Core 包管理与独立升级** | 阅读 [platform-core-host](packages/platform-core-host/README.md#core-包管理接入) 与 [Core 包管理前端](packages/platform-admin/src/features/core-packages/README.md) |
| **接入跨 Core 可靠事件、自动化或通用业务构件** | 阅读 [可靠事件与自动化](packages/platform-server/src/modules/automation/README.md)、[通用业务构件](packages/platform-server/src/modules/business-components/README.md) 与 [example-records-core](packages/example-records-core/README.md) |
| **启用可选 AI Native 或标准 MCP** | 阅读 [ai-native-server](packages/ai-native-server/README.md)、[mcp-server](packages/mcp-server/README.md) 与 [harness-plugin](clients/harness-plugin/README.md) |
| **参考复杂业务 Core 架构** | 阅读 [Rental Core 导读](https://github.com/JinPen-G/Zelo-rental-core/blob/78edf34dea4ca7ee7d20abe318f6f9696413beb2/README.md) 与 [Rental 独立宿主](https://github.com/JinPen-G/Zelo-rental-core/blob/dfb929a71e9e5802c0077ca8552f38f7b301f604/workspace/apps/rental-api/README.md) |

---

## 验证改动

按改动涉及的层与宿主组合选择对应验证命令（完整脚本清单见 [package.json](package.json)）：

| 验证范围 | 命令 / 入口 | 说明 |
| --- | --- | --- |
| **零 Core 底座构建与类型** | `npm run build:platform-api`、`npm run lint:platform-api`、`npm run build:platform-admin`、`npm run lint:platform-admin` | 独立验证公共 API 与公共后台，不依赖任何业务 Core |
| **所选 Prisma 组合类型检查** | `node scripts/check-selected-prisma-types.cjs --mode <platform\|rental\|rental-ai>` | 内存核验所选 Prisma 5.22 schema 与宿主类型，不连接数据库（[脚本](scripts/check-selected-prisma-types.cjs)） |
| **Core 包合规与能力查询** | `node packages/core-contracts/dist/check.js ...`、`node packages/core-contracts/dist/capabilities.js ...` | 校验标准包清单/OpenAPI/兼容版本，及索引当前源码能力 |
| **独立运行包打包** | [scripts/package-platform-host.cjs](scripts/package-platform-host.cjs)（零 Core / 工单）、`npm run package:rental-host`（Rental） | 生成固定 Linux Docker 运行上下文与编译证据包 |
| **公共接口合同** | `npm run contract:validate`、`npm run dto:validate` | 校验所选平台模块、OpenAPI、DTO 及声明的权限策略 |
| **根公共类型与构建** | `npm run lint`、`npm run build` | 检查并编译公共 API 与后台 |
| **独立 Rental 回归** | [Rental 开发验证](https://github.com/JinPen-G/Zelo-rental-core/blob/main/README.md#运行原-core-回归) | 从固定双仓准备 `full --with-tests` 工作区，构建同版产物后运行其中的 `npm run test:rental` |

旧单仓命令和原业务测试别名保留在[固定完整历史源码](https://github.com/JinPen-G/Zelo/tree/46db0945dee92ac916f7265e95948943fc8b641d)。`test:admin` 与 `*:legacy` 入口会说明该检出方式并停止，不作为当前公共后台验证。Rental 测试和助手由独立仓承接，原件保全不表示全部历史入口已适配当前宿主。

> 数据库集成测试只在明确选择的独占测试库中运行。

---

## 生产部署前检查

在生产环境交付所选的底座与业务 Core 组合前，请逐项核对：

- **构建与锁一致**：固定底座源码发行、Core 标准包与 `core.deployment.lock.json` 摘要，核对 Node 版本、合同版本与迁移链一致；首次部署后由 SaaS 管理员显式登记 Core 部署准入。
- **配置与密钥安全**：使用外部独立环境配置，生产设置 `NODE_ENV=production` 与 `RENTAL_DEPLOYMENT_PROFILE=production`，关闭演示重置开关，使用独立的 32 字节以上随机密钥，并配置明确的 `CORS_ALLOWED_ORIGINS` 与 `TRUST_PROXY_HOPS`。
- **迁移与灾备演练**：在独立环境完成迁移核验、备份与恢复演练（可使用 [scripts/ops](scripts/ops) 下的预检、备份、恢复与升级演练脚本）。
- **外部服务与许可合规**：核对已启用的对象存储、邮件、短信、支付及 AI Provider 凭据与脱敏日志；分发产物保留 MIT 许可证与第三方组件版权文件。

---

## 参与贡献

欢迎通过 Issue 与 Pull Request 参与 Zelo 公共底座建设与文档完善；我们也**特别欢迎各行业开发者基于 Zelo 打造并发布独立的开源或 Open-Core 业务包（含自主商业化的扩展功能模块）**，共同壮大开源 SaaS 业务生态：

1. Fork 本仓库并从最新主干创建语义清晰的功能或修复分支。
2. 保持底座无行业依赖：`platform-*`、`core-contracts`、`core-host` 不得反向依赖具体业务 Core；公共协议变更须经正式包出口同步更新 OpenAPI、生产者与消费者。
3. 提交前按改动范围运行相关类型检查、契约检查与定向测试，并在 PR 描述中写清背景、改动入口与验证结果。
4. 若你使用 AI 编程助手协作开发，请先查阅 [AGENTS.md](AGENTS.md)（Claude 入口见 [CLAUDE.md](CLAUDE.md)）；开发新业务 Core 可直接使用 [Core Agent 模板](packages/core-contracts/README.md#交给开发agent的任务模板)。

> 仓库根目录 `docs/` 保留为维护者本地开发资料，已排除在公开提交与发行包之外；所有面向开源社区的技术与接入文档均随源码模块维护。

---

## 安全反馈

如发现身份认证绕过、跨租户越权、凭据泄露或 Core 权限隔离缺陷，**请勿直接提交公开 Issue**。请先对复现材料脱敏，通过维护者私密渠道或 GitHub Private Vulnerability Reporting 联系报告。

---

## 许可证与第三方致谢

Zelo 公开发布的自有源码及配套说明文档采用 **[MIT License](LICENSE)** 开源，允许自由使用、修改、分发和商业使用；分发时须保留版权与许可证声明。

项目原名 Nativark，许可证保留原作者版权署名。

项目中引用的第三方开源组件与素材遵循各自原始许可证，并在源码与发行包中保留对应版权和来源文件：

- **UIArc**：[许可证](packages/ui-arc/LICENSE) · [来源与集成说明](packages/ui-arc/README.md)
- **Motiq**：[许可证](packages/ui-motiq/LICENSE) · [来源与集成说明](packages/ui-motiq/README.md)
- **Tablecn**：[集成说明](packages/ui-tablecn/README.md)
- **Animate UI（侧栏组件）**：[许可证](packages/platform-admin/src/components/animate-sidebar/LICENSE.md) · [来源与适配说明](https://github.com/JinPen-G/Zelo/blob/46db0945dee92ac916f7265e95948943fc8b641d/apps/admin/src/components/animate-sidebar/README.md)
