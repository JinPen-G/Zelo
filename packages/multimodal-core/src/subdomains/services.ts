/** 服务工厂静态聚合独立于HTTP/控制器声明，避免原仓储回读服务时提前求值模块。 */
import { createCarrierLogisticsServices, type CarrierLogisticsModuleContext,
  type CarrierLogisticsModuleServices } from "../integrations/carrier-logistics/services";
import { createRefundApplicationServices, type RefundApplicationModuleContext,
  type RefundApplicationModuleServices } from "../settlements/refund-applications/services";
import { createInvoiceRedCorrectionServices, type InvoiceRedCorrectionModuleContext,
  type InvoiceRedCorrectionModuleServices } from "../invoices/red-correction-tasks/services";
import { createPrepaidBalanceServices, type PrepaidBalanceModuleContext,
  type PrepaidBalanceModuleServices } from "../settlements/prepaid-balances/services";
import { createStatementDisputeServices, type StatementDisputeModuleContext,
  type StatementDisputeModuleServices } from "../settlements/statement-disputes/services";
import { createClaimAccountingServices, type ClaimAccountingModuleContext,
  type ClaimAccountingModuleServices } from "../settlements/claim-accounting/services";

import { createCustomerBenefitReturnServices, type CustomerBenefitReturnContext, type CustomerBenefitReturnServices } from "../benefits/customer-returns/services";

export { createExceptionsServices, type ExceptionsModuleServices } from "../exceptions/services";
export { createTransportEventDraftServices, type TransportEventDraftModuleServices } from "../waybills/event-drafts/services";

export { createBenefitCustomerReadServices, type BenefitCustomerReadServices } from "../benefits/customer-reads/services";

export const MULTIMODAL_SUBDOMAIN_SERVICE_FACTORIES = [createCarrierLogisticsServices, createRefundApplicationServices, createInvoiceRedCorrectionServices, createPrepaidBalanceServices, createStatementDisputeServices, createCustomerBenefitReturnServices, createClaimAccountingServices] as const;
export type MultimodalSubdomainContext = CarrierLogisticsModuleContext & RefundApplicationModuleContext & InvoiceRedCorrectionModuleContext & PrepaidBalanceModuleContext & StatementDisputeModuleContext & CustomerBenefitReturnContext & ClaimAccountingModuleContext;
export type MultimodalSubdomainServices = CarrierLogisticsModuleServices & RefundApplicationModuleServices & InvoiceRedCorrectionModuleServices & PrepaidBalanceModuleServices & StatementDisputeModuleServices & CustomerBenefitReturnServices & ClaimAccountingModuleServices;
export function createMultimodalSubdomainServices(context: MultimodalSubdomainContext): MultimodalSubdomainServices {
  return Object.assign({}, ...MULTIMODAL_SUBDOMAIN_SERVICE_FACTORIES.map(create => create(context)));
}
