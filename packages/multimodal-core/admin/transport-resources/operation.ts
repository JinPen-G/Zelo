/** 复用公共HTTP、缓存和会话，只存原操作定位；未知结果只能向唯一operations入口复权核对。 */
import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useCorePageHost, useCoreRequest, useCoreSession } from "@rental-os/platform-admin/core";
import { z } from "zod";
import { TransportReceiptLookup, TransportReceiptSchema, type TransportReceipt } from "../../src/transport-resources/contracts";
export { enterpriseOperationFailure as transportOperationFailure } from "../operations";

function rejected(error: unknown) {
  const response = (error as { response?: { status?: number; data?: { code?: string } } })?.response;
  return response?.status === 400 && response.data?.code === "input_invalid" || response?.status === 403 && response.data?.code === "denied"
    || response?.status === 404 && response.data?.code === "not_found" || response?.status === 409 && ["revision_conflict", "state_conflict"].includes(response.data?.code ?? "");
}
export function useMultimodalOriginalOperation<Result extends { operationId: string }>(contract: {
  module: string; receipt(input: unknown): Result; lookup(input: unknown): { status: "unavailable" } | { status: "recorded"; receipt: Result };
  identity(receipt: Result): { id: string; tenantId: string; enterpriseId: string | null };
}, recordId?: string, enterpriseId?: string | null) {
  const { request, queryKey } = useCoreRequest(), host = useCorePageHost(), session = useCoreSession(), cache = useQueryClient();
  const storageKey = session.data ? JSON.stringify([`multimodal:${contract.module}:pending`, session.data.tenantId, session.data.subjectId,
    host.page.definition.id, recordId ?? "new", enterpriseId ?? null]) : undefined;
  const pending = useRef<string | undefined>(undefined), inFlight = useRef(false), finished = useRef<Result | undefined>(undefined), loaded = useRef<string | undefined>(undefined);
  const [busy, setBusy] = useState(false), [unknown, setUnknown] = useState(false), [ready, setReady] = useState(false);
  const [failure, setFailure] = useState<unknown>(), [receipt, setReceipt] = useState<Result>();
  useEffect(() => {
    if (!storageKey) { setReady(false); return; }
    try {
      const saved = sessionStorage.getItem(storageKey);
      pending.current = saved ? z.string().uuid().parse(JSON.parse(saved).operationId) : undefined;
      setUnknown(Boolean(pending.current)); loaded.current = storageKey; setReady(true);
    } catch { setReady(false); setFailure(new Error("无法读取原操作定位，请恢复会话存储后办理")); }
  }, [storageKey]);
  const clear = () => { try { if (storageKey) sessionStorage.removeItem(storageKey); } catch { return; } };
  const accept = (input: unknown) => {
    const result = contract.receipt(input), identity = contract.identity(result);
    if (result.operationId !== pending.current || identity.tenantId !== session.data?.tenantId || recordId && identity.id !== recordId
      || enterpriseId !== undefined && identity.enterpriseId !== enterpriseId) throw new Error("返回结果与原操作不符");
    finished.current = result; clear(); pending.current = undefined; setUnknown(false); setFailure(undefined); setReceipt(result);
    void cache.invalidateQueries({ queryKey, refetchType: "none" }); return result;
  };
  const execute = async (path: string, data: Record<string, unknown>) => {
    if (!ready || !storageKey || loaded.current !== storageKey || !session.isCurrent("multimodal")) throw new Error("当前会话不可办理");
    if (inFlight.current || pending.current || finished.current) throw new Error("请先核对原操作或查看已保存结果");
    const operationId = crypto.randomUUID();
    sessionStorage.setItem(storageKey, JSON.stringify({ operationId })); pending.current = operationId;
    inFlight.current = true; setBusy(true); setFailure(undefined);
    try { return accept(await request(path, { method: "post", data: { ...data, operationId }, retryAuthentication: false })); }
    catch (error) { if (rejected(error)) { clear(); pending.current = undefined; } else setUnknown(true); setFailure(error); throw error; }
    finally { inFlight.current = false; setBusy(false); }
  };
  const reconcile = async () => {
    if (!pending.current || inFlight.current || !session.isCurrent("multimodal")) throw new Error("当前没有可核对的原操作");
    inFlight.current = true; setBusy(true);
    try {
      const result = contract.lookup(await request(`/operations/${pending.current}`));
      if (result.status !== "recorded") throw new Error("暂未取得原收据，请保留原操作号继续核对");
      return accept(result.receipt);
    } catch (error) { setFailure(error); throw error; }
    finally { inFlight.current = false; setBusy(false); }
  };
  const prepareNext = () => {
    if (pending.current || inFlight.current || unknown || !ready || !session.isCurrent("multimodal")) throw new Error("原结果尚未核清");
    finished.current = undefined; setReceipt(undefined); setFailure(undefined);
  };
  return { execute, reconcile, prepareNext, receipt, busy, unknown, ready, failure, operationId: pending.current };
}
export function useTransportOperation(recordId?: string, enterpriseId?: string | null) {
  return useMultimodalOriginalOperation<TransportReceipt>({ module: "transport", receipt: input => TransportReceiptSchema.parse(input),
    lookup: input => TransportReceiptLookup.parse(input), identity: receipt => receipt.record }, recordId, enterpriseId);
}
