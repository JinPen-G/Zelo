/** 原CustomerWebsite消息补充：同会话读取原待办，释放前复权，切页／撤权取消迟到结果。 */
import { useEffect, useRef, useState } from "react";
import { ClientError, clientScopeKey } from "@rental-os/platform-client-contracts";
import type { ClientPageSupplementContext, ClientShellProps } from "@rental-os/platform-client-web/customer";
import type { OrdersClientRequest } from "@rental-os/multimodal-core/client-orders";
import { EventWorkItems, type EventWorkItem } from "@rental-os/multimodal-core/event-work-items";
import { CustomerEventWorkItems } from "../assistant/event-work-items";

const localName = (routeId: string) => routeId.startsWith("multimodal.") ? routeId.slice("multimodal.".length) : routeId;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
function MessageWorkItems({ context, http }: { context: ClientPageSupplementContext; http: OrdersClientRequest }) {
  const state = context.view.getSnapshot(), scopeKey = state.session.status === "authenticated" ? clientScopeKey(state.session.scope) : "";
  const tenantId = state.session.status === "authenticated" ? state.session.scope.principal.tenantId : "";
  const readKey = JSON.stringify([scopeKey, context.generation, context.routeId, context.request, context.page.actionBasis]);
  const [result, setResult] = useState<{ readKey: string; value: EventWorkItems }>(), [failure, setFailure] = useState<{ readKey: string; error: unknown }>();
  const [loading, setLoading] = useState(false), active = useRef(false), sequence = useRef(0);
  const live = useRef({ context, readKey, scopeKey }); live.current = { context, readKey, scopeKey };
  const slot = `ordinary-message-work-items:${context.generation}:${context.routeId}`;
  const current = () => {
    const now = context.view.getSnapshot();
    return active.current && live.current.readKey === readKey && live.current.scopeKey === scopeKey && !live.current.context.disabled
      && now.generation === context.generation && now.destination?.routeId === context.routeId && now.page.status === "ready"
      && now.session.status === "authenticated" && now.session.scope.principal.audience === "client" && clientScopeKey(now.session.scope) === scopeKey;
  };
  const assertCurrent = () => { if (!current()) throw new ClientError("stale"); };
  const read = async () => {
    assertCurrent(); const attempt = ++sequence.current, id = context.request.params.id;
    if (!uuid.test(id ?? "")) throw new ClientError("unavailable");
    setLoading(true); setFailure(undefined); setResult(undefined);
    const stop = context.view.subscribe(() => { if (!current()) context.view.runtime.cancel(slot); });
    try {
      const value = await context.view.runtime.withAccess(context.routeId, "page", slot, async (scope, life) => {
        assertCurrent(); life.assertCurrent();
        const data = EventWorkItems.parse(await http.request(`/my/messages/inbox/${encodeURIComponent(id)}/work-items`, { method: "get" }, life));
        life.assertCurrent(); assertCurrent();
        if (data.items.some(item => item.audience !== "client" || item.tenantId !== scope.principal.tenantId || item.scenario !== "quote" || item.target.kind !== "quote"))
          throw new ClientError("unavailable");
        return data;
      }, undefined, { request: context.request });
      assertCurrent(); if (attempt !== sequence.current) throw new ClientError("stale");
      setResult({ readKey, value }); return value;
    } catch (error) {
      if (current() && attempt === sequence.current) setFailure({ readKey, error });
      throw error;
    } finally { stop(); if (current() && attempt === sequence.current) setLoading(false); }
  };
  useEffect(() => {
    active.current = true;
    if (!context.disabled && scopeKey) void read().catch(() => undefined);
    return () => { active.current = false; sequence.current++; context.view.runtime.cancel(slot); };
  }, [http, context.view, readKey, context.disabled]);
  const prefix = context.routeId.startsWith("multimodal.") ? "multimodal." : "";
  const openQuote = (item: EventWorkItem) => {
    assertCurrent();
    const found = result?.readKey === readKey && result.value.items.find(value => value.key === item.key);
    if (!found || JSON.stringify(found) !== JSON.stringify(item)) throw new ClientError("stale");
    const routeId = `${prefix}transport-quote`;
    context.view.runtime.find(routeId);
    context.view.navigate({ routeId, params: { id: item.target.id } });
  };
  const origin = context.page.items.find(item => item.id === "source")?.destination;
  const originAvailable = origin && ["transport-order", "customer-communications-support-detail"].includes(localName(origin.routeId));
  return <CustomerEventWorkItems locale={context.locale} current={{ readKey, tenantId }} result={result}
    loading={loading && !context.disabled} error={failure?.readKey === readKey ? failure.error : undefined} disabled={context.disabled}
    navigation={{ quote: openQuote }} onRetry={read} openOrigin={originAvailable ? () => {
      assertCurrent(); context.view.runtime.find(origin.routeId); context.view.navigate(origin);
    } : undefined} />;
}
export function createCustomerEventWorkItemsSlots(http: OrdersClientRequest): Pick<ClientShellProps, "renderPageSupplement"> {
  return { renderPageSupplement(context) {
    if (localName(context.routeId) !== "customer-communications-message") return undefined;
    return <MessageWorkItems key={JSON.stringify([context.generation, context.routeId, context.request.params.id])} context={context} http={http} />;
  } };
}
