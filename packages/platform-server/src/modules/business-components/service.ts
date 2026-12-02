/** 通用对象读取、视图和扩展字段版本。每次读写均在当前主体/Core事务内；不缓存授权。
 * Core owns rows and actions. Stable field IDs and append-only revisions preserve historical meaning. */
import { createHash } from "node:crypto";
import type { CorePrincipal } from "@rental-os/core-contracts";
import { z } from "zod";
import { ActionInputSchema, BUSINESS_LIMITS, BusinessComponentsError, BusinessIdSchema, BusinessObjectSchema, BusinessQuerySchema,
  BusinessRevisionSchema, BusinessValuesSchema, BusinessViewSchema, ExtensionDefinitionSchema,
  validateBusinessQuery, validateBusinessValue, validateBusinessValues,
  type BusinessField, type BusinessObject, type BusinessQuery, type BusinessRecord, type BusinessValues, type BusinessView } from "@rental-os/core-contracts/business-components";
import type { BusinessAccess, BusinessExecution, BusinessObjectPort, BusinessState, BusinessTransaction } from "./ports";

export function businessDigest(value: unknown): string {
  const canonical = (input: unknown): unknown => Array.isArray(input) ? input.map(canonical)
    : input && typeof input === "object" ? Object.fromEntries(Object.keys(input).sort().map(key => [key, canonical((input as Record<string, unknown>)[key])])) : input;
  return createHash("sha256").update(JSON.stringify(canonical(value))).digest("hex");
}
export interface ExtensionValues { definitionRevision: number; values: BusinessValues; fields?: BusinessField[] }
export interface EffectiveDefinition { revision: number; fields: BusinessField[]; read: Set<string>; write: Set<string>; query: Set<string>; export: Set<string> }
const definitionInput = z.object({ expectedRevision: BusinessRevisionSchema, definition: ExtensionDefinitionSchema,
  migration: z.array(z.object({ objectId: BusinessIdSchema, expectedRevision: BusinessRevisionSchema,
    values: BusinessValuesSchema }).strict()).max(BUSINESS_LIMITS.importRows).default([]) }).strict();

export class BusinessComponentsService<Tx> {
  readonly object: BusinessObject;
  constructor(readonly execution: BusinessExecution<Tx>, readonly port: BusinessObjectPort<Tx>) {
    this.object = BusinessObjectSchema.parse(port.definition);
    if (typeof execution?.run !== "function" || typeof port.apply !== "function" || typeof port.receipt !== "function")
      throw new BusinessComponentsError("unavailable", "缺少当前授权、正式动作或原收据参加者");
  }
  run<T>(principal: CorePrincipal, work: (context: BusinessTransaction<Tx>) => Promise<T>, purpose: "business" | "original_receipt" = "business") {
    return this.execution.run(principal, this.object, purpose, work);
  }
  async definition(context: BusinessTransaction<Tx>): Promise<EffectiveDefinition> {
    const stored = await context.store.get<z.infer<typeof ExtensionDefinitionSchema>>("definition", "current");
    const fields = [...this.object.fields, ...(stored?.value.fields ?? [])];
    const allowed = (usage: "read" | "write" | "query" | "export") => new Set(fields.filter(field => field.active && (usage !== "write" || field.editable)
      && context.access.allows(field.permissions[usage])
      && (!field.id.startsWith("x_") || context.access.allows(usage === "write" ? this.object.permissions.extendWrite : this.object.permissions.extendRead)))
      .map(field => field.id));
    const read = allowed("read"), write = allowed("write"), query = allowed("query"), exports = allowed("export");
    // 条件本身可能泄露受限字段，因此其依赖不可读时整个条件字段也不发布。
    for (const field of fields) if (field.when && !read.has(field.when.field)) {
      read.delete(field.id); write.delete(field.id); query.delete(field.id); exports.delete(field.id);
    }
    for (const set of [write, query, exports]) for (const id of set) if (!read.has(id)) set.delete(id);
    return { revision: stored?.revision ?? 0, fields, read, write, query, export: exports };
  }
  describe(principal: CorePrincipal) {
    return this.run(principal, async context => {
      const definition = await this.definition(context);
      return { ...this.object, fields: definition.fields.filter(field => definition.read.has(field.id)),
        ...(context.access.allows(this.object.permissions.configure) ? { configuredFields: definition.fields.filter(field => field.id.startsWith("x_")) } : {}),
        defaultColumns: this.object.defaultColumns.filter(id => definition.read.has(id)),
        actions: this.object.actions.filter(action => context.access.allows(action.permission)),
        definitionRevision: definition.revision, writableFields: [...definition.write],
        permissions: Object.fromEntries(Object.entries(this.object.permissions).map(([id, permission]) => [id, context.access.allows(permission)])) };
    });
  }
  async record(context: BusinessTransaction<Tx>, record: BusinessRecord, definition: EffectiveDefinition): Promise<BusinessRecord> {
    const extensions = await context.store.get<ExtensionValues>("values", record.id);
    const values = { ...record.values, ...extensions?.value.values };
    return { id: record.id, revision: record.revision, definitionRevision: definition.revision, extensionRevision: extensions?.revision ?? 0,
      values: Object.fromEntries(Object.entries(values).filter(([id]) => definition.read.has(id))) };
  }
  validateQuery(query: BusinessQuery, definition: EffectiveDefinition, columns: ReadonlySet<string> = definition.read): void {
    // 筛选和排序始终核查询权；显示或导出列各核自己的权限，不能互相替代。
    validateBusinessQuery({ ...query, columns: undefined }, definition.fields, definition.query);
    validateBusinessQuery({ ...query, filter: undefined, sort: [] }, definition.fields, columns);
  }
  list(principal: CorePrincipal, input: unknown) {
    const query = BusinessQuerySchema.parse(input);
    return this.run(principal, async context => {
      const definition = await this.definition(context);
      this.validateQuery(query, definition);
      const page = await this.port.list(context.native, context.access, query);
      if (page.rows.length > query.limit || !Number.isSafeInteger(page.total) || page.total < page.rows.length)
        throw new BusinessComponentsError("unavailable", "Core 未返回有效的分页与总数");
      return { total: page.total, rows: await Promise.all(page.rows.map(record => this.record(context, record, definition))), definitionRevision: definition.revision };
    });
  }
  get(principal: CorePrincipal, id: string) {
    BusinessIdSchema.parse(id);
    return this.run(principal, async context => this.record(context,
      await this.port.get(context.native, context.access, id), await this.definition(context)));
  }
  async validateAction(context: BusinessTransaction<Tx>, input: z.infer<typeof ActionInputSchema>) {
    const action = this.object.actions.find(action => action.id === input.actionId);
    if (!action) throw new BusinessComponentsError("invalid", "动作尚未登记");
    context.access.require(action.permission);
    const definition = await this.definition(context);
    if (input.definitionRevision !== definition.revision) throw new BusinessComponentsError("conflict", "字段定义已变化，请重新读取并确认");
    if (action.kind === "create" && input.objectId || action.kind !== "create" && !input.objectId)
      throw new BusinessComponentsError("invalid", "动作目标不符合声明");
    let priorValues: BusinessValues = {};
    if (input.objectId) {
      const row = await this.port.get(context.native, context.access, input.objectId);
      if (input.expectedRevision !== row.revision) throw new BusinessComponentsError("conflict", "对象已变化，请重新确认");
      const extensions = await context.store.get<ExtensionValues>("values", row.id);
      priorValues = { ...row.values, ...extensions?.value.values };
    }
    // 条件依赖原Tx当前受权事实；只将本次已获写权的字段叠加作when依据，原Core输入保持不变。
    const conditionValues = Object.fromEntries(Object.entries(priorValues).filter(([id]) => definition.read.has(id)));
    const errors = validateBusinessValues(definition.fields, input.values, definition.write,
      { partial: action.kind === "command", current: conditionValues });
    if (Object.keys(errors).length) throw new BusinessComponentsError("invalid", "表单包含不可写、缺失或不适用的字段");
    if (action.kind !== "command") for (const field of definition.fields) {
      const values = { ...priorValues, ...input.values };
      if (field.active && field.required && !definition.write.has(field.id) && (!field.when || values[field.when.field] === field.when.equals)
        && validateBusinessValue(field, values[field.id])) throw new BusinessComponentsError("denied", "当前字段权限不能完成此项业务填写");
    }
    return { action, definition };
  }
  async apply(context: BusinessTransaction<Tx>, input: z.infer<typeof ActionInputSchema>) {
    if (await context.store.get("action", input.operationId)) throw new BusinessComponentsError("conflict", "原动作已经提交，请读取收据");
    const { action, definition } = await this.validateAction(context, input);
    // 原动作自身校验 expectedFacts 与原 operationId；不能以通用预览取代其提交点复验。
    const facts = await this.port.inspect(context.native, context.access, input);
    if (input.expectedFacts !== undefined && input.expectedFacts !== facts.facts)
      throw new BusinessComponentsError("conflict", "预览后的对象或去重依据已经变化");
    const receipt = await this.port.apply(context.native, context.access, input);
    if (receipt.operationId !== input.operationId) throw new BusinessComponentsError("unavailable", "Core 返回了不同原操作的收据");
    if (action.kind !== "command" && receipt.record) {
      const prior = await context.store.get<ExtensionValues>("values", receipt.record.id);
      if ((prior?.revision ?? 0) !== input.extensionRevision) throw new BusinessComponentsError("conflict", "扩展值已变化，请重新读取");
      const values = Object.fromEntries(Object.entries(input.values).filter(([id]) => id.startsWith("x_")));
      if (Object.keys(values).length) {
        context.access.require(this.object.permissions.extendWrite);
        await context.store.put("values", { id: receipt.record.id, ownerId: prior?.ownerId ?? context.access.userId,
          expectedRevision: input.extensionRevision, value: { definitionRevision: definition.revision,
            fields: definition.fields.filter(field => field.id.startsWith("x_")), values: { ...prior?.value.values, ...values } } });
      }
    }
    const result = { ...receipt, ...(receipt.record ? { record: await this.record(context, receipt.record, definition) } : {}) };
    await context.store.put("action", { id: input.operationId, ownerId: context.access.userId, expectedRevision: 0,
      value: { fingerprint: businessDigest(input), receipt: result } });
    return result;
  }
  execute(principal: CorePrincipal, input: unknown) {
    const parsed = ActionInputSchema.parse(input);
    return this.run(principal, async context => {
      // 重开先查询原收据；普通界面的unknown只使用receipt，不调用此入口。
      const previous = await this.port.receipt(context.native, context.access, parsed.operationId);
      if (previous) throw new BusinessComponentsError("conflict", "此操作已经发生，请核对原收据");
      return this.apply(context, parsed);
    });
  }
  receipt(principal: CorePrincipal, operationId: string) {
    BusinessIdSchema.parse(operationId);
    return this.run(principal, async context => {
      const receipt = await this.port.receipt(context.native, context.access, operationId);
      const saved = await context.store.get<{ receipt: { operationId: string; record?: BusinessRecord } }>("action", operationId);
      if (!receipt || !saved || saved.ownerId !== context.access.userId) return { status: "unavailable" as const, operationId };
      const definition = await this.definition(context), original = saved.value.receipt.record;
      return { status: "recorded" as const, operationId, ...(original ? { record: { ...original,
        values: Object.fromEntries(Object.entries(original.values).filter(([id]) => definition.read.has(id))) } } : {}) };
    }, "original_receipt");
  }
  views(principal: CorePrincipal) {
    return this.run(principal, async context => {
      const definition = await this.definition(context), result = [];
      // 所有视图最多50项，超出时明确要求分页/整理，不能静默落掉共享项。
      const views = await context.store.list<BusinessView>("view", { limit: BUSINESS_LIMITS.views + 1 });
      if (views.length > BUSINESS_LIMITS.views) throw new BusinessComponentsError("invalid", "视图数量超限");
      for (const view of views) {
        if (view.ownerId !== context.access.userId && view.value.visibility !== "shared") continue;
        try {
          this.validateQuery({ offset: 0, limit: 20, ...view.value.query }, definition);
          result.push({ id: view.id, revision: view.revision, own: view.ownerId === context.access.userId, status: "ready" as const, ...view.value });
        } catch { result.push({ id: view.id, revision: view.revision, own: view.ownerId === context.access.userId,
          status: "repair_required" as const, name: view.value.name }); }
      }
      return result;
    });
  }
  saveView(principal: CorePrincipal, input: unknown) {
    const parsed = z.object({ id: BusinessIdSchema, expectedRevision: BusinessRevisionSchema, view: BusinessViewSchema }).strict().parse(input);
    return this.run(principal, async context => {
      const previous = await context.store.get<BusinessView>("view", parsed.id);
      if (previous && previous.ownerId !== context.access.userId) throw new BusinessComponentsError("denied", "只能修改本人创建的视图");
      if (parsed.view.visibility === "shared" || previous?.value.visibility === "shared") context.access.require(this.object.permissions.share);
      const definition = await this.definition(context);
      this.validateQuery({ ...parsed.view.query, offset: 0, limit: 20 }, definition);
      if (!previous && (await context.store.list("view", { limit: BUSINESS_LIMITS.views })).length >= BUSINESS_LIMITS.views)
        throw new BusinessComponentsError("invalid", "最多保存50个视图");
      return context.store.put("view", { id: parsed.id, ownerId: context.access.userId, expectedRevision: parsed.expectedRevision, value: parsed.view });
    });
  }
  async definitionPlan(context: BusinessTransaction<Tx>, input: z.infer<typeof definitionInput>) {
    context.access.require(this.object.permissions.configure);
    if (!this.object.extensions) throw new BusinessComponentsError("unavailable", "Core 没有开放扩展字段");
    const current = await context.store.get<z.infer<typeof ExtensionDefinitionSchema>>("definition", "current");
    if ((current?.revision ?? 0) !== input.expectedRevision) throw new BusinessComponentsError("conflict", "字段定义已经变化");
    const fields = input.definition.fields, ids = new Set(fields.map(field => field.id));
    if (ids.size !== fields.length || fields.some(field => !field.id.startsWith("x_") || field.when
      || !this.object.groups.some(group => group.id === field.group)
      || !this.object.extensionProfiles.some(profile => businessDigest(profile.permissions) === businessDigest(field.permissions)))
      || current?.value.fields.some(field => !ids.has(field.id)))
      throw new BusinessComponentsError("invalid", "扩展字段须使用稳定x_标识、原分组和Core声明权限方案；历史字段只能停用");
    for (const field of fields) {
      const before = current?.value.fields.find(previous => previous.id === field.id);
      if (!before || businessDigest(before) !== businessDigest(field)) {
        for (const permission of [field.permissions.read, field.permissions.write, ...(before ? [before.permissions.read, before.permissions.write] : [])]) context.access.require(permission);
      }
    }
    const structural = fields.some(field => {
      const before = current?.value.fields.find(previous => previous.id === field.id);
      // 停用期间可以改变规则而不迁移历史值；重新启用须按全部当前规则复核，不能只比较这次的required/type。
      return !before ? field.required : !before.active && field.active || businessDigest([before.type, before.required, before.options, before.min, before.max, before.maxLength])
        !== businessDigest([field.type, field.required, field.options, field.min, field.max, field.maxLength]);
    });
    if (structural && !this.port.extensionTargets) throw new BusinessComponentsError("unavailable", "缺少Core全范围字段迁移权威");
    const targets = structural ? await this.port.extensionTargets!(context.native, context.access, BUSINESS_LIMITS.exportRows + 1) : [];
    if (targets.length > BUSINESS_LIMITS.exportRows) throw new BusinessComponentsError("invalid", "字段迁移影响超过5000个对象，须由Core分阶段迁移");
    const migration = new Map(input.migration.map(row => [row.objectId, row]));
    if (migration.size !== input.migration.length || input.migration.some(row => !targets.some(target => target.id === row.objectId)))
      throw new BusinessComponentsError("invalid", "迁移目标不在本次定义作用范围");
    const affected = [], errors: { objectId: string; fields: string[] }[] = [];
    for (const target of targets) {
      const row = await context.store.get<ExtensionValues>("values", target.id), change = migration.get(target.id);
      if (change && change.expectedRevision !== (row?.revision ?? 0)) throw new BusinessComponentsError("conflict", "迁移值版本已经变化");
      const values = { ...row?.value.values, ...change?.values };
      if (change && Object.keys(change.values).some(id => !ids.has(id))) throw new BusinessComponentsError("invalid", "迁移含未登记扩展字段");
      if (change) for (const id of Object.keys(change.values)) context.access.require(fields.find(field => field.id === id)!.permissions.write);
      const invalid = fields.filter(field => field.active && validateBusinessValue(field, values[field.id])).map(field => field.id);
      if (invalid.length) errors.push({ objectId: target.id, fields: invalid });
      affected.push({ id: target.id, revision: target.revision, valueRevision: row?.revision ?? 0 });
    }
    return { digest: businessDigest([input, affected]), affected: affected.length, errors, current };
  }
  previewDefinition(principal: CorePrincipal, input: unknown) {
    const parsed = definitionInput.parse(input);
    return this.run(principal, async context => { const { current: _current, ...plan } = await this.definitionPlan(context, parsed); return plan; });
  }
  saveDefinition(principal: CorePrincipal, input: unknown) {
    const parsed = definitionInput.extend({ digest: z.string().regex(/^[a-f0-9]{64}$/) }).parse(input);
    const { digest, ...request } = parsed;
    return this.run(principal, async context => {
      const plan = await this.definitionPlan(context, request);
      if (plan.digest !== digest || plan.errors.length) throw new BusinessComponentsError("conflict", "影响依据已变化或旧值不兼容，请修复并重新预览");
      for (const change of request.migration) {
        context.access.require(this.object.permissions.extendWrite);
        await this.port.get(context.native, context.access, change.objectId);
        const previous = await context.store.get<ExtensionValues>("values", change.objectId);
        await context.store.put("values", { id: change.objectId, ownerId: previous?.ownerId ?? context.access.userId,
          expectedRevision: change.expectedRevision, value: { definitionRevision: request.expectedRevision + 1,
            fields: request.definition.fields, values: { ...previous?.value.values, ...change.values } } });
      }
      return context.store.put("definition", { id: "current", ownerId: plan.current?.ownerId ?? context.access.userId,
        expectedRevision: request.expectedRevision, value: request.definition });
    });
  }
  history(principal: CorePrincipal, input: { kind: "definition" | "values"; id: string; offset?: number }) {
    BusinessIdSchema.parse(input.id);
    return this.run(principal, async context => {
      if (input.kind === "definition") { context.access.require(this.object.permissions.configure); return context.store.history(input.kind, "current", input.offset); }
      context.access.require(this.object.permissions.extendRead);
      await this.port.get(context.native, context.access, input.id);
      const definition = await this.definition(context);
      // 停用只禁止新读写，历史仍按当前字段ACL投影；原标签/类型来自保存当时的定义快照。
      const historicalRead = new Set(definition.fields.filter(field => context.access.allows(field.permissions.read)).map(field => field.id));
      return (await context.store.history<ExtensionValues>("values", input.id, input.offset)).map(row => ({ ...row,
        value: { ...row.value, fields: row.value.fields?.filter(field => historicalRead.has(field.id)),
          values: Object.fromEntries(Object.entries(row.value.values).filter(([id]) => historicalRead.has(id))) } }));
    });
  }
}
