/** 原前端价格约束移到服务端；不能靠隐藏表单或相信调用者已计算门槛。 */
import { PlanInputSchema, type PlanRecord } from "./contracts";
import { assertRevision, invalid, nextRevision, normalizeKey } from "./errors";
import { wholePrice } from "./money";

export function savePlan(input: unknown, current: PlanRecord | null, expected: unknown): PlanRecord {
  const plan = PlanInputSchema.parse(input);
  if (current && current.code !== plan.code) return invalid("方案編號不可改變。");
  assertRevision(current?.revision ?? null, expected);
  const ordered = [plan.listPrice, plan.salesFloor, plan.directorFloor, plan.executiveFloor];
  for (const key of ["listPrice", "salesFloor", "directorFloor", "executiveFloor"] as const) wholePrice(plan[key], current?.[key]);
  if (ordered.some((value, index) => index > 0 && value > ordered[index - 1]))
    return invalid("價格請依牌價、業務最低價、處長最低價、副總價由高到低填寫，可填相同金額。");
  if (plan.installationFloors) {
    plan.installationFloors.forEach((price, index) => wholePrice(price, current?.installationFloors?.[index]));
    if (plan.installationFloors[0] < plan.installationFloors[1] || plan.installationFloors[1] < plan.installationFloors[2])
      return invalid("請填寫三個安裝費門檻，由高到低依序為業務、處長、副總。");
  }
  const oldRules = new Map(current?.hardwareRules.map(rule => [normalizeKey(rule.item), rule]) ?? []), names = new Set<string>();
  if (plan.hardwareEnabled && !plan.hardwareRules.length) return invalid("請至少設定一項硬體核價規則。");
  for (const rule of plan.hardwareRules) {
    const key = normalizeKey(rule.item), previous = oldRules.get(key);
    if (!key || names.has(key)) return invalid("硬體核價品名不可重複。");
    names.add(key);
    if (rule.listPrice !== null) wholePrice(rule.listPrice, previous?.listPrice ?? undefined);
    if (rule.basis === "discount") {
      if (!rule.listPrice || rule.limits.some(limit => limit > 10_000)
        || rule.limits[0] > rule.limits[1] || rule.limits[1] > rule.limits[2])
        return invalid("折扣需有正數牌價，並依業務、處長、副總由小到大填寫，最多100%。");
    } else {
      rule.limits.forEach((price, index) => wholePrice(price, previous?.basis === "price" ? previous.limits[index] : undefined));
      if (rule.limits[0] < rule.limits[1] || rule.limits[1] < rule.limits[2]) return invalid("硬體價格門檻必須由高到低。");
    }
  }
  names.clear();
  for (const cost of plan.hardwareCosts) {
    const key = normalizeKey(cost.item);
    if (!key || names.has(key)) return invalid("請填寫不重複的硬體成本品名。");
    names.add(key);
  }
  return { ...plan, revision: nextRevision(current?.revision ?? null) };
}
