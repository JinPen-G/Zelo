/** 发行时注入本 Core 的真实固定提交；生成模板时不伪造 Core 发行来源。 */
import { CoreManifestSchema, type CoreManifest } from "@rental-os/core-contracts";
import { CORE_ID, CORE_VERSION, DATA_VERSION, DATA_READABLE } from "./contracts";
import { COMPONENT_PERMISSIONS } from "./business-definition";

// 部署按迁移ID字典序执行；扩展须排在原items.initial后，不能改写原账名称。
export const MIGRATIONS = [{ id: "items.initial", file: "migrations/001-items.sql", sha256: "666c063d49c32615414b38aff9c643ec8e239951760e9f4b1624149f08a004e9" }, { id: "items.v2-components", file: "migrations/002-business-components.sql", sha256: "6dfa66be384a7b9e5cd16c9a6ae1e4642ed3a82095ec3ee94ad59c2a377960a4" }];
export function createManifest(source: CoreManifest["source"]): CoreManifest {
  const modules = ["index", "contracts", "service", "server", "http", "openapi", "nest", "mysql", "data-plan", "platform-host", "manifest", "metadata", "business-components", "business-definition", "automation"];
  const hostModules = ["assembly", "app.module", "deployment-package", "lifecycle", "main", "prepare-deployment", "files"];
  return CoreManifestSchema.parse({
    manifestVersion: 1, id: CORE_ID, name: CORE_ID, description: "租户范围的本人条目与持久化开发模板",
    author: "@rental-os/example-records-core contributors", version: CORE_VERSION, source, license: "MIT",
    compatibility: { platform: { minInclusive: "0.2.2", maxExclusive: "0.4.0" },
      contract: { minInclusive: "0.1.1", maxExclusive: "0.2.0" } },
    runtime: { node: { minInclusive: "22.12.0", maxExclusive: "25.0.0" } },
    entries: { server: "dist/index.js", admin: "admin/index.tsx", openapi: "openapi.json" },
    permissions: [{ resource: "item", action: "read", name: "读取本人条目与原回执" },
      { resource: "item", action: "create", name: "创建本人条目" }, { resource: "item", action: "update", name: "编辑本人条目" },
      { resource: "item", action: "archive", name: "归档本人条目" }, ...COMPONENT_PERMISSIONS],
    scope: { kind: "tenant" }, requires: [],
    data: { version: DATA_VERSION, readable: DATA_READABLE, migrations: MIGRATIONS },
    assets: ["package.json", "core.scaffold.json", "tsconfig.json", ".gitignore", ".gitattributes", "scripts/package.cjs",
      ...modules.map(name => `src/${name}.ts`), ...modules.flatMap(name => [`dist/${name}.js`, `dist/${name}.d.ts`]),
      "admin/index.tsx", "admin/tsconfig.json", "host/api/tsconfig.json", "host/admin/tsconfig.json", "host/admin/index.html",
      "host/admin/vite.config.mts", "host/admin/src/main.tsx", "host/admin/src/vite-env.d.ts",
      ...hostModules.flatMap(name => [`host/api/src/${name}.ts`, `host/api/dist/${name}.js`])]
  });
}
