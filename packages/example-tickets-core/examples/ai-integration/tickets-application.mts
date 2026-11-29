/** 当前签名请求的工单AI组合：原正文保护、Auth、Task/C05及业务原收据。
 * 缺数据/事务/执行证据就拒绝装配，不创建模型配置、默认发布或后台工作者。
 */
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import type { Prisma, PrismaClient } from "@prisma/client";
import type { PlatformAuthService, PlatformPrincipalAuthority, SecretBox, SubscriptionService } from "@rental-os/platform-server";
import type { PlatformDiagnosticRecorder } from '@rental-os/platform-server/diagnostics';
import { TicketError, type TicketAiRouteState } from "@rental-os/example-tickets-core";
import { TICKETS_AI_TASK_INPUTS } from "@rental-os/example-tickets-core/ai-http";
import { requestFingerprint as hash } from "@rental-os/platform-contracts/request-fingerprint";
import { createAiBodyStorageDatabase } from "@rental-os/ai-native-server/runtime/public-rental-adapter-ports";
import { createPublicTenantTaskAuthority } from "@rental-os/ai-native-server/public-tenant-task-authority";
import { createPublicAiTaskPersistence } from "@rental-os/ai-native-server/task-persistence";
import { createAiTaskTransactionBoundary } from "@rental-os/ai-native-server/task-transactions";
import { createTenantConfigurationTransactions } from "@rental-os/ai-native-server/tenant-configuration-transactions";
import { aiTaskAccessFromContext, createPublicTaskObservation } from "@rental-os/ai-native-server/task-observation";
import { TICKETS_START_TOOL, prepareTicketsStart, type TicketsTransactionHost } from "./tickets-start.mjs";
import { TicketsAiAuthority, TicketsAiSceneError, TicketsAiUnknownError, TICKETS_AI_TRANSACTION,
  ticketsAiCreationKey, ticketsAiEntryPermission, ticketsAiPrincipal, type TicketsBoundAuthority } from "./tickets-authority.mjs";
import { createTicketsAiPublication, TicketsAiPublicationCommandSchema } from "./tickets-publication.mjs";
import { createTicketsAiApprovals } from "./tickets-approval.mjs";
import { createTicketsAiResultReaders } from "./tickets-results.mjs";
import { createTicketsAiRunner } from "./tickets-runner.mjs";
import { createTicketsAiStepEvidence } from "./tickets-evidence.mjs";
import { readTicketsAiDiagnostics } from './tickets-diagnostics.mjs';

type Tx = Prisma.TransactionClient;
const { z } = createRequire(import.meta.url)("zod") as typeof import("zod");
const taskRef = z.object({ taskId: z.string().uuid() }).strict(), sourceRef = z.object({ inputRef: z.string().uuid() }).strict();
const operationRef = TICKETS_AI_TASK_INPUTS.originalInput;
export const TICKETS_AI_INPUTS = {
  ...TICKETS_AI_TASK_INPUTS,
  publication: z.object({}).strict(), publish: TicketsAiPublicationCommandSchema,
  publicationOperation: z.object({ operationId: z.string().uuid() }).strict()
} as const;
export type TicketsAiAction = keyof typeof TICKETS_AI_INPUTS;
export type TicketsAiRequest = { headers: { authorization?: unknown } };

export function createTicketsAiRequests(input: {
  database: PrismaClient; tickets: TicketsTransactionHost; secrets: Pick<SecretBox, "encrypt" | "decrypt">;
  auth: Pick<PlatformAuthService, "resolveAccessContext">; principals: Pick<PlatformPrincipalAuthority<Tx>, "lock">;
  subscriptions: Pick<SubscriptionService, "readCategoryCommercialContext" | "lockCategoryCommercialContext">;
  assertDataAvailable(database: Pick<Tx, "$queryRaw">): Promise<void>;
  clock?: () => Date;
  runnerDiagnostic?: Parameters<typeof createTicketsAiRunner>[0]["diagnostic"];
  recorder?: PlatformDiagnosticRecorder;
}) {
  const db = createAiBodyStorageDatabase(input.database, input.secrets), transactions = createAiTaskTransactionBoundary<Tx>();
  const clock = input.clock ?? (() => new Date());
  const recorder = input.recorder;
  return Object.freeze({ async consume<Action extends TicketsAiAction>(action: Action, request: TicketsAiRequest,
    value: unknown, signal: AbortSignal): Promise<unknown> {
    if (!Object.hasOwn(TICKETS_AI_INPUTS, action)) throw new TicketsAiSceneError("authority_unavailable");
    const command = TICKETS_AI_INPUTS[action].parse(value);
    const scene = new TicketsAiAuthority(db, input.tickets, input.subscriptions, signal, clock);
    const originalAuthority = await createPublicTenantTaskAuthority({ db, auth: input.auth, principals: input.principals,
      creationPermission: "example-tickets:ticket:start", entryPermission: ticketsAiEntryPermission, clock,
      assertDataAvailable: input.assertDataAvailable, assertTaskAction: scene.assertTaskAction.bind(scene), assertReference: scene.assertReference.bind(scene) }).bind(request, signal);
    // Root action observations also use one original Native: the public action
    // checker re-reads identity/policy repeatedly. Separate autocommit schema
    // scans at each read needlessly consume the original preparation interval.
    // No authorization result survives this transaction; every public callback
    // still repeats its complete original check, including delivery callbacks.
    const bound: TicketsBoundAuthority = Object.freeze({ ...originalAuthority, actions: { resolve: (taskId, operation) =>
      transactions.withAiTaskTransactionAuthority(originalAuthority.transaction, () => db.$transaction(tx =>
        transactions.withAiTaskTransaction(tx, { kind: "task_control", taskId },
          () => originalAuthority.actionOn(tx, taskId, operation)), TICKETS_AI_TRANSACTION)),
      readMetadataInTransaction: (taskId: string, tx: Tx) => originalAuthority.actionOn(tx, taskId, "read_metadata") } });
    try {
      const tasks = createPublicAiTaskPersistence({ db, actions: bound.actions, transactions, clock, creation: scene.creation(bound),
        creationReceipt: { async resolve(sceneCode, inputRef) {
          if (sceneCode !== TICKETS_START_TOOL.scene) throw new TicketsAiSceneError("permission_denied");
          return db.$transaction(async tx => {
            const context = await bound.principalOn(tx), who = await scene.owner(tx, context), original = await scene.source(tx, who, inputRef);
            await input.tickets.withTransaction(tx, service => service.get(who.principal, original.binding.original.command.ticketId));
            const after = await scene.owner(tx, await bound.principalOn(tx));
            if (after.binding !== who.binding) throw new TicketsAiSceneError("permission_denied");
            return { context, sceneCode, sceneVersion: TICKETS_START_TOOL.version, inputRef: original.row.id,
              inputRevision: original.row.revision, inputHash: original.row.contentHash };
          }, TICKETS_AI_TRANSACTION);
        } } });
      const publication = createTicketsAiPublication({ database: db, clock, current: bound.identities.resolve,
        configurations: createTenantConfigurationTransactions<Tx>({ principalAuthority: input.principals,
          requiredPermission: "system:params:manage", assertDataAvailable: input.assertDataAvailable }) });
      const approvals = createTicketsAiApprovals({ database: db, scene, bound, transactions });
      const results = createTicketsAiResultReaders({ database: db, scene, bound, tasks });
      // Task 所有权不等于业务对象可见权。观察入口在每次原 action 前后都核当前
      // 工单 ACL；不改变 Runner 的读口，也不把历史已持有的权限作为当前授权。
      const observation = createPublicTaskObservation({ db, clock, actions: { resolve: (taskId, operation) =>
        transactions.withAiTaskTransactionAuthority(bound.transaction, () => db.$transaction(tx =>
          transactions.withAiTaskTransaction(tx, { kind: "task_control", taskId }, async () => {
            const before = await bound.actionOn(tx, taskId, operation), task = await scene.task(tx, before, taskId);
            const source = await scene.source(tx, task.who, task.row.inputRef!);
            if (task.row.inputHash !== source.row.contentHash) throw new TicketsAiSceneError("original_evidence_unavailable");
            await input.tickets.withTransaction(tx, service => service.get(task.who.principal, source.binding.original.command.ticketId),
              { principal: task.who.principal, permission: "read", readOnly: true });
            const after = await bound.actionOn(tx, taskId, operation);
            if (aiTaskAccessFromContext(after, taskId, clock()).bindingKey !== task.who.binding)
              throw new TicketsAiSceneError("permission_denied");
            return after;
          }), TICKETS_AI_TRANSACTION)) },
        list: () => db.$transaction(async tx => {
          const before = await bound.principalOn(tx), principal = ticketsAiPrincipal(before);
          // 空页也必须现场核真实 Core 读权。仅取有界一项并丢弃正文，不能以恒真list authority补缺件。
          await input.tickets.withTransaction(tx, service => service.list(principal, { limit: 1 }),
            { principal, permission: "read", readOnly: true });
          const after = await bound.principalOn(tx);
          if (aiTaskAccessFromContext(after, "tickets-list", clock()).bindingKey !== aiTaskAccessFromContext(before, "tickets-list", clock()).bindingKey)
            throw new TicketsAiSceneError("permission_denied");
          return after;
        }, TICKETS_AI_TRANSACTION), resultKind: code => code === TICKETS_START_TOOL.code ? "confirmation" : undefined });
      const transition = createTicketsAiStepEvidence({ database: db, scene, bound, transactions });
      const run = () => createTicketsAiRunner({ database: db, scene, bound, tasks, transactions, approvals, transition,
        diagnostic: input.runnerDiagnostic });
      const create = async (inputRef: string, write: boolean) => {
        const locator = { inputRef, sceneCode: TICKETS_START_TOOL.scene, creationKey: ticketsAiCreationKey(inputRef) };
        const before = await tasks.readCreation(locator);
        if (!write || before.state !== "not_observed") return before;
        try { await tasks.create(bound.transaction, locator); }
        catch (error) {
          const current = await tasks.readCreation(locator).catch(() => null);
          if (current?.state === "observed") return current;
          if (error instanceof Error && "code" in error && error.code === "AI_ACCESS_DENIED") throw error;
          throw new TicketsAiUnknownError();
        }
        const current = await tasks.readCreation(locator);
        if (current.state !== "observed") throw new TicketsAiUnknownError();
        return current;
      };

      async function status(raw: unknown): Promise<TicketAiRouteState> {
        const selected = TICKETS_AI_INPUTS.status.parse(raw);
        try {
          if (selected.taskId) {
            const original = await results.read({ taskId: selected.taskId });
            if (original.ticketId !== selected.ticketId) throw new TicketsAiSceneError("permission_denied");
            if (original.taskReconciliationRequired) return { state: "reconciliation_required", reason: "original_result_unknown",
              taskId: selected.taskId, operationId: original.operationId, retryable: false };
            const approval = original.step ? await approvals.read(selected.taskId) : null;
            if (approval?.status === "PENDING_CONFIRMATION") return { state: "pending_approval", reason: "original_proposal_pending",
              taskId: selected.taskId, proposalId: approval.proposalId, proposalRevision: approval.proposalRevision };
            if (approval?.status === "CANCELLED") return { state: "denied", reason: "policy_denied" };
          }
          return await db.$transaction(async tx => {
            const context = await bound.principalOn(tx), principal = ticketsAiPrincipal(context);
            // 普通Core与真实start准备都核当前绑定、成员、权限及对象范围。
            // 前置锁和依据观察均只读；随机只读键不会保存。
            await input.tickets.withTransaction(tx, async service => {
              const ticket = await service.get(principal, selected.ticketId);
              await service.prepareStart(principal, { ticketId: ticket.id, operationId: randomUUID(), expectedRevision: ticket.revision });
            }, { principal, permission: "start", readOnly: true });
            await scene.entitlement(tx, principal.tenantId);
            if (!await tx.aiScope.findFirst({ where: aiTaskAccessFromContext(context, "tickets-publication", clock()).scope }))
              return { state: "unpublished", reason: "tool_not_published" };
            const who = await scene.owner(tx, context), policy = await scene.policy(tx, who.scopeId);
            if (selected.taskId) {
              const task = await scene.task(tx, context, selected.taskId), source = await scene.source(tx, task.who, task.row.inputRef!);
              await scene.live(tx, context, source.row.id);
              const budget = await tx.aiTaskExecutionBudget.findUnique({ where: { scopeId_taskId: { scopeId: who.scopeId, taskId: task.row.id } } });
              if (budget && (budget.scopeId !== who.scopeId || budget.taskId !== task.row.id)) throw new TicketsAiSceneError("original_evidence_unavailable");
              if (budget && (budget.consumedSteps + budget.reservedSteps >= budget.maxSteps
                || budget.consumedActiveMs + budget.reservedActiveMs + BigInt(policy.limits.maxStepMs) >= budget.maxActiveMs
                || budget.consumedOutputBytes + budget.reservedOutputBytes >= budget.maxOutputBytes)) return { state: "denied", reason: "limit_reached" };
            }
            if (hash(ticketsAiPrincipal(await bound.principalOn(tx))) !== hash(principal)) throw new TicketsAiSceneError("permission_denied");
            return { state: "available", reason: "current_authorities_verified" };
          }, TICKETS_AI_TRANSACTION);
        } catch (error) {
          if (error instanceof TicketError) return error.code === "denied" || error.code === "not_found"
            ? { state: "denied", reason: "permission_denied" } : { state: "unavailable", reason: "basis_changed" };
          if (error instanceof TicketsAiSceneError) {
            if (error.reason === "tool_not_published" || error.reason === "publication_expired") return { state: "unpublished", reason: error.reason };
            if (["permission_denied", "entitlement_denied", "policy_denied", "core_unavailable", "limit_reached"].includes(error.reason))
              return { state: "denied", reason: error.reason as "permission_denied" | "entitlement_denied" | "policy_denied" | "core_unavailable" | "limit_reached" };
            if (error.reason === "basis_changed" || error.reason === "original_evidence_unavailable") return { state: "unavailable", reason: error.reason };
          }
          if (error instanceof Error && "code" in error && error.code === "AI_ACCESS_DENIED") return { state: "denied", reason: "permission_denied" };
          return { state: "unavailable", reason: "authority_unavailable" };
        }
      }

      async function execute(raw: unknown) {
        const selected = TICKETS_AI_INPUTS.execute.parse(raw), original = await results.read({ taskId: selected.taskId });
        if (original.runId !== selected.runId || original.taskRevision !== selected.expectedRevision)
          throw new TicketsAiSceneError("basis_changed", "TICKETS_AI_BASIS_CHANGED");
        const availability = await status({ ticketId: original.ticketId, taskId: selected.taskId });
        // A confirmed cumulative denial is not a new execution interval. Reuse
        // the same current, original-budget observer as the UI before claiming a
        // Run; otherwise a small remainder can become unknown merely admitting
        // work which cannot reserve its full step. This returns no execution or
        // terminal proof. Existing unknown stays on its original result path.
        // An available observation grants nothing: the Runner still rechecks
        // every authority and owns all reservations, clocks and effects.
        if (availability.state === "denied" && availability.reason === "limit_reached")
          return { status: "unavailable" as const, completedSteps: 0, cleanupFailed: 0, nextAction: "manual_handoff" as const };
        return run().execute(selected);
      }

      let result: unknown;
      switch (action) {
        case "status": result = await status(command); break;
        case "taskList": result = await observation.list({ ...TICKETS_AI_INPUTS.taskList.parse(command), sceneCode: TICKETS_START_TOOL.scene }); break;
        case "taskEvents": result = await observation.events(TICKETS_AI_INPUTS.taskEvents.parse(command)); break;
        case "taskDiagnostics":
          if (!recorder) throw new TicketsAiSceneError("authority_unavailable");
          result = await readTicketsAiDiagnostics({ db, scene, bound, transactions, recorder, results }, taskRef.parse(command).taskId); break;
        case "readFacts": result = await db.$transaction(async tx => {
          const before = ticketsAiPrincipal(await bound.principalOn(tx));
          const original = await input.tickets.withTransaction(tx, service => prepareTicketsStart(service, before, command),
            { principal: before, permission: "start", readOnly: true });
          if (hash(ticketsAiPrincipal(await bound.principalOn(tx))) !== hash(before)) throw new TicketsAiSceneError("permission_denied");
          // 只读层不登记输入/Task/批准；后续准备必须重新获取当前原事实，不能回传此结果作权威。
          return { layer: "facts", original, observedAt: clock().toISOString(), persisted: false, executionGranted: false };
        }, TICKETS_AI_TRANSACTION); break;
        case "publication": result = await publication.read(); break;
        case "publish": result = await publication.save(command); break;
        case "publicationOperation": result = await publication.operation(TICKETS_AI_INPUTS.publicationOperation.parse(command).operationId); break;
        case "prepareInput": result = await scene.prepare(bound, command); break;
        case "originalInput": result = await scene.readPreparation(bound, operationRef.parse(command).operationId); break;
        case "createTask": result = await create(sourceRef.parse(command).inputRef, true); break;
        case "originalTask": result = await create(sourceRef.parse(command).inputRef, false); break;
        case "prepareApproval": result = await run().prepare(command); break;
        case "approval": result = await approvals.read(taskRef.parse(command).taskId); break;
        case "decide": result = await approvals.decide(command); break;
        case "execute": result = await execute(command); break;
        case "observeInterrupted": result = await run().observeInterrupted(command); break;
        case "result": result = await results.read(command); break;
      }
      try { bound.assertCurrent(); scene.active(); }
      catch (error) {
        if (["publish", "prepareInput", "createTask", "prepareApproval", "decide", "execute", "observeInterrupted"].includes(action))
          throw new TicketsAiUnknownError();
        throw error;
      }
      return result;
    } finally { bound.close(); }
  } });
}
export type TicketsAiRequests = ReturnType<typeof createTicketsAiRequests>;
