/** 待处理报告保留原来源/正文；同一设置锁下与反馈原账去重，关联与正式反馈同事务，不运输。 */
import { empty, sqltag as sql } from "@prisma/client/runtime/library";
import type { PlatformCoreTransaction } from "@rental-os/platform-core-host";
import type { ServicePrincipal } from "@rental-os/core-contracts/service-identities";
import { serviceAudit } from "@rental-os/platform-server/service-identities";
import { CrmError } from "./contracts";
import { normalizeCrmContactPoint } from "./contact-point-service";
import { crmContactDestinationKey } from "./contact-destination-mysql";
import { MysqlCrmOutreachFeedback, crmOutreachFeedbackFingerprint, crmOutreachFeedbackSourceKey } from "./outreach-feedback-mysql";
import type { CrmOutreachFeedbackReport, CrmOutreachFeedbackReceipt } from "./outreach-feedback-contracts";
import { CrmOutreachPendingSchema, CrmOutreachPendingReceiptSchema, type CrmOutreachPending, type CrmOutreachPendingQuerySchema } from "./outreach-feedback-pending-contracts";
import type { CrmOutreachFeedbackScope } from "./outreach-feedback-platform";
import type { z } from "zod";

type Row = { id: string; customerId: string; contactId: string | null; ownerId: string; serviceId: string; sourceKey: string;
  fingerprint: string; destinationKey: string; kind: string; state: string; revision: number; recordedAt: Date; feedbackId: string | null; value: unknown };
const columns = sql`id,customer_id AS customerId,contact_id AS contactId,owner_id AS ownerId,service_id AS serviceId,source_key AS sourceKey,
  fingerprint,destination_key AS destinationKey,kind,state,revision,recorded_at AS recordedAt,linked_feedback_id AS feedbackId,value`;
const source = (principal: ServicePrincipal) => ({ kind: "service" as const, serviceId: principal.serviceId,
  ownerUserId: principal.ownerUserId, authentication: principal.authentication });
export class MysqlCrmOutreachPending<Tx extends PlatformCoreTransaction> {
  constructor(private readonly tx: Tx, private readonly tenantId: string) {}
  private decode(row: Row) {
    const value = CrmOutreachPendingSchema.parse(typeof row.value === "string" ? JSON.parse(row.value) : row.value), report = value.report;
    if (value.id !== row.id || value.revision !== Number(row.revision) || value.state !== row.state || report.kind !== row.kind
      || report.customerId !== row.customerId || report.contactId !== (row.contactId ?? undefined)
      || value.source.ownerUserId !== row.ownerId || value.source.serviceId !== row.serviceId || value.recordedAt !== row.recordedAt.toISOString()
      || row.sourceKey !== crmOutreachFeedbackSourceKey(this.tenantId, report) || row.fingerprint !== crmOutreachFeedbackFingerprint(this.tenantId, report)
      || row.destinationKey !== crmContactDestinationKey("email", normalizeCrmContactPoint("email", report.recipient))
      || (value.resolution?.receipt.eventId ?? null) !== row.feedbackId || Date.parse(report.occurredAt) > Date.parse(value.recordedAt)
      || value.resolution && (value.resolution.source.serviceId !== value.source.serviceId || value.resolution.source.ownerUserId !== value.source.ownerUserId
        || value.resolution.receipt.intentId !== report.intentId || value.resolution.receipt.kind !== report.kind
        || Date.parse(value.resolution.at) < Date.parse(value.recordedAt)))
      throw new CrmError("state_conflict", "原待核报告与不可变来源、关联或结果不一致");
    return value;
  }
  private async original(report: CrmOutreachFeedbackReport) {
    const rows = await this.tx.$queryRaw<Row[]>(sql`SELECT ${columns} FROM crm_outreach_feedback_pending
      WHERE tenant_id=${this.tenantId} AND source_key=${crmOutreachFeedbackSourceKey(this.tenantId, report)} FOR UPDATE`);
    if (rows.length > 1) throw new CrmError("state_conflict", "原待核报告不唯一"); return rows[0] && this.decode(rows[0]);
  }
  async assertOriginal(principal: ServicePrincipal, report: CrmOutreachFeedbackReport) {
    const value = await this.original(report);
    if (value && (value.source.serviceId !== principal.serviceId || value.source.ownerUserId !== principal.ownerUserId
      || crmOutreachFeedbackFingerprint(this.tenantId, value.report) !== crmOutreachFeedbackFingerprint(this.tenantId, report)))
      throw new CrmError("operation_conflict", "原来源事件已保留其他报告，只能沿原服务与原内容核定");
    return value;
  }
  async enqueue(principal: ServicePrincipal, report: CrmOutreachFeedbackReport, at: Date) {
    const previous = await this.assertOriginal(principal, report); if (previous) return this.receipt(previous);
    const sourceKey = crmOutreachFeedbackSourceKey(this.tenantId, report), fingerprint = crmOutreachFeedbackFingerprint(this.tenantId, report);
    const recorded = await new MysqlCrmOutreachFeedback(this.tx, this.tenantId).source(sourceKey);
    if (recorded && (recorded.fingerprint !== fingerprint || recorded.value.source.serviceId !== principal.serviceId
      || recorded.value.source.ownerUserId !== principal.ownerUserId)) throw new CrmError("operation_conflict", "原事件已有其他受信反馈");
    if (!Number.isFinite(at.getTime()) || new Date(report.occurredAt).toISOString() !== report.occurredAt || Date.parse(report.occurredAt) > at.getTime())
      throw new CrmError("state_conflict", "待核报告发生时间不可核定");
    if (!recorded) {
      const [count] = await this.tx.$queryRaw<Array<{ total: number | bigint }>>`SELECT COUNT(*) AS total FROM crm_outreach_feedback_pending
        WHERE tenant_id=${this.tenantId} AND customer_id=${report.customerId} AND contact_id <=> ${report.contactId ?? null} AND state='pending'`;
      if (!count || Number(count.total) >= 100) throw new CrmError("state_conflict", "该范围待核报告已达有界容量，须先处理原事件");
    }
    const now = at.toISOString(), value = CrmOutreachPendingSchema.parse({ id: `pf${sourceKey.slice(0,32)}`, revision: 1,
      state: recorded ? "linked" : "pending", report, source: source(principal), recordedAt: now,
      ...(recorded ? { resolution: { at: now, source: source(principal), receipt: recorded.value.receipt } } : {}) });
    if (await this.tx.$executeRaw`INSERT INTO crm_outreach_feedback_pending (tenant_id,id,customer_id,contact_id,owner_id,service_id,
      source_key,fingerprint,destination_key,kind,state,revision,recorded_at,linked_feedback_id,value)
      VALUES (${this.tenantId},${value.id},${report.customerId},${report.contactId ?? null},${principal.ownerUserId},${principal.serviceId},${sourceKey},${fingerprint},
        ${crmContactDestinationKey("email", normalizeCrmContactPoint("email", report.recipient))},${report.kind},${value.state},1,${at},
        ${value.resolution?.receipt.eventId ?? null},${JSON.stringify(value)})` !== 1) throw new CrmError("state_conflict", "原待核报告未提交");
    await serviceAudit(this.tx, this.tenantId, null, "crm.outreach.feedback-pending", principal.serviceId,
      { pendingId: value.id, kind: report.kind, ownerUserId: principal.ownerUserId, fingerprint, state: value.state });
    return this.receipt(value);
  }
  async resolve(principal: ServicePrincipal, report: CrmOutreachFeedbackReport, receipt: CrmOutreachFeedbackReceipt, at: Date) {
    const previous = await this.assertOriginal(principal, report); if (!previous) return;
    if (previous.resolution) {
      if (previous.resolution.receipt.eventId !== receipt.eventId) throw new CrmError("operation_conflict", "原待核报告已经关联其他结果"); return;
    }
    if (previous.revision === Number.MAX_SAFE_INTEGER) throw new CrmError("revision_conflict", "原待核报告修订已达上限");
    const value = CrmOutreachPendingSchema.parse({ ...previous, revision: previous.revision + 1, state: "linked",
      resolution: { at: at.toISOString(), source: source(principal), receipt } });
    if (await this.tx.$executeRaw`UPDATE crm_outreach_feedback_pending SET state='linked',revision=${value.revision},linked_feedback_id=${receipt.eventId},value=${JSON.stringify(value)}
      WHERE tenant_id=${this.tenantId} AND id=${previous.id} AND owner_id=${principal.ownerUserId} AND service_id=${principal.serviceId}
        AND state='pending' AND revision=${previous.revision}` !== 1) throw new CrmError("revision_conflict", "原待核报告已变化");
    await serviceAudit(this.tx, this.tenantId, null, "crm.outreach.feedback-linked", principal.serviceId,
      { pendingId: value.id, eventId: receipt.eventId, ownerUserId: principal.ownerUserId, revision: value.revision });
  }
  async read(ownerId: string, scope: CrmOutreachFeedbackScope, id: string) {
    const rows = await this.tx.$queryRaw<Row[]>(sql`SELECT ${columns} FROM crm_outreach_feedback_pending WHERE tenant_id=${this.tenantId}
      AND owner_id=${ownerId} AND customer_id=${scope.customerId} AND contact_id <=> ${scope.contactId ?? null} AND id=${id}`);
    if (rows.length > 1) throw new CrmError("state_conflict", "待核报告不唯一"); return rows[0] && this.decode(rows[0]);
  }
  async list(ownerId: string, scope: CrmOutreachFeedbackScope, query: z.infer<typeof CrmOutreachPendingQuerySchema>) {
    const rows = await this.tx.$queryRaw<Row[]>(sql`SELECT ${columns} FROM crm_outreach_feedback_pending WHERE tenant_id=${this.tenantId}
      AND owner_id=${ownerId} AND customer_id=${scope.customerId} AND contact_id <=> ${scope.contactId ?? null}
      ${query.kind ? sql`AND kind=${query.kind}` : empty} ${query.state ? sql`AND state=${query.state}` : empty}
      ${query.intentId ? sql`AND JSON_UNQUOTE(JSON_EXTRACT(value,'$.report.intentId'))=${query.intentId}` : empty}
      ${query.before ? sql`AND (recorded_at<${new Date(query.before.createdAt)} OR recorded_at=${new Date(query.before.createdAt)} AND BINARY id<BINARY ${query.before.id})` : empty}
      ORDER BY recorded_at DESC,BINARY id DESC LIMIT ${query.limit + 1}`);
    return rows.map(row => this.decode(row));
  }
  private receipt(value: CrmOutreachPending) {
    return CrmOutreachPendingReceiptSchema.parse({ id: value.id, revision: value.revision, state: value.state,
      outboundHeld: value.state === "pending" && value.report.kind !== "delivered", feedbackEventId: value.resolution?.receipt.eventId ?? null });
  }
}
