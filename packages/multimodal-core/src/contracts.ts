/** 多式联运主体入驻合同。企业属于现有市级租户，不创建租户、公共账号或资金账户。 */
import { z } from "zod";

export const MULTIMODAL_CORE_ID = "multimodal";
export const MULTIMODAL_CORE_VERSION = "0.1.0";
export const MULTIMODAL_DATA_VERSION = "0.1.0";
export const MULTIMODAL_DATA_READABLE = { minInclusive: "0.1.0", maxExclusive: "0.2.0" } as const;
export const Id = z.string().uuid();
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
  id: Id, tenantId: Id, createdBy: Id, organizationId: Id.nullable(),
  state: EnterpriseState, revision: Revision, reviewNote: z.string().max(2000).nullable(),
  reviewedBy: Id.nullable(), reviewedAt: z.string().datetime().nullable(),
  administratorId: Id.nullable(), createdAt: z.string().datetime(), updatedAt: z.string().datetime()
}).strict();
export type Enterprise = z.infer<typeof EnterpriseSchema>;
export const SubmitEnterprise = EnterpriseFields.extend({ operationId: Id }).strict();
export const ResubmitEnterprise = SubmitEnterprise.extend({ expectedRevision: Revision }).strict();
export const ReviewEnterprise = z.object({ operationId: Id, expectedRevision: Revision,
  decision: z.enum(["approve", "reject"]), note: z.string().trim().min(1).max(2000) }).strict();
export const ActivateEnterprise = z.object({ operationId: Id, expectedRevision: Revision,
  administratorId: Id, evidence: z.string().trim().min(1).max(2000) }).strict();
export const SetEnterpriseAvailability = z.object({ operationId: Id, expectedRevision: Revision,
  enabled: z.boolean(), reason: z.string().trim().min(1).max(2000) }).strict();
export const EnterpriseQuery = z.object({ offset: z.number().int().min(0).max(1000000).default(0),
  limit: z.number().int().min(1).max(100).default(20), state: EnterpriseState.optional(),
  search: z.string().trim().max(160).optional() }).strict();
export type EnterpriseQuery = z.infer<typeof EnterpriseQuery>;
export const EnterprisePage = z.object({ rows: z.array(EnterpriseSchema), total: z.number().int().min(0) }).strict();
export const ReceiptSchema = z.object({ operationId: Id, enterprise: EnterpriseSchema }).strict();
export type Receipt = z.infer<typeof ReceiptSchema>;
export const ReceiptLookup = z.discriminatedUnion("status", [
  z.object({ status: z.literal("recorded"), receipt: ReceiptSchema }).strict(),
  z.object({ status: z.literal("unavailable") }).strict()
]);
export type Permission = "enterprise:read" | "enterprise:submit" | "onboarding:review" | "onboarding:activate" | "onboarding:suspend";
export class MultimodalError extends Error {
  constructor(readonly code: "denied" | "not_found" | "revision_conflict" | "state_conflict" | "operation_conflict", message: string) { super(message); }
}
