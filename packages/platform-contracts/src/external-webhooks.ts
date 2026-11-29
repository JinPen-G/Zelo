/** 运输与业务结果分别投影；服务失权、目标改变或时效到期保留原账，不把unknown改成可重发。 */
export const WEBHOOK_MANAGEMENT_PATH = "/platform/webhooks" as const;
export const WEBHOOK_RECEIVER_PATH = "/integrations/webhooks" as const;
export const WEBHOOK_DELIVERY_STATES = ["queued", "sending", "retry_wait", "accepted", "rejected", "unknown", "denied", "expired", "manual"] as const;
export type WebhookDeliveryState = typeof WEBHOOK_DELIVERY_STATES[number];
export interface WebhookConnectionSummary<Definition = unknown> {
  id: string; revision: number; version: number; enabled: boolean; definition: Definition;
  configurationHash: string; signingKeyId: string; previousKeyUntil: string | null;
  createdAt: string; updatedAt: string;
}
export interface WebhookDeliverySummary {
  id: string; connectionId: string; targetVersion: number; eventId: string; state: WebhookDeliveryState;
  attempt: number; expiresAt: string; nextAttemptAt: string | null;
  lastStatus: number | null; reason: string; originalReceiptId: string | null;
  business: "not_observed" | "pending" | "succeeded" | "failed" | "unknown" | "denied";
  recovery: "read_original_result" | "bounded_transport_retry" | "none";
}
export interface WebhookReceiptSummary {
  id: string; connectionId: string; targetVersion: number; deliveryId: string; eventId: string;
  state: "accepted" | "denied" | "unknown" | "succeeded" | "failed";
  receivedAt: string; finishedAt: string | null; recovery: "read_original_result" | "process_received";
}
export interface WebhookPage<T> { items: T[]; nextCursor: string | null }
export interface WebhookOverview<Definition = unknown> {
  items: WebhookConnectionSummary<Definition>[];
  connectors: { id: string; version: number; inbound: boolean; outbound: boolean;
    events: (({ coreId: string } | { format: "zelo-platform-event-1"; source: string }) & { type: string; version: number; fields: string[] })[] }[];
}
