/** 多式联运主体入驻合同。企业属于现有市级租户，不创建租户、公共账号或资金账户。 */
import { z } from "zod";
import { PartySchema, QualificationSchema, AccountSchema, CustomerMemberSchema } from "./directory-contracts";
import { BillingResultSchema, type BillingPermission } from "./billing/contracts";
import { TransportReceiptSchema, type TransportPermission } from "./transport-resources/contracts";
import { SafetyReceiptSchema, type ResourceSafetyPermission } from "./resource-safety/contracts";
import { CommunicationReceipt, type CommunicationPermission } from "./communications/contracts";
export * from "./directory-contracts";

export const MULTIMODAL_CORE_ID = "multimodal";
export const MULTIMODAL_CORE_VERSION = "0.1.0";
export const MULTIMODAL_DATA_VERSION = "0.1.7";
export const MULTIMODAL_DATA_READABLE = { minInclusive: "0.1.0", maxExclusive: "0.2.0" } as const;
export const Id = z.string().uuid();
/** 公共主体标识为不透明字符串；组织等原标识不保证是UUID。 */
export const PlatformId = z.string().min(1).max(191);
export const Revision = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER);
export const EnterpriseState = z.enum(["submitted", "approved", "rejected", "active", "suspended"]);
export const EnterpriseFields = z.object({
  legalName: z.string().trim().min(2).max(160),
  creditCode: z.string().regex(/^[0-9A-HJ-NPQRTUWXY]{18}$/, "请输入18位统一社会信用代码"),
  contactName: z.string().trim().min(1).max(80),
  contactPhone: z.string().trim().min(5).max(40),
  evidence: z.string().trim().min(1).max(2000)
}).strict();
export const EnterpriseSchema = EnterpriseFields.extend({
  id: Id, tenantId: PlatformId, createdBy: PlatformId, organizationId: PlatformId.nullable(),
  state: EnterpriseState, revision: Revision, reviewNote: z.string().max(2000).nullable(),
  reviewedBy: PlatformId.nullable(), reviewedAt: z.string().datetime().nullable(),
  administratorId: PlatformId.nullable(), createdAt: z.string().datetime(), updatedAt: z.string().datetime()
}).strict();
export type Enterprise = z.infer<typeof EnterpriseSchema>;
export const SubmitEnterprise = EnterpriseFields.extend({ operationId: Id }).strict();
export const ResubmitEnterprise = SubmitEnterprise.extend({ expectedRevision: Revision }).strict();
export const ReviewEnterprise = z.object({ operationId: Id, expectedRevision: Revision,
  decision: z.enum(["approve", "reject"]), note: z.string().trim().min(1).max(2000) }).strict();
export const ActivateEnterprise = z.object({ operationId: Id, expectedRevision: Revision,
  administratorId: PlatformId, evidence: z.string().trim().min(1).max(2000) }).strict();
export const SetEnterpriseAvailability = z.object({ operationId: Id, expectedRevision: Revision,
  enabled: z.boolean(), reason: z.string().trim().min(1).max(2000) }).strict();
export const EnterpriseQuery = z.object({ offset: z.number().int().min(0).max(1000000).default(0),
  limit: z.number().int().min(1).max(100).default(20), state: EnterpriseState.optional(),
  search: z.string().trim().max(160).optional() }).strict();
export type EnterpriseQuery = z.infer<typeof EnterpriseQuery>;
export const EnterprisePage = z.object({ rows: z.array(EnterpriseSchema), total: z.number().int().min(0) }).strict();
export const MemberRole = z.enum(["administrator", "business", "dispatch", "operations", "finance"]);
export const EnterpriseMemberSchema = z.object({ enterpriseId: Id, userId: PlatformId, role: MemberRole,
  active: z.boolean(), evidence: z.string().min(1).max(2000), revision: Revision,
  updatedAt: z.string().datetime().nullable() }).strict();
export type EnterpriseMember = z.infer<typeof EnterpriseMemberSchema>;
export const SetEnterpriseMember = z.object({ operationId: Id, userId: PlatformId, role: MemberRole, active: z.boolean(),
  evidence: z.string().trim().min(1).max(2000), expectedRevision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER) }).strict();
export const EnterpriseMembers = z.array(EnterpriseMemberSchema);
export const ReceiptSchema = z.object({ operationId: Id, enterprise: EnterpriseSchema, member: EnterpriseMemberSchema.optional(), party: PartySchema.optional(),
  qualification: QualificationSchema.optional(), account: AccountSchema.optional(), customerMember: CustomerMemberSchema.optional(), billing: BillingResultSchema.optional() }).strict();
export type Receipt = z.infer<typeof ReceiptSchema>;
export const ReceiptLookup = z.discriminatedUnion("status", [
  z.object({ status: z.literal("recorded"), receipt: ReceiptSchema }).strict(),
  z.object({ status: z.literal("unavailable") }).strict()
]);
/** 公共节点没有企业；只在统一查询外层接入领域收据，不削弱原企业收据的主体要求。 */
export const OperationReceiptLookup = z.discriminatedUnion("status", [
  z.object({ status: z.literal("recorded"), receipt: z.union([ReceiptSchema, TransportReceiptSchema, SafetyReceiptSchema, CommunicationReceipt]) }).strict(),
  z.object({ status: z.literal("unavailable") }).strict()
]);
export type Permission = "enterprise:read" | "enterprise:submit" | "onboarding:review" | "onboarding:activate" | "onboarding:suspend"
  | "members:read" | "members:manage" | "parties:read" | "parties:manage" | "qualifications:read" | "qualifications:manage"
  | "accounts:read" | "accounts:manage" | "customer-members:read" | "customer-members:manage" | "operations:read"
  | TransportPermission | BillingPermission | ResourceSafetyPermission | CommunicationPermission;
export class MultimodalError extends Error {
  constructor(readonly code: "denied" | "not_found" | "revision_conflict" | "state_conflict" | "operation_conflict", message: string) { super(message); }
}
