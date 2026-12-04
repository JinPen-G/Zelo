import type { CorePrincipal } from "@rental-os/core-contracts";
import type { CustomerRecord, FleetMemberProfile, FleetOperationResult, PageQuery, PlanRecord, RegionRecord, SalesTargets } from "./contracts";
import type { FleetActor, QuoteRecord, ReviewerAssignments } from "./quotes";
import type { FleetFrozenFile, QuoteFilePurpose } from "./delivery";
import type { EquipmentQuery, EquipmentRecord } from "./equipment";
import type { FleetGroup, FleetGroupKind } from "./groups";
import type { VehicleCid } from "./cids";
import type { BlankCard, CarrierRow, SimCarrierSnapshot, SimRecord } from "./sims";

export type FleetPermission = "plan:read" | "plan:manage" | "quote:read" | "quote:write" | "quote:review" | "quote:deliver"
  | "customer:read" | "customer:manage" | "region:manage" | "member:manage" | "targets:manage"
  | "equipment:read" | "equipment:manage" | "group:read" | "group:import" | "group:reserve" | "cid:read" | "cid:manage"
  | "intake:read" | "intake:write" | "sim:read" | "sim:manage" | "activation:write";
export interface FleetAccess { tenantId: string; actor: FleetActor; profile: FleetMemberProfile; requireNewBusiness(): Promise<void> }
export interface FleetExecutionRequest {
  principal: CorePrincipal; permission: FleetPermission; mutation: boolean; purpose: "business" | "original_receipt";
}
export type FleetResult = FleetOperationResult;
export interface FleetStoredReceipt { operationId: string; actorId: string; fingerprint: string; action: string; result: FleetResult; at: string }
export interface FleetNotice {
  key: string; number: string; version: number; stage: string; recipientId: string;
  kind: "review_request" | "review_result"; approved?: boolean; comment?: string; nextStage?: string;
}
export interface IntakeSimAssignment { number: string; cid: string | null; groupName: string | null; revision: number }
export interface FleetRepository {
  equipmentItem(id: string): Promise<EquipmentRecord | null>;
  equipment(query: EquipmentQuery, availableOnly: boolean): Promise<{ rows: EquipmentRecord[]; total: number }>;
  putEquipment(record: EquipmentRecord, expected: number | null): Promise<void>;
  groups(query: PageQuery): Promise<{ rows: FleetGroup[]; total: number }>;
  group(key: string): Promise<FleetGroup | null>;
  reservedGroup(number: string): Promise<FleetGroup | null>;
  lastGroupValue(kind: Exclude<FleetGroupKind, "其它">): Promise<string | null>;
  putGroup(group: FleetGroup, expected: number | null): Promise<void>;
  deleteGroupReservation(group: FleetGroup): Promise<void>;
  cids(query: PageQuery): Promise<{ rows: VehicleCid[]; total: number }>;
  cid(key: string): Promise<VehicleCid | null>;
  putCid(cid: VehicleCid, expected: number | null): Promise<void>;
  caseCid(number: string): Promise<VehicleCid | null>;
  intakeSimAssignment(number: string): Promise<IntakeSimAssignment | null>;
  syncIntakeSimGroup(assignment: IntakeSimAssignment, groupName: string, actorId: string, at: string): Promise<void>;
  intakeQuotes(query: PageQuery): Promise<{ rows: QuoteRecord[]; total: number }>;
  sim(number: string): Promise<SimRecord | null>;
  sims(query: PageQuery): Promise<{ rows: Array<SimRecord & { carrierCheck: import("./sims").CarrierCheck }>; total: number }>;
  simCarrier(record: SimRecord): Promise<SimCarrierSnapshot | null>;
  assertSimCidAvailable(number: string, cid: string): Promise<void>;
  assertSimCardAvailable(number: string, iccid: string, previousCard: string | null): Promise<void>;
  putSim(record: SimRecord, previous: SimRecord | null, actorId: string, action: string, at: string): Promise<void>;
  blankCards(query: PageQuery): Promise<{ rows: BlankCard[]; total: number }>;
  importBlankCards(cards: readonly string[], at: string): Promise<number>;
  assertBlankReplacement(number: string, iccid: string): Promise<void>;
  markBlankBound(number: string, iccid: string, actorId: string, at: string): Promise<void>;
  replaceCarrierSnapshot(snapshotId: string, rows: readonly CarrierRow[], activeStatus: string, at: string): Promise<void>;
  insertMissingCarrierNumbers(numbers: readonly string[], actorId: string, at: string): Promise<number>;
  customer(id: string): Promise<CustomerRecord | null>;
  customers(query: PageQuery): Promise<{ rows: CustomerRecord[]; total: number }>;
  putCustomer(record: CustomerRecord, expected: number | null): Promise<void>;
  region(id: string): Promise<RegionRecord | null>;
  regionByKey(key: string): Promise<RegionRecord | null>;
  regions(query: PageQuery): Promise<{ rows: RegionRecord[]; total: number }>;
  putRegion(record: RegionRecord, previous: RegionRecord | null): Promise<void>;
  member(id: string): Promise<FleetMemberProfile | null>;
  members(query: PageQuery): Promise<{ rows: FleetMemberProfile[]; total: number }>;
  putMember(record: FleetMemberProfile, expected: number | null): Promise<void>;
  memberHasOpenWork(previous: FleetMemberProfile): Promise<boolean>;
  /** 只核底座的既有当前成员与Core成员资格；不创建账号、重置密码或自动授予平台权限。 */
  assertMember(id: string): Promise<{ id: string; name: string; phone: string }>;
  targets(year: number, salesId: string): Promise<SalesTargets | null>;
  targetsForYear(year: number): Promise<SalesTargets[]>;
  putTargets(record: SalesTargets, expected: number | null): Promise<void>;
  plan(code: string): Promise<PlanRecord | null>;
  plans(query: PageQuery): Promise<{ rows: PlanRecord[]; total: number }>;
  putPlan(plan: PlanRecord, expected: number | null): Promise<void>;
  /** 当前租户成员仍有效且仍有审核角色；不能从客户端或历史快照读取审核人权威。 */
  reviewers(salesId: string): Promise<ReviewerAssignments>;
  quote(number: string): Promise<QuoteRecord | null>;
  quotes(query: PageQuery, access: FleetAccess): Promise<{ rows: QuoteRecord[]; total: number }>;
  putQuote(record: QuoteRecord, expected: number | null): Promise<void>;
  reservationOwner(number: string): Promise<string | null>;
  reserve(day: string, ownerId: string): Promise<string>;
  receipt(operationId: string): Promise<FleetStoredReceipt | null>;
  saveReceipt(receipt: FleetStoredReceipt): Promise<void>;
  /** 写同事务出站事实，不在业务事务内发送邮件，不将未配置/失败运输标记成功。 */
  notify(notice: FleetNotice): Promise<void>;
  assertTemplateFile(fileId: string, actorId: string, planCode: string): Promise<void>;
  readQuoteFile(number: string, purpose: QuoteFilePurpose, fileId: string, actorId: string, version: number): Promise<FleetFrozenFile>;
}
export interface FleetExecution {
  /** 锁当前平台主体/准入/成员/绑定后取得业务锁；退出前复权，业务/回执/审计/通知同事务。 */
  run<T>(request: FleetExecutionRequest, work: (store: FleetRepository, access: FleetAccess) => Promise<T>): Promise<T>;
}
