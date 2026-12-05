/** 公共订阅沿基础租户成员权限及原SaaS办理身份，不使用当前Core投影。服务端仍逐请求复权。 */
import type { AuthUser } from "@rental-os/platform-contracts";

export type SubscriptionPermission = "rental-os:subscription:view" | "rental-os:subscription:manage"
  | "system:tenant:subscription:manage";

export function hasSubscriptionPermission(user: AuthUser | undefined, permission: SubscriptionPermission): boolean {
  if (!user) return false;
  if (user.isSaasAdmin) return permission === "system:tenant:subscription:manage";
  if (permission === "system:tenant:subscription:manage") return false;
  const member = user.tenantMembership;
  return Boolean(member && (member.isTenantAdmin || member.permissions.includes("*") || member.permissions.includes(permission)));
}
