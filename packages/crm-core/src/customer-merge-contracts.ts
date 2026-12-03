/** 合并预览只冻结当前获权观察，不改变客户、自然人或业务引用；实际提交另核原预览。 */
import { z } from "zod";
import { CrmIdSchema, CrmMemberIdSchema, CrmRevisionSchema } from "./contract-values";
import { CrmCustomerSchema } from "./customer-contracts";
import { CrmFileIdSchema } from "./attachment-contracts";

export const CRM_CUSTOMER_MERGE_MAX_REFERENCES = 500;
export const CRM_CUSTOMER_MERGE_PREVIEW_AGE_MS = 30 * 60 * 1000;
export const PrepareCrmCustomerMergeSchema = z.object({
  operationId: CrmIdSchema, sourceId: CrmIdSchema, targetId: CrmIdSchema,
  sourceRevision: CrmRevisionSchema, targetRevision: CrmRevisionSchema,
  reason: z.string().trim().min(1).max(240)
}).strict();
const hash = z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/);
export const CrmCustomerMergeReferenceTypeSchema = z.enum([
  "contact", "contact-point", "opportunity", "activity", "customer-task", "opportunity-task", "attachment", "lead-conversion", "lead-record"
]);
export const CrmCustomerMergeReferenceSchema = z.object({
  recordType: CrmCustomerMergeReferenceTypeSchema, id: z.union([CrmIdSchema, CrmFileIdSchema]), customerId: CrmIdSchema,
  revision: CrmRevisionSchema, parentId: CrmIdSchema.optional(), contentHash: hash
}).strict();
export type CrmCustomerMergeReference = z.infer<typeof CrmCustomerMergeReferenceSchema>;
export const CrmCustomerMergeBlockerSchema = z.enum([
  "archived", "different_kind", "reference_access", "person_scope", "contact_collision", "visibility_expansion", "service_reference", "retained_reference"
]);
export type CrmCustomerMergeBlocker = z.infer<typeof CrmCustomerMergeBlockerSchema>;
export const CrmCustomerMergeConflictSchema = z.object({
  field: z.enum(["name", "sourceId", "lifecycle", "region", "industry", "tags"]),
  source: z.union([z.string(), z.array(z.string()).max(20)]), target: z.union([z.string(), z.array(z.string()).max(20)])
}).strict();
export const CrmCustomerMergeSnapshotSchema = z.object({
  source: CrmCustomerSchema, target: CrmCustomerSchema,
  references: z.array(CrmCustomerMergeReferenceSchema).max(CRM_CUSTOMER_MERGE_MAX_REFERENCES),
  conflicts: z.array(CrmCustomerMergeConflictSchema).max(6), blockers: z.array(CrmCustomerMergeBlockerSchema).max(8),
  partyObservation: hash, observationHash: hash, authorization: hash
}).strict();
export type CrmCustomerMergeSnapshot = z.infer<typeof CrmCustomerMergeSnapshotSchema>;
export const CrmCustomerMergePreviewSchema = z.object({
  id: CrmIdSchema, createdAt: z.string().datetime(), expiresAt: z.string().datetime(),
  status: z.enum(["current", "blocked", "stale", "expired", "restricted"]), commitAvailable: z.literal(false),
  source: CrmCustomerSchema.optional(), target: CrmCustomerSchema.optional(),
  reason: z.string().trim().min(1).max(240).optional(),
  references: z.array(CrmCustomerMergeReferenceSchema.omit({ contentHash: true })).max(CRM_CUSTOMER_MERGE_MAX_REFERENCES).optional(),
  conflicts: z.array(CrmCustomerMergeConflictSchema).max(6).optional(), blockers: z.array(CrmCustomerMergeBlockerSchema).max(8).optional()
}).strict();
export type CrmCustomerMergePreview = z.infer<typeof CrmCustomerMergePreviewSchema>;
export const CrmStoredCustomerMergePreviewSchema = z.object({
  id: CrmIdSchema, tenantId: CrmIdSchema, actorId: CrmMemberIdSchema,
  operationId: CrmIdSchema, fingerprint: hash, createdAt: z.string().datetime(), expiresAt: z.string().datetime(),
  reason: z.string().trim().min(1).max(240), snapshot: CrmCustomerMergeSnapshotSchema
}).strict();
export type CrmStoredCustomerMergePreview = z.infer<typeof CrmStoredCustomerMergePreviewSchema>;
export const CrmCustomerMergeReceiptSchema = z.object({ operationId: CrmIdSchema, previewId: CrmIdSchema, action: z.literal("preview_prepared") }).strict();
export type CrmCustomerMergeReceipt = z.infer<typeof CrmCustomerMergeReceiptSchema>;
export const CrmCustomerMergeReceiptLookupSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("recorded"), receipt: CrmCustomerMergeReceiptSchema }).strict(),
  z.object({ status: z.literal("unavailable") }).strict()
]);
export type CrmCustomerMergeReceiptLookup = z.infer<typeof CrmCustomerMergeReceiptLookupSchema>;
export const CRM_CUSTOMER_MERGE_PERMISSIONS = [{ resource: "data", action: "merge", name: "明确核对本人客户的合并及全部引用" }] as const;
