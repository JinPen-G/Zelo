/** 运输客户页面贡献；宿主注入原client业务适配，沿公共页面寿命、未保存保护和原操作恢复，不创建身份或HTTP客户端。 */
import { ClientError, type ClientAction, type ClientActionField, type ClientContribution, type ClientOperationReference, type ClientRoute, type ClientText } from "@rental-os/platform-client-contracts";
export const TRANSPORT_CLIENT_ROUTES = { demands: "transport-demands", demand: "transport-demand", transportDraft: "transport-draft", serviceDraft: "service-draft",
  quotes: "transport-quotes", quote: "transport-quote", orders: "transport-orders", order: "transport-order", delivery: "service-delivery", recurring: "transport-recurring" } as const;
export interface MultimodalTransportClientPort {
  demands: ClientRoute["load"]; demand: ClientRoute["load"]; transportDraft: ClientRoute["load"]; serviceDraft: ClientRoute["load"];
  quotes: ClientRoute["load"]; quote: ClientRoute["load"]; orders: ClientRoute["load"]; order: ClientRoute["load"]; delivery: ClientRoute["load"]; recurring: ClientRoute["load"];
  prepareTransportDraft: ClientAction["prepare"]; prepareServiceDraft: ClientAction["prepare"];
  prepareSubmitDemand: ClientAction["prepare"]; prepareWithdrawDemand: ClientAction["prepare"]; prepareAcceptQuote: ClientAction["prepare"];
  prepareCustomerSignature: ClientAction["prepare"]; prepareConfirmService: ClientAction["prepare"]; prepareDisputeService: ClientAction["prepare"];
  readReceipt: ClientAction["readReceipt"];
}
export const text = (zh: string, en: string): ClientText => ({ "zh-CN": zh, "en-US": en });
export const field = (name: string, label: string, english: string, required = true, multiline = false, maxLength = 2000): ClientActionField => ({
  name, label: text(label, english), required, kind: multiline ? "textarea" : "text", maxLength
});
const evidence = field("evidence", "办理依据与说明", "Evidence and explanation", true, true);
const same = (left: ClientOperationReference, right: ClientOperationReference) => left.coreId === right.coreId && left.routeId === right.routeId && left.actionId === right.actionId
  && left.operationKey === right.operationKey && left.targetId === right.targetId;
export function action(routeId: string, id: string, label: ClientText, fields: readonly ClientActionField[], prepare: ClientAction["prepare"], port: Pick<MultimodalTransportClientPort, "readReceipt">): ClientAction {
  return { id, label, fields, prepare: async (request, values, scope, lifetime) => {
    lifetime.assertCurrent();
    if (scope.principal.audience !== "client") throw new ClientError("denied");
    const prepared = await prepare(request, values, scope, lifetime); lifetime.assertCurrent();
    const reference = Object.freeze({ ...prepared.reference });
    if (reference.coreId !== "multimodal" || reference.routeId !== routeId || reference.actionId !== id || !reference.operationKey || !reference.targetId) throw new ClientError("unavailable");
    return { reference, execute: async current => {
      current.assertCurrent(); const result = await prepared.execute(current); current.assertCurrent();
      if (!same(result.reference, reference)) throw new ClientError("unavailable"); return result;
    } };
  }, readReceipt: async (reference, scope, lifetime) => {
    lifetime.assertCurrent(); if (scope.principal.audience !== "client" || reference.coreId !== "multimodal" || reference.routeId !== routeId || reference.actionId !== id) throw new ClientError("denied");
    const result = await port.readReceipt(reference, scope, lifetime); lifetime.assertCurrent();
    if (!same(result.reference, reference)) throw new ClientError("unavailable"); return result;
  } };
}
export function route(id: string, label: ClientText, load: ClientRoute["load"], navigation = false, actions: ClientAction[] = []): ClientRoute {
  return { id, label, navigation, searchable: false, actions, load: async (request, scope, lifetime) => {
    lifetime.assertCurrent(); if (scope.principal.audience !== "client") throw new ClientError("denied");
    const result = await load(request, scope, lifetime); lifetime.assertCurrent(); return result;
  } };
}
const address = (prefix: string, label: string): ClientActionField[] => [field(`${prefix}Region`, `${label}地区`, `${label} region`), field(`${prefix}Address`, `${label}详细地址`, `${label} address`),
  field(`${prefix}ContactName`, `${label}联系人`, `${label} contact`), field(`${prefix}ContactPhone`, `${label}联系电话`, `${label} phone`)];
export function transportClientRoutes(port: MultimodalTransportClientPort): ClientContribution["routes"] {
  const ids = TRANSPORT_CLIENT_ROUTES;
  return [
    route(ids.demands, text("我的需求", "My requests"), port.demands, true),
    route(ids.demand, text("需求与询价", "Request and inquiry"), port.demand, false, [
      action(ids.demand, "submit-demand", text("确认向所选企业或平台提交询价", "Confirm inquiry to selected enterprise or intake pool"), [evidence], port.prepareSubmitDemand, port),
      action(ids.demand, "withdraw-demand", text("撤回未成交需求", "Withdraw unaccepted request"), [evidence], port.prepareWithdrawDemand, port)
    ]),
    route(ids.transportDraft, text("运输需求草稿", "Transport request draft"), port.transportDraft, false, [action(ids.transportDraft, "save-transport-draft", text("保存需求草稿", "Save request draft"), [
      field("cargoTitle", "货物名称", "Cargo name"), field("cargoCategory", "货物类别", "Cargo category"), field("quantity", "数量", "Quantity"), field("unit", "单位（吨／千克／立方米／件／箱／车）", "Unit (tonne/kg/m3/piece/container/vehicle)"),
      field("declaredValue", "申报价值（元，可留空待核）", "Declared value (CNY, optional)", false), field("cargoSaleValue", "货物售价（元，可留空）", "Cargo sale value (CNY, optional)", false),
      ...address("origin", "发货"), ...address("destination", "收货"), field("readyFrom", "备货开始（含时区时间）", "Cargo ready from (with timezone)"), field("readyUntil", "备货截止（含时区时间）", "Cargo ready until (with timezone)"),
      field("requestedArrivalAt", "要求到达（含时区时间）", "Requested arrival (with timezone)"), field("dangerousGoods", "危险品（是／否／待核）", "Dangerous goods (yes/no/unknown)"),
      field("coldChain", "冷链（是／否／待核）", "Cold chain (yes/no/unknown)"), field("oversize", "超限（是／否／待核）", "Oversize (yes/no/unknown)"), field("specialRequirements", "特殊要求", "Special requirements", false, true), evidence
    ], port.prepareTransportDraft, port)]),
    route(ids.serviceDraft, text("独立服务需求草稿", "Service request draft"), port.serviceDraft, false, [action(ids.serviceDraft, "save-service-draft", text("保存服务草稿", "Save service draft"), [
      field("serviceTitle", "服务名称", "Service name"), field("serviceCategory", "服务类型（保险服务／报关／仓储／装卸／其他）", "Service type (insurance/customs/storage/handling/other)"),
      field("quantity", "服务数量", "Quantity"), field("unit", "计量单位", "Unit"), field("description", "服务要求", "Service requirements", true, true), field("completionCondition", "完成条件", "Completion conditions", true, true),
      ...address("contact", "服务"), field("serviceFrom", "服务开始（含时区时间）", "Service starts (with timezone)"), field("serviceUntil", "服务截止（含时区时间）", "Service ends (with timezone)"), evidence
    ], port.prepareServiceDraft, port)]),
    route(ids.quotes, text("我的报价", "My quotations"), port.quotes, true),
    route(ids.quote, text("核对销售报价", "Review quotation"), port.quote, false, [action(ids.quote, "accept-quote", text("确认接受本版本报价", "Accept this quotation version"), [evidence], port.prepareAcceptQuote, port)]),
    route(ids.orders, text("我的合同订单", "My contract orders"), port.orders, true),
    route(ids.order, text("合同与履行", "Contract and fulfillment"), port.order, false, [action(ids.order, "register-customer-signature", text("登记已有客户签署", "Register customer signature evidence"), [
      field("signedBy", "真实签署人", "Signatory"), field("signedAt", "真实签署时间（含时区）", "Signed at (with timezone)"), field("method", "凭证方式（纸签／外部电子签）", "Evidence method (paper/external electronic)"), evidence
    ], port.prepareCustomerSignature, port)]),
    route(ids.delivery, text("核对独立服务回执", "Review service delivery"), port.delivery, false, [
      action(ids.delivery, "confirm-service", text("确认本次服务完成量", "Confirm delivered services"), [evidence], port.prepareConfirmService, port),
      action(ids.delivery, "dispute-service", text("对本次服务提出争议", "Dispute delivered services"), [evidence], port.prepareDisputeService, port)
    ]),
    route(ids.recurring, text("周期需求模板", "Recurring requests"), port.recurring)
  ];
}
