/** 只接受业务输入；成员、角色、审核人、金额结果和历史由当前事务产生。金额设置为整数分。 */
import { z } from "zod";

export const IdSchema = z.string().trim().min(1).max(96);
export const OperationIdSchema = z.string().uuid();
export const RevisionSchema = z.number().int().safe().positive();
export const ExpectedSchema = RevisionSchema.nullable();
export const QuoteNumberSchema = z.string().regex(/^\d{6}_\d{3}$/);
export const PlanCodeSchema = z.string().trim().min(1).max(80).transform(value => value.toUpperCase());
const text = (max: number) => z.string().max(max);
const cents = z.number().int().safe().nonnegative();
const floors = z.tuple([cents, cents, cents]);
export const PlanInputSchema = z.object({
  code: PlanCodeSchema, name: text(200).trim().min(1), publicName: text(200).trim().min(1),
  billing: z.enum(["monthly", "oneTime"]), notes: text(20_000).default(""),
  listPrice: cents, salesFloor: cents, directorFloor: cents, executiveFloor: cents,
  approvalRoute: z.enum(["direct", "via", ""]).nullable().default(null),
  installationFloors: floors.nullable().default(null),
  hardwareEnabled: z.boolean().default(false),
  hardwareRules: z.array(z.object({ item: text(200).trim().min(1), basis: z.enum(["price", "discount"]),
    listPrice: cents.nullable(), limits: floors }).strict()).max(100).default([]),
  planUnitCost: cents.nullable().default(null), installationUnitCost: cents.nullable().default(null),
  valueMonths: z.number().int().safe().positive().nullable().default(null),
  hardwareCosts: z.array(z.object({ item: text(200).trim().min(1), unitCost: cents }).strict()).max(100).default([]),
  contractTerms: text(100_000).default(""), contractDevice: text(200).default(""),
  // 文件由底座存储；本Core不接收Base64正文或任意下载地址。服务保存前必须核当前文件访问权。
  contractTemplateFileId: IdSchema.nullable().default(null)
}).strict();
export const SavePlanSchema = z.object({ operationId: OperationIdSchema, expected: ExpectedSchema, record: PlanInputSchema }).strict();
export type PlanInput = z.infer<typeof PlanInputSchema>;
export type PlanRecord = PlanInput & { revision: number };

const amount = z.union([text(128), z.number().finite(), z.null()]);
export const QuoteDraftSchema = z.object({
  values: z.object({ customer: text(500), taxId: text(100).default(""), contact: text(200).default(""),
    phone: text(100).default(""), fax: text(100).default(""), address: text(1000).default(""),
    date: text(10), validity: text(16).default(""), planPrice: amount, units: amount,
    installation: amount, installs: amount, planNotes: text(20_000).default(""), notes: text(20_000).default("") }).strict(),
  data: z.object({ items: z.array(z.object({ item: text(200), quantity: amount, price: amount }).strict()).max(100).default([]) }).strict()
}).strict();
export const SaveQuoteSchema = z.object({ operationId: OperationIdSchema, expected: ExpectedSchema,
  number: QuoteNumberSchema, action: z.enum(["draft", "submit"]), planCode: PlanCodeSchema.nullable(),
  draft: QuoteDraftSchema }).strict();
export const ReviewQuoteSchema = z.object({ operationId: OperationIdSchema, expected: RevisionSchema,
  number: QuoteNumberSchema, action: z.enum(["approve", "return"]), comment: text(4000).default("") }).strict();
export const ReserveQuoteSchema = z.object({ operationId: OperationIdSchema }).strict();
export const CloneQuoteSchema = z.object({ operationId: OperationIdSchema, expected: RevisionSchema,
  sourceNumber: QuoteNumberSchema, number: QuoteNumberSchema, followupType: z.enum(["增購", "續約"]),
  mode: z.enum(["quote", "contract"]) }).strict();

export const FleetRoleSchema = z.enum(["admin", "sales", "pm", "approver", "operations", "assistant", "activation", "shipping", "installer"]);
export const MemberProfileSchema = z.object({ memberId: IdSchema, role: FleetRoleSchema, active: z.boolean(),
  canViewAllQuotes: z.boolean(), revision: RevisionSchema,
  email: z.union([z.literal(""), z.string().email().max(320)]).default(""),
  directorId: IdSchema.nullable(), executiveId: IdSchema.nullable(), directSupervisorId: IdSchema.nullable(),
  region: text(200).default("") }).strict();
export type FleetMemberProfile = z.infer<typeof MemberProfileSchema>;
export const PageQuerySchema = z.object({ search: text(200).default(""), offset: z.number().int().min(0).max(100_000).default(0),
  limit: z.number().int().min(1).max(100).default(30) }).strict();
export type PageQuery = z.infer<typeof PageQuerySchema>;
export const CustomerInputSchema = z.object({ customer: text(500).trim().min(1), taxId: text(100).default(""),
  contact: text(200).default(""), phone: text(100).default(""), fax: text(100).default(""), address: text(1000).default("") }).strict();
export type CustomerRecord = z.infer<typeof CustomerInputSchema> & { id: string; lookupKey: string; revision: number };
export const SaveCustomerSchema = z.object({ operationId: OperationIdSchema, id: z.string().uuid().nullable(),
  expected: ExpectedSchema, record: CustomerInputSchema }).strict();
export const RegionInputSchema = z.object({ name: text(80).trim().min(1), active: z.boolean() }).strict();
export type RegionRecord = z.infer<typeof RegionInputSchema> & { id: string; key: string; revision: number };
export const SaveRegionSchema = z.object({ operationId: OperationIdSchema, id: z.string().uuid().nullable(),
  expected: ExpectedSchema, record: RegionInputSchema }).strict();
export const SaveMemberSchema = z.object({ operationId: OperationIdSchema, expected: ExpectedSchema,
  record: MemberProfileSchema.omit({ revision: true }) }).strict();
export const TargetYearSchema = z.number().int().min(1900).max(9999);
export const SaveTargetsSchema = z.object({ operationId: OperationIdSchema, expected: ExpectedSchema,
  year: TargetYearSchema, salesId: IdSchema, targets: z.array(amount).length(12) }).strict();
export interface SalesTargets { year: number; salesId: string; targets: (number | null)[]; revision: number }
export const StoredResultSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("plan"), code: PlanCodeSchema, revision: RevisionSchema }).strict(),
  z.object({ kind: z.literal("quote"), number: QuoteNumberSchema, revision: RevisionSchema, version: RevisionSchema,
    status: z.enum(["draft", "pending", "approved", "returned"]) }).strict(),
  z.object({ kind: z.literal("reservation"), number: QuoteNumberSchema }).strict(),
  z.object({ kind: z.literal("customer"), id: z.string().uuid(), revision: RevisionSchema }).strict(),
  z.object({ kind: z.literal("region"), id: z.string().uuid(), revision: RevisionSchema }).strict(),
  z.object({ kind: z.literal("equipment"), id: z.string().uuid(), revision: RevisionSchema }).strict(),
  z.object({ kind: z.literal("group"), number: QuoteNumberSchema, groupKey: text(600).min(1), revision: RevisionSchema, released: z.boolean() }).strict(),
  z.object({ kind: z.literal("group_import"), count: z.number().int().positive().max(1000) }).strict(),
  z.object({ kind: z.literal("cid"), cid: text(120).min(1), revision: RevisionSchema }).strict(),
  z.object({ kind: z.literal("cid_import"), count: z.number().int().positive().max(1000) }).strict(),
  z.object({ kind: z.literal("sim"), simNumber: z.string().regex(/^[0-9]{8,15}$/), revision: RevisionSchema }).strict(),
  z.object({ kind: z.literal("blank_import"), added: z.number().int().nonnegative(), duplicates: z.number().int().nonnegative() }).strict(),
  z.object({ kind: z.literal("blank_bind"), bound: z.number().int().min(1).max(500) }).strict(),
  z.object({ kind: z.literal("carrier_snapshot"), count: z.number().int().min(1).max(20_000),
    added: z.number().int().nonnegative().max(20_000) }).strict(),
  z.object({ kind: z.literal("member"), id: IdSchema, revision: RevisionSchema }).strict(),
  z.object({ kind: z.literal("targets"), salesId: IdSchema, year: TargetYearSchema, revision: RevisionSchema }).strict()
]);
export type FleetOperationResult = z.infer<typeof StoredResultSchema>;
