/** 已实际接回的原同批货物形成独立逆向计划；不套正向报价、库存或当前计划键，确认与事件/唯一收据同事务。 */
import { createHash } from "node:crypto";
import type { CorePrincipal } from "@rental-os/core-contracts";
import { MultimodalError } from "../contracts";
import { compare, decimal } from "../billing/decimal";
import { ConfirmTransportPlan, ObserveReverseTransportPlan, PlansReceiptLookup, ReversePlanAvailabilitySchema, ReversePlanPreparation,
  ReversePlanSourceSchema, ReverseTransportPlanSchema, SaveReverseTransportPlan, type PlanRecord, type ReversePlanSource } from "./contracts";
import { expectPlanRevision, plansOperationFingerprint, type PlansWorkflow } from "./context";
import type { PlansContext } from "./ports";
import { planConflict, quantity, sumQuantity, validateCargoPath } from "./rules";

const Source = ReversePlanSourceSchema.omit({ sourceHash: true });
const sameNode = (left: { id: string; version: number }, right: { id: string; version: number }) => left.id === right.id && left.version === right.version;
export class ReverseTransportPlans {
  constructor(readonly workflow: PlansWorkflow) {}
  /** 退运履约沿原已成交合同历史；取消正向余量不抹掉已交付、已接回的责任和原收据。 */
  async originalContractIn(context: PlansContext, source: ReversePlanSource) {
    const order = await context.store.orders.get("order", source.orderId);
    if (!order || order.tenantId !== context.access.tenantId || order.tenantId !== source.tenantId || order.enterpriseId !== source.enterpriseId
      || order.kind !== "transport" || order.payload.kind !== "transport" || !["customer_confirmed", "cancelled"].includes(order.state)
      || !order.acceptedQuote || (order.projectScope?.projectId ?? null) !== source.projectId)
      planConflict("逆向履约须保留原成交合同、责任企业及准确项目关联");
    return order;
  }
  async sourceIn(context: PlansContext, enterpriseId: string, pickupId: string) {
    await this.workflow.enterprise(context, enterpriseId, "plans:read");
    if (!this.workflow.dependencies.reverseTransport) planConflict("原MM09实际接回来源尚未接通，不能准备逆向计划");
    const source = ReversePlanSourceSchema.parse(await this.workflow.dependencies.reverseTransport!.sourceIn(context, pickupId)), { sourceHash, ...value } = source;
    if (source.tenantId !== context.access.tenantId || source.enterpriseId !== enterpriseId || source.pickupId !== pickupId
      || source.carrier.enterpriseId !== enterpriseId || createHash("sha256").update(JSON.stringify(Source.parse(value))).digest("hex") !== sourceHash)
      planConflict("逆向计划必须沿原同租户责任企业、实际接回及完整来源");
    const order = await this.originalContractIn(context, source);
    if ((order.projectScope?.projectId ?? null) !== source.projectId) planConflict("逆向来源的原合同与唯一项目范围不符");
    this.path(source); return source;
  }
  private path(source: ReversePlanSource) {
    if (new Set(source.origins.map(line => line.positionId)).size !== source.origins.length
      || new Set(source.origins.map(line => line.deliveredPositionId)).size !== source.origins.length)
      planConflict("逆向来源位置不能重复分配");
    const cargo = [...new Set(source.origins.map(line => line.lineId))].map(lineId => {
      const lines = source.origins.filter(line => line.lineId === lineId);
      if (new Set(lines.map(line => line.unit)).size !== 1) planConflict("同一逆向货物行的原计量单位不一致");
      return { lineId, unit: lines[0].unit, quantity: quantity(sumQuantity(lines, line => line.quantity)) };
    });
    validateCargoPath(source, { cargo, readyFrom: source.occurredAt, arrivalUntil: source.segments.map(segment => segment.arrivalUntil).sort().at(-1)! });
    for (const flow of source.flows) {
      const segment = source.segments.find(segment => segment.id === flow.segmentId)!;
      if (!flow.sources.length && !sameNode(segment.from, source.pickupNode)
        || !source.flows.some(next => next.sources.some(link => link.flowId === flow.id)) && !sameNode(segment.to, source.receiver.node))
        planConflict("逆向计划只能沿客户已确认的接回地和最终接收地，不能倒放正向计划");
    }
  }
  private async availabilityIn(context: PlansContext, source: ReversePlanSource) {
    const availability = ReversePlanAvailabilitySchema.parse(await this.workflow.dependencies.reverseTransport!.availabilityIn(context, source));
    const order = await this.originalContractIn(context, source); expectPlanRevision(order, availability.orderRevision);
    if ((source.projectId === null) !== (availability.projectRevision === null) || availability.positions.length !== source.origins.length
      || new Set(availability.positions.map(position => position.positionId)).size !== availability.positions.length
      || source.origins.some(line => !availability.positions.some(position => position.positionId === line.positionId
        && compare(decimal(position.available), decimal(line.quantity)) >= 0 && compare(decimal(position.quantity), decimal(position.available)) >= 0)))
      planConflict("逆向计划的原实际可用量或项目范围待核，不能承诺运输");
    return availability;
  }
  async prepareIn(context: PlansContext, enterpriseId: string, pickupId: string) {
    const source = await this.sourceIn(context, enterpriseId, pickupId), availability = await this.availabilityIn(context, source);
    await this.assertRouteIn(context, source); return ReversePlanPreparation.parse({ source, availability });
  }
  prepare(principal: CorePrincipal, enterpriseId: string, pickupId: string) {
    return this.workflow.execution.run({ principal, permission: "plans:read", purpose: "business", write: false }, (store, access) =>
      this.prepareIn(this.workflow.context(principal, { store, access }), enterpriseId, pickupId));
  }
  async assertRouteIn(context: PlansContext, source: ReversePlanSource) {
    const order = await this.originalContractIn(context, source);
    await this.workflow.qualifications(context, source.carrier.enterpriseId, source.segments.map(segment => segment.mode));
    for (const segment of source.segments) for (const reference of [segment.from, segment.to]) {
      const node = await context.store.transportResources.version(reference), current = await context.store.transportResources.get(reference.id);
      if (!node || node.tenantId !== source.tenantId || node.enterpriseId !== null || node.data.kind !== "node" || !node.data.modes.includes(segment.mode)
        || !current || current.publishedVersion !== reference.version || !["published", "draft", "in_review"].includes(current.state))
        planConflict("逆向未来运输段的公共节点版本或运输方式当前不可用");
      if (!node || node.data.kind !== "node") throw new Error("原逆向节点未收窄");
      for (const line of source.flows.filter(flow => flow.segmentId === segment.id).flatMap(flow => flow.cargo)) {
        const cargo = order.payload.kind === "transport" ? order.payload.cargo.find(cargo => cargo.lineId === line.lineId) : undefined;
        if (!cargo || [cargo.dangerousGoods, cargo.coldChain, cargo.oversize].includes("unknown")) planConflict("原货物特殊条件待核，不能确认逆向计划");
        if (cargo!.dangerousGoods === "yes" && node.data.limits.dangerousGoods !== "supported"
          || cargo!.coldChain === "yes" && !node.data.limits.temperatureRequirements.trim()
          || line.unit === "tonne" && node.data.limits.maximumWeightTonnes !== null && compare(decimal(line.quantity), decimal(node.data.limits.maximumWeightTonnes)) > 0
          || line.unit === "m3" && node.data.limits.maximumVolumeM3 !== null && compare(decimal(line.quantity), decimal(node.data.limits.maximumVolumeM3)) > 0)
          planConflict("逆向批次超出原节点已核作业能力");
      }
    }
  }
  private async current(context: PlansContext, source: ReversePlanSource) {
    const all = (await context.store.transportPlans.records(source.orderId, "reverse_plan")).filter(plan => plan.source.pickupId === source.pickupId);
    if (all.some(plan => plan.tenantId !== source.tenantId || plan.enterpriseId !== source.enterpriseId || plan.source.sourceHash !== source.sourceHash)
      || all.filter(plan => plan.state === "confirmed").length > 1 || all.filter(plan => plan.state === "draft").length > 1)
      planConflict("同次原接回的逆向计划版本或当前组织关系待核");
    return { all, confirmed: all.find(plan => plan.state === "confirmed") };
  }
  save(principal: CorePrincipal, enterpriseId: string, input: unknown) {
    const command = SaveReverseTransportPlan.parse(input), { workflow } = this;
    return workflow.change(principal, enterpriseId, "plans:manage", "save_reverse_plan", command.id ?? command.pickupId, command, true, async context => {
      const prepared = await this.prepareIn(context, enterpriseId, command.pickupId), { source, availability } = prepared;
      if (source.sourceHash !== command.sourceHash) planConflict("原接回来源已变化，请先重新准备逆向计划");
      const previous = command.id ? await workflow.get(context, "reverse_plan", command.id) : undefined; expectPlanRevision(previous, command.expectedRevision);
      if (previous && (previous.enterpriseId !== enterpriseId || previous.orderId !== source.orderId || previous.state !== "draft"
        || previous.source.sourceHash !== source.sourceHash || previous.basePlanId !== command.basePlanId)) planConflict("仅可编辑同次原接回的本企业逆向草稿");
      const { all, confirmed } = await this.current(context, source);
      if (command.basePlanId !== (confirmed?.id ?? null) || all.some(plan => plan.state === "draft" && plan.id !== previous?.id))
        planConflict("须沿同次接回当前已确认逆向计划形成唯一后继草稿");
      const plan = ReverseTransportPlanSchema.parse({ ...workflow.stamp(context, enterpriseId, source.orderId, previous), direction: "reverse", state: "draft",
        version: previous?.version ?? (confirmed?.version ?? 0) + 1, basePlanId: command.basePlanId, orderRevision: availability.orderRevision,
        source, availability, segments: source.segments, flows: source.flows, evidence: command.evidence,
        confirmedBy: null, confirmedAt: null, confirmationEvidence: null, confirmedOperationId: null });
      await context.store.transportPlans.save({ kind: "reverse_plan", value: plan }, command.expectedRevision);
      return workflow.result(context, command.operationId, "save_reverse_plan", enterpriseId, [{ kind: "reverse_plan", value: plan }]);
    });
  }
  confirm(principal: CorePrincipal, enterpriseId: string, id: string, input: unknown) {
    const command = ConfirmTransportPlan.parse(input), { workflow } = this;
    return workflow.change(principal, enterpriseId, "plans:confirm", "confirm_reverse_plan", id, command, true, async context => {
      const previous = await workflow.get(context, "reverse_plan", id); expectPlanRevision(previous, command.expectedRevision);
      if (previous.enterpriseId !== enterpriseId || previous.state !== "draft") planConflict("仅能确认本企业原逆向计划草稿");
      const source = await this.sourceIn(context, enterpriseId, previous.source.pickupId);
      if (JSON.stringify(source) !== JSON.stringify(previous.source) || JSON.stringify(previous.segments) !== JSON.stringify(source.segments)
        || JSON.stringify(previous.flows) !== JSON.stringify(source.flows)) planConflict("原逆向计划已偏离客户确认路径或实际接回来源");
      // 先沿原账锁位再重读，避免在确认期间把已领用/已冻结量继续承诺为可发量。
      if (source.projectId) { await context.store.orders.lockProject(source.projectId); await context.store.transportPlans.projects.lockPositions(source.origins.map(line => line.positionId)); }
      else await context.store.transportPlans.lockPositions(source.origins.map(line => line.positionId));
      const availability = await this.availabilityIn(context, source);
      if (JSON.stringify(availability) !== JSON.stringify(previous.availability) || previous.orderRevision !== availability.orderRevision)
        planConflict("原合同、项目或接回可用量已变化，请先更新原逆向草稿");
      const { confirmed } = await this.current(context, source);
      if (previous.basePlanId !== (confirmed?.id ?? null)) planConflict("当前逆向计划已变化，不能覆盖其后继关系");
      if (confirmed) {
        const committed = (await context.store.transportPlans.records(source.orderId, "commission")).some(value => value.reverseExecution?.pickupId === source.pickupId
          && ["pending", "accepted", "cancel_pending"].includes(value.state));
        if (committed) planConflict("原逆向计划已有未解除的双边委托，须先核双方取消和原执行结果");
        const observer = workflow.dependencies.executionFacts?.reversePlanIn;
        if (!observer) planConflict("原逆向执行观察尚未接通，不能替换已确认计划");
        const facts = await observer!(context, confirmed);
        if (facts.status !== "known" || facts.tenantId !== source.tenantId || facts.orderId !== source.orderId || facts.planId !== confirmed.id
          || facts.hasExecution || facts.hasReservations) planConflict("原逆向计划已有执行、预留或结果待核，须沿原变更处置");
      }
      await this.assertRouteIn(context, source);
      const plan = ReverseTransportPlanSchema.parse({ ...previous, ...workflow.stamp(context, enterpriseId, source.orderId, previous), state: "confirmed",
        confirmedBy: context.access.userId, confirmedAt: workflow.clock().toISOString(), confirmationEvidence: command.evidence, confirmedOperationId: command.operationId });
      const changed: PlanRecord[] = [{ kind: "reverse_plan", value: plan }];
      if (confirmed) {
        const archived = ReverseTransportPlanSchema.parse({ ...confirmed, ...workflow.stamp(context, enterpriseId, source.orderId, confirmed), state: "superseded" });
        await context.store.transportPlans.save({ kind: "reverse_plan", value: archived }, confirmed.revision); changed.push({ kind: "reverse_plan", value: archived });
      }
      await context.store.transportPlans.save(changed[0], previous.revision);
      const receipt = workflow.result(context, command.operationId, "confirm_reverse_plan", enterpriseId, changed);
      await workflow.event(context, receipt, "reverse_plan_confirmed", command.evidence); return receipt;
    });
  }
  /** 完整原命令核对原历史；当前可用量或新增执行权变化不证明原动作没发生，也不触发重做。 */
  observe(principal: CorePrincipal, enterpriseId: string, input: unknown) {
    const command = ObserveReverseTransportPlan.parse(input), { workflow } = this;
    const permission = command.action === "save_reverse_plan" ? "plans:manage" : "plans:confirm",
      target = command.action === "save_reverse_plan" ? command.command.id ?? command.command.pickupId : command.id;
    const fingerprint = plansOperationFingerprint(principal, enterpriseId, permission, command.action, target, command.command);
    return workflow.execution.run({ principal, permission: "plans:read", purpose: "original_receipt", write: false }, async (store, access) => {
      const context = workflow.context(principal, { store, access }); await workflow.enterprise(context, enterpriseId, "plans:read");
      const operation = await store.transportPlans.operation(command.command.operationId);
      if (operation.status === "absent") return PlansReceiptLookup.parse({ status: "unavailable" });
      if (operation.status !== "recorded" || operation.receipt.fingerprint !== fingerprint || operation.receipt.actorId !== access.userId
        || operation.receipt.tenantId !== access.tenantId || operation.receipt.enterpriseId !== enterpriseId || operation.receipt.action !== command.action)
        throw new MultimodalError("operation_conflict", "原操作号与本次完整逆向计划命令不符");
      await workflow.assertReceipt(context, operation.receipt);
      for (const reference of operation.receipt.records) {
        if (reference.kind !== "reverse_plan") planConflict("原逆向计划收据不能夹带其他业务结果");
        const historical = await store.transportPlans.version("reverse_plan", reference.id, reference.revision);
        if (!historical || historical.state !== reference.state || historical.enterpriseId !== enterpriseId || historical.orderId !== operation.receipt.orderId
          || historical.tenantId !== access.tenantId || historical.revision !== reference.revision) planConflict("原逆向操作缺少准确历史计划结果");
      }
      const first = operation.receipt.records[0], plan = await store.transportPlans.version("reverse_plan", first.id, first.revision);
      if (!plan || plan.updatedBy !== access.userId || command.action === "save_reverse_plan" && (operation.receipt.records.length !== 1
        || plan.evidence !== command.command.evidence || plan.source.pickupId !== command.command.pickupId
        || plan.source.sourceHash !== command.command.sourceHash || plan.basePlanId !== command.command.basePlanId || first.state !== "draft"
        || first.revision !== command.command.expectedRevision + 1 || command.command.id && first.id !== command.command.id)
        || command.action === "confirm_reverse_plan" && (first.id !== command.id || first.state !== "confirmed" || first.revision !== command.command.expectedRevision + 1
          || plan.confirmedBy !== access.userId || plan.confirmationEvidence !== command.command.evidence || plan.confirmedOperationId !== command.command.operationId
          || operation.receipt.records.length !== (plan.basePlanId ? 2 : 1)
          || plan.basePlanId && !operation.receipt.records.some(reference => reference.id === plan.basePlanId && reference.state === "superseded")))
        planConflict("原收据与逆向计划命令及历史结果未闭合");
      const { actorId: _actor, fingerprint: _fingerprint, ...receipt } = operation.receipt;
      return PlansReceiptLookup.parse({ status: "recorded", receipt });
    });
  }
}
