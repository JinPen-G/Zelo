/** 合约期数与旧业绩口径。UTC只用于无时区日期运算，不能引入本机时区。 */
import { integer, invalid, normalizeKey } from "./errors";
import { moneyCents, multiply, nullableSum, sum } from "./money";

export function parseDate(value: string): { year: number; month: number; day: number } {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return invalid("請選擇有效日期。");
  const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return invalid("請選擇有效日期。");
  return { year, month, day };
}
function daysInMonth(year: number, month: number): number {
  return month === 2 ? (year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 29 : 28) : [4, 6, 9, 11].includes(month) ? 30 : 31;
}
function format(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function contractEndDate(start: string | null, months: number | null): string | null {
  if (!start || !months) return null;
  integer(months, 1);
  const first = parseDate(start), index = first.year * 12 + first.month - 1 + months;
  let year = Math.floor(index / 12), month = index % 12 + 1;
  if (year > 9999) return null;
  const lastDay = daysInMonth(year, month);
  // 原规则：目标月没有同日时取末日；存在同日则取前一天。
  if (first.day > lastDay) return format(year, month, lastDay);
  let day = first.day - 1;
  if (!day) { if (--month === 0) { month = 12; year--; } day = daysInMonth(year, month); }
  return format(year, month, day);
}

export function billedMonthsInYear(start: string | null, months: number | null, year: number): number | null {
  if (!start || !months) return null;
  integer(months, 1); integer(year, 1);
  const first = parseDate(start), firstMonth = first.year * 12 + first.month - 1, yearStart = year * 12;
  return Math.max(0, Math.min(firstMonth + months, yearStart + 12) - Math.max(firstMonth, yearStart));
}

export interface PerformanceSnapshot {
  data: { units: number | null; planPrice?: unknown; installation?: unknown; items?: { item: string; price: unknown }[] };
  plan?: { planUnitCost?: number | null; hardwareCosts?: { item: string; unitCost: number | null }[] };
}
export function performanceAmounts(snapshot: PerformanceSnapshot, monthly: boolean, months: number | null, start: string | null, year: number) {
  const { data } = snapshot, plan = snapshot.plan ?? {}, units = data.units;
  if (units != null) integer(units, 1);
  const planPrice = data.planPrice == null ? null : moneyCents(data.planPrice), planCost = plan.planUnitCost ?? null;
  const installationPrice = data.installation == null ? null : moneyCents(data.installation);
  const costMap = new Map((plan.hardwareCosts ?? []).map(item => [normalizeKey(item.item), item.unitCost]));
  const hardwarePrices = (data.items ?? []).map(item => item.price == null ? null : moneyCents(item.price));
  const hardwareCosts = (data.items ?? []).map(item => costMap.get(normalizeKey(item.item)) ?? null);
  const annualMonths = monthly ? billedMonthsInYear(start, months, year) : 0;
  const extend = (...prices: (number | null)[]): number | null => {
    const total = nullableSum(prices);
    return total == null || units == null ? null : multiply(total, units);
  };
  const periods = monthly ? months : 1, annualPeriods = monthly ? annualMonths : 1;
  const fullPrice = planPrice == null || periods == null ? null : multiply(planPrice, periods);
  const yearlyPrice = planPrice == null || annualPeriods == null ? null : multiply(planPrice, annualPeriods);
  const margin = planPrice == null || planCost == null || periods == null ? null : multiply(sum([planPrice, -planCost]), periods);
  const priceSum = nullableSum(hardwarePrices), costSum = nullableSum(hardwareCosts);
  const hardwareMargin = priceSum == null || costSum == null ? null : sum([priceSum, -costSum]);
  // 历史业绩表按每台硬体单价之和乘方案台数，不等于报价中的每项quantity，也不扣安装成本。
  // 这里保留原口径；任何统一报表口径的变更须另作版本，不能改写历史结果。
  return { revenue: extend(fullPrice, ...hardwarePrices, installationPrice), annualRevenue: extend(yearlyPrice, ...hardwarePrices, installationPrice),
    value: extend(margin, installationPrice, hardwareMargin), monthlyUnitPrice: monthly ? planPrice : null, planUnitCost: planCost,
    installation: extend(installationPrice), hardware: extend(...hardwarePrices) };
}
