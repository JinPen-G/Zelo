/** 原事件、联系拒绝、有限run停止及服务审计同事务。这里不运输邮件，不改原批准或SMTP结果。 */
import { empty, sqltag as sql } from "@prisma/client/runtime/library";
import type { PlatformCoreTransaction } from "@rental-os/platform-core-host";
import type { ServicePrincipal } from "@rental-os/core-contracts/service-identities";
import { serviceAudit } from "@rental-os/platform-server/service-identities";
import { requestFingerprint } from "@rental-os/platform-contracts/request-fingerprint";
import { CrmError } from "./contracts";
import { CrmContactPreferenceSchema, type CrmContactPreference } from "./contact-point-contracts";
import { MysqlCrmContactPointStore } from "./contact-point-mysql";
import { nextCrmContactPreference, normalizeCrmContactPoint } from "./contact-point-service";
import { crmContactDestinationKey } from "./contact-destination-mysql";
import { crmOutreachIntentColumns, decodeCrmOutreachIntent, type CrmOutreachIntentRow } from "./outreach-mysql";
import { crmOutreachDeliveryColumns, decodeCrmOutreachDelivery, type CrmOutreachDeliveryRow } from "./outreach-delivery-mysql";
import { MysqlCrmOutreachRuns } from "./outreach-run-mysql";
import { CrmOutreachRunSchema } from "./outreach-run-contracts";
import { CrmOutreachFeedbackSchema, CrmOutreachFeedbackReceiptSchema,
  type CrmOutreachFeedback, type CrmOutreachFeedbackReport, type CrmOutreachFeedbackQuerySchema } from "./outreach-feedback-contracts";
import type { CrmOutreachFeedbackScope } from "./outreach-feedback-platform";
import type { z } from "zod";

const json = (value: unknown) => typeof value === "string" ? JSON.parse(value) : value;
type FeedbackRow = { id: string; intentId: string; customerId: string; contactId: string | null; pointId: string; ownerId: string;
  serviceId: string; sourceKey: string; fingerprint: string; kind: string; purpose: string; occurredAt: Date; recordedAt: Date; value: unknown };
const columns = sql`id,intent_id AS intentId,customer_id AS customerId,contact_id AS contactId,point_id AS pointId,owner_id AS ownerId,
  service_id AS serviceId,source_key AS sourceKey,fingerprint,kind,purpose,occurred_at AS occurredAt,recorded_at AS recordedAt,value`;
export const crmOutreachFeedbackSourceKey = (tenantId: string, report: CrmOutreachFeedbackReport) =>
  requestFingerprint([tenantId, "crm.outreach.feedback", report.channel.id, report.channel.accountId, report.sourceEventId]);
export const crmOutreachFeedbackFingerprint = (tenantId: string, report: CrmOutreachFeedbackReport) =>
  requestFingerprint([tenantId, "crm.outreach.feedback.report", report]);

export class MysqlCrmOutreachFeedback<Tx extends PlatformCoreTransaction> {
  constructor(private readonly tx: Tx, private readonly tenantId: string) {}
  private decode(row: FeedbackRow) {
    const value = CrmOutreachFeedbackSchema.parse(json(row.value)), report = value.report;
    if (value.id !== row.id || report.intentId !== row.intentId || report.customerId !== row.customerId || report.contactId !== (row.contactId ?? undefined)
      || value.pointId !== row.pointId || value.source.ownerUserId !== row.ownerId || value.source.serviceId !== row.serviceId
      || value.purpose !== row.purpose || report.kind !== row.kind || report.occurredAt !== row.occurredAt.toISOString() || value.recordedAt !== row.recordedAt.toISOString()
      || row.sourceKey !== crmOutreachFeedbackSourceKey(this.tenantId, report) || row.fingerprint !== crmOutreachFeedbackFingerprint(this.tenantId, report)
      || value.receipt.eventId !== value.id || value.receipt.intentId !== report.intentId || value.receipt.kind !== report.kind
      || value.receipt.outboundStopped !== (report.kind !== "delivered")
      || value.receipt.contactDecision !== (report.kind === "unsubscribe" || report.kind === "permanent_failure" ? "denied" : "unchanged")
      || Boolean(value.preferenceRevision) !== (value.receipt.contactDecision === "denied") || Date.parse(report.occurredAt) > Date.parse(value.recordedAt))
      throw new CrmError("state_conflict", "受信反馈与原运输关联或不可变结果不一致");
    return value;
  }
  async source(key: string) {
    const rows = await this.tx.$queryRaw<FeedbackRow[]>(sql`SELECT ${columns} FROM crm_outreach_feedback
      WHERE tenant_id=${this.tenantId} AND source_key=${key} FOR UPDATE`);
    if (rows.length > 1) throw new CrmError("state_conflict", "原反馈事件不唯一");
    return rows[0] && { value: this.decode(rows[0]), fingerprint: rows[0].fingerprint };
  }
  async read(ownerId: string, scope: CrmOutreachFeedbackScope, id: string) {
    const rows = await this.tx.$queryRaw<FeedbackRow[]>(sql`SELECT ${columns} FROM crm_outreach_feedback
      WHERE tenant_id=${this.tenantId} AND owner_id=${ownerId} AND customer_id=${scope.customerId}
        AND contact_id <=> ${scope.contactId ?? null} AND id=${id}`);
    if (rows.length > 1) throw new CrmError("state_conflict", "原反馈不唯一"); return rows[0] && this.decode(rows[0]);
  }
  async list(ownerId: string, scope: CrmOutreachFeedbackScope, query: z.infer<typeof CrmOutreachFeedbackQuerySchema>) {
    const rows = await this.tx.$queryRaw<FeedbackRow[]>(sql`SELECT ${columns} FROM crm_outreach_feedback
      WHERE tenant_id=${this.tenantId} AND owner_id=${ownerId} AND customer_id=${scope.customerId} AND contact_id <=> ${scope.contactId ?? null}
        ${query.intentId ? sql`AND intent_id=${query.intentId}` : empty} ${query.kind ? sql`AND kind=${query.kind}` : empty}
        ${query.before ? sql`AND (recorded_at<${new Date(query.before.createdAt)} OR recorded_at=${new Date(query.before.createdAt)} AND BINARY id<BINARY ${query.before.id})` : empty}
      ORDER BY recorded_at DESC,BINARY id DESC LIMIT ${query.limit + 1}`);
    return rows.map(row => this.decode(row));
  }
  async receive(principal: ServicePrincipal, report: CrmOutreachFeedbackReport, at: Date) {
    const sourceKey = crmOutreachFeedbackSourceKey(this.tenantId, report), fingerprint = crmOutreachFeedbackFingerprint(this.tenantId, report);
    const previous = await this.source(sourceKey);
    if (previous) {
      if (previous.fingerprint !== fingerprint || previous.value.source.serviceId !== principal.serviceId
        || previous.value.source.ownerUserId !== principal.ownerUserId) throw new CrmError("operation_conflict", "原来源事件已用于其他反馈，只能核原结果");
      return previous.value.receipt;
    }
    const scope = { customerId: report.customerId, contactId: report.contactId };
    const intents = await this.tx.$queryRaw<CrmOutreachIntentRow[]>(sql`SELECT ${crmOutreachIntentColumns} FROM crm_outreach_intents
      WHERE tenant_id=${this.tenantId} AND id=${report.intentId} AND owner_id=${principal.ownerUserId}
        AND customer_id=${report.customerId} AND contact_id <=> ${report.contactId ?? null} FOR UPDATE`);
    const intent = intents[0] && decodeCrmOutreachIntent(intents[0], principal.ownerUserId, scope, true);
    if (intents.length !== 1 || !intent) throw new CrmError("not_found", "反馈没有当前可核定的原邮件意图");
    const deliveries = await this.tx.$queryRaw<CrmOutreachDeliveryRow[]>(sql`SELECT ${crmOutreachDeliveryColumns} FROM crm_outreach_deliveries
      WHERE tenant_id=${this.tenantId} AND intent_id=${intent.id} FOR UPDATE`);
    const delivery = deliveries[0] && decodeCrmOutreachDelivery(deliveries[0]);
    if (deliveries.length !== 1 || !delivery || delivery.ownerId !== principal.ownerUserId || delivery.customerId !== scope.customerId
      || delivery.contactId !== scope.contactId || delivery.contentHash !== intent.contentHash || deliveries[0].destinationKey !== intent.snapshot.destinationKey
      || deliveries[0].purpose !== intent.snapshot.purpose || delivery.dispatchKey !== requestFingerprint([this.tenantId, "crm.outreach", intent.id])
      || report.dispatchKey !== delivery.dispatchKey || report.messageId !== delivery.messageId
      || requestFingerprint(report.channel) !== requestFingerprint(delivery.channel)
      || normalizeCrmContactPoint("email", report.recipient) !== normalizeCrmContactPoint("email", intent.snapshot.recipient))
      throw new CrmError("state_conflict", "反馈的消息、收件人或通道账户不能关联原派发");
    const occurredAt = new Date(report.occurredAt);
    if (!Number.isFinite(at.getTime()) || !Number.isFinite(occurredAt.getTime()) || occurredAt.toISOString() !== report.occurredAt
      || occurredAt < new Date(delivery.fencedAt) || occurredAt > at)
      throw new CrmError("state_conflict", "反馈发生时间不在原派发至当前观察之间");
    const points = new MysqlCrmContactPointStore(this.tx, this.tenantId, async () => { throw Error("Feedback uses its original event receipt"); }, true);
    const current = await points.point(scope, intent.snapshot.pointId);
    if (!current || current.point.kind !== "email" || current.point.mergedIntoId
      || current.normalized !== normalizeCrmContactPoint("email", intent.snapshot.recipient)
      || crmContactDestinationKey("email", current.normalized) !== intent.snapshot.destinationKey)
      throw new CrmError("state_conflict", "原反馈的联系点或地址依据已变化，不能改派其他关系");
    const id = `fb${sourceKey.slice(0,32)}`, now = at.toISOString();
    let preferenceRevision: number | undefined;
    if (report.kind === "unsubscribe" || report.kind === "permanent_failure") {
      const purposes: Array<CrmContactPreference["purpose"]> = report.kind === "permanent_failure" ? ["sales_follow_up", "service", "marketing"] : [intent.snapshot.purpose];
      let point = current.point;
      for (const purpose of purposes) {
        if (point.revision === Number.MAX_SAFE_INTEGER) throw new CrmError("revision_conflict", "原联系点修订已达上限");
        const evidence = CrmContactPreferenceSchema.parse({ ...nextCrmContactPreference(point, { channel: "email", purpose, decision: "denied",
          scope: report.kind === "permanent_failure" ? "destination" : "relationship", source: `CRM受信${report.kind === "unsubscribe" ? "退订" : "永久退信"}事件 ${id}`,
          observedAt: report.occurredAt }, principal.ownerUserId, now), recordingSource: { kind: "service", serviceId: principal.serviceId, eventId: id } });
        const changed = { ...point, revision: evidence.revision, preferences: [...point.preferences.filter(value => value.channel !== "email" || value.purpose !== purpose), evidence] };
        await points.update({ point: changed, normalized: current.normalized }, point.revision, evidence); point = changed;
      }
      preferenceRevision = point.revision;
    }
    let stoppedRuns = 0;
    if (report.kind !== "delivered") {
      const runs = new MysqlCrmOutreachRuns(this.tx, this.tenantId, value => serviceAudit(this.tx, this.tenantId, null,
        "crm.outreach-run.feedback-stopped", principal.serviceId, { eventId: id, runId: value.runId, revision: value.revision,
          fingerprint: value.fingerprint, ownerUserId: principal.ownerUserId }), "service_feedback");
      for (const run of await runs.feedbackRuns(principal.ownerUserId, scope, intent.snapshot.purpose,
        report.kind === "permanent_failure" ? intent.snapshot.destinationKey : undefined)) {
        if (run.revision === Number.MAX_SAFE_INTEGER) throw new CrmError("revision_conflict", "原触达修订已达上限");
        const notice = report.kind === "reply" ? "reply_received" : report.kind === "unsubscribe" ? "contact_unsubscribed" : "destination_rejected";
        const changed = CrmOutreachRunSchema.parse({ ...run, revision: run.revision + 1, state: "stopped", notice,
          nextAt: null, updatedAt: now, feedbackEventId: id });
        await runs.update(run, changed);
        await this.tx.$executeRaw`UPDATE crm_outreach_runs SET lease_token=NULL,lease_until=NULL WHERE tenant_id=${this.tenantId} AND id=${run.id}`;
        stoppedRuns++;
      }
    }
    const receipt = CrmOutreachFeedbackReceiptSchema.parse({ eventId: id, intentId: intent.id, kind: report.kind, status: "recorded",
      outboundStopped: report.kind !== "delivered", stoppedRuns, contactDecision: preferenceRevision ? "denied" : "unchanged", originalDeliveryState: delivery.state });
    const value = CrmOutreachFeedbackSchema.parse({ id, report, pointId: current.point.id, purpose: intent.snapshot.purpose, recordedAt: now,
      source: { kind: "service", serviceId: principal.serviceId, ownerUserId: principal.ownerUserId, authentication: principal.authentication }, receipt,
      ...(preferenceRevision ? { preferenceRevision } : {}) });
    if (await this.tx.$executeRaw`INSERT INTO crm_outreach_feedback (tenant_id,id,intent_id,customer_id,contact_id,point_id,owner_id,
      service_id,source_key,fingerprint,kind,purpose,occurred_at,recorded_at,value)
      VALUES (${this.tenantId},${id},${intent.id},${report.customerId},${report.contactId ?? null},${current.point.id},${principal.ownerUserId},
        ${principal.serviceId},${sourceKey},${fingerprint},${report.kind},${intent.snapshot.purpose},${occurredAt},${at},${JSON.stringify(value)})` !== 1)
      throw new CrmError("state_conflict", "原反馈事件未提交");
    await serviceAudit(this.tx, this.tenantId, null, "crm.outreach.feedback-recorded", principal.serviceId,
      { eventId: id, intentId: intent.id, kind: report.kind, ownerUserId: principal.ownerUserId, fingerprint, stoppedRuns });
    return receipt;
  }
}
