/** 原门号主档与配发状态。电信核对、卡号唯一及案件核定使用同一业务事务的当前数据。 */
import { z } from "zod";
import { ExpectedSchema, OperationIdSchema, QuoteNumberSchema, RevisionSchema } from "./contracts";
import { FleetIntakeError, nextRevision, normalizeKey } from "./errors";

const normalizedNumber = z.string().transform(value => {
  const number = normalizeKey(value);
  return /^9[0-9]{8}$/.test(number) ? "0" + number : number;
}).pipe(z.string().regex(/^[0-9]{8,15}$/));
const storedNumber = z.string().regex(/^[0-9]{8,15}$/);
const iccid = z.string().regex(/^[0-9]{18,22}$/);
const optionalCard = z.string().transform(value => normalizeKey(value) || null).pipe(iccid.nullable()).nullable().optional();
const label = z.string().trim().max(120).transform(value => value || null).nullable();
const standardState = z.enum(["pending", "available", "inUse", "needsCard", "inactive"]);
const storedState = z.enum(["pending", "available", "reserved", "inUse", "needsCard", "inactive"]);
export const SimRecordSchema = z.object({ number: storedNumber, iccid: iccid.nullable(), state: storedState,
  caseNumber: QuoteNumberSchema.nullable(), cid: label, groupName: label, customer: z.string().trim().min(1).max(500).nullable(),
  plate: label, blockedIccid: iccid.nullable(), revision: RevisionSchema }).strict();
export type SimRecord = z.infer<typeof SimRecordSchema>;
const base = { operationId: OperationIdSchema, number: normalizedNumber };
const SaveSim = z.object({ ...base, action: z.literal("save"), expected: ExpectedSchema, state: standardState, iccid: optionalCard,
  groupName: label.optional(), cid: label.optional(), customer: label.optional(), plate: label.optional(), confirmed: z.boolean().optional() }).strict();
export const ChangeSimSchema = z.discriminatedUnion("action", [
  SaveSim,
  z.object({ ...base, action: z.literal("reserve"), expected: RevisionSchema, caseNumber: QuoteNumberSchema, caseExpected: RevisionSchema }).strict(),
  z.object({ ...base, action: z.literal("unreserve"), expected: RevisionSchema }).strict(),
  z.object({ ...base, action: z.literal("return"), expected: RevisionSchema }).strict()
]);
export const RecordActivationSchema = z.object({ operationId: OperationIdSchema, number: QuoteNumberSchema, expected: RevisionSchema,
  contractStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), simNumber: normalizedNumber.optional(), simExpected: RevisionSchema.optional()
}).strict().refine(value => (value.simNumber === undefined) === (value.simExpected === undefined), "請確認門號及其版本。");
export type CarrierCheck = "unchecked" | "matched" | "replacementConfirmed" | "missing" | "unrecorded" | "card" | "status";
export type SimCarrierSnapshot = { activeStatus: string; reportedCard: string | null; reportedStatus: string | null; replacementConfirmed: boolean };
export function simCarrierCheck(record: SimRecord, snapshot: SimCarrierSnapshot | null): CarrierCheck {
  if (!snapshot) return "unchecked";
  if (snapshot.reportedCard === record.iccid && record.iccid !== null && snapshot.reportedStatus === snapshot.activeStatus) return "matched";
  if (snapshot.replacementConfirmed) return "replacementConfirmed";
  if (snapshot.reportedCard === null) return "missing";
  if (record.iccid === null) return "unrecorded";
  return record.iccid !== snapshot.reportedCard ? "card" : "status";
}
export function requireReadyCarrier(check: CarrierCheck) {
  if (!["unchecked", "matched", "replacementConfirmed"].includes(check))
    throw new FleetIntakeError("conflict", "門號的電信清冊比對未通過，請核對卡號及門號狀態。");
}
export function saveSimRecord(input: z.infer<typeof SaveSim>, previous: SimRecord | null) {
  let state = input.state;
  if (previous?.state === "reserved" || previous?.caseNumber)
    throw new FleetIntakeError("conflict", "請先在案件完成開通、取消預留或辦理退租。");
  if (previous?.state === "inUse" && state !== "inUse") throw new FleetIntakeError("conflict", "使用中的門號請從清單辦理退租。");
  if (state === "available" && (previous?.cid || previous?.groupName || previous?.customer || previous?.plate))
    throw new FleetIntakeError("conflict", "此門號仍有車輛歸屬。請先清除歸屬再設為可配發。");
  const card = input.iccid ?? null;
  if (state === "available" && (!card || input.confirmed !== true))
    throw new FleetIntakeError("invalid", "請填寫完整卡號並確認電信已啟用、實體卡已在庫。");
  const attributed = state === "inUse" || state === "pending";
  const groupName = attributed ? input.groupName === undefined ? previous?.groupName ?? null : input.groupName : null;
  const customer = attributed ? input.customer === undefined ? previous?.customer ?? null : input.customer : null;
  if (state === "inUse" && (!groupName || !customer)) throw new FleetIntakeError("invalid", "請填寫群組及客戶名稱。");
  if (state === "pending" && groupName && customer) state = "inUse";
  const blockedIccid = previous?.blockedIccid ?? (state === "needsCard" ? card : null);
  if ((state === "available" || state === "inUse") && blockedIccid && blockedIccid === card)
    throw new FleetIntakeError("conflict", "請填入補卡後的新 SIM 卡號。");
  const record = SimRecordSchema.parse({ number: input.number, iccid: card, state, caseNumber: null, groupName, customer,
    cid: attributed ? input.cid === undefined ? previous?.cid ?? null : input.cid : null,
    plate: attributed ? input.plate === undefined ? previous?.plate ?? null : input.plate : null,
    blockedIccid, revision: nextRevision(previous?.revision ?? null) });
  return { record, label: !previous ? "登記門號" : card && card !== previous.iccid ? "補卡換綁" : "更新門號" };
}
export function releaseSimRecord(previous: SimRecord, action: "return" | "unreserve") {
  const retiring = action === "return";
  if (previous.state !== (retiring ? "inUse" : "reserved"))
    throw new FleetIntakeError("conflict", "此門號的配發狀態已變更，請重新載入。");
  const record = SimRecordSchema.parse({ ...previous, state: retiring ? "needsCard" : "available",
    caseNumber: null, cid: null, groupName: null, customer: null, plate: null,
    blockedIccid: retiring ? previous.iccid : previous.blockedIccid, revision: nextRevision(previous.revision) });
  return { record, label: retiring ? "退租待補卡" : "取消預留" };
}
