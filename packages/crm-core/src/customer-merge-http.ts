/** 仅登记真实的预览和原收据入口。没有客户合并提交入口，不将准备收据称为合并完成。 */
import { z } from "zod";
import { CrmIdSchema } from "./contract-values";
import { PrepareCrmCustomerMergeSchema, CrmCustomerMergeReceiptSchema, CrmCustomerMergeReceiptLookupSchema, CrmCustomerMergePreviewSchema } from "./customer-merge-contracts";
const common = { resource: "data", permission: "merge", purpose: "business", startsNewBusiness: false } as const;
export const CRM_CUSTOMER_MERGE_HTTP = {
  customerMergePrepare: { ...common, method: "POST", path: "customer-merge-previews", body: PrepareCrmCustomerMergeSchema,
    response: CrmCustomerMergeReceiptSchema, summary: "冻结当前本人客户合并观察，不改变客户、自然人或引用" },
  customerMergeRead: { ...common, method: "GET", path: "customer-merge-previews/:previewId", params: z.object({ previewId: CrmIdSchema }).strict(),
    response: CrmCustomerMergePreviewSchema, summary: "重核本人客户和全部已观察引用后读取合并预览" },
  customerMergeReceipt: { ...common, method: "GET", path: "customer-merge-operations/:operationId", purpose: "original_receipt",
    params: z.object({ operationId: CrmIdSchema }).strict(), response: CrmCustomerMergeReceiptLookupSchema, summary: "核对本人原合并预览请求，不代表客户已合并" }
} as const;
