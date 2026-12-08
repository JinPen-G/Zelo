/** 接回节点的首段交出依据；接受委托只授运输资格，保管量仍须原双边交接。 */
import { add, compare, decimal, exact } from "../billing/decimal";
import { planConflict } from "../transport-plans/rules";
import { reversePositionCustody } from "../transport-plans/contract-reverse-custody";
import { isReverseHandoverExecution, type HandoverExecutionReference } from "./execution-contracts";
import type { ProjectExecutionStage } from "../transport-plans/project-execution-scope";
import type { HandoversWorkflow } from "./context";
import type { HandoversContext } from "./ports";
import type { PickupHandover } from "./contracts";

export async function pickupHandoverScopeIn(workflow: HandoversWorkflow, context: HandoversContext, reference: HandoverExecutionReference,
  stage: ProjectExecutionStage = "read") {
  if (!isReverseHandoverExecution(reference)) planConflict("正向项目节点交接须沿原项目交出办理");
  const commission = reference.commission ? await context.store.transportPlans.get("commission", reference.commission.id) : undefined;
  if (!commission?.supplierEnterpriseId || commission.supplierEnterpriseId === commission.enterpriseId) planConflict("接回节点交出须有首段入驻承运企业的原已接受委托");
  const cargo = workflow.reverses().reverseExecution, receiver = await cargo.scopeIn(context, commission.supplierEnterpriseId, reference, stage),
    { commission: _commission, ...sourceReference } = reference,
    source = await cargo.scopeIn(context, receiver.order.enterpriseId, sourceReference, stage), party = await context.store.find(commission.supplierEnterpriseId);
  if (source.flow.sources.length || source.plan.continuation?.roots.some(root => root.flowId === source.flow.id)
    || source.segment.from.id !== source.plan.source.pickupNode.id || source.segment.from.version !== source.plan.source.pickupNode.version
    || !party || party.tenantId !== source.order.tenantId)
    planConflict("本入口只交出原接回节点尚未进入运输段的首段货物；后继中转保管沿原交接接续");
  return { cargo, source, receiver, receiverLegalName: party.legalName };
}
export type PickupHandoverScope = Awaited<ReturnType<typeof pickupHandoverScopeIn>>;
export async function assertPickupHandoverReadIn(workflow: HandoversWorkflow, context: HandoversContext, value: PickupHandover, stage: ProjectExecutionStage = "read") {
  const scope = await pickupHandoverScopeIn(workflow, context, value.receiverExecution, stage);
  if (value.enterpriseId !== scope.source.order.enterpriseId || value.operatorEnterpriseId !== value.enterpriseId || value.orderId !== scope.source.order.id
    || value.receiverEnterpriseId !== scope.receiver.executorEnterpriseId || value.node.id !== scope.source.segment.from.id
    || value.node.version !== scope.source.segment.from.version) planConflict("原接回节点交接与实际合同、节点或接受委托不符");
  return scope;
}
export async function pickupSourcePositionsIn(context: HandoversContext, scope: PickupHandoverScope) {
  const facts = await scope.cargo.factsIn(context, scope.source), lineage = await scope.cargo.lineageIn(context, scope.source, facts);
  return { ...facts, positions: facts.positions.filter(position => {
    const original = lineage.get(position.id), custody = reversePositionCustody(position);
    return scope.cargo.belongs(scope.source, position) && position.location.kind === "node"
      && position.location.node.id === scope.source.segment.from.id && position.location.node.version === scope.source.segment.from.version
      && original && original.receiverFlowId === null && original.sources.size === 1 && original.sources.has(null)
      && custody.enterpriseId === scope.source.order.enterpriseId && !custody.receivingCommissionId;
  }) };
}
/** 同一原委托和批次合并待交、实收；租户写事务串行，分散位置也不能重复承诺同份量。 */
export async function assertPickupHandoverCapacityIn(context: HandoversContext, scope: PickupHandoverScope, value: PickupHandover, accepted?: PickupHandover["accepted"]) {
  if (!isReverseHandoverExecution(value.receiverExecution)) planConflict("正向节点交接须沿项目数量核对");
  const reference = value.receiverExecution;
  const facts = await scope.cargo.factsIn(context, scope.source), flowTotals = new Map<string, ReturnType<typeof decimal>>(), commissionTotals = new Map<string, ReturnType<typeof decimal>>();
  const count = (record: PickupHandover, lines: readonly { positionId: string; quantity: string }[]) => {
    for (const line of lines) {
      const position = facts.positions.find(row => row.id === line.positionId);
      if (!position || !scope.cargo.belongs(scope.source, position)) planConflict("原节点交接缺少同合同准确货物来源");
      const key = position.lineId + ":" + position.unit;
      flowTotals.set(key, add(flowTotals.get(key) ?? exact(0n), decimal(line.quantity)));
      if (isReverseHandoverExecution(record.receiverExecution) && record.receiverExecution.commission?.id === reference.commission?.id)
        commissionTotals.set(key, add(commissionTotals.get(key) ?? exact(0n), decimal(line.quantity)));
    }
  };
  for (const other of await context.store.handovers.records(value.orderId, "pickup_handover")) {
    if (!isReverseHandoverExecution(other.receiverExecution) || other.id === value.id || other.receiverExecution.pickupId !== reference.pickupId
      || other.receiverExecution.sourceHash !== reference.sourceHash || other.receiverExecution.flowId !== reference.flowId) continue;
    if (other.state === "submitted") count(other, other.lines);
    else if (["confirmed", "correction_requested"].includes(other.state)) count(other, other.accepted.map(line => ({ positionId: line.positionId, quantity: line.acceptedQuantity })));
  }
  count(value, accepted ? accepted.map(line => ({ positionId: line.positionId, quantity: line.acceptedQuantity })) : value.lines);
  for (const reservation of facts.reservations) {
    if (reservation.state === "released" || reservation.reverseExecution?.pickupId !== reference.pickupId
      || reservation.reverseExecution.flowId !== reference.flowId || reservation.reverseExecution.commission) continue;
    const key = reservation.lineId + ":" + reservation.unit;
    flowTotals.set(key, add(flowTotals.get(key) ?? exact(0n), decimal(reservation.quantity)));
  }
  for (const [totals, cargo] of [[flowTotals, scope.receiver.flow.cargo], [commissionTotals, scope.receiver.commission!.cargo]] as const)
    for (const [key, total] of totals) {
      const line = cargo.find(row => row.lineId + ":" + row.unit === key);
      if (!line || compare(total, decimal(line.quantity)) > 0) planConflict("首段累计待交和实收超过原确认批次或本份接受委托");
    }
}
