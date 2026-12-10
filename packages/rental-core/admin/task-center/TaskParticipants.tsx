/** An owner may explicitly share this original Task's summary. The page holds
 * only the pending original operation reference, never a client's read grant. */
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Dayjs } from 'dayjs';
import { ActionButton, Alert, ConfirmAction, DatePicker, Input } from '@rental-os/platform-admin/ui';
import { AI_TASK_PARTICIPANT_MANAGE_PERMISSION, isAiTaskParticipantValue,
  type AiTaskParticipantCommand, type AiTaskParticipantObservation } from '@rental-os/platform-contracts';
import { useAiManagementLocale } from '@rental-os/rental-legacy-ai-admin/source/ai-native/management-locale';
import { formatTimestamp } from '@rental-os/rental-legacy-ai-admin/source/ai-native/formatters';
import styles from '@rental-os/rental-legacy-ai-admin/source/ai-native/AiManagement.module.css';
import { useRentalAssistantContext } from '../assistant/host';
import { createAiTaskParticipantsApi, participantReceiptMatches, taskParticipantRejected } from './api/aiTaskParticipants';

export function TaskParticipants({ taskId, current }: { taskId: string; current(): boolean }) {
  const { session } = useRentalAssistantContext(), auth = session.useAuthStore();
  const [visibility, setVisibility] = useState(0);
  useLayoutEffect(() => {
    const changed = () => setVisibility(value => value + 1);
    document.addEventListener('visibilitychange', changed);
    return () => document.removeEventListener('visibilitychange', changed);
  }, []);
  const identity = JSON.stringify([session.currentSessionEpoch(), auth.tenant?.tenantId, auth.currentWorkspaceId, auth.user, taskId]);
  if (document.hidden || !auth.sessionVerified || !auth.token || !auth.user || auth.user.isSaasAdmin || auth.user.mustChangePassword
    || !auth.tenant?.tenantId || !auth.currentWorkspaceId || !auth.user.permissions?.includes(AI_TASK_PARTICIPANT_MANAGE_PERMISSION)) return null;
  return <ParticipantEditor key={JSON.stringify([identity, visibility])} taskId={taskId} identity={identity} current={current} />;
}

function ParticipantEditor({ taskId, identity, current }: { taskId: string; identity: string; current(): boolean }) {
  const { session } = useRentalAssistantContext(), auth = session.useAuthStore();
  const api = useMemo(() => createAiTaskParticipantsApi(session), [session]);
  const { locale } = useAiManagementLocale(), text = (zh: string, en: string) => locale === 'en-US' ? en : zh;
  const key = 'zelo:ai-task-participant:' + JSON.stringify([auth.tenant?.tenantId, auth.currentWorkspaceId, auth.user?.id, taskId]);
  const currentRef = useRef(current); currentRef.current = current;
  const request = useRef<AbortController | null>(null);
  const mounted = useRef(false);
  const [subject, setSubject] = useState(''), [expiresAt, setExpiry] = useState<Dayjs | null>(null);
  const [observed, setObserved] = useState<AiTaskParticipantObservation | null>(null);
  const [pending, setPending] = useState<AiTaskParticipantCommand | null>(null);
  const [storageReady, setStorageReady] = useState(false), [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<'saved' | 'unavailable' | 'not_observed' | null>(null);
  const live = () => {
    const now = session.useAuthStore.getState();
    return mounted.current && !document.hidden && currentRef.current() && now.sessionVerified && !!now.token
      && now.user?.permissions?.includes(AI_TASK_PARTICIPANT_MANAGE_PERMISSION) === true
      && identity === JSON.stringify([session.currentSessionEpoch(), now.tenant?.tenantId, now.currentWorkspaceId, now.user, taskId]);
  };
  const stored = () => {
    const raw = window.localStorage.getItem(key);
    if (raw === null) return null;
    if (raw.length > 512) throw Error('AI_OPERATION_LOCATOR_UNAVAILABLE');
    const value: unknown = JSON.parse(raw);
    if (!isAiTaskParticipantValue('AiTaskParticipantCommand', value) || value.taskId !== taskId) throw Error('AI_OPERATION_LOCATOR_UNAVAILABLE');
    return value;
  };
  useLayoutEffect(() => {
    mounted.current = true;
    // Retire this editor synchronously, even if hide/show is batched before
    // React renders. A pending write keeps its original recovery reference.
    const invalidate = () => { mounted.current = false; request.current?.abort(); };
    const synchronize = () => {
      if (!live()) return;
      try { setPending(stored()); setStorageReady(!!navigator.locks?.request); }
      catch { setStorageReady(false); }
    };
    const storage = (event: StorageEvent) => {
      if ((event.key !== key && event.key !== null) || !live()) return;
      // Another tab may commit or begin a change while a read is in flight.
      // Its prior response cannot restore the earlier participation state.
      request.current?.abort(); request.current = null;
      setBusy(false); setObserved(null); setMessage(null); synchronize();
    };
    synchronize(); window.addEventListener('storage', storage);
    document.addEventListener('visibilitychange', invalidate);
    return () => { invalidate(); request.current = null; window.removeEventListener('storage', storage);
      document.removeEventListener('visibilitychange', invalidate); };
  }, [key]);
  const run = async (work: (signal: AbortSignal, same: () => boolean) => Promise<void>) => {
    if (!live() || request.current) throw Error('AI_SCOPE_CHANGED');
    const controller = new AbortController(); request.current = controller;
    const signal = AbortSignal.any([controller.signal, session.currentSessionSignal()]);
    const same = () => !signal.aborted && request.current === controller && live();
    setBusy(true); setMessage(null);
    try { await work(signal, same); }
    catch (error) { if (same()) setMessage('unavailable'); throw error; }
    finally { if (same()) setBusy(false); if (request.current === controller) request.current = null; }
  };
  const locked = async (signal: AbortSignal, same: () => boolean, fn: () => Promise<void>) => {
    if (!navigator.locks || !same()) throw Error('AI_OPERATION_LOCATOR_UNAVAILABLE');
    return navigator.locks.request(key, { mode: 'exclusive', signal }, async () => {
      if (!same()) throw Error('AI_SCOPE_CHANGED');
      await fn();
    });
  };
  const subjectId = subject.trim(), query = { taskId, subjectId };
  const selected = subjectId !== auth.user?.id && isAiTaskParticipantValue('AiTaskParticipantQuery', query);
  const canWrite = storageReady && typeof globalThis.crypto?.randomUUID === 'function';
  const revision = observed?.state === 'observed' ? observed.participant.revision : null;
  const storedWhenAvailable = () => storageReady ? stored() : pending;
  const clear = (command: AiTaskParticipantCommand) => {
    if (JSON.stringify(stored()) !== JSON.stringify(command)) throw Error('AI_OPERATION_LOCATOR_UNAVAILABLE');
    window.localStorage.removeItem(key);
    if (window.localStorage.getItem(key) !== null) throw Error('AI_OPERATION_LOCATOR_UNAVAILABLE');
    setPending(null);
  };
  const read = () => run(async (signal, same) => {
    if (!selected || storedWhenAvailable()) throw Error('AI_RESULT_UNKNOWN');
    setObserved(null);
    const value = await api.read(query, signal, same);
    if (same()) setObserved(value);
  });
  const change = (state: 'active' | 'revoked') => run((signal, same) => locked(signal, same, async () => {
    const previous = stored();
    if (previous) { setPending(previous); throw Error('AI_RESULT_UNKNOWN'); }
    if (!canWrite || !selected || !observed || observed.state === 'observed' && observed.participant.subjectId !== subjectId) throw Error('AI_SCOPE_CHANGED');
    const operationId = globalThis.crypto.randomUUID();
    const command = state === 'revoked'
      ? revision !== null && observed.state === 'observed' && observed.participant.state === 'active'
        ? { ...query, operationId, state, expectedRevision: revision } : null
      : expiresAt?.isValid() && expiresAt.valueOf() > Date.now()
        ? { ...query, operationId, state, expectedRevision: revision, expiresAt: expiresAt.toISOString() } : null;
    if (!command || !isAiTaskParticipantValue('AiTaskParticipantCommand', command)) throw Error('AI_INVALID_INPUT');
    const raw = JSON.stringify(command);
    window.localStorage.setItem(key, raw);
    if (window.localStorage.getItem(key) !== raw || !same()) throw Error('AI_OPERATION_LOCATOR_UNAVAILABLE');
    setPending(command); setObserved(null);
    try { await api.replace(command, signal, same); }
    catch (error) {
      if (taskParticipantRejected(error) && same()) clear(command);
      throw error;
    }
    if (!same()) throw Error('AI_RESULT_UNKNOWN');
    clear(command); setMessage('saved');
  }));
  const recover = () => run((signal, same) => locked(signal, same, async () => {
    const command = stored();
    if (!command) { setPending(null); throw Error('AI_OPERATION_LOCATOR_UNAVAILABLE'); }
    setPending(command);
    const { operationId, taskId, subjectId } = command;
    const receipt = await api.operation({ operationId, taskId, subjectId }, signal, same);
    if (!same() || !participantReceiptMatches(receipt, command)) throw Error('AI_RESULT_UNKNOWN');
    if (receipt.state === 'not_observed') { setMessage('not_observed'); return; }
    clear(command); setMessage('saved');
  }));

  if (!auth.user?.permissions?.includes(AI_TASK_PARTICIPANT_MANAGE_PERMISSION)) return null;
  const record = observed?.state === 'observed' ? observed.participant : null;
  const memberLabel = text('当前空间成员 ID', 'Current workspace member ID');
  return <section className={styles.stack} aria-busy={busy}>
    <p>{text('参与者只能查看任务摘要。审批、成果内容和业务操作仍需各自权限。',
      'Participants can view the task summary. Approvals, results, and business actions keep their own permissions.')}</p>
    {pending ? <>
      <Alert type="warning" title={text('这次参与变更尚待核对。', 'This participation change still needs confirmation.')} />
      <ActionButton label={text('核对原结果', 'Check original result')} disabled={busy || !storageReady} onAction={recover} />
    </> : <>
      <label>{memberLabel}<Input aria-label={memberLabel} maxLength={191} value={subject} disabled={busy}
        onChange={event => { setSubject(event.target.value); setObserved(null); setMessage(null); }} /></label>
      <ActionButton label={text('查看参与状态', 'Check participation')} disabled={busy || !selected} onAction={read} />
      {observed && <p role="status">{record ? `${record.state === 'active' ? text('已记录允许参与', 'Participation recorded')
        : record.state === 'expired' ? text('已到期', 'Expired') : text('已撤销', 'Revoked')} · ${formatTimestamp(record.expiresAt).value}`
        : text('尚无这位成员的参与记录。', 'No participation record for this member.')}</p>}
      {observed && <>
        <DatePicker aria-label={text('截止时间', 'Expiry')} placeholder={text('选择截止时间', 'Choose an expiry')}
          showTime value={expiresAt} disabled={busy || !canWrite} onChange={value => setExpiry(value ?? null)} />
        <div className={styles.toolbar}>
          <ConfirmAction key={`allow:${subjectId}:${revision}:${expiresAt?.valueOf()}`} label={text('允许参与', 'Allow participation')}
            prompt={text(`允许成员 ${subjectId} 在截止时间前查看任务摘要？`, `Allow ${subjectId} to view the task summary until the chosen expiry?`)}
            disabled={busy || !canWrite || !expiresAt?.isValid() || expiresAt.valueOf() <= Date.now()} onConfirm={() => change('active')} />
          {record?.state === 'active' && <ConfirmAction key={`revoke:${subjectId}:${revision}`} label={text('撤销参与', 'Revoke participation')}
            prompt={text(`撤销成员 ${subjectId} 的任务摘要访问？`, `Revoke summary access for ${subjectId}?`)}
            disabled={busy || !canWrite} onConfirm={() => change('revoked')} />}
        </div>
      </>}
    </>}
    {!canWrite && <Alert type="warning" title={text('当前无法保存参与变更。', 'Participation changes cannot be saved right now.')} />}
    {message === 'saved' && <Alert type="success" title={text('原参与变更已确认。', 'The original change is confirmed.')} />}
    {message === 'not_observed' && <Alert type="warning" title={text('仍未查到原结果，请稍后继续核对。', 'The result has not been observed. Check again later.')} />}
    {message === 'unavailable' && <Alert type="warning" title={text(pending ? '未能核对原结果，请稍后再试。' : '暂无法读取或更改参与状态。',
      pending ? 'The original result could not be checked. Try again later.' : 'Participation could not be read or changed.')} />}
  </section>;
}
