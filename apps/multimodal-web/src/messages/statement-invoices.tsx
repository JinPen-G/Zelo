/** 从本人账单的原费用回查已存在的开票申请及其原票；申请和税票各用原服务事实。 */
import { useEffect, useId, useRef, useState } from "react";
import { z } from "zod";
import { ClientError, clientScopeKey, type ClientItem, type ClientLifetime, type ClientPageData, type ClientPageRequest, type ClientScope } from "@rental-os/platform-client-contracts";
import { clientHash } from "@rental-os/platform-client-web";
import type { ClientPageSupplementContext } from "@rental-os/platform-client-web/customer";
import type { OrdersClientRequest } from "@rental-os/multimodal-core/client-orders";
import { INVOICE_CLIENT_ROUTES } from "@rental-os/multimodal-core/client-invoices";
import { createSettlementsClientPort } from "@rental-os/multimodal-core/client-settlements";
import { createCustomerBusinessPorts } from "../client-business";
import { customerStatementOrderLines } from "./statement-orders";

const routes = INVOICE_CLIENT_ROUTES;
const Id = z.string().uuid(), Business = z.object({ kind: z.enum(["transport", "service"]), id: Id });
// 仅读取正式票据客户端已解码结果用于关联定位的字段。
const InvoiceReferences = z.object({
  requests: z.array(z.object({ id: Id, documentId: Id.nullable(), lines: z.array(z.object({ chargeId: Id, business: Business })) })),
  invoices: z.array(z.object({ id: Id, documentId: Id, attachmentTargets: z.array(z.object({ scene: z.string(), id: Id, enterpriseId: Id })).optional() }))
});
type Line = ReturnType<typeof customerStatementOrderLines>[number];
type Link = Pick<ClientItem, "title" | "status"> & { route: typeof routes.request | typeof routes.book; params: { enterpriseId: string; customerId: string; id: string } };

export async function readCustomerStatementInvoiceRecords(http: OrdersClientRequest, request: ClientPageRequest, page: ClientPageData,
  chargeId: string, scope: ClientScope, lifetime: ClientLifetime): Promise<Link[]> {
  lifetime.assertCurrent();
  if (scope.principal.audience !== "client") throw new ClientError("denied");
  const selected = customerStatementOrderLines(request, page).find(row => row.id === chargeId)?.target;
  if (!selected) throw new ClientError("denied");
  const fresh = await createSettlementsClientPort(http).statement(request, scope, lifetime);
  const current = customerStatementOrderLines(request, fresh).find(row => row.id === chargeId)?.target;
  const { enterpriseId, customerId, businessKind, businessId } = selected;
  if (fresh.actionBasis !== page.actionBasis || !current || current.enterpriseId !== enterpriseId || current.customerId !== customerId
    || current.businessKind !== businessKind || current.businessId !== businessId) throw new ClientError("stale");

  const path = `/enterprises/${enterpriseId}/customers/${customerId}/invoices`;
  let raw: unknown;
  const { invoices } = createCustomerBusinessPorts({ async request(route, input, life) {
    if (route !== path || input.method !== "get" || input.query?.kind !== businessKind || input.query.id !== businessId) throw new ClientError("denied");
    raw = await http.request(route, input, life);
    return raw;
  } });
  const report = await invoices.business({ params: { enterpriseId, customerId, businessKind, businessId }, search: "" }, scope, lifetime);
  lifetime.assertCurrent();
  const refs = InvoiceReferences.parse(raw);
  const requests = refs.requests.filter(record => record.lines.some(line => line.chargeId === chargeId
    && line.business.kind === businessKind && line.business.id === businessId));
  const byId = new Map(report.items.map(item => [item.id, item]));
  const link = (route: Link["route"], id: string): Link[] => {
    const item = byId.get(`${route === routes.request ? "request" : "book"}-${id}`), target = item?.destination?.params;
    if (!item || item.destination?.routeId !== route || target?.id !== id || target.enterpriseId !== enterpriseId || target.customerId !== customerId) return [];
    return [{ route, params: { id, enterpriseId, customerId }, title: item.title, status: item.status }];
  };
  if (byId.size !== report.items.length) throw new ClientError("unavailable");
  // 账簿的原申请目标和申请的原票文档必须相符；同合同、金额或付款状态都不能建立票据关系。
  return [...requests.flatMap(record => link(routes.request, record.id)),
    ...refs.invoices.filter(book => requests.some(record => record.documentId === book.documentId
      && book.attachmentTargets?.some(target => target.scene === "invoice_request" && target.id === record.id && target.enterpriseId === enterpriseId)))
      .flatMap(book => link(routes.book, book.id))];
}

export function CustomerStatementInvoiceLinks({ context, http }: { context: ClientPageSupplementContext; http: OrdersClientRequest }) {
  const { view, routeId, generation, request, page, disabled, locale } = context;
  const session = view.getSnapshot().session, scope = session.status === "authenticated" ? session.scope : undefined;
  const owner = scope ? clientScopeKey(scope) : "", heading = useId(), slot = `statement-invoices:${generation}:${routeId}`;
  const live = useRef({ page, disabled }); live.current = { page, disabled };
  const running = useRef<symbol | undefined>(undefined);
  const [pending, setPending] = useState<string>();
  const [result, setResult] = useState<{ page: ClientPageData; owner: string; rowId: string; links: Link[] }>();
  const [failure, setFailure] = useState<{ page: ClientPageData; owner: string; changed: boolean }>();
  const prefix = routeId.startsWith("multimodal.") ? "multimodal." : "";
  const registered = (route: Link["route"]) => view.runtime.routes.some(target => target.id === `${prefix}${route}`);
  const current = () => {
    const now = view.getSnapshot();
    return live.current.page === page && !live.current.disabled && now.generation === generation && now.destination?.routeId === routeId
      && now.page.status === "ready" && now.page.data === page && !now.busy && now.session.status === "authenticated"
      && now.session.scope.principal.audience === "client" && clientScopeKey(now.session.scope) === owner;
  };
  useEffect(() => () => { running.current = undefined; view.runtime.cancel(slot); }, [view, slot]);
  async function read(row: Line, chosen?: Link) {
    if (!scope || !current() || running.current || (chosen && !registered(chosen.route))) return;
    const attempt = Symbol(); running.current = attempt; setPending(row.id); setFailure(undefined);
    if (!chosen) setResult(undefined);
    const lifetime = view.runtime.captureLifetime(slot);
    const stop = view.subscribe(() => { if (!current()) view.runtime.cancel(slot); });
    try {
      const links = (await readCustomerStatementInvoiceRecords(http, request, page, row.id, scope, lifetime)).filter(item => registered(item.route));
      if (running.current !== attempt || !current()) return;
      if (chosen) {
        const target = links.find(item => item.route === chosen.route && item.params.id === chosen.params.id
          && item.params.enterpriseId === chosen.params.enterpriseId && item.params.customerId === chosen.params.customerId);
        if (!target) throw new ClientError("unavailable");
        const destination = `${prefix}${target.route}`;
        view.runtime.find(destination);
        // 保留公共外壳离开有未保存更改页面时的确认和目标页准入。
        window.location.hash = clientHash({ routeId: destination, params: target.params });
      }
      setResult({ page, owner, rowId: row.id, links });
    } catch (error) {
      if (running.current === attempt && current()) {
        setResult(undefined);
        setFailure({ page, owner, changed: error instanceof ClientError && error.code === "stale" });
      }
    } finally {
      stop();
      if (running.current === attempt) { running.current = undefined; setPending(undefined); }
    }
  }

  const rows = customerStatementOrderLines(request, page).filter(row => row.target);
  if (!owner || !rows.length || (!registered(routes.request) && !registered(routes.book))) return null;
  const en = locale === "en-US", shown = result?.page === page && result.owner === owner && current() ? result : undefined;
  return <section aria-labelledby={heading}>
    <h2 id={heading}>{en ? "Invoice requests and original invoices" : "开票申请与原票"}</h2>
    <ul className="zc-items">{rows.map(row => {
      const title = en ? `Line ${row.position} · ${row.title}` : `第 ${row.position} 行 · ${row.title}`;
      return <li key={row.id}><div><h3>{title}</h3>
        {shown?.rowId === row.id && (shown.links.length ? <ul>{shown.links.map(item => <li key={`${item.route}:${item.params.id}`}>
          <button type="button" disabled={disabled || !!pending} onClick={() => void read(row, item)}>
            {item.route === routes.request ? item.title : en ? `Original invoice · ${item.title}` : `原票 · ${item.title}`}
          </button>{item.status && <span> · {item.status}</span>}
        </li>)}</ul> : <p role="status">{en ? "No invoice request or original invoice could be linked to this charge." : "本行暂无可核对的开票申请或原票。"}</p>)}
      </div><button type="button" disabled={disabled || !!pending} onClick={() => void read(row)} aria-label={`${title} · ${en ? "Check invoices" : "核对票据"}`}>
        {pending === row.id ? en ? "Checking…" : "正在核对…" : en ? "Check invoices" : "核对本行票据"}
      </button></li>;
    })}</ul>
    {failure?.page === page && failure.owner === owner && current() && <p className="zc-status" role="status">{failure.changed
      ? en ? "The statement has changed. Refresh before checking invoices." : "账单已变化，请刷新后再核对票据。"
      : en ? "The linked invoice records are unavailable." : "关联的开票申请或原票暂不可读。"}</p>}
  </section>;
}
