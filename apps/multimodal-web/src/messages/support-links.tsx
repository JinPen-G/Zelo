/** 用本人订单、服务回执和原工单的当前投影串起客服入口；提交仍由原客服页面完成。 */
import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import { ClientError, clientScopeKey, type ClientItem, type ClientLifetime, type ClientPageData, type ClientPageRequest, type ClientScope } from "@rental-os/platform-client-contracts";
import { clientHash } from "@rental-os/platform-client-web";
import type { ClientPageSupplementContext } from "@rental-os/platform-client-web/customer";
import { createCustomerCommunicationClientRoutes, CUSTOMER_COMMUNICATION_ROUTES as routes } from "@rental-os/multimodal-core/client-communications";
import { createOrdersClientPort, type OrdersClientRequest } from "@rental-os/multimodal-core/client-orders";
import { createSettlementsClientPort, SETTLEMENT_CLIENT_ROUTES } from "@rental-os/multimodal-core/client-settlements";
import { TRANSPORT_CLIENT_ROUTES as transport } from "../transport";

const Id = z.string().uuid();
const SupportOrigin = z.object({ value: z.object({ id: Id, category: z.string(), enterpriseId: Id.nullable(), customerId: Id.nullable(),
  source: z.object({ kind: z.enum(["order", "service"]), id: Id }).nullable() }) });
const ServiceReceiptLocator = z.object({ kind: z.literal("delivery"), value: z.object({ id: Id, tenantId: z.string(), orderId: Id, enterpriseId: Id, customerId: Id }) });
type BusinessSubject = { kind: "business"; enterpriseId: string; customerId: string; source: { kind: "order" | "service"; id: string } };
const localName = (routeId: string) => routeId.startsWith("multimodal.") ? routeId.slice("multimodal.".length) : routeId;
export const customerSupportLinkRoutes = [transport.order, transport.delivery, routes.detail] as const;

async function orderSubject(http: OrdersClientRequest, id: string, scope: ClientScope, lifetime: ClientLifetime): Promise<BusinessSubject> {
  let subject: BusinessSubject | undefined;
  await createOrdersClientPort(http, { orderItems(order) {
    if (order.id !== id || order.tenantId !== scope.principal.tenantId || order.customerUserId !== scope.principal.subjectId) throw new ClientError("denied");
    subject = { kind: "business", enterpriseId: order.enterpriseId, customerId: order.customerId,
      source: { kind: order.kind === "service" ? "service" : "order", id: order.id } };
    return [];
  } }).order({ params: { id }, search: "" }, scope, lifetime);
  lifetime.assertCurrent();
  if (!subject) throw new ClientError("unavailable");
  return subject;
}

async function complaintLinks(http: OrdersClientRequest, subject: BusinessSubject, scope: ClientScope, lifetime: ClientLifetime): Promise<ClientItem[]> {
  const create = createCustomerCommunicationClientRoutes(http).find(route => route.id === routes.create);
  if (!create) throw new ClientError("unavailable");
  const params = { category: "complaint", severity: "ordinary", subject: JSON.stringify(subject) };
  // 原对象读口再核一次当前客服提交权及业务关系；正式提交前仍有原版本检查。
  await create.load({ params, search: "" }, scope, lifetime);
  lifetime.assertCurrent();
  return [{ id: "ordinary", title: "投诉本单（普通）", destination: { routeId: routes.create, params } },
    { id: "serious", title: "投诉本单（严重，需电话回访）", destination: { routeId: routes.create, params: { ...params, severity: "serious" } } }];
}

async function deliveryOrderSubject(http: OrdersClientRequest, id: string, scope: ClientScope, lifetime: ClientLifetime,
  basis: ClientPageData["actionBasis"]): Promise<BusinessSubject> {
  if (!basis) throw new ClientError("unavailable");
  let response: unknown;
  const page = await createOrdersClientPort({ async request(path, input, life) {
    if (path !== `/my/transport/records/delivery/${id}` || input.method !== "get") throw new ClientError("denied");
    response = await http.request(path, input, life);
    return response;
  } }).delivery({ params: { id }, search: "" }, scope, lifetime);
  lifetime.assertCurrent();
  if (page.actionBasis !== basis) throw new ClientError("stale");
  // 从原服务回执取父合同；订单读口另核本人，回执号与URL不能替代合同号。
  const { value } = ServiceReceiptLocator.parse(response);
  if (value.id !== id || value.tenantId !== scope.principal.tenantId) throw new ClientError("denied");
  const subject = await orderSubject(http, value.orderId, scope, lifetime);
  if (subject.source.kind !== "service" || subject.enterpriseId !== value.enterpriseId || subject.customerId !== value.customerId)
    throw new ClientError("denied");
  return subject;
}

export async function readCustomerSupportLinks(http: OrdersClientRequest, routeId: string, request: ClientPageRequest, scope: ClientScope,
  lifetime: ClientLifetime, basis?: ClientPageData["actionBasis"]): Promise<ClientItem[]> {
  lifetime.assertCurrent();
  if (scope.principal.audience !== "client") throw new ClientError("denied");
  const id = Id.parse(request.params.id);
  const route = localName(routeId);
  if (route === transport.order) return complaintLinks(http, await orderSubject(http, id, scope, lifetime), scope, lifetime);
  if (route === transport.delivery) {
    const subject = await deliveryOrderSubject(http, id, scope, lifetime, basis);
    const items: ClientItem[] = [{ id: "original-service-order", title: "查看原服务订单",
      destination: { routeId: transport.order, params: { id: subject.source.id } } }];
    try { items.push(...await complaintLinks(http, subject, scope, lifetime)); }
    catch (error) {
      lifetime.assertCurrent();
      if (error instanceof ClientError && error.code === "stale" || error instanceof Error && error.name === "AbortError") throw error;
      // 原服务订单可读但客服提交不可用时，仍可返回订单继续核对。
    }
    return items;
  }
  if (route !== routes.detail) throw new ClientError("denied");

  let response: unknown;
  const detail = createCustomerCommunicationClientRoutes({ async request(path, input, life) {
    if (path !== `/my/messages/support/${id}` || input.method !== "get") throw new ClientError("denied");
    response = await http.request(path, input, life);
    return response;
  } }).find(route => route.id === routes.detail);
  if (!detail) throw new ClientError("unavailable");
  await detail.load(request, scope, lifetime);
  lifetime.assertCurrent();
  // 原详情客户端已验租户、工单号及申请人；这里仅提取回链所需字段。
  const { value } = SupportOrigin.parse(response);
  if (value.id !== id) throw new ClientError("denied");
  if (!value.source || !value.enterpriseId || !value.customerId) return [];
  const subject = await orderSubject(http, value.source.id, scope, lifetime);
  if (subject.enterpriseId !== value.enterpriseId || subject.customerId !== value.customerId || subject.source.kind !== value.source.kind)
    throw new ClientError("denied");
  const items: ClientItem[] = [{ id: "original-order", title: value.source.kind === "service" ? "查看原服务订单" : "查看原运输订单",
    destination: { routeId: transport.order, params: { id: subject.source.id } } }];
  if (value.category !== "complaint") return items;

  // 工单只提供原单账务入口；不能从账单列表倒推出本投诉对应的异议、退款或处理结果。
  const params = { enterpriseId: subject.enterpriseId, customerId: subject.customerId,
    businessKind: subject.source.kind === "service" ? "service" : "transport", businessId: subject.source.id };
  try {
    await createSettlementsClientPort(http).business({ params, search: "" }, scope, lifetime);
    lifetime.assertCurrent();
    items.push({ id: "original-order-finance", title: "查看本单费用与账单", destination: { routeId: SETTLEMENT_CLIENT_ROUTES.business, params } });
  } catch (error) {
    lifetime.assertCurrent();
    if (error instanceof ClientError && error.code === "stale" || error instanceof Error && error.name === "AbortError") throw error;
    // 财务暂不可读不影响已获权的原订单入口。
  }
  return items;
}

export function CustomerSupportLinks({ context, http }: { context: ClientPageSupplementContext; http: OrdersClientRequest }) {
  const { view, routeId, generation, request, page, disabled } = context;
  const session = view.getSnapshot().session;
  const scopeKey = session.status === "authenticated" ? clientScopeKey(session.scope) : "";
  const key = JSON.stringify([scopeKey, generation, routeId, request.params.id]);
  const live = useRef({ key, page, disabled }); live.current = { key, page, disabled };
  const [result, setResult] = useState<{ key: string; page: typeof page; items: ClientItem[] }>();
  const current = () => {
    const now = view.getSnapshot();
    return live.current.key === key && live.current.page === page && !live.current.disabled && now.generation === generation
      && now.destination?.routeId === routeId && now.page.status === "ready" && now.page.data === page
      && now.session.status === "authenticated" && now.session.scope.principal.audience === "client" && clientScopeKey(now.session.scope) === scopeKey;
  };
  useEffect(() => {
    if (disabled || !scopeKey || !current()) return;
    let active = true;
    const slot = `customer-order-support:${generation}:${routeId}`;
    const stop = view.subscribe(() => { if (!current()) view.runtime.cancel(slot); });
    void view.runtime.withAccess(routeId, "page", slot, (scope, life) => readCustomerSupportLinks(http, routeId, request, scope, life, page.actionBasis), undefined, { request })
      .then(items => { if (active && current()) setResult({ key, page, items }); })
      .catch(() => { if (active && current()) setResult({ key, page, items: [] }); })
      .finally(stop);
    return () => { active = false; stop(); view.runtime.cancel(slot); };
  }, [disabled, key, page, view, http]);
  if (result?.key !== key || result.page !== page || !current()) return null;
  const prefix = routeId.startsWith("multimodal.") ? "multimodal." : "";
  const items = result.items.flatMap(item => {
    if (!item.destination) return [];
    const destination = { ...item.destination, routeId: `${prefix}${item.destination.routeId}` };
    return view.runtime.routes.some(target => target.id === destination.routeId) ? [{ ...item, destination }] : [];
  });
  return items.length ? <section aria-label="订单与客服"><ul>{items.map(item => <li key={item.id}>
    <a href={clientHash(item.destination)} onClick={event => { if (!current()) event.preventDefault(); }}>{item.title}</a>
  </li>)}</ul></section> : null;
}
