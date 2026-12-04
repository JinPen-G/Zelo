/** Public AI persistence for a fresh installation without a business Core.
 * The mixed 0.1.0 history retains its original receipts and entry points.
 * Reading these assets neither upgrades that history nor grants runtime access. */
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { CoreDataContractSchema, type CoreDataContract } from "@rental-os/core-contracts";
import { composeCorePrismaSchema } from "@rental-os/core-contracts/prisma";

export const PUBLIC_AI_DATA_VERSION = "0.3.1";
export const PUBLIC_AI_DATA_OWNER = { kind: "platform-capability", id: "ai-native" } as const;
export const LEGACY_PUBLIC_AI_DATA_FILES = [
  { file: "prisma-public/schema.prisma", sha256: "c83f610971f4a99247af9c2c4d16c28605b72af2794ab70bd8752ea85a3ec874" },
  { file: "prisma-public/20261126000000-initial.sql", sha256: "2309b03cab4c9bfd8c70d59c221990a8c0ff93e547e75b09f6d087b0aac3b111" },
  { file: "prisma-public/provenance.json", sha256: "a53f24d378ab06cc83fe803de4acec03e0b5872ffabe8792afe3dff160b974cc" }
] as const;
export const COLLABORATION_V0_DATA_FILES = [
  { file: "prisma-public/schema.prisma", sha256: "5122880e52e5c7977718d7e141cd858679bfb3550d6e08f40c19d2067f5d3712" },
  ...LEGACY_PUBLIC_AI_DATA_FILES.slice(1),
  { file: "prisma-public/20261204000000-collaboration.sql", sha256: "f585ffbe41be3743a3d30cc02db8813dd64b7a2786b6edfcc1d4e5b265a96eef" }
] as const;
export const PUBLIC_AI_DATA_FILES = [
  { file: "prisma-public/schema.prisma", sha256: "da9c70a9f1ee4b24ffce4b480176938ec79d93e185a92d33f733b95d5dd0f11a" },
  ...COLLABORATION_V0_DATA_FILES.slice(1),
  { file: "prisma-public/20261204010000-collaboration-policy.sql", sha256: "c48c419e66a8feac100150b059e86f41d39bf623796091c8b9bbc3b80b0e5a27" }
] as const;
export const PUBLIC_AI_DATA_PREREQUISITES = {
  platform: { minInclusive: "0.1.8", maxExclusive: "0.1.15" }, cores: []
} as const;
const hash = (value: string | Uint8Array) => createHash("sha256").update(value).digest("hex");
const initialMigration = {
  id: "ai-native.20261126000000-public-initial", ...LEGACY_PUBLIC_AI_DATA_FILES[1],
  name: "platform-capability.ai-native.20261126000000-public-initial"
} as const;
const collaborationMigration = {
  id: "ai-native.20261204000000-collaboration",
  file: "prisma-public/20261204000000-collaboration.sql",
  sha256: "f585ffbe41be3743a3d30cc02db8813dd64b7a2786b6edfcc1d4e5b265a96eef",
  name: "platform-capability.ai-native.20261204000000-collaboration"
} as const;
const policyMigration = {
  id: "ai-native.20261204010000-collaboration-policy", ...PUBLIC_AI_DATA_FILES[PUBLIC_AI_DATA_FILES.length - 1],
  name: "platform-capability.ai-native.20261204010000-collaboration-policy"
} as const;
export function publicAiDataFilesForVersion(version: string) {
  if (version === "0.2.0") return LEGACY_PUBLIC_AI_DATA_FILES;
  if (version === "0.3.0") return COLLABORATION_V0_DATA_FILES;
  if (version === PUBLIC_AI_DATA_VERSION) return PUBLIC_AI_DATA_FILES;
  throw new Error("公共 AI 数据版本未知");
}
function definition(version: string) {
  if (!["0.2.0", "0.3.0", PUBLIC_AI_DATA_VERSION].includes(version)) throw new Error("公共 AI 数据版本未知");
  const assets = publicAiDataFilesForVersion(version);
  const migrations = version === "0.2.0" ? [initialMigration] : version === "0.3.0" ? [initialMigration, collaborationMigration]
    : [initialMigration, collaborationMigration, policyMigration];
  return { assets, migrations, materialHash: hash(JSON.stringify(assets)),
    contract: CoreDataContractSchema.parse({ version,
      readable: { minInclusive: "0.2.0", maxExclusive: version === "0.2.0" ? "0.3.0" : "0.4.0" },
      migrations: migrations.map(({ id, file, sha256 }) => ({ id, file, sha256 })) }) };
}

export interface PublicAiDataContribution {
  readonly owner: typeof PUBLIC_AI_DATA_OWNER;
  readonly installation: "fresh-public";
  readonly sha256: string;
  readonly data: CoreDataContract;
  readonly schema: string;
  readonly migrations: readonly { id: string; file: string; sha256: string; name: string; sql: string }[];
}

export function createPublicAiDataContribution(files: ReadonlyMap<string, Uint8Array>,
  version: string = PUBLIC_AI_DATA_VERSION): PublicAiDataContribution {
  const selected = definition(version);
  const content = new Map<string, string>();
  for (const asset of selected.assets) {
    const bytes = files.get(asset.file);
    if (!(bytes instanceof Uint8Array) || bytes.byteLength > 32 * 1024 * 1024 || hash(bytes) !== asset.sha256)
      throw new Error(`公共 AI 固定材料缺失或变化：${asset.file}`);
    content.set(asset.file, new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  }
  for (const file of files.keys()) if (file.startsWith("prisma-public/") && !content.has(file))
    throw new Error(`公共 AI 目录包含未登记材料：${file}`);
  return Object.freeze({ owner: PUBLIC_AI_DATA_OWNER, installation: "fresh-public", sha256: selected.materialHash,
    data: selected.contract, schema: content.get(selected.assets[0].file)!,
    migrations: Object.freeze(selected.migrations.map(migration => Object.freeze({ ...migration, sql: content.get(migration.file)! }))) });
}

export function assertPublicAiDataContribution(value: PublicAiDataContribution): void {
  const selected = definition(value.data.version);
  if (value.installation !== "fresh-public" || value.sha256 !== selected.materialHash
    || !isDeepStrictEqual(value.owner, PUBLIC_AI_DATA_OWNER)
    || !isDeepStrictEqual(CoreDataContractSchema.parse(value.data), selected.contract)
    || hash(value.schema) !== selected.assets[0].sha256 || value.migrations.length !== selected.migrations.length)
    throw new Error("公共 AI 数据贡献不是本版固定材料");
  value.migrations.forEach(({ sql, ...metadata }, index) => {
    if (!isDeepStrictEqual(metadata, selected.migrations[index]) || hash(sql) !== selected.migrations[index].sha256)
      throw new Error("公共 AI 迁移身份或正文变化");
  });
}

/** The host contributes its own generator, public models and existing Tenant key. */
export function composePublicAiPrismaSchema(base: string, contribution: PublicAiDataContribution): string {
  assertPublicAiDataContribution(contribution);
  return composeCorePrismaSchema(base, [{ id: "ai-native", schema: contribution.schema, publicRelations: {
    Tenant: ["aiModelConfiguration AiTenantModelConfiguration?", "aiCreditAllowance AiTenantAiAllowance[]",
      "aiCreditRequests AiTenantAiCreditRequest[]", "aiScopes AiScope[]"]
  } }]);
}

/** Returns pending material only. The host must validate the actual database,
 * full package, deployment lock and migration receipts before applying it. */
export function createPublicAiDataPreparation(baseSchema: string, contribution: PublicAiDataContribution) {
  const schema = composePublicAiPrismaSchema(baseSchema, contribution);
  const files = new Map<string, Uint8Array>([["schema.prisma", Buffer.from(schema)]]);
  for (const item of contribution.migrations) files.set(`migrations/${item.name}/migration.sql`, Buffer.from(item.sql));
  return { status: "prepared" as const, deployment: "pending" as const, installation: contribution.installation,
    data: structuredClone(contribution.data), materialSha256: contribution.sha256,
    prerequisites: structuredClone(PUBLIC_AI_DATA_PREREQUISITES), schema, files };
}
