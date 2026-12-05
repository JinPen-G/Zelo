/** Webhook/联邦发现的有界出站传输。配置和每次请求均核地址，连接固定到本次核定IP，不跟重定向。
 * 独占验收内网例外只能由宿主源码给出精确origin及IP；任何环境变量或租户字段都不能放宽它。 */
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { OutboundHttpError as IntegrationTransportError, requestPinnedHttp, isPublicOutboundAddress } from "../../common/pinned-http";
export { OutboundHttpError as IntegrationTransportError } from "../../common/pinned-http";
export type { OutboundHttpCode as IntegrationTransportCode } from "../../common/pinned-http";

export interface StaticIntegrationNetworkPolicy {
  /** 仅用于受控独占宿主；不支持网段、通配域名、环境开关或请求体传入。 */
  readonly isolatedEndpoints?: readonly { readonly origin: string; readonly addresses: readonly string[] }[];
}
export interface IntegrationHttpResult { status: number; headers: Headers; bytes: Buffer }
export const isPublicIntegrationAddress = isPublicOutboundAddress;
const hostname = (url: URL) => url.hostname.replace(/^\[|\]$/gu, "");

export class IntegrationHttpTransport {
  private readonly exceptions: ReadonlyMap<string, readonly string[]>;
  constructor(policy: StaticIntegrationNetworkPolicy = {}) {
    const endpoints = policy.isolatedEndpoints ?? [];
    if (endpoints.length > 8) throw new Error("integration_isolated_policy_limit");
    const entries = endpoints.map(endpoint => {
      const url = new URL(endpoint.origin);
      if (url.origin !== endpoint.origin || !["https:", "http:"].includes(url.protocol) || url.username || url.password
        || url.search || url.hash || !endpoint.addresses.length || endpoint.addresses.length > 8
        || endpoint.addresses.some(address => !isIP(address))) throw new Error("integration_isolated_policy_invalid");
      return [url.origin, Object.freeze([...endpoint.addresses])] as const;
    });
    if (new Set(entries.map(([origin]) => origin)).size !== entries.length) throw new Error("integration_isolated_policy_duplicate");
    this.exceptions = new Map(entries);
  }
  parse(value: string, allowedOrigins?: readonly string[]): URL {
    let url: URL;
    try { url = new URL(value); } catch { throw new IntegrationTransportError("address_denied", false); }
    const isolated = this.exceptions.has(url.origin), host = hostname(url).toLowerCase();
    if (value.length > 2048 || url.username || url.password || url.hash || /[\r\n\0\\]/u.test(value)
      || !["https:", "http:"].includes(url.protocol) || !isolated && (url.protocol !== "https:" || Boolean(url.port))
      || !isolated && (host.endsWith(".") || !host.includes(".") && !isIP(host)
        || /(?:^|\.)(?:localhost|local|internal|test|invalid|example|onion)$/u.test(host)
        || Boolean(isIP(host)) && !isPublicIntegrationAddress(host))
      || allowedOrigins && !allowedOrigins.includes(url.origin)) throw new IntegrationTransportError("address_denied", false);
    return url;
  }
  async validate(value: string, allowedOrigins?: readonly string[]): Promise<URL> {
    const url = this.parse(value, allowedOrigins);
    await this.resolve(url);
    return url;
  }
  private async resolve(url: URL): Promise<{ address: string; family: number }> {
    const host = hostname(url), isolated = this.exceptions.get(url.origin);
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const addresses = isIP(host) ? [{ address: host, family: isIP(host) }] : await Promise.race([
        lookup(host, { all: true, verbatim: true }),
        new Promise<never>((_resolve, reject) => { timer = setTimeout(() => reject(new Error()), 3000); })
      ]);
      if (!addresses.length || addresses.length > 16 || addresses.some(value => isolated
        ? !isolated.includes(value.address) : !isPublicIntegrationAddress(value.address)))
        throw new IntegrationTransportError("address_denied", false);
      return addresses[0];
    } catch (error) {
      throw error instanceof IntegrationTransportError ? error : new IntegrationTransportError("resolution_failed", false);
    } finally { if (timer) clearTimeout(timer); }
  }
  async request(input: { url: string; method: "GET" | "POST"; headers?: Readonly<Record<string, string>>;
    body?: Uint8Array; allowedOrigins: readonly string[]; timeoutMs?: number; maxResponseBytes?: number }): Promise<IntegrationHttpResult> {
    const url = this.parse(input.url, input.allowedOrigins), address = await this.resolve(url);
    const timeout = input.timeoutMs ?? 10_000, limit = input.maxResponseBytes ?? 262_144;
    if (!Number.isInteger(timeout) || timeout < 100 || timeout > 30_000 || !Number.isInteger(limit) || limit < 1 || limit > 1_048_576
      || input.body && input.body.byteLength > 1_048_576 || input.method === "GET" && input.body)
      throw new IntegrationTransportError("address_denied", false);
    for (const [key, value] of Object.entries(input.headers ?? {})) {
      if (!/^[a-zA-Z0-9-]{1,80}$/u.test(key) || /[\r\n\0]/u.test(value) || value.length > 16384
        || ["host", "connection", "content-length", "transfer-encoding", "proxy-authorization", "cookie"].includes(key.toLowerCase()))
        throw new IntegrationTransportError("address_denied", false);
    }
    return requestPinnedHttp({ url, address, method: input.method, headers: input.headers, body: input.body,
      timeoutMs: timeout, maxResponseBytes: limit });
  }
}
