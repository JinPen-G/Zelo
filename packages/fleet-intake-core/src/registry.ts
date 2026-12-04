/** 客户唯一键、区域与目标的确定规则；身份和当前成员关系仍由同一宿主事务核定。 */
import { CustomerInputSchema, RegionInputSchema, SaveTargetsSchema, type CustomerRecord, type RegionRecord, type SalesTargets } from "./contracts";
import { assertRevision, invalid, nextRevision, normalizeKey } from "./errors";
import { moneyCents } from "./money";

export function customerRecord(input: unknown, id: string, current: CustomerRecord | null, expected: unknown): CustomerRecord {
  const data = CustomerInputSchema.parse(input), taxId = normalizeKey(data.taxId);
  if (taxId && !/^[0-9]{8}$/.test(taxId)) return invalid("統一編號請輸入 8 碼數字。");
  if (current && current.id !== id) return invalid("客戶識別不可改變。");
  assertRevision(current?.revision ?? null, expected);
  const lookupKey = taxId ? `tax:${taxId}` : `name:${normalizeKey(data.customer)}`;
  if (lookupKey.length > 600) return invalid("正規化後的客戶名稱過長。");
  return { ...data, id, taxId, lookupKey,
    revision: nextRevision(current?.revision ?? null) };
}
export function regionRecord(input: unknown, id: string, current: RegionRecord | null, expected: unknown): RegionRecord {
  const data = RegionInputSchema.parse(input);
  if (current && current.id !== id) return invalid("區域識別不可改變。");
  assertRevision(current?.revision ?? null, expected);
  const key = normalizeKey(data.name);
  if (key.length > 320) return invalid("正規化後的區域名稱過長。");
  return { ...data, id, key, revision: nextRevision(current?.revision ?? null) };
}
export function targetsRecord(input: unknown, current: SalesTargets | null): SalesTargets {
  const data = SaveTargetsSchema.parse(input);
  if (current && (current.year !== data.year || current.salesId !== data.salesId)) return invalid("目標範圍不一致。");
  assertRevision(current?.revision ?? null, data.expected);
  return { year: data.year, salesId: data.salesId, targets: data.targets.map(value => value === null ? null : moneyCents(value)),
    revision: nextRevision(current?.revision ?? null) };
}
