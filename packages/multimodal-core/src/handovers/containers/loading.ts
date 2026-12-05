/** 整箱关系参加运单原装载事务；多票可同趟，不得把同一箱货分派到不同趟次。 */
import { add, compare, decimal, exact } from "../../billing/decimal";
import { planConflict } from "../../transport-plans/rules";
import type { Trip, Waybill } from "../../waybills/contracts";
import type { ContainersContext } from "./ports";
import type { ContainersWorkflow } from "./context";
import { atNode, bindingCargo } from "./facts";

export class ContainerLoading {
  constructor(readonly workflow: ContainersWorkflow) {}
  async assertDepartIn(context: ContainersContext, trip: Trip): Promise<void> {
    this.workflow.context(context.principal, context.store, context.access);
    if (trip.tenantId !== context.access.tenantId || trip.state !== "scheduled") planConflict("整箱发运须沿原待发趟次");
    const bills = (await context.store.waybills.waybills({ tripId: trip.id })).filter(value => value.state === "loaded"), boxes = new Set(bills.flatMap(value => value.cargo.flatMap(line => line.containerIds)));
    for (const containerId of boxes) for (const binding of (await context.store.containers.bindings({ containerId })).filter(value => value.state === "packed")) {
      for (const fact of await bindingCargo(context, binding)) for (const position of fact.present) {
        if (position.location.kind !== "waybill" || !bills.some(bill => position.location.kind === "waybill" && bill.id === position.location.waybillId
          && bill.orderId === binding.orderId && bill.cargo.some(line => line.lineId === position.lineId && line.containerIds.includes(containerId)))) planConflict("同箱仍有未装上本趟的真实货物，须完成整箱装载或据实拆箱后发运");
      }
    }
  }
  async assertLoadIn(context: ContainersContext, waybill: Waybill, occurredAt: string): Promise<void> {
    this.workflow.context(context.principal, context.store, context.access);
    if (waybill.tenantId !== context.access.tenantId || !waybill.tripId || waybill.state !== "planned" || Date.parse(occurredAt) > this.workflow.clock().getTime()) planConflict("箱装载须沿当前原运单和实际时间");
    const trip = await context.store.waybills.get("trip", waybill.tripId), reservations = await context.store.transportPlans.records(waybill.orderId, "reservation");
    if (!trip || trip.state !== "scheduled" || trip.enterpriseId !== waybill.operatorEnterpriseId) planConflict("缺少原已安排趟次");
    const selected = reservations.filter(value => waybill.cargoReservationIds.includes(value.id));
    if (!selected.length || selected.some(value => value.state !== "reserved" || value.waybillId !== waybill.id)) planConflict("原装载预留已变化");
    const allOwn = (await context.store.containers.bindings({ orderId: waybill.orderId })).filter(value => value.state === "packed"),
      boxIds = [...new Set(waybill.cargo.flatMap(value => value.containerIds))];
    // 即使运单漏填箱号，也不能把原仍在箱的货物作为散货装走。
    for (const binding of allOwn) {
      const facts = await bindingCargo(context, binding);
      if (facts.some(value => value.present.some(position => selected.some(reservation => reservation.positionId === position.id))) && !boxIds.includes(binding.containerId)) planConflict("原预留货物仍在箱内，运单不得漏填该箱");
    }
    for (const containerId of boxIds) {
      const container = await this.workflow.get(context, "container", containerId), bindings = (await context.store.containers.bindings({ containerId })).filter(value => value.state === "packed");
      if (container.state !== "active" || bindings.length === 0 || bindings.some(value => Date.parse(value.packedAt) > Date.parse(occurredAt))) planConflict("原箱或实际装箱区间不能支持本次装载");
      const own = bindings.filter(value => value.orderId === waybill.orderId), assigned = new Map<string, ReturnType<typeof exact>>();
      for (const binding of bindings) {
        const facts = await bindingCargo(context, binding), bills = await context.store.waybills.waybills({ orderId: binding.orderId }),
          held = await context.store.transportPlans.records(binding.orderId, "reservation");
        for (const fact of facts) for (const position of fact.present) {
          if (position.location.kind === "waybill") {
            const loaded = bills.find(value => position.location.kind === "waybill" && value.id === position.location.waybillId);
            if (!loaded || loaded.tripId !== trip.id || loaded.state !== "loaded" || !loaded.cargo.some(value => value.lineId === position.lineId && value.containerIds.includes(containerId))) planConflict("同一箱内其他货物已在不同趟次或运输阶段，不能重复占用箱");
            continue;
          }
          if (!atNode([position], trip.from)) planConflict("整箱关联货物不在本趟装载节点");
          const allocations = held.filter(value => value.positionId === position.id && value.state === "reserved"), amount = allocations.reduce((sum, value) => add(sum, decimal(value.quantity)), exact(0n));
          if (compare(amount, decimal(position.quantity)) !== 0 || allocations.some(value => !bills.some(bill => bill.id === value.waybillId && bill.tripId === trip.id && bill.state === "planned"
            && bill.cargoReservationIds.includes(value.id) && bill.cargo.some(line => line.lineId === value.lineId && line.containerIds.includes(containerId))))) planConflict("一箱多票须把完整在箱货物预留到同一趟，不能只装走其中一票");
          for (const reservation of allocations.filter(value => value.waybillId === waybill.id)) assigned.set(position.lineId, add(assigned.get(position.lineId) ?? exact(0n), decimal(reservation.quantity)));
        }
      }
      if (!own.length) planConflict("本运单没有该箱的原订单货物关系");
      for (const line of waybill.cargo.filter(value => value.containerIds.includes(containerId))) {
        if (line.containerType !== container.containerType || !assigned.has(line.lineId)) planConflict("运单箱型、货物行或预留与原装箱关系不符");
      }
    }
    for (const line of waybill.cargo.filter(value => value.containerIds.length)) {
      const total = selected.filter(value => value.lineId === line.lineId).reduce((sum, value) => add(sum, decimal(value.quantity)), exact(0n));
      let bound = exact(0n); const used = new Set<string>();
      for (const binding of allOwn.filter(value => line.containerIds.includes(value.containerId))) for (const fact of await bindingCargo(context, binding)) for (const position of fact.present) {
        if (position.lineId !== line.lineId || used.has(position.id)) continue; used.add(position.id);
        bound = selected.filter(value => value.positionId === position.id).reduce((sum, value) => add(sum, decimal(value.quantity)), bound);
      }
      if (compare(total, bound) !== 0 || compare(total, decimal(line.quantity)) !== 0) planConflict("有箱货物行必须完整对应原箱货和装载预留，散货须独立货物行");
    }
  }
}
