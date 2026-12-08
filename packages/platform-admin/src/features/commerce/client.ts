/** 商业页面沿宿主唯一会话。写请求单次派发，恢复只读原键；不接触供应商凭据。 */
import { useMemo } from "react";
import axios from "axios";
import type { ApiResult, AuthUser, PlatformTenantSummary } from "@rental-os/platform-contracts";
import type { CommerceChangePreview, CommerceInvoiceView, CommerceOnboardingResult, CommerceOperatorConfigView,
  CommercePaymentResult, CommercePlanObservation, CommercePlanVersion, CommerceRefundView, CommerceTenantView, ConfirmCommerceManualPaymentRequest,
  CreateCommerceInvoiceRequest, PreviewCommerceChangeRequest, PublishCommercePlanRequest, RequestCommerceRefund,
  ResolveCommerceInvoiceRequest, SaveCommerceOperatorConfigRequest, StartCommerceOnboardingRequest } from "@rental-os/platform-contracts/commerce";
import { useAdminRuntime, type AdminRuntime } from "../../runtime";
import { hasSubscriptionPermission } from "../subscription/subscription-access";
import { canManagePublicResource } from "../../application-access";

export const COMMERCE_TENANT_PATH = "/platform/commerce";
export const COMMERCE_OPERATOR_PATH = "/platform/commerce-operator";
export const COMMERCE_ONBOARDING_PATH = "/onboarding";
export const canReadCommerce = (user: AuthUser | undefined, operator = false) => operator
  ? canManagePublicResource(user, "saas", "system:tenant:manage") : hasSubscriptionPermission(user, "rental-os:subscription:view");
export const canWriteCommerce = (user: AuthUser | undefined, operator = false) => operator
  ? canReadCommerce(user, true) : hasSubscriptionPermission(user, "rental-os:subscription:manage");
export type CommerceInvoiceRow = Pick<CommerceInvoiceView, "id" | "status" | "quote" | "createdAt" | "paidAt">;

export function createCommerceClient(request: AdminRuntime["request"], tenantId?: string) {
  const operator = tenantId !== undefined;
  const base = operator ? `${COMMERCE_OPERATOR_PATH}/tenants/${encodeURIComponent(tenantId)}` : COMMERCE_TENANT_PATH;
  const post = <T,>(path: string, data: unknown = {}) => request<T>(base + path, { method: "post", data, retryAuthentication: false });
  const invoicePath = (id: string) => `/invoices/${encodeURIComponent(id)}`;
  const paymentPath = (id: string) => `/payments/${encodeURIComponent(id)}`;
  const refundPath = (id: string) => `/refunds/${encodeURIComponent(id)}`;
  return {
    tenant: (signal?: AbortSignal) => request<CommerceTenantView>(base, { signal }),
    plans: (signal?: AbortSignal) => request<CommercePlanVersion[]>((operator ? COMMERCE_OPERATOR_PATH : COMMERCE_TENANT_PATH) + "/plans", { signal }),
    invoices: (signal?: AbortSignal) => request<CommerceInvoiceRow[]>(base + "/invoices", { signal }),
    invoice: (id: string, signal?: AbortSignal) => request<CommerceInvoiceView>(base + invoicePath(id), { signal }),
    preview: (input: PreviewCommerceChangeRequest) => post<CommerceChangePreview>("/preview", input),
    create: (input: CreateCommerceInvoiceRequest) => post<CommerceInvoiceView>("/invoices", input),
    original: (operationKey: string) => post<CommerceInvoiceView>("/invoice-result", { operationKey }),
    void: (id: string, reason: string) => post<CommerceInvoiceView>(invoicePath(id) + "/void", { reason }),
    stripe: (id: string, operationKey: string) => post<CommercePaymentResult>(invoicePath(id) + "/stripe", { operationKey }),
    originalPayment: (operationKey: string) => post<CommercePaymentResult>("/payment-result", { operationKey }),
    queryPayment: (id: string) => post<CommercePaymentResult>(paymentPath(id) + "/query"),
    dispatchPayment: (id: string) => post<CommercePaymentResult>(paymentPath(id) + "/dispatch"),
    cancelPayment: (id: string) => post<CommercePaymentResult>(paymentPath(id) + "/cancel-prepared"),
    manual: (id: string, input: ConfirmCommerceManualPaymentRequest) => post<CommerceInvoiceView>(invoicePath(id) + "/manual", input),
    resolve: (id: string, input: ResolveCommerceInvoiceRequest) => post<CommerceInvoiceView>(invoicePath(id) + "/resolve", input),
    refund: (input: RequestCommerceRefund) => post<CommerceRefundView>("/refunds", input),
    originalRefund: (operationKey: string) => post<CommerceRefundView>("/refund-result", { operationKey }),
    readRefund: (id: string) => request<CommerceRefundView>(base + refundPath(id)),
    queryRefund: (id: string) => post<CommerceRefundView>(refundPath(id) + "/query"),
    dispatchRefund: (id: string) => post<CommerceRefundView>(refundPath(id) + "/dispatch"),
    manualRefund: (id: string, externalReference: string) => post<CommerceRefundView>(refundPath(id) + "/manual", { externalReference })
  };
}
export type CommerceClient = ReturnType<typeof createCommerceClient>;
export function useCommerceClient(tenantId?: string) {
  const runtime = useAdminRuntime();
  return useMemo(() => createCommerceClient(runtime.request, tenantId), [runtime, tenantId]);
}
export function createCommerceOperatorClient(request: AdminRuntime["request"]) {
  return {
    tenants: (signal?: AbortSignal) => request<PlatformTenantSummary[]>("/platform/tenants", { signal }),
    config: (signal?: AbortSignal) => request<CommerceOperatorConfigView>(COMMERCE_OPERATOR_PATH + "/config", { signal }),
    save: (data: SaveCommerceOperatorConfigRequest) => request<CommerceOperatorConfigView>(COMMERCE_OPERATOR_PATH + "/config", { method: "put", data, retryAuthentication: false }),
    plans: (signal?: AbortSignal) => request<CommercePlanVersion[]>(COMMERCE_OPERATOR_PATH + "/plans", { signal }),
    publish: (data: PublishCommercePlanRequest) => request<CommercePlanVersion>(COMMERCE_OPERATOR_PATH + "/plans", { method: "post", data, retryAuthentication: false }),
    publication: (data: PublishCommercePlanRequest) => request<CommercePlanObservation>(COMMERCE_OPERATOR_PATH + "/plan-result", { method: "post", data, retryAuthentication: false }),
    retire: (id: string) => request<CommercePlanVersion>(`${COMMERCE_OPERATOR_PATH}/plans/${encodeURIComponent(id)}/retire`, { method: "post", data: {}, retryAuthentication: false })
  };
}
export function useCommerceOperatorClient() {
  const runtime = useAdminRuntime();
  return useMemo(() => createCommerceOperatorClient(runtime.request), [runtime]);
}
export type OnboardingRecovery = Pick<StartCommerceOnboardingRequest, "operationKey" | "recoverySecret">;
/** 只消费本次start返回的服务端明确未创建证明；普通4xx、读404与运输失败均不释放原键。 */
export function onboardingWasNotCreated(error: unknown, original: OnboardingRecovery): boolean {
  const response = (error as { response?: { status?: number; data?: Partial<import("@rental-os/platform-contracts/commerce").CommerceOnboardingNotCreated> } })?.response;
  return !!response && [400, 403, 409].includes(response.status ?? 0)
    && response.data?.code === "commerce_onboarding_not_created" && response.data.operationKey === original.operationKey;
}
/** 匿名开通不附带已有租户/经营者凭据，不接管原登录。 */
export function createCommerceOnboardingClient(baseURL: string) {
  const http = axios.create({ baseURL, timeout: 20_000, withCredentials: false,
    headers: { Authorization: null, "x-tenant-id": null, "x-tenant-code": null, "x-workspace-id": null } });
  const post = async <T,>(path: string, input: unknown) => (await http.post<ApiResult<T>>("/public/commerce" + path, input)).data.data;
  return {
    availability: async (signal?: AbortSignal) => (await http.get<ApiResult<{ enabled: boolean; plans: (CommercePlanVersion | null)[]; minPasswordLength: number }>>("/public/commerce", { signal })).data.data,
    start: (input: StartCommerceOnboardingRequest) => post<CommerceOnboardingResult>("/start", input),
    read: (input: OnboardingRecovery) => post<CommerceOnboardingResult>("/read", input),
    verify: (token: string) => post<{ verified: true; completed: boolean }>("/verify", { token }),
    finish: (input: OnboardingRecovery & { verificationToken: string; password: string }) => post<CommerceOnboardingResult>("/finish", input),
    dispatch: (input: OnboardingRecovery) => post<CommerceOnboardingResult>("/dispatch-original", input)
  };
}

/** 仅接受正式Stripe Checkout来源；原页面回跳和本地字段永远不确认付款。 */
export function commerceCheckoutUrl(value: string | undefined): string | undefined {
  try { const url = new URL(value ?? "");
    return url.protocol === "https:" && url.hostname === "checkout.stripe.com" && !url.username && !url.password && !url.port ? url.href : undefined;
  } catch { return undefined; }
}
