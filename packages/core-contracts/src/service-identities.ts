/** 显式服务主体及静态 Core 接入合同。范围声明不是业务授权，也不是人类账号或 SaaS 会话。
 * 宿主必须在原事务内复核当前权益、负责人授权、Core/对象/字段和原批准。 */
import { z } from "zod";
import { CoreIdSchema } from "./manifest";
import { CoreEventNameSchema, CoreEventFieldNameSchema } from "./events";
import { PlatformEventSourceSchema } from "./platform-events";

export const ServiceIdentityIdSchema = z.string().length(36).uuid();
export const CoreServiceOperationScopeSchema = z.object({
  coreId: CoreIdSchema,
  operation: CoreEventNameSchema,
  version: z.number().int().min(1).max(65535),
  fields: z.array(CoreEventFieldNameSchema).max(64),
  objects: z.discriminatedUnion("mode", [
    z.object({ mode: z.literal("selected"), ids: z.array(z.string().min(1).max(191)).min(1).max(100) }).strict(),
    z.object({ mode: z.literal("tenant") }).strict()
  ])
}).strict();
export const PlatformServiceOperationScopeSchema = CoreServiceOperationScopeSchema.omit({ coreId: true })
  .extend({ kind: z.literal("platform"), source: PlatformEventSourceSchema }).strict();
export const ServiceOperationScopeSchema = z.union([CoreServiceOperationScopeSchema, PlatformServiceOperationScopeSchema]);
export type CoreServiceOperationScope = z.infer<typeof CoreServiceOperationScopeSchema>;
export type PlatformServiceOperationScope = z.infer<typeof PlatformServiceOperationScopeSchema>;
export type ServiceOperationScope = z.infer<typeof ServiceOperationScopeSchema>;
export const ServiceIdentityDefinitionSchema = z.object({
  name: z.string().trim().min(1).max(100),
  ownerUserId: z.string().min(1).max(191),
  expiresAt: z.string().datetime({ precision: 3 }),
  scopes: z.array(ServiceOperationScopeSchema).min(1).max(32)
}).strict();
export type ServiceIdentityDefinition = z.infer<typeof ServiceIdentityDefinitionSchema>;

export interface ServicePrincipal {
  readonly kind: "service";
  readonly audience: "service";
  readonly tenantId: string;
  readonly serviceId: string;
  readonly credentialId: string | null;
  readonly authentication: { readonly kind: "credential"; readonly id: string }
    | { readonly kind: "connection"; readonly id: string; readonly version: number };
  readonly revision: number;
  /** 负责人只用于当前委托复权与审计，绝不可当作当前 userId。 */
  readonly ownerUserId: string;
  readonly expiresAt: string;
}
export interface CoreServiceOperationTarget {
  readonly coreId: string;
  readonly operation: string;
  readonly version: number;
  readonly objectId: string | null;
  readonly fields: readonly string[];
  readonly purpose: "business" | "original_receipt";
}
export interface PlatformServiceOperationTarget extends Omit<CoreServiceOperationTarget, "coreId"> {
  readonly kind: "platform"; readonly source: string;
}
export type ServiceOperationTarget = CoreServiceOperationTarget | PlatformServiceOperationTarget;
/** 只用于内部分组，平台来源不可作为Core授权或公开Core标识。 */
export function serviceOperationSource(value: ServiceOperationScope | ServiceOperationTarget): string {
  return "source" in value ? `platform:${value.source}` : `core:${value.coreId}`;
}
export interface ServiceIdentityLease {
  readonly principal: ServicePrincipal;
  readonly scope: Readonly<ServiceOperationScope>;
  /** 同一原事务提交前或敏感结果释放前调用；不以短租约或缓存替代复权。 */
  revalidate(): Promise<void>;
}

/** 原 Core 权威的窄接点。这里不把服务主体转成 AutomationActor 或 SystemUserRow。 */
export interface CoreServiceIdentityAuthority<Tx> {
  readonly coreId: string;
  /** 只有宿主源码能登记；目录用于发现，当前许可仍由下面两项核验。 */
  readonly operations: readonly { id: string; version: number; fields: readonly string[] }[];
  assertGrant(transaction: Tx, input: { tenantId: string; managerUserId: string; ownerUserId: string;
    scope: Readonly<CoreServiceOperationScope> }): Promise<void>;
  assertCurrent(transaction: Tx, principal: ServicePrincipal, scope: Readonly<CoreServiceOperationScope>,
    target: CoreServiceOperationTarget): Promise<void>;
}
/** 平台能力的原权威，与Core参加者分别登记。原source负责当前负责人、对象与字段的复权。 */
export interface PlatformServiceIdentityAuthority<Tx> {
  readonly source: string;
  readonly operations: readonly { id: string; version: number; fields: readonly string[] }[];
  assertGrant(transaction: Tx, input: { tenantId: string; managerUserId: string; ownerUserId: string;
    scope: Readonly<PlatformServiceOperationScope> }): Promise<void>;
  assertCurrent(transaction: Tx, principal: ServicePrincipal, scope: Readonly<PlatformServiceOperationScope>,
    target: PlatformServiceOperationTarget): Promise<void>;
}

export const SERVICE_IDENTITY_REQUEST_SCHEMAS = {
  Create: ServiceIdentityDefinitionSchema,
  Update: ServiceIdentityDefinitionSchema.extend({ revision: z.number().int().positive() }).strict(),
  Rotate: z.object({ revision: z.number().int().positive(), expiresAt: z.string().datetime({ precision: 3 }),
    overlapSeconds: z.number().int().min(0).max(600) }).strict(),
  Revoke: z.object({ revision: z.number().int().positive() }).strict(),
  Restore: z.object({ revision: z.number().int().positive(), expiresAt: z.string().datetime({ precision: 3 }) }).strict(),
  Empty: z.object({}).strict(),
  Query: z.object({ cursor: ServiceIdentityIdSchema.optional() }).strict()
} as const;
