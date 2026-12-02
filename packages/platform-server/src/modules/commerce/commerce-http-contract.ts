/** Commerce HTTP输入与OpenAPI单源；原服务仍重读权限、金额、版本和原结果，不信任客户端预览。 */
import { z } from "zod";
import { coreOpenApiSchema } from "@rental-os/core-contracts";
import { COMMERCE_POLICY_VERSION } from "@rental-os/platform-contracts/commerce";

const text = (n = 191) => z.string().min(1).max(n);
const id = text(), instant = z.string().datetime(), key = z.string().regex(/^[A-Za-z0-9_-]{16,80}$/);
const minor = z.string().regex(/^(?:0|[1-9][0-9]{0,15})$/), digest = z.string().regex(/^[a-f0-9]{64}$/);
const money = z.object({ currency: z.literal("USD"), minorUnit: z.literal(2), amountMinor: minor }).strict();
const usage = z.object({ code: text(96), unit: z.enum(["count", "byte"]), kind: z.enum(["occupancy", "period_total"]), limit: minor }).strict();
const policy = z.object({ schemaVersion: z.literal(COMMERCE_POLICY_VERSION), subscriptionMapping: z.literal("standard"), mode: z.literal("sandbox"),
  price: money, taxInclusive: z.boolean(), interval: z.literal("month"), timeZone: z.literal("UTC"), trialDays: z.number().int().min(0).max(90),
  graceDays: z.literal(0), upgrade: z.literal("remaining_time_half_up"), downgrade: z.literal("period_end"), cancellation: z.literal("period_end"),
  refundEntitlements: z.literal("unchanged"), humanSeats: z.number().int().min(1).max(100000), serviceIdentities: z.number().int().min(0).max(100000),
  usage: z.array(usage).max(32), features: z.array(text(160)).max(40) }).strict();
const publish = z.object({ planCode: text(64), version: z.number().int().min(1).max(1000000), name: text(80), policy }).strict();
const plan = publish.extend({ id, policyDigest: digest, publishedAt: instant, retiredAt: instant.nullable() });
const kind = z.enum(["purchase", "renew", "upgrade", "downgrade", "cancel"]);
const previewRequest = z.object({ targetPlanVersionId: id.optional(), kind, expectedRevision: z.number().int().min(0) }).strict();
const preview = z.object({ kind, sourcePlanVersionId: id.nullable(), targetPlanVersionId: id.nullable(), expectedRevision: z.number().int().min(0),
  scheduledTermId: id.optional(), startsOnConfirmation: z.literal(true).optional(),
  effectiveAt: instant, periodStart: instant, periodEnd: instant, billingAnchor: instant, price: money, taxInclusive: z.boolean(),
  quotedAt: instant, expiresAt: instant, overLimit: z.array(text()), pendingItems: z.array(text(512)), digest }).strict();
const paymentState = z.enum(["prepared", "dispatching", "pending", "unknown", "succeeded", "failed"]);
const payment = z.object({ id, invoiceId: id, method: z.enum(["manual", "stripe_test"]), status: paymentState, amount: money,
  providerObjectId: id.nullable(), confirmedAt: instant.nullable(), nextAction: z.enum(["dispatch_original", "query_original", "open_checkout", "none"]), checkoutUrl: text(2048).optional() }).strict();
const refund = z.object({ id, paymentId: id, amount: money, status: paymentState, entitlementEffect: z.literal("unchanged"), originalResultRequired: z.boolean(),
  nextAction: z.enum(["dispatch_original", "confirm_manual", "query_original", "none"]) }).strict();
const invoiceState = z.enum(["open", "paid", "paid_pending_review", "applied", "void", "refunded"]);
const invoice = z.object({ id, tenantId: id, status: invoiceState, quote: preview, plan: plan.nullable(), createdAt: instant,
  paidAt: instant.nullable(), appliedAt: instant.nullable(), appliedPeriod: z.object({ startAt: instant, endAt: instant }).strict().nullable(),
  payments: z.array(payment), refunded: money, refunds: z.array(refund),
  resolution: z.object({ kind: z.enum(["apply", "close_refunded"]), reason: text(512), resolvedAt: instant, quote: preview.nullable() }).strict().nullable(),
  documentType: z.literal("commercial_statement") }).strict();
const config = z.object({ id: id.nullable(), version: z.number().int(), selfService: z.boolean(), deploymentAllowsSelfService: z.boolean(),
  publicBaseUrl: text(2048).nullable(), mailConfigured: z.boolean(), stripeTestConfigured: z.boolean(), productionPayments: z.literal("disabled") }).strict();
const onboarding = z.object({ id, status: z.enum(["awaiting_email", "verified", "completed", "expired"]), delivery: z.enum(["queued", "sent", "unknown", "failed"]),
  tenantCode: text(64).nullable(), nextAction: z.enum(["verify_email", "finish_original", "login", "contact_operator"]) }).strict();
const recover = z.object({ operationKey: key, recoverySecret: z.string().regex(/^[A-Za-z0-9_-]{43}$/) }).strict();
const occupancy = z.object({ activeMembers: z.number().int(), reservedInvitations: z.number().int(), humanLimit: z.number().int(),
  serviceIdentities: z.number().int(), serviceLimit: z.number().int(), overLimit: z.boolean() }).strict();
const scheduledTerm = z.discriminatedUnion("status", [
  z.object({ status: z.literal("confirmed"), plan, startAt: instant, endAt: instant, cancelAtPeriodEnd: z.boolean(), invoiceId: id }).strict(),
  z.object({ status: z.literal("unavailable") }).strict()
]);
const tenant = z.object({ tenantId: id, revision: z.number().int(), status: z.enum(["legacy", "unconfigured", "pending", "trial", "active", "expired", "cancelled", "unavailable"]),
  plan: plan.nullable(), startAt: instant.nullable(), endAt: instant.nullable(), cancelAtPeriodEnd: z.boolean(), scheduledTerm: scheduledTerm.nullable(), occupancy: occupancy.nullable(),
  usage: z.array(usage.extend({ periodStart: instant.nullable(), periodEnd: instant.nullable(), used: minor.nullable(),
    recordedPlanVersionId: id.nullable(), limitPlanVersionId: id,
    availability: z.enum(["observed", "unavailable"]), closed: z.boolean() })), allowedActions: z.array(z.enum(["read_original", "manage_billing", "add_occupancy"])) }).strict();

export const COMMERCE_SCHEMAS = {
  Empty: z.object({}).strict(), Id: id, Plan: plan, Plans: z.array(plan), Publish: publish, PreviewRequest: previewRequest, Preview: preview,
  PlanObservation: z.discriminatedUnion("state", [z.object({ state: z.literal("observed"), plan, matchesCandidate: z.boolean() }).strict(),
    z.object({ state: z.literal("not_observed"), retryable: z.literal(false) }).strict()]),
  CreateInvoice: previewRequest.extend({ operationKey: key, expectedPreview: preview }), Invoice: invoice,
  Invoices: z.array(z.object({ id, status: invoiceState, quote: preview, createdAt: instant, paidAt: instant.nullable() }).strict()),
  Tenant: tenant, Payment: payment, Refund: refund, Config: config, Onboarding: onboarding,
  OnboardingNotCreated: z.object({ code: z.literal("commerce_onboarding_not_created"), operationKey: key, message: text(512) }).strict(),
  Start: recover.extend({ email: text().email(), tenantCode: text(32), tenantName: text(120), displayName: text(100), planVersionId: id }),
  Recover: recover, Verify: z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/) }).strict(),
  Finish: recover.extend({ verificationToken: z.string().regex(/^[A-Za-z0-9_-]{43}$/), password: z.string().min(8).max(128) }), Verified: z.object({ verified: z.literal(true), completed: z.boolean() }).strict(),
  Availability: z.object({ enabled: z.boolean(), plans: z.array(plan.nullable()), minPasswordLength: z.number().int().min(8).max(128) }).strict(),
  SaveConfig: z.object({ expectedVersion: z.number().int().min(0), selfService: z.boolean(), publicBaseUrl: text(2048),
    smtp: z.object({ host: text(253), port: z.number().int(), secure: z.boolean(), fromEmail: text().email(), fromName: text(100).optional(), username: text(320), password: text(4096) }).strict().nullable().optional(),
    stripeTest: z.object({ secretKey: text(512), webhookSecret: text(512) }).strict().nullable().optional() }).strict(),
  Manual: z.object({ operationKey: key, externalReference: text(), amount: money, reason: text(512) }).strict(),
  Key: z.object({ operationKey: key }).strict(), Reason: z.object({ reason: text(512) }).strict(),
  RefundRequest: z.object({ operationKey: key, paymentId: id, amount: money, reason: text(512) }).strict(),
  ManualRefund: z.object({ externalReference: text() }).strict(),
  ResolveInvoice: z.object({ kind: z.enum(["apply", "close_refunded"]), operationKey: key, reason: text(512), preview: preview.optional() }).strict(),
  Webhook: z.object({ received: z.literal(true) }).strict()
} as const;
export const COMMERCE_OPENAPI_SCHEMAS = Object.fromEntries(Object.entries(COMMERCE_SCHEMAS).map(([name, schema]) => [`Commerce.${name}`, coreOpenApiSchema(schema)]));

const tenantPermission = "rental-os:subscription:manage", readPermission = "rental-os:subscription:view";
export const COMMERCE_HTTP_OPERATIONS = [
  { method: "GET", path: "/public/commerce", id: "commerceAvailability", summary: "读取自助开通可用状态", access: "anonymous", response: "Commerce.Availability" },
  { method: "POST", path: "/public/commerce/start", id: "commerceStart", summary: "建立原开通申请并发送验证邮件", access: "anonymous", request: "Commerce.Start", response: "Commerce.Onboarding",
    errorResponses: { "400": "Commerce.OnboardingNotCreated", "403": "Commerce.OnboardingNotCreated", "409": "Commerce.OnboardingNotCreated" } },
  { method: "POST", path: "/public/commerce/read", id: "commerceReadOnboarding", summary: "按原恢复凭证读取开通结果", access: "anonymous", request: "Commerce.Recover", response: "Commerce.Onboarding" },
  { method: "POST", path: "/public/commerce/verify", id: "commerceVerify", summary: "消费原邮箱验证凭证", access: "anonymous", request: "Commerce.Verify", response: "Commerce.Verified" },
  { method: "POST", path: "/public/commerce/finish", id: "commerceFinish", summary: "按原申请完成租户账号和试用", access: "anonymous", request: "Commerce.Finish", response: "Commerce.Onboarding" },
  { method: "POST", path: "/public/commerce/dispatch-original", id: "commerceDispatchOnboarding", summary: "明确继续尚未派发的原验证邮件", access: "anonymous", request: "Commerce.Recover", response: "Commerce.Onboarding" },
  { method: "POST", path: "/public/commerce/stripe/:configId", id: "commerceStripeWebhook", summary: "接收验签的Stripe测试事件并核原对象", access: "anonymous", response: "Commerce.Webhook" },
  { method: "GET", path: "/platform/commerce", id: "commerceTenant", summary: "读取本租户原订阅和占用", access: "tenant", permission: readPermission, response: "Commerce.Tenant" },
  { method: "GET", path: "/platform/commerce/plans", id: "commercePlans", summary: "读取已发布通用经营目录", access: "tenant", permission: readPermission, response: "Commerce.Plans" },
  { method: "POST", path: "/platform/commerce/preview", id: "commercePreview", summary: "预览本租户套餐变化", access: "tenant", permission: tenantPermission, request: "Commerce.PreviewRequest", response: "Commerce.Preview" },
  { method: "GET", path: "/platform/commerce/invoices", id: "commerceInvoices", summary: "读取本租户原账单", access: "tenant", permission: readPermission, response: "Commerce.Invoices" },
  { method: "POST", path: "/platform/commerce/invoices", id: "commerceCreateInvoice", summary: "按明确预览创建原账单", access: "tenant", permission: tenantPermission, request: "Commerce.CreateInvoice", response: "Commerce.Invoice" },
  { method: "GET", path: "/platform/commerce/invoices/:id", id: "commerceInvoice", summary: "读取本租户账单原结果", access: "tenant", permission: readPermission, response: "Commerce.Invoice" },
  { method: "POST", path: "/platform/commerce/invoice-result", id: "commerceInvoiceResult", summary: "按原操作键核对账单", access: "tenant", permission: readPermission, request: "Commerce.Key", response: "Commerce.Invoice" },
  { method: "POST", path: "/platform/commerce/invoices/:id/void", id: "commerceVoidInvoice", summary: "明确作废未付款账单", access: "tenant", permission: tenantPermission, request: "Commerce.Reason", response: "Commerce.Invoice" },
  { method: "POST", path: "/platform/commerce/invoices/:id/stripe", id: "commerceStripePayment", summary: "显式发起Stripe测试付款", access: "tenant", permission: tenantPermission, request: "Commerce.Key", response: "Commerce.Payment" },
  { method: "GET", path: "/platform/commerce/payments/:id", id: "commercePayment", summary: "读取本租户付款原账", access: "tenant", permission: readPermission, response: "Commerce.Payment" },
  { method: "POST", path: "/platform/commerce/payments/:id/query", id: "commerceQueryPayment", summary: "只查询Stripe原测试交易", access: "tenant", permission: tenantPermission, request: "Commerce.Empty", response: "Commerce.Payment" },
  { method: "POST", path: "/platform/commerce/payment-result", id: "commercePaymentResult", summary: "按原键读取付款", access: "tenant", permission: readPermission, request: "Commerce.Key", response: "Commerce.Payment" },
  { method: "POST", path: "/platform/commerce/payments/:id/dispatch", id: "commerceDispatchPayment", summary: "原发起人继续尚未派发的付款", access: "tenant", permission: tenantPermission, request: "Commerce.Empty", response: "Commerce.Payment" },
  { method: "POST", path: "/platform/commerce/payments/:id/cancel-prepared", id: "commerceCancelPreparedPayment", summary: "明确取消尚未派发的付款", access: "tenant", permission: tenantPermission, request: "Commerce.Empty", response: "Commerce.Payment" },
  { method: "GET", path: "/platform/commerce-operator/config", id: "commerceConfig", summary: "经营者读取脱敏配置", access: "saas", permission: "system:tenant:manage", response: "Commerce.Config" },
  { method: "PUT", path: "/platform/commerce-operator/config", id: "commerceSaveConfig", summary: "经营者保存专用配置新版本", access: "saas", permission: "system:tenant:manage", request: "Commerce.SaveConfig", response: "Commerce.Config" },
  { method: "GET", path: "/platform/commerce-operator/plans", id: "commerceOperatorPlans", summary: "经营者核对目录历史版本", access: "saas", permission: "system:tenant:manage", response: "Commerce.Plans" },
  { method: "POST", path: "/platform/commerce-operator/plans", id: "commercePublishPlan", summary: "发布不可变经营目录版本", access: "saas", permission: "system:tenant:manage", request: "Commerce.Publish", response: "Commerce.Plan" },
  { method: "POST", path: "/platform/commerce-operator/plan-result", id: "commercePlanResult", summary: "核对原不可变版本与完整发布候选", access: "saas", permission: "system:tenant:manage", request: "Commerce.Publish", response: "Commerce.PlanObservation" },
  { method: "POST", path: "/platform/commerce-operator/plans/:id/retire", id: "commerceRetirePlan", summary: "停止目录版本的新办理", access: "saas", permission: "system:tenant:manage", request: "Commerce.Empty", response: "Commerce.Plan" },
  ...(["GET"] as const).flatMap(method => [
    { method, path: "/platform/commerce-operator/tenants/:tenantId", id: "commerceOperatorTenant", summary: "经营者核对目标租户原订阅", access: "saas" as const, permission: "system:tenant:manage", response: "Commerce.Tenant" },
    { method, path: "/platform/commerce-operator/tenants/:tenantId/invoices", id: "commerceOperatorInvoices", summary: "经营者读取目标租户原账单", access: "saas" as const, permission: "system:tenant:manage", response: "Commerce.Invoices" },
    { method, path: "/platform/commerce-operator/tenants/:tenantId/invoices/:id", id: "commerceOperatorInvoice", summary: "经营者核对账单原结果", access: "saas" as const, permission: "system:tenant:manage", response: "Commerce.Invoice" }
  ]),
  { method: "POST", path: "/platform/commerce-operator/tenants/:tenantId/preview", id: "commerceOperatorPreview", summary: "经营者预览套餐变化", access: "saas", permission: "system:tenant:manage", request: "Commerce.PreviewRequest", response: "Commerce.Preview" },
  { method: "POST", path: "/platform/commerce-operator/tenants/:tenantId/invoices", id: "commerceOperatorCreateInvoice", summary: "经营者按预览建立原账单", access: "saas", permission: "system:tenant:manage", request: "Commerce.CreateInvoice", response: "Commerce.Invoice" },
  { method: "POST", path: "/platform/commerce-operator/tenants/:tenantId/invoices/:id/manual", id: "commerceManualPayment", summary: "经营者核实原人工付款凭据", access: "saas", permission: "system:tenant:manage", request: "Commerce.Manual", response: "Commerce.Invoice" },
  { method: "POST", path: "/platform/commerce-operator/tenants/:tenantId/invoices/:id/resolve", id: "commerceResolveInvoice", summary: "明确处理已到账待核账单", access: "saas", permission: "system:tenant:manage", request: "Commerce.ResolveInvoice", response: "Commerce.Invoice" },
  { method: "POST", path: "/platform/commerce-operator/tenants/:tenantId/invoice-result", id: "commerceOperatorInvoiceResult", summary: "经营者按原键核账单", access: "saas", permission: "system:tenant:manage", request: "Commerce.Key", response: "Commerce.Invoice" },
  { method: "POST", path: "/platform/commerce-operator/tenants/:tenantId/invoices/:id/void", id: "commerceOperatorVoid", summary: "经营者明确作废未付款账单", access: "saas", permission: "system:tenant:manage", request: "Commerce.Reason", response: "Commerce.Invoice" },
  { method: "POST", path: "/platform/commerce-operator/tenants/:tenantId/payments/:id/query", id: "commerceOperatorQueryPayment", summary: "经营者只查询Stripe原测试交易", access: "saas", permission: "system:tenant:manage", request: "Commerce.Empty", response: "Commerce.Payment" },
  { method: "POST", path: "/platform/commerce-operator/tenants/:tenantId/payment-result", id: "commerceOperatorPaymentResult", summary: "经营者按原键核对付款", access: "saas", permission: "system:tenant:manage", request: "Commerce.Key", response: "Commerce.Payment" },
  { method: "POST", path: "/platform/commerce-operator/tenants/:tenantId/refunds", id: "commerceRefund", summary: "按原付款发起独立退款", access: "saas", permission: "system:tenant:manage", request: "Commerce.RefundRequest", response: "Commerce.Refund" },
  { method: "GET", path: "/platform/commerce-operator/tenants/:tenantId/refunds/:id", id: "commerceRefundResult", summary: "读取原退款账", access: "saas", permission: "system:tenant:manage", response: "Commerce.Refund" },
  { method: "POST", path: "/platform/commerce-operator/tenants/:tenantId/refunds/:id/manual", id: "commerceManualRefund", summary: "经营者核实人工退款原凭据", access: "saas", permission: "system:tenant:manage", request: "Commerce.ManualRefund", response: "Commerce.Refund" },
  { method: "POST", path: "/platform/commerce-operator/tenants/:tenantId/refunds/:id/query", id: "commerceQueryRefund", summary: "只查询Stripe原退款", access: "saas", permission: "system:tenant:manage", request: "Commerce.Empty", response: "Commerce.Refund" },
  { method: "POST", path: "/platform/commerce-operator/tenants/:tenantId/refund-result", id: "commerceRefundByKey", summary: "按原键核对退款", access: "saas", permission: "system:tenant:manage", request: "Commerce.Key", response: "Commerce.Refund" },
  { method: "POST", path: "/platform/commerce-operator/tenants/:tenantId/refunds/:id/dispatch", id: "commerceDispatchRefund", summary: "明确继续未派发原退款", access: "saas", permission: "system:tenant:manage", request: "Commerce.Empty", response: "Commerce.Refund" }
] as const;
