import type { createAiTaskCenterApi } from "@rental-os/rental-legacy-ai-admin/source/api/aiTaskCenter";
type AiTaskCenterApi = ReturnType<typeof createAiTaskCenterApi>;
import type { AiConversationsApi } from "../api/aiConversations";
import type { PlatformAgentChatProps } from '@rental-os/platform-admin/application';
import type { RentalAssistantSession } from "../host";
import { useRentalAssistant } from "../host";
/** Native console host. Local branches never grant execution or business approval. */
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { fromMessages, visibleMessages, appendNode, updateNode, ROOT, type ChatConversation, type ChatRespond, type ChatModel, type AiChatMessage } from './archive/ai-chat/chat-state';
import type { AgentRunState } from './archive/agent-run/agent-run-state';

import { useLocation } from "../host";




import { OPERATOR_CAPABILITIES, type OperatorArtifact, type OperatorCapability } from './capabilities';
import type { CoreAiConversationPreset } from '@rental-os/core-contracts/ai';
import { NativeOperatorSession, nativeResultText as renderNativeResult, nativeResultModel as renderNativeModel, nativeAgentRun,
  type NativeFrame, type NativeScene, type NativeSend, type NativeLiveText } from './native-session';
import { useAiManagementLocale } from "@rental-os/rental-legacy-ai-admin/source/ai-native/management-locale";
import type { LiveVisibleObservationSession, VisibleSourceReference } from "@rental-os/rental-legacy-ai-admin/source/ai-native/visible-observation-session";
import { AI_QUOTE_GOAL_DRAFT_VERSION, AI_QUOTE_DELIVERABLES, validateAiQuoteGoalInputDraft,
  type AiQuoteDeliverableDraft, type AiTaskSnapshotDraft } from '@rental-os/shared';
import { aiGatewayModelSelectionKey } from '@rental-os/platform-contracts/ai-gateway';
import { useConversationModels } from './conversation-models';
import { RENTAL_STANDARD_AI_SCENES, type RentalStandardAiPresetId } from '@rental-os/rental-core/ai';
import { useNativeTaskObservation } from './task-observation';
import { taskCenterSnapshotKey } from '@rental-os/rental-legacy-ai-admin/source/ai-native/task-center-reader';
import { conversationReadAccessDenied } from '../ai-native/conversation-read-errors';
import { ConversationAdmissionSession } from '../ai-native/conversation-admission-session';
export type OperatorView = 'chat' | 'plugins' | 'automations' | 'home' | 'tasks' | 'attention' | 'recent';
interface ThreadDetails { capabilityId: string; artifact?: OperatorArtifact; step: number; running: boolean; receipt?: string; run?: AgentRunState; runId?: string; runModel?: ChatModel; revisionRequest?: string; native?: NativeFrame; hasOriginal?: boolean;
  quoteDeliverable?: AiQuoteDeliverableDraft }
export const NATIVE_GATEWAY_MODEL: ChatModel = { id: 'server-route', name: '服务端路由', note: '采用服务端当前受权路由' };
const id = () => crypto.randomUUID();
function consoleOwner(auth: RentalAssistantSession, epoch: number) {
  return JSON.stringify([auth.tenant?.tenantId, auth.currentWorkspaceId, auth.user,
    auth.tenant?.categoryCode, auth.tenant?.capabilities, epoch]);
}
type DraftHandoff = NonNullable<ReturnType<NonNullable<PlatformAgentChatProps['beginDraftHandoff']>>>;
type TaskDraftLocation = Extract<Parameters<DraftHandoff>[0], { taskId: string }>;
type PendingDraftAdmission = Omit<TaskDraftLocation, 'taskId'> & { chatId: string; turnId: string; requestHash: string; inputRef: string };
type DraftRequest = { chatId: string; apply: DraftHandoff; signal: AbortSignal; createdConversationId?: string; taskObserved: boolean };
type ContextDraft = NonNullable<PlatformAgentChatProps['contextDraft']>;
type OrderQuestion = NonNullable<NativeSend['question']> | '';
type GoalFields = { orderId: string; orderQuestion: OrderQuestion; openingSections: string[]; quoteDeliverable?: AiQuoteDeliverableDraft };
const questions = ['status', 'fees', 'payments', 'next_steps'] as const;

/** The shared shell stores the opaque snapshot. Only Rental interprets it. */
function rentalGoalFields(value: ReturnType<ContextDraft['read']>, scene: NativeScene | undefined): GoalFields {
  const draft = value?.scene === scene ? value : undefined;
  return {
    orderId: scene === 'order_explanation' && typeof draft?.orderId === 'string' ? draft.orderId : '',
    orderQuestion: scene === 'order_explanation' ? questions.find(question => question === draft?.orderQuestion) ?? '' : '',
    openingSections: scene === 'opening_diagnosis' && Array.isArray(draft?.openingSections)
      ? draft.openingSections.filter((section): section is string => typeof section === 'string') : [],
    quoteDeliverable: scene === 'quote_clarification' ? AI_QUOTE_DELIVERABLES.find(deliverable => deliverable === draft?.quoteDeliverable) : undefined,
  };
}
/** Shared primary workbench consumes the same original console state. The
 * current callback comes from the host's member catalogue, never a URL flag. */
export interface OperatorWorkbenchBinding {
  capability: OperatorCapability;
  preset: CoreAiConversationPreset;
  conversationId?: string;
  admissionKey?: string; taskId?: string;
  current(): boolean;
  onConversationChange?(id?: string, origin?: 'created'): void;
  beginDraftHandoff?: PlatformAgentChatProps['beginDraftHandoff'];
  contextDraft?: ContextDraft;
}
function useOperatorState(workbench?: OperatorWorkbenchBinding) {
  const { APP_ROUTES, aiConversationsApi, aiTaskCenterApi, canAccessRoute, currentSessionEpoch, currentSessionSignal, useAuthStore } = useRentalAssistant();

  const auth = useAuthStore(), location = useLocation();
  const [liveText, setLiveText] = useState<(NativeLiveText & { chatId: string; owner: AbortController }) | null>(null);
  const workbenchRef = useRef(workbench); workbenchRef.current = workbench;
  const notifiedConversation = useRef<string | undefined>(workbench?.conversationId);
  const draftRequest = useRef<DraftRequest | null>(null), pendingDraft = useRef<PendingDraftAdmission | null>(null);
  const adoptedTask = useRef<{ chatId: string; location: TaskDraftLocation } | null>(null);
  const language = useAiManagementLocale(), languageRef = useRef(language);
  languageRef.current = language;
  const nativeResultText = (frame: NativeFrame) => renderNativeResult(frame, (chinese, english) =>
    languageRef.current.locale === 'en-US' ? english : languageRef.current.t(chinese));
  const nativeResultModel = (frame: NativeFrame) => renderNativeModel(frame, (chinese, english) =>
    languageRef.current.locale === 'en-US' ? english : languageRef.current.t(chinese));
  const taskReadLabel = (chinese: string, english: string) => languageRef.current.locale === 'en-US' ? english : languageRef.current.t(chinese);
  const identity = JSON.stringify([auth.tenant?.tenantId, auth.currentWorkspaceId, auth.user?.id]);
  const owner = consoleOwner(auth, currentSessionEpoch());
  const permitted = workbench ? workbench.current() ? [workbench.capability] : [] : OPERATOR_CAPABILITIES.filter(capability => {
    const route = Object.values(APP_ROUTES).find(entry => entry.path === capability.route);
    return route && canAccessRoute(route, auth.hasPermission, auth.hasCapability, auth.tenant?.categoryCode, !!auth.user?.isSaasAdmin, auth.hasTenantMembershipPermission);
  });
  const [disabled, setDisabled] = useState<string[]>([]), [notice, setNotice] = useState('');
  const available = permitted.filter(item => !disabled.includes(item.id));
  const first = workbench?.capability ?? permitted.find(item => item.id === 'booking') ?? permitted[0] ?? OPERATOR_CAPABILITIES.find(item => item.id === 'booking')!;
  const [chats, setChats] = useState<ChatConversation[]>(() => [fromMessages(id(), '新对话', [], '今天')]);
  const [activeId, setActiveId] = useState(chats[0].id);
  const [details, setDetails] = useState<Record<string, ThreadDetails>>(() => ({ [chats[0].id]: { capabilityId: first.id, running: false, step: 0 } }));
  const [view, setView] = useState<OperatorView>(workbench ? 'chat' : 'home');
  const [queuedPrompt, setQueuedPrompt] = useState<{ id: string; text: string; chatId: string } | null>(null);
  const [localOrderId, setLocalOrderId] = useState('');
  const [localOpeningSections, setLocalOpeningSections] = useState<string[]>([]);
  const [historyPage, setHistoryPage] = useState<{ scene: NativeScene; status: 'active' | 'archived'; next: string | null } | null>(null);
  const historyRequest = useRef(0);
  const [localQuestion, setLocalQuestion] = useState<OrderQuestion>('');
  const request = useRef<AbortController | null>(null), generation = useRef(0), alive = useRef(true), objectUrls = useRef<string[]>([]);
  const originalRead = useRef(false), [readingOriginal, setReadingOriginal] = useState(false);
  const replies = useRef(new Map<string, string>()), startingReply = useRef(new Map<string, string>());
  const lastConversation = useRef(new Map<string, string>([[first.id, chats[0].id]]));
  const threads = chats.map(chat => ({ ...chat, messages: visibleMessages(chat), ...(details[chat.id] ?? { capabilityId: first.id, running: false, step: 0 }) }));
  const refs = useRef({ threads, activeId, owner, view, pathname: location.pathname });
  refs.current = { threads, activeId, owner, view, pathname: location.pathname };
  const active = threads.find(thread => thread.id === activeId) ?? threads[0];
  const capability = workbench?.capability ?? OPERATOR_CAPABILITIES.find(item => item.id === active.capabilityId) ?? first;
  const scene = capability.nativeScene, enabled = !!scene && available.some(item => item.id === capability.id);
  const sharedDraft = workbench?.contextDraft;
  const savedOrderSearch = sharedDraft?.presentation?.read()?.orderSearch;
  const draftLocation = JSON.stringify([workbench?.conversationId, workbench?.admissionKey, workbench?.taskId]);
  const orderSearchDraft = scene === 'order_explanation' && sharedDraft?.presentation ? {
    identity: JSON.stringify([owner, activeId, draftLocation, location.key]),
    value: typeof savedOrderSearch === 'string' && savedOrderSearch.length <= 191 ? savedOrderSearch : '',
    onChange: (value: string) => {
      const selected = workbenchRef.current;
      if (value.length > 191 || !current() || refs.current.activeId !== activeId || active.running
        || JSON.stringify([selected?.conversationId, selected?.admissionKey, selected?.taskId]) !== draftLocation) return;
      sharedDraft.presentation?.update(previous => {
        if (previous?.orderSearch === value) return previous;
        if (value) return { ...previous, orderSearch: value };
        const { orderSearch: _removed, ...rest } = previous ?? {};
        return Object.keys(rest).length ? rest : undefined;
      });
    },
  } : undefined;
  const localGoalFields = { orderId: localOrderId, orderQuestion: localQuestion, openingSections: localOpeningSections, quoteDeliverable: active.quoteDeliverable };
  const goalFields = sharedDraft ? rentalGoalFields(sharedDraft.read(), scene) : localGoalFields;
  const { orderId, orderQuestion, openingSections, quoteDeliverable } = goalFields;
  const entryAllowed = workbench ? workbench.current() : canAccessRoute(APP_ROUTES.aiOperator);
  const capabilityAllowed = permitted.some(item => item.id === capability.id);
  const current = () => {
    const now = useAuthStore.getState();
    const selected = refs.current.threads.find(thread => thread.id === refs.current.activeId);
    const selectedPath = OPERATOR_CAPABILITIES.find(item => item.id === selected?.capabilityId)?.route;
    const selectedRoute = Object.values(APP_ROUTES).find(route => route.path === selectedPath);
    const standard = workbenchRef.current;
    const routeAllowed = standard ? refs.current.pathname === '/agent' && standard.current()
      : refs.current.pathname === APP_ROUTES.aiOperator.path && canAccessRoute(APP_ROUTES.aiOperator) && !!selectedRoute && canAccessRoute(selectedRoute);
    return alive.current && !document.hidden && (refs.current.view === 'chat' || refs.current.view === 'home') && routeAllowed
      && !!now.token && now.sessionVerified && !!now.user && !now.user.isSaasAdmin && !!now.tenant?.tenantId && !!now.currentWorkspaceId
      && owner === consoleOwner(now, currentSessionEpoch());
  };
  const updateGoalFields = (patch: Partial<GoalFields>) => {
    if (!scene || !current() || refs.current.activeId !== activeId) return;
    sharedDraft?.update(value => {
      const next = { ...rentalGoalFields(value, scene), ...patch };
      if (!next.orderId && !next.orderQuestion && !next.openingSections.length && !next.quoteDeliverable) return undefined;
      return { scene, ...next };
    });
  };
  const setOrderId = (value: string) => sharedDraft ? updateGoalFields({ orderId: value }) : setLocalOrderId(value);
  const setOrderQuestion = (value: OrderQuestion) => sharedDraft ? updateGoalFields({ orderQuestion: value }) : setLocalQuestion(value);
  const setOpeningSections = (value: string[]) => sharedDraft ? updateGoalFields({ openingSections: [...value] }) : setLocalOpeningSections(value);
  const resetLocalGoal = () => { setLocalOrderId(''); setLocalQuestion(''); setLocalOpeningSections([]); };
  function trackDraft(chatId: string, signal: AbortSignal) {
    if (signal.aborted || draftRequest.current && !draftRequest.current.signal.aborted) return;
    const apply = workbenchRef.current?.beginDraftHandoff?.();
    if (!apply) return;
    const tracked: DraftRequest = { chatId, signal, apply, taskObserved: false };
    draftRequest.current = tracked;
    return tracked;
  }
  function finishDraft(tracked: DraftRequest | undefined, selected: boolean) {
    if (!tracked || draftRequest.current !== tracked) return;
    draftRequest.current = null;
    const conversationId = tracked.createdConversationId;
    // The confirmed conversation still owns its draft while the Task outcome is unresolved.
    if (!tracked.taskObserved && conversationId && selected && tracked.apply({ conversationId }))
      notifiedConversation.current = conversationId;
  }
  function adoptTaskDraft(chatId: string, frame: NativeFrame, apply: DraftHandoff) {
    const pending = pendingDraft.current, turn = frame.turn;
    if (!pending || pending.chatId !== chatId || !turn?.task || refs.current.activeId !== chatId || !current()
      || frame.conversationId !== pending.conversationId || turn.admissionKey !== pending.admissionKey
      || turn.turnId !== pending.turnId || turn.requestHash !== pending.requestHash || turn.original.inputRef !== pending.inputRef) return;
    const location = { conversationId: frame.conversationId, admissionKey: turn.admissionKey, taskId: turn.task.taskId };
    pendingDraft.current = null;
    applyTaskDraft(chatId, location, apply);
  }
  function applyTaskDraft(chatId: string, location: TaskDraftLocation, apply: DraftHandoff) {
    if (apply(location)) {
      adoptedTask.current = { chatId, location };
      notifiedConversation.current = location.conversationId;
    }
  }
  // A remounted composer can recover its draft location through the same
  // admission journal. An arbitrary current or historical Task is insufficient.
  async function recoverDraftLocation(frame: NativeFrame, signal: AbortSignal, selected: () => boolean): Promise<TaskDraftLocation | null> {
    const turn = frame.turn;
    if (!selected() || signal.aborted || frame.historical || frame.taskRead || !turn?.task
      || frame.observation?.currentTurn?.admissionKey !== turn.admissionKey) return null;
    let storage: Storage;
    try { storage = window.sessionStorage; } catch { return null; }
    const admission = new ConversationAdmissionSession(frame.conversationId, aiConversationsApi, selected, storage,
      `ai-conversation-admission:${identity}:${frame.conversationId}`);
    try {
      const receipt = (await admission.reconcile()).result;
      if (!selected() || signal.aborted || !receipt?.task || receipt.turnId !== turn.turnId || receipt.admissionKey !== turn.admissionKey
        || receipt.requestHash !== turn.requestHash || receipt.original.inputRef !== turn.original.inputRef
        || receipt.task.taskId !== turn.task.taskId || receipt.task.runId !== turn.task.runId) return null;
      return { conversationId: frame.conversationId, admissionKey: turn.admissionKey, taskId: turn.task.taskId };
    } catch { return null; }
    finally { admission.dispose(); }
  }
  const native = useMemo(() => {
    let storage: Storage | undefined; try { storage = window.sessionStorage; } catch { /* missing locator storage fails closed */ }
    return new NativeOperatorSession({ api: aiConversationsApi, tasks: aiTaskCenterApi, storage, identity, current,
      capabilityPreset: workbench?.preset, changed: (chatId, frame, origin) => {
      if (frame.turn && startingReply.current.has(chatId)) {
        replies.current.set(`${chatId}:${frame.turn.admissionKey}`, startingReply.current.get(chatId)!);
        startingReply.current.delete(chatId);
      }
      if (current()) {
        setDetails(previous => ({ ...previous, [chatId]: { ...previous[chatId], hasOriginal: true, native: frame, runId: frame.turn?.task?.runId, ...(frame.snapshot ? { run: nativeAgentRun(frame.snapshot) } : {}) } }));
        const tracked = draftRequest.current;
        if (tracked?.chatId === chatId) {
          if (tracked.signal.aborted || refs.current.activeId !== chatId) return;
          if (origin === 'created') tracked.createdConversationId = frame.conversationId;
          if (origin === 'admitted' && frame.turn) {
            const { admissionKey, turnId, requestHash, original } = frame.turn;
            pendingDraft.current = { chatId, conversationId: frame.conversationId, admissionKey, turnId, requestHash, inputRef: original.inputRef };
          }
          if (origin === 'taskCreated') {
            tracked.taskObserved = true;
            adoptTaskDraft(chatId, frame, tracked.apply);
            notifiedConversation.current = frame.conversationId;
          }
          return;
        }
        const activeWorkbench = workbenchRef.current;
        if (frame.readyForNext && pendingDraft.current?.chatId === chatId && pendingDraft.current.conversationId === frame.conversationId)
          pendingDraft.current = null;
        const leavingTask = frame.readyForNext && !frame.requestedAdmissionKey
          && (activeWorkbench?.admissionKey || adoptedTask.current?.chatId === chatId);
        if (activeWorkbench && (leavingTask || notifiedConversation.current !== frame.conversationId)) {
          if (leavingTask && activeWorkbench.admissionKey && activeWorkbench.beginDraftHandoff) {
            const turn = frame.turn;
            if (refs.current.activeId !== chatId || activeWorkbench.conversationId !== frame.conversationId
              || !turn?.task || turn.admissionKey !== activeWorkbench.admissionKey
              || activeWorkbench.taskId && activeWorkbench.taskId !== turn.task.taskId) return;
            if (!activeWorkbench.beginDraftHandoff()?.({ conversationId: frame.conversationId,
              closedTask: { admissionKey: turn.admissionKey, taskId: turn.task.taskId } })) {
              // The destination may already own independent input. Keeping
              // the source partition leaves both drafts available by location.
              activeWorkbench.onConversationChange?.(frame.conversationId);
            }
            adoptedTask.current = null;
            notifiedConversation.current = frame.conversationId;
            return;
          }
          notifiedConversation.current = frame.conversationId;
          if (leavingTask) adoptedTask.current = null;
          if (leavingTask || activeWorkbench.conversationId !== frame.conversationId)
            activeWorkbench.onConversationChange?.(frame.conversationId, origin === 'created' ? origin : undefined);
        }
      }
    } });
  }, [owner]);
  function matchesWorkbenchLocation(conversationId: string, admissionKey?: string, taskId?: string) {
    const frame = native.frame(activeId);
    if (!frame || frame.conversationId !== conversationId) return false;
    if (frame.requestedAdmissionKey === admissionKey && (!taskId || frame.turn?.task?.taskId === taskId)) return true;
    // An acknowledged send already owns this live frame. The route can adopt its exact Task without reopening it.
    const adopted = adoptedTask.current;
    return Boolean(admissionKey && taskId && adopted?.chatId === activeId && !frame.readyForNext
      && adopted.location.conversationId === conversationId && adopted.location.admissionKey === admissionKey && adopted.location.taskId === taskId
      && frame.turn?.admissionKey === admissionKey && frame.turn.task?.taskId === taskId);
  }
  const taskFrame = active.native;
  const taskOwner = taskFrame?.turn?.task && !taskFrame.taskRead
    ? JSON.stringify([owner, activeId, taskFrame.conversationId, taskFrame.turn.admissionKey, taskFrame.turn.task.taskId]) : null;
  const clearReplyMaterial = (message: string, preserveActiveReply = false) => setChats(previous => previous.map(chat => chat.id === activeId ? { ...chat,
    nodes: chat.nodes.map(node => node.role === 'assistant' && !(preserveActiveReply && active.running && ['thinking', 'streaming'].includes(node.status ?? '')) ? { ...node, content: '', reasoning: undefined, thoughtFor: undefined,
      sources: [], tools: [], model: undefined, error: message, status: 'error' as const } : node) } : chat));
  const taskObservation = useNativeTaskObservation({ owner: taskOwner, snapshot: taskFrame?.snapshot, suspended: readingOriginal,
    current: () => current() && !originalRead.current, signal: currentSessionSignal(), read: async signal => {
      if (!taskFrame?.turn?.task || !current() || refs.current.activeId !== activeId) throw Error('AI_SCOPE_CHANGED');
      const result = await aiTaskCenterApi.snapshot(taskFrame.turn.task.taskId, signal);
      if (!current() || refs.current.activeId !== activeId || result.taskId !== taskFrame.turn.task.taskId
        || result.sceneCode !== taskFrame.turn.capabilityCode || result.sceneVersion !== taskFrame.turn.capabilityVersion) throw Error('AI_SCOPE_CHANGED');
      return result;
    }, onSnapshot: snapshot => {
      native.observeTask(activeId, snapshot); clearReplyMaterial(taskReadLabel('任务已有新进展，请核对当前成果。', 'The task has changed. Check its current results.'), true);
    }, onFailure: error => {
      if (conversationReadAccessDenied(error, false)) withdraw(taskReadLabel('当前权限或范围已变化，请重新核对原请求。', 'Access or scope has changed. Read the original request again.'), true);
      else { native.withholdTask(activeId); clearReplyMaterial(taskReadLabel('任务状态当前无法核实。', 'The task status could not be verified.'));
        setNotice(taskReadLabel('任务状态当前无法核实，已停止更新；请重新读取原对话。', 'The task status could not be verified. Updating has stopped; read the original conversation again.')); }
    } });
  const models = useConversationModels({ api: aiConversationsApi, owner, chatId: activeId, scene,
    sceneVersion: workbench?.preset ? RENTAL_STANDARD_AI_SCENES[workbench.preset.presetId as RentalStandardAiPresetId]?.version : undefined, preset: workbench?.preset,
    conversationId: workbench?.conversationId ?? active.native?.conversationId, busy: active.running, current });
  function cancel() { generation.current++; request.current?.abort(); request.current = null; originalRead.current = false;
    if (alive.current) setReadingOriginal(false); }
  function withdraw(message: string, discardDraft = false) {
    adoptedTask.current = null;
    if (discardDraft) sharedDraft?.discard();
    cancel(); native.retract(); resetLocalGoal(); setNotice(message);
    setChats(previous => previous.map(chat => fromMessages(chat.id, chat.title, [], chat.group)));
    setDetails(previous => Object.fromEntries(Object.entries(previous).map(([key, value]) => [key,
      { capabilityId: value.capabilityId, hasOriginal: value.hasOriginal || !!value.native, step: 0, running: false }])));
  }
  useEffect(() => {
    alive.current = true;
    const hide = () => { if (document.hidden) withdraw('页面已隐藏，返回后请读取原对话。'); };
    document.addEventListener('visibilitychange', hide);
    return () => { alive.current = false; cancel(); native.retract(); objectUrls.current.forEach(url => URL.revokeObjectURL(url)); document.removeEventListener('visibilitychange', hide); };
  }, [native]);
  const visiblePath = workbench ? '/agent' : APP_ROUTES.aiOperator.path;
  const wasVisible = useRef(location.pathname === visiblePath && (view === 'chat' || view === 'home'));
  useEffect(() => {
    const visible = location.pathname === visiblePath && (view === 'chat' || view === 'home');
    if (wasVisible.current && !visible) withdraw('返回聊天后，请读取原对话。');
    wasVisible.current = visible;
  }, [location.pathname, view, native]);
  useEffect(() => {
    if (!entryAllowed || !capabilityAllowed) withdraw('当前权限或来源已变化，请重新核对原请求。');
  }, [entryAllowed, capabilityAllowed, native]);
  function createConversation(capabilityId = capability.id) {
    if (!available.some(item => item.id === capabilityId)) return activeId;
    adoptedTask.current = null;
    cancel(); const chatId = id(); setChats(previous => [fromMessages(chatId, '新对话', [], '今天'), ...previous]);
    setDetails(previous => ({ ...previous, [chatId]: { capabilityId, step: 0, running: false } }));
    lastConversation.current.set(capabilityId, chatId); setActiveId(chatId); setView('chat'); resetLocalGoal(); setNotice('');
    if (workbenchRef.current) { notifiedConversation.current = undefined; workbenchRef.current.onConversationChange?.(); }
    return chatId;
  }
  function showOriginalReply(chatId: string, frame: NativeFrame) {
    setChats(previous => previous.map(chat => { if (chat.id !== chatId) return chat;
      const key = `${chatId}:${frame.turn?.admissionKey ?? 'unobserved'}`;
      const nodeId = replies.current.get(key) ?? `original:${key}`;
      replies.current.set(key, nodeId);
      return chat.nodes.some(node => node.id === nodeId) ? updateNode(chat, nodeId, { content: nativeResultText(frame), model: nativeResultModel(frame), error: undefined, status: 'done' })
        : appendNode(chat, { id: nodeId, parent: visibleMessages(chat).at(-1)?.id ?? ROOT, role: 'assistant', content: nativeResultText(frame), model: nativeResultModel(frame), status: 'done' }); }));
  }
  async function readOriginal(chatId = activeId) {
    if (!current()) throw Error('AI_SCOPE_CHANGED'); cancel(); const abort = new AbortController(); request.current = abort;
    originalRead.current = true; setReadingOriginal(true);
    const selection = generation.current;
    const selected = () => current() && !abort.signal.aborted && selection === generation.current && refs.current.activeId === chatId;
    const pending = pendingDraft.current, workbench = workbenchRef.current;
    const tracked = trackDraft(chatId, abort.signal);
    try { const target = refs.current.threads.find(thread => thread.id === chatId), original = target?.native;
      const recovering = tracked && !workbench?.admissionKey && !workbench?.taskId
        && native.locatorsSnapshot().some(row => row.pending && row.chatId === chatId && row.scene === scene);
      const frame = original?.historical ? await native.open(chatId, original.conversationId, original.scene, abort.signal,
        original.requestedAdmissionKey, original.expectedTaskId) : await native.read(chatId, abort.signal);
      if (!selected()) throw Error('AI_SCOPE_CHANGED');
      if (tracked && pending?.chatId === chatId && pending.conversationId === frame.conversationId && pendingDraft.current === pending)
        adoptTaskDraft(chatId, frame, tracked.apply);
      else if (tracked && recovering) {
        const location = await recoverDraftLocation(frame, abort.signal, selected);
        if (!selected()) throw Error('AI_SCOPE_CHANGED');
        if (location) { tracked.taskObserved = true; applyTaskDraft(chatId, location, tracked.apply); }
      }
      showOriginalReply(chatId, frame); setNotice('');
    } catch (error) { if (selected()) {
      if (conversationReadAccessDenied(error, false)) workbench?.contextDraft?.discard();
      setDetails(previous => ({ ...previous, [chatId]: { ...previous[chatId], native: undefined, run: undefined, hasOriginal: true } }));
      setChats(previous => previous.map(chat => chat.id === chatId ? { ...chat, nodes: chat.nodes.map(node => node.role === 'assistant' ? { ...node, content: '', sources: [], tools: [], error: '原结果当前不可读取。', status: 'error' as const } : node) } : chat));
      setNotice('原结果当前不可读取，请保留原操作，稍后再次核对。'); } throw error; }
    finally {
      finishDraft(tracked, selected());
      if (request.current === abort) { request.current = null; originalRead.current = false; if (alive.current) setReadingOriginal(false); }
    }
  }
  const selectedRead = useRef<string | null>(null);
  useEffect(() => {
    const chatId = selectedRead.current;
    if (chatId && current()) { selectedRead.current = null; void readOriginal(chatId).catch(() => undefined); }
  }, [activeId, view]);
  function selectConversation(chatId: string) {
    const target = refs.current.threads.find(thread => thread.id === chatId); if (!target || !available.some(item => item.id === target.capabilityId)) return;
    adoptedTask.current = null;
    cancel(); setActiveId(chatId); setView('chat'); resetLocalGoal(); setNotice(''); lastConversation.current.set(target.capabilityId, chatId);
    if (workbenchRef.current) { notifiedConversation.current = target.native?.conversationId; workbenchRef.current.onConversationChange?.(target.native?.conversationId); }
    if (target.native || target.hasOriginal) {
      if (current() && refs.current.activeId === chatId) void readOriginal(chatId).catch(() => undefined);
      else selectedRead.current = chatId;
    }
  }
  function chooseCapability(capabilityId: string) {
    if (!available.some(item => item.id === capabilityId)) return;
    const previous = refs.current.threads.find(thread => thread.id === lastConversation.current.get(capabilityId));
    if (previous) selectConversation(previous.id); else createConversation(capabilityId);
  }
  async function history(status: 'active' | 'archived' = 'active', beforeId?: string) {
    if (!scene || !current()) return;
    const abort = new AbortController(), selection = generation.current, chatId = activeId, attempt = ++historyRequest.current;
    const selected = () => current() && selection === generation.current && refs.current.activeId === chatId && attempt === historyRequest.current;
    try { const rows = await native.history(scene, abort.signal, status, beforeId); if (!selected()) return;
      setHistoryPage({ scene, status, next: rows.nextBeforeId });
      const originals = native.locatorsSnapshot().filter(row => row.scene === scene);
      const serverItems = rows.items.filter(row => !originals.some(original => original.conversationId === row.conversationId));
      setChats(previous => [...previous, ...originals.filter(row => !previous.some(chat => chat.id === row.chatId)).map(row => fromMessages(row.chatId, '原操作待核对', [], '原操作'))]);
      setDetails(previous => ({ ...previous, ...Object.fromEntries(originals.filter(row => !previous[row.chatId]).map(row => [row.chatId, { capabilityId: capability.id, hasOriginal: true, running: false, step: 0 }])) }));
      setChats(previous => [...previous, ...serverItems.filter(row => !previous.some(chat => chat.id === row.conversationId)).map(row => fromMessages(row.conversationId, `${capability.name} · ${new Date(row.createdAt).toLocaleString()}`, [], status === 'archived' ? '已归档' : '原对话'))]);
      setDetails(previous => ({ ...previous, ...Object.fromEntries(serverItems.filter(row => !previous[row.conversationId]).map(row => [row.conversationId, { capabilityId: capability.id, running: false, step: 0,
        native: { conversationId: row.conversationId, scene, turn: null, result: null, historical: true, phase: 'result' } }])) }));
    } catch { if (selected()) setNotice('原对话当前不可读取。'); }
  }
  async function openNative(conversationId: string, capabilityCode: NativeScene, admissionKey?: string, taskId?: string) {
    if (!current()) throw Error('AI_SCOPE_CHANGED'); const item = permitted.find(item => item.nativeScene === capabilityCode); if (!item) throw Error('AI_SCOPE_CHANGED');
    adoptedTask.current = null;
    if (native.frame(refs.current.activeId)?.conversationId !== conversationId) {
      // URL history selection shares this provider. Do not carry another
      // dialogue's order/question/sections into a later round of this one.
      resetLocalGoal();
    }
    cancel(); const abort = new AbortController(); request.current = abort;
    originalRead.current = true; setReadingOriginal(true);
    const selection = generation.current, startingChatId = refs.current.activeId;
    const selected = () => current() && !abort.signal.aborted && selection === generation.current && refs.current.activeId === startingChatId;
    try {
      const existing = refs.current.threads.find(thread => thread.id === conversationId || thread.native?.conversationId === conversationId);
      const original = native.locatorsSnapshot().find(row => row.conversationId === conversationId && row.scene === capabilityCode);
      const chatId = existing?.id ?? original?.chatId ?? conversationId;
      const workbench = workbenchRef.current;
      const apply = !admissionKey && !taskId && original?.pending && original.chatId === chatId && workbench?.conversationId === conversationId
        ? workbench.beginDraftHandoff?.() : undefined;
      const frame = await native.open(chatId, conversationId, capabilityCode, abort.signal, admissionKey, taskId); if (!selected()) throw Error('AI_SCOPE_CHANGED');
      const recovered = apply ? await recoverDraftLocation(frame, abort.signal, selected) : null;
      if (!selected()) throw Error('AI_SCOPE_CHANGED');
      const key = `${chatId}:${frame.turn?.admissionKey ?? 'unobserved'}`, nodeId = replies.current.get(key) ?? `original:${key}`;
      replies.current.set(key, nodeId);
      setChats(previous => {
        const chat = previous.find(value => value.id === chatId) ?? fromMessages(chatId, item.name, [], '原对话');
        const updated = chat.nodes.some(node => node.id === nodeId)
          ? updateNode(chat, nodeId, { content: nativeResultText(frame), model: nativeResultModel(frame), error: undefined, status: 'done' })
          : appendNode(chat, { id: nodeId, parent: visibleMessages(chat).at(-1)?.id ?? ROOT, role: 'assistant', content: nativeResultText(frame), model: nativeResultModel(frame), status: 'done' });
        return previous.some(value => value.id === chatId) ? previous.map(value => value.id === chatId ? updated : value) : [updated, ...previous];
      });
      setDetails(previous => ({ ...previous, [chatId]: { ...previous[chatId], capabilityId: item.id, native: frame, hasOriginal: true, running: false, step: 0 } }));
      lastConversation.current.set(item.id, chatId); setActiveId(chatId); setView('chat'); setNotice('');
      if (recovered && apply) applyTaskDraft(chatId, recovered, apply);
    } catch (error) { if (selected()) {
      if (conversationReadAccessDenied(error, false)) sharedDraft?.discard();
      setNotice('原对话不可读取，未启动任务。');
    } throw error; }
    finally { if (request.current === abort) { request.current = null; originalRead.current = false; if (alive.current) setReadingOriginal(false); } }
  }
  const canSend = (text: string, explain = true) => {
    const blocked = (message: string) => { if (explain) setNotice(message); return false; };
    const { orderId, orderQuestion, openingSections, quoteDeliverable } = sharedDraft ? rentalGoalFields(sharedDraft.read(), scene) : localGoalFields;
    if (!current() || !enabled) return false;
    if (models.required && !models.canSend()) return blocked('请刷新模型列表并选择当前获准的模型或组织策略。消息仍保留在输入框。');
    if (workbenchRef.current?.conversationId && native.frame(activeId)?.conversationId !== workbenchRef.current.conversationId) {
      return blocked('请先读取当前原对话，不能在未核实的历史定位下创建新任务。');
    }
    if (workbenchRef.current?.admissionKey && (native.frame(activeId)?.requestedAdmissionKey !== workbenchRef.current.admissionKey
      || workbenchRef.current.taskId && native.frame(activeId)?.turn?.task?.taskId !== workbenchRef.current.taskId))
      return blocked('请先核对所选原任务，不能使用其他轮次的结果。');
    if (scene === 'quote_clarification' && !validateAiQuoteGoalInputDraft({ kind: 'quote_goal',
      draftVersion: AI_QUOTE_GOAL_DRAFT_VERSION, goalText: text,
      ...(quoteDeliverable === undefined ? {} : { deliverable: quoteDeliverable }) })) {
      return blocked('请填写不超过4096字的租赁需求，消息仍保留在输入框。');
    }
    if (scene === 'quote_clarification' && workbenchRef.current && quoteDeliverable === undefined)
      return blocked('请先明确本次交付是保存报价方案，还是经审批创建订单。消息仍保留在输入框。');
    try {
      const readyForNext = active.native?.readyForNext && native.frame(activeId)?.readyForNext;
      if (!readyForNext && (active.native || active.hasOriginal || native.hasOriginal(activeId)) || native.locatorsSnapshot().some(row => row.pending)) {
        return blocked('当前轮次已受理或原结果待核对。新输入仍保留在输入框，请先核对原结果，并在工作区补充条件或确认。');
      }
    } catch { return blocked('原操作定位不可读取，消息仍保留在输入框。'); }
    if (scene === 'order_explanation' && !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,190}$/u.test(orderId.trim())) return blocked('请先在工作区填写真实订单编号。消息仍保留在输入框。');
    if (scene === 'order_explanation' && !orderQuestion) return blocked('请先在工作区明确选择本次订单问题。消息仍保留在输入框。');
    if (scene === 'opening_diagnosis' && !openingSections.length) return blocked('请先在工作区选择要检查的分区。消息仍保留在输入框。');
    return !!text.trim();
  };
  const respond = async function* (messages: Parameters<ChatRespond>[0], { signal, chatId, model }: Parameters<ChatRespond>[1],
    visible?: LiveVisibleObservationSession | null) {
    const targetId = chatId ?? activeId, target = refs.current.threads.find(thread => thread.id === targetId);
    if (!scene || !enabled || !current() || target?.capabilityId !== capability.id || targetId !== refs.current.activeId) throw Error('AI_SCOPE_CHANGED');
    const choice = models.required ? models.choice : null;
    if (models.required && (!models.canSend() || !choice || model.id !== aiGatewayModelSelectionKey(choice)))
      throw Error('模型选择已失效，请刷新并重新选择。消息仍保留。');
    const latest = messages.filter(message => message.role === 'user').at(-1); if (latest?.attachments?.length) throw Error('此入口尚未开放附件上传，请使用原识别入口。');
    const settleDraft = sharedDraft?.captureSubmittedText?.(latest?.content ?? '');
    if (sharedDraft?.captureSubmittedText && !settleDraft)
      throw Error(taskReadLabel('当前草稿已变化，请核对后再发送。', 'The current draft changed. Check it before sending.'));
    const draftAtSend = sharedDraft?.read();
    const fields = sharedDraft ? rentalGoalFields(draftAtSend, scene) : { ...localGoalFields, quoteDeliverable: target.quoteDeliverable };
    const abort = new AbortController(); request.current = abort; const cancelRead = () => abort.abort(); signal.addEventListener('abort', cancelRead, { once: true }); if (signal.aborted) abort.abort();
    const tracked = trackDraft(targetId, abort.signal);
    setDetails(previous => ({ ...previous, [targetId]: { ...previous[targetId], running: true } }));
    try { const original = target?.native;
      // A composer message always means new input. Original reads have their
      // own action and may never masquerade as the answer to this message.
      const readyForNext = original?.readyForNext && native.frame(targetId)?.readyForNext;
      if (!readyForNext && (original || target?.hasOriginal || native.hasOriginal(targetId))) throw Error('新输入未发送，请读取原结果。');
      const preview = scene === 'opening_diagnosis' && workbenchRef.current ? (value: NativeLiveText | null) => {
        if (!alive.current) return;
        if (!value || !current() || abort.signal.aborted || request.current !== abort || refs.current.activeId !== targetId) {
          setLiveText(previous => previous?.owner === abort ? null : previous);
          return;
        }
        setLiveText(previous => previous?.owner === abort && previous.revision === value.revision && previous.text === value.text
          ? previous : { ...value, chatId: targetId, owner: abort });
      } : undefined;
      const frame = await native.send({ chatId: targetId, scene, text: latest?.content ?? '', orderId: fields.orderId.trim(), question: fields.orderQuestion || undefined,
        sections: fields.openingSections, ...(choice ? { modelSelection: choice } : {}),
        ...(fields.quoteDeliverable === undefined ? {} : { deliverable: fields.quoteDeliverable }) }, abort.signal, visible, preview);
      const selectedWorkbench = workbenchRef.current;
      if (!current() || abort.signal.aborted || request.current !== abort || refs.current.activeId !== targetId
        || selectedWorkbench?.conversationId && selectedWorkbench.conversationId !== frame.conversationId
        || selectedWorkbench?.admissionKey && selectedWorkbench.admissionKey !== frame.turn?.admissionKey
        || selectedWorkbench?.taskId && selectedWorkbench.taskId !== frame.turn?.task?.taskId) throw Error('AI_SCOPE_CHANGED');
      const outcome = frame.result;
      if (frame.phase === 'unknown' || !outcome || outcome.status !== 'observed'
        || outcome.result.status !== 'available' || !outcome.result.text?.value.trim()) {
        // A completed read can still report an unknown/stale/failed model.
        // Do not finish the send as a successful reply or clear its input.
        const message = nativeResultText(frame); setNotice(message); throw Error(message);
      }
      if (!settleDraft && draftAtSend) selectedWorkbench?.contextDraft?.update(value => value === draftAtSend ? undefined : value);
      setChats(previous => previous.map(chat => chat.id === targetId && chat.title === '新对话' ? { ...chat, title: latest?.content.slice(0, 26) ?? capability.name } : chat));
      yield { type: 'model' as const, model: nativeResultModel(frame) };
      yield { type: 'text' as const, delta: nativeResultText(frame) };
      if (current() && !abort.signal.aborted && request.current === abort && refs.current.activeId === targetId)
        settleDraft?.(draftAtSend);
    } finally {
      finishDraft(tracked, !abort.signal.aborted && request.current === abort && refs.current.activeId === targetId && current());
      signal.removeEventListener('abort', cancelRead); if (request.current === abort) request.current = null;
      if (alive.current) {
        setLiveText(previous => previous?.owner === abort ? null : previous);
        setDetails(previous => ({ ...previous, [targetId]: { ...previous[targetId], running: false } }));
      }
    }
  };
  const liveTextFor = (message: AiChatMessage) => {
    const location = workbenchRef.current;
    if (!liveText || liveText.chatId !== activeId || liveText.owner !== request.current || liveText.owner.signal.aborted
      || !location || location.conversationId && location.conversationId !== liveText.conversationId
      || location.admissionKey && location.admissionKey !== liveText.admissionKey || location.taskId && location.taskId !== liveText.taskId
      || !current() || document.hidden || message.role !== 'assistant'
      || message.status !== 'thinking' || message.content || replies.current.get(`${activeId}:${liveText.admissionKey}`) !== message.id) return;
    const frame = native.frame(activeId);
    if (frame?.phase === 'model' && frame.conversationId === liveText.conversationId
      && frame.turn?.admissionKey === liveText.admissionKey && frame.turn.task?.taskId === liveText.taskId
      && frame.turn.task.runId === liveText.runId) return liveText.text;
  };
  const visibleReference = (message: AiChatMessage): VisibleSourceReference | null => {
    if (!current() || refs.current.activeId !== activeId || message.role !== 'assistant') return null;
    const frame = native.frame(activeId), result = frame?.result;
    if (!frame?.turn || result?.status !== 'observed' || result.result.status !== 'available'
      || replies.current.get(`${activeId}:${frame.turn.admissionKey}`) !== message.id
      || message.content !== nativeResultText(frame)) return null;
    return { taskId: result.result.taskId, runId: result.result.runId,
      source: { kind: 'model_result', resultId: result.result.resultId } };
  };
  const withholdOriginalMaterial = (expected: NativeFrame) => {
    if (!current() || originalRead.current || refs.current.activeId !== activeId) return;
    const frame = native.frame(activeId), turn = frame?.turn, original = expected.turn;
    // A late history read must not retract a newly selected turn or newer Task.
    if (!frame || frame.taskRead || !turn?.task || !original?.task
      || frame.conversationId !== expected.conversationId || turn.admissionKey !== original.admissionKey
      || turn.turnId !== original.turnId || turn.requestHash !== original.requestHash
      || turn.original.inputRef !== original.original.inputRef || turn.material !== original.material
      || turn.task.taskId !== original.task.taskId || turn.task.runId !== original.task.runId
      || (frame.snapshot && taskCenterSnapshotKey(frame.snapshot)) !== (expected.snapshot && taskCenterSnapshotKey(expected.snapshot))) return;
    const message = taskReadLabel('原受理材料已变化。请重新读取原对话，核对当前材料。',
      'The original admission changed. Read the original conversation again to check its current material.');
    native.withholdTask(activeId); taskObservation.pause(); clearReplyMaterial(message); setNotice(message);
  };
  const resultChanged = (value: Awaited<ReturnType<AiConversationsApi["currentResult"]>> | null, basis?: AiTaskSnapshotDraft) => {
    if (!current() || refs.current.activeId !== activeId) return;
    if (basis && (!native.frame(activeId)?.snapshot || taskCenterSnapshotKey(native.frame(activeId)!.snapshot!) !== taskCenterSnapshotKey(basis))) return;
    if (!value) {
      native.withholdResult(activeId);
      clearReplyMaterial(taskReadLabel('模型结果当前不可读取。', 'The model result could not be read.'));
      setNotice(taskReadLabel('模型结果当前不可读取，旧答案已撤下；可独立核对原任务和业务结果。',
        'The model result could not be read. Its previous answer was withdrawn; task and business receipts remain independently verifiable.'));
      return;
    }
    const frame = native.frame(activeId), previous = frame?.result;
    if (!frame || value.conversationId !== frame.conversationId || value.admissionKey !== frame.turn?.admissionKey) return;
    if (value.status === previous?.status && (value.status !== 'observed' || previous.status === 'observed'
      && value.result.status === previous.result.status && value.result.runId === previous.result.runId
      && value.result.resultId === previous.result.resultId && value.result.text?.value === previous.result.text?.value
      && JSON.stringify(value.result.model) === JSON.stringify(previous.result.model)
      && value.lineage.proofHash === previous.lineage.proofHash)) return;
    if (basis) { showOriginalReply(activeId, native.adoptResult(activeId, value, basis)); setNotice(''); }
    else void readOriginal(activeId).catch(() => undefined);
  };
  return { permitted, available, disabled, togglePlugin: (capabilityId: string, next: boolean) => { if (!next && capability.id === capabilityId) cancel(); setDisabled(previous => next ? previous.filter(item => item !== capabilityId) : [...new Set([...previous, capabilityId])]); },
    chats, setChats, objectUrls, activeId, queuedPrompt, setQueuedPrompt, respond, visibleReference, liveTextFor, resultChanged, models, taskObservation,
    readingOriginal, withholdOriginalMaterial,
    retract: () => withdraw('当前权限或来源已变化，请重新核对原请求。', true), canSend, sendAvailable: (text: string) => canSend(text, false), history, historyPage: historyPage?.scene === scene ? historyPage : null, openNative, readOriginal, matchesWorkbenchLocation, identity, current, notice, orderId, setOrderId, orderQuestion, setOrderQuestion, openingSections, setOpeningSections, native,
    sharedGoalDraft: Boolean(sharedDraft),
    quoteDeliverable, setQuoteDeliverable: (value: AiQuoteDeliverableDraft) => {
      if (!current() || refs.current.activeId !== activeId || active.running || !AI_QUOTE_DELIVERABLES.includes(value)
        || (active.native || active.hasOriginal || native.hasOriginal(activeId)) && !active.native?.readyForNext) throw Error('AI_SCOPE_CHANGED');
      if (sharedDraft) updateGoalFields({ quoteDeliverable: value });
      else setDetails(previous => ({ ...previous, [activeId]: { ...previous[activeId], quoteDeliverable: value } }));
    },
    registerReply: (chatId: string, nodeId: string) => { startingReply.current.set(chatId, nodeId); },
    retryOriginal: (nodeId: string) => {
      const key = `${activeId}:${active.native?.turn?.admissionKey ?? 'unobserved'}`;
      if (replies.current.get(key) === nodeId || startingReply.current.get(activeId) === nodeId) void readOriginal().catch(() => undefined);
      else setNotice('此回复属于历史分支；请从最近对话核对原记录，不会重新派发。');
    },
    orderSearchDraft,
    capabilityThreads: threads.filter(thread => thread.capabilityId === capability.id), threads, active, capability, enabled, view,
    setView: (next: OperatorView) => { if (next !== view) cancel(); setView(next); },
    createConversation, selectConversation, openConversation: selectConversation, chooseCapability, cancel,
    confirm: () => false, confirmConversation: (_id: string, _run?: string) => false, requestConversationChanges: (_id: string, _run: string | undefined, _note: string) => false,
  };
}
type OperatorState = ReturnType<typeof useOperatorState>;
const OperatorContext = createContext<OperatorState | null>(null);
function ScopedOperatorProvider({ children, workbench }: { children: ReactNode; workbench?: OperatorWorkbenchBinding }) {
  const state = useOperatorState(workbench); return <OperatorContext.Provider value={state}>{children}</OperatorContext.Provider>;
}
export function OperatorProvider({ children, workbench }: { children: ReactNode; workbench?: OperatorWorkbenchBinding }) {
  const { currentSessionEpoch, useAuthStore } = useRentalAssistant();
 const auth = useAuthStore(); return <ScopedOperatorProvider key={JSON.stringify([consoleOwner(auth, currentSessionEpoch()), workbench?.preset])}
    workbench={workbench}>{children}</ScopedOperatorProvider>; }
export function useOperator() { const value = useContext(OperatorContext); if (!value) throw Error('OperatorProvider required'); return value; }
