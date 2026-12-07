/** MM09原收据/历史版本确认消息；当前人类读权与收件候选沿原合同及成员，不发正文、指纹或另建队列。 */
import { CoreEventEnvelopeSchema, type CoreEventEnvelope } from "@rental-os/core-contracts/events";
import { requestFingerprint } from "@rental-os/platform-contracts/request-fingerprint";
import { MultimodalError } from "./contracts";
import { Id, PlatformId } from "./enterprise-contracts";
import { CommunicationEvent, ExceptionCommunicationEventType, ExceptionCommunicationRecordKind, type CommunicationAudience } from "./communications/contracts";
import { communicationEnvelope, communicationEvents, communicationEventType } from "./communications/events";
import type { CommunicationContext } from "./communications/ports";
import { ExceptionRecordSchema, ExceptionsReceiptSchema, type ExceptionRecord, type ExceptionsReceipt } from "./exceptions/contracts";
import type { ExceptionEvent, ExceptionsAccess, ExceptionsContext, ExceptionsStore, StoredExceptionsReceipt } from "./exceptions/ports";
import type { MultimodalExceptionsService } from "./exceptions/service";

const recordKinds = { exception_delivery: "delivery", exception_incident: "incident", exception_disposition: "disposition",
  exception_change_request: "change_request", exception_policy: "policy", exception_claim: "claim", exception_emergency: "emergency" } as const satisfies Record<ExceptionCommunicationRecordKind, ExceptionEvent["record"]["kind"]>;
const denied = (): never => { throw new MultimodalError("denied", "当前原签收或异常关系不能读取此业务消息"); };
export function isExceptionEventKind(kind: string) { return ExceptionCommunicationRecordKind.safeParse(kind.replaceAll("-", "_")).success; }
function domainKind(kind: string) { return recordKinds[ExceptionCommunicationRecordKind.parse(kind.replaceAll("-", "_"))]; }
function kindForType(type: ExceptionEvent["type"]) { return domainKind(communicationEvents[ExceptionCommunicationEventType.parse(type)].kind); }

/** 原事件只携带来源已给出的主体/引用；operator不从actor或订单猜出，纸签状态不改成最终签收。 */
export function exceptionCommunicationEvent(input: ExceptionEvent): CommunicationEvent {
  const type = ExceptionCommunicationEventType.parse(input.type);
  if (input.record.kind !== kindForType(type)) throw new Error("签收异常事件与原对象类型不符");
  return CommunicationEvent.parse({ tenantId: input.tenantId, enterpriseId: input.enterpriseId, actorEnterpriseId: input.actorEnterpriseId,
    requesterUserId: input.requesterUserId, orderId: input.orderId, ...(input.projectId === undefined ? {} : { projectId: input.projectId }),
    operationId: input.operationId, type, record: { ...input.record, kind: communicationEvents[type].kind },
    evidence: "原签收异常操作及准确版本", occurredAt: input.occurredAt });
}
function checkedStore(store: ExceptionsStore) {
  if (!store?.exceptions || typeof store.exceptions.get !== "function" || typeof store.exceptions.version !== "function"
    || typeof store.exceptions.operation !== "function" || !store.orders || !store.waybills || typeof store.members !== "function")
    throw new Error("原签收异常消息的同Native仓储接点未安装");
  return store;
}
async function currentRecord(store: ExceptionsStore, input: CoreEventEnvelope): Promise<ExceptionRecord> {
  const event = CoreEventEnvelopeSchema.parse(input), type = communicationEventType(event.type);
  if (!isExceptionEventKind(event.object.objectType) || !type || !ExceptionCommunicationEventType.safeParse(type).success
    || communicationEvents[type].kind.replaceAll("_", "-") !== event.object.objectType || event.version !== 1 || event.coreId !== "multimodal"
    || event.object.coreId !== "multimodal" || event.object.tenantId !== event.tenantId
    || event.payload.recordId !== event.object.objectId || String(event.payload.revision) !== event.object.revision) return denied();
  const kind = domainKind(event.object.objectType), value = await checkedStore(store).exceptions.get(kind, event.object.objectId);
  if (!value) return denied();
  const record = ExceptionRecordSchema.parse({ kind, value });
  if (record.value.id !== event.object.objectId || record.value.tenantId !== event.tenantId || record.value.enterpriseId !== event.payload.enterpriseId
    || record.value.orderId !== event.payload.orderId || record.value.customerUserId !== event.payload.requesterUserId
    || (record.value.projectId ?? null) !== event.payload.projectId) return denied();
  return record;
}
function currentContext(context: CommunicationContext): ExceptionsContext {
  // 仅改变原仓储/访问对象的窄视图；主体及Native仍由原宿主供给，字段缺失拒绝，不填默认权限。
  const store = checkedStore(context.store as CommunicationContext["store"] & ExceptionsStore), access = context.access as CommunicationContext["access"] & ExceptionsAccess;
  if (context.principal.tenantId !== access.tenantId || context.principal.subjectId !== access.userId
    || !["operator", "client"].includes(context.principal.audience) || !Array.isArray(access.orderPermissions)
    || !Array.isArray(access.exceptionPermissions)) return denied();
  return { store, access, principal: context.principal };
}
export function createExceptionCommunicationSource(service: () => MultimodalExceptionsService) {
  return async (context: CommunicationContext, event: CoreEventEnvelope) => {
    const originalStore = context.store, originalAccess = context.access;
    const current = currentContext(context), { principal, access, store } = current, original = service();
    if (event.tenantId !== access.tenantId) return denied();
    const record = await currentRecord(store, event);
    const assertCurrent = () => {
      if (context.principal !== principal || context.access !== originalAccess || context.store !== originalStore || current.access !== access || current.store !== store || service() !== original
        || principal.tenantId !== event.tenantId || access.tenantId !== event.tenantId || principal.subjectId !== access.userId) denied();
    };
    assertCurrent();
    if (principal.audience === "client") { await original.assertReadIn(current, record); assertCurrent(); return; }
    for (const enterpriseId of new Set([record.value.enterpriseId, record.value.operatorEnterpriseId])) {
      try { await original.assertReadIn(current, record, enterpriseId); assertCurrent(); return; }
      catch (error) { if (!(error instanceof MultimodalError && ["denied", "not_found"].includes(error.code))) throw error; }
    }
    denied();
  };
}
const actionTypes: Partial<Record<ExceptionsReceipt["action"], ExceptionEvent["type"]>> = {
  offer_delivery: "delivery_offered", record_delivery_proxy: "delivery_proxy_recorded", confirm_delivery: "delivery_confirmed", cancel_delivery: "delivery_cancelled",
  report_incident: "incident_reported", submit_incident_draft: "incident_reported", resolve_incident: "incident_resolved",
  propose_disposition: "disposition_proposed", withdraw_disposition: "disposition_withdrawn", decide_disposition: "disposition_decided",
  execute_disposition: "disposition_executed", confirm_origin_return: "disposition_executed",
  submit_change_request: "change_submitted", withdraw_change_request: "change_withdrawn", respond_change_request: "change_responded",
  offer_change_agreement: "change_agreement_offered", decide_change_agreement: "change_agreement_decided",
  apply_change_contract: "change_contract_applied", apply_change_commissions: "change_commissions_applied",
  verify_policy: "policy_documented", cancel_policy: "policy_cancelled", submit_claim: "claim_submitted", offer_claim: "claim_offered", decide_claim: "claim_decided",
  withdraw_claim: "claim_closed", reject_claim: "claim_closed", record_emergency: "emergency_recorded", decide_emergency: "emergency_decided", close_emergency: "emergency_closed"
};
const states: Record<ExceptionEvent["type"], readonly string[]> = {
  delivery_offered: ["offered"], delivery_proxy_recorded: ["proxy_pending_verify"], delivery_proxy_disputed: ["proxy_disputed"], delivery_confirmed: ["confirmed"], delivery_cancelled: ["cancelled"],
  incident_reported: ["open"], incident_resolved: ["resolved"], disposition_proposed: ["proposed"], disposition_withdrawn: ["withdrawn"], disposition_decided: ["accepted", "rejected"], disposition_executed: ["executed"],
  change_submitted: ["submitted"], change_withdrawn: ["withdrawn"], change_responded: ["reviewing", "rejected"], change_agreement_offered: ["agreement_offered"],
  change_agreement_decided: ["agreement_accepted", "rejected"], change_contract_applied: ["agreement_accepted"], change_commissions_applied: ["agreement_accepted"],
  policy_documented: ["documented"], policy_cancelled: ["cancelled"], claim_submitted: ["submitted"], claim_offered: ["offered"], claim_decided: ["confirmed", "rejected"], claim_closed: ["withdrawn", "rejected"],
  emergency_recorded: ["pending_confirmation"], emergency_decided: ["confirmed", "disputed"], emergency_closed: ["closed"]
};
function receiptType(receipt: StoredExceptionsReceipt, record: ExceptionRecord): ExceptionEvent["type"] {
  const type = receipt.action === "verify_delivery_proxy" && record.kind === "delivery"
    ? record.value.state === "confirmed" ? "delivery_confirmed" : record.value.state === "proxy_disputed" ? "delivery_proxy_disputed" : undefined
    : actionTypes[receipt.action];
  if (!type || kindForType(type) !== record.kind || !states[type].includes(record.value.state)) throw new Error("异常通知的原动作、对象或状态不符");
  if (record.kind === "delivery") {
    const value = record.value;
    if (["delivery_offered", "delivery_proxy_recorded", "delivery_proxy_disputed", "delivery_cancelled"].includes(type)
      && (value.signature || value.movementId || value.actual.length || value.deliveredPositionIds.length || value.incidentIds.length))
      throw new Error("原未确认或纸签待核记录不能包含最终交付结果");
    if (type === "delivery_proxy_recorded" && (!value.proxy || value.proxy.recordedOperationId !== receipt.operationId
      || value.proxy.recordedBy !== receipt.actorId || value.proxy.recordedEnterpriseId !== receipt.actorEnterpriseId || value.proxy.verification))
      throw new Error("纸签代录原号或录入主体不符");
    if (receipt.action === "verify_delivery_proxy") {
      const verification = value.proxy?.verification;
      if (!verification || verification.by !== receipt.actorId || verification.enterpriseId !== receipt.actorEnterpriseId
        || verification.decision !== (type === "delivery_confirmed" ? "verify" : "dispute") || verification.sourceRevision + 1 !== value.revision
        || (receipt.actorEnterpriseId === null ? verification.method !== "customer_platform" : verification.method !== "upstream_enterprise"))
        throw new Error("纸签核验的原主体、来源版本或决定不符");
      if (type === "delivery_confirmed" && (!verification.document || !value.signature || value.signature.method !== "external_receipt"
        || verification.authorityId !== value.signature.authorityId || verification.authorityRevision !== value.signature.authorityRevision))
        throw new Error("最终纸签确认缺少原文件及准确收货授权");
    }
    if (receipt.action === "confirm_delivery" && (receipt.actorEnterpriseId !== null || value.signature?.method !== "customer_platform"
      || value.signature.signerUserId !== receipt.actorId)) throw new Error("平台签收须来自原本人签署");
  }
  if (record.kind === "change_request" && type === "change_withdrawn" && !record.value.submittedAt)
    throw new Error("未提交草稿没有对外变更撤回事件");
  if (["claim", "emergency"].includes(record.kind) && (!receipt.incidentId || !("incidentId" in record.value) || receipt.incidentId !== record.value.incidentId))
    throw new Error("原索赔或保全收据的异常来源不符");
  return type;
}
export function createExceptionEventSource<Tx>(input: { version: string; repository(tx: Tx, tenantId: string): ExceptionsStore }) {
  return {
    async confirm(tx: Tx, inputEvent: CoreEventEnvelope, reference: string) {
      const event = CoreEventEnvelopeSchema.parse(inputEvent);
      if (event.coreId !== "multimodal" || event.object.coreId !== "multimodal" || event.object.tenantId !== event.tenantId || event.version !== 1)
        throw new Error("异常通知不是原Core同租户登记事件");
      const store = checkedStore(input.repository(tx, event.tenantId));
      const original = await store.exceptions.operation(Id.parse(reference));
      if (original.status !== "recorded") throw new Error("签收异常通知缺少原独立操作收据");
      const { actorId, fingerprint, ...body } = original.receipt, receipt = ExceptionsReceiptSchema.parse(body), target = receipt.records[0];
      PlatformId.parse(actorId);
      if (!/^[a-f0-9]{64}$/.test(fingerprint) || receipt.operationId !== reference || receipt.tenantId !== event.tenantId
        || !isExceptionEventKind(event.object.objectType) || domainKind(event.object.objectType) !== target.kind
        || event.object.objectId !== target.id || event.object.revision !== String(target.revision)
        || event.payload.revision !== target.revision || event.payload.state !== target.state
        || receipt.records.filter(value => value.kind === target.kind && value.id === target.id && value.revision === target.revision).length !== 1)
        throw new Error("异常事件须来自原收据第一对象及准确版本，不能把签收差异拆成另一个确认");
      const saved = await store.exceptions.version(target.kind, target.id, target.revision);
      if (!saved) throw new Error("签收异常通知缺少准确历史版本");
      const record = ExceptionRecordSchema.parse({ kind: target.kind, value: saved }), value = record.value;
      if (value.id !== target.id || value.revision !== target.revision || value.tenantId !== receipt.tenantId || value.enterpriseId !== receipt.enterpriseId
        || value.orderId !== receipt.orderId || value.customerUserId !== receipt.requesterUserId || value.state !== target.state || value.updatedBy !== actorId
        || (receipt.actorEnterpriseId === null ? actorId !== receipt.requesterUserId : ![value.enterpriseId, value.operatorEnterpriseId].includes(receipt.actorEnterpriseId)))
        throw new Error("签收异常原版本的主体、合同、办理人或状态不符");
      const type = receiptType({ ...receipt, actorId, fingerprint }, record);
      const reconstructed = exceptionCommunicationEvent({ tenantId: receipt.tenantId, enterpriseId: receipt.enterpriseId, actorEnterpriseId: receipt.actorEnterpriseId,
        requesterUserId: receipt.requesterUserId, orderId: receipt.orderId, ...(value.projectId === undefined ? {} : { projectId: value.projectId }), operationId: reference,
        type, record: target, occurredAt: value.updatedAt, evidence: "原签收异常操作及准确版本" });
      if (requestFingerprint(communicationEnvelope(reconstructed, input.version)) !== requestFingerprint(event))
        throw new Error("签收异常信封与原独立收据和历史版本不一致");
    },
    async recipients(tx: Tx, event: CoreEventEnvelope): Promise<Array<{ userId: string; audience: CommunicationAudience }>> {
      const store = checkedStore(input.repository(tx, event.tenantId)), record = await currentRecord(store, event), value = record.value;
      const order = await store.orders.get("order", value.orderId);
      if (!order || order.tenantId !== event.tenantId || order.enterpriseId !== value.enterpriseId || order.customerUserId !== value.customerUserId)
        throw new Error("异常通知的当前合同关系不符");
      const clients = !(record.kind === "claim" && record.value.direction === "supplier_recovery")
        && !(record.kind === "change_request" && record.value.requesterEnterpriseId && record.value.requesterEnterpriseId !== value.enterpriseId);
      const candidates: Array<{ userId: string; audience: CommunicationAudience }> = clients ? [{ userId: value.customerUserId, audience: "client" }] : [];
      const enterprises = new Set([value.enterpriseId]);
      const waybillId = "waybillId" in value ? value.waybillId : record.kind === "change_request" ? record.value.proposal.waybillId : null;
      if (["delivery", "incident", "emergency", "change_request"].includes(record.kind) && waybillId && value.operatorEnterpriseId !== value.enterpriseId) {
        const waybill = await store.waybills.get("waybill", waybillId);
        if (!waybill || waybill.tenantId !== event.tenantId || waybill.enterpriseId !== value.enterpriseId || waybill.orderId !== value.orderId
          || waybill.operatorEnterpriseId !== value.operatorEnterpriseId) throw new Error("异常通知缺少当前原受托运单关系");
        if (record.kind !== "change_request" || record.value.requesterEnterpriseId === value.operatorEnterpriseId) enterprises.add(value.operatorEnterpriseId);
      }
      for (const enterpriseId of enterprises) for (const member of await store.members(enterpriseId))
        if (member.active && ["administrator", "business", "dispatch", "operations"].includes(member.role)) candidates.push({ userId: member.userId, audience: "operator" });
      // 只交当前关系候选；原平台还会取得真实operator/client主体、复核本源读权和原订阅再写收件。
      return [...new Map(candidates.map(value => [JSON.stringify([value.userId, value.audience]), value])).values()];
    }
  };
}
