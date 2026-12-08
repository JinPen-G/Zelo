/** 通用构件使用本Core已登记HTTP和原会话/页面代次，不缓存权限、不自动重试写入。 */
import { useCallback } from "react";
import { useCoreRequest } from "../core/useCoreRequest";
import { useCorePageHost } from "../core/CorePage";
import { useAdminSession } from "../runtime";
import { FieldIdSchema } from "@rental-os/core-contracts/business-components";
import { BUSINESS_HTTP } from "@rental-os/core-contracts/business-components-http";

export function useBusinessRequest(objectType: string) {
  FieldIdSchema.parse(objectType);
  const { request, queryKey } = useCoreRequest();
  const call = useCallback(async <T,>(operation: keyof typeof BUSINESS_HTTP, input: unknown, signal?: AbortSignal) => {
    BUSINESS_HTTP[operation].input.parse(input);
    // 提及分页是明确的只读查询，可沿原会话刷新；其他既有操作的重试边界保持。
    const result = await request<T>(`/components/${objectType}/${operation}`, { method: "post", data: input, signal, retryAuthentication: operation === "mention-page" });
    return BUSINESS_HTTP[operation].output.parse(result) as T;
  }, [objectType, request]);
  return { call, queryKey: [...queryKey, "business-components", objectType] as const };
}
/** bytes仅来自刚完成当前权限复验的原下载响应；不跟随任意HTTP或文件URL。 */
export function saveBusinessDownload(download: { filename: string; content: string }) {
  if (!/^[a-zA-Z0-9_.-]+\.(csv|xlsx)$/.test(download.filename) || download.content.length > 16 * 1024 * 1024)
    throw new Error("下载内容或文件名无效");
  const bytes = Uint8Array.from(atob(download.content), character => character.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: download.filename.endsWith(".csv") ? "text/csv;charset=utf-8"
    : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const link = document.createElement("a"); link.href = url; link.download = download.filename;
  document.body.appendChild(link); link.click(); link.remove(); window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function isBusinessRejection(error: unknown) {
  const response = (error as { response?: { status?: number; data?: { code?: string } } })?.response;
  return [400, 403, 404, 409].includes(response?.status ?? 0)
    && ["invalid", "denied", "not_found", "conflict", "repair_required", "expired"].includes(response?.data?.code ?? "");
}

/** 原引用不存正文/凭据；稳定主体/绑定命名空间支持刷新和重新登录，不以会话代次当持久键。 */
export function useBusinessReferenceKey(objectType: string, purpose: string, objectId = "") {
  const host = useCorePageHost(), session = useAdminSession();
  if (!session.sessionVerified || !session.user || !session.tenant || !host.binding) throw new Error("原引用缺少已核身份和绑定");
  return `zelo:business:${JSON.stringify([session.tenant.tenantId, session.user.id, host.page.coreId, host.binding.bindingId, objectType, purpose, objectId])}`;
}
