/** 工单单动作的显式准备与执行装配，复用原Runner及持久资源账。
 * 人工等待不持有租约；unknown只观察原任务，不重放准备/执行或生成新Run。
 */
import { randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import { TicketsAiRunCommandSchema } from "@rental-os/example-tickets-core/ai-http";
import { createPersistentAiTaskRunner, snapshotAiTaskRunnerClaimLease,
  type AiTaskRunnerLease, type AiTaskPreparationTicket, type AiTaskRunnerOverheadTicket } from "@rental-os/platform-server/ai-runtime";
import { createPublicAiTaskMeasuredRunnerPorts } from "@rental-os/ai-native-server/task-measured-effects";
import type { AiTaskExecutionScopeSource } from "@rental-os/ai-native-server/task-resource-ledger";
import { createPublicAiTaskTransitions, createPublicAiTaskRunnerOutcomePort } from "@rental-os/ai-native-server/task-transitions";
import { createPublicAiTaskSteps, createPublicAiTaskRunnerStepPorts, type AiStepTransitionAuthority,
  type AiTaskRunnerRepositoryCommandFactory } from "@rental-os/ai-native-server/task-steps";
import type { createPublicAiTaskPersistence } from "@rental-os/ai-native-server/task-persistence";
import type { AiTaskTransactionBoundary } from "@rental-os/ai-native-server/task-transactions";
import { createTicketsStartExecutor, createTicketsStartSource } from "./tickets-start.mjs";
import { TicketsAiAuthority, TicketsAiSceneError, TicketsAiUnknownError, TICKETS_AI_TRANSACTION, type TicketsBoundAuthority } from "./tickets-authority.mjs";
import type { createTicketsAiApprovals } from "./tickets-approval.mjs";
import { createTicketsAiPlans, ticketsAiStep, ticketsAiAdmitsTool } from "./tickets-plan.mjs";
import { TICKETS_START_TOOL } from "./tickets-start.mjs";

type Tx = Prisma.TransactionClient;
export { TicketsAiRunCommandSchema } from "@rental-os/example-tickets-core/ai-http";
const unavailable = () => new TicketsAiSceneError("original_evidence_unavailable");
const conflict = () => new TicketsAiSceneError("basis_changed", "TICKETS_AI_BASIS_CHANGED");
const leaseInput = ({ runId, holderId, revision, fencingToken }: AiTaskRunnerLease) => ({ runId, holderId, revision, fencingToken });

export function createTicketsAiRunner(input: { database: PrismaClient; scene: TicketsAiAuthority;
  bound: TicketsBoundAuthority; tasks: ReturnType<typeof createPublicAiTaskPersistence>;
  transactions: AiTaskTransactionBoundary<Tx>; approvals: ReturnType<typeof createTicketsAiApprovals>;
  /** 本Core的真实Step/原收据证据；不能用客户端outcome或恒真回调替代。 */
  transition: AiStepTransitionAuthority;
  /** 宿主显式启用的有限阶段诊断；不传对象定位、输入或权限内容。 */
  diagnostic?(event: unknown): void }) {
  const { database: db, scene, bound, transactions, approvals } = input;
  let reports = 32;
  const report = (value: object) => { if (!input.diagnostic || reports-- < 1) return;
    try { input.diagnostic({ event: "tickets-ai-runner", ...value }); } catch {} };
  const observePort = async <T,>(stage: "effect" | "metadata" | "resource_record", phase: string,
    invoke: () => Promise<T>, details?: () => object): Promise<T> => {
    const at = performance.now(); let state = 'returned', code: string | undefined;
    try { return await invoke(); }
    catch (error) {
      state = 'failed';
      const value = error && typeof error === 'object' && 'code' in error ? error.code : undefined;
      if (typeof value === 'string' && /^[A-Z][A-Z0-9_]{0,63}$/.test(value)) code = value;
      throw error;
    } finally { report({ stage, phase, state, elapsedMs: Math.ceil(performance.now() - at),
      ...(details?.()), ...(code ? { code } : {}) }); }
  };
  const observeEffect = <T,>(phase: string, signal: AbortSignal, invoke: () => Promise<T>) =>
    observePort("effect", phase, invoke, () => ({ signalAborted: signal.aborted }));
  const once = <T,>(work: () => Promise<T>) => transactions.withAiTaskTransactionAuthority(bound.transaction, work);
  const plans = createTicketsAiPlans({ database: db, scene, bound, transactions });
  const executor = createTicketsStartExecutor({ database: db, transactions, authority: bound.transaction,
    source: createTicketsStartSource({ database: db, bound, clock: scene.clock }), approvals: approvals.approvals, tickets: scene.tickets });
  const observedExecutor: typeof executor = !input.diagnostic ? executor : { async resolve(code, version) {
    const tool = await executor.resolve(code, version);
    return tool && { ...tool, execute: (command, signal) => observeEffect('business', signal, () => tool.execute(command, signal)) };
  } };
  const scopes: AiTaskExecutionScopeSource = { resolve(taskId, lease, purpose, native) {
    if (native) return bound.resourceScopes.resolve(taskId, lease, purpose, native);
    // 原根观察会反复解析身份；把这一轮只读观察交给同一正式授权Native。
    // 它不领取Run或写资源；原resourceScopes仍按purpose逐次核当前操作权、来源和租约。
    // 数据在事务进入和退出时完整复核，不复用跨事务结果，也不在已有Native内另等连接。
    return once(() => db.$transaction(tx => transactions.withAiTaskTransaction(tx,
      { kind: "task_control", taskId, ...(purpose === "recovery_time" ? { operation: "claim_recovery_run" as const } : {}) },
      () => bound.resourceScopes.resolve(taskId, lease, purpose, tx)), TICKETS_AI_TRANSACTION));
  } };
  const effectAuthority = bound.measuredEffects(db, transactions, TICKETS_AI_TRANSACTION);
  const measured = createPublicAiTaskMeasuredRunnerPorts({ db, scopes, transactions,
    planAuthority: plans.authority, actions: effectAuthority.actions, execution: effectAuthority.execution,
    tools: observedExecutor, toolCatalog: { async resolve(code, version) { return ticketsAiAdmitsTool(code, version) ? { modelCall: false } : null; } }, wall: scene.clock,
    nativeEffectReads: { authority: effectAuthority.authority, tools: [{ code: TICKETS_START_TOOL.code, version: TICKETS_START_TOOL.version }] },
    ...(input.diagnostic ? { effectDiagnostic: event => report({ stage: 'effect_read', ...event }) } : {}),
    ...(input.diagnostic ? { diagnostic: event => report({ stage: 'run_time', ...event }) } : {}) });
  const releaseRun: typeof measured.tasks.releaseRun = !input.diagnostic ? measured.tasks.releaseRun : async value => {
    const at = performance.now(); let state = 'failed';
    try { const receipt = await measured.tasks.releaseRun(value); state = 'returned'; return receipt; }
    finally { report({ stage: 'release', state, elapsedMs: Math.ceil(performance.now() - at) }); }
  };
  // 原metadata仓储在同一Native前后重读read_metadata；退出后不保留授权结果。
  // 仅本显式宿主选择该读口，Run领取/释放、业务及资源账仍用原写事务。
  let remaining: number | undefined;
  const readMetadata = (taskId: string) => once(() => db.$transaction(
    tx => measured.tasks.readMetadata(taskId, tx), { isolationLevel: "Serializable", maxWait: 2500, timeout: 5000 }));
  const runnerTasks = { ...measured.tasks, releaseRun,
    readMetadata: !input.diagnostic ? readMetadata : (taskId: string) => {
      // The last meter sample can precede other work. Report it as an
      // observation, not as the metadata port's enforced wait limit.
      const lastRemainingMs = remaining;
      return observePort("metadata", "read", () => readMetadata(taskId),
        () => lastRemainingMs === undefined ? {} : { lastRemainingMs });
    } };
  const steps = createPublicAiTaskSteps({ db, transactions, registration: plans.registration, transition: input.transition,
    replay: { resolve: (command, tx) => tx ? bound.readActionOn(tx, command.taskId, "read_step_terminal")
      : bound.actions.resolve(command.taskId, "read_step_terminal") }, delivery: bound.actions, admitsTool: ticketsAiAdmitsTool, clock: scene.clock });
  const commands: AiTaskRunnerRepositoryCommandFactory = {
    async register(plan, lease) {
      if (!ticketsAiAdmitsTool(plan.toolCode, plan.toolVersion) || plan.operation !== "idempotent") throw unavailable();
      return { taskId: lease.taskId, registrationRef: plan.registrationRef,
        expectedTaskRevision: (await runnerTasks.readMetadata(lease.taskId)).revision, lease: leaseInput(lease) };
    },
    transition(kind, step, lease, resultRef) {
      if (kind === "pause" || !ticketsAiAdmitsTool(step.plan.toolCode, step.plan.toolVersion) || kind !== "start" && !resultRef) throw unavailable();
      return { taskId: lease.taskId, stepId: step.registered.stepId, expectedTaskRevision: step.registered.taskRevision,
        expectedStepRevision: step.registered.stepRevision, evidenceId: kind === "start" ? `start-${step.registered.stepId}` : resultRef!,
        reason: kind === "start" ? "start" : kind === "unknown" ? "result_unknown"
          : step.registered.existingStatus === "unknown" ? "reconciled_committed" : "result_observed", lease: leaseInput(lease) };
    }
  };
  const ports = createPublicAiTaskRunnerStepPorts(steps, { tasks: runnerTasks, commands });
  const outcome = createPublicAiTaskRunnerOutcomePort(createPublicAiTaskTransitions({ db, transactions, authority: bound, clock: scene.clock,
    ...(input.diagnostic ? { diagnostic: value => report({ stage: "transition", ...value }) } : {}) }), runnerTasks, { observeMetadata: true });
  let outcomeObservation: { at: number; state: "in_flight" | "returned" | "failed"; limitMs: number } | undefined;
  const taskOutcome = !input.diagnostic ? outcome : { ...outcome, async commit(value: Parameters<typeof outcome.commit>[0]) {
    // Observe the exact last remainder returned to finishMs. This does not call
    // remaining again, alter its clock, or wait/cancel/retry the original commit.
    const sample = { at: performance.now(), state: "in_flight" as const,
      limitMs: Math.min(5000, remaining === undefined ? 5000 : Math.floor(remaining)) };
    outcomeObservation = sample;
    try { const result = await outcome.commit(value); outcomeObservation = { ...sample, state: "returned" }; return result; }
    catch (error) { outcomeObservation = { ...sample, state: "failed" }; throw error; }
    finally { report({ stage: "outcome", state: outcomeObservation.state,
      elapsedMs: Math.ceil(performance.now() - sample.at), limitMs: sample.limitMs }); }
  } };
  const resources = !input.diagnostic ? measured.resources : new Proxy(measured.resources, { get(target, key) {
    if (key === "overhead" && target.overhead?.remaining) return { ...target.overhead, remaining: (...args: Parameters<NonNullable<typeof target.overhead.remaining>>) => {
      const value = target.overhead!.remaining!(...args); remaining = value; return value;
    } };
    if (key === "record") return (...args: Parameters<typeof target.record>) =>
      observePort("resource_record", args[3] ? "reconcile" : "record", () => target.record(...args));
    const value = Reflect.get(target, key); return typeof value === "function" ? value.bind(target) : value;
  } });
  // "capture" below measures the whole effects.execute port (step/registry and
  // repository capture); effect_read.capture_enter marks the actual repository
  // entry. Preserve the original effect wait and its signal. Interrupted capture may
  // leave no measurable tool interval; the later remaining() failure alone does
  // not identify whether the business callback ran or which port first failed.
  const effects = !input.diagnostic ? measured.effects : new Proxy(measured.effects, { get(target, key) {
    if (key === 'execute') return (...args: Parameters<typeof target.execute>) =>
      observeEffect('capture', args[1], () => target.execute(...args));
    if (key === 'readInterrupted') return (...args: Parameters<typeof target.readInterrupted>) =>
      observeEffect('original_receipt', args[1], () => target.readInterrupted(...args));
    const value = Reflect.get(target, key); return typeof value === 'function' ? value.bind(target) : value;
  } });
  const runner = createPersistentAiTaskRunner({ ...ports, plan: measured.plans, effects, resources, taskOutcome });

  async function original(value: unknown) {
    const command = TicketsAiRunCommandSchema.parse(value), context = await bound.actions.resolve(command.taskId, "read_step_terminal");
    const task = await scene.task(db, context, command.taskId), source = await scene.source(db, task.who, task.row.inputRef!);
    const run = await db.aiRun.findFirst({ where: { id: command.runId, taskId: command.taskId, scopeId: task.who.scopeId,
      sequence: 1, actorKind: "USER", actorId: task.who.actorId } });
    if (!run || run.id !== command.runId || run.taskId !== task.row.id || run.scopeId !== task.who.scopeId
      || run.actorKind !== "USER" || run.actorId !== task.who.actorId || run.sequence !== 1 || run.inputReceiptId || run.resourceOriginRunId
      || source.row.contentHash !== task.row.inputHash || task.row.revision !== command.expectedRevision) throw conflict();
    scene.active();
    return { command, task: task.row, source, run };
  }
  const claim = (value: Awaited<ReturnType<typeof original>>) => ({ taskId: value.command.taskId, runId: value.command.runId,
    holderId: `tickets:${randomUUID()}`, expectedTaskRevision: value.task.revision, expectedRunRevision: value.run.revision,
    expectedFencingToken: value.run.fencingToken.toFixed(0), leaseMs: 120000 });

  return Object.freeze({
    /** 只接纳从未取得租约的原Run。中途不明须先读原准备/Task/提案，不能重复这一写入入口。 */
    async prepare(value: unknown) {
      const before = await original(value);
      if (before.task.status !== "QUEUED" || before.run.status !== "QUEUED" || before.run.fencingToken.toFixed(0) !== "0"
        || before.run.leaseOwnerId !== null || before.run.leaseExpiresAt !== null) throw new TicketsAiUnknownError();
      const definition = await plans.definition(before.task.id, before.run.id), request = claim(before);
      return once(async () => {
        let lease: AiTaskRunnerLease;
        try { lease = snapshotAiTaskRunnerClaimLease(request, await measured.tasks.claimRun(request)); }
        catch (error) { throw new TicketsAiUnknownError("claim", error); }
        let preparation: AiTaskPreparationTicket | undefined, overhead: AiTaskRunnerOverheadTicket | undefined;
        const resources = measured.resources.preparation!, time = measured.resources.overhead!;
        let preparationMeasured = false, overheadMeasured = false;
        let phase: ConstructorParameters<typeof TicketsAiUnknownError>[0] = "start";
        let phaseStarted = performance.now(), preparationStarted: number | undefined;
        const enter = (next: NonNullable<typeof phase>) => { const at = performance.now();
          report({ stage: "preparation_phase", phase, elapsedMs: at - phaseStarted }); phase = next; phaseStarted = at;
          if (next === "preparation") preparationStarted = phaseStarted; };
        try {
          const started = await outcome.start!({ taskId: before.task.id, taskRevision: before.task.revision, lease });
          lease = started.lease;
          enter("preparation");
          preparation = await resources.begin(lease, definition, 15000, scene.signal);
          if (preparation.prepared || !preparation.remainingMs || preparation.remainingMs < 1) throw new TicketsAiUnknownError();
          enter("plan");
          const { bindingHash: _hash, ...plan } = definition;
          await measured.plans.savePlan({ ...plan, taskRevision: started.taskRevision }, lease,
            (tx, scopeId) => plans.publishInput(tx, scopeId, before.task.id, before.run.id));
          scene.active();
          // 原计量工厂原子交接准备与登记区间，不能把数据库等待留成免费的间隙。
          enter("handoff");
          overhead = await resources.handoff!(preparation, lease, false, false);
          preparationMeasured = true;
          const within = () => { scene.active(); if (time.remaining!(overhead!, lease) < 1) throw new TicketsAiUnknownError(); };
          within();
          enter("registration");
          const registered = await ports.steps.register(ticketsAiStep(before.source.row.id), lease);
          if (registered.replayed || registered.runRevision !== lease.revision + 1 || registered.existingStatus !== "pending") throw new TicketsAiUnknownError();
          lease = { ...lease, revision: registered.runRevision };
          within();
          enter("proposal");
          const result = await approvals.prepare(before.task.id);
          within();
          enter("release");
          const revision = (await runnerTasks.readMetadata(before.task.id)).revision;
          const released = await releaseRun({ taskId: lease.taskId, runId: lease.runId, holderId: lease.holderId,
            expectedTaskRevision: revision, expectedRunRevision: lease.revision, expectedFencingToken: lease.fencingToken });
          enter("settlement");
          await time.completeAfterRelease!(overhead, lease, released);
          overheadMeasured = true;
          bound.assertCurrent(); scene.active(); return result;
        } catch (error) {
          const at = performance.now(), timing = { phaseMs: Math.ceil(at - phaseStarted),
            ...(preparationStarted === undefined ? {} : { preparationMs: Math.ceil(at - preparationStarted) }) };
          // 只处理本进程已取得的原计量ticket；不猜提交是否成功、不换lease、不自动释放未知工作。
          if (preparation && !preparationMeasured) await resources.abandon(preparation, lease).catch(() => undefined);
          if (overhead && !overheadMeasured) await time.abandon(overhead, lease).catch(() => undefined);
          throw new TicketsAiUnknownError(phase, error, timing);
        }
      });
    },
    async execute(value: unknown) {
      const before = await original(value), decision = await approvals.read(before.task.id);
      if (before.task.status !== "RUNNING" || before.run.status !== "RUNNING" || decision.status !== "CONFIRMED"
        || decision.decision?.decision !== "approved") throw conflict();
      // 正式continuePending核原PENDING/NONE及原计量。已RUNNING/UNKNOWN步骤不会再次执行。
      try { return await once(() => runner.continuePending(claim(before), scene.signal)); }
      catch (error) {
        if (outcomeObservation) report({ stage: "runner_failure", outcomeState: outcomeObservation.state,
          elapsedMs: Math.ceil(performance.now() - outcomeObservation.at), limitMs: outcomeObservation.limitMs });
        throw error;
      }
    },
    async observeInterrupted(value: unknown) {
      const before = await original(value);
      if (!["RUNNING", "WAITING_EXTERNAL"].includes(before.task.status)) throw conflict();
      return once(() => runner.run({ ...claim(before), recovery: true }, scene.signal));
    }
  });
}
