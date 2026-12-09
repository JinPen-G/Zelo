/** Shared presentation of original goals, plans and evidence. It neither reads
 * business data nor grants authority; optional locators belong to the host and
 * are revalidated by original readers. Source lifetimes belong to the
 * selected reader. No Core names, tool registry or business state machine. */
import { useRef } from 'react';
import type { AiStepStatusDraft } from '@rental-os/platform-contracts/ai-task';
import { aiTaskOriginalGoalSpec, type AiTaskPlanObservationDraft,
  type AiTaskPlanStepObservationDraft } from '@rental-os/platform-contracts/ai-task-plan';
import { aiPlanGraphOrder, type AiGoalPlanDraft, type AiGoalSpecDraft } from '@rental-os/platform-contracts/ai-goal-plan';
import { isAiTaskGoalVerification, type AiTaskGoalVerificationDraft, type AiGoalCriterionVerificationDraft }
  from '@rental-os/platform-contracts/ai-goal-verification';
import { useLocale } from '../app/locale';
import { ActionButton } from '../components/ui';
import styles from './AgentTaskPlan.module.css';

type RegisteredStep = AiTaskPlanStepObservationDraft & {
  registration: Extract<AiTaskPlanStepObservationDraft['registration'], { state: 'observed' }>;
};
export type AgentTaskPlanResultReference = {
  task: Readonly<AiTaskPlanObservationDraft['task']>;
  runId: string; runRevision: number; planHash: string; step: RegisteredStep;
  evidence?: Exclude<NonNullable<AiGoalCriterionVerificationDraft['evidence']>, { kind: 'original_input_core_receipt' }>;
};
export interface AgentTaskPlanResultActions {
  canOpen(reference: AgentTaskPlanResultReference): boolean;
  open(reference: AgentTaskPlanResultReference, origin: Element | null): Promise<void>;
}

/** Only a registered step supplies a locator. Model titles, URLs and an input
 * receipt without a Runner Step cannot manufacture one. */
export function agentTaskPlanStepReference(observation: AiTaskPlanObservationDraft, runId: string,
  registrationRef: string, evidence?: AgentTaskPlanResultReference['evidence']): AgentTaskPlanResultReference | null {
  const run = observation.runs.find(item => item.runId === runId);
  if (!run || observation.status !== 'observed' || run.plan.state !== 'observed') return null;
  const step = run.plan.steps.find(item => item.registrationRef === registrationRef);
  if (!step || step.registration.state !== 'observed') return null;
  if (evidence && (evidence.runId !== runId || evidence.stepId !== step.registration.stepId
    || evidence.kind === 'source_revalidated_result' && evidence.resultId !== step.registration.resultId)) return null;
  return { task: observation.task, runId, runRevision: run.revision, planHash: run.plan.planHash,
    step: { ...step, registration: step.registration }, ...(evidence ? { evidence } : {}) };
}

export function AgentTaskPlanResultLink({ reference, actions, label }: { reference: AgentTaskPlanResultReference | null;
  actions?: AgentTaskPlanResultActions; label(zh: string, en: string): string }) {
  const clicked = useRef<{ reference: AgentTaskPlanResultReference; actions: AgentTaskPlanResultActions; origin: Element } | null>(null);
  if (!reference || !actions?.canOpen(reference)) return null;
  return <ActionButton variant="secondary" label={label('查看原成果', 'View original result')}
    pendingLabel={label('正在定位', 'Locating')} successLabel={label('已定位', 'Located')}
    onClickCapture={event => { clicked.current = { reference: structuredClone(reference), actions, origin: event.currentTarget }; }} onAction={async () => {
      const request = clicked.current; clicked.current = null;
      if (!request?.origin.isConnected || !request.actions.canOpen(request.reference)) throw Error('AI_SCOPE_CHANGED');
      await request.actions.open(request.reference, request.origin);
    }} />;
}

/** React text only, never HTML/URL. Keep the original bounded source intact. */
export const agentObservationText = (value: string, limit: number) => Array.from(value).slice(0, limit).join('')
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/gu, '');

/** Expected criteria are separate from achieved evidence. This reader does not
 * turn a completed Step or model answer into a goal verification receipt. */
export function AgentGoalCriteriaSummary({ goal, observation, verification, label, resultActions }: { goal: AiGoalSpecDraft; observation: AiTaskPlanObservationDraft;
  verification: AiTaskGoalVerificationDraft | null;
  label(zh: string, en: string): string; resultActions?: AgentTaskPlanResultActions }) {
  const criterionResults = new Map(verification?.criteria.map(item => [item.criterionId, item]) ?? []);
  return <section className={styles.section} aria-label={label('当前任务交付条件', 'Current task deliverable criteria')}>
    {observation.goal.state === 'not_recorded' && <p className={styles.help}>{goal.objective.kind === 'human_goal'
      ? label('原目标正文尚未读取，不能从计划推断。', 'The original goal body was not read; it cannot be inferred from the plan.')
      : label('目标绑定原业务请求，完成条件与原业务依据分别核对。', 'The goal is bound to the original business request; criteria and business evidence are checked separately.')}</p>}
    <div className={styles.section}>
      <h4>{label('完成条件', 'Completion criteria')}</h4>
      {goal.criteriaState === 'requires_clarification'
        ? <p className={styles.help}>{label('本次交付结果仍待明确，当前不能判定目标完成。', 'The intended deliverable needs clarification; the goal cannot be marked complete.')}</p>
        : <ul className={styles.criteria}>{goal.completionCriteria.map(criterion => {
          const result = criterionResults.get(criterion.id);
          return <li key={criterion.id}>
          {agentObservationText(criterion.title, 512)}{' · '}{verification?.state === 'observed'
            ? label(...criterionLabels[result?.state ?? 'unavailable'])
            : label('等待原证据核验', 'Awaiting original evidence verification')}
          {result?.evidence && <CriterionEvidence evidence={result.evidence} label={label}
            observation={observation} resultActions={resultActions} />}
        </li>; })}</ul>}
    </div>
  </section>;
}

/** The selected Run graph is historical evidence, independent of the root goal
 * and its current verification. An unpublished successor never hides either. */
export function AgentGoalPlanSummary({ value, observation, label, resultActions }: { value: AiGoalPlanDraft; observation: AiTaskPlanObservationDraft;
  label(zh: string, en: string): string; resultActions?: AgentTaskPlanResultActions }) {
  const { graph } = value, order = aiPlanGraphOrder(graph) ?? [];
  const nodes = new Map(graph.nodes.map(node => [node.id, node]));
  const steps = new Map(observation.runs.flatMap(run => run.plan.state === 'observed'
    ? run.plan.steps.map(step => [`${run.runId}\0${step.registrationRef}`, step] as const) : []));
  return <section className={styles.section} aria-label={label('所选运行计划', 'Selected run plan')}>
    <p className={styles.help}>{label(`计划版本 ${graph.planRevision}`, `Plan revision ${graph.planRevision}`)}
      {' · '}{agentObservationText(graph.reason.text, 512)}</p>
    <ol className={styles.steps}>{order.map((id, index) => {
      const node = nodes.get(id)!;
      const step = steps.get(`${node.binding.runId}\0${node.binding.registrationRef}`);
      return <li key={id}><span className={styles.help}>{index + 1}</span><div>
        <p>{agentObservationText(node.title, 512)}{node.disposition === 'retained' && <> · {label('保留原步骤', 'Original step retained')}</>}</p>
        <p className={styles.help}>{!step || step.registration.state === 'not_registered' ? label('尚未核实登记状态', 'Registration state unverified')
          : step.registration.status === 'unknown' || step.registration.effect === 'possible' ? label('原结果待核对', 'Original result needs reconciliation')
            : label(...agentTaskStepLabels[step.registration.status])}</p>
        {node.dependsOn.length > 0 && <p className={styles.help}>{label('前置', 'Dependencies')} · {node.dependsOn.map(parent => agentObservationText(nodes.get(parent)?.title ?? '', 512)).join('、')}</p>}
        {node.approval === 'original_proposal_required' && <p className={styles.help}>{label('须经原审批，不代表已批准。', 'Original approval is required; this does not attest approval.')}</p>}
        <AgentTaskPlanResultLink reference={agentTaskPlanStepReference(observation, node.binding.runId, node.binding.registrationRef)}
          actions={resultActions} label={label} />
      </div></li>;
    })}</ol>
  </section>;
}

function CriterionEvidence({ evidence, label, observation, resultActions }: { evidence: NonNullable<AiGoalCriterionVerificationDraft['evidence']>;
  label(zh: string, en: string): string; observation?: AiTaskPlanObservationDraft; resultActions?: AgentTaskPlanResultActions }) {
  const run = evidence.kind !== 'original_input_core_receipt' ? observation?.runs.find(item => item.runId === evidence.runId) : undefined;
  const step = evidence.kind !== 'original_input_core_receipt' && run?.plan.state === 'observed'
    ? run.plan.steps.find(item => item.registration.state === 'observed' && item.registration.stepId === evidence.stepId) : undefined;
  const reference = observation && run && step && evidence.kind !== 'original_input_core_receipt'
    ? agentTaskPlanStepReference(observation, run.runId, step.registrationRef, evidence) : null;
  return <><p className={styles.help}>{evidence.kind === 'source_revalidated_result'
    ? <>{label('原结果', 'Original result')} · {agentObservationText(evidence.resultId, 191)}</>
    : <>{label('原业务对象', 'Original business object')} · {agentObservationText(evidence.resource.resourceId, 191)}</>}
  </p><AgentTaskPlanResultLink reference={reference} actions={resultActions} label={label} /></>;
}

/** Both the plan and results panes consume the same server observation. */
export function AgentGoalVerificationSummary({ report, includeCriteria = false }: { report: AiTaskGoalVerificationDraft;
  includeCriteria?: boolean }) {
  const { locale } = useLocale(), label = (zh: string, en: string) => locale === 'en-US' ? en : zh;
  if (!isAiTaskGoalVerification(report, report?.plans?.task?.taskId)) return <p className={styles.help} role="status">
    {label('交付条件暂不可核实，请重新读取。', 'Deliverable criteria are unavailable. Read them again.')}</p>;
  const goal = aiTaskOriginalGoalSpec(report.plans);
  const definitions = new Map(goal?.completionCriteria.map(item => [item.id, item]));
  return <section aria-label={label('交付条件核验', 'Deliverable verification')}>
    <p className={styles.help} role="status">{label(...verificationLabels[report.state])}
      {report.state === 'observed' && <> · {report.satisfied
        ? label('已记录的交付条件已核实。', 'Recorded deliverable criteria are verified.')
        : label('仍有交付条件待核实。', 'Some deliverable criteria still need verification.')}</>}
    </p>
    {includeCriteria && report.state === 'observed' && <ul className={styles.criteria}>{report.criteria.map(item => <li key={item.criterionId}>
      {agentObservationText(definitions.get(item.criterionId)?.title ?? '', 512)}{' · '}{label(...criterionLabels[item.state])}
      {item.evidence && <CriterionEvidence evidence={item.evidence} label={label} />}
    </li>)}</ul>}
  </section>;
}
const verificationLabels: Record<AiTaskGoalVerificationDraft['state'], [string, string]> = {
  observed: ['交付条件核验', 'Deliverable verification'], not_recorded: ['原任务未记录交付条件。', 'No deliverable criteria were recorded.'],
  requires_clarification: ['交付条件仍待明确，当前不能判定完成。', 'Deliverable criteria need clarification before completion can be assessed.'],
  plan_not_published: ['当前计划尚未发布，未核验交付。', 'The current plan is unpublished; delivery was not verified.'],
  material_erased: ['原目标或计划正文已清理，未核验交付。', 'The original goal or plan body was erased; delivery was not verified.'],
  limit_exceeded: ['超出原计划读取范围，未核验局部结果。', 'The plan read window was exceeded; partial results were not verified.'],
};
const criterionLabels: Record<AiGoalCriterionVerificationDraft['state'], [string, string]> = {
  verified: ['原证据已核实', 'Original evidence verified'], pending: ['等待原结果', 'Awaiting original result'],
  stale: ['依据已变化，须重新核对', 'Source changed; revalidation required'], unknown: ['原结果待核对', 'Original outcome uncertain'],
  failed: ['原步骤未完成此条件', 'The original step did not meet this criterion'], unavailable: ['当前无法核实', 'Currently unverifiable'],
};

export const agentTaskStepLabels: Record<AiStepStatusDraft, [string, string]> = {
  pending: ['已登记，等待推进', 'Registered, awaiting progress'], running: ['正在推进', 'In progress'],
  succeeded: ['步骤已结束，业务仍须原收据', 'Step finished; business requires its original receipt'],
  failed: ['步骤失败', 'Step failed'], cancelled: ['步骤已取消', 'Step cancelled'], unknown: ['原结果待核对', 'Original result needs reconciliation'],
};
