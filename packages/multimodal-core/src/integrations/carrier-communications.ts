/** 原Core上下文到承运客服的窄桥接；复用同一仓储、Native及完整授权投影，不另开事务。 */
import { MultimodalError } from "../contracts";
import { multimodalNative } from "../mysql";
import type { MultimodalAccess, MultimodalRepository } from "../service";
import type { createCarrierManagement, CarrierManagementHost } from "../carrier-management";
import type { CommunicationContext, CommunicationSources } from "../communications/ports";
import type { CarrierManagementContext } from "./carriers/ports";
import type { CarrierSourceNative } from "./carrier-sources/ports";

function originalContext(context: CommunicationContext | CarrierManagementContext<CarrierSourceNative>, host: CarrierManagementHost) {
  const store = context.store as MultimodalRepository, access = context.access as MultimodalAccess;
  const originalNative = multimodalNative(store), native = host.transaction(originalNative);
  if (!Object.is(native, originalNative) || "$transaction" in native || "native" in context && context.native !== native
    || context.principal.audience !== "operator" || context.principal.tenantId !== access.tenantId
    || context.principal.subjectId !== access.userId
    || !Array.isArray(access.carrierPermissions) || !Array.isArray(access.communicationPermissions))
    throw new MultimodalError("denied", "承运客服必须使用原人工身份、完整权限及同一Native");
  return { store, access, principal: context.principal, native, tenantId: access.tenantId };
}
export function createCarrierCommunicationSources(
  management: ReturnType<typeof createCarrierManagement> | undefined,
  sources: CommunicationSources,
  host: CarrierManagementHost | undefined,
  delegatedBusinessClosure?: NonNullable<CommunicationSources["closure"]>
): CommunicationSources {
  if (!management) return sources;
  if (!host) throw new MultimodalError("state_conflict", "承运客服缺少原Native宿主");
  return management.composeCommunicationSources({ sources, delegatedBusinessClosure,
    joinIn: async context => originalContext(context, host),
    joinCommunicationIn: async context => originalContext(context, host)
  }).sources;
}
