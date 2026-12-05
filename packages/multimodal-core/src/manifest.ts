/** 仅声明已实现入口；打包方注入固定Git来源，不声明客户/Agent执行能力已接通。 */
import { CoreManifestSchema, type CoreManifest } from "@rental-os/core-contracts";
import { MULTIMODAL_CORE_ID, MULTIMODAL_CORE_VERSION, MULTIMODAL_DATA_VERSION, MULTIMODAL_DATA_READABLE } from "./contracts";
export const MULTIMODAL_MIGRATION = { id: "multimodal.initial", file: "migrations/001-enterprises.sql",
  sha256: "871beba4cf57437215ee92fe72b758e09551aae2824191133a140d68d809cf1b" } as const;
export const MULTIMODAL_MIGRATIONS = [MULTIMODAL_MIGRATION, { id: "multimodal.members", file: "migrations/002-members.sql",
  sha256: "297a69d8bf62b1276e7c527f1125b56b2f16842b04227fc421e7f85a0acb9ffe" },
  { id: "multimodal.w0003-directory", file: "migrations/003-directory.sql", sha256: "1b59f0366748f4abc9e387b6c61975098893f4eca9554c5b0ab7574f5ccb8c27" },
  { id: "multimodal.w0004-transport-resources", file: "migrations/004-transport-resources.sql", sha256: "0ac0aad0eaefbeae7a570bce5a746b5fad2b1741d01a6541e55983513eb3d565" },
  { id: "multimodal.w0005-billing", file: "migrations/005-billing.sql", sha256: "3b7ee1188985b87b85a61184ee7e4e8cb03ec012ac2d3e245232b3a01e122667" },
  { id: "multimodal.w0006-platform-identifiers", file: "migrations/006-transport-platform-identifiers.sql", sha256: "3b9f5b759b34eb4bc2c6ea32cae533bbed5755b6110aae4cfe39284ea163edfb" },
  { id: "multimodal.w0007-resource-safety", file: "migrations/007-resource-safety.sql", sha256: "439dc12a1fbb06a16717a1cc4bea41edc5d35b32dac78c18d42783288bafdfd9" },
  { id: "multimodal.w0008-communications", file: "migrations/008-communications.sql", sha256: "a1ca76b66324710a99e1735e1ea2ea502ebd949a199eb959725423be8f99db77" },
  { id: "multimodal.w0009-benefits", file: "migrations/009-benefits.sql", sha256: "621ad92f0929d54db1c38a7a820481b41af9fe9e6d5331ca54f995ab24af29ea" },
  { id: "multimodal.w0010-orders", file: "migrations/010-orders.sql", sha256: "024778688a46db86348f35080bf55a86e43b75da5033caf548f7be070749228c" },
  { id: "multimodal.w0011-transport-plans", file: "migrations/011-transport-plans.sql", sha256: "354eaf11e1121a96ad2d8825dc043d839d73cbd3562f74912c01b50f04660982" },
  { id: "multimodal.w0012-waybills", file: "migrations/012-waybills.sql", sha256: "cdd8fb5d74444209360a440990023e3e7413b6236a2a463e3592b328339bb3c9" }] as const;
const transportModules = ["contracts", "ports", "service", "mysql", "http", "index"].map(name => `transport-resources/${name}`);
const billingModules = ["contracts", "ports", "service", "mysql", "http", "index", "receipts", "calculation", "decimal", "openapi"].map(name => `billing/${name}`);
const safetyModules = ["contracts", "ports", "service", "mysql", "http", "index", "rules", "readiness"].map(name => `resource-safety/${name}`);
const communicationModules = ["contracts", "ports", "service", "mysql", "http", "events", "platform", "index"].map(name => `communications/${name}`);
const benefitsModules = ["contracts", "ports", "service", "mysql", "http", "index", "receipts", "context", "transactions", "calculation", "openapi"].map(name => `benefits/${name}`);
const ordersModules = ["contracts", "ports", "service", "mysql", "http", "index", "rules", "context", "demands", "quotes", "fulfillment", "recurring", "sources", "projections", "openapi", "client"].map(name => `orders/${name}`);
const planModules = ["contracts", "ports", "service", "mysql", "http", "index", "rules", "context", "plans", "cargo", "commissions", "execution", "projections", "openapi"].map(name => `transport-plans/${name}`);
const waybillModules = ["contracts", "ports", "service", "mysql", "http", "index", "rules", "context", "lifecycle", "trips", "resources", "documents", "facts", "booking-contracts", "booking-http", "bookings", "client-bookings"].map(name => `waybills/${name}`);
export function createMultimodalManifest(source: CoreManifest["source"]): CoreManifest {
  return CoreManifestSchema.parse({ manifestVersion: 1, id: MULTIMODAL_CORE_ID, version: MULTIMODAL_CORE_VERSION,
    name: "多式联运", description: "市级多式联运平台的企业入驻、运输与财务业务Core", author: "Zelo contributors", source, license: "MIT",
    compatibility: { platform: { minInclusive: "0.3.0", maxExclusive: "0.4.0" }, contract: { minInclusive: "0.1.1", maxExclusive: "0.2.0" } },
    runtime: { node: { minInclusive: "22.12.0", maxExclusive: "25.0.0" } },
    entries: { server: "dist/index.js", admin: "admin/index.tsx", openapi: "openapi.json" },
    permissions: [
      ...[{ resource: "parties", name: "客户与承运商" }, { resource: "qualifications", name: "主体资格" },
        { resource: "accounts", name: "主体账户" }, { resource: "customer-members", name: "客户成员" }].flatMap(({ resource, name }) => [
          { resource, action: "read", name: `读取获权${name}` }, { resource, action: "manage", name: `办理本企业${name}` }]),
      { resource: "enterprise", action: "read", name: "读取本人及获权企业入驻资料" },
      { resource: "enterprise", action: "submit", name: "提交企业入驻资料" },
      { resource: "members", action: "read", name: "读取获权企业成员关系" },
      { resource: "members", action: "manage", name: "企业管理员办理本企业成员关系" },
      { resource: "operations", action: "read", name: "核对本人受权原操作结果" },
      ...[{ action: "read", name: "读取获权企业询价报价与合同" }, { action: "manage", name: "办理本企业询价报价与合同" },
        { action: "review", name: "审核本企业报价版本" }, { action: "self", name: "客户办理本人需求及合同" }].map(value => ({ resource: "orders", ...value })),
      { resource: "inquiries", action: "assign", name: "平台按真实需求份额分派询价企业" },
      ...[{ action: "read", name: "读取获权运输计划及双边委托" }, { action: "manage", name: "办理本企业计划及货物位置" },
        { action: "confirm", name: "确认本企业运输计划及发出委托" }].map(value => ({ resource: "plans", ...value })),
      { resource: "commissions", action: "respond", name: "受托企业答复原双边承运委托" },
      ...[{ action: "read", name: "读取获权运单及趟次原资料" }, { action: "manage", name: "办理本企业运单分派及预订" },
        { action: "execute", name: "办理真实装载发运和承运原单" }, { action: "self", name: "客户办理本人班期预订" }].map(value => ({ resource: "waybills", ...value })),
      { resource: "transport", action: "read", name: "读取获权线路资源及班期" },
      { resource: "transport", action: "manage", name: "维护本企业线路资源及班期" },
      { resource: "transport", action: "publish", name: "发布本企业服务与班期" },
      { resource: "transport-public", action: "manage", name: "维护公共节点及参考线路" },
      { resource: "transport-public", action: "review", name: "审核企业公开服务信息" },
      { resource: "billing", action: "read", name: "读取获权企业计费资料" },
      { resource: "billing", action: "manage", name: "维护本企业收费项与规则草稿" },
      { resource: "billing", action: "publish", name: "发布本企业计费与税务版本" },
      { resource: "billing", action: "calculate", name: "按发布版本试算销售及采购费用" },
      { resource: "resource-safety", action: "read", name: "读取获权检查维护及当前安全依据" },
      { resource: "resource-safety", action: "manage", name: "办理本企业或获权公共安全维护" },
      { resource: "resource-safety", action: "review", name: "复核真实检查维修结果及安全限制" },
      { resource: "messages", action: "read", name: "读取本人当前获权业务消息与订阅" },
      { resource: "messages", action: "manage", name: "维护本人消息状态与订阅" },
      { resource: "support", action: "read", name: "读取获权客服咨询与投诉" },
      { resource: "support", action: "create", name: "发起并回复本人咨询投诉与建议" },
      { resource: "support", action: "manage", name: "办理责任范围客服投诉及真实回访" },
      { resource: "support", action: "assign", name: "公共运营转交客服责任及响应期限" },
      ...[{ action: "read", name: "读取获权企业券、积分与奖励" }, { action: "manage", name: "维护权益草稿及到期登记" },
        { action: "publish", name: "发布或停用本企业权益规则" }, { action: "issue", name: "办理本企业优惠券发行与撤回" },
        { action: "reward", name: "按真实建议结果发放或撤回奖励" }, { action: "preview", name: "按原报价试算优惠" },
        { action: "self", name: "客户办理本人券与积分" }].map(value => ({ resource: "benefits", ...value })),
      { resource: "onboarding", action: "review", name: "政府审核企业资料" },
      { resource: "onboarding", action: "activate", name: "政府开通企业成员关系" },
      { resource: "onboarding", action: "suspend", name: "政府停用或恢复企业新增业务" },
      { resource: "supervision", action: "read", name: "政府读取本平台全部企业资料" }
    ], scope: { kind: "tenant" }, data: { version: MULTIMODAL_DATA_VERSION, readable: MULTIMODAL_DATA_READABLE,
      migrations: MULTIMODAL_MIGRATIONS }, requires: [],
    assets: ["package.json", "admin/operations.ts", "admin/members.tsx", "admin/directory.tsx", "admin/directory-form.tsx", "admin/directory-shared.tsx",
      ...["index", "editor", "detail", "fields", "shared"].map(name => `admin/transport-resources/${name}.tsx`), "admin/transport-resources/operation.ts",
      ...["index", "editor", "decision", "preview", "shared"].map(name => `admin/billing/${name}.tsx`),
      ...["index", "editor", "detail", "fields", "shared"].map(name => `admin/resource-safety/${name}.tsx`),
      ...["index", "messages", "support", "shared"].map(name => `admin/communications/${name}.tsx`),
      ...["index", "editor", "actions", "shared"].map(name => `admin/benefits/${name}.tsx`),
      ...["index", "editor", "detail", "shared"].map(name => `admin/orders/${name}.tsx`),
      ...["index", "editor", "detail", "commission-editor", "cargo", "shared"].map(name => `admin/transport-plans/${name}.tsx`),
      ...["index", "editor", "detail", "shared", "bookings"].map(name => `admin/waybills/${name}.tsx`),
      ...[...transportModules, ...billingModules, ...safetyModules, ...communicationModules, ...benefitsModules, ...ordersModules, ...planModules, ...waybillModules].flatMap(name => [`src/${name}.ts`, `dist/${name}.js`, `dist/${name}.d.ts`]),
      ...["index", "contracts", "enterprise-contracts", "directory-contracts", "directory", "directory-mysql", "directory-http", "service", "business-sources", "order-communications", "plan-communications", "waybill-communications", "mysql", "data", "server", "platform-host", "manifest", "http", "nest", "openapi", "package", "metadata"]
      .flatMap(name => [`src/${name}.ts`, ...(name === "index" ? [] : [`dist/${name}.js`]), `dist/${name}.d.ts`])]
  });
}
