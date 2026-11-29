/** 经营事件的显式出站适配。当前字段与原事实由同根CommerceEvents读取；不接收入站经营写操作。 */
import { ForbiddenException } from "@nestjs/common";
import { isPlatformEvent } from "@rental-os/core-contracts/platform-events";
import { COMMERCE_EVENT_CONTRIBUTION, type CommerceEvents } from "../commerce/commerce-events";
import type { CommerceTransaction } from "../commerce/commerce-store";
import type { WebhookConnector, WebhookTransaction } from "./webhook-store";

export function createCommerceEventWebhookConnector<Tx extends WebhookTransaction & CommerceTransaction>(
  source: Pick<CommerceEvents, "serviceEventFields">): WebhookConnector<Tx> {
  const target = (event: { format?: string; source?: string; type: string; version: number }, objectId: string,
    selected: readonly string[], purpose: "business" | "original_receipt") => {
    const definition = COMMERCE_EVENT_CONTRIBUTION.events.find(value => value.type === event.type && value.version === event.version);
    if (event.format !== "zelo-platform-event-1" || event.source !== "commerce" || !definition
      || selected.some(id => !definition.fields.some(field => field.id === id))) throw new ForbiddenException("经营Webhook事件范围不可用");
    return { kind: "platform" as const, source: "commerce", operation: event.type, version: event.version, objectId, fields: selected, purpose };
  };
  return { id: "commerce.events", version: 1, outbound: true, inbound: false,
    events: COMMERCE_EVENT_CONTRIBUTION.events.map(event => ({ format: "zelo-platform-event-1", source: "commerce",
      type: event.type, version: event.version, fields: event.fields.map(field => field.id) })),
    target: (envelope, purpose) => target(envelope.event, envelope.event.object.id, Object.keys(envelope.event.payload), purpose),
    eventTarget: (event, fields, purpose) => target(event, event.object.objectId, fields, purpose),
    async project(tx, lease, event, selected) {
      if (!isPlatformEvent(event) || event.source !== "commerce") throw new ForbiddenException("经营事件不是Core事件");
      const allowed = await source.serviceEventFields(tx, lease.principal, event);
      if (selected.some(field => !allowed.includes(field))) throw new ForbiddenException("经营事件当前字段权不足");
      return { format: "zelo-platform-event-1", source: "commerce", type: event.type, version: event.version,
        object: { type: event.object.objectType, id: event.object.objectId, revision: event.object.revision },
        payload: Object.fromEntries(selected.map(field => [field, event.payload[field]])) };
    },
    async accept() { throw new ForbiddenException("经营事件适配不接受外部业务写入"); },
    async readOriginalResult() { throw new ForbiddenException("经营Webhook回执仅由原接收方提供"); }
  };
}
