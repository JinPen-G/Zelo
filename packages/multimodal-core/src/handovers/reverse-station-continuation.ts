/** 只匹配原已核执行范围与原实收存储的位置；调用者仍须核企业权限、库存、作业和唯一收据。 */
import type { ReverseExecutionScope } from "../transport-plans/reverse-execution-scope";
import type { StationStay } from "./station-contracts";
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
export function reverseStationLoadPositions(stay: StationStay, scope: ReverseExecutionScope): ReadonlySet<string> {
  const transfer = stay.reverseTransfer;
  if (!transfer || stay.projectTransfer || stay.tenantId !== scope.order.tenantId || stay.orderId !== scope.order.id
    || stay.operatorEnterpriseId !== scope.executorEnterpriseId || transfer.receiverEnterpriseId !== scope.executorEnterpriseId
    || transfer.receiver.orderId !== scope.order.id || transfer.receiver.projectId !== (scope.project?.id ?? null)
    || transfer.receiver.pickupId !== scope.reference.pickupId || transfer.receiver.sourceHash !== scope.reference.sourceHash
    || stay.node.id !== scope.segment.from.id || stay.node.version !== scope.segment.from.version) return new Set();
  if (same(transfer.receiver, scope.reference)) return new Set(stay.positionIds);
  const continuation = scope.custodyContinuation;
  if (!continuation || continuation.enterpriseId !== stay.operatorEnterpriseId || !transfer.receiver.commission
    || transfer.receiver.commission.id !== stay.receiverCommissionId) return new Set();
  // 新委托已经由原执行参加者核过双方方案、保管接受和原委托历史；这里只消费准确旧位置交集。
  return new Set(continuation.positions.filter(binding => stay.positionIds.includes(binding.positionId)
    && binding.node.id === stay.node.id && binding.node.version === stay.node.version
    && same(binding.originalCommission, transfer.receiver.commission)).map(binding => binding.positionId));
}
