/** 个人处理共用原引用锁；本机只存无正文的命令引用。切身份/离页停止观察，未决引用保留到原结果明确。 */
import { useLayoutEffect, useRef, useState } from "react";
import { PLATFORM_PERSONAL_INBOX_PATH } from "@rental-os/platform-contracts/automation";
import { PersonalInboxCommandSchema, PersonalInboxReceiptSchema, PersonalInboxResultSchema,
  type PersonalInboxCommand, type PersonalInboxReceipt } from "@rental-os/core-contracts/automation/http";
import { businessOperationScope, type BusinessOperationScope } from "../../business-components/operation-reference";
import { useAdminRuntime, useAdminSession } from "../../runtime";
import { canReadPersonalInbox } from "./personal-inbox";

const parse = (value: string) => PersonalInboxCommandSchema.parse(JSON.parse(value));
const valid = (value: string) => { try { return value.length <= 1024 && Boolean(parse(value)); } catch { return false; } };
export function usePersonalInboxActions(onSettled: () => Promise<unknown>) {
  const runtime = useAdminRuntime(), session = useAdminSession(), epoch = runtime.currentSessionEpoch();
  const key = JSON.stringify(["personal-notification-operation", session.user?.tenantId, session.user?.id]);
  const boundary = useRef<AbortController | null>(null), running = useRef<Promise<unknown> | null>(null);
  const settled = useRef(onSettled); settled.current = onSettled;
  const [reference, setReference] = useState<string | null>(), [busy, setBusy] = useState(false);
  const [error, setError] = useState(false), [receipt, setReceipt] = useState<PersonalInboxReceipt>();
  const capture = () => {
    const lifetime = boundary.current, sessionSignal = runtime.currentSessionSignal();
    const assertCurrent = () => {
      if (!lifetime || lifetime.signal.aborted || lifetime !== boundary.current || sessionSignal.aborted
        || runtime.currentSessionEpoch() !== epoch || runtime.getSession() !== session || !session.sessionVerified
        || !canReadPersonalInbox(session.user)) throw new DOMException("原通知身份或页面已变化", "AbortError");
    };
    assertCurrent();
    return businessOperationScope(key, assertCurrent, AbortSignal.any([lifetime!.signal, sessionSignal]), value => {
      assertCurrent(); setReference(value);
    }, valid);
  };
  useLayoutEffect(() => {
    const lifetime = new AbortController(); boundary.current = lifetime;
    setReference(undefined); setBusy(false); setError(false); setReceipt(undefined); running.current = null;
    const refresh = async () => {
      let scope: BusinessOperationScope | undefined;
      try { scope = capture(); await scope.read(); }
      catch { try { scope?.assertCurrent(); if (!lifetime.signal.aborted) { setReference(undefined); setError(true); } } catch { /* 旧页面不更新 */ } }
    };
    const storage = (event: StorageEvent) => { if (event.key === key || event.key === null) void refresh(); };
    window.addEventListener("storage", storage); void refresh();
    return () => { lifetime.abort(); window.removeEventListener("storage", storage); };
  }, [key, session, epoch]);
  const run = async (work: (scope: BusinessOperationScope) => Promise<unknown>) => {
    if (running.current) throw new Error("请等待当前操作完成");
    const scope = capture(); setBusy(true); setError(false); setReceipt(undefined);
    const task = Promise.resolve().then(() => { scope.assertCurrent(); return work(scope); }); running.current = task;
    try { await task; scope.assertCurrent(); }
    catch (failure) { try { scope.assertCurrent(); setError(true); } catch { /* 原范围已失效 */ } throw failure; }
    finally { if (running.current === task) running.current = null; try { scope.assertCurrent(); setBusy(false); } catch { /* 不改新会话 */ } }
  };
  const accept = async (scope: BusinessOperationScope, value: string, result: unknown) => {
    const original = parse(value), observed = PersonalInboxReceiptSchema.parse(result);
    if (observed.operationId !== original.operationId || observed.notificationId !== original.notificationId
      || observed.action !== original.action || observed.expectedRevision !== original.expectedRevision
      || observed.outcome === "applied" && (!observed.state || observed.state.id !== original.notificationId
        || observed.state.revision !== original.expectedRevision + 1)) throw new Error("原操作结果不匹配");
    scope.assertCurrent();
    if (!await scope.release(value, () => setReceipt(observed))) throw new Error("原操作引用已经变化");
    await settled.current(); scope.assertCurrent();
    if (observed.outcome === "conflict") throw new Error("另一设备已修改，请读取当前状态后办理");
  };
  const send = (scope: BusinessOperationScope, path: string, data: PersonalInboxCommand) =>
    runtime.request<unknown>(`${PLATFORM_PERSONAL_INBOX_PATH}/${path}`, { method: "post", data, signal: scope.signal, retryAuthentication: false });
  return { busy, reference, unavailable: reference === undefined, blocked: busy || reference !== null, error, receipt,
    pending: reference ? parse(reference) : undefined,
    change: (row: { id: string; revision: number }, action: PersonalInboxCommand["action"]) => run(async scope => {
      const command = PersonalInboxCommandSchema.parse({ operationId: crypto.randomUUID(), notificationId: row.id,
        expectedRevision: row.revision, action }), value = JSON.stringify(command);
      await scope.claim(value); scope.assertCurrent();
      await accept(scope, value, await send(scope, "state", command));
    }),
    recover: (stop: boolean) => run(async scope => {
      const value = await scope.read(); if (!value) throw new Error("没有待核对原操作");
      const command = parse(value);
      if (stop) return accept(scope, value, await send(scope, "stop", command));
      const response = await runtime.request<unknown>(`${PLATFORM_PERSONAL_INBOX_PATH}/operations/${command.operationId}`, { signal: scope.signal });
      scope.assertCurrent(); const observed = PersonalInboxResultSchema.parse(response);
      if (observed.status === "not_observed") throw new Error("原操作结果尚未确认，可继续核对或停止同一未执行操作");
      await accept(scope, value, observed.receipt);
    }) };
}
