/** 报表页面沿原后台导航、HTTP与主题；宿主提供业务时区及公共文件读取端口。 */
export { at } from "../billing/shared";
export { destination, options, permit, useDirectoryNavigation as useReportingNavigation } from "../directory-shared";
export interface ReportingAdminContext {
  timeZone: string;
  upload?: (file: File, context: { enterpriseId: string; signal: AbortSignal }) => Promise<{ attachmentId: string; fileName: string; sha256: string }>;
  download?: (attachment: { attachmentId: string; fileName: string }, context: { enterpriseId: string; signal: AbortSignal }) => Promise<void>;
}
export const reportPath = (enterpriseId: string, suffix: string) => `/enterprises/${encodeURIComponent(enterpriseId)}/reporting/${suffix}`;
export const periodCategoryLabels = { external_revenue: "Core之外收入", external_cost: "Core之外业务成本", period_expense: "期间费用", tax_paid: "实际已缴税费", other_gain: "其他收益", other_loss: "其他损失" };
export const supervisionStateLabels = { awaiting_reply: "待企业说明", awaiting_review: "待监管复核", closed: "已办结" };
export const performanceWeightLabels = { onTime: "准时率", completion: "任务完成", safety: "已核安全事件", damage: "已核货损", rating: "客户评价" };
