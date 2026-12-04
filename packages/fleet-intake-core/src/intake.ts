/** 签回案件的进件内容只保存已查证的群组、CID 和选品快照。 */
import { z } from "zod";
import { isDeepStrictEqual } from "node:util";
import { VehicleCidSchema } from "./cids";
import { OperationIdSchema, QuoteNumberSchema, RevisionSchema } from "./contracts";
import { EquipmentSelectionSchema, resolveEquipmentSelection } from "./equipment";
import { FleetIntakeError, nextRevision, normalizeKey } from "./errors";
import { FleetGroupKindSchema, FleetGroupPositionSchema, fleetGroupIdentity, type FleetGroup } from "./groups";
import { signedQuoteSnapshot, type FleetActor, type QuoteRecord } from "./quotes";

const label = (limit: number) => z.string().trim().min(1).max(limit);
export const CaseTypeSchema = z.enum(["首購", "增購", "溫度校驗", "大餅校驗", "續約"]);
const ShippingItemSchema = z.object({ name: label(240), unit: label(30), quantity: z.string().trim()
  .regex(/^[0-9]{1,9}(?:\.[0-9]{1,4})?$/).refine(value => /[1-9]/.test(value)) }).strict();
export const SaveIntakeSchema = z.object({
  operationId: OperationIdSchema, number: QuoteNumberSchema, expected: RevisionSchema,
  sn: label(120), so: label(120), caseType: CaseTypeSchema,
  groupType: FleetGroupKindSchema, groupValue: label(120), groupPosition: FleetGroupPositionSchema.optional(),
  deviceCid: VehicleCidSchema, equipment: EquipmentSelectionSchema,
  contractPlan: label(160).optional(), pickingNote: z.string().trim().max(1500).optional(),
  shippingItems: z.array(ShippingItemSchema).max(200).optional()
}).strict();
type IntakeInput = z.infer<typeof SaveIntakeSchema>;
type SelectedEquipment = Awaited<ReturnType<typeof resolveEquipmentSelection>>;
type IntakeDetails = Pick<IntakeInput, "sn" | "so" | "caseType" | "groupType" | "groupValue" | "deviceCid"
  | "contractPlan" | "pickingNote" | "shippingItems"> & SelectedEquipment & {
    groupName: string; groupPosition: z.infer<typeof FleetGroupPositionSchema>;
  };
export type FleetOrderNumbers = IntakeDetails & { time: string; recordedBy: string; handedOffAt: string };

function contractPlanName(record: QuoteRecord) {
  const plan = signedQuoteSnapshot(record).plan ?? record.snapshot.plan;
  return record.delivery?.orderNumbers?.contractPlan ?? (plan?.name || plan?.publicName || plan?.code || "");
}

export function intakeCaseProjection(record: QuoteRecord) {
  if (!record.delivery?.signedContract) throw new FleetIntakeError("not_found", "找不到已簽回的案件。");
  return { number: record.number, revision: record.revision, version: record.version,
    customer: record.snapshot.values.customer, sales: record.snapshot.sales.name, contractPlan: contractPlanName(record),
    signedAt: record.delivery.signedContractAt ?? null, orderNumbers: record.delivery.orderNumbers ?? null,
    activated: Object.hasOwn(record.delivery, "activation") };
}

export function intakeGroup(record: QuoteRecord, input: IntakeInput, group: FleetGroup | null) {
  const given = fleetGroupIdentity(input.groupType, input.groupValue);
  const previous = record.delivery?.orderNumbers;
  const correctGroup = group?.groupKey === given.groupKey && (input.caseType === "首購"
    ? group.reservedFor === record.number : normalizeKey(group.customer) === normalizeKey(record.snapshot.values.customer));
  if (correctGroup) {
    if (input.groupPosition && input.groupPosition !== group.groupPosition)
      throw new FleetIntakeError("conflict", `群組「${group.groupName}」已登記為${group.groupPosition}。`);
    return { groupValue: group.groupValue, groupName: group.groupName, groupPosition: group.groupPosition };
  }
  const kept = previous?.caseType === input.caseType && typeof previous.groupName === "string"
    && normalizeKey(previous.groupName) === normalizeKey(given.groupName);
  if (!kept && (input.caseType === "首購" || input.caseType === "增購"))
    throw new FleetIntakeError("invalid", input.caseType === "首購" ? "請先預留此案件的首購群組。" : "請選擇此客戶的既有群組。");
  const groupPosition = input.groupPosition ?? (kept ? previous.groupPosition : undefined);
  if (!groupPosition) throw new FleetIntakeError("invalid", "請選擇第一套或第二套。");
  return { groupValue: input.groupValue, groupName: given.groupName, groupPosition };
}

export function intakeDetails(record: QuoteRecord, input: IntakeInput, group: ReturnType<typeof intakeGroup>, equipment: SelectedEquipment): IntakeDetails {
  const previous = record.delivery?.orderNumbers;
  const contractPlan = input.contractPlan ?? contractPlanName(record);
  const pickingNote = input.pickingNote ?? previous?.pickingNote;
  const shippingItems = input.shippingItems ?? previous?.shippingItems;
  return { sn: input.sn, so: input.so, caseType: input.caseType, groupType: input.groupType, ...group, deviceCid: input.deviceCid,
    ...equipment, ...(contractPlan ? { contractPlan } : {}),
    ...(pickingNote || previous?.pickingNote !== undefined ? { pickingNote } : {}),
    ...(shippingItems?.length || previous?.shippingItems !== undefined ? { shippingItems } : {}) };
}

export function recordIntake(record: QuoteRecord, details: IntakeDetails, actor: FleetActor, now: string) {
  const previous = record.delivery?.orderNumbers;
  if (previous && Object.entries(details).every(([key, value]) => isDeepStrictEqual(previous[key as keyof FleetOrderNumbers] ?? "", value)))
    return null;
  if (Object.hasOwn(record.delivery ?? {}, "activation") &&
    (!previous || previous.caseType || details.sn !== previous.sn || details.so !== previous.so))
    throw new FleetIntakeError("conflict", "帳號已開通，進件資料已鎖定。");
  const handedOffAt = previous?.handedOffAt ?? record.history.find(entry =>
    ["已登錄 SN／SO，送交開通行政", "已登錄 SN／SO 編號"].includes(entry.label))?.time ?? previous?.time ?? now;
  const orderNumbers = { ...details, time: now, recordedBy: actor.name, handedOffAt };
  return { ...record, revision: nextRevision(record.revision), updatedAt: now, delivery: { ...record.delivery, orderNumbers },
    history: [...record.history, { version: record.version, time: now, reviewer: actor.name,
      label: previous ? "更新進件資料" : "已登錄 SN／SO，送交開通行政" }] };
}
