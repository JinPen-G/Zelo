/** 公共事件的受权元数据投影；不复制 Core 事实信封，不默认释放事件字段或原业务正文。 */
export const PLATFORM_EVENT_STATES = ["recorded", "late", "sequence_gap", "unsupported_version"] as const;
export type PlatformEventState = typeof PLATFORM_EVENT_STATES[number];
interface PlatformEventSummaryBase {
  id: string;
  type: string;
  version: number;
  occurredAt: string;
  recordedAt: string;
  state: PlatformEventState;
  /** 只有当前对象读权仍成立时才释放原定位；否则不返回整条记录。 */
  objectType: string;
  objectId: string;
  objectVersion: string;
  sequence: number | null;
  rootEventId: string;
  causeEventId: string | null;
  depth: number;
  handoff: "business_transaction" | "original_receipt";
  replayUntil: string;
}
/** 原Core投影保持原字段；platform分支明确source且没有coreId，不伪造行业归属。 */
export type PlatformEventSummary = PlatformEventSummaryBase & (
  { coreId: string; sourceKind?: "core" } | { sourceKind: "platform"; source: string }
);
export interface PlatformEventPage { rows: PlatformEventSummary[]; nextCursor: string | null }
