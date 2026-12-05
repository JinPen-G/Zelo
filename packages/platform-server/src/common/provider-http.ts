/** 短信、支付及对象存储共用的受控运输。沿部署地址政策一次解析并固定连接，超时覆盖DNS和完整响应体。 */
import { resolveOutboundUrl, type OutboundUrlOptions } from "./outbound-url";
import { OutboundHttpError, requestPinnedHttp } from "./pinned-http";

export async function fetchProviderResponse(url: string, init: RequestInit, options: OutboundUrlOptions & {
  label: string; timeoutMs?: number; maxResponseBytes?: number;
}): Promise<Response> {
  const timeoutMs = options.timeoutMs ?? 8_000;
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30_000) throw new OutboundHttpError("address_denied", false);
  const method = init.method ?? "GET";
  if (!["GET", "POST", "PUT", "HEAD", "DELETE"].includes(method)) throw new OutboundHttpError("address_denied", false);
  const body = init.body == null ? undefined : typeof init.body === "string" ? Buffer.from(init.body)
    : init.body instanceof Uint8Array ? new Uint8Array(init.body) : undefined;
  if (init.body != null && !body) throw new OutboundHttpError("address_denied", false);
  const headers = Object.fromEntries(new Headers(init.headers).entries());
  const controller = new AbortController(), abort = () => controller.abort();
  init.signal?.addEventListener("abort", abort, { once: true });
  if (init.signal?.aborted) controller.abort();
  const timer = setTimeout(abort, timeoutMs);
  let rejectResolution: () => void = () => undefined;
  const cancelled = new Promise<never>((_resolve, reject) => { rejectResolution = () => reject(new OutboundHttpError("timeout", false)); });
  controller.signal.addEventListener("abort", rejectResolution, { once: true });
  try {
    if (controller.signal.aborted) throw new OutboundHttpError("timeout", false);
    const target = await Promise.race([resolveOutboundUrl(url, options.label, options), cancelled]);
    controller.signal.removeEventListener("abort", rejectResolution);
    const result = await requestPinnedHttp({ ...target, method: method as "GET" | "POST" | "PUT" | "HEAD" | "DELETE",
      headers, body, signal: controller.signal, timeoutMs, maxResponseBytes: options.maxResponseBytes ?? 262_144 });
    return new Response(method === "HEAD" || [204, 205, 304].includes(result.status) ? null : new Uint8Array(result.bytes),
      { status: result.status, headers: result.headers });
  } finally {
    clearTimeout(timer); init.signal?.removeEventListener("abort", abort);
    controller.signal.removeEventListener("abort", rejectResolution);
  }
}
