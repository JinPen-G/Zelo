/** 租户集成沿基础成员的明确权限或*语义，不使用当前Core投影。服务端仍逐请求复权。 */
import type { AuthUser } from "@rental-os/platform-contracts";

export const TENANT_INTEGRATIONS_ROUTE = { path: "/tenant/integrations", permission: "system:integration:manage" } as const;

export function hasTenantIntegrationPermission(user: AuthUser | undefined): boolean {
  const member = user?.tenantMembership;
  return Boolean(member && !user?.isSaasAdmin
    && (member.isTenantAdmin || member.permissions.includes("*") || member.permissions.includes(TENANT_INTEGRATIONS_ROUTE.permission)));
}
