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
export function createCommunicationEventContribution(version: string): CoreEventContribution {
  return { coreId: "multimodal", implementationVersion: version, events: Object.entries(communicationEvents).map(([type, value]) => ({
    type: communicationEventName(type as CommunicationEvent["type"]), version: 1, objectType: value.kind, title: value.title, ordering: "unordered",
    readPermissions: [{ resource: "messages", action: "read" }], fields: [
      { id: "recordId", type: "text", maxLength: 36, required: true, nullable: false }, { id: "revision", type: "number", required: true, nullable: false },
      { id: "state", type: "text", maxLength: 40, required: true, nullable: false }, { id: "enterpriseId", type: "text", maxLength: 36, required: true, nullable: true },
      { id: "requesterUserId", type: "text", maxLength: 191, required: true, nullable: true },
      ...["actorEnterpriseId", "supplierEnterpriseId", "orderId"].map(id => ({ id, type: "text" as const, maxLength: 36, required: true, nullable: true }))
    ] })) };
}
export function communicationEnvelope(input: CommunicationEvent, version: string): CoreEventEnvelope {
  const value = CommunicationEvent.parse(input), definition = communicationEvents[value.type];
  if (value.record.kind !== definition.kind) throw new Error("通知类型与原业务对象不符");
  const plan = value.record.kind === "plan" || value.record.kind === "commission";
  if (plan ? !value.enterpriseId || !value.orderId || !value.actorEnterpriseId || value.supplierEnterpriseId === undefined || value.requesterUserId !== null
    : value.requesterUserId === null || value.orderId !== undefined || value.actorEnterpriseId !== undefined || value.supplierEnterpriseId !== undefined)
    throw new Error("通知缺少原业务参与主体或带入了其他领域身份");
  const id = `multimodal:${createHash("sha256").update(JSON.stringify([value.tenantId, value.operationId, value.type])).digest("hex")}`;
  return { format: CORE_EVENT_FORMAT, id, tenantId: value.tenantId, coreId: "multimodal", coreVersion: version,
    type: communicationEventName(value.type), version: 1, object: { coreId: "multimodal", tenantId: value.tenantId, objectType: value.record.kind,
      objectId: value.record.id, revision: String(value.record.revision), sequence: null }, occurredAt: value.occurredAt,
    rootEventId: id, causeEventId: null, depth: 0, payload: { recordId: value.record.id, revision: value.record.revision, state: value.record.state,
      enterpriseId: value.enterpriseId, requesterUserId: value.requesterUserId, actorEnterpriseId: value.actorEnterpriseId ?? null,
      supplierEnterpriseId: value.supplierEnterpriseId ?? null, orderId: value.orderId ?? null } };
}
