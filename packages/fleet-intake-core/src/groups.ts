/** 群组编号保留前导零，唯一键按原规则去除前导零。首购编号由持租户锁的业务事务分配。 */
import { z } from "zod";
import { OperationIdSchema, QuoteNumberSchema, RevisionSchema } from "./contracts";
import { FleetIntakeError, normalizeKey } from "./errors";

export const FleetGroupKindSchema = z.enum(["FLT", "ENVI", "G0", "FE", "其它"]);
export const FleetGroupPositionSchema = z.enum(["第一套", "第二套"]);
const groupValue = z.string().trim().min(1).max(120);
const groupFields = {
  groupType: FleetGroupKindSchema,
  groupValue,
  groupPosition: FleetGroupPositionSchema
};
export const FleetGroupRecordSchema = z.object({
  ...groupFields,
  groupKey: z.string().min(1).max(600),
  groupName: z.string().min(1).max(120),
  customer: z.string().trim().min(1).max(500),
  sales: z.string().trim().min(1).max(200),
  reservedFor: QuoteNumberSchema.nullable(),
  reservationId: OperationIdSchema.nullable(),
  revision: RevisionSchema
}).strict();
export const ReserveFleetGroupSchema = z.object({
  operationId: OperationIdSchema, number: QuoteNumberSchema, expected: RevisionSchema,
  groupType: FleetGroupKindSchema, groupPosition: FleetGroupPositionSchema, groupValue: groupValue.optional()
}).strict();
export const ReleaseFleetGroupSchema = z.object({
  operationId: OperationIdSchema, number: QuoteNumberSchema, expected: RevisionSchema, groupRevision: RevisionSchema,
  reservationId: OperationIdSchema
}).strict();
const ImportRowSchema = z.object({ line: z.number().int().min(2).max(100_001),
  groupType: z.string().trim().min(1).max(10), groupName: groupValue, groupPosition: FleetGroupPositionSchema,
  customer: FleetGroupRecordSchema.shape.customer, sales: FleetGroupRecordSchema.shape.sales }).strict();
export const ImportFleetGroupsSchema = z.object({
  operationId: OperationIdSchema, rows: z.array(ImportRowSchema).min(1).max(1000)
}).strict();
export type FleetGroup = z.infer<typeof FleetGroupRecordSchema>;
export type FleetGroupKind = FleetGroup["groupType"];

export function fleetGroupIdentity(kind: FleetGroupKind, value: string) {
  const parsed = groupValue.parse(value);
  if (kind !== "其它" && !/^[0-9]{1,18}$/.test(parsed))
    throw new FleetIntakeError("invalid", "請填寫有效的數字群組編號（最多 18 位）。");
  const normalized = kind === "其它" ? normalizeKey(parsed) : BigInt(parsed).toString();
  const groupKey = kind + ":" + normalized;
  if (!normalized || groupKey.length > 600) throw new FleetIntakeError("invalid", "請填寫有效的群組名稱。");
  return { groupKey, groupName: kind === "其它" ? parsed : kind + parsed };
}

export function nextFleetGroupValue(previous: string | null) {
  const value = previous ?? "0";
  if (!/^[0-9]{1,18}$/.test(value)) throw new Error("fleet_group_sequence_invalid");
  const next = (BigInt(value) + 1n).toString();
  if (next.length > 18) throw new FleetIntakeError("conflict", "此類型的群組編號已用盡。");
  return next.padStart(value.length, "0");
}

export function fleetGroupRecord(value: Omit<FleetGroup, "groupKey" | "groupName">): FleetGroup {
  return FleetGroupRecordSchema.parse({ ...value, ...fleetGroupIdentity(value.groupType, value.groupValue) });
}

export function importedFleetGroups(rows: z.infer<typeof ImportFleetGroupsSchema>["rows"]): FleetGroup[] {
  const keys = new Set<string>();
  return rows.map(row => {
    const rawKind = row.groupType.toUpperCase();
    const kind = FleetGroupKindSchema.safeParse(rawKind === "其他" ? "其它" : rawKind);
    if (!kind.success) throw new FleetIntakeError("invalid", `Excel 第 ${row.line} 列群組類型無效。`);
    const groupType = kind.data;
    const value = groupType !== "其它" && row.groupName.toUpperCase().startsWith(groupType)
      ? row.groupName.slice(groupType.length) : row.groupName;
    const record = fleetGroupRecord({ groupType, groupValue: value, groupPosition: row.groupPosition,
      customer: row.customer, sales: row.sales, reservedFor: null, reservationId: null, revision: 1 });
    if (keys.has(record.groupKey)) throw new FleetIntakeError("conflict", `Excel 第 ${row.line} 列群組「${record.groupName}」重複。`);
    keys.add(record.groupKey);
    return record;
  });
}
