/** Detail drawer for an individual DelegationMandate (AGW-07.3).
 * Displays live principal re-verification rules, trigger allowlist, coalescing /
 * non-blocking slot policy, recent wakeup/loop-guard records, and guarded controls. */
import { ActionButton, Alert, ConfirmAction, DataTableStatus, Drawer, RecordFacts, type DataTableStatusTone } from '../../components/ui';
import { useLocale } from '../../app/locale';
import type { AgentContinuousMandateItem, AgentMandateWakeupLogItem } from './mandate-types';
import styles from './AgentContinuousMandates.module.css';

function wakeupBadge(disposition: AgentMandateWakeupLogItem['disposition'], label: (zh: string, en: string) => string): { text: string; tone: DataTableStatusTone } {
  switch (disposition) {
    case 'dispatched': return { text: label('已派发执行', 'Dispatched'), tone: 'success' };
    case 'coalesced': return { text: label('合并至批次', 'Coalesced'), tone: 'info' };
    case 'duplicate_ignored': return { text: label('幂等去重跳过', 'Duplicate ignored'), tone: 'neutral' };
    case 'blocked_self_trigger': return { text: label('因果链阻断自触发', 'Self-trigger blocked'), tone: 'warning' };
    case 'reconcile_required': return { text: label('未知待按原键核对', 'Unknown · reconcile'), tone: 'warning' };
    default: return { text: label('已拒绝派发', 'Rejected'), tone: 'error' };
  }
}

export function AgentMandateDetailDrawer({
  item,
  open,
  onClose,
  onTransition,
  onReconcile
}: {
  item: AgentContinuousMandateItem | null;
  open: boolean;
  onClose(): void;
  onTransition(action: 'pause' | 'resume' | 'revoke'): Promise<void>;
  onReconcile?(operationId: string): Promise<void>;
}) {
  const { locale } = useLocale();
  const label = (zh: string, en: string) => locale === 'en-US' ? en : zh;
  const mandate = item?.mandate;

  return (
    <Drawer
      open={open && Boolean(item)}
      onClose={onClose}
      destroyOnHidden
      width={560}
      title={mandate ? `${label('持续委托详情', 'Delegation mandate')} · ${mandate.title}` : label('持续委托详情', 'Delegation mandate')}
    >
      {item && mandate && (
        <div className={styles.drawerBody}>
          <Alert
            type="info"
            title={label(
              '每次唤醒前都会现场复核租户状态、委托人当前在职权限与分轴剩余预算；等待人工或外部回执不占用活跃运行槽。',
              'Every wakeup re-verifies live tenant state, principal permissions, and non-mixed budget limits; waiting human/external tasks never occupy active run slots.'
            )}
          />
          {item.pendingUnknownOperation && (
            <Alert
              type="warning"
              title={label(
                `存在未核实的控制操作（原键 ${item.pendingUnknownOperation.operationId}），禁止换键重发，请先核对原操作结果。`,
                `Unverified control operation (original key ${item.pendingUnknownOperation.operationId}). Do not retry with a new key; reconcile first.`
              )}
              action={onReconcile && (
                <ActionButton
                  variant="secondary"
                  label={label('按原键核对', 'Reconcile key')}
                  onAction={() => onReconcile(item.pendingUnknownOperation!.operationId)}
                />
              )}
            />
          )}
          <RecordFacts items={[
            { key: 'mandate', label: label('委托编号 / 修订', 'Mandate / revision'), value: `${mandate.mandateId} · v${mandate.revision}` },
            { key: 'purpose', label: label('受控目的', 'Purpose'), value: mandate.purpose, wide: true },
            { key: 'principal', label: label('委托主体引用（不含短期令牌）', 'Principal reference (token-free)'), value: `${mandate.principal.userId} (${mandate.principal.audience}) · ${mandate.principal.grantAuditRef}`, wide: true },
            { key: 'preset', label: label('能力模板版本', 'Capability preset'), value: `${mandate.presetRef.coreId}/${mandate.presetRef.presetId}@${mandate.presetRef.templateVersion}` },
            { key: 'autonomy', label: label('最高自动边界', 'Autonomy boundary'), value: mandate.autonomyBoundary },
            { key: 'validity', label: label('有效期限', 'Validity window'), value: `${mandate.validFrom} → ${mandate.expiresAt}`, wide: true },
            { key: 'slots', label: label('活跃运行槽 / 挂起等待', 'Active slots / waiting'), value: `${item.activeRunningCount}/${mandate.concurrency.maxActiveRuns} · ${label('等待中', 'waiting')} ${item.waitingCount}/${mandate.concurrency.maxTotalPendingTasks}` },
            { key: 'coalesce', label: label('合并限流窗口', 'Coalesce window'), value: `${mandate.concurrency.coalesceWindowMs} ms (${label('单批最多', 'max')} ${mandate.concurrency.maxCoalescedEventsPerBatch})` }
          ]} />

          <section className={styles.section} aria-label={label('触发源白名单', 'Trigger allowlist')}>
            <h4 className={styles.sectionTitle}>{label('允许唤醒的触发源白名单', 'Allowed wakeup triggers')}</h4>
            <ul className={styles.list}>
              {mandate.triggerAllowlist.map((trigger, index) => (
                <li key={index} className={styles.listItem}>
                  <span className={styles.itemPrimary}>
                    {trigger.kind === 'domain_event'
                      ? `${trigger.coreId} · ${trigger.eventType} (v${trigger.eventVersion})`
                      : `${label('定时计划', 'Schedule')} · ${trigger.scheduleId}`}
                  </span>
                </li>
              ))}
            </ul>
          </section>

          <section className={styles.section} aria-label={label('最近唤醒与因果链守卫记录', 'Recent wakeup and loop-guard logs')}>
            <h4 className={styles.sectionTitle}>{label('最近唤醒、去重与防自触发记录', 'Recent wakeup, dedupe & loop-guard logs')}</h4>
            {item.recentWakeups.length === 0 ? (
              <p className={styles.meta}>{label('暂无已记录的事件唤醒。', 'No wakeup records observed yet.')}</p>
            ) : (
              <ul className={styles.list}>
                {item.recentWakeups.map(entry => {
                  const badge = wakeupBadge(entry.disposition, label);
                  return (
                    <li key={entry.wakeupId} className={styles.listItem}>
                      <div className={styles.rowBetween}>
                        <span className={styles.itemPrimary}>{entry.eventKey}</span>
                        <DataTableStatus tone={badge.tone}>{badge.text}</DataTableStatus>
                      </div>
                      <span className={styles.meta}>{entry.occurredAt} · {entry.summary}</span>
                      {entry.dispatchKey && <span className={styles.meta}>{label('派发键：', 'Dispatch key: ')}{entry.dispatchKey}</span>}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <div className={styles.actions}>
            {mandate.status === 'active' && (
              <ActionButton
                variant="secondary"
                disabled={Boolean(item.pendingUnknownOperation)}
                label={label('暂停后续唤醒', 'Pause wakeups')}
                onAction={() => onTransition('pause')}
              />
            )}
            {mandate.status === 'paused' && (
              <ActionButton
                variant="primary"
                disabled={Boolean(item.pendingUnknownOperation)}
                label={label('恢复委托', 'Resume mandate')}
                onAction={() => onTransition('resume')}
              />
            )}
            {(mandate.status === 'active' || mandate.status === 'paused') && (
              <ConfirmAction
                label={label('永久撤销委托', 'Revoke mandate')}
                confirmLabel={label('确认撤销', 'Confirm revoke')}
                tone="danger"
                disabled={Boolean(item.pendingUnknownOperation)}
                onConfirm={() => onTransition('revoke')}
              />
            )}
          </div>
        </div>
      )}
    </Drawer>
  );
}
