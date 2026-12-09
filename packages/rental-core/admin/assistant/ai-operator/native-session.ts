import type { AiConversationsApi } from "../api/aiConversations";
import type { createAiTaskCenterApi } from "@rental-os/rental-legacy-ai-admin/source/api/aiTaskCenter";
type AiTaskCenterApi = ReturnType<typeof createAiTaskCenterApi>;
/** Headless bridge from an explicit console send to the original conversation,
 * admission, Task and model sessions. Stores locators only. Recovery/history
 * never replay a write; approvals and Core mutations remain in their own hosts. */
import { AI_CONVERSATION_DRAFT_VERSION, AI_QUOTE_GOAL_DRAFT_VERSION, validateAiQuoteGoalInputDraft, validateAiConversationObservationDraft,
  validateAiConversationAdmissionDraft, validateAiConversationTaskResultDraft,
  type AiConversationTurnObservationDraft, type AiConversationTaskResultDraft, type AiTaskSnapshotDraft,
  type AiConversationObservationDraft, type AiQuoteDeliverableDraft } from '@rental-os/shared';


import { taskCenterSnapshotKey, validateTaskCenterSnapshot, validateTaskCenterSnapshotProgress } from "@rental-os/rental-legacy-ai-admin/source/ai-native/task-center-reader";
import type { AgentRunState } from './archive/agent-run/agent-run-state';
import { ConversationLifecycleSession } from '../ai-native/conversation-lifecycle-session';
import { ConversationAdmissionSession, ConversationAdmissionModelRejectedError } from '../ai-native/conversation-admission-session';
import { ConversationTaskCreationSession } from '../ai-native/conversation-task-creation-session';
import { ConversationOrderExecutionSession } from '../ai-native/conversation-order-execution-session';
import { ConversationSceneExecutionSession } from '../ai-native/conversation-opening-execution-session';
import type { LiveVisibleObservationSession } from "@rental-os/rental-legacy-ai-admin/source/ai-native/visible-observation-session";
import { CoreAiConversationPresetSchema, type CoreAiConversationPreset } from '@rental-os/core-contracts/ai';
import { aiGatewayModelSelectionKey, isAiGatewayModelSelection, type AiGatewayModelSelectionDraft } from '@rental-os/platform-contracts/ai-gateway';
import type { AiConversationModelsReadDraft } from '@rental-os/shared';
import type { AiConversationTurnReferenceDraft, AiTaskLiveTextPreviewDraft } from '@rental-os/platform-contracts/ai-original-result';
import { RENTAL_STANDARD_AI_SCENES, type RentalStandardAiPresetId } from '@rental-os/rental-core/ai';
import { conversationReadAccessDenied } from '../ai-native/conversation-read-errors';
import { displaySame } from '@rental-os/rental-legacy-ai-admin/source/ai-native/workbench-display-host';

export type NativeScene = 'quote_clarification' | 'order_explanation' | 'opening_diagnosis';
export type NativeFrame = { conversationId: string; scene: NativeScene;
  turn: AiConversationTurnObservationDraft | null; result: AiConversationTaskResultDraft | null;
  phase: 'admission' | 'task' | 'model' | 'result' | 'unknown'; historical: boolean;
  /** A failed model read has no fabricated result. Independently verified Task
   * metadata and original business receipt readers remain available. */
  resultRead?: 'unavailable' | 'refresh_required';
  taskRead?: 'unavailable';
  admissionRejection?: 'model_selection_changed';
  /** An explicit historical task keeps its own original turn on every reread. */
  requestedAdmissionKey?: string; expectedTaskId?: string;
  snapshot?: AiTaskSnapshotDraft; observation?: AiConversationObservationDraft; readyForNext?: boolean; contextTurns?: number };
export type NativeSend = { chatId: string; scene: NativeScene; text: string; orderId?: string;
  question?: 'status' | 'fees' | 'payments' | 'next_steps'; sections?: string[]; modelSelection?: AiGatewayModelSelectionDraft;
  deliverable?: AiQuoteDeliverableDraft };
export type NativeLiveText = AiTaskLiveTextPreviewDraft & { conversationId: string; admissionKey: string };
type LiveTextObserver = (value: NativeLiveText | null) => void;

function waitForLiveText(signal: AbortSignal) {
  return new Promise<void>(resolve => {
    if (signal.aborted) { resolve(); return; }
    const finish = () => { clearTimeout(timer); signal.removeEventListener('abort', finish); resolve(); };
    const timer = setTimeout(finish, 1500);
    signal.addEventListener('abort', finish, { once: true });
  });
}

/** One bounded series of ordinary authorized reads; never a second start. */
async function observeLiveText(api: AiConversationsApi, reference: AiConversationTurnReferenceDraft,
  turn: AiConversationTurnObservationDraft, signal: AbortSignal, current: () => boolean, observe: LiveTextObserver) {
  const visible = () => typeof document === 'undefined' || !document.hidden;
  const hidden = new AbortController(), hide = () => { if (!visible()) hidden.abort(); };
  const active = AbortSignal.any([signal, hidden.signal, AbortSignal.timeout(120000)]);
  const clear = () => observe(null);
  active.addEventListener('abort', clear, { once: true });
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', hide);
  try {
    let last: AiTaskLiveTextPreviewDraft | undefined;
    for (let reads = 0; reads < 60 && !active.aborted && visible() && current(); reads++) {
      await waitForLiveText(active);
      if (active.aborted || !visible() || !current()) return;
      let result;
      try { result = await api.currentLiveResult(reference, turn, active); }
      catch (error) {
        // A concurrent Task revision is expected during start. It invalidates
        // the preview but can be read again under a fresh original fence.
        clear();
        const status = (error as { response?: { status?: number } } | null)?.response?.status;
        if (status === 409 && !active.aborted) continue;
        return;
      }
      if (active.aborted || !visible() || !current() || result.status !== 'no_unique_result') return;
      if (!result.liveText) { clear(); continue; }
      if (last && (result.liveText.revision < last.revision
        || result.liveText.revision === last.revision && result.liveText.text !== last.text)) return;
      last = result.liveText;
      observe({ ...last, conversationId: reference.conversationId, admissionKey: reference.admissionKey });
    }
  } finally {
    active.removeEventListener('abort', clear);
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', hide);
    clear();
  }
}
type Locator = { chatId: string; scene: NativeScene; conversationId: string | null; pending: boolean };
type SendObservation = 'created' | 'admitted' | 'taskCreated';
type Options = { api: AiConversationsApi; tasks: Pick<AiTaskCenterApi, 'snapshot'>;
  storage: Storage | undefined; identity: string;
  /** Exact server-described template; the original backend still owns all
   * current restrictions. This only isolates locators and checks responses. */
  capabilityPreset?: CoreAiConversationPreset;
  current(): boolean; changed?(chatId: string, frame: NativeFrame, observation?: SendObservation): void };
const version = AI_CONVERSATION_DRAFT_VERSION;
const id = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,190}$/u.test(v);

export class NativeOperatorSession {
  private frames = new Map<string, NativeFrame>();
  private historyLinks = new Map<string, Locator>();
  private busy = false;
  private lifetime = new AbortController();
  private readonly preset?: CoreAiConversationPreset;
  constructor(private readonly d: Options) {
    this.preset = d.capabilityPreset === undefined ? undefined : Object.freeze(CoreAiConversationPresetSchema.parse(d.capabilityPreset));
  }
  private key(suffix: string) { return `ai-native-console:${this.d.identity}:${this.preset
    ? `preset:${JSON.stringify([this.preset.coreId, this.preset.presetId, this.preset.templateVersion])}:` : ''}${suffix}`; }
  private checkPreset(value: AiConversationObservationDraft, historical = false) {
    const expected = this.preset, actual = value.capabilityBinding;
    if (expected && (!actual || actual.coreId !== expected.coreId || actual.presetId !== expected.presetId
      || actual.templateVersion !== expected.templateVersion || !historical && actual.templateDigest !== expected.templateDigest)) throw Error('AI_SCOPE_CHANGED');
    return !expected || actual?.templateDigest === expected.templateDigest;
  }
  private check(signal: AbortSignal) { if (signal.aborted || !this.d.current()) throw Error('AI_SCOPE_CHANGED'); }
  private async acceptModelRejection(chatId: string, locator: Locator, frame: NativeFrame,
    error: ConversationAdmissionModelRejectedError, signal: AbortSignal): Promise<NativeFrame> {
    this.check(signal);
    if (error.observation.conversationId !== locator.conversationId || locator.conversationId !== frame.conversationId)
      throw Error('AI_SCOPE_CHANGED');
    const observed = await this.metadata(locator, signal, true); this.check(signal);
    this.save({ ...locator, pending: false });
    // A refusal closes only its own key. A different accepted turn must still
    // be read; this cannot authorize a send under an older empty revision.
    if (observed.currentTurn) return this.read(chatId, signal);
    const same = this.checkPreset(observed, true);
    const ready = same && observed.status === 'active' && observed.revision === error.observation.rejection.expectedRevision;
    const result: NativeFrame = { ...frame, turn: null, result: null, snapshot: undefined, observation: observed,
      phase: 'admission', historical: !ready, readyForNext: ready, admissionRejection: 'model_selection_changed' };
    this.publish(chatId, result, signal);
    return result;
  }
  private locators(): Locator[] {
    if (!this.d.storage) throw Error('AI_ORIGINAL_STORAGE_UNAVAILABLE');
    const raw = this.d.storage.getItem(this.key('locators'));
    if (raw === null) return [];
    if (raw.length > 32768) throw Error('AI_ORIGINAL_LOCATOR_DAMAGED');
    const rows: unknown = JSON.parse(raw);
    if (!Array.isArray(rows) || rows.length > 100 || rows.some(row => !row || Object.keys(row).sort().join(',') !== 'chatId,conversationId,pending,scene'
      || !id(row.chatId) || !['quote_clarification', 'order_explanation', 'opening_diagnosis'].includes(row.scene)
      || row.conversationId !== null && !id(row.conversationId) || typeof row.pending !== 'boolean')
      || new Set(rows.map(row => row.chatId)).size !== rows.length) throw Error('AI_ORIGINAL_LOCATOR_DAMAGED');
    return rows;
  }
  private save(locator: Locator) {
    const rows = this.locators(), previous = rows.find(row => row.chatId === locator.chatId);
    if (previous && (previous.scene !== locator.scene || previous.conversationId !== null && previous.conversationId !== locator.conversationId))
      throw Error('AI_ORIGINAL_LOCATOR_CHANGED');
    const next = rows.filter(row => row.chatId !== locator.chatId && (row.pending || !row.conversationId));
    if (locator.pending) next.push(locator);
    if (next.length > 100 || JSON.stringify(next).length > 32768) throw Error('AI_ORIGINAL_STORAGE_FULL');
    for (const row of [...rows, locator]) if (row.conversationId && !row.pending) this.historyLinks.set(row.chatId, row);
    const raw = JSON.stringify(next); this.d.storage!.setItem(this.key('locators'), raw);
    if (this.d.storage!.getItem(this.key('locators')) !== raw) throw Error('AI_ORIGINAL_LOCATOR_CHANGED');
  }
  private publish(chatId: string, frame: NativeFrame, signal: AbortSignal, observation?: SendObservation) {
    this.check(signal);
    const before = this.frames.get(chatId);
    if (before?.turn?.task?.taskId === frame.turn?.task?.taskId && frame.snapshot && before?.snapshot)
      validateTaskCenterSnapshotProgress(frame.snapshot, before.snapshot);
    this.frames.set(chatId, frame); this.d.changed?.(chatId, structuredClone(frame), observation);
  }
  frame(chatId: string) { return this.frames.get(chatId) ?? null; }
  withholdResult(chatId: string) {
    const frame = this.frames.get(chatId);
    if (!frame) return;
    this.publish(chatId, { ...frame, result: null, resultRead: 'unavailable', phase: 'unknown' }, this.lifetime.signal);
  }
  withholdTask(chatId: string) {
    const frame = this.frames.get(chatId);
    if (!frame) return;
    this.publish(chatId, { ...frame, snapshot: undefined, result: null, readyForNext: false,
      taskRead: 'unavailable', resultRead: 'unavailable', phase: 'unknown' }, this.lifetime.signal);
  }
  observeTask(chatId: string, value: AiTaskSnapshotDraft) {
    this.check(this.lifetime.signal);
    const frame = this.frames.get(chatId);
    if (!frame?.turn?.task || frame.turn.task.taskId !== value.taskId || frame.turn.capabilityCode !== value.sceneCode
      || frame.turn.capabilityVersion !== value.sceneVersion) throw Error('AI_SCOPE_CHANGED');
    const snapshot = validateTaskCenterSnapshotProgress(value, frame.snapshot);
    if (frame.snapshot && taskCenterSnapshotKey(snapshot) === taskCenterSnapshotKey(frame.snapshot)) return;
    this.publish(chatId, { ...frame, snapshot: structuredClone(snapshot), taskRead: undefined,
      result: null, resultRead: 'refresh_required', phase: frame.phase === 'result' ? 'unknown' : frame.phase }, this.lifetime.signal);
  }
  /** The result consumer closes its read against this same snapshot before
   * adoption. A status response alone never provides a model or business result. */
  adoptResult(chatId: string, value: AiConversationTaskResultDraft, basis: AiTaskSnapshotDraft): NativeFrame {
    this.check(this.lifetime.signal);
    const frame = this.frames.get(chatId);
    if (!frame?.turn || !frame.snapshot || frame.taskRead || taskCenterSnapshotKey(frame.snapshot) !== taskCenterSnapshotKey(basis)
      || !validateAiConversationTaskResultDraft(value, { draftVersion: version, conversationId: frame.conversationId,
        admissionKey: frame.turn.admissionKey }, frame.turn)) throw Error('AI_REVISION_CONFLICT');
    const next: NativeFrame = { ...frame, result: structuredClone(value), resultRead: undefined,
      phase: value.status === 'observed' && value.result.status !== 'unknown' ? 'result' : 'unknown' };
    this.publish(chatId, next, this.lifetime.signal); return next;
  }
  locatorsSnapshot() { return structuredClone(this.locators()); }
  private locate(chatId: string): Locator | undefined {
    return this.locators().find(row => row.chatId === chatId) ?? this.historyLinks.get(chatId);
  }
  hasOriginal(chatId: string) { return !!this.locate(chatId); }
  retract() { this.lifetime.abort(); this.lifetime = new AbortController(); this.frames.clear(); }
  private async metadata(locator: Locator, signal: AbortSignal, historical = false) {
    this.check(signal); if (!locator.conversationId) throw Error('AI_RESULT_UNKNOWN');
    const query = { draftVersion: version, conversationId: locator.conversationId };
    const value = await this.d.api.read(query, signal); this.check(signal);
    if (!validateAiConversationObservationDraft(value, query) || value.capabilityCode !== locator.scene) throw Error('AI_SCOPE_CHANGED');
    this.checkPreset(value, historical);
    return value;
  }
  async history(scene: NativeScene, signal: AbortSignal, status: 'active' | 'archived' = 'active', beforeId?: string) {
    signal = AbortSignal.any([signal, this.lifetime.signal]);
    this.check(signal);
    const value = await this.d.api.list({ draftVersion: version, status, ...(beforeId ? { beforeId } : {}), limit: 20, capabilityCode: scene,
      ...(this.preset ? { capabilityPreset: { coreId: this.preset.coreId, presetId: this.preset.presetId,
        templateVersion: this.preset.templateVersion } } : {}) }, signal);
    this.check(signal); return value;
  }
  private async requestedTurn(conversationId: string, scene: NativeScene, admissionKey: string, signal: AbortSignal,
    expectedTaskId?: string) {
    const query = { draftVersion: version, conversationId, admissionKey };
    const value = await this.d.api.admission(query, signal); this.check(signal);
    if (!validateAiConversationAdmissionDraft(value, query) || !value.result
      || value.result.capabilityCode !== scene || expectedTaskId && value.result.task?.taskId !== expectedTaskId)
      throw Error('AI_ORIGINAL_LOCATOR_MISSING');
    return value.result;
  }
  private async readTaskResult(frame: NativeFrame, signal: AbortSignal) {
    const turn = frame.turn;
    if (!turn?.task) return;
    const taskId = turn.task.taskId;
    const reference = { draftVersion: version, conversationId: frame.conversationId, admissionKey: turn.admissionKey };
    const verifyTurn = async () => {
      const value = await this.d.api.admission(reference, signal); this.check(signal);
      if (!validateAiConversationAdmissionDraft(value, reference) || !displaySame(value.result, turn))
        throw Error('AI_REVISION_CONFLICT');
    };
    await verifyTurn();
    frame.snapshot = validateTaskCenterSnapshot(await this.d.tasks.snapshot(taskId, signal), taskId); this.check(signal);
    if (frame.snapshot.sceneCode !== turn.capabilityCode || frame.snapshot.sceneVersion !== turn.capabilityVersion)
      throw Error('AI_SCOPE_CHANGED');
    try {
      frame.result = await this.d.api.currentResult(reference, turn, signal); this.check(signal);
      if (frame.result.status === 'observed' && frame.result.result.status !== 'unknown') frame.phase = 'result';
    } catch (error) {
      this.check(signal);
      if (conversationReadAccessDenied(error)) throw error;
      // The failed read is explicit and never settles a pending admission or
      // answers a new message. Receipts still have their own original readers.
      frame.result = null; frame.resultRead = 'unavailable';
    }
    await verifyTurn();
    const after = validateTaskCenterSnapshot(await this.d.tasks.snapshot(taskId, signal), taskId); this.check(signal);
    if (!displaySame(frame.snapshot, after)) throw Error('AI_REVISION_CONFLICT');
  }
  async open(chatId: string, conversationId: string, scene: NativeScene, signal: AbortSignal, admissionKey?: string,
    expectedTaskId?: string) {
    signal = AbortSignal.any([signal, this.lifetime.signal]);
    if (!id(chatId) || !id(conversationId) || admissionKey !== undefined && (!id(admissionKey) || admissionKey.length > 128)
      || expectedTaskId !== undefined && (!id(expectedTaskId) || !admissionKey)) throw Error('AI_INVALID_INPUT');
    this.check(signal);
    const previousFrame = this.frames.get(chatId);
    this.frames.delete(chatId);
    const detail = await this.d.api.detail({ draftVersion: version, conversationId, limit: 20 }, scene, signal);
    this.check(signal);
    const sameTemplate = this.checkPreset(detail.conversation, true);
    const previous = this.locate(chatId);
    const locator = { chatId, conversationId, scene, pending: previous?.pending ?? false };
    if (previous && (previous.conversationId !== conversationId || previous.scene !== scene)) throw Error('AI_ORIGINAL_LOCATOR_CHANGED');
    this.historyLinks.set(chatId, locator);
    const turn = admissionKey ? await this.requestedTurn(conversationId, scene, admissionKey, signal, expectedTaskId)
      : detail.conversation.currentTurn ?? detail.turns.items[0] ?? null;
    if (turn && detail.conversation.capabilityVersion && turn.capabilityVersion !== detail.conversation.capabilityVersion)
      throw Error('AI_SCOPE_CHANGED');
    const frame: NativeFrame = { conversationId, scene, turn, result: null, phase: 'unknown',
      historical: !sameTemplate || detail.conversation.status !== 'active' || detail.conversation.currentTurn === null
        || turn?.admissionKey !== detail.conversation.currentTurn?.admissionKey,
      ...(admissionKey ? { requestedAdmissionKey: admissionKey } : {}), ...(expectedTaskId ? { expectedTaskId } : {}),
      observation: detail.conversation, contextTurns: detail.turns.items.length };
    await this.readTaskResult(frame, signal);
    // Reopening keeps the original close proof only after rechecking its empty head.
    if (!admissionKey && sameTemplate && previousFrame?.readyForNext && previousFrame.conversationId === conversationId && previousFrame.scene === scene
      && previousFrame.observation?.revision === detail.conversation.revision
      && detail.conversation.status === 'active' && detail.conversation.currentTurn === null) {
      if (JSON.stringify(await this.metadata(locator, signal)) !== JSON.stringify(detail.conversation)) throw Error('AI_REVISION_CONFLICT');
      frame.readyForNext = true;
    }
    if (JSON.stringify(await this.metadata(locator, signal, true)) !== JSON.stringify(detail.conversation)) throw Error('AI_REVISION_CONFLICT');
    this.publish(chatId, frame, signal); return frame;
  }
  async read(chatId: string, signal: AbortSignal, expectedTurn?: AiConversationTurnObservationDraft) {
    signal = AbortSignal.any([signal, this.lifetime.signal]);
    this.check(signal);
    const locator = this.locate(chatId); if (!locator) throw Error('AI_ORIGINAL_LOCATOR_MISSING');
    const previous = this.frames.get(chatId);
    try {
      if (!locator.conversationId) {
        const lifecycle = new ConversationLifecycleSession(this.d.api, () => !signal.aborted && this.d.current(), this.d.storage,
          this.key(`create:${chatId}`), undefined, true);
        try {
          const receipt = await lifecycle.reconcile(); this.check(signal);
          if (receipt.status !== 'observed') throw Error('AI_RESULT_UNKNOWN');
          locator.conversationId = receipt.conversationId; this.save(locator);
          this.publish(chatId, { conversationId: receipt.conversationId, scene: locator.scene, turn: null,
            result: null, phase: 'admission', historical: false }, signal, 'created');
        } finally { lifecycle.dispose(); }
      }
      const observed = await this.metadata(locator, signal, true), turn = observed.currentTurn;
      const sameTemplate = this.checkPreset(observed, true);
      const requestedAdmissionKey = previous?.requestedAdmissionKey, expectedTaskId = previous?.expectedTaskId;
      let selectedTurn = requestedAdmissionKey
        ? await this.requestedTurn(locator.conversationId!, locator.scene, requestedAdmissionKey, signal, expectedTaskId)
        : turn ?? previous?.turn ?? null;
      let contextTurns = previous?.observation?.revision === observed.revision ? previous?.contextTurns : undefined;
      if (!selectedTurn) {
        const detail = await this.d.api.detail({ draftVersion: version, conversationId: locator.conversationId!, limit: 20 }, locator.scene, signal);
        this.check(signal);
        if (JSON.stringify(detail.conversation) !== JSON.stringify(observed)) throw Error('AI_REVISION_CONFLICT');
        selectedTurn = detail.turns.items[0] ?? null;
        contextTurns = detail.turns.items.length;
      }
      if (selectedTurn && observed.capabilityVersion && selectedTurn.capabilityVersion !== observed.capabilityVersion) throw Error('AI_SCOPE_CHANGED');
      if (expectedTurn && (!selectedTurn || selectedTurn.turnId !== expectedTurn.turnId
        || selectedTurn.admissionKey !== expectedTurn.admissionKey || selectedTurn.requestHash !== expectedTurn.requestHash
        || selectedTurn.original.inputRef !== expectedTurn.original.inputRef || selectedTurn.task?.taskId !== expectedTurn.task?.taskId))
        throw Error('AI_RESULT_UNKNOWN');
      const frame: NativeFrame = { conversationId: locator.conversationId!, scene: locator.scene, turn: selectedTurn,
        result: null, phase: 'unknown', historical: !sameTemplate || observed.status !== 'active' || turn === null
          || selectedTurn?.admissionKey !== turn?.admissionKey, observation: observed, contextTurns,
        ...(requestedAdmissionKey ? { requestedAdmissionKey } : {}), ...(expectedTaskId ? { expectedTaskId } : {}) };
      if (locator.pending && !turn && !requestedAdmissionKey) {
        const journal = new ConversationAdmissionSession(frame.conversationId, this.d.api, () => !signal.aborted && this.d.current(), this.d.storage,
          `ai-conversation-admission:${this.d.identity}:${frame.conversationId}`);
        try { await journal.reconcile(); this.check(signal); }
        catch (error) {
          if (error instanceof ConversationAdmissionModelRejectedError) return this.acceptModelRejection(chatId, locator, frame, error, signal);
          throw error;
        } finally { journal.dispose(); }
      }
      await this.readTaskResult(frame, signal);
      if (JSON.stringify(await this.metadata(locator, signal, true)) !== JSON.stringify(observed)) throw Error('AI_REVISION_CONFLICT');
      const held = this.frames.get(chatId);
      // A receipt-proven empty revision stays ready across result refreshes.
      // A different head or a remount has no local permission to start a round.
      if (!requestedAdmissionKey && sameTemplate && held?.readyForNext && held.conversationId === frame.conversationId && held.scene === frame.scene
        && held.observation?.revision === observed.revision && observed.status === 'active' && !turn) {
        frame.readyForNext = true;
        if (held.admissionRejection) { frame.admissionRejection = held.admissionRejection; frame.phase = 'admission'; frame.historical = false; }
      }
      if (locator.pending && frame.phase === 'result' && turn && !requestedAdmissionKey) {
        const journal = new ConversationAdmissionSession(frame.conversationId, this.d.api, () => !signal.aborted && this.d.current(), this.d.storage,
          `ai-conversation-admission:${this.d.identity}:${frame.conversationId}`);
        try {
          await journal.reconcile(); this.check(signal);
          if (journal.snapshot().observation?.result?.admissionKey === turn.admissionKey) this.save({ ...locator, pending: false });
        } finally { journal.dispose(); }
      }
      this.publish(chatId, frame, signal); return frame;
    } catch (error) {
      if (this.frames.get(chatId) === previous) this.frames.delete(chatId);
      throw error;
    }
  }
  async nextRound(chatId: string, proof: { expectedRevision: number; turnId: string; originalInputRef: string }, signal: AbortSignal) {
    signal = AbortSignal.any([signal, this.lifetime.signal]);
    this.check(signal); const locator = this.locate(chatId);
    if (!locator?.conversationId) throw Error('AI_RESULT_UNKNOWN');
    const observed = await this.metadata(locator, signal);
    if (observed.status !== 'active' || observed.currentTurn !== null || observed.revision !== proof.expectedRevision + 1
      || this.d.storage!.getItem(`ai-conversation-admission:${this.d.identity}:${locator.conversationId}`) !== null
      || this.d.storage!.getItem(`ai-conversation-closure:${this.d.identity}:${locator.conversationId}`) !== null) throw Error('AI_RESULT_UNKNOWN');
    const previous = this.frames.get(chatId);
    if (!previous || previous.conversationId !== locator.conversationId || previous.turn?.turnId !== proof.turnId
      || previous.turn.original.inputRef !== proof.originalInputRef) throw Error('AI_RESULT_UNKNOWN');
    let contextTurns: number | undefined;
    if (observed.revision >= 15) {
      const detail = await this.d.api.detail({ draftVersion: version, conversationId: locator.conversationId, limit: 9 }, locator.scene, signal);
      this.check(signal);
      if (JSON.stringify(detail.conversation) !== JSON.stringify(observed)) throw Error('AI_REVISION_CONFLICT');
      contextTurns = detail.turns.items.length;
    }
    this.save({ ...locator, pending: false });
    this.publish(chatId, { ...previous, requestedAdmissionKey: undefined, expectedTaskId: undefined,
      historical: true, observation: observed, readyForNext: (contextTurns ?? 0) <= 8, contextTurns }, signal);
  }
  async send(input: NativeSend, signal: AbortSignal, visible?: LiveVisibleObservationSession | null,
    onLiveText?: LiveTextObserver): Promise<NativeFrame> {
    input = structuredClone(input);
    signal = AbortSignal.any([signal, this.lifetime.signal]);
    this.check(signal); if (this.busy) throw Error('AI_BUSY');
    if (!id(input.chatId) || !['quote_clarification', 'order_explanation', 'opening_diagnosis'].includes(input.scene) || !input.text.trim()) throw Error('AI_INVALID_INPUT');
    if (input.scene === 'quote_clarification' && !validateAiQuoteGoalInputDraft({ kind: 'quote_goal',
      draftVersion: AI_QUOTE_GOAL_DRAFT_VERSION, goalText: input.text, ...(input.deliverable === undefined ? {} : { deliverable: input.deliverable }) })) throw Error('AI_INVALID_INPUT');
    if (this.preset && input.scene === 'quote_clarification' && input.deliverable === undefined)
      throw Error('请先明确本次交付是保存报价方案，还是经审批创建订单。');
    if (input.scene === 'order_explanation' && !id(input.orderId)) throw Error('请先填写真实订单编号，再发送订单解释请求。');
    if (input.scene === 'order_explanation' && !['status', 'fees', 'payments', 'next_steps'].includes(input.question ?? '')) throw Error('请明确选择本次订单问题。');
    if (input.scene === 'opening_diagnosis' && (!input.sections?.length || input.sections.length > 9
      || input.sections.some(section => !id(section)) || new Set(input.sections).size !== input.sections.length)) throw Error('请明确选择开业检查分区。');
    const existing = this.locate(input.chatId);
    // Only read()/open() reconcile a prior attempt. A new message is never
    // silently answered with an old result or used to rotate an unknown turn.
    if (existing && (!this.frames.get(input.chatId)?.readyForNext || existing.scene !== input.scene))
      throw Error('当前轮次已受理，新输入尚未发送。请先核对原结果并使用原补充信息入口。');
    if (this.locators().some(row => row.pending)) throw Error('原请求结果待核对，请先在最近对话读取原结果。');
    this.busy = true;
    const live = () => !signal.aborted && this.d.current(), resources: Array<{ dispose(): void }> = [];
    const locator: Locator = { chatId: input.chatId, scene: input.scene, conversationId: existing?.conversationId ?? null, pending: true };
    let frame: NativeFrame | null = null;
    try {
      if (this.preset) {
        const scene = RENTAL_STANDARD_AI_SCENES[this.preset.presetId as RentalStandardAiPresetId];
        if (!scene || scene.code !== input.scene || !isAiGatewayModelSelection(input.modelSelection))
          throw Error('请先选择当前获准的模型或组织策略。');
        const query: AiConversationModelsReadDraft = { draftVersion: version, capabilityCode: input.scene, capabilityVersion: scene.version,
          ...(existing?.conversationId ? { conversationId: existing.conversationId } : { capabilityPreset: this.preset }) };
        const { catalogue } = await this.d.api.models(query, signal); this.check(signal);
        // Read before any new local operation marker or admission, under the
        // existing busy guard. Changed choices cannot become a new default.
        if (catalogue.status !== 'available' || !catalogue.candidates.some(candidate => aiGatewayModelSelectionKey(candidate.selection)
          === aiGatewayModelSelectionKey(input.modelSelection!))) throw Error('模型选择已失效，请刷新模型列表并重新选择。消息仍保留。');
      } else if (input.modelSelection !== undefined) throw Error('此旧入口不接受能力内的模型选择。');
      this.save(locator);
      if (!locator.conversationId) {
        const lifecycle = new ConversationLifecycleSession(this.d.api, live, this.d.storage, this.key(`create:${input.chatId}`), undefined, true);
        resources.push(lifecycle);
        const receipt = await lifecycle.create(input.scene, this.preset ? { coreId: this.preset.coreId,
          presetId: this.preset.presetId, templateVersion: this.preset.templateVersion } : undefined); this.check(signal);
        if (receipt.status !== 'observed') throw Error('AI_RESULT_UNKNOWN');
        locator.conversationId = receipt.conversationId; this.save(locator);
      }
      frame = { conversationId: locator.conversationId, scene: input.scene, turn: null, result: null, phase: 'admission', historical: false };
      this.publish(input.chatId, frame, signal, existing ? undefined : 'created');
      const observed = await this.metadata(locator, signal);
      frame = { ...frame, observation: observed };
      const admission = new ConversationAdmissionSession(frame.conversationId, this.d.api, live, this.d.storage,
        `ai-conversation-admission:${this.d.identity}:${frame.conversationId}`); resources.push(admission);
      if (input.scene === 'quote_clarification') await admission.prepareQuoteGoal(observed, input.text, input.modelSelection, input.deliverable);
      else if (input.scene === 'opening_diagnosis') await admission.prepareOpening(observed, input.sections!, input.modelSelection);
      else await admission.prepare(observed, input.orderId!, input.question!, input.modelSelection);
      this.check(signal); await admission.send(); this.check(signal);
      const turn = admission.snapshot().observation?.result;
      if (!turn) throw Error('AI_RESULT_UNKNOWN');
      frame = { ...frame, turn, phase: 'task' }; this.publish(input.chatId, frame, signal, 'admitted');
      const creation = new ConversationTaskCreationSession(frame.conversationId, this.d.api, live, this.d.storage,
        `ai-conversation-task-creation:${this.d.identity}:${frame.conversationId}:${turn.admissionKey}`); resources.push(creation);
      const recovery = await creation.create(turn); this.check(signal);
      if (recovery.task.state !== 'observed') throw Error('AI_RESULT_UNKNOWN');
      const bound = { ...turn, task: { taskId: recovery.task.taskId, runId: recovery.task.runId } };
      // The original creation and recovery receipts agree. Only this send publishes a new Task location.
      frame = { ...frame, turn: bound, phase: 'model' }; this.publish(input.chatId, frame, signal, 'taskCreated');
      let measurement: string | null = null;
      const executionPorts = { ...this.d.api };
      const method = input.scene === 'order_explanation' ? 'orderStart'
        : input.scene === 'opening_diagnosis' ? 'openingStart' : 'quoteStart';
      executionPorts[method] = async (original, requestSignal) => {
        this.check(signal);
        measurement = visible?.begin({ taskId: bound.task.taskId, runId: bound.task.runId,
          trigger: 'original_model_start', originKey: bound.original.inputRef,
          conversationId: locator.conversationId!, turnId: bound.turnId }) ?? null;
        const pending = this.d.api[method](original, requestSignal);
        if (method !== 'openingStart' || !onLiveText) return pending;
        const end = new AbortController(), reference = { draftVersion: version,
          conversationId: locator.conversationId!, admissionKey: bound.admissionKey };
        void observeLiveText(this.d.api, reference, bound, AbortSignal.any([signal, requestSignal, end.signal]), live, onLiveText)
          .catch(() => { /* A presentation read cannot change the original start. */ });
        try { return await pending; } finally { end.abort(); }
      };
      const execution = input.scene === 'order_explanation'
        ? new ConversationOrderExecutionSession(frame.conversationId, executionPorts, live, this.d.storage,
          `ai-conversation-order-start:${this.d.identity}:${frame.conversationId}:${turn.admissionKey}`)
        : new ConversationSceneExecutionSession(frame.conversationId, executionPorts, live, this.d.storage,
          `ai-conversation-${input.scene === 'opening_diagnosis' ? 'opening' : 'quote'}-start:${this.d.identity}:${frame.conversationId}:${turn.admissionKey}`, undefined, input.scene);
      resources.push(execution); await execution.inspect(bound); this.check(signal);
      if (!execution.snapshot().ready) throw Error('AI_RESOURCE_UNAVAILABLE');
      try {
        await execution.start(); this.check(signal);
        if (!execution.snapshot().acknowledgement || execution.snapshot().feedback === 'unknown') visible?.cancel(measurement);
      } catch (error) { visible?.cancel(measurement); throw error; }
      return await this.read(input.chatId, signal, bound);
    } catch (error) {
      if (frame && error instanceof ConversationAdmissionModelRejectedError && live()) {
        await this.acceptModelRejection(input.chatId, locator, frame, error, signal);
        throw error;
      }
      if (frame?.turn?.task) visible?.cancelTask(frame.turn.task.taskId);
      if (frame && live()) {
        const held = this.frames.get(input.chatId);
        const sameTask = held?.turn?.task?.taskId === frame.turn?.task?.taskId && held?.turn?.admissionKey === frame.turn?.admissionKey;
        this.publish(input.chatId, { ...frame, ...(sameTask ? { snapshot: held?.snapshot, taskRead: held?.taskRead,
          resultRead: held?.resultRead } : {}), phase: 'unknown' }, signal);
      }
      throw error;
    } finally { resources.forEach(resource => resource.dispose()); this.busy = false; }
  }
}

/** Only persisted sequence/status enters the original run animation. No synthetic
 * tool names, elapsed execution timings or successful business results. */
type NativeLabel = (chinese: string, english: string) => string;
const defaultLabel: NativeLabel = chinese => chinese;
export function nativeAgentRun(snapshot: AiTaskSnapshotDraft, label: NativeLabel = defaultLabel): AgentRunState {
  const statuses = { queued: 'idle', running: 'working', waiting_input: 'waiting', waiting_confirmation: 'waiting', waiting_external: 'waiting',
    cancel_requested: 'waiting', partially_succeeded: 'partial', succeeded: 'done', failed: 'stopped', cancelled: 'stopped' } as const satisfies Record<AiTaskSnapshotDraft['status'], AgentRunState['status']>;
  return { status: statuses[snapshot.status],
    // Task age is not execution duration. The original timing reader is a
    // separate explicit observation; do not display an inferred stopwatch.
    elapsedMs: 0, elapsedAvailable: false,
    steps: [...snapshot.steps].sort((a, b) => a.sequence - b.sequence).map(step => ({ id: step.stepId,
      mark: step.kind === 'model' ? 'think' : step.kind === 'confirmation' ? 'review' : 'read',
      verb: step.status === 'unknown' ? label('原步骤结果待核对', 'Step result awaiting verification') : step.status === 'pending' ? label('步骤待执行', 'Step pending')
        : step.kind === 'model' ? label('模型步骤', 'Model step') : step.kind === 'confirmation' ? label('原确认步骤', 'Confirmation step') : label('原业务步骤', 'Business step'),
      doneVerb: step.status === 'failed' ? label('步骤失败', 'Failed step') : step.status === 'cancelled' ? label('步骤已取消', 'Cancelled step') : label('步骤已完成', 'Completed step'),
      target: `${step.sequence} · ${step.stepId}`, text: step.status,
      status: step.status === 'succeeded' ? 'done' : step.status === 'failed' || step.status === 'cancelled' ? 'rejected' : step.status })) };
}

export function nativeResultText(frame: NativeFrame, label: NativeLabel = defaultLabel): string {
  if (frame.admissionRejection) return label('原请求已因模型选择失效被拒绝。请刷新模型列表并明确选择；本次未创建任务，输入仍保留。',
    'The original admission was rejected because its model selection changed. Refresh and choose explicitly; this admission created no task.');
  if (frame.taskRead) return label('任务状态当前无法核实，旧材料已撤下。请重新读取原对话；没有重新执行任务。',
    'The task could not be verified and its old material was withdrawn. Read the original conversation again; no work was restarted.');
  if (frame.resultRead === 'refresh_required') return label('任务已有新进展，正在重新核对成果。', 'The task has changed. Its results are being verified again.');
  if (frame.resultRead === 'unavailable') return label('模型结果暂不可读取，旧答案已撤下。可在右侧核对原任务和业务结果，或再次读取模型结果。',
    'The model result could not be read and its previous answer was withdrawn. Check the original task and business receipts, or read the model result again.');
  const result = frame.result;
  if (result?.status === 'observed' && result.result.status === 'available' && result.result.text) return result.result.text.value;
  if (result?.status === 'material_erased') return label('原输入已按保留规则清理，可从原任务核对收据。', 'The original input expired under the retention policy. Check the receipt on the original task.');
  if (result?.status === 'observed' && result.result.status === 'stale') return label('事实已变化，请回原业务页面核对。', 'The facts have changed. Check the original business page.');
  if (result?.status === 'observed' && result.result.status === 'failed') return label('原任务失败，请核对原任务记录。', 'The original task failed. Check its record.');
  return label('原结果待核对，请读取原结果。需要补充条件或业务确认时，请在右侧原任务入口办理。', 'Check the original result. Use the original task to add information or confirm an action.');
}

/** A result label uses only its original safe Gateway projection. The current
 * composer choice is never evidence of which model produced an old reply. */
export function nativeResultModel(frame: NativeFrame, label: NativeLabel = defaultLabel) {
  const model = frame.result?.status === 'observed' ? frame.result.result.model : undefined;
  if (!model || model.state !== 'observed') return { id: 'original-model-unavailable',
    name: label('原调用信息未提供', 'Original model information unavailable') };
  return { id: `original-model:${model.invocationId}`,
    name: model.serviceMode === 'tenant_managed' ? model.model : label('组织模型策略', 'Organization model policy'),
    note: model.evidence === 'mock' ? label('模拟记录 · 无真实调用证明', 'Mock record · not evidence of a live call')
      : label('来自原调用记录', 'From the original call record') };
}
