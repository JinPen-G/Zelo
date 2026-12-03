# Zelo

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="packages/platform-admin/public/brand/zelo-logo-white.svg">
  <img src="packages/platform-admin/public/brand/zelo-logo-black.svg" alt="Zelo" width="240">
</picture>

**An open-source, multi-tenant Business OS foundation (Zelo OS) for interoperable Business Cores and AI-native applications.**

*面向多 Core 协同与 AI Native 应用的开源多租户业务操作系统（Zelo OS）底座。*

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Platform Base](https://img.shields.io/github/v/release/JinPen-G/Zelo?label=Base&color=0F766E)](https://github.com/JinPen-G/Zelo/releases/latest)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D22.12-339933.svg)](package.json)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6.svg)](package-lock.json)
[![NestJS](https://img.shields.io/badge/NestJS-10-E0234E.svg)](apps/platform-api/README.md)
[![React](https://img.shields.io/badge/React-19-61DAFB.svg)](apps/platform-admin/README.md)
[![Prisma](https://img.shields.io/badge/Prisma-5.22-2D3748.svg)](apps/platform-api/README.md)

**English** | [简体中文](README.zh-CN.md)

---

**Zelo** has one clear goal: **let a single company build and run all of its internal and external business systems on one unified Zelo OS foundation**—internally covering Rental, CRM, TMS, WMS, ERP, and Ticketing, and externally powering branded storefronts, enterprise customer portals, Mini Programs, and governed open APIs.

Each domain plugs in as an autonomous **Core (business package)**. **Employees and users never have to sign out across disconnected tools—they switch workspaces and business domains inside one Zelo shell according to their granted permissions.** The base owns identity, RBAC, canonical object references, reliable events, automation, and optional AI/MCP control planes—**enabling safe cross-Core data interoperability without ever trespassing on any Core's data sovereignty.** The base boots, builds, and exports cleanly with zero Cores installed.

> **Quick Links**: [Preview](#interface-preview) · [Why Zelo OS](#why-zelo-os) · [Architecture & Capabilities](#architecture--base-capabilities) · [Quick Start](#quick-start) · [Build a Core](#build--publish-a-core-in-5-steps) · [Modules & Examples](#modules--examples)

---

## Interface Preview

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/media/zelo-agent-workbench-dark.png">
    <img src=".github/media/zelo-agent-workbench-light.png" alt="Zelo AI Native Agent Workbench (auto Light/Dark)" width="100%">
  </picture>
</p>
<p align="center"><em><b>AI Native Agent Workbench</b> — Dual-mode <code>Agent / Admin</code> shell with governed tool calls, Model Gateway budget accounting, live execution trace, and human approval gates.</em></p>

| Agent Capabilities, MCP & Automations | Shared Multi-Tenant Admin Dashboard |
| :---: | :---: |
| ![Agent Capabilities and Automations](.github/media/zelo-agent-plugins-light.png) | ![Shared Admin Dashboard](.github/media/zelo-dashboard-light.png) |
| *Permission-scoped Core capabilities & scheduled workflows* | *Unified shell with KPIs, priority queue & Light/Dark themes* |

| Platform Base — Encrypted Integrations | Business Core Example — Assets & Inventory |
| :---: | :---: |
| ![Service Providers](.github/media/zelo-service-providers-light.png) | ![Business Core Workspace](.github/media/zelo-core-assets-light.png) |
| *Built-in SMTP, Stripe, S3/OSS/COS & SMS connectors with AES-GCM vault* | *Vertical Core (`Rental Core`) mounted cleanly into shared tables* |

<details>
<summary>View Dark Mode screenshots</summary>

![Zelo Agent Workbench Dark Mode](.github/media/zelo-agent-workbench-dark.png)

![Zelo Admin Console Dark Mode](.github/media/zelo-dashboard-dark.png)

</details>

---

## Why Zelo OS?

Enterprise software has been stuck between **rigid monolithic ERPs** (tangled schemas, risky upgrades) and **fragmented SaaS silos** (constant re-logins, fragile webhooks, broken permissions). **Zelo OS takes the operating-system model—a neutral kernel running autonomous Business Cores:**

### One Company, One Base — Zero-Logout Cross-Domain Collaboration

- **Internal & External on One Kernel**: Start with one core business package and install CRM, Ticketing, TMS, or WMS on the same base as your company grows, alongside storefronts, enterprise portals, and Mini Programs—inheriting unified identity, org RBAC, integrations, files, and messaging out of the box.
- **Zero Logouts — Switch Workspaces & Domains by Permission**: Staff sign in once and move across permitted business domains inside one shell. A **sales rep** works in CRM while holding scoped read-only visibility into Support Tickets (seeing live customer repair status) and Rental fulfillment summaries—without ever editing tickets or viewing other teams' financials. **External customers** self-serve via storefronts, portals, and Mini Programs synced live with internal ops while strictly isolated to authorized projections.

### Interoperable Data Without Data Trespassing

1. **Zero Industry Intrusion**: The base maintains industry-agnostic models in the [public schema](apps/platform-api/prisma/schema.prisma) and migrations in the [public data plan](apps/platform-api/src/platform-data.ts). Each Core owns its own MySQL tables, raw SQL migrations, pricing/stock logic, and write authority—the base never creates industry tables or mutates Core facts behind its back.
2. **Canonical References Where Reference ≠ Authority**: [`CoreObjectReference`](packages/core-contracts/src/reference.ts) gives Cores a uniform way to point at objects across domains, but every cross-Core read or action re-verifies live membership, Core grants, and object/field ACLs on **both source and target Cores**. Source revocation stops downstream reads immediately.
3. **Transactional Fact Handoff & Original Receipts**: Powered by the built-in [Reliable Events & Automation Engine](packages/platform-server/src/modules/automation/README.md) (`/events`, `/automation`), a source Core hands off minimal authorized facts inside its original transaction; target Cores run idempotent actions and persist original receipts—`unknown` states always reconcile by original receipt, never blind retries.
4. **Independent Upgrades & Opt-In AI**: Base and Cores upgrade and roll back independently. AI Native and MCP are strictly opt-in; cross-Core agent orchestration enforces live multi-Core permissions, approval gates, and a single budget ledger.

### Multi-Core Collaboration Examples

| Core Combination | Governed Interoperability & Sovereignty Boundary |
| --- | --- |
| **Rental × CRM** | Settled rental orders hand off completion facts in-transaction; CRM logs service timelines, creates follow-ups, and runs customer value, repeat-cycle, and churn analysis—without touching Rental's billing ledger |
| **Rental × TMS** | Rental owns vehicle/equipment contracts and billing; when delivery, remote pickup, or cross-branch transfer is needed, TMS handles fleet dispatch, routing, GPS tracking, freight, and maintenance, returning original receipts |
| **Rental / CRM × Ticketing** | Inspection damage or enterprise complaints auto-create repair/support tickets; technicians resolve with ticket-scoped context and feed receipts back without exposing financial or customer PII |
| **CRM / Orders × WMS / ERP** | Won deals or confirmed orders trigger WMS picking/outbound and then ERP/Finance invoicing via immutable rules; stock stays in WMS and ledgers stay in Finance with end-to-end idempotency |
| **Multi-Core × AI Agent / MCP** | Agents compose live authorized facts across Cores (e.g., *"find expiring high-value leases (CRM) → check fleet dispatch & maintenance (Rental + TMS) → draft renewal plan for human approval"*) while each Core enforces auth and writes |

> **Current Scope**: All OS kernel primitives above (zero-Core runtime, two-tier Core grants, independent upgrades, `CoreObjectReference`, reliable events/automation, business components, and AI/MCP) **ship in this repository**. `Example Tickets`, `Example Records`, `Rental Core`, and `CRM Core` are maintained in this workspace. Each Core retains its own package, version, migrations and authorization. `TMS / WMS / ERP` Cores are open for community co-creation.

---

## Architecture & Base Capabilities

```mermaid
flowchart TD
    Internal[Unified Internal Workspace · Zero-Logout Workspace & Domain Switching by Permission] --> Identity
    External[External Touchpoints · Storefront / Enterprise Portal / Mini Programs / Governed MCP] --> Identity
    subgraph Base[Zelo OS Base Kernel · Zero Industry Coupling]
        Identity[Unified Auth / Multi-Tenancy / Org RBAC] --> CoreHost[Core Host, Two-Tier Grants & Package Manager]
        Console[Admin Shell / Subscriptions / Integrations / Business Components] --> CoreHost
        Collab[Cross-Core Object Ref · Reliable Events & Automation Bus] --> CoreHost
        AI[Optional AI Native Runtime / Model Gateway / MCP] --> CoreHost
        Data[Platform Data Layer · Public Schema / Versioned Migrations]
    end
    CoreHost <-->|Authorized facts, references & original receipts| Rental[Rental Core · Rental]
    CoreHost <-->|Authorized facts, references & original receipts| CRM[CRM Core · Customer Ops]
    CoreHost <-->|Authorized facts, references & original receipts| Ecosystem[TMS / WMS / ERP / Ticketing / Your Core]
    Rental --> RentalData[Autonomous Rental Tables & Clients]
    CRM --> CrmData[Autonomous Customer Tables & Analytics]
    Ecosystem --> EcoData[Autonomous Core Tables & Migrations]
```

| Base Domain | Built-in Capabilities | Modules |
| --- | --- | --- |
| **Identity, Multi-Tenancy & Security** | Two-tier SaaS/tenant accounts, JWT refresh/revocation, org & RBAC trees, rate limiting, security baselines | [platform-server](packages/platform-server/README.md) · [platform-contracts](packages/platform-contracts/README.md) |
| **Shared Admin Shell & UI** | React 19 + UIArc shell, Light/Dark themes & brand accent, EN/ZH locales, shared settings, Core UI primitives (`CorePage`, `CoreList`, `useCoreForm`) | [platform-admin](packages/platform-admin/README.md) · [Core Page Guide](packages/platform-admin/src/core/README.md) |
| **Subscriptions, Integrations & Tools** | Subscription plans & commerce quotas, dictionaries, numbering, filter presets, email invites, SMTP/IMAP, AES-GCM vault, files/notifications/jobs | [platform-api](apps/platform-api/README.md) · [platform-server](packages/platform-server/README.md) |
| **Core Lifecycle & Independent Upgrades** | Manifest & compatibility checks, SaaS tenant grants, member assignments, disable/remove preflight, `zelo-core` online discovery & pinned deployment locks | [core-contracts](packages/core-contracts/README.md) · [core-host](packages/core-host/README.md) · [platform-core-host](packages/platform-core-host/README.md) |
| **Cross-Core Events & Business Components** | `CoreObjectReference`, transactional reliable events & immutable automation rules, optional shared business components (custom fields, views, CSV/XLSX transfer, comments & attachments) | [Events & Automation](packages/platform-server/src/modules/automation/README.md) · [Business Components](packages/platform-server/src/modules/business-components/README.md) |
| **Optional AI Native & MCP** | Task orchestration/recovery, Model Gateway, budget ledger, knowledge ACLs, human approval & receipt reconciliation, OAuth MCP Server & Harness plugin | [ai-native-server](packages/ai-native-server/README.md) · [mcp-server](packages/mcp-server/README.md) · [harness-plugin](clients/harness-plugin/README.md) |

> **Ownership Rule**: The base owns identity, tenancy, two-tier grants, shell, cross-Core collaboration bus, and upgrade preflight. Each Core owns its tables, SQL migrations, domain permissions, rules, pages, and original receipts.

---

<a id="本地运行"></a>

## Quick Start

### Develop the platform, Rental and CRM together

The source of all three now lives in this Git repository and npm workspace. Business implementations live in `packages/rental-core` and `packages/crm-core`; `apps/` contains runnable hosts and clients. Keep each Core's versions, migrations and authorization boundaries. Historical independent repositories and published assets remain unchanged.

Configure the local MySQL URL and the existing authentication/integration secrets in the root `.env.development.local`, then run `npm ci`, `npm run dev:prepare`, and `npm run dev`. The admin at **http://127.0.0.1:5175** reads the current platform and Core sources through Vite HMR. The API at **http://127.0.0.1:3000** rebuilds and restarts on backend source changes. `dev:admin` and `dev:api` start each side separately. Startup never migrates, seeds or resets accounts; use `dev:migration-status` and explicitly approved `dev:migrate` after a verified backup. Development receipts are not release artifacts. See the [Chinese development instructions](README.zh-CN.md#同仓开发-rental-与-crm) for details.

Core UI must use the platform shell, components and semantic tokens, including action colors and interaction states. Follow the [UI integration contract](packages/platform-admin/src/core/README.md#ui-与-token-接入). The optional Rental legacy AI packages have separate names and cannot replace the current public AI implementation.

Both development servers bind to loopback. Page TSX/CSS uses HMR; backend/contracts, their package metadata, tsconfig and migrations trigger a verified rebuild. Restart after changing root dependencies or launcher configuration. GitHub-installed third-party Cores remain immutable packages under the configured installation root, in `<Core ID>-<version>-<SHA256>` directories. That root may live inside this project, but is not a source workspace or committed runtime data. Explicitly import licensed source into `packages/` only when taking over its development; installation never overwrites local Core source.

Prerequisites: **Node.js >= 22.12** (22 LTS recommended) · **npm** · **MySQL 8.4** (or Docker Compose).

### Boot the Zero-Core Base

Create an empty local MySQL database named `zelo_platform_*` and export `ZELO_PLATFORM_DATABASE_URL`, `AUTH_TOKEN_SECRET` (>= 32 bytes), and `SEED_PLATFORM_PASSWORD` (>= 8 chars with letters & digits):

```bash
git clone https://github.com/JinPen-G/Zelo.git && cd Zelo
npm ci
npm run db:generate && npm run build
npm run db:migrate:deploy && npm run db:initialize
npm run dev:platform
```

Open **`http://127.0.0.1:5176`** (API `:3091`, override via `ZELO_PLATFORM_WEB_PORT` / `ZELO_PLATFORM_API_PORT`) and sign in as `platform / admin` to manage tenants, RBAC, integrations, and `/platform/core-packages`.

> **Running Hosts with Business Cores**: See [example-tickets-api](apps/example-tickets-api/README.md#单工单的五步) for the minimal starter, [Rental API](apps/rental-api/README.md) for the Rental host, and [CRM API](apps/crm-api/README.md) for the explicit Rental + CRM composition. Develop both Cores from this repository with the commands above. Full environment details live in [apps/platform-api](apps/platform-api/README.md) and [config/environment.cjs](config/environment.cjs).

---

## Build & Publish a Core in 5 Steps

Attach a new vertical Core without modifying base source code—follow the [5-Step Integration Guide](packages/core-contracts/README.md#五步快速接入) or paste the [Agent Task Template](packages/core-contracts/README.md#交给开发agent的任务模板) directly to your coding agent:

1. **Scaffold Manifest & Migrations**: Generate a minimal Core with `create.js` or model after [example-tickets-core](packages/example-tickets-core/README.md) with your Core ID, permissions, and standalone SQL migrations.
2. **Implement Domain Services & Single-Source OpenAPI**: Reuse base auth, transactions, and event handoff; drive validation and OpenAPI from one schema (AI tools optional).
3. **Contribute Admin Pages**: Use `CorePage`, `CoreList`, and `useCoreForm` from `@rental-os/platform-admin/core` to inherit shell, theming, and cache isolation.
4. **Package & Verify with `check.js`**: Build a standard `.tgz` (`core.manifest.json`, `openapi.json`, `CORE_GUIDE.md`, SQL migrations) and verify zero violations.
5. **Assemble & Grant**: Pin the package in a host deployment lock, run migrations, grant the Core to tenants as SaaS admin, and assign members as tenant admin.

```bash
npm run build -w @rental-os/core-contracts
node packages/core-contracts/dist/capabilities.js --query SaveButton --json          # Index live base components/pages/APIs
node packages/core-contracts/dist/check.js <core-dir> --host <host-json> --json      # Verify Core package compliance
npm run export:platform -- --repo . --repository https://github.com/JinPen-G/Zelo --commit <full-sha> --out zelo-platform.tgz
```

> **Discovery & Commercialization**: Add GitHub Topic **`zelo-core`** and attach your `.tgz` artifact to a Release to appear automatically in `/platform/core-packages` on any Zelo deployment. Because the base is **[MIT-licensed](LICENSE)**, you control your Core's license and business model—open-source, **Open-Core** with paid add-ons/clients/connectors, or standalone commercial Cores that compose cleanly with other community Cores on Zelo OS.

---

## Modules & Examples

Stack: **TypeScript 5.9 · NestJS 10 · React 19 · Vite 8 · Tailwind CSS 4 · UIArc · Prisma 5.22 · MySQL 8.4** (npm workspaces).

| Category | Path / Repository | Purpose & Docs |
| --- | --- | --- |
| **Zero-Core Hosts** | `apps/platform-api` · `apps/platform-admin` | Standalone zero-Core API & admin hosts: [API](apps/platform-api/README.md) · [Admin](apps/platform-admin/README.md) |
| **Base Packages** | `packages/core-contracts` · `core-host` · `platform-*` | Contracts/CLIs/scaffold & platform backend/frontend: [Guide](packages/core-contracts/README.md) · [Kernel](packages/core-host/README.md) · [Server](packages/platform-server/README.md) · [Host Adapter](packages/platform-core-host/README.md) · [Admin](packages/platform-admin/README.md) |
| **Base UI Libraries** | `packages/ui-arc` · `ui-motiq` · `ui-tablecn` | Design system, motion & data-table sources: [UIArc](packages/ui-arc/README.md) · [Motiq](packages/ui-motiq/README.md) · [Tablecn](packages/ui-tablecn/README.md) |
| **Optional AI & MCP** | `packages/ai-native-*` · `mcp-server` · `clients/harness-plugin` | AI orchestration/gateway/budget & OAuth MCP: [AI Server](packages/ai-native-server/README.md) · [AI Data](packages/ai-native-data/README.md) · [AI Admin](packages/ai-native-admin/README.md) · [MCP](packages/mcp-server/README.md) · [Harness Plugin](clients/harness-plugin/README.md) |
| **Starter Core** | `packages/example-tickets-core` · `apps/example-tickets-*` | Minimal non-rental Core (3 tables, 4 pages, disable/re-enable): [Core](packages/example-tickets-core/README.md) · [API](apps/example-tickets-api/README.md) · [Web](apps/example-tickets-admin/README.md) |
| **Components & Events Ref** | `packages/example-records-core` | Complete reference for shared business components & reliable events/automation: [Records Core](packages/example-records-core/README.md) |
| **Rental Core** | `packages/rental-core` · `apps/rental-*` | Business package and clients maintained in this workspace: [Core](packages/rental-core/README.md) · [API](apps/rental-api/README.md) · [Admin](apps/rental-admin/README.md). [Historical repository and releases](https://github.com/JinPen-G/Zelo-rental-core/releases) remain unchanged |
| **CRM Core** | `packages/crm-core` · `apps/crm-*` | CRM business package and explicit single/dual-Core hosts: [Core](packages/crm-core/README.md) · [API](apps/crm-api/README.md) · [Admin](apps/crm-admin/README.md) |
| **Marketing Website** | [JinPen-G/Zelo-website](https://github.com/JinPen-G/Zelo-website) | Independently maintained Zelo website (excluded from base dependencies) |

<details>
<summary>Verification commands, naming compatibility & legacy history</summary>

- **Verification**: `npm run lint` / `npm run build` (public API & admin); `npm run contract:validate` / `npm run dto:validate` (OpenAPI & auth policies); `node scripts/check-selected-prisma-types.cjs --mode <platform|rental|rental-ai>` (in-memory Prisma type check); standalone packaging & ops scripts at [scripts/package-platform-host.cjs](scripts/package-platform-host.cjs) and [scripts/ops/deployment/README.md](scripts/ops/deployment/README.md).
- **Compatibility Naming**: Brand and companion repos use Zelo (`zelo-core` discovery topic). Official base releases retain `https://github.com/JinPen-G/Nativark` as their stable `source.repository` (see [Stable Release Source](packages/core-contracts/README.md#stable-release-source)), while `@rental-os/*` workspace scopes and legacy `RENTAL_*` env prefixes remain for migration compatibility without affecting zero-Core export.
- **Historical Monorepo Checkout**: The legacy combined app and workflow ([.github/workflows/nativark-release.yml](.github/workflows/nativark-release.yml)) remain pinned at [`46db0945…`](https://github.com/JinPen-G/Zelo/tree/46db0945dee92ac916f7265e95948943fc8b641d). Current platform, Rental and CRM development uses this workspace; historical repositories and third-party package installation retain their fixed-source contracts.

</details>

---

## Contributing, Security & License

- **Contributing**: PRs, Issues, and independent vertical Cores (open-source or Open-Core) are welcome. Keep the base strictly industry-agnostic (`platform-*` and `core-*` must never depend on a specific business Core). AI coding agents: start with [AGENTS.md](AGENTS.md) ([CLAUDE.md](CLAUDE.md)).
- **Security**: Report auth, cross-tenant, credential, or Core-isolation vulnerabilities privately via GitHub Private Vulnerability Reporting—**never in public Issues**.
- **License**: Public source and docs are **[MIT-licensed](LICENSE)** (formerly Nativark; original copyright retained). Third-party notices: [UIArc](packages/ui-arc/LICENSE) · [Motiq](packages/ui-motiq/LICENSE) · [Tablecn](packages/ui-tablecn/README.md) · [Animate UI](packages/platform-admin/src/components/animate-sidebar/LICENSE.md).
