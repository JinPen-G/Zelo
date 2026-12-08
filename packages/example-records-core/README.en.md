# Example Records Core

[简体中文](README.md)

`@rental-os/example-records-core` is a tenant-scoped example that stores records in MySQL. Its admin pages use Zelo's shared list and record-form components to list, create, view, edit, and archive records.

Records are private by default. With the usual action permissions and `example-records:item:share`, a creator can explicitly set a record's visibility to `tenant`. Authorized members of that tenant can then read it. Editing and archiving remain limited to the creator, and records stay isolated across tenants. A SaaS admin session does not confer tenant business access.

## Build from a fixed Zelo workspace

Use Node.js `>=22.12.0 <25.0.0`, npm, and MySQL 8.4. Records compatibility checks enforce that Node.js range. When starting the API, use the exact Node.js version recorded in `lock.platform.versions.node` in the deployment lock. Start with a fixed Zelo source revision that provides the business-components and automation exports used by this example. Keep all `@rental-os/*` dependencies in the same source workspace. If you are using an exported base, place the example in `packages/example-records-core` and register it in the root `package.json` workspaces. The scaffold's recorded commit is the generator baseline. For a runnable combination, follow the [fixed-source guide](../core-contracts/README.md#单独取出底座源码) and the Records [dependency instructions](README.md#在固定公开底座开发) and [component requirements](README.md#通用构件接入).

From the source workspace root, prepare the npm lock and dependencies, then build the public API before Records:

```sh
npm install --package-lock-only --ignore-scripts
npm ci --ignore-scripts
node node_modules/@prisma/engines/scripts/postinstall.js
npm run prisma:generate -w @rental-os/platform-api
npm run build -w @rental-os/platform-api
npm run build -w @rental-os/example-records-core
npm run lint -w @rental-os/example-records-core
npm run lint:admin -w @rental-os/example-records-core
```

The explicit Prisma engine setup may download the locked engine for your platform. Prisma generates the public client from [the public API schema](../../apps/platform-api/prisma/schema.prisma). Records owns its tables and accesses them through parameterized SQL.

## Prepare and run the selected deployment

1. Follow the [standard package guide](README.md#制作并准备标准包) to build the archive with `pack:core`, prepare it with `prepare-install.js`, and check it in a separate same-source host workspace. Register the prepared directory as that host's Records workspace. Use the prepared package for both API and admin. For `pack:core`, pass absolute paths for the source guide and output archive.
2. Follow the [deployment guide](README.md#准备数据和运行宿主) to run `npm run prepare:deployment -w @rental-os/example-records-core` with absolute paths to the fixed platform release JSON, prepared Core directory, and a new deployment directory as arguments after `--`. npm runs the script from the Records workspace, so relative paths start there. The script writes a deployment lock, combined schema, and selected migrations with deployment still pending.
3. Follow the deployment guide's database checks and pause on an unknown or incompatible existing database. In the authorized target environment, set `DATABASE_URL` for the selected MySQL database and, from the prepared host workspace root, explicitly apply the selected migrations with `node node_modules/prisma/build/index.js migrate deploy --schema "$DEPLOYMENT_DIR/schema.prisma"`, where `DEPLOYMENT_DIR` is the absolute path to the deployment directory returned by the preparation command. For first-time public SaaS account setup, run `npm run initialize -w @rental-os/platform-api` with the same `DATABASE_URL` and `SEED_PLATFORM_PASSWORD` in the process environment.
4. Set `CORE_DEPLOYMENT_LOCK` to the absolute path of the generated lock file in both host processes. Supply `DATABASE_URL` and `AUTH_TOKEN_SECRET` to the API process. Keep these values in the process environment. The [API host](host/api/src/main.ts) defaults to port 3000 (`API_PORT`). The [admin config](host/admin/vite.config.mts) defaults to port 5177 (`ADMIN_PORT`) and proxies same-origin `/api` requests to `API_PROXY_TARGET` (default `http://127.0.0.1:3000`).

From the prepared host workspace root, start the API and run the admin commands in a second terminal with the same lock:

```sh
npm run start:api -w @rental-os/example-records-core

npm run build:admin -w @rental-os/example-records-core
npm run dev:admin -w @rental-os/example-records-core
```

If the workspace dev server reports a missing named export from a CommonJS contract build, use the [documented built-preview command](README.md#准备数据和运行宿主) with the same lock and proxy settings.

## Grant access and recover action results

After deployment, admit `example-records` explicitly as a SaaS admin and grant it to the tenant. As tenant admin, assign the Core and the relevant role permissions to members, including yourself if you need access. Complete the first binding in Records Settings before using the example. See [admission, grants, bindings, and shutdown](README.md#准入授权使用和停用) for the order and the original management receipts.

Keep the original operation ID when a submitted record action times out or loses its response. Check the original result with `POST /api/cores/example-records/components/record/receipt` and `{ "id": "<original operation ID>" }`. If the receipt is temporarily unavailable, retain the ID and check again through the receipt endpoint. A missing response or receipt does not establish whether the write committed. Do not submit the action again with a new operation ID. Receipt reads still check the original actor, current read access, and binding.

## Source map

| Entry | Responsibility |
| --- | --- |
| [`contracts.ts`](src/contracts.ts) | Record schemas, defaults, and validated inputs. |
| [`service.ts`](src/service.ts) | Business actions, creator and revision checks, and the original operation result. |
| [`mysql.ts`](src/mysql.ts) | Tenant-scoped persistence and transactional receipt and audit writes. |
| [`business-definition.ts`](src/business-definition.ts) | Object, field, action, and permission definitions for the shared components. |
| [`business-components.ts`](src/business-components.ts) | Connects shared queries, object access checks, actions, and receipt reads to Records. |
| [`http.ts`](src/http.ts), [`openapi.ts`](src/openapi.ts) | Shared HTTP contribution and its matching OpenAPI description. |
| [`admin/index.tsx`](admin/index.tsx) | Registers the shared record pages and Core settings. |
| [API host](host/api/src/main.ts), [assembly](host/api/src/assembly.ts), [admin host](host/admin/src/main.tsx) | Explicit entry points for the locked API composition and browser UI. |

For advanced fields, import/export, and transaction handoff, see [shared component integration](README.md#通用构件接入), [transfers](README.md#批量与文件传输), and [transactional action handoff](README.md#正式动作与同事务交接). The [automation walkthrough](README.md#记录事件与自动化) uses a fixed base with the required public data and automation exports. Publishing a rule grants no extra permissions. Background scheduling is off by default in this host. Use **Advance one cycle** on the Automation page to process a cycle explicitly. Execution rechecks the delegate's current permissions and record access, and uncertain dispatched actions use their original receipts.
