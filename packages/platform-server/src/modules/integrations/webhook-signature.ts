/** Webhook v1签名覆盖原始字节、时间及固定事件/投递/连接版本；不同请求头表示不能被拼成一个身份。
 * HMAC是已登记的消息认证格式，不解析JSON后重新签名，不记录密钥或正文。 */
import { createHmac, timingSafeEqual } from "node:crypto";

export interface WebhookSignatureIdentity {
  keyId: string; timestamp: number; deliveryId: string; eventId: string; connectionId: string; targetVersion: number;
}
export interface WebhookSigningKey { id: string; secret: string; acceptUntil?: Date }
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$(?![\s\S])/;
function canonical(identity: WebhookSignatureIdentity): string {
  if (!uuid.test(identity.keyId) || !uuid.test(identity.deliveryId) || !uuid.test(identity.connectionId)
    || !/^[a-z0-9][a-z0-9_.:-]{0,127}$(?![\s\S])/.test(identity.eventId)
    || !Number.isSafeInteger(identity.timestamp) || identity.timestamp < 1
    || !Number.isSafeInteger(identity.targetVersion) || identity.targetVersion < 1) throw new Error("webhook_signature_identity_invalid");
  return `zelo-webhook-1\n${identity.keyId}\n${identity.timestamp}\n${identity.deliveryId}\n${identity.eventId}\n${identity.connectionId}\n${identity.targetVersion}\n`;
}
export function signWebhook(bytes: Uint8Array, identity: WebhookSignatureIdentity, key: WebhookSigningKey) {
  if (bytes.byteLength > 65536 || identity.keyId !== key.id || !/^[A-Za-z0-9_-]{43}$(?![\s\S])/.test(key.secret)) throw new Error("webhook_signing_key_invalid");
  const signature = createHmac("sha256", Buffer.from(key.secret, "base64url")).update(canonical(identity)).update(bytes).digest("hex");
  return { "x-zelo-key-id": identity.keyId, "x-zelo-timestamp": String(identity.timestamp), "x-zelo-delivery-id": identity.deliveryId,
    "x-zelo-event-id": identity.eventId, "x-zelo-connection-id": identity.connectionId,
    "x-zelo-target-version": String(identity.targetVersion), "x-zelo-signature": `v1=${signature}` };
}
/** 仅定位原回执/密钥版本；返回值未认证，任何状态返回仍须verifyWebhook和当前原范围复权。 */
export function locateWebhookSignature(headers: Readonly<Record<string, string | readonly string[] | undefined>>): WebhookSignatureIdentity {
  const value = (name: string) => { const result = headers[name]; if (typeof result !== "string" || result.length > 200) throw new Error("webhook_signature_header_invalid"); return result; };
  const timestamp = value("x-zelo-timestamp"), version = value("x-zelo-target-version"), signature = value("x-zelo-signature");
  if (!/^[1-9][0-9]{0,12}$/u.test(timestamp) || !/^[1-9][0-9]{0,8}$/u.test(version) || !/^v1=[0-9a-f]{64}$/u.test(signature))
    throw new Error("webhook_signature_header_invalid");
  const identity: WebhookSignatureIdentity = { keyId: value("x-zelo-key-id"), timestamp: Number(timestamp),
    deliveryId: value("x-zelo-delivery-id"), eventId: value("x-zelo-event-id"), connectionId: value("x-zelo-connection-id"), targetVersion: Number(version) };
  canonical(identity);
  return identity;
}
export function verifyWebhook(bytes: Uint8Array, headers: Readonly<Record<string, string | readonly string[] | undefined>>,
  keys: readonly WebhookSigningKey[], now: Date): WebhookSignatureIdentity {
  const identity = locateWebhookSignature(headers), signature = headers["x-zelo-signature"] as string;
  if (Math.abs(now.getTime() / 1000 - identity.timestamp) > 300) throw new Error("webhook_signature_expired");
  const key = keys.find(item => item.id === identity.keyId && (!item.acceptUntil || item.acceptUntil > now));
  if (!key) throw new Error("webhook_signing_key_unavailable");
  const expected = signWebhook(bytes, identity, key)["x-zelo-signature"];
  if (!timingSafeEqual(Buffer.from(expected), Buffer.from(signature))) throw new Error("webhook_signature_invalid");
  return identity;
}
