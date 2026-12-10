/** Continuous delegated goals & event-wakeup workbench panel (AGW-07.3).
 * Enforces identity/scope cancellation fences, keeps single-round status distinct
 * from long-lived mandate status, never coerces missing budget ledgers to zero,
 * and locks unknown control operations to their original operationId for reconciliation. */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActionButton,
  Alert,
  ConfirmAction,
  DataTableStatus,
  EmptyScene,
  QueryState,
  Segmented,
  type DataTableStatusTone
} from '../../components/ui';
import { useLocale } from '../../app/locale';
import type {
  AgentContinuousMandateItem,
  AgentContinuousMandatesSource,
  AgentMandateWaitState
} from './mandate-types';
import { AgentMandateDetailDrawer } from './AgentMandateDetailDrawer';
import styles from './AgentContinuousMandates.module.css';

type StatusFilter = 'all' | 'active_waiting' | 'paused' | 'ended';

function createOperationId(action: string, mandateId: string): string {
  const random = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
    : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  return `mnd_${action}_${mandateId.slice(0, 24)}_${random}`;
}

function waitStateBadge(waitState: AgentMandateWaitState, label: (zh: string, en: string) => string): { text: string; tone: DataTableStatusTone } {
  switch (waitState) {
    case 'running_round': return { text: label('本轮执行中', 'Round running'), tone: 'active' };
    case 'waiting_event': return { text: label('等待业务事件', 'Waiting for event'), tone: 'info' };
    case 'waiting_schedule': return { text: label('等待定时窗口', 'Waiting for schedule'), tone: 'info' };
    case 'waiting_human_approval': return { text: label('等待人工审批介入', 'Awaiting human approval'), tone: 'warning' };
    case 'waiting_external_receipt': return { text: label('等待外部回执', 'Awaiting external receipt'), tone: 'warning' };
    case 'unknown_reconcile_required': return { text: label('存在未知操作待核对', 'Unknown · reconcile required'), tone: 'warning' };
    case 'stopped': return { text: label('已停止新派发', 'New dispatch stopped'), tone: 'neutral' };
  }
}

function mandateStatusBadge(status: AgentContinuousMandateItem['mandate']['status'], label: (zh: string, en: string) => string): { text: string; tone: DataTableStatusTone } {
  switch (status) {
    case 'active': return { text: label('委托生效中', 'Mandate active'), tone: 'success' };
    case 'paused': return { text: label('已暂停', 'Paused'), tone: 'warning' };
    case 'revoked': return { text: label('已撤销（终态）', 'Revoked (final)'), tone: 'error' };
    case 'expired': return { text: label('已到期（终态）', 'Expired (final)'), tone: 'neutral' };
  }
}

function formatBudgetSummary(item: AgentContinuousMandateItem, label: (zh: string, en: string) => string): string {
  const { budgetUsage, mandate } = item;
  if (!budgetUsage.observed) return label('原账暂不可观察（不等于 0）', 'Ledger unavailable (not zero)');
  const calls = budgetUsage.periodCallsUsed === null ? label('未观察', 'N/A') : `${budgetUsage.periodCallsUsed}/${mandate.budget.period.maxCalls}`;
  const tokens = budgetUsage.periodInputTokensUsed === null || budgetUsage.periodOutputTokensUsed === null
    ? label('未观察', 'N/A')
    : `${budgetUsage.periodInputTokensUsed + budgetUsage.periodOutputTokensUsed}/${mandate.budget.period.maxInputTokens + mandate.budget.period.maxOutputTokens}`;
  const moneyPart = mandate.budget.period.maxMoneyMinorUnits !== undefined && mandate.budget.period.currencyCode
    ? ` · ${label('金额', 'Money')} ${budgetUsage.periodMoneyMinorUnitsUsed === null ? label('未观察', 'N/A') : `${budgetUsage.periodMoneyMinorUnitsUsed}/${mandate.budget.period.maxMoneyMinorUnits}`} ${mandate.budget.period.currencyCode} (${label('最小货币单位', 'minor units')})`
    : '';
  return `${label('调用', 'Calls')} ${calls} · Tokens ${tokens}${moneyPart}`;
}

export interface AgentContinuousMandatesPanelProps {
  /** Identity + tenant/workspace fence key. Changing it immediately aborts reads and drops prior state. */
  identityKey: string;
  source?: AgentContinuousMandatesSource | null;
}

export function AgentContinuousMandatesPanel({ identityKey, source }: AgentContinuousMandatesPanelProps) {
  const { locale } = useLocale();
  const label = (zh: string, en: string) => locale === 'en-US' ? en : zh;

  const [filter, setFilter] = useState<StatusFilter>('all');
  const [items, setItems] = useState<readonly AgentContinuousMandateItem[]>([]);
  const [hostReady, setHostReady] = useState<boolean>(Boolean(source));
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const generationRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  const load = useCallback(async (nextFilter: StatusFilter) => {
    abortRef.current?.abort();
    const generation = ++generationRef.current;
    if (!source) {
      setHostReady(false);
      setItems([]);
      setError(null);
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setError(null);
    try {
      const result = await source.list({ statusFilter: nextFilter, signal: controller.signal });
      if (generation !== generationRef.current || controller.signal.aborted) return;
      setHostReady(result.hostReady);
      setItems(result.items);
    } catch (err) {
      if (generation !== generationRef.current || controller.signal.aborted) return;
      setItems([]);
      setError(err);
    } finally {
      if (generation === generationRef.current) setLoading(false);
    }
  }, [source]);

  useEffect(() => {
    setItems([]);
    setSelectedId(null);
    setNotice(null);
    void load(filter);
    return () => {
      generationRef.current++;
      abortRef.current?.abort();
    };
  }, [identityKey, filter, load]);

  const handleTransition = async (item: AgentContinuousMandateItem, action: 'pause' | 'resume' | 'revoke') => {
    if (!source) throw new Error('Source unavailable');
    const generation = generationRef.current;
    const operationId = createOperationId(action, item.mandate.mandateId);
    const controller = new AbortController();
    const outcome = await source.transition({
      mandateId: item.mandate.mandateId,
      expectedRevision: item.mandate.revision,
      operationId,
      action,
      reason: action === 'pause' ? 'Paused by operator in workbench'
        : action === 'resume' ? 'Resumed by operator in workbench'
          : 'Revoked by operator in workbench',
      signal: controller.signal
    });
    if (generation !== generationRef.current) return;
    if (outcome.status === 'ok') {
      setNotice(null);
      setItems(prev => prev.map(entry => entry.mandate.mandateId === outcome.item.mandate.mandateId ? outcome.item : entry));
      return;
    }
    if (outcome.status === 'unknown') {
      setNotice(label(
        `控制请求结果未知（原操作键 ${outcome.operationId}），已锁定该委托新操作，请按原键核对，禁止换键重发。`,
        `Control outcome unknown (original key ${outcome.operationId}). Further mutations are locked until reconciled.`
      ));
      setItems(prev => prev.map(entry => entry.mandate.mandateId === item.mandate.mandateId
        ? { ...entry, waitState: 'unknown_reconcile_required', pendingUnknownOperation: { operationId: outcome.operationId, action, submittedAt: new Date().toISOString() } }
        : entry));
      return;
    }
    throw new Error(outcome.reason);
  };

  const handleReconcile = async (mandateId: string, operationId: string) => {
    if (!source?.reconcileOperation) return;
    const generation = generationRef.current;
    const controller = new AbortController();
    const outcome = await source.reconcileOperation({ mandateId, operationId, signal: controller.signal });
    if (generation !== generationRef.current) return;
    if (outcome.status === 'ok') {
      setNotice(null);
      setItems(prev => prev.map(entry => entry.mandate.mandateId === mandateId ? outcome.item : entry));
    } else if (outcome.status === 'unknown') {
      setNotice(label(
        `原键 ${operationId} 仍处于未核实状态，继续保留原定位等待对账。`,
        `Original key ${operationId} is still unresolved; retaining locator for reconciliation.`
      ));
    } else {
      throw new Error(outcome.reason);
    }
  };

  const selectedItem = items.find(entry => entry.mandate.mandateId === selectedId) ?? null;

  return (
    <section className={styles.panel} aria-label={label('持续目标与长期委托', 'Continuous delegated goals')}>
      <div className={styles.toolbar}>
        <div className={styles.toolbarInfo}>
          <h3 className={styles.heading}>{label('持续目标与事件委托', 'Continuous goals & event mandates')}</h3>
          <p className={styles.meta}>
            {label(
              '展示已获准的后台持续委托、当前等待条件、单轮执行与委托终态的区分及实时预算消耗。',
              'Shows authorized background mandates, active wait conditions, round vs. goal status, and live budget usage.'
            )}
          </p>
        </div>
        <div className={styles.toolbarControls}>
          <Segmented
            aria-label={label('委托状态筛选', 'Filter mandates by status')}
            value={filter}
            onChange={value => setFilter(value as StatusFilter)}
            options={[
              { value: 'all', label: label('全部', 'All') },
              { value: 'active_waiting', label: label('运行与等待中', 'Active & waiting') },
              { value: 'paused', label: label('已暂停', 'Paused') },
              { value: 'ended', label: label('已结束或撤销', 'Ended / revoked') }
            ]}
          />
          <ActionButton
            variant="secondary"
            disabled={!source || loading}
            label={label('刷新委托', 'Refresh')}
            onAction={() => load(filter)}
          />
        </div>
      </div>

      {notice && <Alert type="warning" title={notice} />}

      {!source || !hostReady ? (
        <EmptyScene
          scene="empty"
          title={label('当前业务宿主尚未接通持续事件委托服务', 'Continuous event delegation is not enabled on this host')}
          description={label(
            '不会伪造后台委托或定时唤醒记录；待宿主启用公共 AI 与事件唤醒桥后将在此呈现真实受权委托。',
            'No synthetic mandates are fabricated. Authorized mandates will appear here once public AI and the event wakeup bridge are enabled.'
          )}
        />
      ) : (
        <QueryState loading={loading} error={error} onRetry={() => load(filter)} transitionKey={`${identityKey}:${filter}`}>
          {items.length === 0 ? (
            <EmptyScene
              scene="empty"
              title={label('当前范围内暂无持续委托任务', 'No continuous mandates in this scope')}
              description={label(
                '关闭页面不会丢失已获准的后台委托；你可以为受权能力创建带范围、预算与防自触发保护的持续目标。',
                'Closing this page never cancels authorized mandates. Create scoped, budgeted mandates with loop protection when needed.'
              )}
            />
          ) : (
            <div className={styles.cardList}>
              {items.map(item => {
                const status = mandateStatusBadge(item.mandate.status, label);
                const wait = waitStateBadge(item.waitState, label);
                const lockedByUnknown = Boolean(item.pendingUnknownOperation);
                return (
                  <article key={item.mandate.mandateId} className={styles.mandateCard}>
                    <div className={styles.rowBetween}>
                      <div className={styles.cardTitleGroup}>
                        <strong className={styles.itemPrimary}>{item.mandate.title}</strong>
                        <span className={styles.meta}>
                          {item.mandate.presetRef.coreId}/{item.mandate.presetRef.presetId}@{item.mandate.presetRef.templateVersion}
                          {' · '}
                          {item.mandate.scope.kind === 'tenant'
                            ? label('租户范围', 'Tenant scope')
                            : `${item.mandate.scope.containerType}:${item.mandate.scope.containerId}`}
                        </span>
                      </div>
                      <div className={styles.badges}>
                        <DataTableStatus tone={status.tone}>{status.text}</DataTableStatus>
                        <DataTableStatus tone={wait.tone}>{wait.text}</DataTableStatus>
                      </div>
                    </div>

                    <dl className={styles.factsGrid}>
                      <div>
                        <dt>{label('上次轮次结果（单轮 ≠ 委托结束）', 'Last round (round ≠ mandate end)')}</dt>
                        <dd>
                          {item.lastRound
                            ? `${item.lastRound.roundStatus} · ${item.lastRound.receiptSummary}`
                            : label('尚未触发过执行轮次', 'No round executed yet')}
                        </dd>
                      </div>
                      <div>
                        <dt>{label('下次唤醒条件与回环保护', 'Next wakeup & loop guard')}</dt>
                        <dd>{item.nextWakeupSummary}</dd>
                      </div>
                      <div>
                        <dt>{label('周期预算消耗（分轴不混算）', 'Period budget (non-mixed)')}</dt>
                        <dd>{formatBudgetSummary(item, label)}</dd>
                      </div>
                      <div>
                        <dt>{label('活跃运行槽 / 等待人工或外部', 'Active slots / human or external wait')}</dt>
                        <dd>{`${item.activeRunningCount}/${item.mandate.concurrency.maxActiveRuns} · ${label('挂起', 'waiting')} ${item.waitingCount}`}</dd>
                      </div>
                    </dl>

                    <div className={styles.actions}>
                      <ActionButton
                        variant="secondary"
                        label={label('查看详情', 'Details')}
                        onAction={async () => setSelectedId(item.mandate.mandateId)}
                      />
                      {item.mandate.status === 'active' && (
                        <ActionButton
                          variant="secondary"
                          disabled={lockedByUnknown}
                          label={label('暂停', 'Pause')}
                          onAction={() => handleTransition(item, 'pause')}
                        />
                      )}
                      {item.mandate.status === 'paused' && (
                        <ActionButton
                          variant="primary"
                          disabled={lockedByUnknown}
                          label={label('恢复', 'Resume')}
                          onAction={() => handleTransition(item, 'resume')}
                        />
                      )}
                      {(item.mandate.status === 'active' || item.mandate.status === 'paused') && (
                        <ConfirmAction
                          label={label('撤销', 'Revoke')}
                          confirmLabel={label('确认撤销', 'Confirm revoke')}
                          tone="danger"
                          disabled={lockedByUnknown}
                          onConfirm={() => handleTransition(item, 'revoke')}
                        />
                      )}
                      {item.pendingUnknownOperation && source.reconcileOperation && (
                        <ActionButton
                          variant="secondary"
                          label={label('核对原操作键', 'Reconcile key')}
                          onAction={() => handleReconcile(item.mandate.mandateId, item.pendingUnknownOperation!.operationId)}
                        />
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </QueryState>
      )}

      <AgentMandateDetailDrawer
        item={selectedItem}
        open={Boolean(selectedItem)}
        onClose={() => setSelectedId(null)}
        onTransition={async action => {
          if (selectedItem) await handleTransition(selectedItem, action);
        }}
        onReconcile={source?.reconcileOperation
          ? async operationId => { if (selectedItem) await handleReconcile(selectedItem.mandate.mandateId, operationId); }
          : undefined}
      />
    </section>
  );
}
