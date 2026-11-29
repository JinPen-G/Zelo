/** 跨Core管理输入与公开路径；运行时校验和OpenAPI复用同一schema。 */
import { z } from "zod";
import { automationOpenApiSchema } from "./automation-http";
import { CollaborationIdSchema, CollaborationReferenceSchema, CollaborationRevisionSchema, SaveCollaborationMappingSchema } from "./collaboration";
import { CoreEventNameSchema } from "./events";
export const COLLABORATION_HTTP_PATH = "/platform/collaboration";
export const COLLABORATION_PERMISSION = "system:integration:manage";
export const COLLABORATION_REQUESTS = {
  Save: SaveCollaborationMappingSchema,
  MappingQuery: z.object({ definitionId: CoreEventNameSchema, definitionVersion: CollaborationRevisionSchema,
    source: CollaborationReferenceSchema, cursor: CollaborationIdSchema.optional() }).strict(),
  SelectMapping: z.object({ revision: CollaborationRevisionSchema, mappingId: CollaborationIdSchema, mappingRevision: CollaborationRevisionSchema }).strict(),
  Step: z.object({ stepId: CoreEventNameSchema, action: z.enum(["resume", "reconcile"]) }).strict(),
  History: z.object({ beforeRevision: z.number().int().min(1).max(2_000_000_001).optional() }).strict(),
  Cursor: z.object({ cursor: CollaborationIdSchema.optional() }).strict(),
  Read: z.object({ purpose: z.enum(["business", "original_receipt"]).optional() }).strict()
} as const;
export function collaborationOpenApiSchema(schema: z.ZodTypeAny): Record<string, unknown> {
  if (schema === SaveCollaborationMappingSchema) return { ...automationOpenApiSchema(SaveCollaborationMappingSchema.innerType()),
    "x-runtime-validation": "新关联expectedRevision=0且不含id；修正必须id和expectedRevision>0；两端当前租户/版本由原Core验证" };
  return automationOpenApiSchema(schema);
}
