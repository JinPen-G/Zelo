/** 浏览器与普通HTTP登记共用的静态路由贡献；不加载服务工厂、Nest或原仓储。 */
import { MULTIMODAL_CARRIER_LOGISTICS_HTTP } from "../integrations/carrier-logistics/http";
import { MULTIMODAL_REFUND_APPLICATION_HTTP } from "../settlements/refund-applications/module-http";
import { INVOICE_RED_CORRECTION_TASK_HTTP } from "../invoices/red-correction-tasks/http";
import { MULTIMODAL_PREPAID_BALANCE_HTTP } from "../settlements/prepaid-balances/module-http";

const carrierLogisticsHttp = {
  id: "carrier-logistics", http: MULTIMODAL_CARRIER_LOGISTICS_HTTP
} as const;
const refundApplicationHttp = { id: "finance-refund-applications", http: MULTIMODAL_REFUND_APPLICATION_HTTP } as const;
const invoiceRedCorrectionHttp = { id: "finance-invoice-red-correction-tasks", http: INVOICE_RED_CORRECTION_TASK_HTTP } as const;
const prepaidBalanceHttp = { id: "finance-prepaid-balances", http: MULTIMODAL_PREPAID_BALANCE_HTTP } as const;
export const MULTIMODAL_SUBDOMAIN_HTTP_MODULES = [carrierLogisticsHttp, refundApplicationHttp, invoiceRedCorrectionHttp, prepaidBalanceHttp] as const;
export const MULTIMODAL_SUBDOMAIN_HTTP: typeof MULTIMODAL_CARRIER_LOGISTICS_HTTP & typeof MULTIMODAL_REFUND_APPLICATION_HTTP & typeof INVOICE_RED_CORRECTION_TASK_HTTP & typeof MULTIMODAL_PREPAID_BALANCE_HTTP = Object.assign({},
  ...MULTIMODAL_SUBDOMAIN_HTTP_MODULES.map(module => module.http));
