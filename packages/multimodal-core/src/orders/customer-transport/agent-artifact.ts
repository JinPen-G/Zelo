/** 本合同查运成果只释放普通货主进度允许的字段，并绑定执行时的原输入。 */
import { z } from "zod";
import { MultimodalError } from "../../contracts";
import type { CustomerTransportTrackInput } from "./agent";
import { CustomerTransportTaskArtifact, matchesCustomerTransportTracking, transportProgressLimitation, transportTrackingLimitation } from "./task-contracts";
export { CustomerTransportTaskArtifact } from "./task-contracts";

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
    || !complete(page) || segments && (segments.limit !== page.limit || !complete(segments))
    || !matchesCustomerTransportTracking(input.orderId, input.tracking, result.tracking, page.limit)
    || result.limitation !== (input.tracking ? transportTrackingLimitation : transportProgressLimitation)) throw denied();
  return result;
}
