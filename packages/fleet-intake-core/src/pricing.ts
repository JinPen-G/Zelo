/** 原报价金额、分层审批及附加价值规则。输入方案必须来自当前服务端版本，不能信任请求中的价格权限。 */
import { integer, invalid, normalizeKey } from "./errors";
import { exactInteger, moneyCents, multiply, nullableSum, positiveCount, sum, wholePrice } from "./money";

export type PriceFloors = readonly [number, number, number];
export type ApprovalStage = "處長" | "副總";
export interface HardwareRule {
  item: string; basis: "price" | "discount"; listPrice: number | null; limits: PriceFloors;
}
export interface PlanPricing {
  billing: "monthly" | "oneTime";
  salesFloor: number; directorFloor: number; executiveFloor: number;
  installationFloors?: PriceFloors | null;
  hardwareEnabled?: boolean;
  hardwareRules?: readonly HardwareRule[];
  approvalRoute?: "direct" | "via" | "" | null;
  planUnitCost?: number | null; installationUnitCost?: number | null;
  hardwareCosts?: readonly { item: string; unitCost: number | null }[];
  valueMonths?: number | null;
}
export interface QuoteInput {
  values: { planPrice: unknown; installation: unknown; units: unknown; installs: unknown };
  data: { items?: readonly { item: string; quantity: unknown; price: unknown }[] };
}
export interface QuoteAmounts {
  planPrice: number; units: number; planTotal: number; hasOneTimePlan: boolean; monthlyTotal: number | null;
  installation: number; installs: number; installationTotal: number;
  items: { item: string; quantity: number; price: number; subtotal: number }[];
  hardwareTotal: number; oneTimeTotal: number;
}
export interface ValueBucket { revenue: number | null; cost: number | null; value: number | null }

export function requiredLevel(price: number, floors: PriceFloors): number {
  integer(price);
  if (floors.length !== 3) return invalid("請設定完整的三層價格門檻。");
  for (const floor of floors) integer(floor);
  const index = floors.findIndex(floor => price >= floor);
  return index < 0 ? 3 : index;
}

export function hardwareFloors(rule: HardwareRule): PriceFloors {
  if (rule.basis === "price") return rule.limits;
  if (rule.basis !== "discount") return invalid("硬體核價基準無效。");
  const listPrice = BigInt(integer(rule.listPrice));
  return rule.limits.map(value => {
    const discount = integer(value);
    if (discount > 10_000) return invalid("硬體折扣超出有效範圍。");
    // 原折扣门槛向上取整至元，不可先用浮点计算再round。
    return exactInteger(100n * ((listPrice * (10_000n - BigInt(discount)) + 999_999n) / 1_000_000n));
  }) as unknown as PriceFloors;
}

export function calculateQuote(snapshot: QuoteInput, plan: PlanPricing): { amounts: QuoteAmounts; stages: ApprovalStage[] } {
  const planPrice = wholePrice(moneyCents(snapshot.values.planPrice));
  const installation = wholePrice(moneyCents(snapshot.values.installation));
  const units = positiveCount(snapshot.values.units), installs = positiveCount(snapshot.values.installs);
  if (!plan.installationFloors) return invalid("方案的安裝費職級門檻待設定。");
  let level = Math.max(requiredLevel(planPrice, [plan.salesFloor, plan.directorFloor, plan.executiveFloor]),
    requiredLevel(installation, plan.installationFloors));
  const rules = new Map((plan.hardwareRules ?? []).map(rule => [normalizeKey(rule.item), rule]));
  const items = (snapshot.data.items ?? []).map(input => {
    if (typeof input.item !== "string" || !input.item.trim()) return invalid("請填寫硬體品項。");
    const item = input.item.trim(), quantity = integer(input.quantity, 1), price = wholePrice(moneyCents(input.price));
    if (plan.hardwareEnabled) {
      const rule = rules.get(normalizeKey(item));
      if (!rule) return invalid("有硬體品項未設定核價門檻。");
      level = Math.max(level, requiredLevel(price, hardwareFloors(rule)));
    }
    return { item, quantity, price: price / 100, subtotal: multiply(price, quantity) };
  });
  if (level === 3) return invalid("報價超出已設定的價格權限。");
  if (level === 2 && plan.approvalRoute !== "direct" && plan.approvalRoute !== "via") {
    return invalid("請先設定方案的副總簽核順序。");
  }
  const stages: ApprovalStage[] = level === 2 ? (plan.approvalRoute === "via" ? ["處長", "副總"] : ["副總"]) : level === 1 ? ["處長"] : [];
  const oneTime = plan.billing === "oneTime", planTotal = multiply(planPrice, units), installationTotal = multiply(installation, installs);
  const hardwareTotal = sum(items.map(item => item.subtotal));
  return { amounts: {
    planPrice: planPrice / 100, units, planTotal, hasOneTimePlan: oneTime, monthlyTotal: oneTime ? null : planTotal,
    installation: installation / 100, installs, installationTotal, items, hardwareTotal,
    oneTimeTotal: sum([installationTotal, hardwareTotal, oneTime ? planTotal : 0]),
  }, stages };
}

function valueBucket(revenue: number | null, cost: number | null): ValueBucket {
  return { revenue, cost, value: revenue === null || cost === null ? null : sum([revenue, -cost]) };
}

export function calculateQuoteValue(snapshot: QuoteInput, plan: PlanPricing | null) {
  if (!plan) return null;
  const missing: string[] = [];
  const line = (unit: number | null | undefined, quantity: unknown): number | null => {
    if (unit == null) return null;
    let count: number;
    try { count = positiveCount(quantity); } catch { return null; }
    return multiply(unit, count);
  };
  const price = (value: unknown): number | null => { try { return moneyCents(value); } catch { return null; } };
  const cost = (unit: number | null | undefined, quantity: unknown, label: string): number | null => {
    if (unit == null && !missing.includes(label)) missing.push(label);
    return line(unit, quantity);
  };
  const values = snapshot.values;
  const planRevenue = line(price(values.planPrice), values.units);
  const planCost = cost(plan.planUnitCost, values.units, "方案單位成本");
  const revenues = [line(price(values.installation), values.installs)];
  const costs = [cost(plan.installationUnitCost, values.installs, "安裝成本")];
  const hardwareCosts = new Map((plan.hardwareCosts ?? []).map(entry => [normalizeKey(entry.item), entry.unitCost]));
  for (const entry of snapshot.data.items ?? []) {
    const name = entry.item.trim();
    revenues.push(line(price(entry.price), entry.quantity));
    costs.push(name ? cost(hardwareCosts.get(normalizeKey(name)), entry.quantity, `硬體「${name}」成本`) : null);
  }
  let monthly: ValueBucket | null = valueBucket(planRevenue, planCost);
  if (plan.billing === "oneTime") { revenues.push(planRevenue); costs.push(planCost); monthly = null; }
  const oneTime = valueBucket(nullableSum(revenues), nullableSum(costs));
  let full: (ValueBucket & { months: number }) | null = null;
  if (monthly && plan.valueMonths) {
    const months = integer(plan.valueMonths, 1);
    const overTerm = (key: "revenue" | "cost") => monthly![key] == null || oneTime[key] == null ? null : sum([multiply(monthly![key]!, months), oneTime[key]!]);
    full = { ...valueBucket(overTerm("revenue"), overTerm("cost")), months };
  }
  return { monthly, oneTime, full, missing };
}
