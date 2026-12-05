/** 官网后台复用公共会话、导航、请求和原操作恢复；不保存业务正文或另建QueryClient。 */
import { useCorePageHost, Alert } from "@rental-os/platform-admin/core";
import { corePageKey, resolveCorePageLocation } from "@rental-os/core-contracts";
import { PortalReceipt, PortalReceiptLookup, type PortalRecord } from "../../src/portal/contracts";
import { useMultimodalOriginalOperation } from "../transport-resources/operation";
import { enterpriseOperationFailure } from "../operations";
export const kinds = { news: "新闻", announcement: "公告", enterprise: "企业展示", service: "服务", opportunity: "合作机会", download: "应用下载", external_link: "友情链接" };
export const states: Record<string, string> = { draft: "草稿", in_review: "待审核", approved: "审核通过", published: "已发布", rejected: "已退回", withdrawn: "已撤回", archived: "已归档", deleted: "已删除", pending: "待审核", resolved: "已处理", dismissed: "已驳回", submitted: "已提交", reviewing: "受理中", needs_materials: "待补件", accepted: "已受理", agreement: "协议阶段", implementing: "实施中", completed: "已完成" };
export const decisions = { submit_review: "提交审核", approve: "审核通过", reject: "退回修改", publish: "发布", withdraw: "撤回", archive: "归档", delete_draft: "删除草稿" };
export const permit = (permission: string) => { const [resource, action] = permission.split(":"); return [{ resource, action }]; };
export const options = (labels: Record<string, string>) => Object.entries(labels).map(([value, label]) => ({ value, label }));
export const destination = (pageId: string, params: Record<string, string> = {}) => ({ coreId: "multimodal", pageId, params });
export function usePortalNavigation() {
  const host = useCorePageHost(); return { params: host.params ?? {}, can: (permission: string) => host.canAccess("multimodal", permit(permission)),
    navigate: (pageId: string, params: Record<string, string> = {}) => {
      const target = host.pages.get(corePageKey("multimodal", pageId)); if (!target || !host.canAccess("multimodal", target.definition.permissions)) throw new Error("当前页面不可用");
      host.navigate(resolveCorePageLocation(host.pages, destination(pageId, params)));
    } };
}
export function usePortalOperation(id?: string) {
  return useMultimodalOriginalOperation<PortalReceipt>({ module: "portal", receipt: input => PortalReceipt.parse(input), lookup: input => PortalReceiptLookup.parse(input),
    identity: receipt => ({ id: receipt.records[0].id, tenantId: receipt.tenantId, enterpriseId: receipt.enterpriseId }) }, id);
}
export function PortalOperationState({ operation, error }: { operation: ReturnType<typeof usePortalOperation>; error?: unknown }) {
  return <>{operation.receipt && <Alert type="success" title="办理已记录" description={`原操作 ${operation.receipt.operationId} · 版本 ${operation.receipt.records[0].revision}`} />}
    {operation.unknown && <Alert type="warning" title="原结果待核对" description={`保留操作号 ${operation.operationId}，核清前不能重新提交。`} />}
    {!operation.unknown && Boolean(operation.failure || error) && <Alert type="error" title="本次未完成" description={enterpriseOperationFailure(operation.failure || error)} />}</>;
}
export const recordTitle = (record: PortalRecord) => record.kind === "content" ? record.title : record.kind === "category" ? record.name : record.kind === "cooperation" ? record.companyName : record.kind === "comment" ? record.body : record.kind === "report" ? record.reason : "兴趣设置";
