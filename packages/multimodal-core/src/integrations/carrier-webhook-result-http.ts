/** 原服务凭据查询委托Webhook结果；静态绑定原事件读权，不派发委托、不发送或重投。 */
import { HttpException } from "@nestjs/common";
import { ZodError } from "zod";
import type { ServiceHttpOperation } from "@rental-os/platform-server/service-identities";
import { MultimodalError } from "../contracts";
import type { CarrierSourceNative } from "./carrier-sources/ports";
import { CARRIER_WEBHOOK_OPERATION } from "./carrier-webhooks/contracts";
import { CarrierWebhookOriginalResult, CarrierWebhookResultRequest } from "./carrier-webhook-results/contracts";
import type { createCarrierWebhookResultReader } from "./carrier-webhook-results/service";

export const CARRIER_WEBHOOK_RESULT_HTTP = {
  operation: CARRIER_WEBHOOK_OPERATION.id, version: CARRIER_WEBHOOK_OPERATION.version,
  method: "POST", path: "/api/integrations/services/multimodal/commission.issued/v1",
  summary: "读取原委托Webhook的投递、接收及业务结果",
  description: "仅按原投递、事件、连接及目标版本读取；使用原commission.issued服务范围和original_receipt用途，逐合同和字段复权。接收回执不等于委托完成；unknown只回读原引用，不重投。",
  body: CarrierWebhookResultRequest, response: CarrierWebhookOriginalResult
} as const;

function failure(error: unknown): never {
  if (error instanceof ZodError) throw new HttpException({ code: "input_invalid", message: "请核对原Webhook结果定位与字段" }, 400);
  if (error instanceof MultimodalError) throw new HttpException({ code: error.code, message: error.message },
    error.code === "denied" ? 403 : error.code === "not_found" ? 404 : 409);
  throw error;
}

export function createCarrierWebhookResultOperation<Native extends CarrierSourceNative>(
  reader: ReturnType<typeof createCarrierWebhookResultReader<Native>>
): ServiceHttpOperation<Native> {
  return {
    coreId: "multimodal", operation: CARRIER_WEBHOOK_OPERATION.id, version: CARRIER_WEBHOOK_OPERATION.version,
    parse(input) {
      try {
        const value = CarrierWebhookResultRequest.parse(input);
        return { value, target: { objectId: value.contractId, fields: value.fields, purpose: "original_receipt" } };
      } catch (error) { return failure(error); }
    },
    async invoke(native, lease, input) {
      try { return await reader.readIn(native, lease, input); } catch (error) { return failure(error); }
    }
  };
}
