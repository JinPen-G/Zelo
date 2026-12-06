/** 给原MM20提供关闭事实；差异一致与原争议/退款分别核验，工单状态始终由MM20改变。 */
import { requestFingerprint } from "@rental-os/platform-contracts/request-fingerprint";
import { MultimodalError } from "../../contracts";
import type { CommunicationContext, CommunicationSources } from "../../communications/ports";
import type { CarrierManagementContext } from "../carriers/ports";
import type { CarrierSourceNative } from "../carrier-sources/ports";
import type { LogisticsAuthority } from "./authority";
import type { CarrierLogisticsOptions } from "./ports";
import { exchangeMaterial } from "./closure-contracts";
import { transportFamily } from "./record-access";
import { withCarrierExchangeClosure } from "./intake";
import { logisticsRepositoriesIn } from "./ports";
export function createCarrierSupportClosure<Native extends CarrierSourceNative>(options: {
  sources: CommunicationSources; authority: LogisticsAuthority<Native>; closure: NonNullable<CarrierLogisticsOptions<Native>["closure"]>;
  logistics: CarrierLogisticsOptions<Native>;
  joinIn(context: CommunicationContext): Promise<CarrierManagementContext<Native>>;
  assertDelegatedBasisIn?: ReturnType<typeof import("./support-sources").createCarrierDelegatedSupportSource<Native>>["assertBasisIn"];
  /** 原受托责任方争议/退款完整读取；不把卖方账当作受托方无资金争议。 */
  delegatedBusinessClosure?: NonNullable<CommunicationSources["closure"]>;
}): CommunicationSources {
  return withCarrierExchangeClosure(options.sources, async (context, value) => {
    const pending = { complete: false, disputed: true, refundPending: false }, material = exchangeMaterial(value.description);
    if (!material || !value.source || !value.enterpriseId) return pending;
    try {
      const current = await options.joinIn(context);
      if (!Object.is(current.store, context.store) || current.tenantId !== value.tenantId || current.tenantId !== context.access.tenantId
        || current.access.userId !== context.access.userId || requestFingerprint(current.principal) !== requestFingerprint(context.principal)
        || context.principal.audience !== "operator" || context.access.supervisionRead || !context.access.communicationPermissions.includes("support:read")) return pending;
      const initial = await context.store.communications.supportVersion(value.id, 1), connection = await current.store.carriers.connection(material.connectionId);
      if (!initial || initial.tenantId !== value.tenantId || initial.enterpriseId !== value.enterpriseId || initial.description !== value.description
        || requestFingerprint(initial.source) !== requestFingerprint(value.source) || !connection || connection.tenantId !== value.tenantId || connection.enterpriseId !== value.enterpriseId) return pending;
      if (material.intakeOperationId) {
        const created = await context.store.communications.operation(material.intakeOperationId);
        if (created.status !== "recorded" || created.receipt.tenantId !== value.tenantId || created.receipt.enterpriseId !== value.enterpriseId
          || created.receipt.actorId !== initial.requesterUserId || created.receipt.communications.action !== "create"
          || created.receipt.communications.id !== value.id || created.receipt.communications.revision !== 1) return pending;
      }
      const source = await logisticsRepositoriesIn(options.logistics, current);
      const historical = material.anchor.kind === "commission" ? await source.plans.version("commission", material.anchor.id, material.anchor.revision)
        : await source.orders.version("order", material.anchor.id, material.anchor.revision);
      const latest = material.anchor.kind === "commission" ? await source.plans.get("commission", material.anchor.id) : await source.orders.get("order", material.anchor.id);
      if (!historical || !latest || historical.id !== latest.id || historical.tenantId !== value.tenantId || latest.tenantId !== value.tenantId
        || ("orderId" in historical ? historical.orderId : historical.id) !== value.source.id) return pending;
      // 材料保留受理时版本；办理时继续用同一原对象的当前关系，不能因正常升版永久锁死原工单。
      const anchor = { ...material.anchor, revision: latest.revision }, facts = await options.authority.anchorIn(current, connection, anchor);
      if (facts.order.id !== value.source.id || (facts.order.kind === "service") !== (value.source.kind === "service")) return pending;
      if (material.anchor.kind === "commission") {
        if (!options.assertDelegatedBasisIn) return pending;
        await options.assertDelegatedBasisIn(context, value.enterpriseId, value.source, anchor);
      }
      const original = await current.store.carriers.operation(material.exchangeOperationId);
      if (original.status !== "recorded" || original.receipt.record.id !== material.exchangeId || original.receipt.digest !== material.digest) return pending;
      const rows = original.receipt.externalRequestId ? await current.store.carriers.inboxKey(connection.id, material.exchangeOperationId, original.receipt.externalRequestId) : [];
      const family = material.originalFamily ?? (rows.length === 1 ? transportFamily(rows[0].object.type, Boolean(facts.scope.projectId))?.family : undefined);
      if (!family) return pending;
      const checked = await options.closure.readIn(current, connection, current.access.userId, { anchor,
        exchangeOperationId: material.exchangeOperationId, expectedDigest: material.digest, family });
      if (checked.status !== "ready") return pending;
      const business = material.anchor.kind === "commission" ? options.delegatedBusinessClosure : options.sources.closure;
      if (!business) return { ...pending, disputed: false };
      // 普通原业务关闭依据仍必须完整；接口差异一致不能清除资金或其他业务争议。
      return business(context, value);
    } catch (error) {
      if (error instanceof MultimodalError && ["denied", "not_found", "state_conflict", "revision_conflict"].includes(error.code)) return pending;
      throw error;
    }
  });
}
