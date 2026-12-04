/** CID 控制表保留原编号与型号，案件占用和手工占用分别记录。 */
import { z } from "zod";
import { OperationIdSchema, QuoteNumberSchema, RevisionSchema } from "./contracts";
import { EquipmentIdSchema } from "./equipment";
import { FleetIntakeError, nextRevision, normalizeKey } from "./errors";

export const VehicleCidSchema = z.string().trim().min(1).max(120);
const descriptor = (max: number) => z.string().trim().min(1).max(max);
const mutation = { operationId: OperationIdSchema, cid: VehicleCidSchema, expected: RevisionSchema };
export const ImportVehicleCidsSchema = z.object({ operationId: OperationIdSchema, modelId: EquipmentIdSchema,
  rows: z.array(z.object({ line: z.number().int().min(2).max(100_001), cid: VehicleCidSchema }).strict()).min(1).max(1000)
}).strict();
export const ChangeVehicleCidSchema = z.discriminatedUnion("action", [
  z.object({ ...mutation, action: z.literal("assign"), groupName: descriptor(120), customer: descriptor(500) }).strict(),
  z.object({ ...mutation, action: z.literal("clear") }).strict()
]);
export const VehicleCidRecordSchema = z.object({
  cidKey: descriptor(600), cid: VehicleCidSchema, model: descriptor(120), modelId: EquipmentIdSchema,
  groupName: descriptor(120).nullable(), customer: descriptor(500).nullable(), assignedAt: z.string().datetime().nullable(),
  caseNumber: QuoteNumberSchema.nullable(), revision: RevisionSchema
}).strict();
export type VehicleCid = z.infer<typeof VehicleCidRecordSchema>;
type CidAssignment = { groupName: string; customer: string; caseNumber: string | null };

export function cidKey(cid: string) {
  const key = normalizeKey(VehicleCidSchema.parse(cid));
  if (!key || key.length > 600) throw new FleetIntakeError("invalid", "請填寫有效的 CID。");
  return key;
}
export function vehicleCidRecord(value: VehicleCid): VehicleCid {
  const record = VehicleCidRecordSchema.parse(value);
  if (cidKey(record.cid) !== record.cidKey || (record.groupName === null) !== (record.assignedAt === null)
    || (record.customer === null) !== (record.assignedAt === null) || record.caseNumber !== null && record.assignedAt === null)
    throw new FleetIntakeError("conflict", "CID 登記資料不完整。");
  return record;
}
export function changeCidAssignment(record: VehicleCid, assignment: CidAssignment | null, at: string): VehicleCid {
  if (!assignment) return vehicleCidRecord({ ...record, groupName: null, customer: null, assignedAt: null,
    caseNumber: null, revision: nextRevision(record.revision) });
  const sameCase = assignment.caseNumber !== null && record.caseNumber === assignment.caseNumber;
  const matchingManual = assignment.caseNumber !== null && record.caseNumber === null && record.groupName !== null && record.customer !== null
    && normalizeKey(record.groupName) === normalizeKey(assignment.groupName) && normalizeKey(record.customer) === normalizeKey(assignment.customer);
  if (record.assignedAt && !sameCase && !matchingManual) throw new FleetIntakeError("conflict", "此 CID 已分配，請重新選擇。");
  if (sameCase && record.groupName === assignment.groupName && record.customer === assignment.customer) return record;
  return vehicleCidRecord({ ...record, ...assignment, assignedAt: record.assignedAt ?? at, revision: nextRevision(record.revision) });
}
