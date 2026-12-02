/** SaaS 经营的版本化目录、报价和原结果合同。金额为十进制最小单位字符串；
 * 付款、订阅、Core许可、成员权限和AI预算各有权威，本合同不互相授予这些权限。 */
export const COMMERCE_POLICY_VERSION = "saas-monthly-v1" as const;

export interface CommerceMoney {
  currency: "USD";
  minorUnit: 2;
  amountMinor: string;
}

export interface CommerceUsageLimit {
  /** 由受控宿主登记的计量代码；请求或模型不能登记新的计量生产者。 */
  code: string;
  unit: "count" | "byte";
  kind: "occupancy" | "period_total";
  limit: string;
}

export interface CommercePlanPolicy {
  schemaVersion: typeof COMMERCE_POLICY_VERSION;
  /** 显式映射到原订阅；v1 不开放 Rental PRO 销售，也不转换既有订阅。 */
  subscriptionMapping: "standard";
  mode: "sandbox";
  price: CommerceMoney;
  taxInclusive: boolean;
  interval: "month";
  timeZone: "UTC";
  trialDays: number;
  graceDays: 0;
  upgrade: "remaining_time_half_up";
  downgrade: "period_end";
  cancellation: "period_end";
  refundEntitlements: "unchanged";
  humanSeats: number;
  serviceIdentities: number;
  usage: readonly CommerceUsageLimit[];
  /** 仅展示商业内容，不作为 permission/Core grant，也不接收可执行路径。 */
  features: readonly string[];
}

export interface PublishCommercePlanRequest {
  planCode: string;
  version: number;
  name: string;
  policy: CommercePlanPolicy;
}

export interface CommercePlanVersion extends PublishCommercePlanRequest {
  id: string;
  policyDigest: string;
  publishedAt: string;
  retiredAt: string | null;
}

/** 按原编码/版本核对完整候选；没读到记录不证明未提交，也不授权重新发布。 */
export type CommercePlanObservation =
  | { state: "observed"; plan: CommercePlanVersion; matchesCandidate: boolean }
  | { state: "not_observed"; retryable: false };

export type CommerceChangeKind = "purchase" | "renew" | "upgrade" | "downgrade" | "cancel";
export interface PreviewCommerceChangeRequest {
  targetPlanVersionId?: string;
  kind: CommerceChangeKind;
  expectedRevision: number;
}

/** 只读预览。正式账单会在原租户锁内重读相同版本和修订，摘要相同才保存。 */
export interface CommerceChangePreview {
  kind: CommerceChangeKind;
  sourcePlanVersionId: string | null;
  targetPlanVersionId: string | null;
  /** 仅期末取消已确认下期时绑定原订阅分段。历史报价没有此字段，保持原摘要。 */
  scheduledTermId?: string;
  expectedRevision: number;
  /** 开通或到期后续期的预览期间为估算；锁内确认付款时建立实际月度锚点。 */
  startsOnConfirmation?: true;
  effectiveAt: string;
  periodStart: string;
  periodEnd: string;
  billingAnchor: string;
  price: CommerceMoney;
  taxInclusive: boolean;
  quotedAt: string;
  expiresAt: string;
  overLimit: readonly string[];
  pendingItems: readonly string[];
  digest: string;
}

export interface CreateCommerceInvoiceRequest extends PreviewCommerceChangeRequest {
  operationKey: string;
  expectedPreview: CommerceChangePreview;
}

export type CommerceInvoiceStatus = "open" | "paid" | "paid_pending_review" | "applied" | "void" | "refunded";
export type CommercePaymentStatus = "prepared" | "dispatching" | "pending" | "unknown" | "succeeded" | "failed";
export type CommercePaymentMethod = "manual" | "stripe_test";
export interface CommercePaymentResult {
  id: string;
  invoiceId: string;
  method: CommercePaymentMethod;
  status: CommercePaymentStatus;
  amount: CommerceMoney;
  providerObjectId: string | null;
  confirmedAt: string | null;
  /** 只允许原操作查询；unknown 永不投影为可重新创建同一付款。 */
  nextAction: "dispatch_original" | "query_original" | "open_checkout" | "none";
  checkoutUrl?: string;
}

export interface CommerceInvoiceView {
  id: string;
  tenantId: string;
  status: CommerceInvoiceStatus;
  quote: CommerceChangePreview;
  plan: CommercePlanVersion | null;
  createdAt: string;
  paidAt: string | null;
  appliedAt: string | null;
  appliedPeriod: { startAt: string; endAt: string } | null;
  payments: readonly CommercePaymentResult[];
  refunded: CommerceMoney;
  /** 原报价不覆盖；迟到到账的明确重新应用保留新的预览及办理依据。 */
  resolution: { kind: "apply" | "close_refunded"; reason: string; resolvedAt: string; quote: CommerceChangePreview | null } | null;
  refunds: readonly CommerceRefundView[];
  /** 账单不是法定税务发票；不返回渠道原报文、卡资料或凭据。 */
  documentType: "commercial_statement";
}

export interface CommerceOccupancy {
  activeMembers: number;
  reservedInvitations: number;
  humanLimit: number;
  serviceIdentities: number;
  serviceLimit: number;
  overLimit: boolean;
}

export interface CommerceUsageView {
  code: string;
  unit: CommerceUsageLimit["unit"];
  kind: CommerceUsageLimit["kind"];
  periodStart: string | null;
  periodEnd: string | null;
  used: string | null;
  limit: string;
  /** 缺原数据保留 unavailable，不能用 0 代替。 */
  availability: "observed" | "unavailable";
  closed: boolean;
  /** 原计量期版本与当前限额版本分开，升级不追改历史用量。 */
  recordedPlanVersionId: string | null;
  limitPlanVersionId: string;
}

export type CommerceScheduledTermView =
  | { status: "confirmed"; plan: CommercePlanVersion; startAt: string; endAt: string; cancelAtPeriodEnd: boolean; invoiceId: string }
  | { status: "unavailable" };

export interface CommerceTenantView {
  tenantId: string;
  revision: number;
  status: "legacy" | "unconfigured" | "pending" | "trial" | "active" | "expired" | "cancelled" | "unavailable";
  plan: CommercePlanVersion | null;
  startAt: string | null;
  endAt: string | null;
  cancelAtPeriodEnd: boolean;
  scheduledTerm: CommerceScheduledTermView | null;
  occupancy: CommerceOccupancy | null;
  usage: readonly CommerceUsageView[];
  /** 无有效订阅时仍保留受权账单/付款/原结果入口。 */
  allowedActions: readonly ("read_original" | "manage_billing" | "add_occupancy")[];
}

export interface StartCommerceOnboardingRequest {
  operationKey: string;
  recoverySecret: string;
  email: string;
  tenantCode: string;
  tenantName: string;
  displayName: string;
  planVersionId: string;
}

export interface CommerceOnboardingResult {
  id: string;
  status: "awaiting_email" | "verified" | "completed" | "expired";
  delivery: "queued" | "sent" | "unknown" | "failed";
  tenantCode: string | null;
  /** 原结果只返回登录指引，不签发会话、不再返回密码或验证Token。 */
  nextAction: "verify_email" | "finish_original" | "login" | "contact_operator";
}

/** 仅start在原父锁内确认无原申请、且未尝试创建时返回。404/普通4xx不具有此语义。 */
export interface CommerceOnboardingNotCreated {
  code: "commerce_onboarding_not_created";
  operationKey: string;
  message: string;
}

export interface SaveCommerceOperatorConfigRequest {
  expectedVersion: number;
  selfService: boolean;
  publicBaseUrl: string;
  /** 省略保留原配置；null明确停用。凭据永不回显。 */
  smtp?: { host: string; port: number; secure: boolean; fromEmail: string; fromName?: string; username: string; password: string } | null;
  stripeTest?: { secretKey: string; webhookSecret: string } | null;
}

export interface CommerceOperatorConfigView {
  id: string | null;
  version: number;
  selfService: boolean;
  deploymentAllowsSelfService: boolean;
  publicBaseUrl: string | null;
  mailConfigured: boolean;
  stripeTestConfigured: boolean;
  productionPayments: "disabled";
}

export interface ConfirmCommerceManualPaymentRequest {
  operationKey: string;
  externalReference: string;
  amount: CommerceMoney;
  reason: string;
}

export interface RequestCommerceRefund {
  operationKey: string;
  paymentId: string;
  amount: CommerceMoney;
  reason: string;
}

export interface ResolveCommerceInvoiceRequest {
  kind: "apply" | "close_refunded";
  operationKey: string;
  reason: string;
  preview?: CommerceChangePreview;
}

export interface CommerceRefundView {
  id: string;
  paymentId: string;
  amount: CommerceMoney;
  status: CommercePaymentStatus;
  entitlementEffect: "unchanged";
  originalResultRequired: boolean;
  nextAction: "dispatch_original" | "confirm_manual" | "query_original" | "none";
}
