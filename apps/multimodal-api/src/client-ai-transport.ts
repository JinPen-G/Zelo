/** 货主查运的原请求和 Task 创建，沿原客户会话、订阅、Core 合同与同一 Native。 */
import { randomUUID } from "node:crypto";
import { sqltag as sql } from "@prisma/client/runtime/library";
import { z } from "zod";
import type { AiExecutionContext } from "@rental-os/platform-contracts/ai-gateway";
import { requestFingerprint } from "@rental-os/platform-contracts/request-fingerprint";
import type { SecretBox, SubscriptionService } from "@rental-os/platform-server";
import type { PlatformClientAuthService } from "@rental-os/platform-server/client-auth";
import { AiTaskRepositoryError } from "@rental-os/ai-native-server/task-errors";
import { aiTaskAccessFromContext, createAiBodyStorageDatabase } from "@rental-os/ai-native-server/runtime/public-rental-adapter-ports";
import { createPublicClientTaskAuthority, type PublicAccountTaskAuthority } from "@rental-os/ai-native-server/public-tenant-task-authority";
import { createPublicAiTaskPersistence, type AiTaskRepositoryOperation } from "@rental-os/ai-native-server/task-persistence";
import { createAiTaskTransactionBoundary } from "@rental-os/ai-native-server/task-transactions";
import { CUSTOMER_TRANSPORT_TASK_SCENE as scene, CustomerTransportTrackInput, prepareCustomerTransportOriginalRequest,
  readCustomerTransportTaskPublication } from "@rental-os/multimodal-core/agent-transport-progress";
import type { composeMultimodalApplication } from "./assembly";

const id = z.string().uuid();
export const TransportTaskPrepare = z.object({ operationId: id, input: CustomerTransportTrackInput }).strict();
export const TransportTaskPreparationReceipt = z.object({ operationId: id }).strict();
export const TransportTaskCreation = z.object({ inputRef: id }).strict();
const permission = "multimodal:orders:self", feature = "ai.native.use";
const txOptions = { isolationLevel: "Serializable", maxWait: 2500, timeout: 5000 } as const;
const readRetention = 30 * 86400000;
const workActions: readonly AiTaskRepositoryOperation[] = ["claim_run", "transition_task"];
const readActions: readonly AiTaskRepositoryOperation[] = ["read_metadata", "read_step_terminal", "release_run"];
const operations = [...workActions, ...readActions];
const denied = () => new AiTaskRepositoryError("AI_ACCESS_DENIED");
const unavailable = () => new AiTaskRepositoryError("AI_RESOURCE_UNAVAILABLE");
const changed = () => new AiTaskRepositoryError("AI_REVISION_CONFLICT");
export class TransportTaskOutcomeUnknown extends Error {
  readonly code = "AI_RESULT_UNKNOWN";
  constructor() { super("AI_RESULT_UNKNOWN"); }
}

type Tx = Parameters<PublicAccountTaskAuthority["principalOn"]>[0];
type Assembly = ReturnType<typeof composeMultimodalApplication>;
type AuthorityInput = Parameters<typeof createPublicClientTaskAuthority>[0];
export type SelectedTransportTaskDatabase = Parameters<typeof createPublicAiTaskPersistence>[0]["db"]
  & AuthorityInput["db"] & Pick<Tx, "aiTaskOriginalRequest" | "aiTaskPlanPolicy" | "aiStep">;
type ActionReader = Parameters<AuthorityInput["assertTaskAction"]>[0];
type CreationInput = z.infer<typeof TransportTaskCreation>;
type PreparationInput = z.infer<typeof TransportTaskPrepare>;
const creationKey = (inputRef: string) => `transport-t05:${inputRef}`;

export function createCustomerTransportTaskRequests(input: {
  database: SelectedTransportTaskDatabase;
  clientAiData: NonNullable<Assembly["clientAiData"]>;
  core: Pick<Assembly["multimodal"], "clientPrincipals" | "authorizeCustomerTransportIn">;
  auth: PlatformClientAuthService;
  secrets: Pick<SecretBox, "encrypt" | "decrypt">;
  subscriptions: Pick<SubscriptionService, "lockCategoryCommercialContextInMysqlTransaction">;
  clock?: () => Date;
}) {
  const db = createAiBodyStorageDatabase(input.database, input.secrets), transactions = createAiTaskTransactionBoundary<Tx>();
  const clock = input.clock ?? (() => new Date());
  const inTx = <T>(tx: Tx | undefined, work: (native: Tx) => Promise<T>) => tx ? work(tx) : db.$transaction(work, txOptions);
  const assertAvailable: AuthorityInput["assertDataAvailable"] = reader => reader === db
    ? inTx(undefined, tx => input.clientAiData.assertAvailableIn(tx)) : input.clientAiData.assertAvailableIn(reader);

  async function bind(request: { headers: { authorization?: unknown } }, signal: AbortSignal) {
    function current(context: AiExecutionContext) {
      if (context.audience !== "client" || context.scope.kind !== "tenant" || context.actor.kind !== "user" || !("access" in context)
        || !context.access.permissions.includes(permission)) throw denied();
      return { tenantId: context.scope.tenantId, userId: context.actor.userId };
    }
    async function owner(tx: Tx, context: AiExecutionContext) {
      const subject = current(context), access = aiTaskAccessFromContext(context, "transport-t05-owner", clock());
      const row = await tx.aiScope.findUnique({ where: { scopeKey: access.scope.scopeKey } });
      if (!row || !id.safeParse(row.id).success
        || Object.entries(access.scope).some(([key, expected]) => row[key as keyof typeof row] !== expected)) throw unavailable();
      return { subject, binding: access.bindingKey, fields: { scopeId: row.id, audience: "CLIENT" as const,
        ownerKind: "USER" as const, ownerId: subject.userId, sceneCode: scene.code, sceneVersion: scene.version } };
    }
    type Owner = Awaited<ReturnType<typeof owner>>;
    async function entitlement(tx: Tx, who: Owner) {
      if (!await tx.subscriptionFeatureCatalog.findUnique({ where: { code: feature }, select: { code: true } })) throw denied();
      const state = await input.subscriptions.lockCategoryCommercialContextInMysqlTransaction(who.subject.tenantId, tx, [feature], clock);
      const matching = state.entitlements.filter(row => row.code === feature);
      if (!state.newBusinessAllowed || !["active", "expiring"].includes(state.serviceStatus)
        || matching.length !== 1 || !matching[0].available || matching[0].categories.length) throw denied();
    }
    async function source(tx: Tx, who: Owner, locator: { id: string } | { requestKey: string }) {
      const row = await tx.aiTaskOriginalRequest.findFirst({ where: { ...who.fields, ...locator } });
      if (!row) return null;
      if (Object.entries({ ...who.fields, ...locator }).some(([key, expected]) => row[key as keyof typeof row] !== expected)
        || row.status !== "STORED" || row.erasedAt || row.authorizationBindingHash !== who.binding
        || !id.safeParse(row.id).success || row.revision !== 1) throw denied();
      const frozen = prepareCustomerTransportOriginalRequest(row, row.payload);
      if (frozen.contentHash !== row.contentHash || row.contractVersion !== frozen.contractVersion) throw unavailable();
      const order = await input.core.authorizeCustomerTransportIn(tx, who.subject, frozen.payload.orderId);
      if (!order || order.orderId !== frozen.payload.orderId) throw denied();
      return { row, frozen, order };
    }
    async function requiredSource(tx: Tx, who: Owner, inputRef: string) {
      const original = await source(tx, who, { id: id.parse(inputRef) });
      if (!original) throw denied();
      return original;
    }
    async function live(tx: Tx, who: Owner, original: Awaited<ReturnType<typeof requiredSource>>) {
      const { row, frozen, order } = original;
      if (row.expiresAt <= clock() || row.creationClosedAt || row.creationCloseKey
        || order.revision !== frozen.payload.query.expectedOrderRevision) throw changed();
      await entitlement(tx, who);
      const policy = await readCustomerTransportTaskPublication(tx, row.scopeId, clock());
      if (policy.policyRevision !== row.policyRevision || policy.policyHash !== row.policyHash) throw changed();
    }
    async function task(tx: Tx, context: AiExecutionContext, taskId: string) {
      const who = await owner(tx, context);
      const row = await tx.aiTask.findFirst({ where: { ...aiTaskAccessFromContext(context, id.parse(taskId), clock()).where, ...who.fields },
        select: { id: true, scopeId: true, inputRef: true, inputRevision: true, inputHash: true, creationKey: true } });
      if (!row || row.id !== taskId || row.scopeId !== who.fields.scopeId || !row.inputRef || row.creationKey !== creationKey(row.inputRef)) throw denied();
      const original = await requiredSource(tx, who, row.inputRef);
      if (row.inputRevision !== original.row.revision || row.inputHash !== original.row.contentHash) throw denied();
      return { who, original };
    }

    const authority = await createPublicClientTaskAuthority({ db, auth: input.auth, principals: input.core.clientPrincipals,
      entryPermission: operation => operations.includes(operation) ? permission : undefined, creationPermission: permission, clock,
      clientPermissions: (_reader, subject, tx) => inTx(tx, async native => {
        await input.core.authorizeCustomerTransportIn(native, subject);
        return [permission];
      }), assertDataAvailable: assertAvailable,
      async assertTaskAction(_reader: ActionReader, context, taskId, operation, tx) {
        if (!operations.includes(operation)) throw denied();
        await inTx(tx, async native => { const checked = await task(native, context, taskId);
          if (workActions.includes(operation)) await live(native, checked.who, checked.original); });
      }, async assertReference(tx, context, reference) {
        if (reference.kind === "creation") {
          if (reference.sceneCode !== scene.code) throw denied();
          const who = await owner(tx, context);
          await live(tx, who, await requiredSource(tx, who, reference.inputRef)); return;
        }
        if (reference.kind === "task" || reference.kind === "task_control") { await task(tx, context, reference.taskId); return; }
        if (reference.kind === "step") {
          const who = await owner(tx, context);
          const step = await tx.aiStep.findFirst({ where: { id: id.parse(reference.stepId), scopeId: who.fields.scopeId }, select: { taskId: true } });
          if (!step) throw denied();
          const checked = await task(tx, context, step.taskId);
          await live(tx, checked.who, checked.original); return;
        }
        throw denied(); // 查运任务没有模型调用或委托身份。
      } }).bind(request, signal);

    const originalGrant = async (sceneCode: string, inputRef: string, native: Tx | undefined, start: boolean) => {
      if (sceneCode !== scene.code) throw denied();
      return inTx(native, async tx => {
        const context = await authority.principalOn(tx), who = await owner(tx, context), original = await requiredSource(tx, who, inputRef);
        if (start) await live(tx, who, original);
        const final = aiTaskAccessFromContext(await authority.principalOn(tx), "transport-t05-owner", clock());
        if (final.bindingKey !== who.binding) throw denied();
        return { context, sceneCode, sceneVersion: scene.version, inputRef: original.row.id,
          inputRevision: original.row.revision, inputHash: original.row.contentHash };
      });
    };
    const tasks = createPublicAiTaskPersistence({ db, actions: authority.actions, transactions, clock,
      creation: {
        async resolve(sceneCode, inputRef, tx) { return { ...await originalGrant(sceneCode, inputRef, tx, true), creationAllowed: true }; },
        async assertCreationOpen(tx, command, grant) {
          if (command.sceneCode !== scene.code || command.creationKey !== creationKey(command.inputRef)) throw denied();
          const rows = await tx.$queryRaw<{ id: string }[]>(sql`SELECT id FROM ai_task_original_requests WHERE scopeId = ${grant.scopeId} AND id = ${command.inputRef} FOR UPDATE`);
          if (rows.length !== 1 || rows[0].id !== command.inputRef) throw denied();
          const who = await owner(tx, grant.context), original = await requiredSource(tx, who, command.inputRef);
          if (who.fields.scopeId !== grant.scopeId || original.row.contentHash !== grant.inputHash || original.row.revision !== grant.inputRevision) throw denied();
          await live(tx, who, original);
        },
        async registerActions(tx, created) {
          const who = await owner(tx, await authority.principalOn(tx)), original = await requiredSource(tx, who, created.inputRef);
          if (created.scopeId !== who.fields.scopeId) throw denied();
          const installed = await tx.aiTaskActionPolicy.createMany({ data: operations.map(operation => ({ scopeId: created.scopeId,
            taskId: created.taskId, operation, revision: 1, requiredPermissions: [permission], expiresAt: workActions.includes(operation)
              ? original.row.expiresAt : new Date(original.row.createdAt.getTime() + readRetention) })) });
          if (installed.count !== operations.length) throw unavailable();
        }
      }, creationReceipt: { resolve: (sceneCode, inputRef) => originalGrant(sceneCode, inputRef, undefined, false) } });

    const receipt = (operationId: string, original: Awaited<ReturnType<typeof requiredSource>> | null) => ({ operationId,
      state: original ? "observed" as const : "not_observed" as const,
      original: original ? { inputRef: original.row.id, orderId: original.frozen.payload.orderId,
        orderRevision: original.frozen.payload.query.expectedOrderRevision, expiresAt: original.row.expiresAt.toISOString() } : null,
      retryable: false as const });
    const observeInput = (operationId: string) => inTx(undefined, async tx => {
      const who = await owner(tx, await authority.principalOn(tx)), original = await source(tx, who, { requestKey: operationId });
      await authority.principalOn(tx);
      return { original, view: receipt(operationId, original) };
    });
    async function prepare(command: PreparationInput) {
      const { operationId, input: payload } = command, expected = requestFingerprint(payload);
      const samePayload = (original: Awaited<ReturnType<typeof requiredSource>>) => {
        if (requestFingerprint(original.frozen.payload) !== expected) throw changed();
      };
      let dispatched = false;
      try {
        return await inTx(undefined, async tx => {
          const who = await owner(tx, await authority.principalOn(tx)), prior = await source(tx, who, { requestKey: operationId });
          if (prior) { samePayload(prior); await authority.principalOn(tx); return receipt(operationId, prior); }
          const order = await input.core.authorizeCustomerTransportIn(tx, who.subject, payload.orderId);
          if (!order || order.revision !== payload.query.expectedOrderRevision) throw changed();
          await entitlement(tx, who);
          const now = clock(), policy = await readCustomerTransportTaskPublication(tx, who.fields.scopeId, now);
          const basis = { ...who.fields, requestKey: operationId, policyRevision: policy.policyRevision, policyHash: policy.policyHash,
            authorizationBindingHash: who.binding };
          const frozen = prepareCustomerTransportOriginalRequest(basis, payload), inputRef = randomUUID();
          dispatched = true;
          await tx.aiTaskOriginalRequest.create({ data: { ...basis, id: inputRef, revision: 1, payload: frozen.payload,
            contentHash: frozen.contentHash, contractVersion: frozen.contractVersion, createdAt: now,
            expiresAt: new Date(Math.min(policy.expiresAt.getTime(), now.getTime() + readRetention)) } });
          const saved = await requiredSource(tx, who, inputRef);
          samePayload(saved); await live(tx, who, saved); await authority.principalOn(tx);
          return receipt(operationId, saved);
        });
      } catch (error) {
        if (!dispatched) throw error;
        const observed = await observeInput(operationId).catch(() => null);
        if (!observed?.original) throw new TransportTaskOutcomeUnknown();
        samePayload(observed.original); return observed.view;
      }
    }

    async function creation(command: CreationInput, start: boolean) {
      const locator = { inputRef: command.inputRef, sceneCode: scene.code, creationKey: creationKey(command.inputRef) };
      const project = async (observation: Awaited<ReturnType<typeof tasks.readCreation>>) => {
        const saved = observation.task;
        if (saved) await authority.actions.resolve(saved.taskId, "read_metadata");
        authority.assertCurrent();
        return { ...observation, task: saved && { taskId: saved.taskId, runId: saved.runId,
          revision: saved.revision, status: saved.status } };
      };
      const before = await tasks.readCreation(locator);
      if (!start || before.state !== "not_observed") return project(before);
      try { await tasks.create(authority.transaction, locator); }
      catch (error) {
        if (!(error instanceof AiTaskRepositoryError) || error.code !== "AI_STORAGE_UNAVAILABLE") throw error;
        const observed = await tasks.readCreation(locator).catch(() => null);
        if (observed?.state === "observed") return project(observed).catch(() => { throw new TransportTaskOutcomeUnknown(); });
        throw new TransportTaskOutcomeUnknown();
      }
      const after = await tasks.readCreation(locator).catch(() => null);
      if (after?.state !== "observed") throw new TransportTaskOutcomeUnknown();
      return project(after).catch(() => { throw new TransportTaskOutcomeUnknown(); });
    }

    return Object.freeze({ prepare, observeInput, creation, close: authority.close });
  }

  return Object.freeze({ async consume(action: "prepare" | "preparation" | "create" | "creation", request: { headers: { authorization?: unknown } }, raw: unknown, signal: AbortSignal) {
    const session = await bind(request, signal);
    try {
      if (action === "prepare") return await session.prepare(TransportTaskPrepare.parse(raw));
      if (action === "preparation") return (await session.observeInput(TransportTaskPreparationReceipt.parse(raw).operationId)).view;
      return await session.creation(TransportTaskCreation.parse(raw), action === "create");
    } finally { session.close(); }
  } });
}
