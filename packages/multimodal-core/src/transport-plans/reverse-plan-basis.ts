/** 同Native核原逆向计划及确认收据；只提供历史事实，不授企业读取权、委托权或货物执行权。 */
import { createHash } from "node:crypto";
import { ConfirmTransportPlan, ReversePlanSourceSchema, ReverseTransportPlanSchema } from "./contracts";
import { ReverseExecutionReference } from "./reverse-execution-contracts";
import type { PlansContext } from "./ports";
import { planConflict } from "./rules";

export async function confirmedReversePlanIn(context: PlansContext, input: ReverseExecutionReference, currentRequired: boolean) {
  const reference = ReverseExecutionReference.parse(input);
  if (context.principal.tenantId !== context.access.tenantId || context.principal.subjectId !== context.access.userId)
    planConflict("逆向原计划依据须沿调用者同一身份及租户");
  const repository = context.store.transportPlans, current = await repository.get("reverse_plan", reference.planId),
    saved = await repository.version("reverse_plan", reference.planId, reference.confirmedRevision);
  if (!current || !saved) planConflict("逆向运单缺少原计划及准确确认历史");
  const plan = ReverseTransportPlanSchema.parse(current), confirmed = ReverseTransportPlanSchema.parse(saved);
  if (plan.tenantId !== context.access.tenantId || plan.orderId !== reference.orderId
    || !["confirmed", "superseded"].includes(plan.state) || currentRequired && plan.state !== "confirmed"
    || plan.version !== reference.planVersion || plan.confirmedOperationId !== reference.confirmationOperationId
    || confirmed.state !== "confirmed" || confirmed.id !== plan.id || confirmed.tenantId !== plan.tenantId || confirmed.enterpriseId !== plan.enterpriseId
    || confirmed.orderId !== plan.orderId || confirmed.version !== plan.version || confirmed.revision !== reference.confirmedRevision
    || confirmed.confirmedOperationId !== reference.confirmationOperationId || !confirmed.confirmedAt || !confirmed.confirmedBy || !confirmed.confirmationEvidence
    || JSON.stringify(confirmed.source) !== JSON.stringify(plan.source) || JSON.stringify(confirmed.segments) !== JSON.stringify(plan.segments)
    || JSON.stringify(confirmed.flows) !== JSON.stringify(plan.flows) || plan.source.projectId !== reference.projectId
    || plan.source.pickupId !== reference.pickupId || plan.source.sourceHash !== reference.sourceHash)
    planConflict("逆向执行引用与原责任企业、接回来源或确认版本不符");
  const original = await repository.operation(reference.confirmationOperationId), command = ConfirmTransportPlan.parse({ operationId: reference.confirmationOperationId,
    expectedRevision: reference.confirmedRevision - 1, evidence: confirmed.confirmationEvidence });
  const fingerprint = createHash("sha256").update(JSON.stringify([plan.tenantId, confirmed.confirmedBy, "operator", plan.enterpriseId,
    "plans:confirm", "confirm_reverse_plan", plan.id, command])).digest("hex");
  if (original.status !== "recorded" || original.receipt.action !== "confirm_reverse_plan" || original.receipt.operationId !== reference.confirmationOperationId
    || original.receipt.tenantId !== plan.tenantId || original.receipt.enterpriseId !== plan.enterpriseId || original.receipt.orderId !== plan.orderId
    || original.receipt.actorId !== confirmed.confirmedBy || original.receipt.fingerprint !== fingerprint
    || original.receipt.records[0]?.kind !== "reverse_plan" || original.receipt.records[0].id !== plan.id
    || original.receipt.records[0].revision !== confirmed.revision || original.receipt.records[0].state !== "confirmed")
    planConflict("逆向运单缺少同次计划确认唯一收据，草稿不能代替承运依据");
  const { sourceHash, ...source } = plan.source;
  if (createHash("sha256").update(JSON.stringify(ReversePlanSourceSchema.omit({ sourceHash: true }).parse(source))).digest("hex") !== sourceHash)
    planConflict("原逆向计划接回来源摘要不符");
  const flow = plan.flows.find(flow => flow.id === reference.flowId), segment = plan.segments.find(segment => segment.id === flow?.segmentId);
  if (!flow || !segment) planConflict("逆向执行批次不属于原确认路径");
  return { reference, plan, confirmedPlan: confirmed, flow, segment };
}
