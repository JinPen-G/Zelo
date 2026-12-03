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
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6.svg)](package-lock.json)
[![NestJS](https://img.shields.io/badge/NestJS-10-E0234E.svg)](apps/platform-api/README.md)
[![React](https://img.shields.io/badge/React-19-61DAFB.svg)](apps/platform-admin/README.md)
[![Prisma](https://img.shields.io/badge/Prisma-5.22-2D3748.svg)](apps/platform-api/README.md)

[English](README.md) | **简体中文**

---

**Zelo** 的目标很简单：**让一家公司仅用一个 Zelo，即可构建并运行公司内全部对内与对外业务系统**——对内涵盖 Rental、CRM、TMS、WMS、ERP、工单售后等核心运营，对外延伸至官网预约、企业客户门户、小程序与受控开放接口。

各业务以独立 **Core（业务包）** 插装在同一底座上；**员工与用户无需退出系统，按权限切换工作空间即可直达不同业务领域**。底座统一承担身份、权限、对象引用、可靠事件、自动化协作与可选 AI/MCP 控制面，**承载多 Core 之间的安全数据互通，同时绝不僭越任何 Core 的数据主权**。底座默认零 Core 即可独立启动、打包与源码导出。

> **导航**：[界面预览](#界面预览) · [为什么是 Zelo OS](#为什么是-zelo-os) · [架构与能力](#架构与底座能力) · [快速启动](#快速启动) · [开发与发布 Core](#5-步开发并发布业务-core) · [模块与示例](#模块与示例导读)

---

## 界面预览

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/media/zelo-agent-workbench-dark.png">
    <img src=".github/media/zelo-agent-workbench-light.png" alt="Zelo AI Native Agent 工作台（自动适配明暗主题）" width="100%">
  </picture>
</p>
<p align="center"><em><b>AI Native Agent 工作台</b> — 支持 <code>Agent / Admin</code> 双模式切换，内置受控工具调用、Model Gateway 预算记账、实时任务轨迹与人工审批门禁。</em></p>

| Agent 能力插件、MCP 与自动化 | 多租户公共管理工作台 |
| :---: | :---: |
| ![Agent 能力插件与自动化](.github/media/zelo-agent-plugins-light.png) | ![公共管理后台工作台](.github/media/zelo-dashboard-light.png) |
| *按租户授权与 RBAC 隔离的 Core 能力开关与定时工作流* | *统一外壳，含经营指标概览、高优任务队列与明/暗主题* |

| 公共底座 — 加密外部集成 | 业务 Core 示例 — 资产与库存台账 |
| :---: | :---: |
| ![服务商集成](.github/media/zelo-service-providers-light.png) | ![业务 Core 列表](.github/media/zelo-core-assets-light.png) |
| *内置 SMTP、Stripe、S3/OSS/COS 与短信连接器及凭据加密* | *垂直业务包（`Rental Core`）无缝接入底座外壳与统一数据表* |

<details>
<summary>展开查看暗色模式截图</summary>

![Zelo Agent 工作台暗色模式](.github/media/zelo-agent-workbench-dark.png)

![Zelo 管理后台暗色模式](.github/media/zelo-dashboard-dark.png)

</details>

---

## 为什么是 Zelo OS？

企业软件长期两难：要么做成**巨石 ERP**（耦合锁死、改一处崩一片），要么拆成**烟囱 SaaS**（员工天天切账号、靠导表和脆皮 Webhook 拼数据、权限失控）。**Zelo OS 取中间解——做操作系统内核，让业务以独立 Core 运行其上：**

### 一家公司，一个底座，不退系统跨业务协同

- **内外一体，随业务生长插装**：从 1 个核心业务 Core 起步，随扩张随时在同一底座上插装 CRM、工单、TMS、WMS 等新 Core，并挂载官网、企业客户门户与小程序；新业务天然复用同一套身份、组织、权限、集成与消息。
- **不退系统，按权限切换工作空间与业务域**：员工一次登录即可在同一界面按权限自由切换工作空间与业务模块——例如**销售人员**在 CRM 跟进客户时，直接获得工单系统的受限查看权限（实时了解客户售后进展）与租赁/订单的只读履约摘要，却碰不到越权的修改或财务数据；**外部客户**通过同一底座的官网/门户/小程序自助下单与报修，实时联动内部且严守本人/本企业数据边界。

### 互通数据，但绝不僭越数据主权

1. **零行业入侵**：底座只维护通用平台模型与迁移，当前清单以[公共 schema](apps/platform-api/prisma/schema.prisma)和[公共数据计划](apps/platform-api/src/platform-data.ts)为准；每个 Core 自治其 MySQL 表、SQL 迁移、计价/库存规则与写入权威，底座绝不替 Core 改写或重算业务事实。
2. **统一引用，但“引用 ≠ 权限”**：底座通过 [`CoreObjectReference`](packages/core-contracts/src/reference.ts) 统一跨 Core 对象定位，但每次跨 Core 读取或触发动作都实时复核**源 Core 与目标 Core 双侧的成员、对象及字段 ACL**，源侧撤权即止。
3. **同事务交接 + 幂等原收据**：依托底座内置的[可靠事件与自动化引擎](packages/platform-server/src/modules/automation/README.md)（`/events`、`/automation`），源 Core 在原事务内交接最小受权事实，目标 Core 按固定幂等键执行自身原动作并留存收据，结果不明时只查原收据、绝不盲目重发。
4. **独立升级与受控 AI**：底座与每个 Core 各自独立升级和回退；AI Native / MCP 完全可选，跨 Core 编排全程受当前操作人真实权限、审批门禁与预算单账约束。

### 典型跨 Core 协同场景

| 业务组合 | 跨 Core 数据互通与职责边界 |
| --- | --- |
| **Rental × CRM** | 租赁订单结算后同事务交接完成事实；CRM 经授权沉淀服务时间线、自动跟进，并对租赁客户做价值分层、复购分析与沉默唤醒，绝不篡改租赁账本 |
| **Rental × TMS** | 车辆/装备租约由 Rental 管理；涉及送车上门、异地取还或跨仓调拨时，TMS 承接车队排班、路线规划、在途跟踪、运费核算与车辆精细化调度维保，完成后回传原收据 |
| **Rental / CRM × 工单售后** | 归还验收异常或大客户投诉自动拉起售后/维修工单；技术团队凭最小受权上下文闭环处理，进度与收据反哺原业务视图，不暴露全量财务与客户隐私 |
| **CRM / 订单 × WMS / ERP** | 赢单或履约确认经受控规则触发 WMS 备货出库，出库后再触发财务/ERP 应收与开票；库存与财务权威留在各自 Core，底座兜底幂等与因果追踪 |
| **多 Core × AI Agent / MCP** | Agent 按操作人真实多 Core 权限串联读取受权事实（如“筛出本月到期高价值客户 → 核对车辆在途/整备状态 → 起草续租方案待审批”），审批与写入仍归所属 Core |

> **当前进展边界**：上述底座机制（零 Core 运行、两级 Core 授权、独立升级、`CoreObjectReference`、可靠事件/自动化、通用业务构件与 AI/MCP）**均已在主仓落地**；`Example Tickets`、`Example Records`、`Rental Core` 与 `CRM Core` 在本仓 workspace 维护，各自保留独立包、版本、迁移和权限。`TMS / WMS / ERP` 等面向社区共建。

---

## 架构与底座能力

```mermaid
flowchart TD
    Internal[对内统一工作台 · 不退系统按权限切换工作空间与业务域] --> Identity
    External[对外触点 · 品牌官网 / 企业客户门户 / 小程序 / 受控 MCP] --> Identity
    subgraph Base[Zelo OS 公共底座内核 · 零行业耦合]
        Identity[统一身份认证 / 多租户 / 组织 RBAC] --> CoreHost[Core 宿主、两级授权与包管理]
        Console[公共外壳 / 订阅 / 集成 / 业务构件] --> CoreHost
        Collab[跨 Core 对象引用 · 可靠事件 & 自动化总线] --> CoreHost
        AI[可选 AI Native Runtime / Model Gateway / MCP] --> CoreHost
        Data[公共平台数据层 · 通用模型 / 版本化迁移]
    end
    CoreHost <-->|受权事实、对象引用与原收据| Rental[Rental Core · 租赁]
    CoreHost <-->|受权事实、对象引用与原收据| CRM[CRM Core · 客户经营]
    CoreHost <-->|受权事实、对象引用与原收据| Ecosystem[TMS / WMS / ERP / 工单 / 你的 Core]
    Rental --> RentalData[自治租赁库表与多端]
    CRM --> CrmData[自治客户库表与分析]
    Ecosystem --> EcoData[各 Core 自治库表与迁移]
```

| 底座能力域 | 开箱即用能力 | 核心模块 |
| --- | --- | --- |
| **身份、多租户与安全** | SaaS/租户两级账号、JWT 刷新撤销、组织与 RBAC 权限树、登录限流、安全基线 | [platform-server](packages/platform-server/README.md) · [platform-contracts](packages/platform-contracts/README.md) |
| **公共管理外壳与 UI** | React 19 + UIArc 统一外壳、明暗主题/品牌色、中英文切换、公共设置，以及 Core 页面框架（`CorePage` / `CoreList` / `useCoreForm`） | [platform-admin](packages/platform-admin/README.md) · [Core 页面开发](packages/platform-admin/src/core/README.md) |
| **订阅、集成与平台工具** | 租户订阅与商业配额、字典与编号规则、筛选预设、邮箱邀请、SMTP/IMAP、AES-GCM 凭据加密、文件/通知/异步任务 | [platform-api](apps/platform-api/README.md) · [platform-server](packages/platform-server/README.md) |
| **Core 生命周期与独立升级** | 标准包清单与兼容检查、SaaS 租户授权、成员 Core 分配、停用/移除依赖预检、`zelo-core` 在线发现与固定部署锁 | [core-contracts](packages/core-contracts/README.md) · [core-host](packages/core-host/README.md) · [platform-core-host](packages/platform-core-host/README.md) |
| **跨 Core 协作与通用构件** | `CoreObjectReference`、同事务可靠事件与不可变自动化规则、可选通用业务构件（扩展字段/视图/导入导出/评论附件） | [可靠事件与自动化](packages/platform-server/src/modules/automation/README.md) · [通用业务构件](packages/platform-server/src/modules/business-components/README.md) |
| **可选 AI Native 与 MCP** | 编排与恢复、Model Gateway、预算单账、知识 ACL、人工审批与原收据核对、OAuth 保护 MCP Server 与 Harness 插件 | [ai-native-server](packages/ai-native-server/README.md) · [mcp-server](packages/mcp-server/README.md) · [harness-plugin](clients/harness-plugin/README.md) |

> **分工铁律**：底座管身份、多租户、两级 Core 授权、外壳、跨 Core 协作总线与升级预检；业务 Core 管自身数据表、SQL 迁移、领域权限、规则校验、页面正文与原操作收据。

---

## 快速启动

环境要求：**Node.js >= 22.12**（推荐 22 LTS）· **npm** · **MySQL 8.4**（或 Docker Compose）。

### 同仓开发 Rental 与 CRM

底座与两个 Core 在这个 Git 仓库统一开发。`packages/platform-*` 是底座，`packages/rental-core`、`packages/crm-core` 是业务包；`apps/rental-api` 提供原宿主，`apps/crm-api` / `apps/crm-admin` 显式装配双 Core。独立业务版本、迁移、权限与包协议继续保留。原独立仓保留历史，不需要另建源码副本。

在根目录的本地 `.env.development.local` 配置 `DATABASE_URL`（本机 MySQL）、原 `AUTH_TOKEN_SECRET` 与必要的 `INTEGRATION_SECRET_KEY`。已有数据库必须保留原密钥和数据，不重新 seed：

```bash
npm ci
npm run dev:prepare
npm run dev:migration-status
# 只有已核备份并明确要前进数据库时，才执行 npm run dev:migrate
npm run dev
```

后台默认 **http://127.0.0.1:5175**，API 默认 **http://127.0.0.1:3000**，仅监听本机。`dev` 读取当前仓库源码：底座和 Core 页面由 Vite 热更新；合同、后端源码、对应 tsconfig、包版本或迁移变更通过原编译与完整包校验后重启。合同保留当前树的 CJS 构建次序，不从其他工作树读取产物。`dev:admin`、`dev:api` 可分别启动。根依赖或开发启动配置改变后，重新安装锁定依赖并重启 `dev`。启动不迁移、不初始化、不设置演示密码。开发准备记录位于忽略的 `output/development/workspace.json`，记录实际源码根、基础提交、源码与包摘要和版本；它不是发行证明。生产构建仍使用固定完整包，不采用源码开发模式。

`packages/` 保存纳入本仓开发的源码；从 GitHub 安装第三方 Core 则进入管理员指定的包安装根，安装器按 `<Core ID>-<版本>-<SHA256>` 隔离保存，通过部署锁装配，不覆盖 `packages/` 中的开发源码。安装目录可以位于同一 Zelo 项目目录内，但属于运行材料，不提交到 Git；不能在安装产物中直接改业务源码。需要接管第三方 Core 开发时，另行保留许可和固定来源迁入 workspace，再构建、验收及发布新版本。

原 Rental 兼容 AI 副本位于 `packages/rental-legacy-ai-*`，不会覆盖当前公共 AI 包。普通双 Core 开发默认不启用 AI。第三方 Core 仍可独立发布，通过原接入合同安装；同仓不允许 Core 重建外壳、主题、按钮颜色、Auth 或 Router，参见[后台 UI 与 token 规范](packages/platform-admin/src/core/README.md#ui-与-token-接入)。

### 启动零 Core 纯净底座

先在本地 MySQL 建一个独占空库（库名需匹配 `zelo_platform_*`），在当前终端设置 `ZELO_PLATFORM_DATABASE_URL`、`AUTH_TOKEN_SECRET`（≥32 字节）与 `SEED_PLATFORM_PASSWORD`（≥8 位含字母和数字）：

```bash
git clone https://github.com/JinPen-G/Zelo.git && cd Zelo
npm ci
npm run db:generate && npm run build
npm run db:migrate:deploy && npm run db:initialize
npm run dev:platform
```

启动后访问公共后台 **`http://127.0.0.1:5176`**（API 默认 `:3091`，可用 `ZELO_PLATFORM_WEB_PORT` / `ZELO_PLATFORM_API_PORT` 覆盖），用 `platform / admin` 登录后即可管理租户、权限、集成与 `/platform/core-packages`。

> **运行含业务 Core 的宿主**：单工单示例见 [example-tickets-api](apps/example-tickets-api/README.md#单工单的五步)；原租赁宿主见 [Rental API](apps/rental-api/README.md)，Rental＋CRM 显式组合见 [CRM API](apps/crm-api/README.md)。两个 Core 均从本仓源码开发，使用上方同仓命令。完整环境与生产配置见 [apps/platform-api](apps/platform-api/README.md) 与 [config/environment.cjs](config/environment.cjs)。

---

## 5 步开发并发布业务 Core

无需改动底座源码，沿 [五步快速接入手册](packages/core-contracts/README.md#五步快速接入) 即可落地（也可直接把 [Agent 任务模板](packages/core-contracts/README.md#交给开发agent的任务模板) 交给 AI 编程助手）：

1. **生成或定义清单与迁移**：用 `create.js` 生成最小 Core 或对照 [example-tickets-core](packages/example-tickets-core/README.md) 声明 Core ID、权限与独立 SQL 迁移。
2. **实现领域服务与同源 OpenAPI**：复用底座身份、权限、事务与可靠事件接点，由同一 Schema 驱动校验与 OpenAPI（AI 工具完全可选）。
3. **声明后台页面与主操作**：使用 `@rental-os/platform-admin/core` 的 `CorePage`、`CoreList`、`useCoreForm`，自动继承外壳、主题与缓存隔离。
4. **打包并用 `check.js` 校验**：生成标准 `.tgz`（含 `core.manifest.json`、`openapi.json`、`CORE_GUIDE.md` 与 SQL 迁移）并核验零违规。
5. **宿主装配与两级授权**：写入部署锁、应用迁移，经 SaaS 管理员开通租户、租户管理员分配成员即可使用。

```bash
npm run build -w @rental-os/core-contracts
node packages/core-contracts/dist/capabilities.js --query SaveButton --json          # 查底座已有组件/页面/API
node packages/core-contracts/dist/check.js <Core目录> --host <宿主版本JSON> --json    # 校验标准 Core 包合规
npm run export:platform -- --repo . --repository https://github.com/JinPen-G/Zelo --commit <完整SHA> --out zelo-platform.tgz
```

> **生态发现与商业化**：公开 Core 仓库打上 GitHub Topic **`zelo-core`** 并在 Release 附 `.tgz` 产物，全球 Zelo 实例即可在 `/platform/core-packages` 在线发现并核验安装。底座采用宽松的 **[MIT License](LICENSE)**——你可以自由开源基础 Core，也可以采用 **Open-Core** 售卖增值插件/多端/行业连接器，或发行独立商业 Core，并与其他社区 Core 在同一 Zelo OS 中组合交付。

---

## 模块与示例导读

技术栈：**TypeScript 5.9 · NestJS 10 · React 19 · Vite 8 · Tailwind CSS 4 · UIArc · Prisma 5.22 · MySQL 8.4**（npm workspaces）。

| 分类 | 路径 / 仓库 | 说明与文档入口 |
| --- | --- | --- |
| **纯净底座宿主** | `apps/platform-api` · `apps/platform-admin` | 零 Core 独立 API 与后台宿主：[API](apps/platform-api/README.md) · [后台](apps/platform-admin/README.md) |
| **底座核心包** | `packages/core-contracts` · `core-host` · `platform-*` | Core 契约/校验/脚手架与平台服务端/后台核心：[接入手册](packages/core-contracts/README.md) · [内核](packages/core-host/README.md) · [服务端](packages/platform-server/README.md) · [宿主适配](packages/platform-core-host/README.md) · [前端](packages/platform-admin/README.md) |
| **基础 UI 库** | `packages/ui-arc` · `ui-motiq` · `ui-tablecn` | 设计系统、动效与表格源码库：[UIArc](packages/ui-arc/README.md) · [Motiq](packages/ui-motiq/README.md) · [Tablecn](packages/ui-tablecn/README.md) |
| **可选 AI & MCP** | `packages/ai-native-*` · `mcp-server` · `clients/harness-plugin` | AI 编排/模型网关/预算与 OAuth MCP：[AI 服务端](packages/ai-native-server/README.md) · [AI 数据](packages/ai-native-data/README.md) · [AI 后台](packages/ai-native-admin/README.md) · [MCP](packages/mcp-server/README.md) · [Harness 插件](clients/harness-plugin/README.md) |
| **轻量工单示例** | `packages/example-tickets-core` · `apps/example-tickets-*` | 最小非租赁 Core 样板（3 表 + 4 页 + 停用重开）：[源码](packages/example-tickets-core/README.md) · [API](apps/example-tickets-api/README.md) · [Web](apps/example-tickets-admin/README.md) |
| **构件与自动化范本** | `packages/example-records-core` | 通用业务构件 + 可靠事件/自动化完整接手例：[Records Core](packages/example-records-core/README.md) |
| **Rental Core** | `packages/rental-core` · `apps/rental-*` | 在本仓维护的业务包与客户端：[Core](packages/rental-core/README.md) · [API](apps/rental-api/README.md) · [后台](apps/rental-admin/README.md)；[历史仓库与发行](https://github.com/JinPen-G/Zelo-rental-core/releases)保留 |
| **CRM Core** | `packages/crm-core` · `apps/crm-*` | CRM 业务包及显式单／双 Core 宿主：[Core](packages/crm-core/README.md) · [API](apps/crm-api/README.md) · [后台](apps/crm-admin/README.md) |
| **官网** | [JinPen-G/Zelo-website](https://github.com/JinPen-G/Zelo-website) | 独立维护的 Zelo 官网仓库（不进入底座依赖） |

<details>
<summary>展开查看常用验证命令、兼容命名与历史版本说明</summary>

- **常用验证**：`npm run lint` / `npm run build`（公共 API 与后台）；`npm run contract:validate` / `npm run dto:validate`（公共接口与权限策略）；`node scripts/check-selected-prisma-types.cjs --mode <platform|rental|rental-ai>`（内存校验 Prisma 类型）；独立打包与运维脚本见 [scripts/package-platform-host.cjs](scripts/package-platform-host.cjs) 与 [scripts/ops/deployment/README.md](scripts/ops/deployment/README.md)。
- **兼容命名**：主仓与配套仓已统一为 Zelo 命名体系，GitHub 发现标签为 `zelo-core`；官方底座新发行沿用 `https://github.com/JinPen-G/Nativark` 作为稳定 `source.repository`（见[更名后的稳定发行来源](packages/core-contracts/README.md#stable-release-source)），`@rental-os/*` 包名与部分 `RENTAL_*` 环境变量前缀保留作迁移兼容，不影响零 Core 独立导出。
- **历史单仓旧版**：旧单仓组合应用与旧工作流（[.github/workflows/nativark-release.yml](.github/workflows/nativark-release.yml)）固定保存在历史提交 [`46db0945…`](https://github.com/JinPen-G/Zelo/tree/46db0945dee92ac916f7265e95948943fc8b641d)；当前底座、Rental、CRM 在本仓统一开发，历史仓库与第三方包安装继续保留原固定来源协议。

</details>

---

## 贡献、安全与许可

- **参与贡献**：欢迎提交 PR 与 Issue，更欢迎打造并发布各行业的开源或 Open-Core 业务包。请保持底座零行业耦合（`platform-*` / `core-*` 不反向依赖具体业务 Core）；AI 协作请先阅读 [AGENTS.md](AGENTS.md)（Claude 入口见 [CLAUDE.md](CLAUDE.md)）。
- **安全反馈**：如发现鉴权绕过、跨租户越权、凭据泄露或 Core 隔离缺陷，**请勿开公开 Issue**，请通过 GitHub Private Vulnerability Reporting 脱敏报告。
- **许可证**：自有公开源码与文档采用 **[MIT License](LICENSE)**（原名 Nativark，保留原版权署名）。第三方组件保留原始许可：[UIArc](packages/ui-arc/LICENSE) · [Motiq](packages/ui-motiq/LICENSE) · [Tablecn](packages/ui-tablecn/README.md) · [Animate UI](packages/platform-admin/src/components/animate-sidebar/LICENSE.md)。
