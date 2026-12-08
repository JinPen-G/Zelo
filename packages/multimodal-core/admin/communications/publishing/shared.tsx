/** 发布页消费原Core请求/会话/缓存和原操作恢复；不建立第二个消息列表或身份。 */
import { useEffect, useRef } from "react";
import { Alert, UnsavedChangesGuard, useCoreForm, useCorePageHost, useCoreRequest } from "@rental-os/platform-admin/core";
import { parsePublishingReceipt, PublishingReceiptLookup, type PublishingReceipt, type NotificationExclusion } from "../../../src/communications/publishing/contracts";
import { useMultimodalOriginalOperation, transportOperationFailure } from "../../transport-resources/operation";
export { destination, options, permit, useCommunicationNavigation as usePublishingNavigation, at } from "../shared";
export const publishingStates = { draft: "草稿", pending_review: "待审核", returned: "审核退回", reviewed: "待发布", published: "已发布", withdrawn: "已撤回", deleted: "草稿已删除" };
export const reportKinds = { overview: "综合报告", road: "公路报告", rail: "铁路报告", water: "水运报告", air: "航空报告", transfer: "中转报告" };
export const periods = { daily: "每日", weekly: "每周", monthly: "每月" };
export const exclusionReasons: Record<NotificationExclusion["reason"], string> = { not_authorized: "当前无接收权限", projection_mismatch: "可见字段与本次正文不同",
  not_subscribed: "未订阅或已退订", channel_disabled: "未启用站内渠道", category_not_subscribed: "未选择该新闻分类" };
const pageActions: Record<string, readonly PublishingReceipt["communications"]["action"][]> = {
  "notification-create": ["notification.saved"], "notification-edit": ["notification.saved"],
  "notification-detail": ["notification.review.submitted", "notification.review.returned", "notification.reviewed", "notification.sent", "notification.withdrawn", "notification.deleted"],
  "report-subscription-create": ["report.saved"], "report-subscription-edit": ["report.saved"],
  "report-subscription-detail": ["report.confirmed", "report.paused"], "report-subscription-control-detail": ["report.paused"],
  "news-category-subscriptions": ["news.saved"]
};
export function usePublishingOperation(id?: string, enterpriseId?: string | null) {
  const pageId = useCorePageHost().page.definition.id;
  return useMultimodalOriginalOperation<PublishingReceipt>({ module: "publishing", receipt: input => {
    const value = parsePublishingReceipt(input);
    if (value.communications.actorAudience !== "operator" || !pageActions[pageId]?.includes(value.communications.action))
      throw new Error("原收据与当前发布页面的动作不一致，请保留原操作号核对");
    return value;
  },
    lookup: value => PublishingReceiptLookup.parse(value), identity: value => ({ id: value.communications.id, tenantId: value.tenantId, enterpriseId: value.enterpriseId }) }, id, enterpriseId);
}
type DraftReceiptBasis = { action: "notification.saved" | "report.saved"; id?: string; enterpriseId: string | null; revision: number };
/** 仅把原草稿收据接回公共表单快照；操作号、提交、会话及恢复仍由原Hook负责。 */
export function usePublishingDraftForm<Values>({ operation, receiptBasis, ...options }: Parameters<typeof useCoreForm<Values>>[0] & {
  operation: ReturnType<typeof usePublishingOperation>; receiptBasis(values: Values): DraftReceiptBasis;
}) {
  const { queryKey } = useCoreRequest(), scopeKey = JSON.stringify(queryKey), form = options.form;
  const submitted = useRef<{ basis: DraftReceiptBasis; scopeKey: string; snapshot: string; matchesValidated: boolean;
    operationId?: string; awaitingOriginal: boolean } | undefined>(undefined);
  const editor = useCoreForm({ ...options, onSave: async values => {
    const sent = { basis: receiptBasis(values), scopeKey, snapshot: JSON.stringify(form.getFieldsValue(true)),
      matchesValidated: JSON.stringify(form.getFieldsValue()) === JSON.stringify(values), awaitingOriginal: false };
    submitted.current = sent;
    try { return await options.onSave(values); }
    catch (error) { sent.awaitingOriginal = true; throw error; }
  } });
  useEffect(() => {
    const sent = submitted.current, receipt = operation.receipt;
    if (sent?.awaitingOriginal && sent.scopeKey === scopeKey && operation.unknown && !sent.operationId) sent.operationId = operation.operationId;
    // 只读刷新或另一收据不代表本表单已保存；校验到提交间变过输入时也保留草稿。
    if (sent?.awaitingOriginal && sent.matchesValidated && receipt && !operation.busy && !operation.unknown && sent.scopeKey === scopeKey
      && receipt.operationId === sent.operationId && receipt.enterpriseId === sent.basis.enterpriseId
      && receipt.communications.action === sent.basis.action && receipt.communications.state === "draft"
      && receipt.communications.revision === sent.basis.revision && (sent.basis.id === undefined || receipt.communications.id === sent.basis.id)
      && sent.snapshot === JSON.stringify(form.getFieldsValue(true))) {
      editor.markClean(); sent.awaitingOriginal = false;
    }
  }, [operation.receipt, operation.operationId, operation.busy, operation.unknown, scopeKey, form]);
  return editor;
}
export function PublishingFeedback({ operation }: { operation: ReturnType<typeof usePublishingOperation> }) {
  return <>{operation.unknown && <><UnsavedChangesGuard dirty busy={operation.busy} /><Alert type="warning" title="提交结果待核对" description={`保留原操作 ${operation.operationId}，只核对原结果。`} /></>}
    {operation.failure && <Alert type="error" title="办理未完成" description={transportOperationFailure(operation.failure)} />}
    {operation.receipt && <Alert type="success" title="原操作已记录" description={operation.receipt.communications.state === "in_app_recorded"
      ? `已写入 ${operation.receipt.communications.recipients} 个站内接收记录。` : "刷新读取当前状态后可继续办理。"} />}</>;
}
