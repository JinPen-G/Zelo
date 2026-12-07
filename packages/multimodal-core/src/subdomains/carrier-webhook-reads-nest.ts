/** 原普通Guard／ALS与根服务的薄入口；结果和历史只调用同一获权读取器。 */
import { Body, Controller, Header, HttpCode, Inject, Param, Post } from "@nestjs/common";
import type { MultimodalService } from "../service";
import { MULTIMODAL_HTTP_PRINCIPAL, MULTIMODAL_HTTP_SERVICE, invokeMultimodalHttp,
  type MultimodalHttpPrincipalSource } from "./http-runtime";
import { CARRIER_WEBHOOK_READ_HTTP as HTTP, createCarrierWebhookReadHttpHandlers } from "./carrier-webhook-reads-http";

@Controller("cores/multimodal")
export class CarrierWebhookReadsController {
  constructor(@Inject(MULTIMODAL_HTTP_SERVICE) private readonly service: MultimodalService,
    @Inject(MULTIMODAL_HTTP_PRINCIPAL) private readonly principal: MultimodalHttpPrincipalSource) {}

  @Post(HTTP.carrierWebhookOriginal.path) @HttpCode(200) @Header("Cache-Control", "private, no-store")
  carrierWebhookOriginal(@Param() params: unknown, @Body() body: unknown) {
    return invokeMultimodalHttp(this.principal,
      who => createCarrierWebhookReadHttpHandlers(this.service.carrierWebhookReads).carrierWebhookOriginal(who, params, body));
  }
  @Post(HTTP.carrierWebhookHistory.path) @HttpCode(200) @Header("Cache-Control", "private, no-store")
  carrierWebhookHistory(@Param() params: unknown, @Body() body: unknown) {
    return invokeMultimodalHttp(this.principal,
      who => createCarrierWebhookReadHttpHandlers(this.service.carrierWebhookReads).carrierWebhookHistory(who, params, body));
  }
}
