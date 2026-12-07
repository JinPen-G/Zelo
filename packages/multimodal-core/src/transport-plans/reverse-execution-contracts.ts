/** 逆向执行引用原实际接回和计划确认收据；与正向项目合同/采购委托互斥，不产生新运输合同。 */
import { z } from "zod";
import { Id } from "../enterprise-contracts";
import { TransportRevision } from "../transport-resources/contracts";

export const ReverseExecutionReference = z.object({ kind: z.literal("reverse"), orderId: Id, projectId: Id.nullable(),
  planId: Id, planVersion: TransportRevision, confirmedRevision: TransportRevision, confirmationOperationId: Id,
  flowId: Id, pickupId: Id, sourceHash: z.string().regex(/^[a-f0-9]{64}$/),
  commission: z.object({ id: Id, version: TransportRevision, acceptedRevision: TransportRevision, acceptanceOperationId: Id }).strict().optional() }).strict();
export type ReverseExecutionReference = z.infer<typeof ReverseExecutionReference>;
export const ReverseTransferSnapshot = z.object({ source: ReverseExecutionReference, receiver: ReverseExecutionReference,
  sourceEnterpriseId: Id, receiverEnterpriseId: Id }).strict();
export type ReverseTransferSnapshot = z.infer<typeof ReverseTransferSnapshot>;
