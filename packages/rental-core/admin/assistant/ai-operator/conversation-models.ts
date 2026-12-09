/** Composer model metadata only, isolated by identity/capability/conversation.
 * Original admission owns the choice; this state cannot grant or replay work. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { AI_CONVERSATION_DRAFT_VERSION, type AiConversationModelsReadDraft } from '@rental-os/shared';
import { aiGatewayModelSelectionKey, type AiGatewayModelCatalogueDraft, type AiGatewayModelSelectionDraft } from '@rental-os/platform-contracts/ai-gateway';
import type { CoreAiConversationPreset } from '@rental-os/core-contracts/ai';
import type { AiConversationsApi } from '../api/aiConversations';
import type { NativeScene } from './native-session';

type Options = { api: Pick<AiConversationsApi, 'models'>; owner: string; chatId: string; scene?: NativeScene;
  sceneVersion?: string; preset?: CoreAiConversationPreset; conversationId?: string; busy: boolean; current(): boolean };
type State = { key: string; catalogue: AiGatewayModelCatalogueDraft | null; choice: AiGatewayModelSelectionDraft | null;
  reading: boolean; error: boolean };
export function useConversationModels(input: Options) {
  const key = JSON.stringify([input.owner, input.chatId, input.scene, input.sceneVersion, input.preset]);
  const refs = useRef({ input, key }); refs.current = { input, key };
  const preferences = useRef(new Map<string, AiGatewayModelSelectionDraft>());
  const request = useRef<AbortController | null>(null), generation = useRef(0), mounted = useRef(false);
  const [state, setState] = useState<State>({ key, catalogue: null, choice: null, reading: false, error: false });
  const stateRef = useRef(state); stateRef.current = state;
  const current = () => { try { return refs.current.input.current(); } catch { return false; } };
  const read = useCallback(async () => {
    const { input: start, key: startKey } = refs.current;
    if (!mounted.current || !start.preset || !start.scene || !start.sceneVersion || start.busy || !current()) return;
    request.current?.abort();
    const controller = new AbortController(), attempt = ++generation.current; request.current = controller;
    const selected = () => mounted.current && !controller.signal.aborted && attempt === generation.current
      && refs.current.key === startKey;
    const query: AiConversationModelsReadDraft = { draftVersion: AI_CONVERSATION_DRAFT_VERSION,
      capabilityCode: start.scene, capabilityVersion: start.sceneVersion,
      ...(start.conversationId ? { conversationId: start.conversationId } : { capabilityPreset: start.preset }) };
    setState({ key: startKey, catalogue: null, choice: preferences.current.get(startKey) ?? null, reading: true, error: false });
    let adopted = false;
    try {
      const result = await start.api.models(query, controller.signal);
      if (!selected() || !current()) return;
      let choice = preferences.current.get(startKey) ?? null;
      if (!choice && result.catalogue.status === 'available') {
        choice = structuredClone(result.catalogue.defaultSelection);
        preferences.current.set(startKey, choice);
      }
      // Retain a rejected preference visibly. Choosing the new organization
      // default requires the user; a refresh cannot change a paid route.
      adopted = true;
      setState({ key: startKey, catalogue: result.catalogue, choice, reading: false, error: false });
    } catch (failure) {
      if (!selected()) return;
      const status = (failure as { response?: { status?: number } })?.response?.status;
      const permanent = status === 401 || status === 403;
      if (permanent) preferences.current.clear();
      adopted = true;
      setState({ key: startKey, catalogue: null, choice: permanent ? null : preferences.current.get(startKey) ?? null,
        reading: false, error: true });
    } finally {
      if (selected() && !adopted) setState({ key: startKey, catalogue: null, choice: preferences.current.get(startKey) ?? null,
        reading: false, error: true });
      if (request.current === controller) request.current = null;
    }
  }, []);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; generation.current++; request.current?.abort(); }; }, []);
  useEffect(() => {
    const frame = requestAnimationFrame(() => { void read(); });
    return () => { cancelAnimationFrame(frame); generation.current++; request.current?.abort(); };
  }, [key, input.conversationId, input.busy, read]);
  const view: State = state.key === key ? state : { key, catalogue: null, choice: null, reading: false, error: false };
  const candidates = view.catalogue?.status === 'available' ? view.catalogue.candidates : [];
  const chosen = view.choice && candidates.find(candidate => aiGatewayModelSelectionKey(candidate.selection) === aiGatewayModelSelectionKey(view.choice!));
  const status = view.reading ? 'loading' : view.error ? 'error' : view.catalogue?.status === 'unavailable' ? 'unavailable'
    : view.catalogue?.status === 'available' ? chosen ? 'ready' : 'invalid' : input.preset ? 'loading' : 'unavailable';
  const choose = (id: string): boolean => {
    const latest = stateRef.current;
    if (!mounted.current || latest.key !== refs.current.key || latest.reading || request.current || refs.current.input.busy
      || !current() || latest.catalogue?.status !== 'available') return false;
    const candidate = latest.catalogue.candidates.find(item => aiGatewayModelSelectionKey(item.selection) === id);
    if (!candidate) return false;
    const choice = structuredClone(candidate.selection); preferences.current.set(latest.key, choice);
    setState({ ...latest, choice });
    return true;
  };
  return { required: Boolean(input.preset), status, candidates,
    choice: chosen ? structuredClone(chosen.selection) : null, choose, read,
    reason: view.catalogue?.status === 'unavailable' ? view.catalogue.reason : null,
    canSend: () => current() && stateRef.current.key === refs.current.key && !stateRef.current.reading && !request.current
      && stateRef.current.catalogue?.status === 'available' && Boolean(stateRef.current.choice
        && stateRef.current.catalogue.candidates.some(item => aiGatewayModelSelectionKey(item.selection)
          === aiGatewayModelSelectionKey(stateRef.current.choice!))) };
}
