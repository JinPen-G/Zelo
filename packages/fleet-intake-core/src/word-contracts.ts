/** 合约补填口径来自原报价表单。输入只补缺项；历史报价、金额和当前模板必须由受权服务读取。 */
import { z } from "zod";
import { PlanCodeSchema, QuoteNumberSchema, RevisionSchema } from "./contracts";
import { parseDate } from "./contract-period";
import { FleetIntakeError } from "./errors";
import type { QuoteRecord } from "./quotes";

const text = (max = 1000) => z.string().max(max).refine(value => !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value));
const count = z.number().int().safe().nonnegative();
const positive = count.positive();
const money = z.number().finite().nonnegative();
// 读取已存快照，不以当前价格规则重新计算历史金额。
export const WordSnapshotSchema = z.object({
  values: z.object({ number: QuoteNumberSchema, date: text(10), customer: text(500),
    taxId: text(100).default(""), contact: text(200).default(""), phone: text(100).default(""),
    fax: text(100).default(""), address: text().default("") }),
  version: RevisionSchema, plan: z.object({ code: text(100), name: text(200), publicName: text(200) }),
  sales: z.object({ name: text(200), phone: text(100), email: text(320) }),
  data: z.object({ planPrice: money, units: positive, planTotal: count, hasOneTimePlan: z.boolean(),
    monthlyTotal: count.nullable(), installation: money, installs: positive, installationTotal: count,
    items: z.array(z.object({ item: text(200).refine(value => value.length > 0), quantity: positive, price: money, subtotal: count })).max(100),
    hardwareTotal: count, oneTimeTotal: count })
});
export type WordSnapshot = z.infer<typeof WordSnapshotSchema>;
export const ContractSourceQuerySchema = z.object({ number: QuoteNumberSchema, expected: RevisionSchema }).strict();
export const contractDetailTags = {
  客戶名稱: "customer", 統一編號: "taxId", 甲方代表人: "representative", 產業別: "industry",
  申請類別: "applicationType", 客戶聯絡人: "contact", 客戶行動電話: "mobile", 客戶市話: "landline",
  客戶傳真: "fax", 客戶Email: "customerEmail", 客戶聯絡地址: "address", 帳務聯絡人: "billingContact",
  帳務聯絡電話: "billingPhone", 開始計費日: "startDate", 簽約日: "signDate", 每月結帳日: "statementDay",
  付款方式: "paymentMethod", 發票開立方式: "invoiceCycle"
} as const;
export const mdvrModels = ["4ch MDVR(雙SD)", "4ch MDVR(HD)", "8ch MDVR(HD)"] as const;
export type WordDetailKey = (typeof contractDetailTags)[keyof typeof contractDetailTags] | "mdvrDevice";
export type WordDetails = Record<WordDetailKey, string>;
export interface ContractTemplateInfo { format: "fixed" | "mapped" | "unmapped"; layout?: string; tags: readonly string[] }
export interface ContractField { key: WordDetailKey; label: string; type?: string; options?: readonly (readonly [string, string])[];
  pattern?: string; inputMode?: string; maxLength?: number; min?: number; max?: number; step?: number; placeholder?: string }
const normalize = (value: string) => value.normalize("NFKC").trim().replace(/\s+/g, " ");

export function contractWordSnapshot(record: QuoteRecord): WordSnapshot {
  const version = record.directContract ? record.version : record.delivery?.signedVersion;
  const source = [...record.history].reverse().find(entry => entry.version === version && entry.snapshot)?.snapshot;
  if (version === undefined || !source || source.version !== version || source.values.number !== record.number)
    throw new FleetIntakeError("conflict", "找不到產生合約所需的核價版本。");
  const result = WordSnapshotSchema.safeParse(source);
  if (!result.success) throw new FleetIntakeError("conflict", "原核價快照缺少合約資料。");
  parseDate(result.data.values.date);
  return result.data;
}
export function inheritedContractDetails(snapshot: WordSnapshot): WordDetails {
  const values = snapshot.values, phone = values.phone.trim(), mobile = /^(?:09|\+?8869)/.test(phone.replace(/[\s()-]/g, ""));
  const taxId = normalize(values.taxId);
  return { ...Object.fromEntries([...Object.values(contractDetailTags), "mdvrDevice"].map(key => [key, ""])) as WordDetails,
    customer: values.customer, contact: values.contact, address: values.address, fax: values.fax,
    taxId: /^\d{8}$/.test(taxId) ? taxId : "", mobile: mobile ? phone : "", landline: !mobile && phone !== "無" ? phone : "" };
}
export function contractFieldDefinitions(snapshot: WordSnapshot, layout?: string): ContractField[] {
  const units = snapshot.data.hasOneTimePlan ? 0 : snapshot.data.units;
  const cycles: [string, string][] = [["年繳", "年繳（年開發票）"]];
  if (units >= 5) cycles.push(["季繳", "季繳（季開發票）"]);
  if (units >= 10) cycles.push(["月繳", "月繳（月開發票）"]);
  const absent = { type: "tel", placeholder: "如無，填「無」" };
  const fields: ContractField[] = [
    { key: "customer", label: "客戶名稱" }, { key: "taxId", label: "甲方統一編號", pattern: "[0-9０-９]{8}", inputMode: "numeric", maxLength: 8 },
    { key: "representative", label: "甲方代表人" }, { key: "industry", label: "產業別" },
    { key: "applicationType", label: "申請類別", options: ["首購", layout === "standard" ? "續約" : "升級", "異動"].map(value => [value, value]) },
    { key: "contact", label: "客戶業務聯絡人" }, { key: "mobile", label: "客戶行動電話", ...absent },
    { key: "landline", label: "客戶市話", ...absent }, { key: "fax", label: "客戶傳真", ...absent },
    { key: "customerEmail", label: "客戶 Email", type: "email" }, { key: "address", label: "客戶聯絡地址" },
    { key: "billingContact", label: "帳務聯絡人" }, { key: "billingPhone", label: "帳務聯絡電話", type: "tel" },
    { key: "startDate", label: "開始計費日（西元）", type: "date" }, { key: "signDate", label: "簽約日（西元）", type: "date" },
    { key: "statementDay", label: "甲方每月結帳日", type: "number", min: 1, max: 31, step: 1 },
    { key: "paymentMethod", label: "付款方式", options: [["支票", "支票"], ["匯款", "匯款"]] },
    { key: "invoiceCycle", label: "發票開立方式", options: cycles }
  ];
  if (layout === "mdvr") fields.push({ key: "mdvrDevice", label: "MDVR 設備型號", options: mdvrModels.map(value => [value, value]) });
  return fields.filter(({ key }) => layout !== "standard" || key !== "industry");
}
export function contractRequiredFields(snapshot: WordSnapshot, template: ContractTemplateInfo): ContractField[] {
  if (template.format === "unmapped" || template.format === "fixed" && !["professional", "standard", "mdvr"].includes(template.layout ?? ""))
    throw new FleetIntakeError("invalid", "請先確認方案 Word 範本的套填欄位。");
  const used = new Set(template.tags.map(tag => contractDetailTags[tag as keyof typeof contractDetailTags]));
  return contractFieldDefinitions(snapshot, template.layout).filter(({ key }) => template.format === "fixed" || used.has(key as Exclude<WordDetailKey, "mdvrDevice">));
}
const fields = [...Object.values(contractDetailTags), "mdvrDevice"] as const;
export const ContractDetailsInputSchema = z.object(Object.fromEntries(fields.map(key => [key, text().transform(value => value.trim()).optional()]))).strict();
export const ContractPreparationSchema = z.object({ planCode: PlanCodeSchema, planRevision: RevisionSchema,
  templateFileId: z.string().regex(/^file_[a-f0-9]{32}$(?![\s\S])/), details: ContractDetailsInputSchema }).strict();
export type ContractPreparation = z.infer<typeof ContractPreparationSchema>;
/** 归档校验补填字段与原报价继承值；不把上传者声明当成Word正文的真实性证明。 */
export function validateStoredContractDetails(snapshot: WordSnapshot, input: unknown): WordDetails {
  const supplied = ContractDetailsInputSchema.parse(input);
  const tags = Object.entries(contractDetailTags).filter(([, key]) => !!supplied[key]).map(([tag]) => tag);
  const details = validateContractDetails(snapshot, { format: "mapped", tags, layout: supplied.applicationType === "續約" ? "standard" : undefined }, supplied);
  if (supplied.mdvrDevice) {
    if (!(mdvrModels as readonly string[]).includes(supplied.mdvrDevice)) throw new FleetIntakeError("invalid", "請選擇 MDVR 設備型號。");
    details.mdvrDevice = supplied.mdvrDevice;
  }
  return details;
}
export function validateContractDetails(snapshot: WordSnapshot, template: ContractTemplateInfo, input: unknown): WordDetails {
  const supplied = ContractDetailsInputSchema.parse(input), details = inheritedContractDetails(snapshot);
  for (const field of contractRequiredFields(snapshot, template)) {
    const key = field.key, value = details[key] || supplied[key] || "";
    if (!value.trim()) throw new FleetIntakeError("invalid", `請填寫「${field.label}」。`);
    if (field.options && !field.options.some(([option]) => option === value)) throw new FleetIntakeError("invalid", `請選擇有效的「${field.label}」。`);
    details[key] = value;
    if (key === "taxId") { details[key] = normalize(value); if (!/^\d{8}$/.test(details[key])) throw new FleetIntakeError("invalid", "統一編號須為八位數字。"); }
    if (key === "startDate" || key === "signDate") parseDate(value);
    if (key === "statementDay" && (!/^\d{1,2}$/.test(value) || +value < 1 || +value > 31)) throw new FleetIntakeError("invalid", "每月結帳日須為 1 至 31。");
    if (key === "customerEmail" && !z.string().email().safeParse(value).success) throw new FleetIntakeError("invalid", "請填寫有效的客戶 Email。");
  }
  if (details.mobile === "無" && details.landline === "無") throw new FleetIntakeError("invalid", "請至少提供一個客戶聯絡電話。");
  return details;
}
