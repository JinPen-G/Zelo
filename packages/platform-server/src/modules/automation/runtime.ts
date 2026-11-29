/** 静态宿主的一次性自动化装配。复用原数据库/会话/诊断与动作参加者，不读取env、不创建第二身份或执行器。 */
import { ForbiddenException } from "@nestjs/common";
import { registerCoreEvents, type CoreEventRegistry, type CoreEventEnvelope } from "@rental-os/core-contracts/events";
import { registerCoreAutomationActions, AutomationRuleDefinitionSchema, type CoreAutomationRegistry,
  type CoreAutomationActionParticipant, type AutomationRuleDefinition, type AutomationActor,
  type AutomationObservationPurpose } from "@rental-os/core-contracts/automation";
import type { SystemUserRow } from "@rental-os/platform-contracts";
import type { PlatformDiagnosticRecorder } from "../../diagnostics/recorder";
import { hasEffectivePermission } from "../../permission-match";
import type { PlatformPrincipalAuthority } from "../platform/platform-principal.authority";
import { PlatformAutomationManagementAuthority, withAutomationDelegate,
  type AutomationIdentityTransaction, type AutomationIdentityReader } from "./authority";
import { AutomationEventHandoff, type AutomationEventCommitAuthority, type AutomationOutboundHandoff, type AutomationEventRetention } from "./events";
import { AutomationEngine } from "./engine";
import { AutomationQueue } from "./queue";
import { AutomationRulesApplication, type AutomationRuleAccess } from "./rules";
import { AutomationObservations } from "./observations";
import { AutomationScheduler } from "./scheduler";
import { AutomationWorker } from "./worker";
import { AutomationControls } from "./controls";
import { parseAutomationJson, readAutomationExecution, readAutomationVersion, type AutomationDatabase } from "./store";

/** 当前Core开通/成员/对象/字段由原宿主权威复核；目录声明仅供结构校验。 */
export interface AutomationCoreParticipants<Tx extends AutomationIdentityTransaction> {
  events: CoreEventRegistry;
  actions: CoreAutomationRegistry;
  sources: readonly { coreId: string; authority: AutomationEventCommitAuthority<Tx> }[];
  participants: readonly CoreAutomationActionParticipant<Tx>[];
  assertDefinition(transaction: Tx, user: SystemUserRow, definition: AutomationRuleDefinition): Promise<void>;
  eventFields(transaction: Tx, actor: AutomationActor, event: CoreEventEnvelope, purpose: AutomationObservationPurpose): Promise<readonly string[]>;
  /** 已派发观察按当前原结果读权/委托人/对象字段ACL和可读数据版本；不隐含要求仍可执行新动作。 */
  assertExecution(transaction: Tx, user: SystemUserRow, executionId: string, purpose: AutomationObservationPurpose): Promise<void>;
}
export function createPlatformAutomation<Tx extends AutomationIdentityTransaction>(options: {
  database: AutomationDatabase<Tx>; identities: AutomationIdentityReader<Tx>; principals: PlatformPrincipalAuthority<Tx>;
  cores?: AutomationCoreParticipants<Tx>; diagnostics?: PlatformDiagnosticRecorder;
  outbound?: readonly AutomationOutboundHandoff<Tx>[];
  eventRetention?: readonly AutomationEventRetention<Tx>[];
  worker?: { enabled: boolean; intervalMs: number; onError(code: "automation_worker_unavailable"): void };
}) {
  const cores = options.cores, events = cores?.events ?? registerCoreEvents([]), actions = cores?.actions ?? registerCoreAutomationActions([]);
  const authorities = new Map<string, AutomationEventCommitAuthority<Tx>>();
  for (const source of cores?.sources ?? []) {
    if (authorities.has(source.coreId) || !events.entries.some(event => event.coreId === source.coreId))
      throw new Error("automation_source_registration_invalid");
    authorities.set(source.coreId, source.authority);
  }
  const management = new PlatformAutomationManagementAuthority(options.principals);
  const eventFields = async (transaction: Tx, actor: AutomationActor, event: CoreEventEnvelope,
    purpose: AutomationObservationPurpose = "business") => {
    if (!cores) throw new ForbiddenException("当前宿主未提供事件对象权威");
    return cores.eventFields(transaction, actor, event, purpose);
  };
  const assertDefinition: AutomationRuleAccess<Tx>["assertDefinition"] = async (transaction, user, definition) => {
    const event = definition.trigger.kind === "event" ? events.resolve(definition.trigger.coreId, definition.trigger.type, definition.trigger.version) : null;
    const action = definition.action.kind === "core" ? actions.resolve(definition.action.coreId, definition.action.id, definition.action.version) : null;
    if (definition.trigger.kind === "event" && !event || definition.action.kind === "core" && !action
      || [...(event?.permissionCodes ?? []), ...(action?.permissionCodes ?? [])].some(code => !hasEffectivePermission(user.permissions, code)))
      throw new ForbiddenException("当前事件/动作目录或权限不可用");
    if (event || action) {
      if (!cores) throw new ForbiddenException("当前宿主未装配所选Core自动化权威");
      await cores.assertDefinition(transaction, user, definition);
    }
  };
  const access: AutomationRuleAccess<Tx> = { assertDefinition, async assertExecution(transaction, user, id) {
    const execution = await readAutomationExecution(transaction, user.tenantId, id);
    if (!execution) throw new ForbiddenException("当前执行不可见");
    const version = await readAutomationVersion(transaction, user.tenantId, execution.ruleId, execution.ruleVersion);
    const definition = AutomationRuleDefinitionSchema.parse(parseAutomationJson(version.definition));
    const purpose = execution.dispatchedAt ? "original_receipt" : "business";
    // 原结果投影不返回规则正文；重新发布/新请求仍走assertDefinition的当前业务与字段权限。
    if (purpose === "business") await assertDefinition(transaction, user, definition);
    if (definition.trigger.kind === "event" || definition.action.kind === "core") {
      if (!cores) throw new ForbiddenException("当前宿主未提供原结果权威");
      await cores.assertExecution(transaction, user, id, purpose);
    }
    else if (version.delegateUserId !== user.id) throw new ForbiddenException("站内通知执行仅当前原委托人可见");
  } };
  const queue = new AutomationQueue(options.database);
  const handoff = new AutomationEventHandoff(events, authorities,
    (transaction, event, version, state) => queue.materializeEvent(transaction, event, version, state), options.diagnostics, options.outbound);
  const engine = new AutomationEngine(queue, events, actions, cores?.participants ?? [], {
    withDelegate: (transaction, actor, work) => withAutomationDelegate(transaction, options.identities, actor, work), eventFields
  }, options.diagnostics);
  const rules = new AutomationRulesApplication(options.database, management, events, actions, access);
  const scheduler = new AutomationScheduler(queue);
  const worker = new AutomationWorker(engine, scheduler, options.worker ?? { enabled: false, intervalMs: 5000, onError: () => undefined });
  const observations = new AutomationObservations(options.database, management,
    { event: (transaction, user, event) => eventFields(transaction, { tenantId: user.tenantId, userId: user.id, audience: "operator" }, event) }, access);
  const controls = new AutomationControls(options.database, management, queue, engine, scheduler, worker, access, eventFields, options.eventRetention);
  return { handoff, queue, engine, rules, scheduler, worker, observations, controls,
    async catalog() {
      return options.database.$transaction(transaction => management.withCurrent(transaction, async user => ({
        events: events.entries.filter(event => event.permissionCodes.every(code => hasEffectivePermission(user.permissions, code))),
        actions: actions.entries.filter(action => action.permissionCodes.every(code => hasEffectivePermission(user.permissions, code))),
        notification: { channel: "IN_APP", recipient: "delegate" }, worker: worker.state
      })));
    } };
}
export type PlatformAutomationRuntime<Tx extends AutomationIdentityTransaction = AutomationIdentityTransaction> = ReturnType<typeof createPlatformAutomation<Tx>>;
