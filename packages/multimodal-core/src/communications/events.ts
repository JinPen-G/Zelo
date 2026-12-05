/** 显式业务事件目录；稳定操作号生成事件ID，正文只在原对象保存。不是API扫描或第二事件账。 */
import { createHash } from "node:crypto";
import { CORE_EVENT_FORMAT, type CoreEventContribution, type CoreEventEnvelope } from "@rental-os/core-contracts/events";
import { CommunicationEvent, type MessageTopic } from "./contracts";
export const communicationEvents: Record<CommunicationEvent["type"], { topic: MessageTopic; title: string; kind: CommunicationEvent["record"]["kind"] }> = {
  demand_submitted: { topic: "orders", title: "运输或服务需求已提交", kind: "demand" },
  inquiry_assigned: { topic: "quotation", title: "询价对象已分派", kind: "share" },
  quote_ready: { topic: "quotation", title: "报价已审核，可查看确认", kind: "quote" },
  quote_accepted: { topic: "orders", title: "报价已接受", kind: "order" },
  service_submitted: { topic: "delivery", title: "服务回执已提交", kind: "delivery" },
  service_confirmed: { topic: "delivery", title: "服务回执已确认", kind: "delivery" },
  plan_confirmed: { topic: "orders", title: "运输计划已确认", kind: "plan" },
  commission_issued: { topic: "orders", title: "分段承运委托已发出", kind: "commission" },
  commission_responded: { topic: "orders", title: "分段承运委托已答复", kind: "commission" },
  commission_cancel_requested: { topic: "orders", title: "承运委托取消请求已提交", kind: "commission" },
  waybill_assigned: { topic: "orders", title: "运单已完成货物与资源分派", kind: "waybill" },
  waybill_loaded: { topic: "departure", title: "运单已登记实际装载", kind: "waybill" },
  waybill_departed: { topic: "departure", title: "运单已登记实际发运", kind: "waybill" },
  waybill_arrived: { topic: "arrival", title: "运单已到达，待实际交接", kind: "waybill" },
  waybill_cancelled: { topic: "orders", title: "未装载运单已取消", kind: "waybill" },
  booking_requested: { topic: "orders", title: "班期申请已提交", kind: "booking" },
  booking_offered: { topic: "quotation", title: "班期容量提议待确认", kind: "booking" },
  booking_responded: { topic: "orders", title: "班期提议已由客户答复", kind: "booking" },
  booking_external_recorded: { topic: "orders", title: "班期外部核对结果已登记", kind: "booking" },
  booking_cancel_requested: { topic: "orders", title: "班期预订已请求取消", kind: "booking" },
  booking_cancelled: { topic: "orders", title: "班期预订已取消", kind: "booking" },
  booking_rejected: { topic: "orders", title: "班期申请未获受理", kind: "booking" },
  booking_allocated: { topic: "orders", title: "班期预订已转运单占用", kind: "booking" },
  booking_restored: { topic: "orders", title: "原班期预订占用已恢复", kind: "booking" },
  support_opened: { topic: "support", title: "客服工单已提交", kind: "support" },
  support_replied: { topic: "support", title: "客服工单有新答复", kind: "support" },
  support_assigned: { topic: "support", title: "客服工单已转交", kind: "support" },
  support_resolved: { topic: "support", title: "客服工单已登记处理结果", kind: "support" },
  support_followed_up: { topic: "support", title: "客服工单已登记实际回访", kind: "support" },
  support_closed: { topic: "support", title: "客服工单已关闭", kind: "support" },
  support_reopened: { topic: "support", title: "客服工单已重新开启", kind: "support" },
  suggestion_decided: { topic: "support", title: "建议采纳结果已更新", kind: "support" }
};
export const communicationEventName = (type: CommunicationEvent["type"]) => type.replaceAll("_", ".");
export const communicationEventType = (name: string) => Object.keys(communicationEvents).find(type => communicationEventName(type as CommunicationEvent["type"]) === name) as CommunicationEvent["type"] | undefined;
export const COMMUNICATION_EVENT_FIELDS = ["recordId", "revision", "state", "enterpriseId", "requesterUserId", "actorEnterpriseId", "supplierEnterpriseId", "orderId"] as const;
export function communicationEventFields(type: CommunicationEvent["type"]) {
  return communicationEvents[type].kind === "waybill" ? [...COMMUNICATION_EVENT_FIELDS, "operatorEnterpriseId"] : [...COMMUNICATION_EVENT_FIELDS];
}
/** 原事件保持旧身份；同一运输操作可产生多个对象事件，暂存与持久投递必须使用同一键。 */
export function communicationEventIdentity(value: CommunicationEvent): string {
  const multiple = value.record.kind === "waybill" || value.record.kind === "booking";
  return JSON.stringify([value.tenantId, value.operationId, value.type,
    ...(multiple ? [value.record.kind, value.record.id, value.record.revision] : [])]);
}
export function createCommunicationEventContribution(version: string): CoreEventContribution {
  return { coreId: "multimodal", implementationVersion: version, events: Object.entries(communicationEvents).map(([type, value]) => ({
    type: communicationEventName(type as CommunicationEvent["type"]), version: 1, objectType: value.kind, title: value.title, ordering: "unordered",
    readPermissions: [{ resource: "messages", action: "read" }], fields: [
      { id: "recordId", type: "text", maxLength: 36, required: true, nullable: false }, { id: "revision", type: "number", required: true, nullable: false },
      { id: "state", type: "text", maxLength: 40, required: true, nullable: false }, { id: "enterpriseId", type: "text", maxLength: 36, required: true, nullable: true },
      { id: "requesterUserId", type: "text", maxLength: 191, required: true, nullable: true },
      ...["actorEnterpriseId", "supplierEnterpriseId", "orderId"].map(id => ({ id, type: "text" as const, maxLength: 36, required: true, nullable: true })),
      ...(value.kind === "waybill" ? [{ id: "operatorEnterpriseId", type: "text" as const, maxLength: 36, required: true, nullable: false }] : [])
    ] })) };
}
export function communicationEnvelope(input: CommunicationEvent, version: string): CoreEventEnvelope {
  const value = CommunicationEvent.parse(input), definition = communicationEvents[value.type];
  if (value.record.kind !== definition.kind) throw new Error("通知类型与原业务对象不符");
  const plan = value.record.kind === "plan" || value.record.kind === "commission";
  const waybill = value.record.kind === "waybill", booking = value.record.kind === "booking";
  if (waybill ? !value.enterpriseId || !value.orderId || !value.operatorEnterpriseId || value.actorEnterpriseId !== value.operatorEnterpriseId || value.requesterUserId !== null || value.supplierEnterpriseId !== undefined
    : plan ? !value.enterpriseId || !value.orderId || !value.actorEnterpriseId || value.supplierEnterpriseId === undefined || value.requesterUserId !== null || value.operatorEnterpriseId !== undefined
    : value.requesterUserId === null || value.orderId !== undefined || value.actorEnterpriseId !== undefined || value.supplierEnterpriseId !== undefined || value.operatorEnterpriseId !== undefined || booking && !value.enterpriseId)
    throw new Error("通知缺少原业务参与主体或带入了其他领域身份");
  // 原事件重放保留原键和原字段；新增运输事件可在一份整趟收据中对应多个业务对象。
  const id = `multimodal:${createHash("sha256").update(communicationEventIdentity(value)).digest("hex")}`;
  return { format: CORE_EVENT_FORMAT, id, tenantId: value.tenantId, coreId: "multimodal", coreVersion: version,
    type: communicationEventName(value.type), version: 1, object: { coreId: "multimodal", tenantId: value.tenantId, objectType: value.record.kind,
      objectId: value.record.id, revision: String(value.record.revision), sequence: null }, occurredAt: value.occurredAt,
    rootEventId: id, causeEventId: null, depth: 0, payload: { recordId: value.record.id, revision: value.record.revision, state: value.record.state,
      enterpriseId: value.enterpriseId, requesterUserId: value.requesterUserId, actorEnterpriseId: value.actorEnterpriseId ?? null,
      supplierEnterpriseId: value.supplierEnterpriseId ?? null, orderId: value.orderId ?? null,
      ...(waybill ? { operatorEnterpriseId: value.operatorEnterpriseId! } : {}) } };
}
