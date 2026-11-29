/** 同源开发变更预览。只比较正式源码索引与文件摘要，不加载模块、修改文件或证明运行兼容。
 * 旧引用、未解析资料和调用者一起返回；运行权限、迁移及在途任务仍由原宿主核定。
 */
import { createHash } from "node:crypto";
import { lstatSync } from "node:fs";
import { resolve } from "node:path";
import { z } from "zod";
import { DevelopmentCapabilityIndexSchema, type DevelopmentCapability, type DevelopmentCapabilityIndex } from "./development";
import { buildRepositoryCapabilityIndex } from "./repository-index";
import { isRepositorySourcePath, readRepositoryText } from "./repository-source";

export class DevelopmentPlanError extends Error {
  constructor(readonly code: string, readonly module: string, readonly file: string, readonly field: string,
    readonly reason: string, readonly repair: string) {
    super(`${file}:${field} [${code}] ${reason}`);
    this.name = "DevelopmentPlanError";
  }
  toJSON() { return { code: this.code, module: this.module, file: this.file, field: this.field, reason: this.reason, repair: this.repair }; }
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.entries(value).filter(([, item]) => item !== undefined)
    .sort(([a], [b]) => a.localeCompare(b, "en")).map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`).join(",")}}`;
  return JSON.stringify(value) ?? "null";
}
const digest = (value: unknown) => createHash("sha256").update(canonical(value)).digest("hex");
const selection = z.object({ owner: z.string().min(1).optional() }).strict();

function publicSource(path: string) {
  return !/(?:^|\/)(?:docs|node_modules|output|\.git|\.env(?:\.[^/]+)?|dist(?:-[^/]+)?|build)(?:\/|$)/iu.test(path);
}
function capabilityMaterial(root: string, item: DevelopmentCapability) {
  const sources = [...new Set(item.sources.map(source => source.path))].sort().map(file => {
    if (!publicSource(file) || !isRepositorySourcePath(root, resolve(root, file)))
      throw new DevelopmentPlanError("source_not_public", item.owner, file, "sources", "来源不是可读公开源码", "从同版公开材料中的正式包出口重新生成索引");
    const stat = lstatSync(resolve(root, file), { throwIfNoEntry: false });
    if (!stat?.isFile() || stat.size > 4 * 1024 * 1024)
      throw new DevelopmentPlanError("source_unavailable", item.owner, file, "sources", "源码缺失或超过 4 MiB", "检出该固定版本的完整公开模块后重新预览");
    return { file, sha256: createHash("sha256").update(readRepositoryText(root, file)).digest("hex") };
  });
  // 行号和导入计数只是定位；它们的变化不冒充接口定义变化。
  const { directImports: _imports, directImportCount: _count, ...definition } = item.details ?? {};
  return { version: item.version ?? null, kind: item.kind, entry: item.entry ?? null, definition, sources };
}

/** 参数必须由本次只读源码查询产生；用于离线计划展示，不是业务或模型的发布准入。 */
export function compareDevelopmentCapabilityIndexes(input: {
  before: DevelopmentCapabilityIndex; after: DevelopmentCapabilityIndex;
  beforeDirectory: string; afterDirectory: string; owner?: string;
}) {
  const selected = selection.parse({ owner: input.owner });
  const before = DevelopmentCapabilityIndexSchema.parse(input.before), after = DevelopmentCapabilityIndexSchema.parse(input.after);
  const includes = (item: DevelopmentCapability) => !selected.owner || item.owner === selected.owner;
  const oldItems = new Map(before.capabilities.filter(includes).map(item => [item.id, item]));
  const newItems = new Map(after.capabilities.filter(includes).map(item => [item.id, item]));
  if (selected.owner && oldItems.size === 0 && newItems.size === 0)
    throw new DevelopmentPlanError('owner_not_indexed', selected.owner, 'capabilities', 'owner', '两份索引均未发现所选模块', '核对正式包名与索引覆盖，不能把未索引解释为没有变化');
  const rootBefore = resolve(input.beforeDirectory), rootAfter = resolve(input.afterDirectory);
  const changes = [...new Set([...oldItems.keys(), ...newItems.keys()])].sort().flatMap(id => {
    const previous = oldItems.get(id), next = newItems.get(id);
    const previousMaterial = previous && capabilityMaterial(rootBefore, previous), nextMaterial = next && capabilityMaterial(rootAfter, next);
    if (previousMaterial && nextMaterial && digest(previousMaterial) === digest(nextMaterial)) return [];
    const item = next ?? previous!;
    return [{ id, owner: item.owner, kind: item.kind, change: !previous ? "added" as const : !next ? "removed" as const : "changed" as const,
      previous: previousMaterial ?? null, next: nextMaterial ?? null,
      consumers: { before: previous?.details?.directImports ?? [], after: next?.details?.directImports ?? [],
        beforeCount: previous?.details?.directImportCount ?? null, afterCount: next?.details?.directImportCount ?? null },
      review: !previous ? "核对正式出口、权限、版本、迁移及显式宿主接线" : "核对直接消费者及历史绑定；保留在途任务和原结果读取入口",
      documentation: item.documentation }];
  });
  const gaps = (index: DevelopmentCapabilityIndex) => ({ issues: index.issues,
    coverage: index.coverage.filter(item => item.state !== "indexed") });
  const plan = { format: "zelo-development-change-plan-1" as const, audience: "development" as const,
    source: { before: before.source, after: after.source }, selection: selected, changes,
    gaps: { coverageScope: 'repository' as const, before: gaps(before), after: gaps(after) },
    // 未解析项和实现变化不能由静态比较证明兼容，也不能隐去直接消费者的未读范围。
    state: changes.length || before.issues.length || after.issues.length
      || before.coverage.some(item => item.state !== "indexed") || after.coverage.some(item => item.state !== "indexed")
      ? "review_required" as const : "unchanged" as const,
    effects: { sourceWrites: false, databaseWrites: false, modelCalls: false, executionGranted: false } as const };
  return { ...plan, fingerprint: digest(plan) };
}

export function planRepositoryDevelopmentChange(input: { beforeDirectory: string; afterDirectory: string; owner?: string }) {
  const beforeDirectory = resolve(input.beforeDirectory), afterDirectory = resolve(input.afterDirectory);
  return compareDevelopmentCapabilityIndexes({ ...input, beforeDirectory, afterDirectory,
    before: buildRepositoryCapabilityIndex(beforeDirectory), after: buildRepositoryCapabilityIndex(afterDirectory) });
}
