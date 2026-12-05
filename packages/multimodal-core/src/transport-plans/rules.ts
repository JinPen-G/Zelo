/** 计划路径和货物量采用原精度工具；各货物行、单位分别守恒，不以跨段运量累计为新托运量。 */
import { MultimodalError } from "../contracts";
import { add, compare, decimal, exact, fixed, subtract, type Exact } from "../billing/decimal";
import type { Order } from "../orders/contracts";
import { CargoBalance, type CargoHold, type CargoLine, type CargoMeasurement, type CargoMovement, type CargoPosition, type CargoReservation, type TransportPlan } from "./contracts";

export function planConflict(message: string): never { throw new MultimodalError("state_conflict", message); }
export const quantity = (value: Exact) => {
  const text = fixed(value, 6, "down").replace(/\.?0+$/, "");
  if (compare(decimal(text || "0"), value) !== 0) planConflict("货物数量不能通过舍入改变，最多六位小数");
  if (compare(value, decimal("999999999999.999999")) > 0) planConflict("货物数量超出合同精度范围");
  return text || "0";
};
export const sumQuantity = <Value>(values: readonly Value[], field: (value: Value) => string) => values.reduce((sum, value) => add(sum, decimal(field(value))), exact(0n));
export function positive(value: string, unit?: string) {
  const amount = decimal(value);
  if (compare(amount, exact(0n)) <= 0 || unit && ["piece", "container", "vehicle"].includes(unit) && amount.numerator % amount.denominator !== 0n)
    planConflict("货物数量须为正数，件、箱、车数量须为整数");
  return amount;
}
export function assertCargoLines(order: Order, lines: readonly CargoLine[]) {
  if (order.kind !== "transport" || order.payload.kind !== "transport" || order.state !== "customer_confirmed" || !order.acceptedQuote) planConflict("仅已确认运输合同可组织运输，独立服务不生成计划或货物");
  if (!lines.length || new Set(lines.map(value => value.lineId)).size !== lines.length) planConflict("货物行不能为空或重复");
  for (const line of lines) {
    const source = order.allocations.find(value => value.lineId === line.lineId && value.unit === line.unit);
    positive(line.quantity, line.unit);
    if (!source || compare(decimal(line.quantity), decimal(source.quantity)) > 0) planConflict("货物行、单位或数量超出原有效合同");
  }
}
export function validatePlan(plan: TransportPlan, order: Order) {
  if (plan.tenantId !== order.tenantId || plan.enterpriseId !== order.enterpriseId || plan.orderId !== order.id || plan.quoteId !== order.quoteId || plan.quoteVersion !== order.quoteVersion)
    planConflict("运输计划须引用本企业原合同及接受报价版本");
  if (order.payload.kind !== "transport") planConflict("独立服务没有运输路径");
  if (new Set(plan.segments.map(value => value.id)).size !== plan.segments.length || new Set(plan.flows.map(value => value.id)).size !== plan.flows.length) planConflict("段或批次流编号不能重复");
  for (const segment of plan.segments) {
    if (segment.from.id === segment.to.id || Date.parse(segment.departureFrom) > Date.parse(segment.departureUntil) || Date.parse(segment.departureUntil) >= Date.parse(segment.arrivalUntil)) planConflict("运输段须有不同起讫节点和有效时限");
  }
  const flowMap = new Map(plan.flows.map(value => [value.id, value])), ancestors = new Map<string, Set<string>>(), visiting = new Set<string>();
  const visit = (id: string): Set<string> => {
    if (ancestors.has(id)) return ancestors.get(id)!;
    const flow = flowMap.get(id), segment = plan.segments.find(value => value.id === flow?.segmentId);
    if (!flow || !segment || visiting.has(id)) planConflict("批次流引用缺失或存在循环");
    visiting.add(id); assertCargoLines(order, flow!.cargo);
    if (new Set(flow!.sources.map(value => value.flowId)).size !== flow!.sources.length) planConflict("批次流来源不能重复");
    const nodes = new Set<string>([segment!.from.id]);
    for (const source of flow!.sources) {
      const parent = flowMap.get(source.flowId), parentSegment = plan.segments.find(value => value.id === parent?.segmentId);
      if (!parent || !parentSegment || parentSegment.to.id !== segment!.from.id || parentSegment.to.version !== segment!.from.version
        || Date.parse(parentSegment.arrivalUntil) > Date.parse(segment!.departureFrom)) planConflict("前后批次须沿相同节点版本和时间衔接");
      assertCargoLines(order, source.cargo);
      for (const line of source.cargo) if (!parent!.cargo.some(value => value.lineId === line.lineId && value.unit === line.unit)
        || !flow!.cargo.some(value => value.lineId === line.lineId && value.unit === line.unit)) planConflict("拆合来源不能增加前后批次之外的货物行");
      for (const node of visit(source.flowId)) nodes.add(node);
    }
    if (nodes.has(segment!.to.id)) planConflict("同一批次货物路径不得重复经过节点形成环");
    if (flow!.sources.length) for (const line of flow!.cargo) {
      const incoming = sumQuantity(flow!.sources.flatMap(value => value.cargo).filter(value => value.lineId === line.lineId), value => value.quantity);
      if (compare(incoming, decimal(line.quantity)) !== 0) planConflict("批次拆合输入须完整覆盖本批数量");
    }
    nodes.add(segment!.to.id); ancestors.set(id, nodes); visiting.delete(id); return nodes;
  };
  for (const flow of plan.flows) {
    visit(flow.id); const outgoing = plan.flows.flatMap(value => value.sources.filter(source => source.flowId === flow.id));
    if (outgoing.length) for (const line of flow.cargo) {
      const used = sumQuantity(outgoing.flatMap(value => value.cargo).filter(value => value.lineId === line.lineId), value => value.quantity);
      if (compare(used, decimal(line.quantity)) !== 0) planConflict("前序批次须完整且互不重叠地流向下游，不能超分配或丢失余量");
    }
    const segment = plan.segments.find(value => value.id === flow.segmentId)!;
    if (order.payload.kind === "transport" && (!flow.sources.length && Date.parse(segment.departureFrom) < Date.parse(order.payload.readyFrom)
      || !outgoing.length && Date.parse(segment.arrivalUntil) > Date.parse(order.acceptedQuote!.promisedArrivalAt!))) planConflict("计划时间改变原接受报价时限，须先完成原合同变更确认");
  }
  if (new Set(plan.flows.map(value => value.segmentId)).size !== plan.segments.length) planConflict("运输计划包含没有货物批次的孤立段");
  const roots = plan.flows.filter(value => !value.sources.length), leaves = plan.flows.filter(value => !plan.flows.some(candidate => candidate.sources.some(source => source.flowId === value.id)));
  for (const line of order.allocations) for (const edge of [roots, leaves]) {
    const total = sumQuantity(edge.flatMap(value => value.cargo).filter(value => value.lineId === line.lineId && value.unit === line.unit), value => value.quantity);
    if (compare(total, decimal(line.quantity)) !== 0) planConflict("首发和最终交付计划须分别等于原合同量，跨段运输不累计为新托运");
  }
}
export function segmentCargo(plan: TransportPlan, segmentId: string): CargoLine[] {
  const lines = plan.flows.filter(flow => flow.segmentId === segmentId).flatMap(flow => flow.cargo);
  return [...new Set(lines.map(value => value.lineId))].map(lineId => {
    const group = lines.filter(value => value.lineId === lineId); return { lineId, unit: group[0].unit as CargoLine["unit"], quantity: quantity(sumQuantity(group, value => value.quantity)) };
  });
}
export function validateMeasurement(value: CargoMeasurement, occurredAt: string, now: Date) {
  if (Date.parse(value.measuredAt) > now.getTime() || Date.parse(occurredAt) > now.getTime()) planConflict("实际接收和计量时间不能在未来");
  if (value.gross !== null && value.tare !== null) {
    if (compare(decimal(value.gross), decimal(value.tare)) < 0 || value.net === null || compare(subtract(decimal(value.gross), decimal(value.tare)), decimal(value.net)) !== 0) planConflict("毛重、皮重、净重不一致，不能覆盖原申报或计费量");
  }
  if (value.gross !== null && value.net !== null && compare(decimal(value.net), decimal(value.gross)) > 0) planConflict("净重不能超过原毛重");
}
export function positionAvailability(position: CargoPosition, reservations: readonly CargoReservation[], holds: readonly CargoHold[]) {
  const relatedReservations = reservations.filter(value => value.positionId === position.id && value.state === "reserved");
  const relatedHolds = holds.filter(value => value.positionId === position.id && value.state === "frozen");
  if ([...relatedReservations, ...relatedHolds].some(value => value.tenantId !== position.tenantId || value.orderId !== position.orderId || value.lineId !== position.lineId || value.unit !== position.unit)) planConflict("货物预留或冻结的原对象范围不符");
  const reserved = sumQuantity(relatedReservations, value => value.quantity), frozen = sumQuantity(relatedHolds, value => value.quantity);
  const free = subtract(subtract(decimal(position.quantity), reserved), frozen);
  if (compare(free, exact(0n)) < 0) planConflict("货物冻结和预留超过原位置实存，须核对原账");
  return { reserved, frozen, free };
}
export function cargoBalances(order: Order, positions: readonly CargoPosition[], movements: readonly CargoMovement[], reservations: readonly CargoReservation[], holds: readonly CargoHold[]) {
  if (order.payload.kind !== "transport") planConflict("独立服务不使用运输货物账");
  for (const value of [...positions, ...movements, ...reservations, ...holds]) if (value.tenantId !== order.tenantId || value.enterpriseId !== order.enterpriseId || value.orderId !== order.id) planConflict("货物账记录不属于本合同");
  for (const value of [...positions, ...reservations, ...holds, ...movements.flatMap(value => [...value.from, ...value.to])]) {
    if (!order.allocations.some(line => line.lineId === value.lineId && line.unit === value.unit)) planConflict("货物账出现合同之外的货物行或计量单位");
  }
  for (const value of [...reservations.filter(value => value.state === "reserved"), ...holds.filter(value => value.state === "frozen")]) {
    const position = positions.find(position => position.id === value.positionId);
    if (!position || position.lineId !== value.lineId || position.unit !== value.unit
      || value.state === "reserved" && position.location.kind !== "node"
      || value.state === "frozen" && !["node", "waybill"].includes(position.location.kind)) planConflict("预留须关联原节点，冻结须关联原节点或运单保管量");
    positive(value.quantity, value.unit);
  }
  return order.allocations.map(line => {
    const current = positions.filter(value => value.lineId === line.lineId && value.unit === line.unit);
    const first = movements.filter(value => value.movementType === "receive").flatMap(value => value.to).filter(value => value.lineId === line.lineId && value.unit === line.unit);
    const reversed = movements.filter(value => value.movementType === "receive_reversal").flatMap(value => value.from).filter(value => value.lineId === line.lineId && value.unit === line.unit);
    const received = subtract(sumQuantity(first, value => value.quantity), sumQuantity(reversed, value => value.quantity));
    if (compare(received, exact(0n)) < 0 || compare(received, decimal(line.quantity)) > 0 || compare(received, sumQuantity(current, value => value.quantity)) !== 0) planConflict("起点实收、合同余量或互斥数量位置不守恒");
    const atKind = (kind: CargoPosition["location"]["kind"]) => sumQuantity(current.filter(value => value.location.kind === kind), value => value.quantity);
    const nodePositions = current.filter(value => value.location.kind === "node"), available = nodePositions.map(value => positionAvailability(value, reservations, holds));
    const custody = current.filter(value => value.location.kind === "waybill").map(value => positionAvailability(value, reservations, holds));
    const reserved = available.reduce((sum, value) => add(sum, value.reserved), exact(0n)), frozen = [...available, ...custody].reduce((sum, value) => add(sum, value.frozen), exact(0n));
    return CargoBalance.parse({ lineId: line.lineId, unit: line.unit, contracted: line.quantity, received: quantity(received), unreceived: quantity(subtract(decimal(line.quantity), received)),
      atNodes: quantity(atKind("node")), inCustody: quantity(atKind("waybill")), delivered: quantity(atKind("delivered")), returned: quantity(atKind("returned")), lost: quantity(atKind("lost")),
      reserved: quantity(reserved), frozen: quantity(frozen), available: quantity(available.reduce((sum, value) => add(sum, value.free), exact(0n))),
      quantitySettled: compare(received, decimal(line.quantity)) === 0 && compare(add(atKind("node"), atKind("waybill")), exact(0n)) === 0 });
  });
}
