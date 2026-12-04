/** 受控宿主传入固定Git来源；当前只登记真实服务与数据入口，不伪报尚未交付的HTTP和页面。 */
import { CoreManifestSchema, type CoreManifest } from "@rental-os/core-contracts";
import { FLEET_INTAKE_CORE_ID, FLEET_INTAKE_CORE_VERSION } from "./identity";
import { FLEET_INTAKE_DATA } from "./data-plan";
const modules = ["index", "identity", "contracts", "errors", "money", "pricing", "contract-period", "installations", "sim-reconciliation",
  "quotes", "plans", "ports", "service", "mysql", "registry", "registry-mysql", "platform-host", "server", "lifecycle-mysql", "data-plan", "manifest",
  "delivery", "file-contracts", "file-runtime", "file-host", "word-contracts", "word-archive", "word-template",
  "equipment", "groups", "cids", "intake", "sims", "xlsx-import"];
export function createFleetIntakeManifest(source: CoreManifest["source"]): CoreManifest {
  return CoreManifestSchema.parse({ manifestVersion: 1, id: FLEET_INTAKE_CORE_ID, name: "車隊進件",
    description: "車隊方案報價、簽核、客戶及人員業務關聯", author: "Zelo contributors",
    version: FLEET_INTAKE_CORE_VERSION, source, license: "UNLICENSED",
    compatibility: { platform: { minInclusive: "0.3.0", maxExclusive: "0.4.0" }, contract: { minInclusive: "0.1.1", maxExclusive: "0.2.0" } },
    runtime: { node: { minInclusive: "22.12.0", maxExclusive: "25.0.0" } },
    entries: { server: "dist/server.js" }, scope: { kind: "tenant" }, data: FLEET_INTAKE_DATA, requires: [],
    permissions: [
      { resource: "plan", action: "read", name: "查看方案" }, { resource: "plan", action: "manage", name: "管理方案及成本" },
      { resource: "quote", action: "read", name: "查看受權報價" }, { resource: "quote", action: "write", name: "編輯及提交本人報價" },
      { resource: "quote", action: "review", name: "簽核目前指定報價" }, { resource: "quote", action: "deliver", name: "寄出與回簽本人報價及合約" },
      { resource: "customer", action: "read", name: "查看客戶" },
      { resource: "customer", action: "manage", name: "管理客戶" }, { resource: "region", action: "manage", name: "管理業務區域" },
      { resource: "member", action: "manage", name: "管理業務人員關聯" }, { resource: "targets", action: "manage", name: "管理年度業績目標" },
      { resource: "equipment", action: "read", name: "查看車機及配件" }, { resource: "equipment", action: "manage", name: "管理車機及配件" },
      { resource: "group", action: "read", name: "查看群組管制表" }, { resource: "group", action: "import", name: "匯入群組" },
      { resource: "group", action: "reserve", name: "管理案件首購群組預留" },
      { resource: "cid", action: "read", name: "查看車機 CID 管制表" }, { resource: "cid", action: "manage", name: "管理車機 CID" },
      { resource: "intake", action: "read", name: "查看業助進件案件" }, { resource: "intake", action: "write", name: "登錄及維護業助進件" },
      { resource: "sim", action: "read", name: "查看門號" }, { resource: "sim", action: "manage", name: "管理門號及配發" },
      { resource: "activation", action: "write", name: "登錄案件開通" }
    ], assets: ["package.json", "SOURCE.md", ...modules.flatMap(name => [`dist/${name}.js`, `dist/${name}.d.ts`])]
  });
}
