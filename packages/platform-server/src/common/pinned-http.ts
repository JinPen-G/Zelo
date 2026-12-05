/** 已由调用方核定地址的有界HTTP运输。连接只使用给定IP，Host/TLS仍核原域名；不解析配置或授予业务权限。 */
import { BlockList, isIP } from "node:net";
import { request as httpsRequest } from "node:https";
import { request as httpRequest } from "node:http";

export type OutboundHttpCode = "address_denied" | "resolution_failed" | "timeout" | "network" | "redirect_denied" | "response_limit";
export class OutboundHttpError extends Error {
  constructor(readonly code: OutboundHttpCode, readonly submitted: boolean) { super(`integration_transport_${code}`); }
}
export interface PinnedHttpResult { status: number; headers: Headers; bytes: Buffer }
const deny4 = new BlockList(), deny6 = new BlockList(), global6 = new BlockList();
for (const [ip, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8],
  ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24],
  ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4],
  ["240.0.0.0", 4]] as const) deny4.addSubnet(ip, bits, "ipv4");
global6.addSubnet("2000::", 3, "ipv6");
for (const [ip, bits] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20]] as const)
  deny6.addSubnet(ip, bits, "ipv6");
export function isPublicOutboundAddress(address: string): boolean {
  const family = isIP(address);
  return family === 4 ? !deny4.check(address, "ipv4") : family === 6 && global6.check(address, "ipv6") && !deny6.check(address, "ipv6");
}

export async function requestPinnedHttp(input: {
  url: URL; address: { address: string; family: number }; method: "GET" | "POST" | "PUT" | "HEAD" | "DELETE";
  headers?: Readonly<Record<string, string>>; body?: Uint8Array; signal?: AbortSignal;
  timeoutMs: number; maxResponseBytes: number;
}): Promise<PinnedHttpResult> {
  const { url, address, timeoutMs, maxResponseBytes } = input;
  if (!isIP(address.address) || isIP(address.address) !== address.family || !["http:", "https:"].includes(url.protocol)
    || !Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30_000
    || !Number.isInteger(maxResponseBytes) || maxResponseBytes < 1 || maxResponseBytes > 20 * 1024 * 1024
    || input.body && (input.body.byteLength > 20 * 1024 * 1024 || ["GET", "HEAD"].includes(input.method)))
    throw new OutboundHttpError("address_denied", false);
  if (input.signal?.aborted) throw new OutboundHttpError("timeout", false);
  const headers: Record<string, string> = { "accept-encoding": "identity" };
  for (const [key, value] of Object.entries(input.headers ?? {})) {
    const lower = key.toLowerCase();
    if (!/^[a-zA-Z0-9-]{1,80}$/u.test(key) || /[\r\n\0]/u.test(value) || value.length > 16384
      || ["connection", "content-length", "transfer-encoding", "proxy-authorization", "cookie"].includes(lower)
      || lower === "host" && value !== url.host || lower === "accept-encoding" && value !== "identity")
      throw new OutboundHttpError("address_denied", false);
    headers[lower] = value;
  }
  if (input.body) headers["content-length"] = String(input.body.byteLength);
  return new Promise<PinnedHttpResult>((resolve, reject) => {
    let submitted = false, done = false;
    const request = (url.protocol === "https:" ? httpsRequest : httpRequest)(url, {
      method: input.method, headers, agent: false, maxHeaderSize: 16384, family: address.family,
      lookup: (_host, options, callback) => {
        if (typeof options === "object" && options.all) (callback as (...args: unknown[]) => void)(null, [address]);
        else callback(null, address.address, address.family);
      },
      ...(url.protocol === "https:" ? { minVersion: "TLSv1.2" as const, rejectUnauthorized: true } : {})
    });
    const finish = (error?: OutboundHttpError, result?: PinnedHttpResult) => {
      if (done) return; done = true; clearTimeout(timer);
      input.signal?.removeEventListener("abort", abort);
      if (error) { request.destroy(); reject(error); } else resolve(result!);
    };
    const sent = () => submitted || (request.socket?.bytesWritten ?? 0) > 0;
    const abort = () => finish(new OutboundHttpError("timeout", sent()));
    const timer = setTimeout(abort, timeoutMs);
    input.signal?.addEventListener("abort", abort, { once: true });
    request.once("finish", () => { submitted = true; });
    request.once("socket", socket => socket.once("close", () => { if (socket.bytesWritten > 0) submitted = true; }));
    request.once("error", () => finish(new OutboundHttpError("network", sent())));
    request.once("response", response => {
      submitted = true;
      if (response.statusCode && response.statusCode >= 300 && response.statusCode < 400) {
        response.destroy(); finish(new OutboundHttpError("redirect_denied", true)); return;
      }
      const chunks: Buffer[] = []; let size = 0;
      response.on("data", (chunk: Buffer) => {
        size += chunk.length;
        if (size > maxResponseBytes) { response.destroy(); finish(new OutboundHttpError("response_limit", true)); }
        else chunks.push(chunk);
      });
      response.once("error", () => finish(new OutboundHttpError("network", true)));
      response.once("aborted", () => finish(new OutboundHttpError("network", true)));
      response.once("end", () => {
        const resultHeaders = new Headers();
        for (const [key, value] of Object.entries(response.headers)) if (value !== undefined)
          resultHeaders.set(key, Array.isArray(value) ? value.join(", ") : value);
        finish(undefined, { status: response.statusCode ?? 0, headers: resultHeaders, bytes: Buffer.concat(chunks, size) });
      });
    });
    if (input.signal?.aborted) abort();
    if (!done) request.end(input.body);
  });
}
