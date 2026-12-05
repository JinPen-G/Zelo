/** 公共管理应用服务：当前原主体→公共事务→仓储→同事务审计。
 * 每次写入和返回前复验当前权限，临时密码只在对应创建/重置响应返回，不记审计。 */
import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException, Optional } from "@nestjs/common";
import type { CreatePlatformTenantRequest, CreatePlatformTenantResult, OrganizationSummary, SaveOrganizationRequest,
  SavePlatformSelfProfileRequest, SaveSystemRoleRequest, SaveSystemUserRequest, SystemSecurityBaselineConfig,
  SystemUserRow, UpdateTenantRequest, UpdateTenantStatusRequest } from "@rental-os/platform-contracts";
import { generateTemporaryPassword, hashPasswordAsync } from "../../common/password";
import { isDeepStrictEqual } from "node:util";
import { getRequestIdentity } from "../../common/request-identity";
import { hasEffectivePermission } from "../../permission-match";
import { PLATFORM_AUTH_DATA_STORE, type PlatformJsonValue } from "./platform-auth-data-store";
import { PlatformManagementRepository } from "./platform-management.repository";
import { PLATFORM_TENANT_SUMMARY_PROJECTION, type LegacyPlatformManagementCompatibility, type PlatformManagementDatabase,
  type PlatformManagementTransaction, type PlatformTenantSummaryProjection } from "./platform-management.store";
import { PlatformPrincipalAuthority } from "./platform-principal.authority";
import { managesPlatformTenants, managesTenant, TENANT_ROLE_READ_PERMISSIONS } from "./platform-permissions";
import { normalizeSecurityBaseline, PLATFORM_SECURITY_TENANT_ID, readPlatformSecurityBaseline, validateSecurityBaseline } from "./platform-security-baseline";
import { COMMERCE_MEMBER_SEATS, type CommerceMemberSeats } from "../commerce/commerce-seats";

interface ManagementRunOptions {
  memberId?: string;
  selfRevocation?: { kind: "user" | "role"; id: string };
}

@Injectable()
export class PlatformManagementService {
  private readonly repository: PlatformManagementRepository;
  private readonly principals: PlatformPrincipalAuthority;
  constructor(@Inject(PLATFORM_AUTH_DATA_STORE) private readonly database: PlatformManagementDatabase,
    @Optional() @Inject(PLATFORM_TENANT_SUMMARY_PROJECTION) private readonly tenantSummaryProjection?: PlatformTenantSummaryProjection,
    @Optional() @Inject(COMMERCE_MEMBER_SEATS) private readonly commerceSeats?: CommerceMemberSeats) {
    this.repository = new PlatformManagementRepository(database, commerceSeats);
    this.principals = new PlatformPrincipalAuthority(this.repository);
  }

  private run<T>(permission: string, saas: boolean, target: string | undefined,
    work: (tx: PlatformManagementTransaction, user: SystemUserRow, beforeSelfRevocation: () => Promise<void>) => Promise<T>, enabling = false,
    authorize?: (user: SystemUserRow) => boolean, options?: ManagementRunOptions) {
    const actor = this.principals.current(), tenantId = target ?? actor.tenantId;
    if (!saas && tenantId !== actor.tenantId) throw new ForbiddenException("公共管理不能跨租户");
    const allowed = authorize ?? ((user: SystemUserRow) => saas ? user.isSaasAdmin === true
      && (user.permissions.includes(permission) || user.permissions.includes("*")) : managesTenant(user, permission));
    return this.database.$transaction(async tx => {
      const lease = await this.principals.lock(tx, actor, tenantId, options?.memberId, enabling);
      if (!allowed(lease.user)) throw new ForbiddenException("缺少当前公共管理权限与租户范围");
      const revalidate = async () => {
        const user = await lease.revalidate();
        if (!allowed(user)) throw new ForbiddenException("公共管理提交前当前权限已变化");
        return user;
      };
      let selfRevocationChecked = false;
      const beforeSelfRevocation = async () => {
        const user = await revalidate();
        const change = options?.selfRevocation;
        const affectsCurrentUser = change?.kind === "user" && change.id === actor.subjectId
          || change?.kind === "role" && user.roleIds.includes(change.id);
        if (!affectsCurrentUser) throw new ForbiddenException("原组合撤权提交点只承接当前主体的受权变更");
        selfRevocationChecked = true;
      };
      const result = await work(tx, lease.user, beforeSelfRevocation);
      // 原组合只在具体自身撤权的写入前调用检查点。行锁保留至提交，预期失权后的返回沿原事务结果。
      if (!selfRevocationChecked) await revalidate();
      return result;
    }, { isolationLevel: "Serializable" }).catch(error => {
      // 数据库唯一键是并发提交的最终约束；明确冲突后由用户重读，不自动重复管理操作。
      if (error && typeof error === "object" && "code" in error && (error.code === "P2002" || error.code === "P2034"))
        throw new ConflictException("公共管理资料已存在或在提交期间变化，请重读后核对");
      throw error;
    });
  }

  private audit(tx: PlatformManagementTransaction, user: SystemUserRow, tenantId: string, action: string,
    targetId: string, metadata: Record<string, string | boolean | number | undefined> = {},
    context: { operator?: string; targetType?: string; detail?: string;
      before?: PlatformJsonValue; after?: PlatformJsonValue; reason?: string } = {}) {
    return tx.operationLog.create({ data: { tenantId, userId: user.id, action,
      detail: { operator: user.id, targetType: "platform", targetId, metadata, ...context } } });
  }

  listOrganizations(tenantId?: string) {
    return this.run("system:user:manage", false, undefined, (tx, user) => this.repository.listOrganizations(tx, tenantId, user),
      false, user => !user.isSaasAdmin && (user.isPlatformAdmin || hasEffectivePermission(user.permissions, "system:user:manage")));
  }

  private canManageOrganizations(user: SystemUserRow) {
    return !user.isSaasAdmin && (user.isPlatformAdmin || hasEffectivePermission(user.permissions, "system:user:manage"))
      && (user.isPlatformAdmin || user.permissions.includes("*") || user.dataScope === "all")
      && getRequestIdentity()?.locationScope?.mode !== "selected";
  }

  private canManageTenantAccess(user: SystemUserRow, permission: string, compatibility?: LegacyPlatformManagementCompatibility) {
    const allowsTenantAccess = compatibility?.allowsTenantAccess;
    // 原兼容条件只收窄公共权限和地点范围，run 在锁内及提交前复用同一授权闭包。
    return managesTenant(user, permission) && getRequestIdentity()?.locationScope?.mode !== "selected"
      && (!allowsTenantAccess || allowsTenantAccess(user, permission));
  }

  saveOrganization(input: SaveOrganizationRequest) {
    const actor = this.principals.current();
    if (input.tenantId !== actor.tenantId) throw new ForbiddenException("不能访问或修改其他租户的数据");
    return this.run("system:user:manage", false, undefined, async (tx, user) => {
      const { organization, created } = await this.repository.saveOrganization(tx, input);
      await this.audit(tx, user, actor.tenantId, created ? "organization.create" : "organization.update", organization.id, {},
        { operator: input.operator ?? "平台管理员", targetType: "organization", detail: `${created ? "创建" : "更新"}组织 ${organization.name}` });
      return organization;
    }, false, user => this.canManageOrganizations(user));
  }

  setOrganizationStatus(id: string, status: OrganizationSummary["status"], operator = "租户管理员") {
    const actor = this.principals.current();
    return this.run("system:user:manage", false, undefined, async (tx, user) => {
      const organization = await this.repository.setOrganizationStatus(tx, id, status, actor.tenantId);
      await this.audit(tx, user, actor.tenantId, "organization.status", id, {}, { operator, targetType: "organization",
        detail: `${status === "enabled" ? "启用" : "停用"}组织 ${organization.name}` });
      return organization;
    }, false, user => this.canManageOrganizations(user));
  }

  readSecurityBaseline() {
    return this.run("system:params:manage", false, undefined, tx => readPlatformSecurityBaseline(tx), false,
      user => hasEffectivePermission(user.permissions, "system:params:manage") || !user.isSaasAdmin && user.isPlatformAdmin);
  }

  saveSecurityBaseline(input: SystemSecurityBaselineConfig) {
    return this.run("system:params:manage", true, PLATFORM_SECURITY_TENANT_ID, async (tx, user) => {
      const security = normalizeSecurityBaseline(input);
      validateSecurityBaseline(security);
      await this.repository.saveSecurityBaseline(tx, security, user.displayName);
      await this.audit(tx, user, PLATFORM_SECURITY_TENANT_ID, "security-baseline.update", "system-security", {},
        { operator: user.displayName, targetType: "security-baseline", detail: "更新登录限流、密码策略、脱敏和二次确认配置。" });
      return security;
    });
  }

  /** 原管理工具的 MVP 检查结果，业务批准和执行仍消费其正式授权与收据。 */
  checkSecondConfirmation(action: string, confirmationCode?: string) {
    return this.run("system:params:manage", false, undefined, async tx => {
      const baseline = await readPlatformSecurityBaseline(tx);
      const required = baseline.secondConfirmation.enabled && baseline.secondConfirmation.actions.includes(action);
      if (required && !confirmationCode?.trim()) throw new BadRequestException("该关键操作需要二次确认码");
      return {
        action,
        required,
        accepted: !required || confirmationCode === "000000",
        message: required && confirmationCode !== "000000"
          ? "MVP 预留二次确认校验，演示确认码为 000000。"
          : "二次确认校验通过。"
      };
    }, false, user => !user.isSaasAdmin && (user.isPlatformAdmin || hasEffectivePermission(user.permissions, "system:params:manage")));
  }

  private async tenantRows(tx: PlatformManagementTransaction, tenantId?: string,
    compatibility?: PlatformTenantSummaryProjection) {
    const tenants = await this.repository.tenants(tx, tenantId);
    if (tenantId && !tenants.length) throw new NotFoundException("租户不存在");
    return compatibility ? compatibility.projectTenants(tx, tenants) : tenants;
  }

  listTenants(compatibility?: LegacyPlatformManagementCompatibility) {
    return this.run("system:tenant:manage", true, undefined,
      tx => this.tenantRows(tx, undefined, compatibility ?? this.tenantSummaryProjection),
      false, user => user.isSaasAdmin === true);
  }

  getTenant(id: string, compatibility?: LegacyPlatformManagementCompatibility) {
    return this.run("system:tenant:manage", true, id,
      async tx => (await this.tenantRows(tx, id, compatibility ?? this.tenantSummaryProjection))[0],
      false, user => user.isSaasAdmin === true);
  }

  private async withPreparedAccountPassword<T>(permission: string, saas: boolean, tenantId: string | undefined,
    work: (tx: PlatformManagementTransaction, user: SystemUserRow, temporaryPassword: string,
      prepared: { passwordHash: string; mustChangePassword: true }) => Promise<T>, authorize?: (user: SystemUserRow) => boolean) {
    const actor = this.principals.current(), identity = getRequestIdentity()!, session = { ...identity.accessSession! },
      workspaceId = identity.workspaceId;
    // 先核当前管理权，释放主体锁后才排队计算；最终写入仍重新核原会话和全部业务约束。
    await this.run(permission, saas, tenantId, async () => undefined, false, authorize);
    const temporaryPassword = generateTemporaryPassword(), passwordHash = await hashPasswordAsync(temporaryPassword);
    const current = this.principals.current(), currentIdentity = getRequestIdentity()!, currentSession = currentIdentity.accessSession!;
    if (current.tenantId !== actor.tenantId || current.subjectId !== actor.subjectId || current.audience !== actor.audience
      || currentSession.sessionId !== session.sessionId || currentSession.expiresAt !== session.expiresAt
      || currentSession.workspaceId !== session.workspaceId || currentIdentity.workspaceId !== workspaceId)
      throw new ForbiddenException("账号密码准备期间原管理会话已变化");
    return this.run(permission, saas, tenantId,
      (tx, user) => work(tx, user, temporaryPassword, { passwordHash, mustChangePassword: true }), false, authorize);
  }

  createTenant(input: CreatePlatformTenantRequest): Promise<CreatePlatformTenantResult> {
    return this.withPreparedAccountPassword("system:tenant:bootstrap", true, undefined, async (tx, user, temporaryPassword, prepared) => {
      const created = await this.repository.createTenant(tx, input, prepared);
      await this.audit(tx, user, created.tenantId, "tenant.created", created.tenantId);
      const tenant = (await this.repository.tenants(tx, created.tenantId))[0];
      const admin = await this.repository.user(tx, created.adminId, created.tenantId);
      return { tenant, admin, temporaryPassword, message: "公共租户已创建；管理员首次登录须改密，业务Core另行授权。" };
    });
  }

  updateTenant(id: string, input: UpdateTenantRequest, saas: boolean, compatibility?: LegacyPlatformManagementCompatibility) {
    return this.run("system:tenant:manage", saas, id, async (tx, user) => {
      const change = await this.repository.updateTenant(tx, id, input);
      await this.audit(tx, user, id, "tenant.update", id, {}, { ...change, operator: user.displayName, targetType: "tenant" });
      return (await this.tenantRows(tx, id, compatibility))[0];
    });
  }

  readTenant() {
    const actor = this.principals.current();
    return this.run("system:tenant:manage", false, actor.tenantId, async tx => (await this.repository.tenants(tx, actor.tenantId))[0]);
  }

  tenantStatus(id: string, input: UpdateTenantStatusRequest, compatibility?: LegacyPlatformManagementCompatibility) {
    return this.run("system:tenant:manage", true, id, async (tx, user) => {
      if (!managesPlatformTenants(user)) throw new ForbiddenException("租户状态需要当前SaaS管理员");
      const change = await this.repository.tenantStatus(tx, id, input, user.displayName);
      await this.audit(tx, user, id, "tenant.status.update", id, { state: input.status },
        { ...change, operator: user.displayName, targetType: "tenant" });
      return (await this.tenantRows(tx, id, compatibility))[0];
    });
  }

  listUsers(tenantId?: string) {
    const actor = this.principals.current();
    return this.run("system:user:manage", false, undefined,
      (tx, user) => this.repository.users(tx, tenantId ?? actor.tenantId, user), false,
      user => !user.isSaasAdmin && (user.isPlatformAdmin || hasEffectivePermission(user.permissions, "system:user:manage")));
  }

  saveUser(input: SaveSystemUserRequest, compatibility?: LegacyPlatformManagementCompatibility) {
    const actor = this.principals.current();
    const tenantId = input.tenantId ?? actor.tenantId;
    const selfChange = Boolean(compatibility && input.id === actor.subjectId);
    if (!compatibility && input.id === actor.subjectId && input.isActive === false)
      throw new BadRequestException("不能通过账号管理停用当前登录账号");
    if (!input.id) return this.withPreparedAccountPassword("system:user:manage", false, tenantId,
      async (tx, user, temporaryPassword, prepared) => {
        const result = await this.repository.saveUser(tx, tenantId, input, user.isPlatformAdmin, compatibility, undefined, prepared);
        await this.audit(tx, user, actor.tenantId, "system.user.saved", result.id, { active: input.isActive });
        return { ...result, temporaryPassword };
      }, user => this.canManageTenantAccess(user, "system:user:manage", compatibility));
    return this.run("system:user:manage", false, tenantId, async (tx, user, beforeSelfRevocation) => {
      if (input.id) await compatibility?.assertUserNotPrivileged(tx, input.id, tenantId, user);
      const result = await this.repository.saveUser(tx, tenantId, input, user.isPlatformAdmin, compatibility,
        selfChange ? beforeSelfRevocation : undefined);
      await this.audit(tx, user, actor.tenantId, "system.user.saved", result.id, { active: input.isActive });
      return result;
    }, false, user => this.canManageTenantAccess(user, "system:user:manage", compatibility), {
      memberId: input.id, selfRevocation: selfChange ? { kind: "user", id: actor.subjectId } : undefined
    });
  }

  userStatus(id: string, active: boolean, requestedTenantId?: string, compatibility?: LegacyPlatformManagementCompatibility) {
    const actor = this.principals.current();
    const tenantId = requestedTenantId ?? actor.tenantId;
    const selfChange = Boolean(compatibility && id === actor.subjectId);
    if (!compatibility && id === actor.subjectId) throw new BadRequestException("不能通过账号管理停用当前登录账号");
    return this.run("system:user:manage", false, tenantId, async (tx, user, beforeSelfRevocation) => {
      const target = await this.repository.user(tx, id, tenantId);
      if (target.isPlatformAdmin && !user.isPlatformAdmin) throw new ForbiddenException("只有租户管理员可以管理管理员账号");
      await compatibility?.assertUserNotPrivileged(tx, id, tenantId, user);
      await this.commerceSeats?.beforeMemberWrite(tx, tenantId, { userId: id, account: target.account, active });
      if (selfChange && !active) await beforeSelfRevocation();
      await tx.user.update({ where: { id }, data: { isActive: active } });
      if (!active) await tx.authSession.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
      await this.audit(tx, user, tenantId, "system.user.status", id, { active });
      return this.repository.user(tx, id, tenantId);
    }, false, user => this.canManageTenantAccess(user, "system:user:manage", compatibility), {
      memberId: id, selfRevocation: selfChange ? { kind: "user", id } : undefined
    });
  }

  private async resetPassword(tx: PlatformManagementTransaction, target: SystemUserRow,
    prepared: { temporaryPassword: string; passwordHash: string }) {
    await tx.user.update({ where: { id: target.id }, data: {
      passwordHash: prepared.passwordHash, mustChangePassword: true,
      passwordChangedAt: new Date(), tokenVersion: { increment: 1 }
    } });
    await tx.authSession.updateMany({ where: { userId: target.id, revokedAt: null }, data: { revokedAt: new Date() } });
    return { userId: target.id, account: target.account, temporaryPassword: prepared.temporaryPassword, message: "临时密码只在本响应返回，下次登录必须修改。" };
  }

  private async resetManagedPassword(permission: string, saas: boolean, tenantId: string,
    select: (tx: PlatformManagementTransaction, user: SystemUserRow) => Promise<SystemUserRow>,
    authorize?: (user: SystemUserRow) => boolean, options?: ManagementRunOptions) {
    const context = () => {
      const identity = getRequestIdentity();
      return { principal: this.principals.current(), session: { ...identity?.accessSession }, workspaceId: identity?.workspaceId ?? null };
    };
    const read = async (tx: PlatformManagementTransaction, user: SystemUserRow) => {
      const target = await select(tx, user);
      const rows = await tx.$queryRaw<Array<{ tokenVersion: number }>>`
        SELECT tokenVersion FROM User WHERE tenantId=${tenantId} AND id=${target.id} FOR UPDATE`;
      if (rows.length !== 1 || !Number.isSafeInteger(rows[0].tokenVersion) || rows[0].tokenVersion < 0)
        throw new ConflictException("待重置账号版本不可用，请重新读取");
      return { target, tokenVersion: rows[0].tokenVersion };
    };
    // 先核当前管理者和目标，释放原锁后派生；准备结果不替代提交时的完整授权。
    const checked = await this.run(permission, saas, tenantId, async (tx, user) => ({
      ...await read(tx, user), context: context()
    }), false, authorize, options);
    const temporaryPassword = generateTemporaryPassword(), passwordHash = await hashPasswordAsync(temporaryPassword);
    return this.run(permission, saas, tenantId, async (tx, user, beforeSelfRevocation) => {
      if (!isDeepStrictEqual(context(), checked.context)) throw new ConflictException("密码准备期间管理会话已变化");
      const current = await read(tx, user);
      if (current.target.id !== checked.target.id || current.tokenVersion !== checked.tokenVersion)
        throw new ConflictException("密码准备期间目标账号或密码版本已变化，请重新核对");
      if (options?.selfRevocation) await beforeSelfRevocation();
      const result = await this.resetPassword(tx, current.target, { temporaryPassword, passwordHash });
      await this.audit(tx, user, tenantId, "system.user.reset-password", current.target.id);
      return result;
    }, false, authorize, options);
  }

  resetUserPassword(id: string, requestedTenantId?: string, compatibility?: LegacyPlatformManagementCompatibility) {
    const actor = this.principals.current();
    const tenantId = requestedTenantId ?? actor.tenantId;
    const selfChange = Boolean(compatibility && id === actor.subjectId);
    if (!compatibility && id === actor.subjectId) throw new BadRequestException("本人修改密码请使用安全设置");
    return this.resetManagedPassword("system:user:manage", false, tenantId, async (tx, user) => {
      const target = await this.repository.user(tx, id, tenantId);
      if (target.isPlatformAdmin && !user.isPlatformAdmin) throw new ForbiddenException("只有租户管理员可以重置管理员密码");
      await compatibility?.assertUserNotPrivileged(tx, id, tenantId, user);
      return target;
    }, user => this.canManageTenantAccess(user, "system:user:manage", compatibility), {
      memberId: id, selfRevocation: selfChange ? { kind: "user", id } : undefined
    });
  }

  resetTenantAdminPassword(tenantId: string) {
    return this.resetManagedPassword("system:tenant:manage", true, tenantId, tx => this.repository.tenantAdmin(tx, tenantId));
  }

  listRoles(tenantId?: string, compatibility?: LegacyPlatformManagementCompatibility) {
    const actor = this.principals.current();
    const targetTenantId = tenantId ?? actor.tenantId;
    // 人员管理需要读取可分配角色；读取选项不会授予角色编辑或业务 Core 使用权。
    return this.run("system:role:manage", false, targetTenantId, tx => this.repository.roles(tx, targetTenantId, undefined, compatibility), false,
      user => !user.isSaasAdmin && (user.isPlatformAdmin || user.dataScope === "all"
        && TENANT_ROLE_READ_PERMISSIONS.some(permission => hasEffectivePermission(user.permissions, permission)))
        && getRequestIdentity()?.locationScope?.mode !== "selected");
  }

  saveRole(input: SaveSystemRoleRequest, compatibility?: LegacyPlatformManagementCompatibility) {
    const actor = this.principals.current();
    const tenantId = input.tenantId ?? actor.tenantId;
    return this.run("system:role:manage", false, tenantId, async (tx, user, beforeSelfRevocation) => {
      const affectedRole = Boolean(compatibility && input.id && user.roleIds.includes(input.id));
      const result = await this.repository.saveRole(tx, tenantId, input, compatibility,
        affectedRole ? beforeSelfRevocation : undefined);
      await this.audit(tx, user, tenantId, "system.role.saved", result.id);
      return result;
    }, false, user => this.canManageTenantAccess(user, "system:role:manage", compatibility), {
      selfRevocation: compatibility && input.id ? { kind: "role", id: input.id } : undefined
    });
  }

  saveRolePermissions(id: string, permissions: string[], requestedTenantId?: string,
    compatibility?: LegacyPlatformManagementCompatibility) {
    const actor = this.principals.current();
    const tenantId = requestedTenantId ?? actor.tenantId;
    return this.run("system:role:manage", false, tenantId, async (tx, user, beforeSelfRevocation) => {
      const affectedRole = Boolean(compatibility && user.roleIds.includes(id));
      const result = await this.repository.saveRolePermissions(tx, id, permissions, tenantId, compatibility,
        affectedRole ? beforeSelfRevocation : undefined);
      if (!result.fixedAllPermissions) await this.audit(tx, user, tenantId, "system.role.permissions", id);
      return result;
    }, false, user => this.canManageTenantAccess(user, "system:role:manage", compatibility), {
      selfRevocation: compatibility ? { kind: "role", id } : undefined
    });
  }

  deleteRole(id: string, requestedTenantId?: string, compatibility?: LegacyPlatformManagementCompatibility) {
    const actor = this.principals.current();
    const tenantId = requestedTenantId ?? actor.tenantId;
    return this.run("system:role:manage", false, tenantId, async (tx, user) => {
      const result = await this.repository.deleteRole(tx, id, tenantId, compatibility);
      await this.audit(tx, user, tenantId, "system.role.deleted", id);
      return result;
    }, false, user => this.canManageTenantAccess(user, "system:role:manage", compatibility));
  }

  permissionTree(compatibility?: LegacyPlatformManagementCompatibility) {
    return this.run("system:role:manage", false, undefined, async tx => {
      const permissions = await tx.permission.findMany({ orderBy: { code: "asc" } });
      const modules = new Map<string, { code: string; name: string; children: Array<{ code: string; name: string; description?: string }> }>();
      for (const permission of permissions) {
        const module = compatibility ? compatibility.permissionModule(permission)
          : { code: permission.module, name: permission.module };
        if (!module) continue;
        const group = modules.get(module.code) ?? { ...module, children: [] };
        group.children.push({ code: permission.code, name: permission.name, description: permission.description ?? undefined });
        modules.set(module.code, group);
      }
      return [...modules.values()];
    }, false, user => !user.isSaasAdmin && (user.isPlatformAdmin || hasEffectivePermission(user.permissions, "system:role:manage")));
  }

  saveSelfProfile(input: SavePlatformSelfProfileRequest) {
    const actor = this.principals.current();
    return this.database.$transaction(async tx => {
      const lease = await this.principals.lock(tx, actor, actor.tenantId);
      const displayName = input.displayName.trim();
      if (!displayName) throw new BadRequestException("姓名不能为空");
      await tx.user.update({ where: { id: actor.subjectId }, data: { displayName,
        ...(input.phone !== undefined ? { phone: input.phone.trim() || null } : {}) } });
      await this.audit(tx, lease.user, actor.tenantId, "system.user.profile", actor.subjectId);
      return lease.revalidate();
    }, { isolationLevel: "Serializable" });
  }

  readSelfProfile() {
    const actor = this.principals.current();
    return this.database.$transaction(async tx => {
      const lease = await this.principals.lock(tx, actor, actor.tenantId);
      return lease.revalidate();
    }, { isolationLevel: "ReadCommitted" });
  }
}
