/** Re-read the original release receipt before restoring an empty, active
 * conversation. Recovery does not close, admit or execute a task. */
import { useLayoutEffect, useRef, useState } from 'react';
import { AI_CONVERSATION_DRAFT_VERSION, validateAiConversationObservationDraft, validateAiConversationOperationDraft,
  type AiConversationTurnObservationDraft } from '@rental-os/shared';
import { ActionButton, Alert } from '@rental-os/platform-admin/ui';
import { useAiManagementLocale } from '@rental-os/rental-legacy-ai-admin/source/ai-native/management-locale';
import { displaySame } from '@rental-os/rental-legacy-ai-admin/source/ai-native/workbench-display-host';
import { useRentalAssistant } from '../host';
import { conversationReadAccessDenied } from './conversation-read-errors';

type ClosedRoundProof = { expectedRevision: number; turnId: string; originalInputRef: string };

export function ConversationClosedRoundRecovery({ conversationId, turn, revision, current, onRecovered, onAccessDenied }: {
  conversationId: string; turn: AiConversationTurnObservationDraft; revision: number; current(): boolean;
  onRecovered(proof: ClosedRoundProof, signal: AbortSignal): Promise<void>; onAccessDenied(): void;
}) {
  const { aiConversationsApi, currentSessionSignal } = useRentalAssistant();
  const { locale, t } = useAiManagementLocale();
  const label = (zh: string, en: string) => locale === 'en-US' ? en : t(zh);
  const session = currentSessionSignal();
  const owner = JSON.stringify([conversationId, turn, revision]);
  const scope = useRef({ owner, current, onRecovered, onAccessDenied }); scope.current = { owner, current, onRecovered, onAccessDenied };
  const flight = useRef<AbortController | null>(null), mounted = useRef(false);
  const [error, setError] = useState(false);
  useLayoutEffect(() => {
    mounted.current = true; setError(false);
    return () => { mounted.current = false; flight.current?.abort(); flight.current = null; };
  }, [owner, session]);
  const active = () => mounted.current && scope.current.owner === owner && !document.hidden && !session.aborted && scope.current.current();
  const recover = async () => {
    if (!turn.task || !active() || flight.current) throw Error('AI_SCOPE_CHANGED');
    const controller = new AbortController(); flight.current = controller;
    const signal = AbortSignal.any([session, controller.signal]);
    const check = () => { if (!active() || signal.aborted || flight.current !== controller) throw Error('AI_SCOPE_CHANGED'); };
    const query = { draftVersion: AI_CONVERSATION_DRAFT_VERSION, conversationId, includeClosedTurn: true as const };
    const readClosed = async () => {
      const value = await aiConversationsApi.read(query, signal); check();
      if (!validateAiConversationObservationDraft(value, query) || value.status !== 'active' || value.currentTurn !== null
        || value.capabilityCode !== turn.capabilityCode || value.revision !== revision || !value.closedTurn
        || value.capabilityVersion !== undefined && value.capabilityVersion !== turn.capabilityVersion
        || value.closedTurn.turnId !== turn.turnId || value.closedTurn.admissionKey !== turn.admissionKey
        || value.closedTurn.originalInputRef !== turn.original.inputRef || value.closedTurn.requestHash !== turn.requestHash)
        throw Error('AI_REVISION_CONFLICT');
      return value.closedTurn;
    };
    setError(false);
    try {
      const closed = await readClosed();
      const receipt = await aiConversationsApi.operation({ draftVersion: AI_CONVERSATION_DRAFT_VERSION, operationKey: closed.operationKey }, signal); check();
      if (!validateAiConversationOperationDraft(receipt, closed.operationKey) || receipt.status !== 'observed'
        || receipt.operation !== 'release_turn' || receipt.conversationId !== conversationId || receipt.revision !== revision)
        throw Error('AI_RESULT_UNKNOWN');
      if (!displaySame(await readClosed(), closed)) throw Error('AI_REVISION_CONFLICT');
      check();
      await scope.current.onRecovered({ expectedRevision: receipt.revision - 1, turnId: closed.turnId, originalInputRef: closed.originalInputRef }, signal);
    } catch (failure) {
      if (active() && !signal.aborted && flight.current === controller) {
        if (conversationReadAccessDenied(failure)) scope.current.onAccessDenied();
        else setError(true);
      }
      throw failure;
    } finally { if (flight.current === controller) flight.current = null; }
  };
  return <>
    <ActionButton variant="secondary" label={label('核对原关闭收据并恢复下一轮', 'Verify the release receipt and prepare the next turn')}
      successLabel={label('已核对原关闭收据', 'Release receipt verified')} onAction={recover} />
    {error && <Alert type="warning" title={label('原关闭收据与当前轮次暂未核实。', 'The release receipt and the current turn could not be verified.')} />}
  </>;
}
