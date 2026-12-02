/** 经营者Stripe官方测试模式运输。仅api.stripe.com、test key、固定API版本；
 * 沿原fetchJson网络/unknown与签名工具，不改租户实款运输，不维护资金或订阅账。 */
import { BadRequestException, ServiceUnavailableException } from "@nestjs/common";
import { fetchJson, PaymentProviderUnknownError, PaymentProviderHttpError, PaymentProviderDefinitiveError } from "../integrations/payment-provider-transport";
import { verifyStripeSignature } from "../integrations/stripe-signature";
import type { CommerceConfigRuntime } from "./commerce-config.service";
import type { CommerceMoney } from "@rental-os/platform-contracts/commerce";
import { commerceMoney } from "./commerce-policy";

type Json = Record<string, unknown>;
export interface CommerceStripePaymentInput {
  id: string; tenantId: string; invoiceId: string; amount: CommerceMoney; createdAt: Date;
}
export interface CommerceStripePaymentObservation {
  sessionId: string; paymentIntentId: string | null; state: "pending" | "succeeded" | "failed";
  checkoutUrl: string | null;
}
export interface CommerceStripeRefundInput {
  id: string; paymentId: string; paymentIntentId: string; amount: CommerceMoney;
}
export interface CommerceStripeRefundObservation { id: string; state: "pending" | "succeeded" | "failed"; }
export interface CommerceStripeTransport {
  create(config: CommerceConfigRuntime, input: CommerceStripePaymentInput): Promise<CommerceStripePaymentObservation>;
  payment(config: CommerceConfigRuntime, input: CommerceStripePaymentInput, sessionId: string | null): Promise<CommerceStripePaymentObservation | null>;
  refund(config: CommerceConfigRuntime, input: CommerceStripeRefundInput): Promise<CommerceStripeRefundObservation>;
  refundResult(config: CommerceConfigRuntime, input: CommerceStripeRefundInput, refundId: string | null): Promise<CommerceStripeRefundObservation | null>;
}
const object = (value: unknown): Json => {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new PaymentProviderUnknownError("Stripe原对象格式无法核对");
  return value as Json;
};
const metadata = (row: Json) => object(row.metadata);
const providerId = (value: unknown, kind: "cs_test" | "pi" | "re" | "evt") => {
  if (typeof value !== "string" || !new RegExp(`^${kind}_[A-Za-z0-9]+$`, "u").test(value)) throw new PaymentProviderUnknownError("Stripe原对象ID无法核对");
  return value;
};
export class CommerceStripeTestTransport implements CommerceStripeTransport {
  private async request(config: CommerceConfigRuntime, method: "GET" | "POST", path: string, form?: URLSearchParams, idempotency?: string): Promise<Json> {
    const key = config.stripeTest?.secretKey;
    if (!key || !/^(?:sk|rk|rkcs)_test_[A-Za-z0-9]+$/u.test(key)) throw new ServiceUnavailableException("缺少经营者Stripe官方测试密钥，不能使用租户实款配置");
    const headers: Record<string, string> = { Authorization: `Bearer ${key}`, "Stripe-Version": "2024-06-20" };
    if (form) headers["Content-Type"] = "application/x-www-form-urlencoded";
    if (idempotency) headers["Idempotency-Key"] = idempotency;
    try { return await fetchJson(`https://api.stripe.com${path}`, { method, headers, ...(form ? { body: form.toString() } : {}) }); }
    catch (error) {
      // 仅原POST明确拒绝可释放占用；POST后的GET失败不能反推付款没有发生。
      if (method === "POST" && error instanceof PaymentProviderHttpError && [400, 401, 403, 404].includes(error.status))
        throw new PaymentProviderDefinitiveError(`stripe_post_${error.status}`, "Stripe明确拒绝本次新操作");
      throw error;
    }
  }
  private bind(input: CommerceStripePaymentInput, config: CommerceConfigRuntime) {
    commerceMoney(input.amount);
    return { paymentId: input.id, tenantId: input.tenantId, invoiceId: input.invoiceId, configId: config.id };
  }
  private checkMetadata(row: Json, expected: Record<string, string>) {
    const saved = metadata(row);
    if (Object.entries(expected).some(([key, value]) => saved[key] !== value)) throw new PaymentProviderUnknownError("Stripe原对象与经营操作绑定不一致");
  }
  private async observe(config: CommerceConfigRuntime, input: CommerceStripePaymentInput, row: Json): Promise<CommerceStripePaymentObservation> {
    const id = providerId(row.id, "cs_test");
    if (row.object !== "checkout.session" || row.livemode !== false || row.mode !== "payment"
      || row.currency !== input.amount.currency.toLowerCase() || String(row.amount_total) !== input.amount.amountMinor)
      throw new PaymentProviderUnknownError("Stripe原测试订单的模式、金额或币种无法核对");
    this.checkMetadata(row, this.bind(input, config));
    let url: string | null = null;
    if (typeof row.url === "string") {
      const parsed = new URL(row.url);
      if (parsed.protocol !== "https:" || parsed.hostname !== "checkout.stripe.com" || parsed.username || parsed.password)
        throw new PaymentProviderUnknownError("Stripe原Checkout地址不符合受控来源");
      url = parsed.toString();
    }
    if (row.payment_status === "paid") {
      const intentId = providerId(typeof row.payment_intent === "string" ? row.payment_intent : object(row.payment_intent).id, "pi");
      const intent = await this.request(config, "GET", `/v1/payment_intents/${encodeURIComponent(intentId)}`);
      if (intent.id !== intentId || intent.livemode !== false || intent.status !== "succeeded"
        || intent.currency !== "usd" || String(intent.amount_received) !== input.amount.amountMinor)
        throw new PaymentProviderUnknownError("Stripe原付款尚未取得相同模式和精确金额的成功结果");
      this.checkMetadata(intent, this.bind(input, config));
      return { sessionId: id, paymentIntentId: intentId, state: "succeeded", checkoutUrl: null };
    }
    if (row.status === "expired" && row.payment_status === "unpaid") return { sessionId: id, paymentIntentId: null, state: "failed", checkoutUrl: null };
    if (row.status !== "open" && row.status !== "complete") throw new PaymentProviderUnknownError("Stripe原Checkout状态未知");
    return { sessionId: id, paymentIntentId: null, state: "pending", checkoutUrl: url };
  }
  async create(config: CommerceConfigRuntime, input: CommerceStripePaymentInput) {
    if (BigInt(input.amount.amountMinor) < 50n) throw new BadRequestException("Stripe美元测试付款最小50美分；更小差额须用明确人工办理政策");
    const binding = this.bind(input, config), success = new URL(`/platform/commerce/invoices/${encodeURIComponent(input.invoiceId)}`, config.publicBaseUrl), cancel = new URL(success);
    success.searchParams.set("invoice", input.invoiceId); cancel.searchParams.set("invoice", input.invoiceId);
    const form = new URLSearchParams({ mode: "payment", "payment_method_types[0]": "card", client_reference_id: input.id,
      success_url: success.toString(), cancel_url: cancel.toString(),
      "line_items[0][price_data][currency]": "usd", "line_items[0][price_data][unit_amount]": input.amount.amountMinor,
      "line_items[0][price_data][product_data][name]": "Zelo SaaS 测试账单", "line_items[0][quantity]": "1" });
    for (const [key, value] of Object.entries(binding)) { form.set(`metadata[${key}]`, value); form.set(`payment_intent_data[metadata][${key}]`, value); }
    const row = await this.request(config, "POST", "/v1/checkout/sessions", form, `zelo-commerce-payment-${input.id}`);
    return this.observe(config, input, row);
  }
  async payment(config: CommerceConfigRuntime, input: CommerceStripePaymentInput, sessionId: string | null) {
    if (sessionId) return this.observe(config, input, await this.request(config, "GET", `/v1/checkout/sessions/${providerId(sessionId, "cs_test")}`));
    // 创建失应答只做有界原对象查找；即使未找到，也不证明未创建，不重新POST。
    const params = new URLSearchParams({ limit: "100", "created[gte]": String(Math.floor(input.createdAt.getTime() / 1000) - 60) });
    let found: Json | null = null;
    for (let page = 0; page < 5; page++) {
      const result = await this.request(config, "GET", `/v1/checkout/sessions?${params}`);
      if (!Array.isArray(result.data)) throw new PaymentProviderUnknownError();
      for (const raw of result.data) {
        const row = object(raw), meta = object(row.metadata ?? {});
        if (meta.paymentId === input.id) { if (found && found.id !== row.id) throw new PaymentProviderUnknownError("Stripe原操作出现多对象，需人工核对"); found = row; }
      }
      if (!result.has_more) return found ? this.observe(config, input, found) : null;
      const last = object(result.data.at(-1)); params.set("starting_after", providerId(last.id, "cs_test"));
    }
    throw new PaymentProviderUnknownError("Stripe原对象查询超出有界窗口，需经营者按原操作核对");
  }
  private async checkRefundParent(config: CommerceConfigRuntime, input: CommerceStripeRefundInput) {
    const parent = await this.request(config, "GET", `/v1/payment_intents/${providerId(input.paymentIntentId, "pi")}`);
    if (parent.livemode !== false || parent.id !== input.paymentIntentId || parent.status !== "succeeded" || parent.currency !== "usd"
      || metadata(parent).paymentId !== input.paymentId || BigInt(String(parent.amount_received)) < BigInt(input.amount.amountMinor))
      throw new PaymentProviderUnknownError("Stripe退款原付款绑定或测试模式不可核对");
  }
  private refundObservation(input: CommerceStripeRefundInput, row: Json): CommerceStripeRefundObservation {
    const id = providerId(row.id, "re");
    if (row.object !== "refund" || row.payment_intent !== input.paymentIntentId || row.currency !== "usd" || String(row.amount) !== input.amount.amountMinor)
      throw new PaymentProviderUnknownError("Stripe原退款金额或付款关联不一致");
    this.checkMetadata(row, { refundId: input.id, paymentId: input.paymentId });
    const state = row.status === "succeeded" ? "succeeded" : ["failed", "canceled"].includes(String(row.status)) ? "failed"
      : ["pending", "requires_action"].includes(String(row.status)) ? "pending" : null;
    if (!state) throw new PaymentProviderUnknownError("Stripe原退款状态未知");
    return { id, state };
  }
  async refund(config: CommerceConfigRuntime, input: CommerceStripeRefundInput) {
    commerceMoney(input.amount); await this.checkRefundParent(config, input);
    const form = new URLSearchParams({ payment_intent: input.paymentIntentId, amount: input.amount.amountMinor,
      "metadata[refundId]": input.id, "metadata[paymentId]": input.paymentId });
    return this.refundObservation(input, await this.request(config, "POST", "/v1/refunds", form, `zelo-commerce-refund-${input.id}`));
  }
  async refundResult(config: CommerceConfigRuntime, input: CommerceStripeRefundInput, refundId: string | null) {
    await this.checkRefundParent(config, input);
    if (refundId) return this.refundObservation(input, await this.request(config, "GET", `/v1/refunds/${providerId(refundId, "re")}`));
    const query = new URLSearchParams({ payment_intent: input.paymentIntentId, limit: "100" });
    const result = await this.request(config, "GET", `/v1/refunds?${query}`);
    if (!Array.isArray(result.data) || result.has_more) throw new PaymentProviderUnknownError("退款查询超出有界窗口，请按原操作核对");
    const matches = result.data.map(object).filter(row => object(row.metadata ?? {}).refundId === input.id);
    if (matches.length > 1) throw new PaymentProviderUnknownError("原退款操作出现多对象，需人工核对");
    return matches[0] ? this.refundObservation(input, matches[0]) : null;
  }
}

export function verifyCommerceStripeWebhook(config: CommerceConfigRuntime, payload: Buffer, signature: string) {
  if (!config.stripeTest || payload.length > 262144 || !verifyStripeSignature({ payload, header: signature, secret: config.stripeTest.webhookSecret }))
    throw new BadRequestException("Stripe测试回调签名或时效无效");
  let event: Json;
  try { event = object(JSON.parse(payload.toString("utf8"))); } catch { throw new BadRequestException("Stripe测试回调格式无效"); }
  if (event.livemode !== false) throw new BadRequestException("实款事件不能进入商业沙箱");
  const id = providerId(event.id, "evt"), data = object(object(event.data).object);
  if (typeof event.type !== "string") throw new BadRequestException("Stripe事件类型无效");
  return { id, type: event.type, object: data };
}
