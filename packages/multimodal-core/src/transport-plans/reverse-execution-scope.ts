/** 原运单/交接先核当前权限，本模块在同一事务核逆向来源、真实确认及原合同；历史观察不重做或要求历史确认人重新授权。 */
import { createHash } from "node:crypto";
import type { Order } from "../orders/contracts";
import type { TransportProject } from "../orders/project-contracts";
import { ConfirmTransportPlan, ReversePlanSourceSchema, ReverseTransportPlanSchema, type PlanFlow, type PlanSegment, type ReverseTransportPlan } from "./contracts";
import { planDenied } from "./context";
import type { PlansContext } from "./ports";
import type { ProjectExecutionStage } from "./project-execution-scope";
import { ReverseExecutionReference } from "./reverse-execution-contracts";
import type { ReverseTransportPlans } from "./reverse-plans";
import { planConflict } from "./rules";

export interface ReverseExecutionScope {
  order: Order; project: TransportProject | null; plan: ReverseTransportPlan; confirmedPlan: ReverseTransportPlan;
  flow: PlanFlow; segment: PlanSegment; executorEnterpriseId: string; reference: ReverseExecutionReference;
}
export function reverseExecutionReference(plan: ReverseTransportPlan, flowId: string): ReverseExecutionReference {
  if (plan.state !== "confirmed" || !plan.confirmedOperationId) planConflict("逆向运单须引用原已确认计划及其唯一操作号");
  return ReverseExecutionReference.parse({ kind: "reverse", orderId: plan.orderId, projectId: plan.source.projectId, planId: plan.id,
    planVersion: plan.version, confirmedRevision: plan.revision, confirmationOperationId: plan.confirmedOperationId,
    flowId, pickupId: plan.source.pickupId, sourceHash: plan.source.sourceHash });
}
export async function reverseExecutionScopeIn(plans: ReverseTransportPlans, context: PlansContext, executorEnterpriseId: string,
  input: ReverseExecutionReference, stage: ProjectExecutionStage): Promise<ReverseExecutionScope> {
  const reference = ReverseExecutionReference.parse(input), historical = ["read", "progress", "release"].includes(stage);
  if (context.principal.tenantId !== context.access.tenantId || context.principal.subjectId !== context.access.userId
    || stage !== "read" && (context.principal.audience !== "operator" || context.access.supervisionRead))
    planDenied("逆向执行须沿当前原身份，监管或客户读取不授运输执行权");
  if (stage !== "read" && reference.projectId) await context.store.orders.lockProject(reference.projectId);
  const repository = context.store.transportPlans, current = await repository.get("reverse_plan", reference.planId),
    saved = await repository.version("reverse_plan", reference.planId, reference.confirmedRevision);
  if (!current || !saved) planConflict("逆向运单缺少原计划及准确确认历史");
  const plan = ReverseTransportPlanSchema.parse(current), confirmed = ReverseTransportPlanSchema.parse(saved);
  if (plan.tenantId !== context.access.tenantId || plan.enterpriseId !== executorEnterpriseId || plan.orderId !== reference.orderId
    || !["confirmed", "superseded"].includes(plan.state) || !historical && plan.state !== "confirmed"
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
  const sourceReader = plans.workflow.dependencies.reverseTransport;
  if (!sourceReader) planConflict("原实际接回来源参加者尚未接通");
  const source = ReversePlanSourceSchema.parse(await sourceReader.sourceIn(context, reference.pickupId)), { sourceHash, ...facts } = source;
  if (createHash("sha256").update(JSON.stringify(ReversePlanSourceSchema.omit({ sourceHash: true }).parse(facts))).digest("hex") !== sourceHash
    || JSON.stringify(source) !== JSON.stringify(plan.source)) planConflict("原实际接回、客户决定或历史分配与本次逆向执行不符");
  const order = await plans.originalContractIn(context, source), project = reference.projectId ? await context.store.orders.project(reference.projectId) : null;
  if (reference.projectId && (!project || project.tenantId !== plan.tenantId || project.requesterUserId !== order.customerUserId
    || !project.contractIds.includes(order.id))) planConflict("逆向货物缺少原项目及本合同责任范围");
  const flow = plan.flows.find(flow => flow.id === reference.flowId), segment = plan.segments.find(segment => segment.id === flow?.segmentId);
  if (!flow || !segment) planConflict("逆向运单批次不属于原确认路径");
  if (!historical) {
    const carrier = await context.store.find(executorEnterpriseId);
    if (!carrier || carrier.tenantId !== plan.tenantId || carrier.state !== "active") planConflict("原逆向承运企业当前不能新增运输");
    await plans.assertRouteIn(context, source);
  }
  return { order, project: project ?? null, plan, confirmedPlan: confirmed, flow, segment, executorEnterpriseId, reference };
}
