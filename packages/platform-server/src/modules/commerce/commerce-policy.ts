/** 经营目录的纯校验与报价。只计算固定版本的最小单位金额及UTC月度周年，
 * 不读权限、不发付款、不写有效订阅；原年费路径继续使用subscription-term。 */
import { requestFingerprint } from "@rental-os/platform-contracts/request-fingerprint";
import { COMMERCE_POLICY_VERSION, type CommerceChangeKind, type CommerceChangePreview, type CommerceMoney,
  type CommercePlanPolicy, type CommercePlanVersion, type CommerceUsageLimit,
  type PublishCommercePlanRequest } from "@rental-os/platform-contracts/commerce";
import { isWithinTerm } from "../subscription/subscription-term";

export class CommercePolicyError extends Error {
  constructor(readonly code: string, readonly field: string, message: string) { super(message); this.name = "CommercePolicyError"; }
}
function fail(field: string, message: string): never { throw new CommercePolicyError("commerce_policy_invalid", field, message); }
const idPattern = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/u;
const meterPattern = /^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*){1,3}$/u;
export const COMMERCE_QUOTE_LIFETIME_MS = 15 * 60 * 1000;
const MAX_MINOR = 99_999_999n;
const MAX_USAGE = 9_007_199_254_740_991n;

export function commerceOperationKey(value: string): string {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{16,80}$/u.test(value)) fail("operationKey", "操作键须为16–80位字母、数字、下划线或连字符；中断后使用原键查询");
  return value;
}

export function commerceCount(value: string, field: string, max = MAX_USAGE): bigint {
  if (typeof value !== "string" || !/^(?:0|[1-9][0-9]{0,15})$/u.test(value)) fail(field, "须使用非负整数字符串，不能使用小数或指数格式");
  const parsed = BigInt(value);
  if (parsed > max) fail(field, "超出当前合同允许的整数范围");
  return parsed;
}

export function commerceMoney(value: CommerceMoney, field = "price", allowZero = false): CommerceMoney {
  if (!value || value.currency !== "USD" || value.minorUnit !== 2) fail(field, "当前沙箱政策仅支持 USD，最小单位为分（2位）；其他币种须发布相应政策版本");
  const amount = commerceCount(value.amountMinor, `${field}.amountMinor`, MAX_MINOR);
  if (!allowZero && amount === 0n) fail(field, "套餐价格必须大于零；试用通过独立试用政策表示");
  return { currency: "USD", minorUnit: 2, amountMinor: amount.toString() };
}

/** 对已有Decimal(12,2)合同作精确文本转换，不先转为浮点数运算。 */
export function commerceMajorAmount(value: CommerceMoney): string {
  const amount = BigInt(commerceMoney(value, "amount", true).amountMinor);
  return `${amount / 100n}.${(amount % 100n).toString().padStart(2, "0")}`;
}

function integer(value: number, field: string, min: number, max: number) {
  if (!Number.isSafeInteger(value) || value < min || value > max) fail(field, `须为${min}–${max}的整数`);
  return value;
}
function cleanText(value: string, field: string, max: number) {
  if (typeof value !== "string" || !value.trim() || value !== value.trim() || value.length > max || /[\u0000-\u001f\u007f]/u.test(value)) fail(field, "文本为空、过长或包含控制字符");
  return value;
}

export function validateCommercePlan(input: PublishCommercePlanRequest): PublishCommercePlanRequest {
  if (!input || typeof input.planCode !== "string" || input.planCode.length > 64 || !idPattern.test(input.planCode)
    || ["standard", "pro", "platform"].includes(input.planCode)) fail("planCode", "使用独立的通用目录编码，不能覆盖原standard/pro或保留编码");
  integer(input.version, "version", 1, 1_000_000);
  cleanText(input.name, "name", 80);
  const p = input.policy;
  if (!p || p.schemaVersion !== COMMERCE_POLICY_VERSION || p.subscriptionMapping !== "standard" || p.mode !== "sandbox"
    || p.interval !== "month" || p.timeZone !== "UTC" || p.graceDays !== 0 || p.upgrade !== "remaining_time_half_up"
    || p.downgrade !== "period_end" || p.cancellation !== "period_end" || p.refundEntitlements !== "unchanged"
    || typeof p.taxInclusive !== "boolean") fail("policy", "经营政策版本、模式、原订阅映射或生命周期策略不受支持");
  integer(p.trialDays, "policy.trialDays", 0, 90);
  integer(p.humanSeats, "policy.humanSeats", 1, 100_000);
  integer(p.serviceIdentities, "policy.serviceIdentities", 0, 100_000);
  const price = commerceMoney(p.price);
  if (!Array.isArray(p.features) || p.features.length > 40 || new Set(p.features).size !== p.features.length) fail("policy.features", "最多40条不重复的商业说明");
  p.features.forEach(value => cleanText(value, "policy.features", 160));
  if (!Array.isArray(p.usage) || p.usage.length > 32) fail("policy.usage", "最多32项已登记用量");
  const codes = new Set<string>();
  const usage: CommerceUsageLimit[] = p.usage.map(row => {
    if (!row || typeof row.code !== "string" || row.code.length > 96 || !meterPattern.test(row.code) || codes.has(row.code)
      || !["count", "byte"].includes(row.unit) || !["occupancy", "period_total"].includes(row.kind)) fail("policy.usage", "计量代码重复或格式、单位、类型不受支持");
    codes.add(row.code);
    return { code: row.code, unit: row.unit, kind: row.kind, limit: commerceCount(row.limit, `policy.usage.${row.code}.limit`).toString() };
  });
  // 明确重建受支持字段，客户端多余字段不能进入持久政策摘要或执行决策。
  return { planCode: input.planCode, version: input.version, name: input.name, policy: {
    schemaVersion: COMMERCE_POLICY_VERSION, subscriptionMapping: "standard", mode: "sandbox", price,
    taxInclusive: p.taxInclusive, interval: "month", timeZone: "UTC", trialDays: p.trialDays, graceDays: 0,
    upgrade: "remaining_time_half_up", downgrade: "period_end", cancellation: "period_end", refundEntitlements: "unchanged",
    humanSeats: p.humanSeats, serviceIdentities: p.serviceIdentities, usage, features: [...p.features]
  } };
}

export function commercePlanDigest(input: PublishCommercePlanRequest): string { return requestFingerprint(validateCommercePlan(input)); }

/** 明确按原锚点计算第N个月，1月31日→2月末→3月31日，不逐期累加漂移。 */
export function commerceMonthAnniversary(anchor: Date, months: number): Date {
  if (!(anchor instanceof Date) || !Number.isFinite(anchor.getTime()) || anchor.getUTCFullYear() < 2000 || anchor.getUTCFullYear() > 9998)
    fail("billingAnchor", "账期锚点必须是2000–9998年的有效UTC时点");
  integer(months, "months", 0, 120_000);
  const year = anchor.getUTCFullYear() + Math.floor((anchor.getUTCMonth() + months) / 12), month = (anchor.getUTCMonth() + months) % 12;
  if (year > 9999) fail("months", "账期超出支持的时间范围");
  const days = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(anchor.getUTCDate(), days), anchor.getUTCHours(), anchor.getUTCMinutes(), anchor.getUTCSeconds(), anchor.getUTCMilliseconds()));
}

export function commerceUsagePeriod(anchor: Date, occurredAt: Date) {
  if (!(occurredAt instanceof Date) || !Number.isFinite(occurredAt.getTime()) || occurredAt < anchor) fail("occurredAt", "计量时点不属于原账期锚点之后");
  let index = (occurredAt.getUTCFullYear() - anchor.getUTCFullYear()) * 12 + occurredAt.getUTCMonth() - anchor.getUTCMonth();
  if (commerceMonthAnniversary(anchor, index) > occurredAt) index -= 1;
  return { start: commerceMonthAnniversary(anchor, index), end: commerceMonthAnniversary(anchor, index + 1) };
}

export interface CommerceOriginalTerm {
  revision: number;
  planVersionId: string;
  startAt: Date;
  endAt: Date;
  billingAnchor: Date;
  trial: boolean;
  cancelAtPeriodEnd: boolean;
  scheduledTerm: { id: string; endAt: Date; billingAnchor: Date; cancelAtPeriodEnd: boolean } | "unavailable" | null;
}
export interface CommerceQuoteInput {
  kind: CommerceChangeKind;
  current: CommerceOriginalTerm | null;
  source: CommercePlanVersion | null;
  target: CommercePlanVersion | null;
  expectedRevision: number;
  at: Date;
  occupancy: { humans: number; services: number; usage: Readonly<Record<string, string>> };
}

export function quoteCommerceChange(input: CommerceQuoteInput): CommerceChangePreview {
  const { current, source, target, kind, at } = input;
  if (!["purchase", "renew", "upgrade", "downgrade", "cancel"].includes(kind)) fail("kind", "不支持的套餐调整");
  integer(input.expectedRevision, "expectedRevision", 0, 2_147_483_647);
  if (!(at instanceof Date) || !Number.isFinite(at.getTime())) fail("at", "报价时点无效");
  if ((current?.revision ?? 0) !== input.expectedRevision) throw new CommercePolicyError("commerce_revision_conflict", "expectedRevision", "原订阅已变化，请重新预览");
  if (current && (!source || source.id !== current.planVersionId) || !current && source) fail("source", "缺少与原订阅精确绑定的目录版本，不能回退为standard");
  for (const plan of [source, target]) if (plan && commercePlanDigest(plan) !== plan.policyDigest) fail("plan", "目录版本内容与原摘要不一致");
  if (kind !== "cancel" && (!target || target.retiredAt)) fail("targetPlanVersionId", "目标目录版本不存在或已停止新办理");
  if (kind === "cancel" && target) fail("targetPlanVersionId", "取消不接受目标套餐");
  const scheduled = current?.scheduledTerm;
  if (scheduled === "unavailable" || (scheduled && kind !== "cancel"))
    throw new CommercePolicyError("commerce_pending_change", "current", "已有下期排期，请先核对原账单及下期服务");
  const active = !!current && isWithinTerm(at.toISOString(), current.startAt.toISOString(), current.endAt.toISOString());
  const startsOnConfirmation = kind === "purchase" || (kind === "renew" && !!current && current.endAt <= at);
  let start = new Date(at), end = commerceMonthAnniversary(start, 1), anchor = new Date(start);
  let amount = BigInt(target?.policy.price.amountMinor ?? "0");
  const pending: string[] = [];
  if (kind === "purchase") {
    if (current && !current.trial && current.endAt > at) fail("kind", "有效或待生效的付费订阅应使用续期或调整入口");
  } else {
    if (!current || !source) fail("current", "该操作需要原订阅和原目录版本");
    if (kind === "renew") {
      if (source.id !== target!.id) fail("targetPlanVersionId", "续期使用原合同版本；变更版本须显式预览升降级");
      start = current.endAt > at ? new Date(current.endAt) : new Date(at);
      const period = startsOnConfirmation ? null : commerceUsagePeriod(current.billingAnchor, start);
      const aligned = !current.trial && period?.start.getTime() === start.getTime();
      anchor = aligned ? new Date(current.billingAnchor) : new Date(start);
      end = aligned && period ? period.end : commerceMonthAnniversary(start, 1);
    } else if (kind === "cancel") {
      if (!active) fail("current", "仅当前有效订阅可以登记期末取消");
      const ending = scheduled || current;
      if (ending.cancelAtPeriodEnd) throw new CommercePolicyError("commerce_pending_change", "current", "该期间已经登记期末取消");
      start = new Date(ending.endAt); end = new Date(start); anchor = new Date(ending.billingAnchor); amount = 0n;
      if (scheduled) pending.push("已付款的下期保持有效，取消在该期结束时生效；本次不收费、不退款");
      else pending.push("当前期间保持；到期后停止新增占用，原账单与业务原结果继续受权可读");
    } else {
      if (!active || current.trial) fail("current", "升降级需要有效付费期间；试用转付费使用开通");
      if (source.policy.price.currency !== target!.policy.price.currency || source.policy.taxInclusive !== target!.policy.taxInclusive)
        fail("targetPlanVersionId", "币种或税口径变化需要经营者单独核对，不能按比例直接替换");
      const difference = amount - BigInt(source.policy.price.amountMinor);
      if (kind === "upgrade") {
        if (difference <= 0n) fail("targetPlanVersionId", "即时升级须选择月费更高的明确版本");
        const duration = BigInt(current.endAt.getTime() - current.startAt.getTime()), remaining = BigInt(current.endAt.getTime() - at.getTime());
        amount = (difference * remaining * 2n + duration) / (duration * 2n);
        end = new Date(current.endAt); anchor = new Date(current.billingAnchor);
        pending.push("原付款确认且原订阅修订仍匹配后生效；unknown保留原套餐");
      } else {
        if (difference > 0n) fail("targetPlanVersionId", "更高月费使用升级入口");
        start = new Date(current.endAt); anchor = new Date(current.billingAnchor);
        const period = commerceUsagePeriod(anchor, start);
        if (period.start.getTime() !== start.getTime()) fail("current", "原期末不在月度周年边界，须经营者核对");
        end = period.end;
        pending.push("下期付款确认才登记下期；当前期间与超额历史数据保留");
      }
    }
  }
  const overLimit: string[] = [];
  integer(input.occupancy.humans, "occupancy.humans", 0, 2_147_483_647);
  integer(input.occupancy.services, "occupancy.services", 0, 2_147_483_647);
  if (target) {
    if (input.occupancy.humans > target.policy.humanSeats) overLimit.push("human_seats");
    if (input.occupancy.services > target.policy.serviceIdentities) overLimit.push("service_identities");
    for (const meter of target.policy.usage) {
      const observed = input.occupancy.usage[meter.code];
      if (observed === undefined) pending.push(`用量${meter.code}待核，不视作零`);
      else if (commerceCount(observed, `occupancy.${meter.code}`) > BigInt(meter.limit)) overLimit.push(meter.code);
    }
  }
  const quote: Omit<CommerceChangePreview, "digest"> = { kind, sourcePlanVersionId: source?.id ?? null, targetPlanVersionId: target?.id ?? null,
    ...(scheduled && { scheduledTermId: scheduled.id }),
    ...(startsOnConfirmation && { startsOnConfirmation: true as const }),
    expectedRevision: input.expectedRevision, effectiveAt: start.toISOString(), periodStart: start.toISOString(), periodEnd: end.toISOString(),
    billingAnchor: anchor.toISOString(), price: { currency: "USD", minorUnit: 2, amountMinor: amount.toString() },
    taxInclusive: (target ?? source)!.policy.taxInclusive, quotedAt: at.toISOString(),
    expiresAt: new Date(at.getTime() + COMMERCE_QUOTE_LIFETIME_MS).toISOString(), overLimit, pendingItems: pending };
  return { ...quote, digest: requestFingerprint(quote) };
}

/** 只供经营者显式发布的沙箱样例；导入本模块没有发布、开通或试用副作用。 */
export function commerceSandboxPlans(): readonly PublishCommercePlanRequest[] {
  const common: Omit<CommercePlanPolicy, "price" | "humanSeats" | "serviceIdentities" | "features"> = {
    schemaVersion: COMMERCE_POLICY_VERSION, subscriptionMapping: "standard", mode: "sandbox", taxInclusive: true,
    interval: "month", timeZone: "UTC", trialDays: 14, graceDays: 0, upgrade: "remaining_time_half_up",
    downgrade: "period_end", cancellation: "period_end", refundEntitlements: "unchanged", usage: []
  };
  return [
    { planCode: "saas-starter", version: 1, name: "Starter 沙箱", policy: { ...common, price: { currency: "USD", minorUnit: 2, amountMinor: "1000" }, humanSeats: 3, serviceIdentities: 0, features: ["3个人类席位（含管理员及有效邀请预留）"] } },
    { planCode: "saas-team", version: 1, name: "Team 沙箱", policy: { ...common, price: { currency: "USD", minorUnit: 2, amountMinor: "3000" }, humanSeats: 10, serviceIdentities: 2, features: ["10个人类席位", "2个显式服务身份配额；不授予调用权限"] } }
  ];
}
