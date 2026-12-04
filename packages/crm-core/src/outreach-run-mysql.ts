/** CRM有限触达的原元数据和租约。领取不授客户读权，业务变更仍同事务写版本、原收据及审计。 */
import { empty, sqltag as sql } from "@prisma/client/runtime/library";
import type { CoreHostSqlTransaction } from "@rental-os/core-host/mysql";
import { requestFingerprint } from "@rental-os/platform-contracts/request-fingerprint";
import { CrmError, CrmMemberIdSchema } from "./contracts";
import { CrmOutreachRunSchema, CrmOutreachRunStepSchema, CrmOutreachRunReceiptSchema, CrmOutreachRunViewSchema,
  type CrmOutreachRun, type CrmOutreachRunStep, type CrmOutreachRunReceipt, type CrmOutreachRunQuerySchema } from "./outreach-run-contracts";
import type { z } from "zod";
import { CrmOutreachDeliverySchema } from "./outreach-delivery-contracts";
const json = (value: unknown) => typeof value === "string" ? JSON.parse(value) : value;
type RunRow = { id: string; tenantId: string; customerId: string; contactId: string | null; ownerId: string; authorizationId: string;
  revision: number | bigint; state: string; createdAt: Date; nextAt: Date | null; expiresAt: Date; leaseToken: string | null; leaseUntil: Date | null; value: unknown };
const columns = sql`id,tenant_id AS tenantId,customer_id AS customerId,contact_id AS contactId,owner_id AS ownerId,authorization_id AS authorizationId,
  revision,state,created_at AS createdAt,next_at AS nextAt,expires_at AS expiresAt,lease_token AS leaseToken,lease_until AS leaseUntil,value`;
export type CrmOutreachRunClaim = { tenantId: string; id: string; ownerId: string; token: string };
export type CrmOutreachRunAudit = { tenantId: string; actorId: string; runId: string; operationId: string; revision: number; fingerprint: string; state: string };
export class MysqlCrmOutreachRuns<Tx extends CoreHostSqlTransaction> {
  constructor(private readonly tx: Tx, readonly tenantId: string,
    private readonly audit: (value: CrmOutreachRunAudit) => Promise<void>, private readonly executor: "operator" | "outreach_worker" | "service_feedback" = "operator") {}
  private decode(row: RunRow) {
    const value = CrmOutreachRunSchema.parse(json(row.value));
    if (row.tenantId !== this.tenantId || value.id !== row.id || value.customerId !== row.customerId || value.contactId !== (row.contactId ?? undefined)
      || value.ownerId !== row.ownerId || value.authorizationId !== row.authorizationId || value.revision !== Number(row.revision) || value.state !== row.state
      || value.createdAt !== row.createdAt.toISOString() || value.nextAt !== (row.nextAt?.toISOString() ?? null) || value.expiresAt !== row.expiresAt.toISOString()
      || value.confirmed > value.occurrences || Date.parse(value.expiresAt) <= Date.parse(value.createdAt)
      || value.state === "completed" && value.confirmed !== value.occurrences || Boolean(row.leaseToken) !== Boolean(row.leaseUntil))
      throw new CrmError("state_conflict", "原持续触达元数据与索引不一致");
    return { value, leaseToken: row.leaseToken, leaseUntil: row.leaseUntil };
  }
  async read(id: string) {
    const rows = await this.tx.$queryRaw<RunRow[]>(sql`SELECT ${columns} FROM crm_outreach_runs WHERE tenant_id=${this.tenantId} AND id=${id} FOR UPDATE`);
    if (rows.length > 1) throw new CrmError("state_conflict", "原触达委托不唯一"); return rows[0] && this.decode(rows[0]);
  }
  async list(ownerId: string, customerId: string, query: z.infer<typeof CrmOutreachRunQuerySchema>) {
    const rows = await this.tx.$queryRaw<RunRow[]>(sql`SELECT ${columns} FROM crm_outreach_runs WHERE tenant_id=${this.tenantId}
      AND owner_id=${ownerId} AND customer_id=${customerId} AND contact_id <=> ${query.contactId ?? null}
      ${query.before ? sql`AND (created_at<${new Date(query.before.createdAt)} OR created_at=${new Date(query.before.createdAt)} AND BINARY id<BINARY ${query.before.id})` : empty}
      ORDER BY created_at DESC,BINARY id DESC LIMIT ${query.limit + 1}`);
    return rows.map(row => this.decode(row).value);
  }
  async view(run: CrmOutreachRun, worker: "disabled" | "stopped" | "running") {
    const { delegationHash: _private, ...value } = run;
    const step = await this.step(run.id, Math.min(run.confirmed + 1, run.occurrences))
      ?? (run.confirmed ? await this.step(run.id, run.confirmed) : undefined);
    const [intent] = step ? await this.tx.$queryRaw<Array<{ state: string }>>`SELECT state FROM crm_outreach_intents
      WHERE tenant_id=${this.tenantId} AND id=${step.intentId}` : [];
    const [row] = step ? await this.tx.$queryRaw<Array<{ value: unknown }>>`SELECT value FROM crm_outreach_deliveries
      WHERE tenant_id=${this.tenantId} AND intent_id=${step.intentId} FOR UPDATE` : [];
    const delivery = row && CrmOutreachDeliverySchema.parse(json(row.value));
    if (delivery && (!step || delivery.intentId !== step.intentId || delivery.tenantId !== this.tenantId || delivery.ownerId !== run.ownerId
      || delivery.customerId !== run.customerId || delivery.contactId !== run.contactId || delivery.contentHash !== step.contentHash
      || delivery.dispatchKey !== requestFingerprint([this.tenantId, "crm.outreach", step.intentId])))
      throw new CrmError("state_conflict", "原持续委托的派发结果不一致");
    return CrmOutreachRunViewSchema.parse({ ...value, ...(step ? { currentIntentId: step.intentId, currentStepSequence: step.sequence } : {}),
      ...(intent ? { currentIntentState: intent.state } : {}), ...(delivery ? { currentDeliveryState: delivery.state } : {}), worker });
  }
  async production(key: string) {
    const rows = await this.tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM crm_outreach_runs
      WHERE tenant_id=${this.tenantId} AND production_key=${key} FOR UPDATE`;
    if (rows.length > 1) throw new CrmError("state_conflict", "原触达期间的处理归属不唯一");
    return rows[0] && (await this.read(rows[0].id))?.value;
  }
  /** 当前本人关系的停止对象，不把其他负责人运行正文暴露给服务。地址抑制由原偏好账另行覆盖。 */
  async feedbackRuns(ownerId: string, scope: { customerId: string; contactId?: string }, purpose: string, destinationKey?: string) {
    const rows = await this.tx.$queryRaw<Array<{ id: string }>>(sql`SELECT r.id FROM crm_outreach_runs r JOIN crm_outreach_templates a
      ON a.tenant_id=r.tenant_id AND a.id=r.authorization_id
      WHERE r.tenant_id=${this.tenantId} AND r.owner_id=${ownerId} AND r.customer_id=${scope.customerId}
        AND r.contact_id <=> ${scope.contactId ?? null} AND r.state IN ('running','waiting_approval','paused','requires_review')
        ${destinationKey ? sql`AND JSON_UNQUOTE(JSON_EXTRACT(a.value,'$.definition.destinationKey'))=${destinationKey}`
          : sql`AND JSON_UNQUOTE(JSON_EXTRACT(a.value,'$.definition.purpose'))=${purpose}`}
      ORDER BY BINARY r.id LIMIT 101 FOR UPDATE`);
    if (rows.length > 100) throw new CrmError("state_conflict", "原反馈的未结束委托超过可核定范围，须先受控处理");
    const values: CrmOutreachRun[] = [];
    for (const row of rows) {
      const run = (await this.read(row.id))?.value;
      if (!run || run.ownerId !== ownerId || run.customerId !== scope.customerId || run.contactId !== scope.contactId)
        throw new CrmError("state_conflict", "反馈停止的原触达关系不一致");
      values.push(run);
    }
    return values;
  }
  async assertProductionOwner(key: string, ownerId: string, ruleId?: string) {
    const rows = await this.tx.$queryRaw<Array<{ ruleId: string; ownerId: string }>>`SELECT rule_id AS ruleId,owner_id AS ownerId
      FROM crm_outreach_rule_requests WHERE tenant_id=${this.tenantId} AND production_key=${key} FOR UPDATE`;
    if (rows.length > 1 || rows.length && (rows[0].ownerId !== ownerId || rows[0].ruleId !== ruleId))
      throw new CrmError("state_conflict", "同一关系、目的和原期间已交由原规则处理，不能另起触达");
  }
  async hasLegacyProduction(scope: { customerId: string; contactId?: string }, purpose: string, at: string) {
    return Boolean((await this.tx.$queryRaw<Array<{ id: string }>>`SELECT r.id FROM crm_outreach_runs r JOIN crm_outreach_templates a
      ON a.tenant_id=r.tenant_id AND a.id=r.authorization_id WHERE r.tenant_id=${this.tenantId} AND r.customer_id=${scope.customerId}
      AND r.contact_id <=> ${scope.contactId ?? null} AND r.production_key IS NULL
      AND JSON_UNQUOTE(JSON_EXTRACT(r.value,'$.firstAt'))=${at}
      AND JSON_UNQUOTE(JSON_EXTRACT(a.value,'$.definition.purpose'))=${purpose} LIMIT 1 FOR UPDATE`).length);
  }
  async insert(value: CrmOutreachRun, productionKey?: string) {
    const existing = await this.tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM crm_outreach_runs WHERE tenant_id=${this.tenantId}
      AND authorization_id=${value.authorizationId} AND state IN ('running','waiting_approval','paused','requires_review') LIMIT 1 FOR UPDATE`;
    if (existing.length) throw new CrmError("state_conflict", "原模板已有未结束委托，请先处理原结果");
    if (value.revision !== 1 || value.state !== "running" || value.confirmed !== 0) throw new CrmError("state_conflict", "持续委托初始状态不符");
    const written = productionKey ? await this.tx.$executeRaw`INSERT INTO crm_outreach_runs
      (tenant_id,id,customer_id,contact_id,authorization_id,owner_id,revision,state,created_at,next_at,expires_at,value,production_key)
      VALUES (${this.tenantId},${value.id},${value.customerId},${value.contactId ?? null},${value.authorizationId},${value.ownerId},${value.revision},${value.state},
        ${new Date(value.createdAt)},${value.nextAt ? new Date(value.nextAt) : null},${new Date(value.expiresAt)},${JSON.stringify(value)},${productionKey})`
      : await this.tx.$executeRaw`INSERT INTO crm_outreach_runs (tenant_id,id,customer_id,contact_id,authorization_id,owner_id,revision,state,created_at,next_at,expires_at,value)
      VALUES (${this.tenantId},${value.id},${value.customerId},${value.contactId ?? null},${value.authorizationId},${value.ownerId},${value.revision},${value.state},
        ${new Date(value.createdAt)},${value.nextAt ? new Date(value.nextAt) : null},${new Date(value.expiresAt)},${JSON.stringify(value)})`;
    if (written !== 1)
      throw new CrmError("state_conflict", "持续触达委托未保存");
    await this.version(value);
  }
  async update(previous: CrmOutreachRun, value: CrmOutreachRun) {
    const immutable = (run: CrmOutreachRun) => [run.id,run.customerId,run.contactId,run.ownerId,run.authorizationId,run.publishedRevision,
      run.definitionHash,run.mode,run.firstAt,run.intervalHours,run.occurrences,run.expiresAt,run.createdAt,run.reason,run.source ?? null];
    if (value.revision !== previous.revision + 1 || requestFingerprint(immutable(value)) !== requestFingerprint(immutable(previous)))
      throw new CrmError("revision_conflict", "持续委托的原范围或修订不能改写");
    if (await this.tx.$executeRaw`UPDATE crm_outreach_runs SET revision=${value.revision},state=${value.state},next_at=${value.nextAt ? new Date(value.nextAt) : null},value=${JSON.stringify(value)}
      WHERE tenant_id=${this.tenantId} AND id=${previous.id} AND revision=${previous.revision}` !== 1)
      throw new CrmError("revision_conflict", "原持续委托已变化");
    await this.version(value);
  }
  private async version(value: CrmOutreachRun) {
    if (await this.tx.$executeRaw`INSERT INTO crm_outreach_run_versions (tenant_id,run_id,revision,actor_id,executor,at,value)
      VALUES (${this.tenantId},${value.id},${value.revision},${value.ownerId},${this.executor},${new Date(value.updatedAt)},${JSON.stringify(value)})` !== 1)
      throw new CrmError("state_conflict", "持续触达版本未保存");
    const key = requestFingerprint([this.tenantId,"crm.outreach.run-version",value.id,value.revision]);
    await this.audit({ tenantId: this.tenantId, actorId: value.ownerId, runId: value.id, operationId: `or${key.slice(0,32)}`,
      revision: value.revision, fingerprint: requestFingerprint([value,this.executor]), state: value.state });
  }
  async step(id: string, sequence: number) {
    const [row] = await this.tx.$queryRaw<Array<{ intentId: string; prepareOperationId: string; dispatchOperationId: string; value: unknown }>>`SELECT intent_id AS intentId,
      prepare_operation_id AS prepareOperationId,dispatch_operation_id AS dispatchOperationId,value FROM crm_outreach_run_steps
      WHERE tenant_id=${this.tenantId} AND run_id=${id} AND sequence=${sequence} FOR UPDATE`;
    if (!row) return;
    const value = CrmOutreachRunStepSchema.parse(json(row.value));
    if (value.runId !== id || value.sequence !== sequence || value.intentId !== row.intentId || value.prepareOperationId !== row.prepareOperationId
      || value.dispatchOperationId !== row.dispatchOperationId || Boolean(value.finishedAt) !== Boolean(value.outcome))
      throw new CrmError("state_conflict", "原持续步骤与意图引用不一致");
    return value;
  }
  async saveStep(value: CrmOutreachRunStep) {
    const previous = await this.step(value.runId,value.sequence);
    if (!previous) {
      if (value.finishedAt || value.outcome) throw new CrmError("state_conflict", "新步骤不能预造运输结果");
      if (await this.tx.$executeRaw`INSERT INTO crm_outreach_run_steps (tenant_id,run_id,sequence,intent_id,prepare_operation_id,dispatch_operation_id,value)
        VALUES (${this.tenantId},${value.runId},${value.sequence},${value.intentId},${value.prepareOperationId},${value.dispatchOperationId},${JSON.stringify(value)})` !== 1)
        throw new CrmError("state_conflict", "原持续步骤未保存");
    } else {
      if (requestFingerprint({ ...value,finishedAt:null,outcome:null }) !== requestFingerprint({ ...previous,finishedAt:null,outcome:null })
        || previous.outcome && requestFingerprint(previous) !== requestFingerprint(value)) throw new CrmError("state_conflict", "原持续步骤不能换键或覆盖结果");
      await this.tx.$executeRaw`UPDATE crm_outreach_run_steps SET value=${JSON.stringify(value)} WHERE tenant_id=${this.tenantId} AND run_id=${value.runId} AND sequence=${value.sequence}`;
    }
  }
  async receipt(operationId: string) {
    const [row] = await this.tx.$queryRaw<Array<{ actorId: string; runId: string; fingerprint: string; result: unknown }>>`SELECT actor_id AS actorId,
      run_id AS runId,fingerprint,result FROM crm_outreach_run_operations WHERE tenant_id=${this.tenantId} AND operation_id=${operationId}`;
    if (!row) return;
    const result = CrmOutreachRunReceiptSchema.parse(json(row.result));
    if (result.operationId !== operationId || result.runId !== row.runId) throw new CrmError("state_conflict", "持续触达原收据关联不符");
    return { actorId: CrmMemberIdSchema.parse(row.actorId), fingerprint: row.fingerprint, result };
  }
  async saveReceipt(actorId: string, fingerprint: string, result: CrmOutreachRunReceipt, reason: string) {
    if (await this.tx.$executeRaw`INSERT INTO crm_outreach_run_operations (tenant_id,operation_id,run_id,actor_id,fingerprint,reason,result)
      VALUES (${this.tenantId},${result.operationId},${result.runId},${actorId},${fingerprint},${reason},${JSON.stringify(result)})` !== 1)
      throw new CrmError("state_conflict", "持续触达原操作未保存");
  }
  async release(claim: CrmOutreachRunClaim) {
    await this.tx.$executeRaw`UPDATE crm_outreach_runs SET lease_token=NULL,lease_until=NULL WHERE tenant_id=${this.tenantId} AND id=${claim.id} AND lease_token=${claim.token}`;
  }
}
export async function claimCrmOutreachRun(tx: CoreHostSqlTransaction, now: Date, token: string): Promise<CrmOutreachRunClaim | undefined> {
  const [row] = await tx.$queryRaw<Array<{ tenantId: string; id: string; ownerId: string }>>`SELECT tenant_id AS tenantId,id,owner_id AS ownerId FROM crm_outreach_runs
    WHERE state IN ('running','waiting_approval') AND next_at<=${now} AND (lease_until IS NULL OR lease_until<=${now})
    ORDER BY next_at,tenant_id,id LIMIT 1 FOR UPDATE SKIP LOCKED`;
  if (!row) return;
  if (await tx.$executeRaw`UPDATE crm_outreach_runs SET lease_token=${token},lease_until=${new Date(now.getTime()+90_000)}
    WHERE tenant_id=${row.tenantId} AND id=${row.id} AND (lease_until IS NULL OR lease_until<=${now})` !== 1)
    throw new CrmError("state_conflict", "持续触达原租约已变化");
  return { tenantId: row.tenantId,id:row.id,ownerId:row.ownerId,token };
}
