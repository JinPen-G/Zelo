/** 页面只负责原请求/回执状态；正式授权、状态和幂等由Core服务处理，不自动重试写入。 */
import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useCorePageHost, useCoreRequest, useCoreSession } from "@rental-os/platform-admin/core";
import { Id, ReceiptLookup, ReceiptSchema, type Receipt } from "@rental-os/multimodal-core/contracts";
function rejected(error: unknown) {
  const response = (error as { response?: { status?: number; data?: { code?: string } } })?.response;
  return response?.status === 400 && response.data?.code === "input_invalid"
    || response?.status === 403 && response.data?.code === "denied"
    || response?.status === 404 && response.data?.code === "not_found"
    || response?.status === 409 && ["revision_conflict", "state_conflict"].includes(response.data?.code ?? "");
}
/** 只呈现本Core已知拒绝的业务说明，网络／未知异常不透出任意响应正文。 */
export function enterpriseOperationFailure(error: unknown) {
  const message = (error as { response?: { data?: { message?: unknown } } })?.response?.data?.message;
  return rejected(error) && typeof message === "string" && message.length <= 300
    ? message : "请核对资料、当前权限及对象状态后再办理。";
}
export function useEnterpriseOperation(enterpriseId?: string) {
  const { request } = useCoreRequest(), cache = useQueryClient(), session = useCoreSession(), host = useCorePageHost();
  // 只存原操作定位，不存凭据、企业正文或权限。刷新/离页回来后仍须服务端复权读取原收据。
  const storageKey = session.data ? JSON.stringify(["multimodal:pending", session.data.tenantId, session.data.subjectId,
    host.page.definition.id, enterpriseId ?? null]) : undefined;
  const original = useRef<{ operationId: string } | undefined>(undefined), loadedKey = useRef<string | undefined>(undefined);
  const inFlight = useRef(false), finished = useRef<Receipt | undefined>(undefined);
  const [busy, setBusy] = useState(false), [unknown, setUnknown] = useState(false), [failure, setFailure] = useState<unknown>();
  const [receipt, setReceipt] = useState<Receipt>(), [ready, setReady] = useState(false);
  useEffect(() => {
    if (!storageKey) { setReady(false); return; }
    try {
      const saved = sessionStorage.getItem(storageKey);
      if (saved) { const value = JSON.parse(saved); original.current = { operationId: Id.parse(value.operationId) }; setUnknown(true); }
      loadedKey.current = storageKey; setReady(true);
    } catch { setReady(false); setFailure(new Error("无法读取原操作定位，请恢复浏览器会话存储后再提交")); }
  }, [storageKey]);
  const clearReference = () => {
    // 已确认成功不因本地清理失败变为unknown；残留定位下次仍只读取同一原收据。
    try { if (storageKey) sessionStorage.removeItem(storageKey); } catch { /* 保留安全定位即可恢复。 */ }
  };
  const accept = (value: unknown) => {
    const parsed = ReceiptSchema.parse(value);
    if (parsed.operationId !== original.current?.operationId || enterpriseId && parsed.enterprise.id !== enterpriseId)
      throw new Error("返回的收据与原操作不一致");
    finished.current = parsed; clearReference(); original.current = undefined;
    setUnknown(false); setReceipt(parsed); setFailure(undefined);
    // 刷新读取失败不改变已确认的业务结果。
    void cache.invalidateQueries({ queryKey: ["core", "multimodal"], refetchType: "none" });
    return parsed;
  };
  const execute = async (path: string, data: Record<string, unknown>) => {
    if (!ready || !storageKey || loadedKey.current !== storageKey || !session.isCurrent("multimodal")) throw new Error("请先核对当前会话及原操作定位");
    if (inFlight.current || original.current || finished.current) throw new Error("请先核对原操作或查看已保存结果");
    const operationId = crypto.randomUUID();
    sessionStorage.setItem(storageKey, JSON.stringify({ operationId }));
    original.current = { operationId };
    inFlight.current = true; setBusy(true); setFailure(undefined);
    try { return accept(await request(path, { method: "post", data: { ...data, operationId }, retryAuthentication: false })); }
    catch (error) { if (rejected(error)) { clearReference(); original.current = undefined; } else setUnknown(true); setFailure(error); throw error; }
    finally { inFlight.current = false; setBusy(false); }
  };
  const reconcile = async () => {
    if (!original.current || inFlight.current) throw new Error("当前没有可核对的原操作");
    inFlight.current = true; setBusy(true);
    try {
      const value = ReceiptLookup.parse(await request(`/operations/${original.current.operationId}`));
      if (value.status !== "recorded") throw new Error("暂未取得原收据，请保留操作号稍后核对；不要重新提交");
      return accept(value.receipt);
    } catch (error) { setFailure(error); throw error; }
    finally { inFlight.current = false; setBusy(false); }
  };
  const prepareNext = () => {
    // 仅在原操作已有可信结果或被明确拒绝后开始下一笔；unknown不能换号重做。
    if (!ready || inFlight.current || original.current || unknown || !session.isCurrent("multimodal"))
      throw new Error("请先核对原操作结果");
    finished.current = undefined; setReceipt(undefined); setFailure(undefined);
  };
  return { execute, reconcile, prepareNext, busy, unknown, failure, receipt, ready, operationId: original.current?.operationId };
}
