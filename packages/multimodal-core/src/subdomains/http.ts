/** 浏览器与普通HTTP登记共用的静态路由贡献；不加载服务工厂、Nest或原仓储。 */
import { MULTIMODAL_CARRIER_LOGISTICS_HTTP } from "../integrations/carrier-logistics/http";
import { MULTIMODAL_REFUND_APPLICATION_HTTP } from "../settlements/refund-applications/module-http";
import { INVOICE_RED_CORRECTION_TASK_HTTP } from "../invoices/red-correction-tasks/http";
import { MULTIMODAL_PREPAID_BALANCE_HTTP } from "../settlements/prepaid-balances/module-http";
import { MULTIMODAL_PUBLISHING_READ_HTTP } from "../communications/publishing/module-http";
import { MULTIMODAL_SMS_DELIVERY_HTTP } from "../communications/delivery/module-http";
import { MULTIMODAL_SUPPORT_REPLY_DRAFT_HTTP } from "../communications/support-drafts/module-http";
import { MULTIMODAL_KNOWLEDGE_BINDING_HTTP } from "../knowledge-bindings/module-http";
import { MULTIMODAL_EVENT_WORK_ITEMS_HTTP } from "../communications/work-items/http";
import { STATEMENT_DISPUTE_HTTP } from "../settlements/statement-disputes/http";
import { INVOICE_MAINTENANCE_HTTP } from "../invoices/customer-maintenance-module-http";
import { MULTIMODAL_TRUNK_FAILURE_HTTP } from "../orders/trunk-failure-http";

import { CUSTOMER_BENEFIT_RETURN_HTTP } from "../benefits/customer-returns/http";

import { PORTAL_SCHEDULING_HTTP } from "../portal-scheduling-http";
const portalSchedulingHttp = { id: "portal-scheduled-publishing", http: PORTAL_SCHEDULING_HTTP } as const;
import { MULTIMODAL_BENEFIT_CUSTOMER_READ_HTTP } from "../benefits/customer-reads/module-http";
const benefitCustomerReadHttp = { id: "benefits-customer-reads", http: MULTIMODAL_BENEFIT_CUSTOMER_READ_HTTP } as const;

import { EXCEPTIONS_MODULE_HTTP } from "../exceptions/module-http";
import { DELIVERY_ATTACHMENT_HTTP } from "../attachments/delivery-http";
const deliveryAttachmentHttp = { id: "attachments-delivery-receipts", http: DELIVERY_ATTACHMENT_HTTP } as const;
import { CLAIM_ACCOUNTING_HTTP } from "../settlements/claim-accounting/http";
const claimAccountingHttp: { readonly id: "finance-claim-accounting"; readonly http: typeof CLAIM_ACCOUNTING_HTTP } = { id: "finance-claim-accounting", http: CLAIM_ACCOUNTING_HTTP };
import { MULTIMODAL_TRANSPORT_EVENT_DRAFT_HTTP } from "../waybills/event-drafts/http-contracts";
import { SETTLEMENT_MOVEMENT_FUNDING_HTTP } from "../settlements/movement-funding/http";
import { SETTLEMENT_MOVEMENT_IMPORT_HTTP } from "./movement-import-http";
import { CARRIER_CONNECTION_SCOPE_HTTP } from "../integrations/carrier-webhook-management/connection-scopes/http";
import { INVOICE_REQUEST_SPLIT_HTTP } from "../invoices/request-splits/http";
const invoiceRequestSplitHttp = { id: "finance-invoice-request-splits", http: INVOICE_REQUEST_SPLIT_HTTP } as const;
const carrierConnectionScopeHttp = { id: "carrier-connection-scopes", http: CARRIER_CONNECTION_SCOPE_HTTP } as const;
const settlementMovementFundingHttp = { id: "finance-movement-funding", http: SETTLEMENT_MOVEMENT_FUNDING_HTTP } as const;
const settlementMovementImportHttp = { id: "finance-bank-voucher-import", http: SETTLEMENT_MOVEMENT_IMPORT_HTTP } as const;
const transportEventDraftHttp: { readonly id: "transport-event-drafts"; readonly http: typeof MULTIMODAL_TRANSPORT_EVENT_DRAFT_HTTP } = { id: "transport-event-drafts", http: MULTIMODAL_TRANSPORT_EVENT_DRAFT_HTTP };

const exceptionsHttp: { readonly id: "waybills-handovers-exceptions"; readonly http: typeof EXCEPTIONS_MODULE_HTTP } = { id: "waybills-handovers-exceptions", http: EXCEPTIONS_MODULE_HTTP } as const;

const carrierLogisticsHttp = {
  id: "carrier-logistics", http: MULTIMODAL_CARRIER_LOGISTICS_HTTP
} as const;
const refundApplicationHttp = { id: "finance-refund-applications", http: MULTIMODAL_REFUND_APPLICATION_HTTP } as const;
const invoiceRedCorrectionHttp = { id: "finance-invoice-red-correction-tasks", http: INVOICE_RED_CORRECTION_TASK_HTTP } as const;
const prepaidBalanceHttp = { id: "finance-prepaid-balances", http: MULTIMODAL_PREPAID_BALANCE_HTTP } as const;
const publishingReadHttp = { id: "communications-publishing-reads", http: MULTIMODAL_PUBLISHING_READ_HTTP } as const;
const smsDeliveryHttp = { id: "communications-sms-delivery", http: MULTIMODAL_SMS_DELIVERY_HTTP } as const;
const supportReplyDraftHttp = { id: "communications-support-reply-drafts", http: MULTIMODAL_SUPPORT_REPLY_DRAFT_HTTP } as const;
const knowledgeBindingHttp = { id: "knowledge-bindings", http: MULTIMODAL_KNOWLEDGE_BINDING_HTTP } as const;
const eventWorkItemsHttp = { id: "communications-work-items", http: MULTIMODAL_EVENT_WORK_ITEMS_HTTP } as const;
const statementDisputeHttp = { id: "finance-statement-disputes", http: STATEMENT_DISPUTE_HTTP } as const;
const invoiceMaintenanceHttp = { id: "invoices-customer-maintenance", http: INVOICE_MAINTENANCE_HTTP } as const;
const trunkFailureHttp = { id: "orders-trunk-failure", http: MULTIMODAL_TRUNK_FAILURE_HTTP } as const;
const customerBenefitReturnHttp = { id: "benefits-customer-returns", http: CUSTOMER_BENEFIT_RETURN_HTTP } as const;
export const MULTIMODAL_SUBDOMAIN_HTTP_MODULES: readonly [
  typeof invoiceRequestSplitHttp, typeof carrierConnectionScopeHttp, typeof settlementMovementImportHttp, typeof settlementMovementFundingHttp, typeof transportEventDraftHttp, typeof claimAccountingHttp, typeof deliveryAttachmentHttp, typeof exceptionsHttp, typeof carrierLogisticsHttp, typeof refundApplicationHttp, typeof invoiceRedCorrectionHttp,
  typeof prepaidBalanceHttp, typeof publishingReadHttp, typeof smsDeliveryHttp, typeof supportReplyDraftHttp, typeof knowledgeBindingHttp, typeof eventWorkItemsHttp, typeof statementDisputeHttp, typeof invoiceMaintenanceHttp, typeof trunkFailureHttp, typeof customerBenefitReturnHttp, typeof portalSchedulingHttp, typeof benefitCustomerReadHttp
] = [invoiceRequestSplitHttp, carrierConnectionScopeHttp, settlementMovementImportHttp, settlementMovementFundingHttp, transportEventDraftHttp, claimAccountingHttp, deliveryAttachmentHttp, exceptionsHttp, carrierLogisticsHttp, refundApplicationHttp, invoiceRedCorrectionHttp, prepaidBalanceHttp, publishingReadHttp, smsDeliveryHttp, supportReplyDraftHttp, knowledgeBindingHttp, eventWorkItemsHttp, statementDisputeHttp, invoiceMaintenanceHttp, trunkFailureHttp, customerBenefitReturnHttp, portalSchedulingHttp, benefitCustomerReadHttp];
export const MULTIMODAL_SUBDOMAIN_HTTP: typeof INVOICE_REQUEST_SPLIT_HTTP & typeof CARRIER_CONNECTION_SCOPE_HTTP & typeof SETTLEMENT_MOVEMENT_IMPORT_HTTP & typeof SETTLEMENT_MOVEMENT_FUNDING_HTTP & typeof MULTIMODAL_TRANSPORT_EVENT_DRAFT_HTTP & typeof CLAIM_ACCOUNTING_HTTP & typeof DELIVERY_ATTACHMENT_HTTP & typeof EXCEPTIONS_MODULE_HTTP & typeof MULTIMODAL_CARRIER_LOGISTICS_HTTP & typeof MULTIMODAL_REFUND_APPLICATION_HTTP & typeof INVOICE_RED_CORRECTION_TASK_HTTP & typeof MULTIMODAL_PREPAID_BALANCE_HTTP & typeof MULTIMODAL_PUBLISHING_READ_HTTP & typeof MULTIMODAL_SMS_DELIVERY_HTTP & typeof MULTIMODAL_SUPPORT_REPLY_DRAFT_HTTP & typeof MULTIMODAL_KNOWLEDGE_BINDING_HTTP & typeof MULTIMODAL_EVENT_WORK_ITEMS_HTTP & typeof STATEMENT_DISPUTE_HTTP & typeof INVOICE_MAINTENANCE_HTTP & typeof MULTIMODAL_TRUNK_FAILURE_HTTP & typeof CUSTOMER_BENEFIT_RETURN_HTTP & typeof PORTAL_SCHEDULING_HTTP & typeof MULTIMODAL_BENEFIT_CUSTOMER_READ_HTTP = Object.assign({},
  ...MULTIMODAL_SUBDOMAIN_HTTP_MODULES.map(module => module.http));
