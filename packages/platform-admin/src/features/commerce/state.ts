/** 页面命令围栏及非敏感原键。浏览器记录只定位原服务端结果，不赋权、不证明提交或回滚。 */
import { useEffect, useRef, useState } from "react";
import { useAdminRuntime } from "../../runtime";
import { useLocale } from "../../app/locale";
import { canReadCommerce, canWriteCommerce } from "./client";

export function useCommerceText() {
  const { locale } = useLocale();
  return (zh: string, en: string) => locale === "en-US" ? en : zh;
}

export function commerceError(error: unknown, english = false) {
  const response = (error as { response?: { status?: number; data?: { message?: unknown; code?: string } } })?.response;
  if (response?.data?.code === "commerce_result_unknown" || !response || response.status! >= 500)
    return english ? "The outcome is unconfirmed. Check the original record; do not submit another payment or refund."
      : "结果尚未确认，请核对原记录，不要另建付款或退款。";
  if (response.data?.code === "commerce_onboarding_not_created") return english
    ? "No application was created. Correct the form or choose an available plan."
    : typeof response.data.message === "string" ? response.data.message : "申请尚未创建，请修改表单或选择当前套餐。";
  if (response.status === 401 || response.status === 403) return english ? "The current session or permission is unavailable. Sign in with the authorized account." : "当前会话或权限不可用，请使用原获权账号登录。";
  const message = response.data?.message;
  return typeof message === "string" && message.length < 600 ? message
    : english ? "The request was not accepted. Review the current record and form." : "请求未被接受，请核对原记录与表单。";
}

export function useCommerceCommand(operator = false) {
  const runtime = useAdminRuntime(), epoch = runtime.currentSessionEpoch(), { locale } = useLocale();
  const mounted = useRef(true), pending = useRef<Promise<unknown> | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState<string>();
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const current = () => mounted.current && runtime.currentSessionEpoch() === epoch && runtime.getSession().sessionVerified
    && canReadCommerce(runtime.getSession().user, operator);
  function run<T>(work: () => Promise<T>, accept?: (result: T) => void | Promise<void>, write = false): Promise<T> {
    if (pending.current) return Promise.reject(new Error("commerce_operation_in_progress"));
    if (!current() || write && !canWriteCommerce(runtime.getSession().user, operator)) return Promise.reject(new Error("commerce_session_changed"));
    setBusy(true); setError(undefined);
    const request = Promise.resolve().then(work).then(async value => { if (current()) await accept?.(value); return value; })
      .catch(caught => { if (current()) setError(commerceError(caught, locale === "en-US")); throw caught; })
      .finally(() => { pending.current = null; if (current()) setBusy(false); });
    pending.current = request; return request;
  }
  return { run, busy, error, current };
}

/** 一个动作槽只保存原键；刷新或跨标签不能悄悄换键。失败须先读原结果。 */
export function useCommerceOriginalKey(tenantId: string, slot: string) {
  const runtime = useAdminRuntime(), user = runtime.getSession().user, epoch = runtime.currentSessionEpoch();
  const key = JSON.stringify(["commerce-original-v1", user?.tenantId, user?.id, tenantId, slot]);
  const [saved, setSaved] = useState<string>(), [storageUnavailable, setStorageUnavailable] = useState(false);
  const read = () => {
    const value = localStorage.getItem(key);
    if (value !== null && !/^[A-Za-z0-9_-]{16,80}$/u.test(value)) throw new Error("commerce_original_key_invalid");
    return value ?? undefined;
  };
  useEffect(() => {
    const sync = () => { try { setSaved(read()); setStorageUnavailable(false); } catch { setStorageUnavailable(true); } };
    sync(); window.addEventListener("storage", sync); return () => window.removeEventListener("storage", sync);
  }, [key]);
  const begin = (originalId?: string) => {
    const previous = read(); if (previous) { setSaved(previous); throw new Error("commerce_original_requires_read"); }
    const value = originalId ?? crypto.randomUUID();
    if (!/^[A-Za-z0-9_-]{16,80}$/u.test(value)) throw new Error("commerce_original_key_invalid");
    localStorage.setItem(key, value); setSaved(value); return value;
  };
  const original = () => { const value = read(); if (!value) throw new Error("commerce_original_key_missing"); return value; };
  const observed = (expected: string) => { if (read() === expected) localStorage.removeItem(key); setSaved(read()); };
  const submit = async <T,>(work: (operationKey: string) => Promise<T>, originalId?: string) => {
    // 已有对象的命令保留其原ID，不另造一个未送达服务端的操作键。
    const operationKey = begin(originalId);
    try { return { value: await work(operationKey), operationKey }; }
    catch (error) {
      const response = (error as { response?: { status?: number; data?: { code?: string } } })?.response;
      // 正式服务将写后/交付不确定包装为commerce_result_unknown。仅明确的请求拒绝释放本地定位；
      // 网络错误、5xx、408或原结果404都不证明未提交，也不能因此重新生成操作。
      if (runtime.currentSessionEpoch() === epoch && response?.data?.code !== "commerce_result_unknown"
        && [400, 401, 403, 409, 422].includes(response?.status ?? 0)) observed(operationKey);
      throw error;
    }
  };
  return { saved, storageUnavailable, begin, original, observed, submit };
}
