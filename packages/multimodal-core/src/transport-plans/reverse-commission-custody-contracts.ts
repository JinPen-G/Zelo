/** 新逆向委托承接同一企业已实际保管的明确位置；原接收委托及保管接受证据原样保留。 */
import { z } from "zod";
import { Id } from "../enterprise-contracts";
import { CargoQuantityUnit } from "../orders/contracts";
import { TransportQuantity, TransportReference, TransportRevision } from "../transport-resources/contracts";
export const ReverseCommissionCustody = z.object({ requestId: Id, requestRevision: TransportRevision,
  agreementHash: z.string().regex(/^[a-f0-9]{64}$/), enterpriseId: Id,
  decision: z.object({ operationId: Id, requestRevision: TransportRevision, preparationHash: z.string().regex(/^[a-f0-9]{64}$/) }).strict(),
  positions: z.array(z.object({ positionId: Id, revision: TransportRevision, lineId: Id, unit: CargoQuantityUnit, quantity: TransportQuantity,
    node: TransportReference, originalCommission: z.object({ id: Id, version: TransportRevision, acceptedRevision: TransportRevision, acceptanceOperationId: Id }).strict()
  }).strict()).min(1).max(10000), effect: z.literal("carry_original_custody_under_new_commission") }).strict();
export type ReverseCommissionCustody = z.infer<typeof ReverseCommissionCustody>;
