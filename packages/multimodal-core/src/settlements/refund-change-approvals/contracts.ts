/** 企业财务核准的原金额依据。一次核准绑定一笔已核收款和一条原正向核销。 */
import { z } from "zod";
import { BillingEvidence, BillingMoney } from "../../billing/contracts";
import { EnterpriseSchema, PlatformId, Revision } from "../../enterprise-contracts";
import { BusinessReference, MoneyMovementSchema, SettlementId } from "../contracts";

const Fingerprint = z.string().regex(/^[a-f0-9]{64}$/);
export const RefundApprovalReference = z.string().trim().min(1).max(160);
export const ConfirmRefundChangeApproval = z.object({ operationId: SettlementId, allocationId: SettlementId, decisionReference: RefundApprovalReference,
  maximumAmount: BillingMoney, sourceFingerprint: Fingerprint, reason: z.string().trim().min(1).max(300), evidence: BillingEvidence }).strict();
export const RefundChangeApproval = ConfirmRefundChangeApproval.extend({ id: SettlementId, tenantId: PlatformId, enterpriseId: SettlementId,
  movementId: SettlementId, movementRevision: Revision, account: MoneyMovementSchema.shape.accountSnapshot, customerId: SettlementId,
  business: BusinessReference, chargeId: SettlementId, chargeRevision: Revision, approvedBy: PlatformId, approvedAt: z.string().datetime() }).strict();
export type RefundChangeApproval = z.infer<typeof RefundChangeApproval>;

export const RefundChangeApprovalView = z.object({ tenantId: PlatformId, enterpriseId: SettlementId, movementId: SettlementId,
  customerId: SettlementId, movementRevision: Revision, account: MoneyMovementSchema.shape.accountSnapshot,
  choices: z.array(z.object({ allocationId: SettlementId, chargeId: SettlementId, chargeRevision: Revision, business: BusinessReference,
    chargeName: z.string().min(1).max(160), allocatedAmount: BillingMoney, maximumAmount: BillingMoney, sourceFingerprint: Fingerprint }).strict()),
  approvals: z.array(RefundChangeApproval) }).strict();
export type RefundChangeApprovalView = z.infer<typeof RefundChangeApprovalView>;

export const RefundChangeApprovalReceipt = z.object({ operationId: SettlementId, tenantId: PlatformId, enterpriseId: SettlementId, value: RefundChangeApproval }).strict();
export type RefundChangeApprovalReceipt = z.infer<typeof RefundChangeApprovalReceipt>;
export const StoredRefundChangeApprovalReceipt = RefundChangeApprovalReceipt.extend({ actorId: PlatformId, fingerprint: Fingerprint, enterprise: EnterpriseSchema }).strict();
export type StoredRefundChangeApprovalReceipt = z.infer<typeof StoredRefundChangeApprovalReceipt>;
export const RefundChangeApprovalLookup = z.discriminatedUnion("status", [z.object({ status: z.literal("unavailable") }).strict(),
  z.object({ status: z.literal("recorded"), receipt: RefundChangeApprovalReceipt }).strict()]);
