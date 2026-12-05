/** 公共供应商出站校验。租户设置沿原HTTPS、DNS和重定向约束，部署许可由服务端环境决定。 */
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { isPublicOutboundAddress } from "./pinned-http";

/**
 * 第三方地址是租户可配置输入，不能直接交给服务端 fetch。
 * 生产环境默认只允许 HTTPS、公网地址；私有对象存储若确实需要，必须由部署方
 * 显式打开 INTEGRATION_ALLOW_PRIVATE_ENDPOINTS，不能由租户请求体自行绕过。
 */
export class UnsafeOutboundUrlError extends Error {}

export interface OutboundUrlOptions {
  allowQuery?: boolean;
  allowPrivateInDevelopment?: boolean;
  productionHosts?: readonly string[];
}

const PRIVATE_HOSTNAMES = new Set([
  "localhost",
  "localhost.localdomain",
  "metadata",
  "metadata.google.internal",
  "instance-data",
  "host.docker.internal"
]);

export function isPrivateOrLocalHost(hostname: string) {
  const normalized = hostname.trim().replace(/\.$/u, "").toLowerCase();
  if (PRIVATE_HOSTNAMES.has(normalized)) return true;
  const address = normalized.replace(/^\[|\]$/gu, "");
  return Boolean(isIP(address)) && !isPublicOutboundAddress(address);
}

function production() {
  return String(process.env.NODE_ENV ?? "").trim().toLowerCase() === "production";
}

export function parseOutboundUrl(value: unknown, label: string, options: OutboundUrlOptions = {}) {
  const raw = String(value ?? "").trim();
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new UnsafeOutboundUrlError(`${label}必须是有效的 HTTP(S) 地址`);
  }
  if (!(["http:", "https:"] as string[]).includes(url.protocol)) {
    throw new UnsafeOutboundUrlError(`${label}只允许使用 HTTP(S) 协议`);
  }
  if (url.username || url.password) {
    throw new UnsafeOutboundUrlError(`${label}不能包含内嵌账号或密码`);
  }
  if (!options.allowQuery && url.search) {
    throw new UnsafeOutboundUrlError(`${label}不能包含查询参数`);
  }
  if (url.hash) {
    throw new UnsafeOutboundUrlError(`${label}不能包含片段标识`);
  }
  const isProduction = production();
  if (isProduction && url.protocol !== "https:") {
    throw new UnsafeOutboundUrlError(`${label}在生产环境必须使用 HTTPS`);
  }
  const privateAllowed = (!isProduction && options.allowPrivateInDevelopment !== false) || String(process.env.INTEGRATION_ALLOW_PRIVATE_ENDPOINTS ?? "").toLowerCase() === "true";
  if (!privateAllowed && isPrivateOrLocalHost(url.hostname)) {
    throw new UnsafeOutboundUrlError(`${label}不能指向本机、内网或云元数据地址`);
  }
  if (isProduction && options.productionHosts && !options.productionHosts.includes(url.hostname.toLowerCase())) {
    throw new UnsafeOutboundUrlError(`${label}不是允许的生产平台地址`);
  }
  return url;
}

/** 配置检查和实际运输共用地址裁定；运输必须连接返回的IP，不能再由fetch重新解析。 */
export async function resolveOutboundUrl(value: unknown, label: string, options: OutboundUrlOptions = {}) {
  const url = parseOutboundUrl(value, label, options);
  const host = url.hostname.replace(/^\[|\]$/gu, "");
  const privateAllowed = (!production() && options.allowPrivateInDevelopment !== false)
    || String(process.env.INTEGRATION_ALLOW_PRIVATE_ENDPOINTS ?? "").toLowerCase() === "true";
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const addresses = isIP(host) ? [{ address: host, family: isIP(host) }] : await Promise.race([
      lookup(host, { all: true, verbatim: true }),
      new Promise<never>((_resolve, reject) => { timer = setTimeout(() => reject(new Error()), 3000); })
    ]);
    if (!addresses.length || addresses.length > 16 || addresses.some(address => !isIP(address.address)
      || !privateAllowed && !isPublicOutboundAddress(address.address)))
      throw new UnsafeOutboundUrlError(`${label}不能解析到本机、保留或内网地址`);
    return { url, address: addresses[0] };
  } catch (error) {
    if (error instanceof UnsafeOutboundUrlError) throw error;
    throw new UnsafeOutboundUrlError(`${label}域名无法安全解析`);
  } finally { if (timer) clearTimeout(timer); }
}

export async function assertOutboundUrl(value: unknown, label: string, options: OutboundUrlOptions = {}) {
  return (await resolveOutboundUrl(value, label, options)).url;
}

export async function validateProviderOutboundUrls(capability: string, provider: string, settings: Record<string, unknown>) {
  const targets: Array<{ key: string; label: string; value: unknown; allowQuery?: boolean; productionHosts?: readonly string[] }> = [];
  if (capability === "payment") {
    if (provider === "alipay") {
      targets.push({ key: "gatewayUrl", label: "支付宝网关地址", value: settings.gatewayUrl, productionHosts: ["openapi.alipay.com"] });
      targets.push({ key: "notifyUrl", label: "支付宝异步通知地址", value: settings.notifyUrl, allowQuery: true });
    } else if (provider === "wechat_pay") {
      if (String(settings.gatewayUrl ?? "").trim()) targets.push({ key: "gatewayUrl", label: "微信支付网关地址", value: settings.gatewayUrl, productionHosts: ["api.mch.weixin.qq.com"] });
      targets.push({ key: "notifyUrl", label: "微信支付通知地址", value: settings.notifyUrl, allowQuery: true });
      if (String(settings.refundNotifyUrl ?? "").trim()) targets.push({ key: "refundNotifyUrl", label: "微信退款通知地址", value: settings.refundNotifyUrl, allowQuery: true });
    }
  } else if (capability === "file" && (provider === "aliyun_oss" || provider === "s3_compatible")) {
    targets.push({ key: "endpoint", label: "对象存储 Endpoint", value: settings.endpoint });
  }
  for (const target of targets) {
    if (!String(target.value ?? "").trim()) continue;
    await assertOutboundUrl(target.value, target.label, { allowQuery: target.allowQuery, productionHosts: target.productionHosts });
  }
}
