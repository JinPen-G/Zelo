/** 最终退回准备只投影原接回的准确后继位置；保存提案、客户决定和实际签署仍走原MM09处置合同。 */
import { z } from "zod";
import { Id } from "../enterprise-contracts";
import { CargoLine } from "../transport-plans/contracts";
import { TransportEvidence, TransportQuantity, TransportReference, TransportRevision } from "../transport-resources/contracts";

const title = z.string().trim().min(1).max(160), at = z.string().datetime();
export const ReverseReturnPreparationQuery = z.object({ offset: z.number().int().min(0).max(1000000).default(0),
  limit: z.number().int().min(1).max(100).default(20) }).strict();
export const ReverseReturnWaybill = z.object({ waybillId: Id, waybillRevision: TransportRevision, number: title, arrivedAt: at,
  planId: Id, planRevision: TransportRevision, planVersion: TransportRevision, flowId: Id,
  positions: z.array(z.object({ id: Id, revision: TransportRevision, batchId: Id, lineId: Id, title, unit: CargoLine.shape.unit,
    quantity: TransportQuantity, available: TransportQuantity,
    holds: z.array(z.object({ id: Id, quantity: TransportQuantity }).strict()).max(100) }).strict()).max(100) }).strict();
export type ReverseReturnWaybill = z.infer<typeof ReverseReturnWaybill>;
export const ReverseReturnPreparation = z.object({ enterpriseId: Id, orderId: Id, orderNumber: title, pickupId: Id,
  pickupRevision: TransportRevision, incidentId: Id, incidentRevision: TransportRevision, node: TransportReference,
  receiver: z.object({ name: title, authorityEvidence: TransportEvidence }).strict(), preparedAt: at,
  rows: z.array(ReverseReturnWaybill).max(100), total: z.number().int().min(0) }).strict();
export type ReverseReturnPreparation = z.infer<typeof ReverseReturnPreparation>;
