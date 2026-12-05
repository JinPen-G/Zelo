/** 运输、资源和客户评价仅由各原业务域供给带来源的事实；Core报表负责去重和计算，不保存第二份业务账。 */
import { z } from "zod";
import { BillingDecimal, BillingMoney } from "../billing/contracts";
import { BusinessReference } from "../settlements/contracts";
import { PerformanceWeights, ReportMode, ReportReference, ReportWindow, ReportingId } from "./contracts";
const DateTime = z.string().datetime();
export const ReportingBusinessFact = z.object({ enterpriseId: ReportingId, business: BusinessReference, customerId: ReportingId, routeId: ReportingId.nullable(),
  originRegion: z.string().nullable(), destinationRegion: z.string().nullable(), plannedModes: z.array(ReportMode), actualModes: z.array(ReportMode),
  sourceVersion: z.string().min(1), createdAt: DateTime, effectiveAt: DateTime.nullable(), departedAt: DateTime.nullable(), completedAt: DateTime.nullable(),
  state: z.enum(["active", "cancelled", "terminated", "completed"]), hasInTransit: z.boolean().nullable(), hasWaiting: z.boolean().nullable(),
  customerMaster: z.boolean(), onlineAccepted: z.boolean(), transactionGross: BillingMoney.nullable(), costComplete: z.boolean().nullable(),
  incomeCostBasisCompatible: z.boolean().nullable() }).strict();
export type ReportingBusinessFact = z.infer<typeof ReportingBusinessFact>;
export const ReportingFreightFact = z.object({ reference: ReportReference, business: BusinessReference, at: DateTime,
  kind: z.enum(["first_received", "finally_delivered", "published", "route_adopted"]), quantityTonnes: BillingDecimal.nullable(), region: z.string().nullable() }).strict();
export const ReportingSegmentFact = z.object({ reference: ReportReference, business: BusinessReference, mode: ReportMode, departedAt: DateTime.nullable(), arrivedAt: DateTime.nullable(),
  actualTonnes: BillingDecimal.nullable(), actualDistanceKm: BillingDecimal.nullable(), fuelQuantity: BillingDecimal.nullable(), fuelUnit: z.string().nullable(), empty: z.boolean().nullable() }).strict();
export const ReportingCapacityFact = z.object({ reference: ReportReference, resourceId: z.string().min(1), mode: ReportMode, unit: z.string().min(1), window: ReportWindow,
  confirmedSupply: BillingDecimal.nullable(), unavailable: BillingDecimal.nullable(), confirmedOccupied: BillingDecimal.nullable() }).strict();
export const ReportingTransferFact = z.object({ reference: ReportReference, business: BusinessReference, nodeId: ReportingId,
  enteredAt: DateTime.nullable(), exitedAt: DateTime.nullable(), processingStartedAt: DateTime.nullable(), processingEndedAt: DateTime.nullable(),
  handledTonnes: BillingDecimal.nullable(), occupancy: BillingDecimal.nullable(), occupancyUnit: z.string().nullable(), confirmedException: z.boolean() }).strict();
export const ReportingPerformanceFact = z.object({ reference: ReportReference, subjectId: z.string().min(1), subjectKind: z.enum(["driver", "carrier"]), taskId: z.string().min(1),
  business: BusinessReference.nullable(), at: DateTime, completed: z.boolean(), onTime: z.boolean().nullable(), safety: z.enum(["none", "confirmed", "disputed", "unknown"]),
  damage: z.enum(["none", "confirmed", "disputed", "unknown"]), rating: z.number().int().min(0).max(5).nullable() }).strict();
export const ReportingTripFact = z.object({ reference: ReportReference, mode: ReportMode, businesses: z.array(BusinessReference), completedAt: DateTime,
  loadingVerified: z.boolean(), emptyThroughout: z.boolean().nullable(), emptyDistanceKm: BillingDecimal.nullable(),
  consumption: z.array(z.object({ unit: z.string().min(1).max(80), quantity: BillingDecimal.nullable() }).strict()) }).strict();
const Coverage = z.enum(["complete", "incomplete", "unavailable"]);
export const ReportingDataset = z.object({ tenantId: z.string().min(1), enterpriseIds: z.array(ReportingId), cutoff: DateTime, sourceVersion: z.string().min(1),
  coverage: z.object({ businesses: Coverage, freight: Coverage, segments: Coverage, capacities: Coverage, transfers: Coverage, performance: Coverage, trips: Coverage.default("unavailable") }).strict(),
  businesses: z.array(ReportingBusinessFact), freight: z.array(ReportingFreightFact), segments: z.array(ReportingSegmentFact), capacities: z.array(ReportingCapacityFact),
  transfers: z.array(ReportingTransferFact), performance: z.array(ReportingPerformanceFact), trips: z.array(ReportingTripFact).default([]), weights: PerformanceWeights.nullable(), missing: z.array(z.string()) }).strict();
export type ReportingDataset = z.infer<typeof ReportingDataset>;
