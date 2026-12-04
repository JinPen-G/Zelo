/** 受信宿主复用同一身份/数据库/订阅/文件/审计实例。业务角色映射只能来自Core成员表，不能冒充平台管理员。 */
import { isCoreVersionSupported, type CoreBinding, type CoreScopeReference, type CoreScopeRequest,
  type CoreTransaction } from "@rental-os/core-contracts";
import type { CoreDeploymentAvailability } from "@rental-os/core-host";
import type { CoreHostSqlClient } from "@rental-os/core-host/mysql";
import { PlatformCoreAccess, type PlatformCoreBusinessAudit, type PlatformCoreTransaction,
  type PlatformCoreUsers, type PlatformCoreTermPolicy } from "@rental-os/platform-core-host";
import { PlatformPrincipalAuthority } from "@rental-os/platform-server/principal";
import { hasEffectivePermission } from "@rental-os/platform-server/permission-match";
import { MemberProfileSchema, type FleetMemberProfile } from "./contracts";
import { FleetIntakeError } from "./errors";
import { createMysqlFleetExecution, MysqlFleetRepository, type FleetMysqlParticipants } from "./mysql";
import type { FleetPermission } from "./ports";
import { canReadQuote, FleetIntakeService } from "./service";
import { assertQuoteDelivery } from "./delivery";
import { FleetFileScopeSchema, type FleetFileScope } from "./file-contracts";
import type { FleetFileAction } from "./file-runtime";
import type { CorePrincipal } from "@rental-os/core-contracts";
import { FLEET_INTAKE_CORE_ID as CORE_ID, FLEET_INTAKE_DATA_READABLE as readable } from "./identity";
import { createFleetIntakeServer } from "./server";
import { MysqlFleetInitialization } from "./lifecycle-mysql";

const roles: Record<FleetPermission, readonly FleetMemberProfile["role"][]> = {
  "plan:read": ["admin", "pm", "sales"], "plan:manage": ["admin", "pm"],
  "quote:read": ["admin", "sales", "approver", "operations", "pm", "assistant", "activation"],
  "quote:write": ["sales"], "quote:review": ["admin", "approver"], "quote:deliver": ["sales"],
  "customer:read": ["admin", "sales"], "customer:manage": ["admin", "sales"],
  "region:manage": ["admin"], "member:manage": ["admin"], "targets:manage": ["admin", "operations"],
  "equipment:read": ["admin", "pm", "assistant"], "equipment:manage": ["admin", "pm"],
  "group:read": ["admin", "assistant"], "group:import": ["admin", "assistant"], "group:reserve": ["assistant"],
  "cid:read": ["admin", "assistant"], "cid:manage": ["admin", "assistant"],
  "intake:read": ["assistant"], "intake:write": ["assistant"],
  "sim:read": ["admin", "activation"], "sim:manage": ["admin", "activation"], "activation:write": ["activation"]
};
const deny = (): never => { throw new FleetIntakeError("denied", "目前帳號沒有此車隊進件操作權限。"); };
function sameBinding(left: CoreBinding, right: CoreBinding): boolean {
  return left.bindingId === right.bindingId && left.revision === right.revision && left.dataVersion === right.dataVersion
    && left.tenantId === right.tenantId && left.coreId === right.coreId && !left.container && !right.container;
}
async function profile<Tx extends PlatformCoreTransaction>(tx: Tx, tenantId: string, memberId: string) {
  const rows = await tx.$queryRaw<Array<{ data: unknown }>>`
    SELECT data FROM core_fleet_intake_members WHERE tenant_id=${tenantId} AND member_id=${memberId} FOR UPDATE`;
  if (rows.length !== 1) return deny();
  const value = MemberProfileSchema.parse(typeof rows[0].data === "string" ? JSON.parse(rows[0].data) : rows[0].data);
  if (value.memberId !== memberId || !value.active) return deny();
  return value;
}

export function createFleetIntakeApplication<Tx extends PlatformCoreTransaction>(input: {
  database: CoreHostSqlClient<Tx>; users: PlatformCoreUsers<Tx>; term: PlatformCoreTermPolicy<Tx>;
  audit: PlatformCoreBusinessAudit<Tx>; deployment: CoreDeploymentAvailability;
  deploymentForTransaction: (tx: Tx) => CoreDeploymentAvailability;
  /** 必须为公共Core绑定工厂原句柄解析器；失效、跨Core/租户句柄不能另开事务或回退。 */
  resolveTransaction: (handle: CoreTransaction, scope: CoreScopeReference) => Tx;
  /** 必须沿底座当前文件主体/所属租户、用途及.docx类型读取，不返回任意地址或吞掉缺文件。 */
  assertTemplateFile: FleetMysqlParticipants<Tx>["assertTemplateFile"];
  readQuoteFile: FleetMysqlParticipants<Tx>["readQuoteFile"];
}) {
  if (typeof input.assertTemplateFile !== "function" || typeof input.deploymentForTransaction !== "function"
    || typeof input.resolveTransaction !== "function" || typeof input.readQuoteFile !== "function")
    throw new Error("fleet_intake_host_participant_unavailable");
  const principals = new PlatformPrincipalAuthority<Tx>(input.users);
  const access = new PlatformCoreAccess<Tx>(input.term, input.deployment, input.deploymentForTransaction);
  const participants: FleetMysqlParticipants<Tx> = {
    async authorize(tx, request) {
      if (!Object.hasOwn(roles, request.permission) || !["business", "original_receipt"].includes(request.purpose)
        || request.purpose === "original_receipt" && request.mutation) return deny();
      const lease = await principals.lock(tx, request.principal, request.principal.tenantId);
      let firstBinding: CoreBinding | undefined, firstProfile: FleetMemberProfile | undefined;
      const current = async () => {
        const user = await lease.revalidate();
        if (user.isSaasAdmin || !user.isActive || user.mustChangePassword || !hasEffectivePermission(user.permissions, `${CORE_ID}:${request.permission}`)) return deny();
        if (request.purpose === "business") {
          await access.requireMember(tx, user, CORE_ID);
          await access.requireBusinessAdmission(tx, CORE_ID);
        }
        const binding = await access.binding(tx, { tenantId: user.tenantId, coreId: CORE_ID });
        if (!binding || binding.container || !isCoreVersionSupported(binding.dataVersion, readable)
          || firstBinding && !sameBinding(firstBinding, binding)) return deny();
        const member = await profile(tx, user.tenantId, user.id);
        if (!roles[request.permission].includes(member.role) || firstProfile && JSON.stringify(firstProfile) !== JSON.stringify(member)) return deny();
        if (request.permission === "targets:manage" && member.role === "operations" && !member.canViewAllQuotes) return deny();
        firstBinding ??= binding; firstProfile ??= member;
        const finalUser = await lease.revalidate();
        if (finalUser.isSaasAdmin || !hasEffectivePermission(finalUser.permissions, `${CORE_ID}:${request.permission}`)) return deny();
        return { tenantId: finalUser.tenantId, profile: member,
          actor: { memberId: finalUser.id, name: finalUser.displayName, role: member.role, phone: finalUser.phone ?? "", email: member.email } };
      };
      const authorized = await current();
      return { ...authorized, revalidate: async () => { await current(); },
        requireNewBusiness: async () => {
          if (!request.mutation || request.purpose !== "business") return deny();
          await current();
          await access.requireNewBusiness(tx, authorized.tenantId);
          await current();
        } };
    },
    async assertMember(tx, tenantId, memberId) {
      const principal = principals.current();
      if (principal.tenantId !== tenantId) return deny();
      const lease = await principals.lock(tx, principal, tenantId, memberId);
      const user = await input.users.findUserById(memberId, tx);
      if (!user || user.tenantId !== tenantId || user.isSaasAdmin || !user.isActive) return deny();
      await access.requireMember(tx, user, CORE_ID);
      await lease.revalidate();
      return { id: user.id, name: user.displayName, phone: user.phone ?? "" };
    },
    async reviewerAllowed(tx, tenantId, memberId) {
      const current = principals.current();
      if (current.tenantId !== tenantId) return false;
      try {
        const lease = await principals.lock(tx, current, tenantId, memberId);
        const user = await input.users.findUserById(memberId, tx);
        if (!user || user.tenantId !== tenantId || user.isSaasAdmin || !user.isActive || user.mustChangePassword
          || !hasEffectivePermission(user.permissions, `${CORE_ID}:quote:review`)) return false;
        const reviewer = await profile(tx, tenantId, memberId);
        if (reviewer.role !== "approver") return false;
        await access.requireMember(tx, user, CORE_ID);
        await access.requireBusinessAdmission(tx, CORE_ID);
        await lease.revalidate();
        return true;
      } catch (error) {
        if (error instanceof FleetIntakeError && error.code === "denied" || error instanceof Error && error.name === "ForbiddenException") return false;
        throw error;
      }
    },
    assertTemplateFile: input.assertTemplateFile,
    readQuoteFile: input.readQuoteFile,
    audit: (tx, tenantId, receipt) => input.audit.recordCoreBusinessReceipt(tx, {
      tenantId, userId: receipt.actorId, coreId: CORE_ID, targetType: `${CORE_ID}.${receipt.result.kind}`,
      targetId: receipt.result.kind === "plan" ? receipt.result.code
        : receipt.result.kind === "targets" ? `${receipt.result.year}:${receipt.result.salesId}`
        : receipt.result.kind === "group_import" ? receipt.operationId
        : receipt.result.kind === "cid_import" ? receipt.operationId
        : receipt.result.kind === "cid" ? receipt.result.cid
        : receipt.result.kind === "sim" ? receipt.result.simNumber
        : receipt.result.kind === "blank_import" || receipt.result.kind === "blank_bind" || receipt.result.kind === "carrier_snapshot"
          ? receipt.operationId
        : "number" in receipt.result ? receipt.result.number : receipt.result.id,
      operationId: receipt.operationId, revision: "revision" in receipt.result ? receipt.result.revision : 1,
      fingerprint: receipt.fingerprint, state: receipt.result.kind === "quote" ? receipt.result.status : "recorded"
    })
  };
  const execution = createMysqlFleetExecution(input.database, participants);
  const authorizeFile = async (tx: Tx, principal: CorePrincipal, target: FleetFileScope, action: FleetFileAction, fileId?: string) => {
    const scope = FleetFileScopeSchema.parse(target);
    if (!["upload", "receipt", "download"].includes(action)) return deny();
    const permission = scope.kind === "template" ? action === "download" ? "plan:read" : "plan:manage"
      : action === "download" ? "quote:read" : "quote:deliver";
    const lease = await participants.authorize(tx, { principal, permission, mutation: action === "upload", purpose: "business" });
    const repository = new MysqlFleetRepository(tx, principal.tenantId, participants);
    // 文件激活与案件推进使用同一租户业务锁，冻结版本不能与并发状态变化交错。
    if (action === "upload") await repository.lock();
    let first: string | undefined;
    const current = async () => {
      await lease.revalidate();
      if (scope.kind === "template") {
        const plan = await repository.plan(scope.id);
        if (action === "download" && !["admin", "pm"].includes(lease.actor.role)
          && (!plan?.contractTemplateFileId || plan.contractTemplateFileId !== fileId)) return deny();
        const fingerprint = JSON.stringify(plan);
        if (first !== undefined && first !== fingerprint) return deny(); first = fingerprint;
        return 0;
      }
      const quote = await repository.quote(scope.id);
      if (!quote || !canReadQuote(quote, lease)) return deny();
      if (action === "upload") assertQuoteDelivery(lease.actor, quote, scope.kind);
      else if (action === "receipt" && quote.salesId !== lease.actor.memberId) return deny();
      const fingerprint = JSON.stringify(quote);
      if (first !== undefined && first !== fingerprint) return deny(); first = fingerprint;
      return quote.version;
    };
    const version = await current();
    return { version, revalidate: async () => { await current(); await lease.revalidate(); } };
  };
  const withBinding = <T>(request: CoreScopeRequest, work: (tx: Tx, binding: CoreBinding | undefined) => Promise<T>) =>
    input.database.$transaction(async tx => {
      if (request.scope.coreId !== CORE_ID || request.scope.container || request.scope.tenantId !== request.principal.tenantId
        || request.principal.audience !== "operator") return deny();
      const lease = await principals.lock(tx, request.principal, request.scope.tenantId);
      const current = async () => {
        const user = await lease.revalidate();
        if (user.isSaasAdmin || !user.isActive || user.mustChangePassword) return deny();
        await access.requireMember(tx, user, CORE_ID);
        await access.requireBusinessAdmission(tx, CORE_ID);
        const binding = await access.binding(tx, request.scope);
        if (binding && (binding.container || !isCoreVersionSupported(binding.dataVersion, readable))) return deny();
        await lease.revalidate();
        return binding;
      };
      const binding = await current(), result = await work(tx, binding), final = await current();
      if (binding ? !final || !sameBinding(binding, final) : final !== undefined) return deny();
      return result;
    }, { isolationLevel: "ReadCommitted", timeout: 5000 });
  return { service: new FleetIntakeService(execution), principals, authorizeFile,
    server: createFleetIntakeServer({
      resolveAuthorizedBinding: request => withBinding(request, async (_tx, binding) => binding),
      readConfiguration: binding => withBinding({ principal: principals.current(), scope: { tenantId: binding.tenantId, coreId: CORE_ID } },
        async (tx, current) => {
          if (!current || !sameBinding(current, binding)) return deny();
          return new MysqlFleetInitialization(tx, binding.tenantId).configuration();
        }),
      initializationRepository: (handle, scope) => new MysqlFleetInitialization(input.resolveTransaction(handle, scope), scope.tenantId)
    }) };
}
