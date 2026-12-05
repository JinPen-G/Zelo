/** 独立货主站的真实浏览器装配：公共客户会话、本人业务读取与原操作存储各一份。 */
import { createBrowserClientSession } from "@rental-os/platform-client-auth-web";
import { createBrowserOperationStore } from "@rental-os/platform-client-web";
import { ClientError } from "@rental-os/platform-client-contracts";
import type { OrdersClientRequest } from "@rental-os/multimodal-core/client-orders";
import { createMultimodalClientAccess } from "./access";
import { createMultimodalCustomerContribution, createMultimodalWebsite } from "./application";

export function createMultimodalBrowserWebsite(input: { tenantCode: string }) {
  const identity = createBrowserClientSession({ baseURL: "/api", tenantCode: input.tenantCode, namespace: "multimodal-customer" });
  const http: OrdersClientRequest = { request(path, request, lifetime) {
    if (!path.startsWith("/my/transport/") || /[?#\\\s]/u.test(path) || path.includes("..")) throw new ClientError("denied");
    return identity.request(`/cores/multimodal${path}`, lifetime, { method: request.method, data: request.body, params: request.query });
  } };
  const website = createMultimodalWebsite({ session: identity.session, access: createMultimodalClientAccess(http, identity.session),
    operations: createBrowserOperationStore(window.localStorage, `${input.tenantCode.toLowerCase()}:multimodal-customer`),
    contribution: createMultimodalCustomerContribution(http) });
  return { ...website, refresh: () => website.view.refreshSession(), dispose() { website.dispose(); identity.dispose(); } };
}
