/** Webhook/联邦发现的有界出站传输。配置和每次请求均核地址，连接固定到本次核定IP，不跟重定向。
 * 独占验收内网例外只能由宿主源码给出精确origin及IP；任何环境变量或租户字段都不能放宽它。 */
import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import { request as httpsRequest } from "node:https";
import { request as httpRequest } from "node:http";

export type IntegrationTransportCode = "address_denied" | "resolution_failed" | "timeout" | "network" | "redirect_denied" | "response_limit";
export class IntegrationTransportError extends Error {
  constructor(readonly code: IntegrationTransportCode, readonly submitted: boolean) { super(`integration_transport_${code}`); }
}
export interface StaticIntegrationNetworkPolicy {
  /** 仅用于受控独占宿主；不支持网段、通配域名、环境开关或请求体传入。 */
  readonly isolatedEndpoints?: readonly { readonly origin: string; readonly addresses: readonly string[] }[];
}
export interface IntegrationHttpResult { status: number; headers: Headers; bytes: Buffer }
const deny4 = new BlockList(), deny6 = new BlockList(), global6 = new BlockList();
for (const [ip, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8],
  ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24],
  ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4],
  ["240.0.0.0", 4]] as const) deny4.addSubnet(ip, bits, "ipv4");
global6.addSubnet("2000::", 3, "ipv6");
for (const [ip, bits] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20]] as const)
  deny6.addSubnet(ip, bits, "ipv6");
export function isPublicIntegrationAddress(address: string): boolean {
  const family = isIP(address);
  return family === 4 ? !deny4.check(address, "ipv4") : family === 6 && global6.check(address, "ipv6") && !deny6.check(address, "ipv6");
}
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
    const headers: Record<string, string> = { "accept-encoding": "identity" };
    for (const [key, value] of Object.entries(input.headers ?? {})) {
      if (!/^[a-zA-Z0-9-]{1,80}$/u.test(key) || /[\r\n\0]/u.test(value) || value.length > 16384
        || ["host", "connection", "content-length", "transfer-encoding", "proxy-authorization", "cookie"].includes(key.toLowerCase()))
        throw new IntegrationTransportError("address_denied", false);
      headers[key.toLowerCase()] = value;
    }
    if (input.body) headers["content-length"] = String(input.body.byteLength);
    return new Promise<IntegrationHttpResult>((resolve, reject) => {
      let submitted = false, done = false;
      const request = (url.protocol === "https:" ? httpsRequest : httpRequest)(url, {
        method: input.method, headers, agent: false, maxHeaderSize: 16384, family: address.family,
        lookup: (_host, options, callback) => {
          // Node双栈连接会要求all结果；始终只返回本次已核定的地址，不能再次DNS解析。
          if (typeof options === "object" && options.all) (callback as (...args: unknown[]) => void)(null, [address]);
          else callback(null, address.address, address.family);
        },
        ...(url.protocol === "https:" ? { minVersion: "TLSv1.2" as const, rejectUnauthorized: true } : {})
      });
      const finish = (error?: IntegrationTransportError, result?: IntegrationHttpResult) => {
        if (done) return; done = true; clearTimeout(timer);
        if (error) { request.destroy(); reject(error); } else resolve(result!);
      };
      const sent = () => submitted || (request.socket?.bytesWritten ?? 0) > 0;
      const timer = setTimeout(() => finish(new IntegrationTransportError("timeout", sent())), timeout);
      request.once("finish", () => { submitted = true; });
      // 只要 socket 曾交付请求字节，断线就不能证明外部未处理；宁可归unknown，不自动重发业务。
      request.once("socket", socket => socket.once("close", () => { if (socket.bytesWritten > 0) submitted = true; }));
      request.once("error", () => finish(new IntegrationTransportError("network", sent())));
      request.once("response", response => {
        submitted = true;
        if (response.statusCode && response.statusCode >= 300 && response.statusCode < 400) {
          response.destroy(); finish(new IntegrationTransportError("redirect_denied", true)); return;
        }
        const chunks: Buffer[] = []; let size = 0;
        response.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > limit) { response.destroy(); finish(new IntegrationTransportError("response_limit", true)); }
          else chunks.push(chunk);
        });
        response.once("error", () => finish(new IntegrationTransportError("network", true)));
        response.once("aborted", () => finish(new IntegrationTransportError("network", true)));
        response.once("end", () => {
          const resultHeaders = new Headers();
          for (const [key, value] of Object.entries(response.headers)) if (value !== undefined)
            resultHeaders.set(key, Array.isArray(value) ? value.join(", ") : value);
          finish(undefined, { status: response.statusCode ?? 0, headers: resultHeaders, bytes: Buffer.concat(chunks, size) });
        });
      });
      request.end(input.body);
    });
  }
}
