/** 报价寄出与签回沿原状态顺序。文件只引用同租户、同对象、同用途的公共冻结证据。 */
import { z } from "zod";
import { OperationIdSchema, QuoteNumberSchema, RevisionSchema } from "./contracts";
import { assertRevision, FleetIntakeError, nextRevision } from "./errors";
import type { FleetActor, QuoteRecord } from "./quotes";
import { ContractPreparationSchema, contractWordSnapshot, validateStoredContractDetails, type ContractPreparation, type WordDetails } from "./word-contracts";
import type { FleetOrderNumbers } from "./intake";

export const FleetFileIdSchema = z.string().regex(/^file_[a-f0-9]{32}$(?![\s\S])/);
export const FleetFileNameSchema = z.string().trim().min(1).max(180).regex(/^[^"\\/\u0000-\u001f\u007f]+$(?![\s\S])/);
export const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
export const FleetFrozenFileSchema = z.object({ fileAssetId: FleetFileIdSchema, fileName: FleetFileNameSchema,
  mimeType: z.enum(["application/pdf", "image/jpeg", "image/png", DOCX_MIME]),
  sizeBytes: z.number().int().positive().max(10 * 1024 * 1024), contentHash: z.string().regex(/^[a-f0-9]{64}$/)
}).strict();
export type FleetFrozenFile = z.infer<typeof FleetFrozenFileSchema>;
export type QuoteFilePurpose = "signed" | "contract" | "signedContract";
export type QuoteDeliveryAction = "sent" | QuoteFilePurpose;
const base = { operationId: OperationIdSchema, number: QuoteNumberSchema, expected: RevisionSchema };
export const DeliverQuoteSchema = z.discriminatedUnion("action", [
  z.object({ ...base, action: z.literal("sent") }).strict(),
  z.object({ ...base, action: z.literal("signed"), fileAssetId: FleetFileIdSchema }).strict(),
  z.object({ ...base, action: z.literal("contract"), fileAssetId: FleetFileIdSchema, preparation: ContractPreparationSchema }).strict(),
  z.object({ ...base, action: z.literal("signedContract"), fileAssetId: FleetFileIdSchema }).strict()
]);
export interface QuoteDelivery {
  sentAt?: string; signedAt?: string; signedVersion?: number; signedFile?: FleetFrozenFile;
  contractVersion?: number; contract?: FleetFrozenFile & { generatedAt: string; details?: WordDetails;
    template?: Omit<ContractPreparation, "details"> };
  signedContractAt?: string; signedContract?: FleetFrozenFile;
  orderNumbers?: FleetOrderNumbers;
  activation?: { account: string; time: string; recordedBy: string; contractStart?: string };
}
export function assertQuoteDeliveryOwner(actor: FleetActor, current: QuoteRecord) {
  if (actor.role !== "admin" && current.salesId !== actor.memberId)
    throw new FleetIntakeError("not_found", "找不到報價單。");
}
export function assertQuoteDelivery(actor: FleetActor, current: QuoteRecord, action: QuoteDeliveryAction) {
  assertQuoteDeliveryOwner(actor, current);
  if (actor.role !== "sales" || current.salesId !== actor.memberId || current.status !== "approved")
    throw new FleetIntakeError("denied", "只有案件負責業務能辦理已通過報價的寄出與回簽。");
  const d = current.delivery ?? {}, direct = current.directContract === true;
  const allowed = action === "sent" ? !direct && !d.sentAt
    : action === "signed" ? !direct && !!d.sentAt && !d.signedFile
    : action === "contract" ? (direct || !!d.signedFile) && !d.contract
    : action === "signedContract" ? (!!d.signedFile || direct && !!d.contract) && !d.signedContract : false;
  if (!allowed) throw new FleetIntakeError("conflict", "流程已變更，請重新開啟後再試。");
}
export function assertFleetFileType(file: { fileName: string; mimeType: string }, docx: boolean) {
  const valid = docx ? file.mimeType === DOCX_MIME && /\.docx$/i.test(file.fileName)
    : file.mimeType === "application/pdf" && /\.pdf$/i.test(file.fileName)
      || file.mimeType === "image/jpeg" && /\.jpe?g$/i.test(file.fileName)
      || file.mimeType === "image/png" && /\.png$/i.test(file.fileName);
  if (!valid) throw new FleetIntakeError("invalid", "請附上正確格式的檔案。");
}
export function deliverQuote(input: { actor: FleetActor; current: QuoteRecord; expected: number;
  action: QuoteDeliveryAction; now: string; file?: FleetFrozenFile; preparation?: ContractPreparation }): QuoteRecord {
  const { actor, current, expected, action, now } = input;
  assertQuoteDeliveryOwner(actor, current);
  assertRevision(current.revision, expected);
  assertQuoteDelivery(actor, current, action);
  const record = structuredClone(current), delivery = record.delivery ??= {};
  if (action !== "sent") {
    const file = FleetFrozenFileSchema.parse(input.file);
    assertFleetFileType(file, action === "contract");
    if (action === "signed") { delivery.signedFile = file; delivery.signedAt = now; delivery.signedVersion = current.version; }
    if (action === "contract") {
      const prepared = ContractPreparationSchema.parse(input.preparation), { details: rawDetails, ...template } = prepared;
      const snapshot = contractWordSnapshot(current);
      if (template.planCode !== snapshot.plan.code) throw new FleetIntakeError("conflict", "合約範本的方案來源不一致。");
      delivery.contract = { ...file, generatedAt: now, template, details: validateStoredContractDetails(snapshot, rawDetails) };
      if (current.directContract) delivery.contractVersion = current.version; }
    if (action === "signedContract") { delivery.signedContract = file; delivery.signedContractAt = now; }
  } else {
    if (input.file) throw new FleetIntakeError("invalid", "寄出操作不接受附件。");
    delivery.sentAt = now;
  }
  const labels = { sent: "已寄出報價單", signed: "客戶已回簽報價單", contract: "已產生 Word 合約書", signedContract: "已送交業助開單" };
  record.history.push({ version: current.version, label: labels[action], time: now });
  record.revision = nextRevision(current.revision); record.updatedAt = now;
  return record;
}
