/** 租户成员选装联邦登录合同。身份绑定来自已验证协议标识和原账号许可，邮箱/角色claim不参与授予。 */
import { z } from "zod";
export const FederationIdSchema = z.string().length(36).uuid();
export const FederationTenantCodeSchema = z.string().min(1).max(100).regex(/^[a-zA-Z0-9_-]+$/);
export const FederationSocialProviderSchema = z.enum(["google", "apple", "wechat", "github"]);
export type FederationSocialProvider = z.infer<typeof FederationSocialProviderSchema>;
export const FederationProtocolSchema = z.enum(["oidc", "saml", "google", "apple", "wechat", "github"]);
export type FederationProtocol = z.infer<typeof FederationProtocolSchema>;
export const isFederationSocialProvider = (value: string): value is FederationSocialProvider =>
  FederationSocialProviderSchema.safeParse(value).success;
const socialIdentity = { issuer: z.string().url().max(2048), subject: z.string().min(1).max(255) };
export const FederationStableIdentitySchema = z.discriminatedUnion("protocol", [
  z.object({ protocol: z.literal("oidc"), issuer: z.string().url().max(2048), subject: z.string().min(1).max(255) }).strict(),
  z.object({ protocol: z.literal("saml"), issuer: z.string().min(1).max(2048), nameId: z.string().min(1).max(1024),
    format: z.literal("urn:oasis:names:tc:SAML:2.0:nameid-format:persistent"),
    nameQualifier: z.string().min(1).max(2048).nullable(), spNameQualifier: z.string().min(1).max(2048).nullable() }).strict(),
  z.object({ protocol: z.literal("google"), ...socialIdentity }).strict(),
  z.object({ protocol: z.literal("apple"), ...socialIdentity }).strict(),
  z.object({ protocol: z.literal("github"), ...socialIdentity }).strict(),
  z.object({ protocol: z.literal("wechat"), ...socialIdentity }).strict()
]);
export type FederationStableIdentity = z.infer<typeof FederationStableIdentitySchema>;
const base = {
  name: z.string().trim().min(1).max(100),
  /** 最长本地联邦会话（含刷新）为15分钟；外部无撤销通知时不能承诺即时同步。 */
  sessionSeconds: z.number().int().min(60).max(900),
  metadataExpiresAt: z.string().datetime({ precision: 3 })
};
export const FederationProviderDefinitionSchema = z.discriminatedUnion("protocol", [
  z.object({ ...base, protocol: z.literal("oidc"), issuer: z.string().url().max(2048), clientId: z.string().min(1).max(255),
    clientSecret: z.string().min(1).max(4096) }).strict(),
  z.object({ ...base, protocol: z.literal("saml"), entityId: z.string().min(1).max(2048),
    entryPoint: z.string().url().max(2048), metadataSource: z.string().url().max(2048),
    /** 管理员核过的正式公开证书；解析与签名核验沿成熟SAML库，禁止任意内联XML。 */
    idpCertificates: z.array(z.string().min(100).max(16384)).min(1).max(2),
    spPrivateKey: z.string().min(100).max(16384), spCertificate: z.string().min(100).max(16384),
    previousCertificateUntil: z.string().datetime({ precision: 3 }).nullable() }).strict(),
  z.object({ ...base, protocol: z.literal("google"), clientId: z.string().trim().min(1).max(255),
    clientSecret: z.string().min(1).max(4096) }).strict(),
  z.object({ ...base, protocol: z.literal("github"), clientId: z.string().trim().min(1).max(255),
    clientSecret: z.string().min(1).max(4096) }).strict(),
  z.object({ ...base, protocol: z.literal("wechat"), clientId: z.string().regex(/^wx[a-zA-Z0-9]{16}$/),
    clientSecret: z.string().min(1).max(4096) }).strict(),
  z.object({ ...base, protocol: z.literal("apple"), clientId: z.string().trim().min(1).max(255),
    teamId: z.string().regex(/^[A-Z0-9]{10}$/), keyId: z.string().regex(/^[A-Z0-9]{10}$/),
    privateKey: z.string().min(100).max(16384) }).strict()
]);
export type FederationProviderDefinition = z.infer<typeof FederationProviderDefinitionSchema>;
export const FEDERATION_REQUEST_SCHEMAS = {
  Empty: z.object({}).strict(),
  Create: FederationProviderDefinitionSchema,
  Update: z.object({ revision: z.number().int().positive(), definition: FederationProviderDefinitionSchema }).strict(),
  Discover: z.object({ tenantCode: FederationTenantCodeSchema }).strict(),
  Disable: z.object({ revision: z.number().int().positive() }).strict(),
  Start: z.object({ tenantCode: z.string().min(1).max(100), providerId: FederationIdSchema }).strict(),
  SocialStart: z.object({ providerId: FederationIdSchema }).strict(),
  Bind: z.object({ providerId: FederationIdSchema }).strict(),
  Policy: z.object({ revision: z.number().int().min(0), password: z.enum(["allowed", "maintainers_only"]),
    recoveryUserIds: z.array(z.string().min(1).max(191)).min(1).max(5) }).strict(),
  RevokeBinding: z.object({ revision: z.number().int().positive() }).strict(),
  Recovery: z.object({ tenantCode: z.string().min(1).max(100), account: z.string().min(1).max(191),
    password: z.string().min(1).max(4096) }).strict(),
  SamlCallback: z.object({ RelayState: z.string().min(1).max(200), SAMLResponse: z.string().min(1).max(262144) }).strict(),
  SocialCallback: z.object({ state: z.string().min(1).max(200), code: z.string().min(1).max(4096).optional(),
    error: z.string().max(255).optional(), error_description: z.string().max(2048).optional(),
    id_token: z.string().max(16384).optional(), user: z.string().max(8192).optional() }).strict(),
  Exchange: z.object({ ticket: z.string().min(43).max(200) }).strict()
} as const;
