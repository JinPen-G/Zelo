/** 支付宝同步响应按原始JSON节点验RSA2；不重排/重序列化签名字节，也不从未验签正文取得资金结论。 */
import { createVerify } from "node:crypto";

export function verifyAlipayResponse(raw: string, responseKey: string, publicKey: string): Record<string, unknown> {
  const envelope = JSON.parse(raw) as Record<string, unknown>;
  if (!envelope || typeof envelope !== "object" || Array.isArray(envelope)) throw new Error("alipay_response_invalid");
  // JSON.parse会吞掉同名字段；在提取原文时拒绝重复，保证验签对象和业务读取对象完全一致。
  const ranges = new Map<string, string>();
  let cursor = 0;
  const space = () => { while (/\s/u.test(raw[cursor] ?? "") && cursor < raw.length) cursor++; };
  const stringEnd = () => {
    if (raw[cursor++] !== '"') throw new Error("alipay_response_invalid");
    while (cursor < raw.length) {
      const char = raw[cursor++];
      if (char === "\\") cursor++;
      else if (char === '"') return;
    }
    throw new Error("alipay_response_invalid");
  };
  space(); if (raw[cursor++] !== "{") throw new Error("alipay_response_invalid");
  space();
  while (raw[cursor] !== "}") {
    const keyStart = cursor; stringEnd();
    const key = JSON.parse(raw.slice(keyStart, cursor)) as string;
    if (ranges.has(key)) throw new Error("alipay_response_duplicate");
    space(); if (raw[cursor++] !== ":") throw new Error("alipay_response_invalid");
    space(); const start = cursor; let depth = 0;
    while (cursor < raw.length) {
      const char = raw[cursor];
      if (char === '"') { stringEnd(); continue; }
      if (!depth && (char === "," || char === "}")) break;
      if (char === "{" || char === "[") depth++;
      if (char === "}" || char === "]") depth--;
      cursor++;
    }
    ranges.set(key, raw.slice(start, cursor).trimEnd());
    space(); if (raw[cursor] === "}") break;
    if (raw[cursor++] !== ",") throw new Error("alipay_response_invalid");
    space();
  }
  const content = ranges.get(responseKey), signature = envelope.sign;
  if (!content || typeof signature !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/u.test(signature)
    || envelope.sign_type !== undefined && envelope.sign_type !== "RSA2"
    || [...ranges.keys()].some(key => key.endsWith("_response") && key !== responseKey))
    throw new Error("alipay_response_signature_missing");
  const result = envelope[responseKey];
  if (!result || typeof result !== "object" || Array.isArray(result)) throw new Error("alipay_response_invalid");
  const verifier = createVerify("RSA-SHA256");
  verifier.update(content, "utf8"); verifier.end();
  if (!verifier.verify(publicKey.replace(/\\n/gu, "\n"), signature, "base64")) throw new Error("alipay_response_signature_invalid");
  return envelope;
}
