/** 仅声明已实现入口；打包方注入固定Git来源，不声明客户/Agent执行能力已接通。 */
import { CoreManifestSchema, type CoreManifest } from "@rental-os/core-contracts";
import { MULTIMODAL_CORE_ID, MULTIMODAL_CORE_VERSION, MULTIMODAL_DATA_VERSION, MULTIMODAL_DATA_READABLE } from "./contracts";
export const MULTIMODAL_MIGRATION = { id: "multimodal.initial", file: "migrations/001-enterprises.sql",
  sha256: "871beba4cf57437215ee92fe72b758e09551aae2824191133a140d68d809cf1b" } as const;
export function createMultimodalManifest(source: CoreManifest["source"]): CoreManifest {
  return CoreManifestSchema.parse({ manifestVersion: 1, id: MULTIMODAL_CORE_ID, version: MULTIMODAL_CORE_VERSION,
    name: "多式联运", description: "市级多式联运平台的企业入驻、运输与财务业务Core", author: "Zelo contributors", source, license: "MIT",
    compatibility: { platform: { minInclusive: "0.3.0", maxExclusive: "0.4.0" }, contract: { minInclusive: "0.1.1", maxExclusive: "0.2.0" } },
    runtime: { node: { minInclusive: "22.12.0", maxExclusive: "25.0.0" } },
    entries: { server: "dist/index.js", admin: "admin/index.tsx", openapi: "openapi.json" },
    permissions: [
      { resource: "enterprise", action: "read", name: "读取本人及获权企业入驻资料" },
      { resource: "enterprise", action: "submit", name: "提交企业入驻资料" },
      { resource: "onboarding", action: "review", name: "政府审核企业资料" },
      { resource: "onboarding", action: "activate", name: "政府开通企业成员关系" },
      { resource: "onboarding", action: "suspend", name: "政府停用或恢复企业新增业务" },
      { resource: "supervision", action: "read", name: "政府读取本平台全部企业资料" }
    ], scope: { kind: "tenant" }, data: { version: MULTIMODAL_DATA_VERSION, readable: MULTIMODAL_DATA_READABLE,
      migrations: [MULTIMODAL_MIGRATION] }, requires: [],
    assets: ["package.json", "admin/operations.ts", ...["index", "contracts", "service", "mysql", "data", "server", "platform-host", "manifest", "http", "nest", "openapi", "package", "metadata"]
      .flatMap(name => [...(name === "index" ? [] : [`dist/${name}.js`]), `dist/${name}.d.ts`])]
  });
}
