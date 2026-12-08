/** 货主本合同的计划与运单进度。只投影运段、单号和实际节点时间。 */
import { z } from "zod";
import { Id } from "../../enterprise-contracts";
import { TransportMode, TransportRevision } from "../../transport-resources/contracts";
import type { Waybill } from "../../waybills/contracts";

const At = z.string().datetime(), title = z.string().min(1).max(160);
export const CustomerTransportOrderParams = z.object({ id: Id }).strict();
export const CustomerTransportQuery = z.object({ expectedOrderRevision: TransportRevision,
  offset: z.number().int().min(0).max(1000000).default(0), limit: z.number().int().min(1).max(50).default(20) }).strict();
const Segment = z.object({ id: Id, title, mode: TransportMode, departureFrom: At, departureUntil: At, arrivalUntil: At }).strict();
const progressStates = ["planned", "loaded", "departed", "arrived", "handover", "completed", "cancelled"] as const satisfies readonly Waybill["state"][];
const WaybillProgress = z.object({ id: Id, number: title, state: z.enum(progressStates), planId: Id, planVersion: TransportRevision,
  segmentId: Id, segmentTitle: title, mode: TransportMode, loadedAt: At.nullable(), departedAt: At.nullable(), arrivedAt: At.nullable() }).strict();
export const CustomerTransportProgress = z.object({ orderId: Id, orderRevision: TransportRevision,
  currentPlan: z.object({ id: Id, version: TransportRevision, segments: z.array(Segment).min(1).max(100) }).strict().nullable(),
  waybills: z.array(WaybillProgress).max(50), totalWaybills: z.number().int().nonnegative() }).strict();
export type CustomerTransportProgress = z.infer<typeof CustomerTransportProgress>;
