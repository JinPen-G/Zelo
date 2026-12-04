/** 四个固定附件用途。公开请求不接受存储路径、下载URL、冻结摘要或其他主体。 */
import { z } from "zod";
import { OperationIdSchema, PlanCodeSchema, QuoteNumberSchema } from "./contracts";
import { FleetFileNameSchema, FleetFrozenFileSchema } from "./delivery";
export const FleetFileScopeSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("template"), id: PlanCodeSchema }).strict(),
  z.object({ kind: z.literal("signed"), id: QuoteNumberSchema }).strict(),
  z.object({ kind: z.literal("contract"), id: QuoteNumberSchema }).strict(),
  z.object({ kind: z.literal("signedContract"), id: QuoteNumberSchema }).strict()
]);
export type FleetFileScope = z.infer<typeof FleetFileScopeSchema>;
export const FLEET_FILE_SCENES = { template: "fleet_contract_template", signed: "fleet_signed_quote",
  contract: "fleet_generated_contract", signedContract: "fleet_signed_contract" } as const;
export const BeginFleetFileSchema = z.object({ operationId: OperationIdSchema, fileName: FleetFileNameSchema,
  mimeType: FleetFrozenFileSchema.shape.mimeType, sizeBytes: FleetFrozenFileSchema.shape.sizeBytes }).strict();
export const CompleteFleetFileSchema = z.object({ checksum: FleetFrozenFileSchema.shape.contentHash.optional() }).strict();
