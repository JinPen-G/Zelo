/** 服务身份公共投影。不包含散列、密文或人类权限集合；凭据只在创建/轮换成功时显示一次。 */
export const SERVICE_IDENTITIES_PATH = "/platform/service-identities" as const;
export const SERVICE_IDENTITIES_PERMISSION = "system:integration:manage" as const;
export interface ServiceCredentialSummary {
  id: string; createdAt: string; expiresAt: string; revokedAt: string | null; lastUsedAt: string | null;
}
export interface ServiceIdentitySummary<Scope = unknown> {
  id: string; name: string; ownerUserId: string; revision: number;
  status: "active" | "expired" | "revoked";
  expiresAt: string; revokedAt: string | null; createdAt: string; updatedAt: string;
  scopes: Scope[]; credentials: ServiceCredentialSummary[];
}
export interface ServiceCredentialIssued<Scope = unknown> {
  identity: ServiceIdentitySummary<Scope>;
  credential: { id: string; token: string; expiresAt: string; display: "once" };
}
export interface ServiceIdentityRevoked { id: string; revision: number; status: "revoked"; revokedAt: string }
export interface ServiceIdentityCatalog {
  cores: { coreId: string; operations: { id: string; version: number; fields: readonly string[] }[] }[];
  platform: { source: string; operations: { id: string; version: number; fields: readonly string[] }[] }[];
  configured: boolean; maxCredentialDays: number; rotationOverlapSeconds: number;
}
export interface ServiceIdentityPage<Scope = unknown> { items: ServiceIdentitySummary<Scope>[]; nextCursor: string | null }
