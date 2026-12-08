/** 只管理本机原引用，不判断业务成功。所有存取共用主体/绑定原键的Web Lock；网络期间不占锁，核对仍可读取原收据。 */
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { useCorePageHost } from "../core/CorePage";
import { useAdminRuntime, useAdminSession } from "../runtime";

const changed = "zelo:business-reference-changed";
export function validBusinessOperation(value: string) { return typeof value === "string" && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$(?![\s\S])/.test(value); }
class ReferenceUnavailable extends Error {}
export function businessBatchId(value: string): string {
  if (validBusinessOperation(value)) return value;
  const parsed = JSON.parse(value) as { id: string; attempt: string };
  if (!validBusinessOperation(parsed.id) || !validBusinessOperation(parsed.attempt)) throw new Error("原批次引用损坏");
  return parsed.id;
}
export function validBusinessBatch(value: string) { try { businessBatchId(value); return true; } catch { return false; } }
export interface BusinessOperationScope {
  assertCurrent(): void;
  signal: AbortSignal;
  read(): Promise<string | null>;
  claim(value: string): Promise<void>;
  /** 手动读旧批次可登记原引用，但不能覆盖另一笔在途原键。 */
  adopt(value: string): Promise<void>;
  replace(expected: string, value: string): Promise<void>;
  accept(value: string, update: () => void): Promise<void>;
  release(value: string, update?: () => void): Promise<boolean>;
}

/** 固定捕获调用方寿命。锁等待及每次异步返回后都复核；无锁/存储失败没有降级路径。 */
export function businessOperationScope(key: string, assertCurrent: () => void, signal: AbortSignal,
  publish: (value: string | null) => void, valid = validBusinessOperation): BusinessOperationScope {
  const locked = async <T,>(action: (storage: Storage, current: string | null) => T): Promise<T> => {
    assertCurrent();
    if (!navigator.locks) throw new ReferenceUnavailable("浏览器不支持安全原键锁，暂不能提交；请保留原操作材料");
    let entered = false;
    try { return await navigator.locks.request(key, { mode: "exclusive", signal }, () => {
      entered = true;
      assertCurrent();
      let storage: Storage, current: string | null;
      try { storage = window.localStorage; current = storage.getItem(key); }
      catch { throw new ReferenceUnavailable("无法读取原操作存储，暂不能提交；请保留原材料"); }
      if (current !== null && !valid(current)) throw new ReferenceUnavailable("原操作引用损坏，请保留原材料，暂不能提交");
      publish(current);
      return action(storage, current);
    }); } catch (error) {
      assertCurrent();
      if (!entered) throw new ReferenceUnavailable("无法取得原操作安全锁，暂不能提交；请保留原材料");
      throw error;
    }
  };
  const store = (storage: Storage, value: string | null) => {
    assertCurrent();
    try {
      if (value === null) storage.removeItem(key); else storage.setItem(key, value);
      if (storage.getItem(key) !== value) throw new Error();
    } catch { throw new ReferenceUnavailable("原操作引用未能可靠保存，暂不能继续"); }
    publish(value); window.dispatchEvent(new CustomEvent(changed, { detail: key }));
  };
  const keep = (value: string, adopt: boolean) => locked((storage, current) => {
    if (!valid(value)) throw new Error("原操作引用无效");
    if (current !== null && !(adopt && current === value)) throw new Error("请先核对当前原操作，不能覆盖原键");
    if (current === null) store(storage, value);
  });
  return { assertCurrent, signal, read: () => locked((_storage, current) => current),
    claim: value => keep(value, false), adopt: value => keep(value, true),
    replace: (expected, value) => locked((storage, current) => {
      if (current !== expected || !valid(value)) throw new Error("原操作已变化，请读取当前原引用");
      store(storage, value);
    }),
    accept: (value, update) => locked((_storage, current) => {
      if (current !== value) throw new Error("原操作已变化，请读取当前原引用");
      assertCurrent(); update();
    }),
    release: (value, update) => locked((storage, current) => {
      if (current !== value) return false;
      store(storage, null); assertCurrent(); update?.(); return true;
    }) };
}

export function useBusinessOperation(key: string, valid = validBusinessOperation) {
  const runtime = useAdminRuntime(), host = useCorePageHost(), session = useAdminSession();
  const epoch = runtime.currentSessionEpoch();
  const subject = JSON.stringify([session.tenant?.tenantId, session.user?.tenantId, session.user?.id]);
  const generation = JSON.stringify([key, epoch, subject, host.lifetimeKey, host.page.key]);
  const live = useRef({ host, generation }); live.current = { host, generation };
  const lifetime = useRef<AbortController | null>(null), running = useRef<Promise<unknown> | null>(null);
  const [state, setState] = useState<{ generation: string; value?: string | null; error?: unknown }>({ generation });
  const [busy, setBusy] = useState(false);
  const capture = useCallback(() => {
    const boundary = lifetime.current, sessionSignal = runtime.currentSessionSignal();
    const assertCurrent = () => {
      const current = runtime.getSession(), currentHost = live.current.host;
      if (!boundary || boundary.signal.aborted || lifetime.current !== boundary || sessionSignal.aborted
        || live.current.generation !== generation || runtime.currentSessionEpoch() !== epoch || !current.sessionVerified
        || subject !== JSON.stringify([current.tenant?.tenantId, current.user?.tenantId, current.user?.id])
        || !currentHost.canAccess(currentHost.page.coreId, currentHost.page.definition.permissions))
        throw new DOMException("原页面或身份已变化，请重新读取原操作", "AbortError");
    };
    assertCurrent();
    const scope = businessOperationScope(key, assertCurrent, AbortSignal.any([boundary!.signal, sessionSignal]),
      value => { assertCurrent(); setState({ generation, value }); }, valid);
    return scope;
  }, [runtime, generation, epoch, subject, key, valid]);
  const refresh = useCallback(async () => {
    let scope: BusinessOperationScope | undefined;
    try { scope = capture(); await scope.read(); }
    catch (error) { try { if (scope) { scope.assertCurrent(); setState({ generation, error }); } } catch { /* 旧身份不更新新页面 */ } }
  }, [capture, generation]);
  useLayoutEffect(() => {
    const boundary = new AbortController(); lifetime.current = boundary;
    running.current = null; setBusy(false);
    const storage = (event: StorageEvent) => { if (event.key === key || event.key === null) void refresh(); };
    const local = (event: Event) => { if ((event as CustomEvent).detail === key) void refresh(); };
    window.addEventListener("storage", storage); window.addEventListener(changed, local);
    void refresh();
    return () => { boundary.abort(); window.removeEventListener("storage", storage); window.removeEventListener(changed, local); };
  }, [key, generation, refresh]);
  const run = async <T,>(work: (scope: BusinessOperationScope) => Promise<T>): Promise<T> => {
    if (running.current) throw new Error("当前操作尚未结束，请先核对原结果");
    const scope = capture(); setBusy(true);
    const request = Promise.resolve().then(() => { scope.assertCurrent(); return work(scope); });
    running.current = request;
    try { const result = await request; scope.assertCurrent(); return result; }
    catch (error) {
      try { scope.assertCurrent(); setState(previous => ({ ...previous, generation,
        ...(error instanceof ReferenceUnavailable ? { value: undefined } : {}), error })); } catch { /* 旧响应不写新身份 */ }
      throw error;
    } finally {
      if (running.current === request) running.current = null;
      try { scope.assertCurrent(); setBusy(false); } catch { /* 原页面已经结束 */ }
    }
  };
  const reference = state.generation === generation ? state.value : undefined;
  return { reference, busy, unavailable: reference === undefined, blocked: reference !== null || busy,
    error: state.generation === generation ? state.error : undefined, run };
}
