/** 公共短信发送、防重放nonce及回执查询。调用者保留业务批准与原outbox，投递unknown只核对原操作。 */
import { Inject, Injectable, ServiceUnavailableException } from "@nestjs/common";
import { createHash, createHmac, randomUUID } from "node:crypto";

/** 原操作的稳定防重放nonce。供应商不保证短信业务幂等；unknown只能查原回执，不能据此重发。 */
export function deterministicNonce(idempotencyKey: string): string {
  const bytes = createHash("sha256").update(`rental-os:sms-nonce:${idempotencyKey}`, "utf8").digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
import type { TenantIntegrationProvider } from "@rental-os/platform-contracts/tenant-integrations";
import { fetchProviderResponse } from "../../common/provider-http";
import { INTEGRATION_DATA_STORE, type TenantSmsDataStore } from "./integration-store";
import { TenantIntegrationService, type TenantIntegrationRuntimeConfig } from "./tenant-integration.service";

import { NotificationDeliveryUnknownError, type NotificationSmsResult, type NotificationDeliveryQueryResult, type VerificationSmsResult } from "../../common/notification-delivery";
export { NotificationDeliveryUnknownError, type NotificationSmsResult, type NotificationDeliveryQueryStatus, type NotificationDeliveryQueryResult, type VerificationSmsResult } from "../../common/notification-delivery";

type JsonRecord = Record<string, unknown>;

const maskPhone = (value: string) => value.length <= 4 ? "****" : `${value.slice(0, 3)}****${value.slice(-4)}`;

function text(value: unknown, field: string) {
  const result = String(value ?? "").trim();
  if (!result) throw new ServiceUnavailableException(`短信平台缺少配置：${field}`);
  return result;
}

function rfc3986(value: string) {
  return encodeURIComponent(value).replace(/[!'()*]/g, (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`);
}

function sha256(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

function hmacSha256(key: string | Buffer, value: string, encoding: "hex" | "buffer" = "hex") {
  const digest = createHmac("sha256", key).update(value).digest();
  return encoding === "buffer" ? digest : digest.toString("hex");
}

function hmacSha1Base64(key: string, value: string) {
  return createHmac("sha1", key).update(value).digest("base64");
}

function aliyunSendDate(value: Date) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(value);
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}${part("month")}${part("day")}`;
}

function checkedPhone(value: string): string {
  if (typeof value !== "string" || !/^\+?[1-9][0-9]{6,14}$/u.test(value))
    throw new ServiceUnavailableException("短信只允许一个有效收件号码");
  return /^1[3-9][0-9]{9}$/u.test(value) ? `+86${value}` : value.startsWith("+") ? value : `+${value}`;
}
function checkedOperation(value: string) {
  if (typeof value !== "string" || !value.trim() || value.length > 191 || /[\r\n\0]/u.test(value))
    throw new ServiceUnavailableException("短信操作缺少有效原操作键");
}
function samePhone(value: unknown, expected: string): boolean {
  try { return typeof value === "string" && checkedPhone(value) === checkedPhone(expected); }
  catch { return false; }
}
const providerCode = (value: unknown) => typeof value === "string" && /^[A-Za-z0-9_.-]{1,100}$/u.test(value) ? value : "UNKNOWN";
const aliyunRejected = new Set(["isv.INVALID_PARAMETERS", "isv.MOBILE_NUMBER_ILLEGAL", "isv.MOBILE_COUNT_OVER_LIMIT",
  "isv.TEMPLATE_MISSING_PARAMETERS", "isv.BUSINESS_LIMIT_CONTROL", "isv.INVALID_JSON_PARAM", "isv.BLACK_KEY_CONTROL_LIMIT",
  "isv.PARAM_LENGTH_LIMIT", "isv.PARAM_NOT_SUPPORT_URL", "isv.AMOUNT_NOT_ENOUGH"]);
const tencentRejected = (code: string) => /^(?:AuthFailure|InvalidParameter|InvalidParameterValue|MissingParameter|UnauthorizedOperation|UnsupportedOperation|RequestLimitExceeded|LimitExceeded|InvalidAction|UnknownParameter|UnsupportedRegion)(?:\.|$)/u.test(code);

@Injectable()
export class TenantIntegrationRuntimeService {
  constructor(
    @Inject(INTEGRATION_DATA_STORE) private readonly prisma: TenantSmsDataStore,
    private readonly integrations: TenantIntegrationService
  ) {}

  protected request(url: string, init: RequestInit, productionHosts: readonly string[], timeoutMs = 8_000) {
    return fetchProviderResponse(url, init, { label: "短信平台请求地址", allowQuery: true,
      productionHosts, timeoutMs, maxResponseBytes: 262_144 });
  }

  /**
   * 只判断当前租户是否有短信默认出口，不读取密钥，也不把“已启用”当成
   * 已通过 live 测试。调用方用它区分开发环境的明确模拟和生产环境的拒绝。
   */
  async hasEnabledProvider(tenantId: string) {
    const row = await this.prisma.tenantIntegrationConfig.findFirst({
      where: { tenantId, capability: "sms", enabled: true, isDefault: true },
      select: { id: true }
    });
    return Boolean(row);
  }

  /**
   * 只做平台连通性验证，不发送任何短信。
   * 阿里云调用模板列表查询，腾讯云调用模板列表查询；两者都不会产生计费投递。
   */
  async testConnection(config: TenantIntegrationRuntimeConfig): Promise<string> {
    if (config.provider === "aliyun_sms") {
      const accessKeyId = text(config.credentials.accessKeyId, "AccessKey ID");
      const accessKeySecret = text(config.credentials.accessKeySecret, "AccessKey Secret");
      const params: Record<string, string> = {
        AccessKeyId: accessKeyId,
        Action: "QuerySmsTemplateList",
        Format: "JSON",
        PageIndex: "1",
        PageSize: "1",
        RegionId: text(config.settings.region, "地域"),
        SignatureMethod: "HMAC-SHA1",
        SignatureNonce: randomUUID(),
        SignatureVersion: "1.0",
        Timestamp: new Date().toISOString().replace(/\.\d{3}Z$/u, "Z"),
        Version: "2017-05-25",
        Signature: ""
      };
      const canonical = Object.keys(params)
        .filter((key) => key !== "Signature")
        .sort()
        .map((key) => `${rfc3986(key)}=${rfc3986(params[key])}`)
        .join("&");
      params.Signature = hmacSha1Base64(`${accessKeySecret}&`, `GET&%2F&${rfc3986(canonical)}`);
      const query = Object.keys(params).sort().map((key) => `${rfc3986(key)}=${rfc3986(params[key])}`).join("&");
      const response = await this.request(`https://dysmsapi.aliyuncs.com/?${query}`, { method: "GET" }, ["dysmsapi.aliyuncs.com"]);
      const body = await this.readJson(response);
      if (!response.ok || body.Code !== "OK") throw new Error("阿里云短信模板查询失败");
      return "已验证阿里云短信连接（仅查询模板，未发送短信）。";
    }

    if (config.provider === "tencent_sms") {
      const secretId = text(config.credentials.secretId, "SecretId");
      const secretKey = text(config.credentials.secretKey, "SecretKey");
      const host = "sms.tencentcloudapi.com";
      const service = "sms";
      const action = "DescribeSmsTemplateList";
      const version = "2021-01-11";
      const timestamp = Math.floor(Date.now() / 1000);
      const payload = JSON.stringify({ International: 0, Limit: 1, Offset: 0 });
      const contentType = "application/json; charset=utf-8";
      const canonicalHeaders = `content-type:${contentType}\nhost:${host}\n`;
      const signedHeaders = "content-type;host";
      const canonicalRequest = `POST\n/\n\n${canonicalHeaders}\n${signedHeaders}\n${sha256(payload)}`;
      const date = new Date(timestamp * 1000).toISOString().slice(0, 10);
      const credentialScope = `${date}/${service}/tc3_request`;
      const stringToSign = `TC3-HMAC-SHA256\n${timestamp}\n${credentialScope}\n${sha256(canonicalRequest)}`;
      const secretDate = hmacSha256(`TC3${secretKey}`, date, "buffer") as Buffer;
      const secretService = hmacSha256(secretDate, service, "buffer") as Buffer;
      const secretSigning = hmacSha256(secretService, "tc3_request", "buffer") as Buffer;
      const signature = hmacSha256(secretSigning, stringToSign);
      const authorization = `TC3-HMAC-SHA256 Credential=${secretId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
      const response = await this.request(`https://${host}`, {
        method: "POST",
        headers: {
          "Content-Type": contentType,
          Host: host,
          "X-TC-Action": action,
          "X-TC-Version": version,
          "X-TC-Region": text(config.settings.region, "地域"),
          "X-TC-Timestamp": String(timestamp),
          "X-TC-RequestClient": "rental-os",
          Authorization: authorization
        },
        body: payload
      }, [host]);
      const body = await this.readJson(response);
      const responseBody = (body.Response ?? {}) as JsonRecord;
      if (!response.ok || responseBody.Error || !Array.isArray(responseBody.DescribeTemplateStatusSet)
        || typeof responseBody.RequestId !== "string" || !responseBody.RequestId.trim())
        throw new Error("腾讯云短信模板查询未返回可信结果");
      return "已验证腾讯云短信连接（仅查询模板，未发送短信）。";
    }
    throw new ServiceUnavailableException("未实现的短信平台适配器");
  }

  async sendVerificationSms(
    tenantId: string,
    phone: string,
    code: string,
    idempotencyKey: string
  ): Promise<VerificationSmsResult> {
    checkedPhone(phone); checkedOperation(idempotencyKey);
    const config = await this.integrations.runtimeConfig("sms", tenantId);
    if (!config) return { configured: false };
    try {
      const externalRequestId = config.provider === "aliyun_sms"
        ? await this.sendAliyun(config, phone, code, idempotencyKey)
        : config.provider === "tencent_sms"
          ? await this.sendTencent(config, phone, code, idempotencyKey)
          : (() => { throw new ServiceUnavailableException("未实现的短信平台适配器"); })();
      await this.tryLog(tenantId, config, "send_verification_sms", "success", {
        phone: maskPhone(phone),
        requestId: idempotencyKey
      }, { externalRequestId });
      return { configured: true, provider: config.provider, externalRequestId };
    } catch (error) {
      const message = error instanceof Error ? error.message : "短信平台调用失败";
      const deliveryStatus = error instanceof NotificationDeliveryUnknownError ? "delivery_uncertain" : "failed";
      await this.tryLog(tenantId, config, "send_verification_sms", deliveryStatus, {
        phone: maskPhone(phone),
        requestId: idempotencyKey
      }, { deliveryStatus }, message);
      throw error instanceof NotificationDeliveryUnknownError || error instanceof ServiceUnavailableException
        ? error
        : new ServiceUnavailableException(`短信发送失败：${message.slice(0, 180)}`);
    }
  }

  /**
   * 发送业务通知短信。模板编码来自经营空间的通知模板版本，变量值只在本次请求体中
   * 传给服务商，外部适配日志只记录变量名，避免把订单号、客户名等业务内容再复制进日志。
   */
  async sendNotificationSms(
    tenantId: string,
    phone: string,
    templateCode: string,
    variables: Record<string, unknown>,
    variableNames: string[],
    idempotencyKey: string
  ): Promise<NotificationSmsResult> {
    checkedPhone(phone); checkedOperation(idempotencyKey);
    const config = await this.integrations.runtimeConfig("sms", tenantId);
    if (!config) return { configured: false };
    const names = [...new Set(variableNames)].slice(0, 20);
    const values = names.map((name) => {
      const value = variables[name];
      if (typeof value === "object" && value !== null) {
        throw new ServiceUnavailableException(`短信模板变量 ${name} 的值无效`);
      }
      const result = value === undefined || value === null ? "" : String(value);
      if (result.length > 191) throw new ServiceUnavailableException(`短信模板变量 ${name} 超出长度限制`);
      return result;
    });
    const code = text(templateCode, "短信服务商模板编码");
    if (!/^[A-Za-z0-9_.-]{1,191}$/u.test(code)) throw new ServiceUnavailableException("短信服务商模板编码格式无效");
    try {
      const externalRequestId = config.provider === "aliyun_sms"
        ? await this.sendAliyunTemplate(config, phone, code, Object.fromEntries(names.map((name, index) => [name, values[index]])), idempotencyKey)
        : config.provider === "tencent_sms"
          ? await this.sendTencentTemplate(config, phone, code, values, idempotencyKey)
          : (() => { throw new ServiceUnavailableException("未实现的短信平台适配器"); })();
      // 服务商已返回确定成功后，适配器审计日志写入失败不能把本次调用改判为失败，
      // 否则上层重试会造成重复短信。投递事实由业务 outbox 另行落库。
      await this.tryLog(tenantId, config, "send_notification_sms", "success", {
        phone: maskPhone(phone),
        templateCode: code,
        variableKeys: names,
        requestId: idempotencyKey
      }, { externalRequestId });
      return { configured: true, provider: config.provider, externalRequestId };
    } catch (error) {
      const message = error instanceof Error ? error.message : "短信平台调用失败";
      const deliveryStatus = error instanceof NotificationDeliveryUnknownError ? "delivery_uncertain" : "failed";
      await this.tryLog(tenantId, config, "send_notification_sms", deliveryStatus, {
        phone: maskPhone(phone),
        templateCode: code,
        variableKeys: names,
        requestId: idempotencyKey
      }, undefined, message);
      throw error instanceof NotificationDeliveryUnknownError || error instanceof ServiceUnavailableException
        ? error
        : new ServiceUnavailableException(`短信发送失败：${message.slice(0, 180)}`);
    }
  }

  /**
   * 查询服务商的最终投递回执。发送接口的成功只代表服务商受理，不能直接当作客户已收到。
   * 查询失败不会被当成“发送失败”；网络结果未知时由上层保留 delivery_uncertain，避免重复发送。
   */
  async queryNotificationDelivery(
    tenantId: string,
    phone: string,
    providerMessageId: string,
    sentAt?: string,
    provider?: TenantIntegrationProvider
  ): Promise<NotificationDeliveryQueryResult> {
    checkedPhone(phone);
    const config = await this.integrations.runtimeConfig("sms", tenantId, provider, { requireLiveTest: false });
    if (!config) throw new ServiceUnavailableException("短信平台尚未配置或未启用");
    const messageId = providerMessageId.trim();
    if (!messageId) throw new ServiceUnavailableException("短信服务商回执号为空，无法查询");
    const sentAtDate = sentAt ? new Date(sentAt) : new Date();
    if (!Number.isFinite(sentAtDate.getTime())) throw new ServiceUnavailableException("短信发送时间无效，无法查询回执");
    const maxAgeMs = config.provider === "aliyun_sms" ? 30 * 24 * 60 * 60 * 1000 : 7 * 24 * 60 * 60 * 1000;
    const ageMs = Date.now() - sentAtDate.getTime();
    if (ageMs < -5 * 60 * 1000 || ageMs > maxAgeMs) {
      throw new NotificationDeliveryUnknownError(
        config.provider === "aliyun_sms"
          ? "阿里云短信回执查询仅支持近期发送记录，请保留服务商回执或配置回调"
          : "腾讯云短信回执查询仅支持近期发送记录，请保留服务商回执或配置回调"
      );
    }
    const messageHash = sha256(messageId).slice(0, 16);
    try {
      const result = config.provider === "aliyun_sms"
        ? await this.queryAliyunDelivery(config, phone, messageId, sentAtDate)
        : config.provider === "tencent_sms"
          ? await this.queryTencentDelivery(config, phone, messageId, sentAtDate)
          : (() => { throw new ServiceUnavailableException("未实现的短信平台适配器"); })();
      await this.tryLog(tenantId, config, "query_notification_sms_delivery", "success", {
        phone: maskPhone(phone),
        providerMessageHash: messageHash
      }, { providerStatus: result.providerStatus, status: result.status });
      return result;
    } catch (error) {
      const message = error instanceof Error ? error.message : "短信回执查询失败";
      await this.tryLog(tenantId, config, "query_notification_sms_delivery", "failed", {
        phone: maskPhone(phone),
        providerMessageHash: messageHash
      }, undefined, message);
      throw error instanceof NotificationDeliveryUnknownError || error instanceof ServiceUnavailableException
        ? error
        : new ServiceUnavailableException(`短信回执查询失败：${message.slice(0, 180)}`);
    }
  }

  private async queryAliyunDelivery(
    config: TenantIntegrationRuntimeConfig,
    phone: string,
    providerMessageId: string,
    sentAt: Date
  ): Promise<NotificationDeliveryQueryResult> {
    const accessKeyId = text(config.credentials.accessKeyId, "AccessKey ID");
    const accessKeySecret = text(config.credentials.accessKeySecret, "AccessKey Secret");
    const params: Record<string, string> = {
      AccessKeyId: accessKeyId,
      Action: "QuerySendDetails",
      BizId: providerMessageId,
      CurrentPage: "1",
      Format: "JSON",
      PageSize: "50",
      PhoneNumber: phone,
      RegionId: text(config.settings.region, "地域"),
      SendDate: aliyunSendDate(sentAt),
      SignatureMethod: "HMAC-SHA1",
      SignatureNonce: randomUUID(),
      SignatureVersion: "1.0",
      Timestamp: new Date().toISOString().replace(/\.\d{3}Z$/u, "Z"),
      Version: "2017-05-25",
      Signature: ""
    };
    const canonical = Object.keys(params)
      .filter((key) => key !== "Signature")
      .sort()
      .map((key) => `${rfc3986(key)}=${rfc3986(params[key])}`)
      .join("&");
    params.Signature = hmacSha1Base64(`${accessKeySecret}&`, `GET&%2F&${rfc3986(canonical)}`);
    const query = Object.keys(params).sort().map((key) => `${rfc3986(key)}=${rfc3986(params[key])}`).join("&");
    let response: Response;
    let body: JsonRecord;
    try {
      response = await this.request(`https://dysmsapi.aliyuncs.com/?${query}`, { method: "GET" }, ["dysmsapi.aliyuncs.com"]);
      body = await this.readJson(response);
    } catch (error) {
      throw error instanceof NotificationDeliveryUnknownError ? error : new NotificationDeliveryUnknownError();
    }
    if (!response.ok || body.Code !== "OK") throw new ServiceUnavailableException("阿里云短信回执查询失败");
    const detailContainer = body.SmsSendDetailDTOs as JsonRecord | undefined;
    const details = Array.isArray(detailContainer?.SmsSendDetailDTO) ? detailContainer.SmsSendDetailDTO as JsonRecord[] : [];
    const matching = details.filter(detail => detail && samePhone(detail.PhoneNum, phone));
    if (details.length && matching.length !== 1) throw new NotificationDeliveryUnknownError("阿里云原收件人的回执无法唯一核定");
    const detail = matching[0];
    if (!detail) return { status: "pending", providerStatus: "PENDING" };
    const sendStatus = Number(detail.SendStatus);
    const errorCode = String(detail.ErrCode ?? "").trim().toUpperCase();
    if (sendStatus === 3 && errorCode === "DELIVERED") {
      return { status: "delivered", providerStatus: errorCode || "DELIVERED", detail: String(detail.ReceiveDate ?? "") || undefined };
    }
    if (sendStatus === 2 && errorCode !== "DELIVERED") {
      return { status: "failed", providerStatus: errorCode || "FAILED", detail: String(detail.ErrCode ?? "") || undefined };
    }
    return { status: "pending", providerStatus: errorCode || "PENDING" };
  }

  private async queryTencentDelivery(
    config: TenantIntegrationRuntimeConfig,
    phone: string,
    providerMessageId: string,
    sentAt: Date
  ): Promise<NotificationDeliveryQueryResult> {
    const secretId = text(config.credentials.secretId, "SecretId");
    const secretKey = text(config.credentials.secretKey, "SecretKey");
    const host = "sms.tencentcloudapi.com";
    const service = "sms";
    const action = "PullSmsSendStatusByPhoneNumber";
    const version = "2021-01-11";
    const timestamp = Math.floor(Date.now() / 1000);
    const start = Math.max(Math.floor(sentAt.getTime() / 1000) - 60, timestamp - 7 * 24 * 60 * 60);
    const payload = JSON.stringify({
      EndTime: timestamp,
      Limit: 100,
      Offset: 0,
      PhoneNumber: checkedPhone(phone),
      BeginTime: start,
      SmsSdkAppId: text(config.settings.smsSdkAppId, "SmsSdkAppId")
    });
    const contentType = "application/json; charset=utf-8";
    const canonicalHeaders = `content-type:${contentType}\nhost:${host}\n`;
    const signedHeaders = "content-type;host";
    const canonicalRequest = `POST\n/\n\n${canonicalHeaders}\n${signedHeaders}\n${sha256(payload)}`;
    const date = new Date(timestamp * 1000).toISOString().slice(0, 10);
    const credentialScope = `${date}/${service}/tc3_request`;
    const stringToSign = `TC3-HMAC-SHA256\n${timestamp}\n${credentialScope}\n${sha256(canonicalRequest)}`;
    const secretDate = hmacSha256(`TC3${secretKey}`, date, "buffer") as Buffer;
    const secretService = hmacSha256(secretDate, service, "buffer") as Buffer;
    const secretSigning = hmacSha256(secretService, "tc3_request", "buffer") as Buffer;
    const signature = hmacSha256(secretSigning, stringToSign);
    const authorization = `TC3-HMAC-SHA256 Credential=${secretId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
    let response: Response;
    let body: JsonRecord;
    try {
      response = await this.request(`https://${host}`, {
        method: "POST",
        headers: {
          "Content-Type": contentType,
          Host: host,
          "X-TC-Action": action,
          "X-TC-Version": version,
          "X-TC-Region": text(config.settings.region, "地域"),
          "X-TC-Timestamp": String(timestamp),
          "X-TC-RequestClient": "rental-os",
          Authorization: authorization
        },
        body: payload
      }, [host]);
      body = await this.readJson(response);
    } catch (error) {
      throw error instanceof NotificationDeliveryUnknownError ? error : new NotificationDeliveryUnknownError();
    }
    const responseBody = (body.Response ?? {}) as JsonRecord;
    const error = responseBody.Error as JsonRecord | undefined;
    if (!response.ok || error) throw new ServiceUnavailableException("腾讯云短信回执查询失败");
    const statuses = Array.isArray(responseBody.PullSmsSendStatusSet) ? responseBody.PullSmsSendStatusSet as JsonRecord[] : [];
    const matching = statuses.filter(item => item && String(item.SerialNo ?? "") === providerMessageId && samePhone(item.PhoneNumber, phone));
    if (matching.length > 1 || statuses.some(item => item && String(item.SerialNo ?? "") === providerMessageId && !samePhone(item.PhoneNumber, phone)))
      throw new NotificationDeliveryUnknownError("腾讯云原收件人或流水号的回执不一致");
    const detail = matching[0];
    if (!detail) return { status: "pending", providerStatus: "PENDING" };
    const reportStatus = String(detail.ReportStatus ?? "").trim().toUpperCase();
    if (reportStatus === "SUCCESS") return { status: "delivered", providerStatus: reportStatus, detail: String(detail.Description ?? "") || undefined };
    if (reportStatus === "FAIL") return { status: "failed", providerStatus: reportStatus, detail: String(detail.Description ?? "") || undefined };
    return { status: "pending", providerStatus: reportStatus || "PENDING" };
  }

  private async sendAliyun(config: TenantIntegrationRuntimeConfig, phone: string, code: string, idempotencyKey: string) {
    return this.sendAliyunTemplate(config, phone, text(config.settings.verificationTemplateCode, "验证码模板编码"), { code }, idempotencyKey);
  }

  private async sendAliyunTemplate(
    config: TenantIntegrationRuntimeConfig,
    phone: string,
    templateCode: string,
    variables: Record<string, string>,
    idempotencyKey: string
  ) {
    const accessKeyId = text(config.credentials.accessKeyId, "AccessKey ID");
    const accessKeySecret = text(config.credentials.accessKeySecret, "AccessKey Secret");
    const params: Record<string, string> = {
      AccessKeyId: accessKeyId,
      Action: "SendSms",
      Format: "JSON",
      PhoneNumbers: phone,
      RegionId: text(config.settings.region, "地域"),
      SignName: text(config.settings.signName, "短信签名"),
      SignatureMethod: "HMAC-SHA1",
      // 防重放不是业务幂等；原调用结果不明时，业务outbox必须停止派发。
      SignatureNonce: deterministicNonce(`${config.id}:${idempotencyKey}`),
      SignatureVersion: "1.0",
      TemplateCode: templateCode,
      TemplateParam: JSON.stringify(variables),
      Timestamp: new Date().toISOString().replace(/\.\d{3}Z$/u, "Z"),
      Version: "2017-05-25",
      Signature: ""
    };
    const canonical = Object.keys(params)
      .filter((key) => key !== "Signature")
      .sort()
      .map((key) => `${rfc3986(key)}=${rfc3986(params[key])}`)
      .join("&");
    const stringToSign = `GET&%2F&${rfc3986(canonical)}`;
    params.Signature = hmacSha1Base64(`${accessKeySecret}&`, stringToSign);
    const query = Object.keys(params).sort().map((key) => `${rfc3986(key)}=${rfc3986(params[key])}`).join("&");
    let response: Response;
    let body: JsonRecord;
    try {
      response = await this.request(`https://dysmsapi.aliyuncs.com/?${query}`, { method: "GET" }, ["dysmsapi.aliyuncs.com"]);
      body = await this.readSmsSendResponse(response);
    } catch (error) {
      if (error instanceof ServiceUnavailableException && !(error instanceof NotificationDeliveryUnknownError)) throw error;
      throw new NotificationDeliveryUnknownError();
    }
    const code = typeof body.Code === "string" ? body.Code.trim() : "";
    const bizId = typeof body.BizId === "string" ? body.BizId.trim() : "";
    if (!code || (code !== "OK" && bizId) || response.status >= 500) {
      throw new NotificationDeliveryUnknownError("阿里云短信应答缺少可信状态或状态与回执矛盾，请核对原操作");
    }
    if (code !== "OK") {
      if (!aliyunRejected.has(code))
        throw new NotificationDeliveryUnknownError("阿里云未确认本次短信未发送，请核对原操作");
      throw new ServiceUnavailableException(`阿里云拒绝短信请求（${providerCode(code)}）`);
    }
    if (!response.ok || !bizId) {
      throw new NotificationDeliveryUnknownError("阿里云短信未返回可确认的成功与原回执号，请核对原操作");
    }
    return bizId;
  }

  private async sendTencent(config: TenantIntegrationRuntimeConfig, phone: string, code: string, idempotencyKey: string) {
    return this.sendTencentTemplate(config, phone, text(config.settings.verificationTemplateId, "验证码模板 ID"), [code], idempotencyKey);
  }

  private async sendTencentTemplate(
    config: TenantIntegrationRuntimeConfig,
    phone: string,
    templateCode: string,
    variableValues: string[],
    idempotencyKey: string
  ) {
    const secretId = text(config.credentials.secretId, "SecretId");
    const secretKey = text(config.credentials.secretKey, "SecretKey");
    const host = "sms.tencentcloudapi.com";
    const service = "sms";
    const action = "SendSms";
    const version = "2021-01-11";
    const timestamp = Math.floor(Date.now() / 1000);
    const payload = JSON.stringify({
      SmsSdkAppId: text(config.settings.smsSdkAppId, "SmsSdkAppId"),
      SignName: text(config.settings.signName, "短信签名"),
      TemplateId: templateCode,
      TemplateParamSet: variableValues,
      PhoneNumberSet: [checkedPhone(phone)]
    });
    const contentType = "application/json; charset=utf-8";
    const canonicalHeaders = `content-type:${contentType}\nhost:${host}\n`;
    const signedHeaders = "content-type;host";
    const canonicalRequest = `POST\n/\n\n${canonicalHeaders}\n${signedHeaders}\n${sha256(payload)}`;
    const date = new Date(timestamp * 1000).toISOString().slice(0, 10);
    const credentialScope = `${date}/${service}/tc3_request`;
    const stringToSign = `TC3-HMAC-SHA256\n${timestamp}\n${credentialScope}\n${sha256(canonicalRequest)}`;
    const secretDate = hmacSha256(`TC3${secretKey}`, date, "buffer") as Buffer;
    const secretService = hmacSha256(secretDate, service, "buffer") as Buffer;
    const secretSigning = hmacSha256(secretService, "tc3_request", "buffer") as Buffer;
    const signature = hmacSha256(secretSigning, stringToSign);
    const authorization = `TC3-HMAC-SHA256 Credential=${secretId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
    let response: Response;
    let body: JsonRecord;
    try {
      response = await this.request(`https://${host}`, {
        method: "POST",
        headers: {
          "Content-Type": contentType,
          Host: host,
          "X-TC-Action": action,
          "X-TC-Version": version,
          "X-TC-Region": text(config.settings.region, "地域"),
          "X-TC-Timestamp": String(timestamp),
          "X-TC-RequestClient": "rental-os",
          Authorization: authorization,
          // 腾讯云 TC3 签名没有客户端可控的请求 id/幂等参数（RequestId 由服务端生成），
          // 这个头只用于自家日志关联，服务商不据此去重；超时重试仍可能重复投递。
          "X-Rental-Idempotency-Key": idempotencyKey
        },
        body: payload
      }, [host]);
      body = await this.readSmsSendResponse(response);
    } catch (error) {
      if (error instanceof ServiceUnavailableException && !(error instanceof NotificationDeliveryUnknownError)) throw error;
      throw new NotificationDeliveryUnknownError();
    }
    const responseBody = body.Response;
    if (!responseBody || typeof responseBody !== "object" || Array.isArray(responseBody)) {
      throw new NotificationDeliveryUnknownError("腾讯云短信应答缺少可信响应，请核对原操作");
    }
    const result = responseBody as JsonRecord;
    if (response.status >= 500) throw new NotificationDeliveryUnknownError("腾讯云短信服务异常，原发送结果未定，请核对原操作");
    if (result.Error !== undefined && result.Error !== null) {
      const error = result.Error as JsonRecord | null;
      if (!error || typeof error !== "object" || Array.isArray(error) || typeof error.Code !== "string" || !error.Code.trim()) {
        throw new NotificationDeliveryUnknownError("腾讯云短信应答缺少明确拒绝依据，请核对原操作");
      }
      if (result.SendStatusSet !== undefined) throw new NotificationDeliveryUnknownError("腾讯云短信拒绝与发送记录并存，请核对原操作");
      if (!tencentRejected(error.Code))
        throw new NotificationDeliveryUnknownError("腾讯云未确认本次短信未发送，请核对原操作");
      throw new ServiceUnavailableException(`腾讯云拒绝短信请求（${providerCode(error.Code)}）`);
    }
    const statuses = result.SendStatusSet;
    if (!response.ok || !Array.isArray(statuses) || statuses.length !== 1 || !statuses[0]
      || typeof statuses[0] !== "object" || Array.isArray(statuses[0])) {
      throw new NotificationDeliveryUnknownError("腾讯云短信未返回本次单收件人的可信发送结果，请核对原操作");
    }
    const status = statuses[0] as JsonRecord;
    const serialNo = typeof status.SerialNo === "string" ? status.SerialNo.trim() : "";
    const code = typeof status.Code === "string" ? status.Code.trim() : undefined;
    if (!code || !samePhone(status.PhoneNumber, phone)) {
      throw new NotificationDeliveryUnknownError("腾讯云短信发送状态不可核定，请核对原操作");
    }
    if (code && code.toLowerCase() !== "ok") {
      if (serialNo) throw new NotificationDeliveryUnknownError("腾讯云短信状态与原回执矛盾，请核对原操作");
      if (!tencentRejected(code))
        throw new NotificationDeliveryUnknownError("腾讯云未确认本次短信未发送，请核对原操作");
      throw new ServiceUnavailableException(`腾讯云拒绝短信请求（${providerCode(code)}）`);
    }
    if (!serialNo) throw new NotificationDeliveryUnknownError("腾讯云未返回可查询的短信流水号，请核对原操作");
    return serialNo;
  }

  /** 原发送响应必须能核定受理状态；解析失败保留原操作，交原投递记录核对。 */
  private async readSmsSendResponse(response: Response): Promise<JsonRecord> {
    let body: unknown;
    try { body = JSON.parse(await response.text()); }
    catch { throw new NotificationDeliveryUnknownError("短信发送应答无法解析，请核对原操作"); }
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new NotificationDeliveryUnknownError("短信发送应答结构无法核定，请核对原操作");
    }
    return body as JsonRecord;
  }

  private async readJson(response: Response): Promise<JsonRecord> {
    return this.readSmsSendResponse(response);
  }

  private async log(
    tenantId: string,
    config: TenantIntegrationRuntimeConfig,
    operation: string,
    status: string,
    requestJson: JsonRecord,
    responseJson?: JsonRecord,
    errorMessage?: string
  ) {
    await this.prisma.externalAdapterLog.create({
      data: {
        tenantId,
        provider: config.provider,
        capability: config.capability,
        operation,
        status,
        requestJson: requestJson as never,
        responseJson: responseJson as never,
        errorMessage: errorMessage?.slice(0, 500)
      }
    });
  }

  /** 审计日志不可用时不能改变已经完成的外部投递结果，也不能把秘密写入日志。 */
  private async tryLog(
    tenantId: string,
    config: TenantIntegrationRuntimeConfig,
    operation: string,
    status: string,
    requestJson: JsonRecord,
    responseJson?: JsonRecord,
    errorMessage?: string
  ) {
    try {
      await this.log(tenantId, config, operation, status, requestJson, responseJson, errorMessage);
    } catch {
      // 业务 outbox 仍会保存投递状态；审计日志故障交给基础设施监控处理。
    }
  }
}
