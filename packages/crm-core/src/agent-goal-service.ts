/** 目标及研究计划仅保存候选。来源每次重核，缺项保持草稿；不伪造模型、批准或运行成功。 */
import { randomUUID } from "node:crypto";
import { HttpException } from "@nestjs/common";
import type { CorePrincipal } from "@rental-os/core-contracts";
import type { CoreHostSqlClient } from "@rental-os/core-host/mysql";
import type { PlatformCoreBusinessAudit, PlatformCoreTransaction } from "@rental-os/platform-core-host";
import { requestFingerprint } from "@rental-os/platform-contracts/request-fingerprint";
import { CrmError, CrmIdSchema } from "./contracts";
import { MysqlCrmRepository } from "./mysql";
import { MysqlCrmAgentGoals } from "./agent-goal-mysql";
import type { createCrmAgentGoalAuthority } from "./agent-goal-platform";
import type { CrmAiResearchReader } from "./ai-research-mysql";
import { CRM_AI_RESEARCH_TOOL_VERSION } from "./ai-research-contracts";
import { CrmAgentGoalDefinitionSchema, CrmAgentGoalSchema, CrmAgentGoalReadSchema, CrmAgentGoalReceiptSchema, CrmAgentGoalReceiptLookupSchema,
  CrmAgentGoalPageSchema, CrmAgentGoalQuerySchema, CrmAgentGoalHistoryQuerySchema, CrmAgentGoalHistorySchema, CreateCrmAgentGoalSchema,
  SaveCrmAgentGoalSchema, SaveCrmAgentPlanSchema, ArchiveCrmAgentGoalSchema, CrmAgentPlanDraftSchema, type CrmAgentGoal, type CrmAgentGoalDefinition,
  type CrmAgentGoalReceipt, type CrmAgentPlanStep, type CrmAgentSubject } from "./agent-goal-contracts";

export class CrmAgentGoalService<Tx extends PlatformCoreTransaction> {
  constructor(private readonly input: { database: CoreHostSqlClient<Tx>; authority: ReturnType<typeof createCrmAgentGoalAuthority<Tx>>;
    research: CrmAiResearchReader<Tx>; audit: PlatformCoreBusinessAudit<Tx>; clock?: () => Date }) {}
  private now() { const value = (this.input.clock ?? (() => new Date()))(); if (!Number.isFinite(value.getTime())) throw new CrmError("state_conflict", "目标时钟不可核定"); return value; }
  private run<T>(who: CorePrincipal, action: "read" | "manage", purpose: "business" | "original_receipt",
    work: (tx: Tx, store: MysqlCrmAgentGoals) => Promise<T>) {
    return this.input.database.$transaction(async tx => {
      try {
        const lease = await this.input.authority.human(tx, who, action, purpose);
        await new MysqlCrmRepository(tx, who.tenantId, async () => { throw new CrmError("denied", "目标不能更改配置"); }).lockSettings();
        const result = await work(tx, new MysqlCrmAgentGoals(tx, who.tenantId, who.subjectId)); await lease.revalidate(); return result;
      } catch (error) {
        if (error instanceof HttpException && error.getStatus() === 403) throw new CrmError("denied", "当前原身份或CRM目标资格已失效");
        throw error;
      }
    }, { isolationLevel: "ReadCommitted", timeout: 5000 });
  }
  private async sources(tx: Tx, who: CorePrincipal, definition: CrmAgentGoalDefinition) {
    for (const subject of [...definition.subjects].sort((a, b) => (a.objectType + a.id).localeCompare(b.objectType + b.id)))
      await this.input.research.readOn(tx, who, subject.objectType === "customer" ? "crm.customer.context.read" : "crm.lead.context.read",
        { [subject.objectType === "customer" ? "customerId" : "leadId"]: subject.id, expectedRevision: subject.expectedRevision });
  }
  private definition(raw: unknown) {
    const value = CrmAgentGoalDefinitionSchema.parse(raw);
    if (value.deadline && (!Number.isFinite(Date.parse(value.deadline)) || new Date(value.deadline).toISOString() !== value.deadline))
      throw new CrmError("state_conflict", "目标截止时间须为实际有效时点");
    if (new Set(value.subjects.map(subject => subject.objectType + ":" + subject.id)).size !== value.subjects.length
      || new Set(value.allowedTools).size !== value.allowedTools.length || new Set(value.exclusions).size !== value.exclusions.length
      || new Set(value.stopConditions).size !== value.stopConditions.length) throw new CrmError("state_conflict", "目标范围、工具或条件不得重复");
    if (value.mode === "maintenance" && value.success?.kind === "leads_admitted"
      || value.mode === "acquisition" && value.success?.kind === "customer_followups") throw new CrmError("state_conflict", "成功口径须与目标模式一致");
    return value;
  }
  private view(goal: CrmAgentGoal) {
    const value = goal.definition, missing: Array<"subjects" | "deadline" | "success" | "limits" | "allowed_tools" | "stop_conditions" | "plan_steps"> = [];
    if (!value.subjects.length) missing.push("subjects"); if (!value.deadline || Date.parse(value.deadline) <= this.now().getTime()) missing.push("deadline");
    if (!value.success) missing.push("success"); if (Object.values(value.limits).some(limit => limit === null)) missing.push("limits");
    if (!value.allowedTools.length) missing.push("allowed_tools"); if (!value.stopConditions.length) missing.push("stop_conditions");
    if (!goal.plan?.steps.length) missing.push("plan_steps");
    return CrmAgentGoalReadSchema.parse({ goal, missing, planning: "unavailable", execution: "unavailable" });
  }
  private async own(tx: Tx, store: MysqlCrmAgentGoals, who: CorePrincipal, id: string) {
    CrmIdSchema.parse(id); const value = await store.read(id); if (!value) throw new CrmError("not_found", "目标不在本人范围");
    this.definition(value.definition); if (value.plan) this.plans(value.definition, value.plan.steps);
    await this.sources(tx, who, value.definition); return value;
  }
  private plans(definition: CrmAgentGoalDefinition, steps: CrmAgentPlanStep[]) {
    if (steps.length > (definition.limits.steps ?? 0) || new Set(steps.map(step => step.id)).size !== steps.length)
      throw new CrmError("state_conflict", "先核定有限步骤额度，步骤标识不得重复");
    const known = new Map(steps.map(step => [step.id, step])), finished = new Set<string>();
    for (const step of steps) {
      const subject = definition.subjects.find(value => value.objectType === step.subject.objectType && value.id === step.subject.id);
      const expected = step.subject.objectType === "customer" ? "crm.customer.context.read" : "crm.lead.context.read";
      if (!subject || subject.expectedRevision !== step.subject.expectedRevision || step.toolCode !== expected || !definition.allowedTools.includes(step.toolCode)
        || new Set(step.dependsOn).size !== step.dependsOn.length || step.dependsOn.some(id => !known.has(id) || id === step.id))
        throw new CrmError("denied", "候选步骤超出目标原范围、工具或依赖");
    }
    while (finished.size < steps.length) {
      const ready = steps.filter(step => !finished.has(step.id) && step.dependsOn.every(id => finished.has(id)));
      if (!ready.length) throw new CrmError("state_conflict", "候选计划依赖存在环"); for (const step of ready) finished.add(step.id);
    }
    return steps;
  }
  private fingerprint(who: CorePrincipal, action: string, id: string | null, command: unknown) {
    return requestFingerprint([who.tenantId, who.subjectId, "crm.agent-goal." + action, id, command]);
  }
  private async save(tx: Tx, store: MysqlCrmAgentGoals, previous: CrmAgentGoal | undefined, next: CrmAgentGoal,
    operationId: string, fingerprint: string, action: CrmAgentGoalReceipt["action"]) {
    await store.save(previous, next, action); const result = CrmAgentGoalReceiptSchema.parse({ operationId, goalId: next.id, revision: next.revision,
      action, planVersion: next.plan?.version ?? null }); await store.receipt(result, fingerprint);
    await this.input.audit.recordCoreBusinessReceipt(tx, { tenantId: store.tenantId, userId: store.ownerId, coreId: "crm", targetType: "crm-agent-goal",
      targetId: next.id, operationId, revision: next.revision, fingerprint, state: action }); return result;
  }
  create(who: CorePrincipal, raw: unknown) {
    const command = CreateCrmAgentGoalSchema.parse(raw), fingerprint = this.fingerprint(who, "create", null, command);
    return this.run(who, "manage", "business", async (tx, store) => {
      const original = await store.original(command.operationId, fingerprint); if (original) return original;
      const definition = this.definition(command.definition); await this.sources(tx, who, definition); const at = this.now().toISOString();
      const next = CrmAgentGoalSchema.parse({ id: randomUUID(), ownerId: who.subjectId, revision: 1, state: "draft", definition,
        definitionHash: requestFingerprint(definition), plan: null, lastPlanVersion: 0, createdAt: at, updatedAt: at });
      return this.save(tx, store, undefined, next, command.operationId, fingerprint, "created");
    });
  }
  update(who: CorePrincipal, id: string, raw: unknown) {
    const command = SaveCrmAgentGoalSchema.parse(raw), fingerprint = this.fingerprint(who, "update", id, command);
    return this.run(who, "manage", "business", async (tx, store) => {
      const original = await store.original(command.operationId, fingerprint); if (original) return original;
      // 草稿范围失效时仍可移除旧引用；只核当前所有权，再完整核新范围，不释放旧正文。
      const current = await store.read(CrmIdSchema.parse(id)); if (!current) throw new CrmError("not_found", "目标不在本人范围");
      this.revision(current, command.expectedRevision); const definition = this.definition(command.definition); await this.sources(tx, who, definition);
      return this.save(tx, store, current, { ...current, definition, definitionHash: requestFingerprint(definition), plan: null,
        revision: current.revision + 1, updatedAt: this.now().toISOString() }, command.operationId, fingerprint, "updated");
    });
  }
  private revision(value: CrmAgentGoal, expected: number) {
    if (value.revision !== expected || value.revision === Number.MAX_SAFE_INTEGER) throw new CrmError("revision_conflict", "目标修订已变化");
    if (value.state !== "draft") throw new CrmError("state_conflict", "已归档目标不能修改或规划");
  }
  savePlan(who: CorePrincipal, id: string, raw: unknown) {
    const command = SaveCrmAgentPlanSchema.parse(raw), fingerprint = this.fingerprint(who, "plan", id, command);
    return this.run(who, "manage", "business", async (tx, store) => {
      const original = await store.original(command.operationId, fingerprint); if (original) return original;
      const current = await this.own(tx, store, who, id); this.revision(current, command.expectedRevision);
      if (current.lastPlanVersion === Number.MAX_SAFE_INTEGER) throw new CrmError("revision_conflict", "计划版本已达上限");
      const at = this.now().toISOString(), plan = CrmAgentPlanDraftSchema.parse({ version: current.lastPlanVersion + 1, goalDefinitionHash: current.definitionHash,
        toolVersion: CRM_AI_RESEARCH_TOOL_VERSION, steps: this.plans(current.definition, command.steps), createdAt: at, createdBy: who.subjectId, state: "draft" });
      return this.save(tx, store, current, { ...current, plan, lastPlanVersion: plan.version, revision: current.revision + 1, updatedAt: at },
        command.operationId, fingerprint, "plan_saved");
    });
  }
  archive(who: CorePrincipal, id: string, raw: unknown) {
    const command = ArchiveCrmAgentGoalSchema.parse(raw), fingerprint = this.fingerprint(who, "archive", id, command);
    return this.run(who, "manage", "business", async (tx, store) => {
      const original = await store.original(command.operationId, fingerprint); if (original) return original;
      const current = await store.read(CrmIdSchema.parse(id)); if (!current) throw new CrmError("not_found", "目标不在本人范围");
      this.revision(current, command.expectedRevision); return this.save(tx, store, current, { ...current, state: "archived", revision: current.revision + 1,
        updatedAt: this.now().toISOString() }, command.operationId, fingerprint, "archived");
    });
  }
  read(who: CorePrincipal, id: string) { return this.run(who, "read", "business", async (tx, store) => this.view(await this.own(tx, store, who, id))); }
  query(who: CorePrincipal, raw: unknown) {
    const query = CrmAgentGoalQuerySchema.parse(raw);
    return this.run(who, "read", "business", async (tx, store) => {
      const visible: CrmAgentGoal[] = []; let cursor = query.before, exhausted = false;
      for (let batch = 0; batch < 10 && visible.length <= query.limit; batch++) {
        const values = await store.list(cursor, query.includeArchived, 100);
        for (const value of values) {
          try { this.definition(value.definition); if (value.plan) this.plans(value.definition, value.plan.steps);
            await this.sources(tx, who, value.definition); visible.push(value); }
          catch (error) { if (!(error instanceof CrmError) || !["denied", "not_found", "revision_conflict"].includes(error.code)) throw error; }
          cursor = { id: value.id, createdAt: value.createdAt }; if (visible.length > query.limit) break;
        }
        if (visible.length > query.limit || values.length < 100) { exhausted = values.length < 100; break; }
      }
      if (!exhausted && visible.length <= query.limit) throw new CrmError("state_conflict", "目标范围核定未完成，请缩小查询或处理旧范围");
      const rows = visible.slice(0, query.limit), last = rows.at(-1);
      return CrmAgentGoalPageSchema.parse({ rows: rows.map(value => this.view(value)), next: visible.length > query.limit && last ? { id: last.id, createdAt: last.createdAt } : null });
    });
  }
  history(who: CorePrincipal, id: string, raw: unknown) {
    const query = CrmAgentGoalHistoryQuerySchema.parse(raw);
    return this.run(who, "read", "business", async (tx, store) => {
      await this.own(tx, store, who, id); const values = await store.history(id, query.before, query.limit);
      const rows = values.slice(0, query.limit); return CrmAgentGoalHistorySchema.parse({ rows, next: values.length > query.limit ? rows.at(-1)!.revision : null });
    });
  }
  receipt(who: CorePrincipal, id: string) { CrmIdSchema.parse(id); return this.run(who, "read", "original_receipt", async (_tx, store) => {
    const receipt = await store.original(id); return CrmAgentGoalReceiptLookupSchema.parse(receipt ? { status: "recorded", receipt } : { status: "unavailable" });
  }); }
}
