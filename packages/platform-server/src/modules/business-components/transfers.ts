/** 持久批次只派发尚未占用的行，提交前复验原事实；提交中/unknown重开仅查询原Core收据。
 * CSV/XLSX预览不写业务，导出保留截点并在交付字节前复核每个对象及字段。 */
import { createHash } from "node:crypto";
import { z } from "zod";
import type { CorePrincipal } from "@rental-os/core-contracts";
import { BUSINESS_LIMITS, BatchConfirmationSchema, BulkPreviewSchema, BusinessComponentsError, BusinessIdSchema, BusinessQuerySchema,
  ImportPreviewSchema, validateBusinessQuery, type BusinessActionInput, type BusinessQuery, type BusinessRecord, type BusinessRowOutcome } from "@rental-os/core-contracts/business-components";
import { BusinessComponentsService, businessDigest } from "./service";
import type { BusinessState, BusinessTransaction } from "./ports";
import { cellValue, csvText, parseTransfer, xlsxBytes } from "./transfer-codec";

interface BatchRow extends BusinessRowOutcome { input?: BusinessActionInput; facts?: string }
interface Batch {
  kind: "bulk" | "import"; actionId: string; definitionRevision: number; digest: string; requestDigest: string;
  state: "preview" | "running" | "complete" | "cancelled"; rows: BatchRow[]; expiresAt: string;
  mapping?: Record<string, string>; fileDigest?: string; redacted?: boolean;
}
interface ExportState { query: BusinessQuery; columns: string[]; definitionRevision: number; rows: BusinessRecord[];
  cutoff: string; expiresAt: string; digest: string; redacted?: boolean }
const rowKey = (batch: string, index: number) => createHash("sha256").update(`${batch}:${index}`).digest("hex").slice(0, 32);
const definitive = (error: unknown) => error instanceof BusinessComponentsError && ["invalid", "denied", "not_found", "conflict", "repair_required"].includes(error.code);

export class BusinessTransferService<Tx> {
  constructor(private readonly business: BusinessComponentsService<Tx>, private readonly clock = () => new Date()) {}
  private async summary(context: BusinessTransaction<Tx>, batch: BusinessState<Batch>) {
    const definition = await this.business.definition(context), rows = [];
    for (const { input, facts: _facts, ...row } of batch.value.rows) {
      if (row.objectId) {
        try { await this.business.port.get(context.native, context.access, row.objectId); }
        catch (error) { if (!definitive(error)) throw error;
          const { objectId: _objectId, ...reference } = row;
          rows.push({ ...reference, message: "目标当前不可读；原操作引用保留" }); continue; }
      }
      rows.push({ ...row, ...(input && !batch.value.redacted && batch.value.expiresAt > this.clock().toISOString()
        ? { values: Object.fromEntries(Object.entries(input.values).filter(([id]) => definition.read.has(id))) } : {}) });
    }
    return { id: batch.id, revision: batch.revision, state: batch.value.state, digest: batch.value.digest,
      expiresAt: batch.value.expiresAt, rows };
  }
  list(principal: CorePrincipal) {
    return this.business.run(principal, async context => {
      await context.store.redactExpired(this.clock());
      const rows = await context.store.list<Batch>("batch", { ownerId: context.access.userId, limit: 100 });
      return rows.map(row => ({ id: row.id, state: row.value.state, revision: row.revision, updatedAt: row.updatedAt }));
    }, "original_receipt");
  }
  private expiry() { return new Date(this.clock().getTime() + BUSINESS_LIMITS.retentionHours * 3_600_000).toISOString(); }
  private async batch(context: BusinessTransaction<Tx>, id: string) {
    BusinessIdSchema.parse(id);
    await context.store.redactExpired(this.clock());
    const batch = await context.store.get<Batch>("batch", id);
    if (!batch || batch.ownerId !== context.access.userId) throw new BusinessComponentsError("not_found", "批次不存在或不属于当前主体");
    return batch;
  }
  private live(batch: Batch) {
    if (batch.redacted || batch.expiresAt <= this.clock().toISOString()) throw new BusinessComponentsError("expired", "批次已过确认期限，原操作结果仍可核对");
  }
  private async savePreview(context: BusinessTransaction<Tx>, id: string, batch: Omit<Batch, "digest" | "expiresAt" | "state">) {
    const previous = await context.store.get<Batch>("batch", id);
    if (previous) {
      if (previous.ownerId !== context.access.userId || previous.value.requestDigest !== batch.requestDigest)
        throw new BusinessComponentsError("conflict", "此批次键已经绑定其他输入");
      return this.summary(context, previous);
    }
    const value: Batch = { ...batch, digest: businessDigest(batch), expiresAt: this.expiry(), state: "preview" };
    return this.summary(context, await context.store.put("batch", { id, ownerId: context.access.userId, expectedRevision: 0, value }));
  }
  previewImport(principal: CorePrincipal, input: unknown) {
    const parsed = ImportPreviewSchema.parse(input), file = parseTransfer(parsed.format, parsed.content);
    const fileDigest = createHash("sha256").update(file.bytes).digest("hex");
    return this.business.run(principal, async context => {
      context.access.require(this.business.object.permissions.transfer);
      const definition = await this.business.definition(context), action = this.business.object.actions.find(action => action.id === parsed.actionId);
      if (definition.revision !== parsed.definitionRevision) throw new BusinessComponentsError("conflict", "字段版本已变化，请重读模板");
      if (!action || action.kind !== "create") throw new BusinessComponentsError("invalid", "导入只能使用Core声明的新增动作");
      context.access.require(action.permission);
      const [headers, ...data] = file.rows;
      for (const [column, id] of Object.entries(parsed.mapping)) if (!headers.includes(column) || !definition.write.has(id))
        throw new BusinessComponentsError("invalid", "映射包含不可写或不存在的列");
      const rows: BatchRow[] = [], duplicates = new Set<string>();
      for (let index = 0; index < data.length; index++) {
        const operationId = rowKey(parsed.operationId, index + 1);
        try {
          const values = Object.fromEntries(Object.entries(parsed.mapping).map(([column, id]) => [id,
            cellValue(definition.fields.find(field => field.id === id)!, data[index][headers.indexOf(column)])]));
          const request: BusinessActionInput = { operationId, actionId: action.id, values, definitionRevision: definition.revision, extensionRevision: 0 };
          await this.business.validateAction(context, request);
          const facts = await this.business.port.inspect(context.native, context.access, request), duplicate = businessDigest(values);
          const skipped = facts.duplicate || duplicates.has(duplicate); duplicates.add(duplicate);
          rows.push({ row: index + 1, operationId, status: skipped ? "skipped" : "pending", input: { ...request, expectedFacts: facts.facts }, facts: facts.facts,
            ...(skipped ? { code: "duplicate", message: "重复记录已跳过" } : {}) });
        } catch (error) {
          if (!definitive(error)) throw error;
          rows.push({ row: index + 1, operationId, status: "refused", code: (error as BusinessComponentsError).code, message: "该行不符合当前字段或业务条件" });
        }
      }
      return this.savePreview(context, parsed.operationId, { kind: "import", actionId: action.id, definitionRevision: definition.revision, rows,
        fileDigest, mapping: parsed.mapping, requestDigest: businessDigest({ ...parsed, content: fileDigest }) });
    });
  }
  previewBulk(principal: CorePrincipal, input: unknown) {
    const parsed = BulkPreviewSchema.parse(input);
    return this.business.run(principal, async context => {
      const action = this.business.object.actions.find(action => action.id === parsed.actionId);
      if (!action?.bulk || parsed.targets.length > action.limit || new Set(parsed.targets.map(target => target.id)).size !== parsed.targets.length)
        throw new BusinessComponentsError("invalid", "批量动作未开放、目标重复或超过限额");
      context.access.require(action.permission); const rows: BatchRow[] = [];
      for (const [index, target] of parsed.targets.entries()) {
        const operationId = rowKey(parsed.operationId, index + 1);
        try {
          const current = await this.business.port.get(context.native, context.access, target.id);
          const projected = await this.business.record(context, current, await this.business.definition(context));
          const request: BusinessActionInput = { actionId: action.id, operationId, objectId: target.id, expectedRevision: target.revision,
            values: parsed.values, definitionRevision: parsed.definitionRevision, extensionRevision: projected.extensionRevision };
          await this.business.validateAction(context, request);
          const facts = await this.business.port.inspect(context.native, context.access, request);
          rows.push({ row: index + 1, operationId, objectId: target.id, status: "pending", input: { ...request, expectedFacts: facts.facts }, facts: facts.facts });
        } catch (error) {
          if (!definitive(error)) throw error;
          rows.push({ row: index + 1, operationId, status: "refused", code: (error as BusinessComponentsError).code, message: "该目标当前不允许执行" });
        }
      }
      return this.savePreview(context, parsed.operationId, { kind: "bulk", actionId: action.id,
        definitionRevision: parsed.definitionRevision, rows, requestDigest: businessDigest(parsed) });
    });
  }
  async confirm(principal: CorePrincipal, input: unknown) {
    const parsed = BatchConfirmationSchema.parse(input);
    await this.business.run(principal, async context => {
      const batch = await this.batch(context, parsed.operationId); this.live(batch.value);
      if (batch.revision !== parsed.revision || batch.value.digest !== parsed.digest || batch.value.state !== "preview")
        throw new BusinessComponentsError("conflict", "批次或预览依据已变化，请读取原批次");
      if (batch.value.kind === "import") context.access.require(this.business.object.permissions.transfer);
      // 整批预检只读，任何依据变化均在第一次派发前拒绝；派发时还会逐行复核。
      for (const row of batch.value.rows.filter(row => row.status === "pending")) {
        await this.business.validateAction(context, row.input!);
        const facts = await this.business.port.inspect(context.native, context.access, row.input!);
        if (facts.facts !== row.facts || facts.duplicate) throw new BusinessComponentsError("conflict", "预览后业务资料已变化，请重新预览");
      }
      await context.store.put("batch", { id: batch.id, ownerId: batch.ownerId, expectedRevision: batch.revision,
        value: { ...batch.value, state: "running" } });
    });
    return this.advance(principal, parsed.operationId);
  }
  async advance(principal: CorePrincipal, id: string) {
    BusinessIdSchema.parse(id);
    for (let turn = 0; turn < BUSINESS_LIMITS.importRows; turn++) {
      const claim = await this.business.run(principal, async context => {
        const batch = await this.batch(context, id); this.live(batch.value);
        if (batch.value.state !== "running" || batch.value.rows.some(row => row.status === "submitting" || row.status === "unknown")) return undefined;
        if (batch.value.kind === "import") context.access.require(this.business.object.permissions.transfer);
        const row = batch.value.rows.find(row => row.status === "pending");
        if (!row) { await context.store.put("batch", { id, ownerId: batch.ownerId, expectedRevision: batch.revision, value: { ...batch.value, state: "complete" } }); return undefined; }
        const rows = batch.value.rows.map(value => value.row === row.row ? { ...value, status: "submitting" as const } : value);
        // 占用成功与否不明时调用者不能进入apply；重开必须先读原批次/原收据。
        await context.store.put("batch", { id, ownerId: batch.ownerId, expectedRevision: batch.revision, value: { ...batch.value, rows } });
        return row;
      });
      if (!claim) break;
      try {
        await this.business.run(principal, async context => {
          const batch = await this.batch(context, id), row = batch.value.rows.find(row => row.operationId === claim.operationId);
          if (!row || row.status !== "submitting" || !row.input) throw new BusinessComponentsError("conflict", "原行占用已变化");
          const receipt = await this.business.apply(context, row.input);
          const rows = batch.value.rows.map(value => value.row === row.row ? { ...value, objectId: receipt.record?.id ?? value.objectId, status: "succeeded" as const } : value);
          await context.store.put("batch", { id, ownerId: batch.ownerId, expectedRevision: batch.revision, value: { ...batch.value, rows } });
        });
      } catch (error) {
        const known = definitive(error);
        try { await this.business.run(principal, async context => {
          const batch = await this.batch(context, id);
          const rows = batch.value.rows.map(row => row.operationId === claim.operationId && row.status === "submitting"
            ? { ...row, status: known ? "refused" as const : "unknown" as const, code: known ? (error as BusinessComponentsError).code : "receipt_required",
              message: known ? "提交前当前条件已不满足" : "结果待核对，只读取原收据" } : row);
          await context.store.put("batch", { id, ownerId: batch.ownerId, expectedRevision: batch.revision, value: { ...batch.value, rows } });
        }, "original_receipt"); } catch { /* 当前会话撤回时保留原submitting；不伪造失败结果或重新派发。 */ }
        if (!known) break;
      }
    }
    return this.read(principal, id);
  }
  read(principal: CorePrincipal, id: string) {
    return this.business.run(principal, async context => {
      let batch = await this.batch(context, id); let changed = false;
      const rows: BatchRow[] = [];
      for (const row of batch.value.rows) {
        if (!["submitting", "unknown"].includes(row.status)) { rows.push(row); continue; }
        const receipt = await this.business.port.receipt(context.native, context.access, row.operationId);
        rows.push(receipt ? { ...row, status: "succeeded", objectId: receipt.record?.id ?? row.objectId, code: undefined, message: undefined }
          : { ...row, status: "unknown", code: "receipt_required", message: "原结果尚未确认，不可重发" });
        if (receipt || row.status !== "unknown") changed = true;
      }
      if (changed) batch = await context.store.put("batch", { id, ownerId: batch.ownerId, expectedRevision: batch.revision,
        value: { ...batch.value, rows, state: batch.value.state === "running" && rows.every(row => !["pending", "submitting", "unknown"].includes(row.status)) ? "complete" : batch.value.state } });
      return this.summary(context, batch);
    }, "original_receipt");
  }
  cancel(principal: CorePrincipal, id: string) {
    return this.business.run(principal, async context => {
      const batch = await this.batch(context, id);
      return this.summary(context, await context.store.put("batch", { id, ownerId: batch.ownerId, expectedRevision: batch.revision, value: { ...batch.value,
        state: "cancelled", rows: batch.value.rows.map(row => row.status === "pending" ? { ...row, status: "cancelled" as const } : row) } }));
    }, "original_receipt");
  }
  template(principal: CorePrincipal, format: "csv" | "xlsx") {
    return this.business.run(principal, async context => {
      context.access.require(this.business.object.permissions.transfer);
      const definition = await this.business.definition(context), fields = definition.fields.filter(field => definition.write.has(field.id));
      const rows = [fields.map(field => field.id)];
      return { filename: `template.${format}`, definitionRevision: definition.revision, fields,
        content: (format === "csv" ? Buffer.from(csvText(rows)) : xlsxBytes(rows)).toString("base64") };
    });
  }
  createExport(principal: CorePrincipal, input: unknown) {
    const parsed = z.object({ operationId: BusinessIdSchema, query: BusinessQuerySchema,
      selected: z.array(BusinessIdSchema).min(1).max(BUSINESS_LIMITS.exportRows).optional() }).strict().parse(input);
    return this.business.run(principal, async context => {
      context.access.require(this.business.object.permissions.transfer);
      const definition = await this.business.definition(context), columns = parsed.query.columns ?? this.business.object.defaultColumns;
      validateBusinessQuery({ ...parsed.query, columns }, definition.fields, definition.export);
      const previous = await context.store.get<ExportState>("export", parsed.operationId);
      if (previous) throw new BusinessComponentsError("conflict", "导出键已存在，请读取原导出");
      let records: BusinessRecord[] = [];
      if (parsed.selected) {
        if (new Set(parsed.selected).size !== parsed.selected.length) throw new BusinessComponentsError("invalid", "选择包含重复对象");
        for (const id of parsed.selected) records.push(await this.business.port.get(context.native, context.access, id));
      } else {
        for (let offset = 0; offset <= BUSINESS_LIMITS.exportRows; offset += 100) {
          const page = await this.business.port.list(context.native, context.access, { ...parsed.query, offset, limit: 100 });
          if (page.total > BUSINESS_LIMITS.exportRows) throw new BusinessComponentsError("invalid", "导出最多5000条，请缩小筛选范围");
          records.push(...page.rows); if (records.length >= page.total) break;
          if (!page.rows.length) throw new BusinessComponentsError("conflict", "导出数据范围在读取期间变化");
        }
      }
      const rows = [];
      for (const record of records) {
        const projected = await this.business.record(context, record, definition);
        rows.push({ ...projected, values: Object.fromEntries(columns.map(id => [id, projected.values[id] ?? null])) });
      }
      const value: ExportState = { query: parsed.query, columns, definitionRevision: definition.revision, rows,
        cutoff: this.clock().toISOString(), expiresAt: this.expiry(), digest: businessDigest(rows) };
      const result = await context.store.put("export", { id: parsed.operationId, ownerId: context.access.userId, expectedRevision: 0, value });
      return { id: result.id, revision: result.revision, count: rows.length, digest: value.digest, cutoff: value.cutoff, expiresAt: value.expiresAt };
    });
  }
  downloadExport(principal: CorePrincipal, id: string, format: "csv" | "xlsx") {
    return this.business.run(principal, async context => {
      context.access.require(this.business.object.permissions.transfer);
      const item = await context.store.get<ExportState>("export", id);
      if (!item || item.ownerId !== context.access.userId) throw new BusinessComponentsError("not_found", "导出不存在或不属于当前主体");
      if (item.value.redacted || item.value.expiresAt <= this.clock().toISOString()) throw new BusinessComponentsError("expired", "导出已到期");
      const definition = await this.business.definition(context);
      if (definition.revision !== item.value.definitionRevision) throw new BusinessComponentsError("conflict", "字段版本已变化，请重新生成受权导出");
      validateBusinessQuery({ ...item.value.query, columns: item.value.columns }, definition.fields, definition.export);
      for (const row of item.value.rows) await this.business.port.get(context.native, context.access, row.id);
      const rows = [item.value.columns, ...item.value.rows.map(row => item.value.columns.map(id => row.values[id] ?? null))];
      return { filename: `${this.business.object.id}.${format}`, cutoff: item.value.cutoff,
        content: (format === "csv" ? Buffer.from(csvText(rows)) : xlsxBytes(rows)).toString("base64") };
    });
  }
  async downloadResults(principal: CorePrincipal, id: string) {
    const batch = await this.read(principal, id);
    return { filename: `${id}-results.csv`, content: Buffer.from(csvText([["row", "operationId", "status", "code"],
      ...batch.rows.map(row => [row.row, row.operationId, row.status, row.code ?? ""])])).toString("base64") };
  }
}
