/** Disposable, current-authorized reads of original plans and verification.
 * Hosts own the source, scope and any conversation admission check. This hook
 * never creates a task, approves work or retries execution after a lost reply. */
import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { AI_TASK_PLAN_OBSERVATION_LIMITS, isAiTaskPlanObservation, isAiTaskPlanRead,
  type AiTaskPlanObservationDraft } from '@rental-os/platform-contracts/ai-task-plan';
import { isAiTaskGoalVerification, type AiTaskGoalVerificationDraft } from '@rental-os/platform-contracts/ai-goal-verification';
import { isTransientRefreshError, useAdminRuntime, useAdminSession } from '../runtime';

export interface AgentTaskPlanSource {
  plans(taskId: string, signal: AbortSignal): Promise<AiTaskPlanObservationDraft>;
  verification?(taskId: string, signal: AbortSignal): Promise<AiTaskGoalVerificationDraft>;
}
export interface AgentTaskPlanReadOptions {
  taskId: string;
  /** Change with Core/container, admission, source policy or full Task basis. */
  identity: string;
  /** Optional stable UI owner: change with Core/container, admission and source
   * policy, but not an ordinary Task watermark. Stores only run/section choices;
   * it never replaces identity, taskBasis or the original read authority. */
  presentationIdentity?: string;
  /** Keep this source stable until its authority or implementation changes. */
  source: AgentTaskPlanSource;
  current(): boolean;
  onAccessDenied(): void;
  taskBasis?: AiTaskPlanObservationDraft['task'];
  beforeRead?(signal: AbortSignal): Promise<void>;
  /** Revalidate the original source after the final admission check, before
   * publishing a plan whose registered steps can be opened by the host. */
  afterRead?(signal: AbortSignal): Promise<void>;
  /** One read on entry/visible return; never polling or an execution command. */
  autoRead?: boolean;
}
const accessDenied = (error: unknown) => {
  const failure = error as { code?: unknown; message?: unknown; response?: { status?: unknown; data?: { code?: unknown } } } | null;
  return failure?.response?.status === 401 || failure?.response?.status === 403
    || [failure?.code, failure?.message, failure?.response?.data?.code].some(code => code === 'AI_ACCESS_DENIED' || code === 'AI_SCOPE_CHANGED');
};
const basisKey = (value?: AiTaskPlanObservationDraft['task']) => value && JSON.stringify([
  value.taskId, value.revision, value.cursor, value.status, value.sceneCode, value.sceneVersion,
]);

export function useAgentTaskPlan(options: AgentTaskPlanReadOptions) {
  const { taskId, identity, presentationIdentity = identity, source, taskBasis, autoRead = false } = options;
  const runtime = useAdminRuntime(), session = useAdminSession(), epoch = runtime.currentSessionEpoch();
  const sessionKey = JSON.stringify([session.sessionVerified, session.tenant?.tenantId, session.user, epoch]);
  const taskKey = basisKey(taskBasis), key = JSON.stringify([identity, taskId, taskKey, sessionKey]);
  const owner = useMemo(() => ({ key, runtime, source }), [key, runtime, source]);
  const selectionKey = JSON.stringify([presentationIdentity, taskId, sessionKey]);
  const selectionOwner = useMemo(() => ({ key: selectionKey, runtime, source }), [selectionKey, runtime, source]);
  type View = { owner: typeof owner; result: AiTaskPlanObservationDraft | null; verification: AiTaskGoalVerificationDraft | null;
    busy: boolean; error: boolean; verificationFailed: boolean };
  const empty = (): View => ({ owner, result: null, verification: null, busy: false, error: false, verificationFailed: false });
  const [view, setView] = useState<View>(empty);
  type Selection = { owner: typeof selectionOwner; run: string; sections: string[] };
  const emptySelection = (): Selection => ({ owner: selectionOwner, run: '', sections: [] });
  const [selection, setSelection] = useState<Selection>(emptySelection);
  const [visibilityRevision, visibleAgain] = useReducer(value => value + 1, 0);
  const scope = useRef({ owner, selectionOwner, options }); scope.current = { owner, selectionOwner, options };
  const mounted = useRef(false), generation = useRef(0), flight = useRef<AbortController | null>(null);
  const deniedOwner = useRef<typeof owner | null>(null);
  const sameSession = () => {
    const now = runtime.getSession();
    return !runtime.currentSessionSignal().aborted && runtime.currentSessionEpoch() === epoch
      && now.sessionVerified && !!now.tenant?.tenantId && !!now.user && !now.user.isSaasAdmin
      && sessionKey === JSON.stringify([now.sessionVerified, now.tenant.tenantId, now.user, epoch]);
  };
  const permitted = () => {
    try {
      return scope.current.owner === owner && deniedOwner.current !== owner && !document.hidden
        && sameSession() && scope.current.options.current();
    } catch { return false; }
  };
  useEffect(() => { setSelection(emptySelection()); }, [selectionOwner]);
  useEffect(() => {
    const clear = () => { generation.current++; flight.current?.abort(); flight.current = null; setView(empty()); };
    // A new read watermark retracts all material, while the user's choice of
    // an original run/section survives in its independently scoped UI state.
    clear(); mounted.current = true;
    const revoke = () => { clear(); setSelection(emptySelection()); };
    const signal = runtime.currentSessionSignal();
    const unsubscribe = runtime.subscribe(() => { if (!sameSession()) revoke(); else if (!permitted()) clear(); });
    const visibility = () => { clear(); if (!document.hidden) visibleAgain(); };
    document.addEventListener('visibilitychange', visibility); signal.addEventListener('abort', revoke);
    return () => {
      mounted.current = false; generation.current++; flight.current?.abort(); flight.current = null;
      unsubscribe(); document.removeEventListener('visibilitychange', visibility); signal.removeEventListener('abort', revoke);
    };
  }, [owner]);
  const read = async (verify = false) => {
    if (!mounted.current || flight.current || !permitted()) throw Error('AI_SCOPE_CHANGED');
    if (verify && !source.verification) throw Error('AI_RESOURCE_UNAVAILABLE');
    const controller = new AbortController(), token = ++generation.current;
    const signal = AbortSignal.any([controller.signal, runtime.currentSessionSignal()]); flight.current = controller;
    setView({ ...empty(), busy: true });
    const active = () => mounted.current && token === generation.current && flight.current === controller && !signal.aborted && permitted();
    const check = () => { if (!active()) throw Error('AI_SCOPE_CHANGED'); };
    let verificationFailure: unknown;
    try {
      if (!isAiTaskPlanRead({ taskId })) throw Error('AI_RESOURCE_UNAVAILABLE');
      await scope.current.options.beforeRead?.(signal); check();
      let verification: AiTaskGoalVerificationDraft | null = null;
      if (verify) {
        try {
          verification = structuredClone(await source.verification!(taskId, signal)); check();
          if (!isAiTaskGoalVerification(verification, taskId)) throw Error('AI_RESOURCE_UNAVAILABLE');
        } catch (error) {
          check();
          // Only a transient verification failure permits an independent fresh
          // plan read. Denial, invalid material and revision conflict retract all.
          if (accessDenied(error) || !isTransientRefreshError(error)) throw error;
          verificationFailure = error; verification = null;
        }
      }
      const result = verification?.plans ?? structuredClone(await source.plans(taskId, signal)); check();
      if (!isAiTaskPlanObservation(result, taskId)
        || new TextEncoder().encode(JSON.stringify(result)).length > AI_TASK_PLAN_OBSERVATION_LIMITS.bytes) throw Error('AI_RESOURCE_UNAVAILABLE');
      if (taskKey && basisKey(result.task) !== taskKey) throw Error('AI_REVISION_CONFLICT');
      await scope.current.options.beforeRead?.(signal); check();
      await scope.current.options.afterRead?.(signal); check();
      setView({ owner, result, verification, busy: false, error: false, verificationFailed: verificationFailure !== undefined });
    } catch (error) {
      if (active()) {
        setView({ ...empty(), error: true });
        if (accessDenied(error)) {
          deniedOwner.current = owner; setSelection(emptySelection()); scope.current.options.onAccessDenied();
        }
      }
      throw error;
    } finally { if (flight.current === controller) flight.current = null; }
    // The plan can remain useful while the explicit verification action reports
    // its actual failure. A partial read must not flash a successful check.
    if (verificationFailure !== undefined) throw verificationFailure;
  };
  const latestRead = useRef(read); latestRead.current = read;
  const allowed = permitted();
  useEffect(() => {
    if (!autoRead || !allowed) return;
    const frame = requestAnimationFrame(() => {
      if (mounted.current && permitted() && !flight.current) void latestRead.current().catch(() => undefined);
    });
    return () => cancelAnimationFrame(frame);
  }, [owner, autoRead, allowed, visibilityRevision]);
  useEffect(() => {
    if (allowed) return;
    generation.current++; flight.current?.abort(); flight.current = null; setView(empty());
  }, [allowed, owner]);
  const selectedRun = selection.owner === selectionOwner ? selection.run : '';
  const sections = selection.owner === selectionOwner ? selection.sections : [];
  const select = (update: Partial<Pick<Selection, 'run' | 'sections'>>) => {
    if (!permitted() || scope.current.selectionOwner !== selectionOwner) return;
    setSelection(previous => ({ ...(previous.owner === selectionOwner ? previous : emptySelection()), ...update }));
  };
  return { allowed, permitted, view: allowed && view.owner === owner ? view : empty(), read,
    selectedRun, setSelectedRun: (run: string) => select({ run }), sections, setSections: (next: string[]) => select({ sections: next }) };
}
