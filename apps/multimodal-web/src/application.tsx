/** 新货主官网的正式客户端装配。身份/准入由真实client权威注入；不提供operator或恒真后备。 */
import { createClientRuntime, createClientView, type ClientAccessPort, type ClientContribution,
  type ClientOperationStore, type ClientSessionPort, type ClientRoute } from "@rental-os/platform-client-contracts";
import { CustomerWebsite } from "@rental-os/platform-client-web/customer";
import type { ClientShellProps } from "@rental-os/platform-client-web/customer";
import { createOrdersClientPort, type OrdersClientRequest } from "@rental-os/multimodal-core/client-orders";
import { createBookingsClientPort } from "@rental-os/multimodal-core/client-bookings";
import { createTransportTrackingClientPort } from "@rental-os/multimodal-core/client-tracking";
import { transportTrackingClientRoutes, orderWithTracking } from "./transport/tracking";
import { transportClientRoutes } from "./transport";
import { bookingClientRoutes } from "./transport/bookings";
import { createExceptionsClientPort, EXCEPTIONS_CLIENT_ROUTES } from "@rental-os/multimodal-core/client-exceptions";
import { exceptionsClientRoutes } from "./transport/exceptions";
import { deliveryReceiptFileDestination } from "./transport/receipt-file";
import { createMultimodalFinanceRoutes } from "./finance/contribution";
import { refundApplicationsClientRoutes } from "./finance/refund-applications";
import { prepaidBalancesClientRoutes } from "./finance/prepaid-balances";
import { benefitReturnClientRoutes } from "./finance/benefit-returns";
import { statementDisputeClientRoutes } from "./finance/statement-disputes";
import { createStatementDisputeClientPort } from "@rental-os/multimodal-core/client-statement-disputes";
import { createInvoiceRequestSplitClientPort } from "@rental-os/multimodal-core/client-invoice-splits";
import { invoiceRequestSplitClientRoutes } from "./finance/invoice-splits";
import { createCustomerBusinessPorts, namespaceMultimodalWebsite, type InvoiceClientFiles } from "./client-business";
import { attachmentClientRoutes } from "./attachments/routes";
import { createCustomerAttachmentSlots } from "./attachments/assembly";
import type { CustomerAttachmentServices } from "./attachments/runtime";
import { createPortalClientPort } from "@rental-os/multimodal-core/client-portal";
import { createCustomerCommunicationClientRoutes } from "@rental-os/multimodal-core/client-communications";
import { suggestionRewardDestination } from "@rental-os/multimodal-core/client-benefits";
import { createCustomerMessagesConsumer } from "./messages/customer";
import { createMessagesPublishingContribution } from "./messages";
import { createCustomerEventWorkItemsSlots } from "./messages/work-items";
import { portalClientRoutes } from "./portal/client";
import { createCustomerProfileContribution } from "./profile";
import "@rental-os/platform-client-web/styles.css";
/** HTTP由真实宿主按会话及Core范围提供，客户端只消费已登记的订单动作。 */
export function createMultimodalCustomerContribution(http: OrdersClientRequest, session: ClientSessionPort, files?: InvoiceClientFiles, attachments?: CustomerAttachmentServices): ClientContribution {
  const business = createCustomerBusinessPorts(http, files), orders = createOrdersClientPort(http), invoiceSplits = createInvoiceRequestSplitClientPort(http);
  const financeRoutes = [...createMultimodalFinanceRoutes({ ...business.settlements, ...business.benefits }, { ...business.invoices, request: invoiceSplits.withRequestSplitEntry(business.invoices.request) }),
    ...invoiceRequestSplitClientRoutes(invoiceSplits.family),
    ...refundApplicationsClientRoutes(business.refundApplications), ...prepaidBalancesClientRoutes(business.prepaidBalances),
    ...statementDisputeClientRoutes(createStatementDisputeClientPort(http)), ...benefitReturnClientRoutes(business.benefitReturns.benefitReturns)]
    .map(route => files || route.id !== "finance-invoice" ? route : { ...route, actions: [] });
  return { coreId: "multimodal", version: "0.1.0", audience: "client", routes: [
    ...createCustomerMessagesConsumer(createCustomerCommunicationClientRoutes(http, { suggestionRewardDestination }), session).contribution.routes,
    ...createMessagesPublishingContribution(http).routes,
    ...portalClientRoutes(createPortalClientPort(http)),
    ...createCustomerProfileContribution(http, session).routes,
    ...(attachments ? attachmentClientRoutes(attachments, attachments.bridge) : []),
    ...transportClientRoutes({ ...orders, order: orderWithTracking(orderWithExceptions(orders.order)) }), ...transportTrackingClientRoutes(createTransportTrackingClientPort(http)), ...bookingClientRoutes(createBookingsClientPort(http)),
    ...exceptionsClientRoutes(createExceptionsClientPort(http, attachments ? { deliveryReceiptFileDestination } : {})), business.financeHub, ...financeRoutes
  ] };
}
/** 先取得本人原合同，再提供该合同的签收、异常与履约导航。 */
function orderWithExceptions(load: ClientRoute["load"]): ClientRoute["load"] {
  return async (request, scope, lifetime) => {
    const page = await load(request, scope, lifetime); lifetime.assertCurrent();
    return { ...page, items: [...page.items,
      { id: "transport-exceptions", title: "办理本合同签收与异常", destination: { routeId: EXCEPTIONS_CLIENT_ROUTES.workspace, params: { id: request.params.id } } },
      { id: "transport-fulfillment", title: "查看本合同履约数量", destination: { routeId: EXCEPTIONS_CLIENT_ROUTES.fulfillment, params: { id: request.params.id } } }] };
  };
}
export function createMultimodalWebsite(input: {
  session: ClientSessionPort; access: ClientAccessPort; operations: ClientOperationStore;
  contribution: ClientContribution;
  attachments?: CustomerAttachmentServices;
  messageWorkItems?: OrdersClientRequest;
}) {
  if (input.contribution.coreId !== "multimodal" || input.contribution.audience !== "client")
    throw new Error("多式联运官网只接受本Core的正式货主贡献");
  const registered = namespaceMultimodalWebsite(input.contribution, input.access, input.operations);
  const runtime = createClientRuntime({ surface: "customer-web", session: input.session, access: registered.access,
    contributions: [registered.contribution] });
  const view = createClientView(runtime, registered.operations);
  const attachmentSlots: Pick<ClientShellProps, "renderActionField" | "renderPageSupplement"> = input.attachments ? createCustomerAttachmentSlots(input.attachments) : {};
  const messageSlots: Pick<ClientShellProps, "renderPageSupplement"> = input.messageWorkItems ? createCustomerEventWorkItemsSlots(input.messageWorkItems) : {};
  const slots: Pick<ClientShellProps, "renderActionField" | "renderPageSupplement"> = { ...attachmentSlots,
    renderPageSupplement: context => messageSlots.renderPageSupplement?.(context) ?? attachmentSlots.renderPageSupplement?.(context) };
  const Website = () => <CustomerWebsite view={view} brand={{ name: "多式联运 · 货主中心" }} initialLocale="zh-CN" {...slots} />;
  return { Website, view, dispose: () => { view.dispose(); runtime.dispose(); } };
}
