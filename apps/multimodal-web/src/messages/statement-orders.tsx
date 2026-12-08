/** 从原账单费用行回到当前本人合同；账务事实、提交及核销仍由原财务服务处理。 */
import { useEffect, useId, useRef, useState } from "react";
import { z } from "zod";
import { ClientError, clientScopeKey, type ClientLifetime, type ClientPageData, type ClientPageRequest, type ClientScope } from "@rental-os/platform-client-contracts";
import { clientHash } from "@rental-os/platform-client-web";
import type { ClientPageSupplementContext } from "@rental-os/platform-client-web/customer";
import { createOrdersClientPort, type OrdersClientRequest } from "@rental-os/multimodal-core/client-orders";
import { createSettlementsClientPort, SETTLEMENT_CLIENT_ROUTES } from "@rental-os/multimodal-core/client-settlements";
import { TRANSPORT_CLIENT_ROUTES } from "../transport";

export const customerStatementOrderRoute = SETTLEMENT_CLIENT_ROUTES.statement;
const Id = z.string().uuid(), Parties = z.object({ enterpriseId: Id, customerId: Id });
const StatementBasis = Parties.extend({ recordId: Id, revision: z.number().int().positive() }).strict();
const LineTarget = Parties.extend({ businessKind: z.enum(["transport", "service"]), businessId: Id }).strict();

export function customerStatementOrderLines(request: ClientPageRequest, page: ClientPageData) {
  let raw: unknown;
  try { raw = JSON.parse(page.actionBasis ?? "null"); } catch { return []; }
  const basis = StatementBasis.safeParse(raw);
  if (!basis.success || basis.data.recordId !== request.params.id || basis.data.enterpriseId !== request.params.enterpriseId
    || basis.data.customerId !== request.params.customerId) return [];
  // 正式账单客户端以原费用号标识费用行，其他摘要项使用固定非费用键。
  const rows = page.items.filter(item => Id.safeParse(item.id).success), counts = new Map<string, number>();
  for (const item of rows) counts.set(item.id, (counts.get(item.id) ?? 0) + 1);
  return rows.map((item, index) => {
    const routeId = item.destination?.routeId, parsed = LineTarget.safeParse(item.destination?.params);
    const target = counts.get(item.id) === 1 && (routeId === SETTLEMENT_CLIENT_ROUTES.business || routeId === `multimodal.${SETTLEMENT_CLIENT_ROUTES.business}`)
      && parsed.success && parsed.data.enterpriseId === basis.data.enterpriseId && parsed.data.customerId === basis.data.customerId ? parsed.data : undefined;
    return { id: item.id, position: index + 1, title: item.title, target };
  });
}

export async function readCustomerStatementOrder(http: OrdersClientRequest, request: ClientPageRequest, page: ClientPageData,
  chargeId: string, scope: ClientScope, lifetime: ClientLifetime): Promise<{ status: "changed" } | { status: "available"; orderId: string }> {
  lifetime.assertCurrent();
  if (scope.principal.audience !== "client") throw new ClientError("denied");
  const target = customerStatementOrderLines(request, page).find(row => row.id === chargeId)?.target;
  if (!target) throw new ClientError("denied");
  const fresh = await createSettlementsClientPort(http).statement(request, scope, lifetime);
  lifetime.assertCurrent();
  const current = customerStatementOrderLines(request, fresh).find(row => row.id === chargeId)?.target;
  if (fresh.actionBasis !== page.actionBasis || !current || current.businessKind !== target.businessKind || current.businessId !== target.businessId)
    return { status: "changed" };
  let observed = false;
  await createOrdersClientPort(http, { orderItems(order) {
    if (order.id !== target.businessId || order.kind !== target.businessKind || order.tenantId !== scope.principal.tenantId
      || order.customerUserId !== scope.principal.subjectId || order.enterpriseId !== target.enterpriseId || order.customerId !== target.customerId)
      throw new ClientError("denied");
    observed = true;
    return [];
  } }).order({ params: { id: target.businessId }, search: "" }, scope, lifetime);
  lifetime.assertCurrent();
  if (!observed) throw new ClientError("unavailable");
  return { status: "available", orderId: target.businessId };
}

export function CustomerStatementOrderLinks({ context, http }: { context: ClientPageSupplementContext; http: OrdersClientRequest }) {
  const { view, routeId, generation, request, page, disabled } = context;
  const session = view.getSnapshot().session, owner = session.status === "authenticated" ? clientScopeKey(session.scope) : "";
  const heading = useId(), slot = `statement-order-link:${generation}:${routeId}`;
  const live = useRef({ page, disabled }); live.current = { page, disabled };
  const running = useRef<symbol | undefined>(undefined);
  const [pending, setPending] = useState<string>();
  const [notice, setNotice] = useState<{ page: ClientPageData; position: number; status: "changed" | "unavailable" }>();
  const orderRoute = routeId.startsWith("multimodal.") ? `multimodal.${TRANSPORT_CLIENT_ROUTES.order}` : TRANSPORT_CLIENT_ROUTES.order;
  const registered = view.runtime.routes.some(route => route.id === orderRoute);
  const current = () => {
    const now = view.getSnapshot();
    return live.current.page === page && !live.current.disabled && now.generation === generation && now.destination?.routeId === routeId
      && now.page.status === "ready" && now.page.data === page && !now.busy && now.session.status === "authenticated"
      && now.session.scope.principal.audience === "client" && clientScopeKey(now.session.scope) === owner;
  };
  useEffect(() => () => { running.current = undefined; view.runtime.cancel(slot); }, [view, slot]);
  async function open(chargeId: string, position: number) {
    if (!current() || !registered || running.current) return;
    const attempt = Symbol(); running.current = attempt; setPending(chargeId); setNotice(undefined);
    const stop = view.subscribe(() => { if (!current()) view.runtime.cancel(slot); });
    try {
      const result = await view.runtime.withAccess(routeId, "page", slot,
        (scope, life) => readCustomerStatementOrder(http, request, page, chargeId, scope, life), undefined, { request });
      if (running.current !== attempt || !current()) return;
      if (result.status === "changed") { setNotice({ page, position, status: result.status }); return; }
      view.runtime.find(orderRoute);
      // 沿公共外壳的 hash 导航，保留账单原表单的未保存保护和目标页准入。
      window.location.hash = clientHash({ routeId: orderRoute, params: { id: result.orderId } });
    } catch {
      if (running.current === attempt && current()) setNotice({ page, position, status: "unavailable" });
    } finally {
      stop();
      if (running.current === attempt) { running.current = undefined; setPending(undefined); }
    }
  }
  const rows = customerStatementOrderLines(request, page);
  if (!rows.length || !owner || !registered) return null;
  const en = context.locale !== "zh-CN";
  const rowTitle = (row: typeof rows[number]) => en ? `Line ${row.position} · ${row.title}` : `第 ${row.position} 行 · ${row.title}`;
  const label = (kind: "transport" | "service") => kind === "service"
    ? en ? "View service order" : "查看原服务订单" : en ? "View transport order" : "查看原运输订单";
  const checking = en ? "Checking order…" : "正在核对订单…";
  return <section aria-labelledby={heading}>
    <h2 id={heading}>{en ? "Orders by statement line" : "按费用行查看原订单"}</h2>
    <ul className="zc-items">{rows.map(row => <li key={row.position}>
      <div><h2>{rowTitle(row)}</h2>{!row.target && <p>{en ? "No original order link is available for this line." : "本行未提供可核对的原订单关联。"}</p>}</div>
      {row.target && <button type="button" disabled={disabled || !!pending} aria-label={`${rowTitle(row)} · ${label(row.target.businessKind)}`}
        onClick={() => void open(row.id, row.position)}>{pending === row.id ? checking : label(row.target.businessKind)}</button>}
    </li>)}</ul>
    {pending && <p role="status" className="zc-status">{checking}</p>}
    {notice?.page === page && <p role="status" className="zc-status">{notice.status === "changed"
      ? en ? "The statement has changed. Refresh before opening the original order." : "账单已变化，请刷新后再打开原订单。"
      : en ? `The original order for line ${notice.position} is unavailable.` : `暂时无法查看第 ${notice.position} 行的原订单。`}</p>}
  </section>;
}
