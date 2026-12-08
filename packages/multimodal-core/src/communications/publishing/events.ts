/** 发布来源进入原 automation_events/handoff；只传定位，不把正文或接收人名录复制到公共事件。 */
import { createHash } from "node:crypto";
import { CORE_EVENT_FORMAT, CoreEventEnvelopeSchema, type CoreEventContribution, type CoreEventEnvelope } from "@rental-os/core-contracts/events";
import { requestFingerprint } from "@rental-os/platform-contracts/request-fingerprint";
import { MultimodalError } from "../../contracts";
import { ReportQuery } from "../../reporting/contracts";
import { PublishingEvent, ReportSubscription, parseNotificationPublicationReceipt, parsePublishingReceipt, parseReportDeliveryReceipt, parseReportSubscriptionCriteria,
  type PublishingReceipt, type ReportSubscriptionCriteria } from "./contracts";
import type { PublishingRepository } from "./ports";

export const reportSubscriptionFilter = (criteria: ReportSubscriptionCriteria) => ({ ...criteria.filter, ...(criteria.kind === "overview" ? {} : { mode: criteria.kind }) });

/** 生成与回读沿同一受控模板，以原截止取上一完整期间。 */
export function reportSubscriptionQuery(criteria: ReportSubscriptionCriteria, scheduledFor: string): ReportQuery {
  const valid = parseReportSubscriptionCriteria(criteria), at = new Date(scheduledFor), local = new Date(at.getTime() + 8 * 3_600_000);
  if (!Number.isFinite(at.getTime())) throw new MultimodalError("state_conflict", "报告计划时间无效");
  const day = local.getUTCDay(), date = local.getUTCDate();
  if (valid.period === "weekly" && day !== 1 || valid.period === "monthly" && date !== 1)
    throw new MultimodalError("state_conflict", "本次不是该周期的原计划触发日");
  const until = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), date) - 8 * 3_600_000;
  const from = valid.period === "monthly" ? Date.UTC(local.getUTCFullYear(), local.getUTCMonth() - 1, 1) - 8 * 3_600_000
    : until - (valid.period === "weekly" ? 7 : 1) * 86_400_000;
  return ReportQuery.parse({ from: new Date(from).toISOString(), until: new Date(until).toISOString(), timeZone: valid.timeZone,
    cutoff: at.toISOString(), comparison: null, filter: reportSubscriptionFilter(valid) });
}

/** 原生成收据和同 Native 订阅版本共同证明本人收件及报告期间。 */
export async function readRecordedReportSubscription(repository: Pick<PublishingRepository, "subscriptionVersion">, receipt: PublishingReceipt, actorId: string) {
  const result = receipt.communications, stored = await repository.subscriptionVersion(result.id, result.revision);
  try {
    const subscription = ReportSubscription.parse(stored), report = parseReportDeliveryReceipt(subscription, receipt).communications.report;
    if (subscription.revision !== result.revision || subscription.userId !== actorId || subscription.state !== "active" || !subscription.job || !report
      || requestFingerprint(report.query) !== requestFingerprint(reportSubscriptionQuery(subscription.criteria, report.query.cutoff)))
      throw new Error("原报告周期依据或订阅主体不符");
    return { subscription, report };
  } catch {
    throw new MultimodalError("operation_conflict", "原报告投递与不可变订阅设置、主体或周期尚不能完整核对，请保留原操作号");
  }
}

export const publishingEventDefinitions = {
  notification_published: { title: "通知已发布", topic: "news", kind: "notification" },
  notification_withdrawn: { title: "通知已撤回", topic: "news", kind: "notification" },
  report_ready: { title: "周期报告已生成", topic: "delivery", kind: "report_subscription" }
} as const;
export function publishingEventId(input: PublishingEvent) {
  const event = PublishingEvent.parse(input);
  return `multimodal:${createHash("sha256").update(JSON.stringify([event.tenantId, event.operationId, event.type, event.record.kind, event.record.id, event.record.revision])).digest("hex")}`;
}
export function publishingEnvelope(input: PublishingEvent, version: string): CoreEventEnvelope {
  const event = PublishingEvent.parse(input), id = publishingEventId(event);
  if (publishingEventDefinitions[event.type].kind !== event.record.kind) throw new Error("发布事件与对象类型不符");
  return CoreEventEnvelopeSchema.parse({ format: CORE_EVENT_FORMAT, id, tenantId: event.tenantId, coreId: "multimodal", coreVersion: version,
    type: event.type.replaceAll("_", "."), version: 1, object: { coreId: "multimodal", tenantId: event.tenantId, objectType: event.record.kind.replaceAll("_", "-"),
      objectId: event.record.id, revision: String(event.record.revision), sequence: null }, occurredAt: event.occurredAt,
    rootEventId: id, causeEventId: null, depth: 0, payload: { operationId: event.operationId, recordId: event.record.id,
      revision: event.record.revision, state: event.record.state, enterpriseId: event.enterpriseId } });
}
export function readPublishingEvent(input: CoreEventEnvelope): PublishingEvent | undefined {
  const type = Object.keys(publishingEventDefinitions).find(key => key.replaceAll("_", ".") === input.type);
  if (!type) return;
  // 公共事件标识不接受下划线；按已登记类型还原领域kind，再由完整原信封比对拒绝错配。
  const kind = publishingEventDefinitions[type as keyof typeof publishingEventDefinitions].kind;
  const event = PublishingEvent.parse({ tenantId: input.tenantId, operationId: input.payload.operationId, enterpriseId: input.payload.enterpriseId, type,
    record: { kind, id: input.object.objectId, revision: Number(input.object.revision), state: input.payload.state }, occurredAt: input.occurredAt });
  if (requestFingerprint(publishingEnvelope(event, input.coreVersion)) !== requestFingerprint(input)) throw new Error("原发布事件字段不符");
  return event;
}
export function createPublishingEventContribution(version: string): CoreEventContribution {
  return { coreId: "multimodal", implementationVersion: version, events: Object.entries(publishingEventDefinitions).map(([type, definition]) => ({
    type: type.replaceAll("_", "."), version: 1, objectType: definition.kind.replaceAll("_", "-"), title: definition.title, ordering: "unordered",
    readPermissions: [{ resource: "messages", action: "read" }], fields: [
      { id: "operationId", type: "text", maxLength: 36, required: true, nullable: false },
      { id: "recordId", type: "text", maxLength: 36, required: true, nullable: false },
      { id: "revision", type: "number", required: true, nullable: false },
      { id: "state", type: "text", maxLength: 40, required: true, nullable: false },
      { id: "enterpriseId", type: "text", maxLength: 36, required: true, nullable: true }
    ] })) };
}
/** 原handoff及收件正文共用同Native原投递证明；已收件不替代完整原收据与历史发布版本。 */
export async function readRecordedPublishingEvent(repository: PublishingRepository, input: PublishingEvent) {
  const event = PublishingEvent.parse(input);
  // 撤回只改变原消息的当前投影；原发布和报告生成各自必须保留其已提交状态，不能另造投递事实。
  if (publishingEventDefinitions[event.type].kind !== event.record.kind || event.type === "notification_withdrawn"
    || event.record.state !== (event.type === "report_ready" ? "generated" : "published"))
    throw new MultimodalError("state_conflict", "发布事件状态与原投递动作不符");
  const original = await repository.operation(event.operationId);
  if (original.status !== "recorded") throw new MultimodalError("state_conflict", "发布原结果与事件不符");
  const { actorId, fingerprint, ...body } = original.receipt, receipt = parsePublishingReceipt(body);
  if (!actorId || typeof fingerprint !== "string" || !/^[a-f0-9]{64}$/.test(fingerprint)
    || receipt.operationId !== event.operationId || receipt.tenantId !== event.tenantId || receipt.enterpriseId !== event.enterpriseId
    || receipt.communications.kind !== event.record.kind || receipt.communications.id !== event.record.id || receipt.communications.revision !== event.record.revision
    || receipt.communications.eventId !== publishingEventId(event) || receipt.communications.state !== "in_app_recorded")
    throw new MultimodalError("state_conflict", "发布原结果与事件不符");
  const recorded = { event, receipt: { ...receipt, actorId, fingerprint } };
  if (event.type === "report_ready") {
    const reportDelivery = await readRecordedReportSubscription(repository, receipt, actorId);
    return { ...recorded, reportDelivery, notification: undefined };
  }
  const notification = await repository.notificationVersion(event.record.id, event.record.revision);
  if (!notification?.publication || notification.state !== "published" || notification.publication.state !== "published"
    || notification.updatedBy !== actorId || notification.updatedAt !== notification.publication.publishedAt || notification.publication.publishedAt !== event.occurredAt)
    throw new Error("缺少一致的原通知发布版本");
  parseNotificationPublicationReceipt(notification, { status: "recorded", receipt });
  return { ...recorded, reportDelivery: undefined, notification };
}
/** 原 source.confirm 使用同一 native repository；不能仅凭发送者传来的 envelope 宣称已提交。 */
export async function confirmPublishingEvent(repository: PublishingRepository, envelope: CoreEventEnvelope, receiptReference: string) {
  const event = readPublishingEvent(envelope); if (!event) throw new Error("未登记的发布事件");
  // 原handoff传递业务 operationId；C05展示引用则使用 multimodal:operation:<id>。
  if (receiptReference !== event.operationId) throw new Error("发布事件与原操作引用不符");
  return (await readRecordedPublishingEvent(repository, event)).event;
}
