/** Independent EventWakeupBridge (AGW-07.2 / §12.5).
 * Bridges reliable business events and schedules to persistent DelegationMandates
 * WITHOUT touching deterministic `@rental-os/core-contracts/automation`.
 * Enforces: trigger != authority, causalityChain self-trigger loop blocking,
 * (tenantId, mandateId, eventKey) idempotent dedupe with unknown-reconcile lock,
 * bounded coalescing window, and non-blocking slots for human/external waits. */
import { createHash } from 'node:crypto';
import {
  AI_DELEGATION_MANDATE_LIMITS,
  validateAiWakeupTriggerEnvelopeDraft,
  type AiDelegationMandateDraft,
  type AiDelegationTriggerRuleDraft,
  type AiWakeupCausalityEntryDraft,
  type AiWakeupDispatchOutcomeDraft,
  type AiWakeupTriggerEnvelopeDraft
} from '@rental-os/platform-contracts/ai-delegation-mandate';
import type { DelegationMandateService } from './delegation-mandate.service';

export interface WakeupDedupeRecord {
  tenantId: string;
  mandateId: string;
  eventKey: string;
  wakeupId: string;
  dispatchKey: string;
  status: 'dispatched' | 'coalesced' | 'unknown' | 'blocked_self_trigger';
  batchId?: string;
}

export interface PendingCoalesceBatch {
  batchId: string;
  mandateId: string;
  windowEndsAt: string;
  eventKeys: readonly string[];
}

export interface MandateSlotOccupancy {
  /** Strictly actively executing runs (`running` / `claiming`). */
  activeRunningCount: number;
  /** Suspended tasks (`waiting_approval` / `waiting_clarification` / `waiting_external`); NEVER occupy active run slots. */
  waitingHumanOrExternalCount: number;
}

export interface EventWakeupBridgeStore<Tx> {
  withTransaction<T>(work: (tx: Tx) => Promise<T>): Promise<T>;
  listCandidateMandatesIn(tx: Tx, input: {
    tenantId: string;
    trigger: Readonly<AiDelegationTriggerRuleDraft>;
  }): Promise<readonly AiDelegationMandateDraft[]>;
  findWakeupByEventKeyIn(tx: Tx, tenantId: string, mandateId: string, eventKey: string): Promise<WakeupDedupeRecord | null>;
  recordWakeupIn(tx: Tx, record: WakeupDedupeRecord): Promise<void>;
  findOpenCoalesceBatchIn(tx: Tx, tenantId: string, mandateId: string, now: string): Promise<PendingCoalesceBatch | null>;
  appendToCoalesceBatchIn(tx: Tx, input: {
    tenantId: string;
    mandateId: string;
    batchId: string;
    eventKey: string;
  }): Promise<{ coalescedCount: number }>;
  readSlotOccupancyIn(tx: Tx, tenantId: string, mandateId: string): Promise<MandateSlotOccupancy>;
}

export interface EventWakeupRunDispatcher<Tx> {
  dispatchWakeupRunIn(tx: Tx, input: {
    mandate: Readonly<AiDelegationMandateDraft>;
    wakeupId: string;
    dispatchKey: string;
    eventKeys: readonly string[];
    envelope: Readonly<AiWakeupTriggerEnvelopeDraft>;
    nextCausalityChain: readonly AiWakeupCausalityEntryDraft[];
  }): Promise<
    | { status: 'dispatched'; taskId: string; runId: string }
    | { status: 'unknown' }
  >;
}

export interface EventWakeupBridgePorts<Tx> {
  store: EventWakeupBridgeStore<Tx>;
  mandates: DelegationMandateService<Tx>;
  dispatcher: EventWakeupRunDispatcher<Tx>;
  clock(): string;
}

function triggerMatchesRule(trigger: AiDelegationTriggerRuleDraft, rule: AiDelegationTriggerRuleDraft): boolean {
  if (trigger.kind !== rule.kind) return false;
  if (trigger.kind === 'schedule' && rule.kind === 'schedule') {
    return trigger.scheduleId === rule.scheduleId;
  }
  if (trigger.kind === 'domain_event' && rule.kind === 'domain_event') {
    return trigger.coreId === rule.coreId && trigger.eventType === rule.eventType && trigger.eventVersion === rule.eventVersion;
  }
  return false;
}

function deterministicKey(prefix: string, parts: readonly string[]): string {
  return `${prefix}_${createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 32)}`;
}

/** Evaluates incoming reliable events / schedules against matching DelegationMandates. */
export function createAiEventWakeupBridge<Tx>(ports: EventWakeupBridgePorts<Tx>) {
  if (!ports || !ports.store || !ports.mandates || !ports.dispatcher || typeof ports.clock !== 'function') {
    throw new TypeError('Missing required EventWakeupBridge ports');
  }

  async function handleTrigger(rawEnvelope: unknown): Promise<readonly AiWakeupDispatchOutcomeDraft[]> {
    if (!validateAiWakeupTriggerEnvelopeDraft(rawEnvelope)) {
      throw new Error('AI_INVALID_WAKEUP_TRIGGER_ENVELOPE');
    }
    const envelope: AiWakeupTriggerEnvelopeDraft = structuredClone(rawEnvelope);
    const now = ports.clock();

    return ports.store.withTransaction(async tx => {
      const candidates = await ports.store.listCandidateMandatesIn(tx, {
        tenantId: envelope.tenantId,
        trigger: envelope.trigger
      });

      const outcomes: AiWakeupDispatchOutcomeDraft[] = [];
      for (const candidate of candidates) {
        if (candidate.tenantId !== envelope.tenantId
          || !candidate.triggerAllowlist.some(rule => triggerMatchesRule(envelope.trigger, rule))) {
          outcomes.push({
            disposition: 'rejected_unmatched_trigger',
            mandateId: candidate.mandateId,
            eventKey: envelope.eventKey,
            reason: 'Trigger is not declared in mandate allowlist'
          });
          continue;
        }

        // 1. Dedupe & unknown-reconcile guard BEFORE anything else.
        const existing = await ports.store.findWakeupByEventKeyIn(tx, envelope.tenantId, candidate.mandateId, envelope.eventKey);
        if (existing) {
          if (existing.status === 'unknown') {
            outcomes.push({
              disposition: 'reconcile_required',
              mandateId: candidate.mandateId,
              eventKey: envelope.eventKey,
              existingWakeupId: existing.wakeupId,
              existingDispatchKey: existing.dispatchKey,
              retryable: false,
              nextAction: 'reconcile'
            });
          } else if (existing.status === 'blocked_self_trigger') {
            outcomes.push({
              disposition: 'blocked_self_trigger',
              mandateId: candidate.mandateId,
              eventKey: envelope.eventKey,
              loopMandateId: candidate.mandateId
            });
          } else {
            outcomes.push({
              disposition: 'duplicate_ignored',
              mandateId: candidate.mandateId,
              eventKey: envelope.eventKey,
              existingWakeupId: existing.wakeupId,
              existingDispatchKey: existing.dispatchKey
            });
          }
          continue;
        }

        // 2. Causality chain self-trigger loop blocker.
        const loopEntry = envelope.causalityChain.find(entry => entry.mandateId === candidate.mandateId);
        if (loopEntry) {
          const wakeupId = deterministicKey('wkp', [envelope.tenantId, candidate.mandateId, envelope.eventKey]);
          const dispatchKey = deterministicKey('dsp', [envelope.tenantId, candidate.mandateId, envelope.eventKey]);
          await ports.store.recordWakeupIn(tx, {
            tenantId: envelope.tenantId,
            mandateId: candidate.mandateId,
            eventKey: envelope.eventKey,
            wakeupId,
            dispatchKey,
            status: 'blocked_self_trigger'
          });
          outcomes.push({
            disposition: 'blocked_self_trigger',
            mandateId: candidate.mandateId,
            eventKey: envelope.eventKey,
            loopMandateId: candidate.mandateId
          });
          continue;
        }

        // 3. Live authority, validity window, and non-mixed budget verification.
        const auth = await ports.mandates.authorizeMandateDispatchIn(tx, {
          tenantId: envelope.tenantId,
          mandateId: candidate.mandateId,
          now
        });
        if (!auth.allowed) {
          const disposition =
            auth.reason === 'mandate_expired' || auth.reason === 'mandate_not_yet_valid'
              ? 'rejected_mandate_expired'
              : auth.reason === 'mandate_paused' || auth.reason === 'mandate_revoked' || auth.reason === 'mandate_not_found' || auth.reason === 'mandate_invalid'
                ? 'rejected_mandate_inactive'
                : auth.reason === 'budget_calls_exhausted' || auth.reason === 'budget_tokens_exhausted' || auth.reason === 'budget_money_exhausted'
                  ? 'rejected_budget_exhausted'
                  : auth.reason === 'budget_unavailable'
                    ? 'rejected_budget_unavailable'
                    : auth.reason === 'authority_unavailable'
                      ? 'unavailable'
                      : 'rejected_principal_unauthorized';
          outcomes.push({
            disposition,
            mandateId: candidate.mandateId,
            eventKey: envelope.eventKey,
            reason: auth.reason
          });
          continue;
        }
        const liveMandate = auth.mandate;

        // 4. Coalescing window check: fold burst events into open batch without dropping references.
        if (liveMandate.concurrency.coalesceWindowMs > 0) {
          const openBatch = await ports.store.findOpenCoalesceBatchIn(tx, envelope.tenantId, liveMandate.mandateId, now);
          if (openBatch && openBatch.eventKeys.length < liveMandate.concurrency.maxCoalescedEventsPerBatch) {
            const appended = await ports.store.appendToCoalesceBatchIn(tx, {
              tenantId: envelope.tenantId,
              mandateId: liveMandate.mandateId,
              batchId: openBatch.batchId,
              eventKey: envelope.eventKey
            });
            const wakeupId = deterministicKey('wkp', [envelope.tenantId, liveMandate.mandateId, envelope.eventKey]);
            const dispatchKey = deterministicKey('dsp', [envelope.tenantId, liveMandate.mandateId, openBatch.batchId]);
            await ports.store.recordWakeupIn(tx, {
              tenantId: envelope.tenantId,
              mandateId: liveMandate.mandateId,
              eventKey: envelope.eventKey,
              wakeupId,
              dispatchKey,
              status: 'coalesced',
              batchId: openBatch.batchId
            });
            outcomes.push({
              disposition: 'coalesced',
              mandateId: liveMandate.mandateId,
              batchId: openBatch.batchId,
              eventKey: envelope.eventKey,
              coalescedCount: appended.coalescedCount
            });
            continue;
          }
        }

        // 5. Slot occupancy check: waiting_approval / waiting_external NEVER occupy active running slots.
        const occupancy = await ports.store.readSlotOccupancyIn(tx, envelope.tenantId, liveMandate.mandateId);
        const totalOpen = occupancy.activeRunningCount + occupancy.waitingHumanOrExternalCount;
        if (occupancy.activeRunningCount >= liveMandate.concurrency.maxActiveRuns) {
          outcomes.push({
            disposition: 'rejected_slot_busy',
            mandateId: liveMandate.mandateId,
            eventKey: envelope.eventKey,
            reason: `Active run slots full (${occupancy.activeRunningCount}/${liveMandate.concurrency.maxActiveRuns})`
          });
          continue;
        }
        if (totalOpen >= liveMandate.concurrency.maxTotalPendingTasks) {
          outcomes.push({
            disposition: 'rejected_pending_limit',
            mandateId: liveMandate.mandateId,
            eventKey: envelope.eventKey,
            reason: `Pending task limit reached (${totalOpen}/${liveMandate.concurrency.maxTotalPendingTasks})`
          });
          continue;
        }

        // 6. Deterministic dispatch with propagated causalityChain for downstream writes.
        const wakeupId = deterministicKey('wkp', [envelope.tenantId, liveMandate.mandateId, envelope.eventKey]);
        const dispatchKey = deterministicKey('dsp', [envelope.tenantId, liveMandate.mandateId, envelope.eventKey]);
        const nextCausalityChain: AiWakeupCausalityEntryDraft[] = [
          ...envelope.causalityChain.slice(-(AI_DELEGATION_MANDATE_LIMITS.maxCausalityDepth - 1)),
          { origin: 'mandate_commit', mandateId: liveMandate.mandateId, eventId: envelope.eventKey }
        ];

        const dispatched = await ports.dispatcher.dispatchWakeupRunIn(tx, {
          mandate: liveMandate,
          wakeupId,
          dispatchKey,
          eventKeys: [envelope.eventKey],
          envelope,
          nextCausalityChain
        });

        if (dispatched.status === 'unknown') {
          await ports.store.recordWakeupIn(tx, {
            tenantId: envelope.tenantId,
            mandateId: liveMandate.mandateId,
            eventKey: envelope.eventKey,
            wakeupId,
            dispatchKey,
            status: 'unknown'
          });
          outcomes.push({
            disposition: 'reconcile_required',
            mandateId: liveMandate.mandateId,
            eventKey: envelope.eventKey,
            existingWakeupId: wakeupId,
            existingDispatchKey: dispatchKey,
            retryable: false,
            nextAction: 'reconcile'
          });
          continue;
        }

        await ports.store.recordWakeupIn(tx, {
          tenantId: envelope.tenantId,
          mandateId: liveMandate.mandateId,
          eventKey: envelope.eventKey,
          wakeupId,
          dispatchKey,
          status: 'dispatched'
        });
        outcomes.push({
          disposition: 'dispatched',
          mandateId: liveMandate.mandateId,
          wakeupId,
          dispatchKey,
          taskId: dispatched.taskId,
          runId: dispatched.runId,
          coalescedEventKeys: [envelope.eventKey]
        });
      }

      return outcomes;
    });
  }

  return Object.freeze({ handleTrigger });
}
