/** 本合同查运成果只释放普通货主进度允许的字段，并绑定执行时的原输入。 */
import { z } from "zod";
import { MultimodalError } from "../../contracts";
import type { CustomerTransportTrackInput } from "./agent";
import { CustomerTransportProgress } from "./contracts";

const progress = CustomerTransportProgress.shape, plan = progress.currentPlan.unwrap().shape;
const bounds = { total: z.number().int().nonnegative(), offset: z.number().int().min(0).max(1000000),
  limit: z.number().int().min(1).max(50), hasMore: z.boolean() };
export const CustomerTransportTaskArtifact = z.object({ kind: z.literal("customer_order"), orderId: progress.orderId,
  orderRevision: progress.orderRevision, currentPlan: z.object({ id: plan.id, version: plan.version,
    segments: z.object({ ...bounds, total: z.number().int().min(1).max(100), offset: z.literal(0), rows: plan.segments.element.array().min(1).max(50) }).strict()
  }).strict().nullable(), page: z.object({ ...bounds, rows: progress.waybills }).strict(),
  observed: z.literal("original_core"), coverage: z.literal("customer_contract_progress"),
  limitation: z.literal("仅本合同的计划、运单状态和实际装发到时间；不提供定位、ETA或签收证明。"),
  manualEntry: z.object({ audience: z.literal("client"), coreId: z.literal("multimodal"), destination: z.object({
    routeId: z.literal("transport-order"), params: z.object({ id: progress.orderId }).strict()
  }).strict() }).strict() }).strict();

export function readCustomerTransportTaskArtifact(raw: unknown, input: z.infer<typeof CustomerTransportTrackInput>) {
  const denied = () => new MultimodalError("denied", "查运成果与原合同、范围或字段用途不符");
  const parsed = CustomerTransportTaskArtifact.safeParse(raw);
  if (!parsed.success) throw denied();
  const result = parsed.data, segments = result.currentPlan?.segments, { page } = result;
  const complete = (view: { rows: readonly { id: string }[]; total: number; offset: number; limit: number; hasMore: boolean }) =>
    view.rows.length === Math.min(view.limit, Math.max(0, view.total - view.offset))
      && new Set(view.rows.map(row => row.id)).size === view.rows.length && view.hasMore === (view.offset + view.limit < view.total);
  if (result.orderId !== input.orderId || result.orderRevision !== input.query.expectedOrderRevision
    || result.manualEntry.destination.params.id !== input.orderId || page.offset !== input.query.offset || page.limit !== input.query.limit
    || !complete(page) || segments && (segments.limit !== page.limit || !complete(segments))) throw denied();
  return result;
}
