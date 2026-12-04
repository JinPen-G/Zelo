/** 维护沿原签名身份或公共持久委托核权；配方管理不授执行权，基础共享不开放维护名单。 */
import { isCoreVersionSupported, MemberCoreAssignmentSchema, type CorePrincipal } from "@rental-os/core-contracts";
import type { AutomationActor, AutomationObservationPurpose } from "@rental-os/core-contracts/automation";
import type { PlatformCoreAccess, PlatformCoreTransaction } from "@rental-os/platform-core-host";
import type { PlatformPrincipalAuthority } from "@rental-os/platform-server/principal";
import type { AutomationIdentityReader } from "@rental-os/platform-server/automation";
import { hasEffectivePermission } from "@rental-os/platform-server/permission-match";
import { PLATFORM_AUTOMATION_PERMISSION } from "@rental-os/platform-contracts/automation";
import { requestFingerprint } from "@rental-os/platform-contracts/request-fingerprint";
import { CRM_CORE_ID, CRM_DATA_READABLE, CrmError } from "./contracts";
import { lockCrmServiceMember } from "./collaboration-services";
import type { CrmMaintenanceInput } from "./maintenance-contracts";
type Action = "read" | "manage" | "publish" | "run" | "date-read" | "date-manage";
export function createCrmMaintenanceAuthority<Tx extends PlatformCoreTransaction>(input: {
  principals: PlatformPrincipalAuthority<Tx>; users: AutomationIdentityReader<Tx>; access: PlatformCoreAccess<Tx>;
}) {
  async function observe(tx: Tx, actor: AutomationActor, action: Action, purpose: AutomationObservationPurpose, definition?: CrmMaintenanceInput) {
    const user = await lockCrmServiceMember(tx, input.users, { tenantId: actor.tenantId, userId: actor.userId });
    const dates = action.startsWith("date-"), scenario = definition?.scenario.kind;
    const contacts = Boolean(definition?.criteria.sinceContactDays || scenario && scenario !== "renewal");
    const explicit = dates ? ["crm:maintenance-date:read", ...(action === "date-manage" ? ["crm:maintenance-date:manage"] : [])]
      : ["crm:maintenance:read", ...(action === "read" ? [] : [`crm:maintenance:${action}`]),
        ...(["publish", "run"].includes(action) ? ["crm:automation:read", "crm:automation:run"] : []),
        ...(action === "publish" ? ["crm:maintenance:run", "crm:automation:publish"] : []),
        ...(contacts ? ["crm:outreach-feedback:read"] : []), ...(scenario === "renewal" ? ["crm:maintenance-date:read"] : [])];
    const effective = ["crm:customer:read", ...(action === "date-manage" ? ["crm:customer:update"] : []),
      ...(contacts ? ["crm:activity:read", "crm:opportunity:read", "crm:contact:read"] : []),
      ...(["opportunity-stalled", "post-win", "dormant"].includes(scenario ?? "") ? ["crm:opportunity:read"] : []),
      ...(scenario === "follow-up-due" ? ["crm:task:read"] : []),
      ...(["publish", "run"].includes(action) ? [PLATFORM_AUTOMATION_PERMISSION, "crm:task:read", "crm:task:create", "crm:task:process"] : [])];
    if (actor.audience !== "operator" || !["own", "all"].includes(user.dataScope)
      || explicit.some(code => !user.permissions.includes(code)) || effective.some(code => !hasEffectivePermission(user.permissions, code)))
      throw new CrmError("denied", "当前账号缺少本人维护配方、原事实或发布执行资格");
    if (purpose === "business") { await input.access.requireMember(tx, user, CRM_CORE_ID); await input.access.requireBusinessAdmission(tx, CRM_CORE_ID); }
    const [row] = await tx.$queryRaw<Array<{ state: string; revision: number | bigint; operationId: string }>>`
      SELECT state,revision,operation_id AS operationId FROM platform_member_core_assignments
      WHERE tenant_id=${actor.tenantId} AND core_id=${CRM_CORE_ID} AND user_id=${actor.userId} FOR UPDATE`;
    const assignment = row && MemberCoreAssignmentSchema.parse({ ...row, revision: Number(row.revision), tenantId: actor.tenantId,
      coreId: CRM_CORE_ID, userId: actor.userId });
    if (!assignment || assignment.state !== "assigned") throw new CrmError("denied", "当前CRM维护成员资格已撤回");
    const binding = await input.access.binding(tx, { tenantId: actor.tenantId, coreId: CRM_CORE_ID });
    if (!binding || binding.container || !isCoreVersionSupported(binding.dataVersion, { ...CRM_DATA_READABLE, minInclusive: "0.8.0" }))
      throw new CrmError("denied", "当前CRM绑定未提供事件与时间维护数据");
    return { user, signature: requestFingerprint([user.id, user.tenantId, user.dataScope, assignment, binding,
      explicit.map(code => [code, user.permissions.includes(code)]), effective.map(code => [code, hasEffectivePermission(user.permissions, code)])]) };
  }
  async function lease(tx: Tx, actor: AutomationActor, action: Action, purpose: AutomationObservationPurpose, definition?: CrmMaintenanceInput) {
    const initial = await observe(tx, actor, action, purpose, definition);
    return { ...initial, revalidate: async () => {
      if ((await observe(tx, actor, action, purpose, definition)).signature !== initial.signature)
        throw new CrmError("denied", "维护释放或提交前的当前身份与字段资格已变化");
    } };
  }
  return {
    async human(tx: Tx, principal: CorePrincipal, action: Exclude<Action, "run">,
      purpose: AutomationObservationPurpose = "business", definition?: CrmMaintenanceInput) {
      if (principal.audience !== "operator") throw new CrmError("denied", "维护仅接受原运营会话");
      const signed = await input.principals.lock(tx, principal, principal.tenantId);
      const current = await lease(tx, { tenantId: principal.tenantId, userId: principal.subjectId, audience: "operator" }, action, purpose, definition);
      return { ...current, revalidate: async () => { await signed.revalidate(); await current.revalidate(); } };
    },
    delegate: (tx: Tx, actor: AutomationActor, purpose: AutomationObservationPurpose, definition?: CrmMaintenanceInput) =>
      lease(tx, actor, purpose === "business" ? "run" : "read", purpose, definition)
  };
}
