import type { CorePrincipal } from "@rental-os/core-contracts";
import type { FleetMemberProfile, PageQuery, PlanRecord } from "./contracts";
import type { FleetActor, QuoteRecord, ReviewerAssignments } from "./quotes";

export type FleetPermission = "plan:read" | "plan:manage" | "quote:read" | "quote:write" | "quote:review";
export interface FleetAccess { tenantId: string; actor: FleetActor; profile: FleetMemberProfile }
export interface FleetExecutionRequest {
  principal: CorePrincipal; permission: FleetPermission; mutation: boolean; purpose: "business" | "original_receipt";
}
export type FleetResult = { kind: "plan"; code: string; revision: number }
  | { kind: "quote"; number: string; revision: number; version: number; status: QuoteRecord["status"] }
  | { kind: "reservation"; number: string };
export interface FleetStoredReceipt { operationId: string; actorId: string; fingerprint: string; action: string; result: FleetResult; at: string }
export interface FleetNotice {
  key: string; number: string; version: number; stage: string; recipientId: string;
  kind: "review_request" | "review_result"; approved?: boolean; comment?: string; nextStage?: string;
}
export interface FleetRepository {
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
  assertTemplateFile(fileId: string, actorId: string): Promise<void>;
}
export interface FleetExecution {
  /** 锁当前平台主体/准入/成员/绑定后取得业务锁；退出前复权，业务/回执/审计/通知同事务。 */
  run<T>(request: FleetExecutionRequest, work: (store: FleetRepository, access: FleetAccess) => Promise<T>): Promise<T>;
}
