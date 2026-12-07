/** 普通原结果和历史使用同源读合同；路径范围重新核对，读取不重投或办理委托。 */
import { z } from "zod";
import type { CorePrincipal } from "@rental-os/core-contracts";
import { Id } from "../enterprise-contracts";
import { CarrierWebhookOriginalResult } from "../integrations/carrier-webhook-results/contracts";
import { CarrierWebhookManagementRequest } from "../integrations/carrier-webhook-management/contracts";
import { CarrierWebhookOperatorHistoryRequest, CarrierWebhookOperatorHistoryRead } from "../integrations/carrier-logistics/webhook-read-contracts";
import type { CarrierWebhookReadApi } from "./carrier-webhook-reads-services";

export const CarrierWebhookReadParams = z.object({ enterpriseId: Id, connectionId: Id }).strict();
export const CarrierWebhookOriginalBody = CarrierWebhookManagementRequest.omit({ enterpriseId: true, connectionId: true });
export const CarrierWebhookHistoryBody = CarrierWebhookOperatorHistoryRequest.omit({ enterpriseId: true, connectionId: true });
const path = "enterprises/:enterpriseId/carrier-webhooks/:connectionId";
const read = { method: "POST", permission: "carrier-integrations:read", purpose: "original_receipt",
  startsNewBusiness: false, audience: "operator", params: CarrierWebhookReadParams } as const;
export const CARRIER_WEBHOOK_READ_HTTP = {
  carrierWebhookOriginal: { ...read, path: `${path}/original`, body: CarrierWebhookOriginalBody,
    response: CarrierWebhookOriginalResult, summary: "核对原委托Webhook投递与接收结果" },
  carrierWebhookHistory: { ...read, path: `${path}/history`, body: CarrierWebhookHistoryBody,
    response: CarrierWebhookOperatorHistoryRead, summary: "读取原合同Webhook的有界历史窗口" }
} as const;

export function createCarrierWebhookReadHttpHandlers(service: CarrierWebhookReadApi) {
  return {
    carrierWebhookOriginal(principal: CorePrincipal, raw: unknown, body: unknown) {
      const params = CarrierWebhookReadParams.parse(raw), value = CarrierWebhookOriginalBody.parse(body);
      return service.original(principal, CarrierWebhookManagementRequest.parse({ ...value, ...params }));
    },
    carrierWebhookHistory(principal: CorePrincipal, raw: unknown, body: unknown) {
      const params = CarrierWebhookReadParams.parse(raw), value = CarrierWebhookHistoryBody.parse(body);
      return service.history(principal, CarrierWebhookOperatorHistoryRequest.parse({ ...value, ...params }));
    }
  };
}
