/** 报价草稿/提交/审批的纯状态转换。
 * actor、方案、预留单号和审核人必须由同一当前受权事务读取；本模块不提供身份凭证或跳过Core准入。
 * 每次复制输入及历史，避免草稿编辑反向修改已提交快照；写库与通知同提交由服务层负责。
 */
import { assertRevision, FleetIntakeError, invalid, nextRevision } from "./errors";
import { parseDate } from "./contract-period";
import { moneyCents, wholePrice } from "./money";
import { calculateQuote, calculateQuoteValue, type ApprovalStage, type PlanPricing, type QuoteInput } from "./pricing";
import type { QuoteDelivery } from "./delivery";

export type FleetRole = "admin" | "sales" | "pm" | "approver" | "operations" | "assistant" | "activation" | "shipping" | "installer";
export interface FleetActor { memberId: string; name: string; role: FleetRole; email?: string; phone?: string }
export interface QuotePlan extends PlanPricing { code: string; name: string; publicName: string; revision: number }
export interface QuoteDraft extends QuoteInput {
  values: QuoteInput["values"] & { customer: string; [key: string]: unknown };
  data: QuoteInput["data"] & { [key: string]: unknown };
}
export interface QuoteSnapshot extends QuoteDraft {
  plan: QuotePlan | null; sales: { memberId: string; name: string; email: string; phone: string };
  version: number; quoteValue: ReturnType<typeof calculateQuoteValue>;
}
export interface QuoteHistory {
  version: number; time: string; label: string; snapshot?: QuoteSnapshot;
  reason?: string; stage?: ApprovalStage; reviewer?: string;
}
export interface QuoteRecord {
  number: string; salesId: string; snapshot: QuoteSnapshot;
  version: number; revision: number; status: "draft" | "pending" | "approved" | "returned";
  stages: ApprovalStage[]; reviewerIds: string[]; history: QuoteHistory[]; reason: string;
  createdAt: string; updatedAt: string;
  sourceNumber?: string; followupType?: "增購" | "續約"; directContract?: boolean;
  delivery?: QuoteDelivery;
}
export type ReviewerAssignments = Partial<Record<ApprovalStage, { memberId: string; active: boolean; role: FleetRole }>>;

export function quotePlanSnapshot(plan: QuotePlan | null): QuotePlan | null {
  if (!plan) return null;
  // 原公开方案保留报价/成本字段，但Word正文与模板只有专门受权读取口可取得。
  return structuredClone(Object.fromEntries(Object.entries(plan).filter(([key]) =>
    key !== "contractTemplate" && key !== "contractTemplateFileId" && key !== "contractTerms"))) as unknown as QuotePlan;
}

export function signedQuoteSnapshot(record: QuoteRecord): QuoteSnapshot {
  const version = record.delivery?.signedVersion ?? record.delivery?.contractVersion;
  const snapshot = version === undefined ? undefined : [...record.history].reverse().find(entry => entry.version === version && entry.snapshot)?.snapshot;
  return structuredClone(snapshot ?? record.snapshot);
}

export function saveQuoteDraft(options: {
  actor: FleetActor; number: string; reservationOwner: string | null; current: QuoteRecord | null;
  expected: unknown; action: "draft" | "submit"; draft: QuoteDraft; currentPlan: QuotePlan | null;
  reviewers: ReviewerAssignments; now: string;
}): QuoteRecord {
  const { actor, current, number, currentPlan: plan, now } = options;
  if (current && current.salesId !== actor.memberId) throw new FleetIntakeError("not_found", "找不到報價單。");
  if (actor.role !== "sales") throw new FleetIntakeError("denied", "請以業務帳號建立報價。");
  if (!number || options.reservationOwner !== actor.memberId) throw new FleetIntakeError("not_found", "找不到報價單。");
  assertRevision(current?.revision ?? null, options.expected);
  if (current && !["draft", "returned"].includes(current.status)) throw new FleetIntakeError("conflict", "目前報價狀態無法修改。");
  if (typeof options.draft.values.customer !== "string" || !options.draft.values.customer.trim()) return invalid("請填寫客戶名稱。");
  const previousVersion = current?.version ?? 1, revisionVersion = current?.status === "returned" ? nextRevision(previousVersion) : previousVersion;
  const snapshot: QuoteSnapshot = { ...structuredClone(options.draft),
    plan: quotePlanSnapshot(plan), version: revisionVersion,
    sales: { memberId: actor.memberId, name: actor.name, email: actor.email ?? "", phone: actor.phone ?? "" }, quoteValue: null };
  snapshot.values.number = number;
  const result: QuoteRecord = { number, salesId: actor.memberId, snapshot, version: previousVersion,
    revision: nextRevision(current?.revision ?? null), status: current?.status ?? "draft", stages: [], reviewerIds: [],
    history: structuredClone(current?.history ?? []), reason: current?.reason ?? "", createdAt: current?.createdAt ?? now, updatedAt: now };
  if (current?.sourceNumber) { result.sourceNumber = current.sourceNumber; result.followupType = current.followupType; result.directContract = current.directContract; }
  if (options.action === "submit") {
    if (!plan) return invalid("請先選擇方案。");
    const { amounts, stages } = calculateQuote(snapshot, plan);
    snapshot.data = { ...amounts };
    const reviewerIds = stages.map(stage => {
      const reviewer = options.reviewers[stage];
      if (!reviewer?.active || reviewer.role !== "approver" || !reviewer.memberId) return invalid(`請先設定有效的${stage}簽核人員。`);
      return reviewer.memberId;
    });
    result.version = revisionVersion; result.status = stages.length ? "pending" : "approved";
    result.stages = stages; result.reviewerIds = reviewerIds; result.reason = "";
    snapshot.quoteValue = calculateQuoteValue(snapshot, plan);
    result.history.push({ version: revisionVersion, time: now, label: stages.length ? "送出簽核" : "業務授權內，完成核價", snapshot: structuredClone(snapshot) });
  } else {
    const prices = [snapshot.values.planPrice, snapshot.values.installation, ...(snapshot.data.items ?? []).map(item => item.price)];
    for (const value of prices) if (value !== null && value !== undefined && value !== "") wholePrice(moneyCents(value));
    snapshot.quoteValue = calculateQuoteValue(snapshot, plan);
  }
  return result;
}

export function reviewQuote(options: {
  actor: FleetActor; current: QuoteRecord; expected: unknown; action: "approve" | "return"; comment?: string; now: string;
}): QuoteRecord {
  const { actor, current, now } = options;
  const reviewer = actor.role === "approver" && current.reviewerIds[0] === actor.memberId;
  if (actor.role !== "admin" && !reviewer) throw new FleetIntakeError("denied", "需要簽核管理權限。");
  assertRevision(current.revision, options.expected);
  if (current.status !== "pending" || !current.stages.length) throw new FleetIntakeError("conflict", "報價已離開簽核待辦。");
  const comment = (options.comment ?? "").trim(), approved = options.action === "approve";
  if (!approved && !comment) return invalid("請填寫退回原因。");
  const result = structuredClone(current), stage = current.stages[0];
  result.stages = approved ? current.stages.slice(1) : [];
  result.reviewerIds = approved ? current.reviewerIds.slice(1) : [];
  result.status = approved ? (result.stages.length ? "pending" : "approved") : "returned";
  result.reason = approved ? "" : comment; result.revision = nextRevision(current.revision); result.updatedAt = now;
  result.history.push({ version: current.version, time: now, label: stage + (approved ? "核准" : "退回"), stage, reviewer: actor.name, reason: comment });
  return result;
}

export function cloneQuoteDraft(options: {
  actor: FleetActor; source: QuoteRecord; expected: unknown; number: string; reservationOwner: string | null;
  currentPlan: QuotePlan | null; followupType: "增購" | "續約"; mode: "quote" | "contract"; localDate: string; now: string;
}): QuoteRecord {
  const { actor, source, number, currentPlan, now } = options;
  if (actor.role !== "sales") throw new FleetIntakeError("denied", "請以案件業務帳號複製報價。");
  if (source.salesId !== actor.memberId || options.reservationOwner !== actor.memberId) throw new FleetIntakeError("not_found", "找不到可複製的報價案件。");
  assertRevision(source.revision, options.expected);
  if (!["增購", "續約"].includes(options.followupType) || !["quote", "contract"].includes(options.mode)) return invalid("請選擇增購或續約，以及新案件的處理方式。");
  if (!number || number === source.number) throw new FleetIntakeError("conflict", "請先預留新的案件單號。");
  parseDate(options.localDate);
  const snapshot = signedQuoteSnapshot(source);
  snapshot.values.number = number; snapshot.values.date = options.localDate;
  snapshot.sales = { memberId: actor.memberId, name: actor.name, email: actor.email ?? "", phone: actor.phone ?? "" };
  snapshot.plan = quotePlanSnapshot(currentPlan); snapshot.version = 1;
  snapshot.quoteValue = calculateQuoteValue(snapshot, currentPlan);
  return { number, salesId: actor.memberId, snapshot, version: 1, revision: 1, status: "draft", stages: [], reviewerIds: [], reason: "",
    createdAt: now, updatedAt: now, sourceNumber: source.number, followupType: options.followupType, directContract: options.mode === "contract",
    history: [{ version: 1, label: `由 ${source.number} 複製建立`, time: now }] };
}
