/** 构件服务只编排受控贡献；当前主体、对象范围和正式动作均在原宿主事务中提供。 */
import type { CorePrincipal } from "@rental-os/core-contracts";
import type { BusinessActionInput, BusinessObject, BusinessQuery, BusinessRecord } from "@rental-os/core-contracts/business-components";
import type { BusinessMentionCursor } from "@rental-os/core-contracts/business-components-http";
import type { SystemUserRow } from "@rental-os/platform-contracts";

export type BusinessStateKind = "definition" | "values" | "view" | "batch" | "export" | "comment" | "attachment" | "action";
export interface BusinessState<T = unknown> { id: string; revision: number; ownerId: string; value: T; updatedAt: string }
export interface BusinessHistory<T = unknown> extends BusinessState<T> { actorId: string }
export interface BusinessStateStore {
  get<T>(kind: BusinessStateKind, id: string): Promise<BusinessState<T> | undefined>;
  list<T>(kind: BusinessStateKind, input?: { ownerId?: string; objectId?: string; offset?: number; limit?: number }): Promise<Array<BusinessState<T>>>;
  put<T>(kind: BusinessStateKind, value: { id: string; ownerId: string; expectedRevision: number; value: T }): Promise<BusinessState<T>>;
  history<T>(kind: BusinessStateKind, id: string, offset?: number): Promise<Array<BusinessHistory<T>>>;
  /** 仅到期的传输正文；保留原批次/操作键和脱敏历史，不能删除 unknown 恢复依据。 */
  redactExpired(now: Date): Promise<number>;
}
export interface BusinessAccess {
  readonly tenantId: string;
  readonly userId: string;
  readonly user: SystemUserRow;
  allows(permission: string): boolean;
  require(permission: string): void;
}
export interface BusinessTransaction<Tx> { native: Tx; store: BusinessStateStore; access: BusinessAccess }
export interface BusinessExecution<Tx> {
  run<T>(principal: CorePrincipal, object: BusinessObject, purpose: "business" | "original_receipt",
    work: (context: BusinessTransaction<Tx>) => Promise<T>): Promise<T>;
  /** 文件激活等已持有原事务的参加者使用此入口，不新建嵌套事务。 */
  join<T>(native: Tx, principal: CorePrincipal, object: BusinessObject, purpose: "business" | "original_receipt",
    work: (context: BusinessTransaction<Tx>) => Promise<T>): Promise<T>;
}
export interface BusinessActionReceipt { operationId: string; record?: BusinessRecord }
export interface BusinessObjectPort<Tx> {
  readonly definition: BusinessObject;
  /** 服务端先应用本 Core 的行范围、筛选与排序，再分页。只查询实际公开的列。 */
  list(tx: Tx, access: BusinessAccess, query: BusinessQuery): Promise<{ rows: BusinessRecord[]; total: number }>;
  get(tx: Tx, access: BusinessAccess, id: string): Promise<BusinessRecord>;
  /** 只读；facts 必须绑定同一业务校验实际依赖的版本/状态/去重事实。 */
  inspect(tx: Tx, access: BusinessAccess, input: BusinessActionInput): Promise<{ facts: string; duplicate: boolean }>;
  /** 同一事务中的原业务动作与原回执。须再次比较 expectedFacts；不能另起事务、用前端结果授权。 */
  apply(tx: Tx, access: BusinessAccess, input: BusinessActionInput): Promise<BusinessActionReceipt>;
  receipt(tx: Tx, access: BusinessAccess, operationId: string): Promise<BusinessActionReceipt | undefined>;
  /** 提及只可选当前实际能读该对象的同租户主体；未接入则不可用。 */
  canMention?(tx: Tx, access: BusinessAccess, objectId: string, recipientId: string): Promise<boolean>;
  /** 配置影响扫描须覆盖整个定义作用范围；无全范围权威时拒绝结构变更，不能拿本人的一页代替。 */
  extensionTargets?(tx: Tx, access: BusinessAccess, limit: number): Promise<Array<{ id: string; revision: number }>>;
}
export interface BusinessMentionReference { id: string; objectId: string; commentId: string; revision: number; recipientId: string }
export interface BusinessMentionScope { tenantId: string; coreId: string; objectType: string; recipientId: string }
export interface BusinessNotificationPort<Tx> {
  /** 与评论同事务登记到原通知/作业账；原键唯一。这里不投递网络或宣布送达。 */
  record(tx: Tx, event: { tenantId: string; coreId: string; objectType: string; objectId: string;
    commentId: string; revision: number; authorId: string; recipients: readonly string[] }): Promise<void>;
  references(tx: Tx, input: BusinessMentionScope): Promise<BusinessMentionReference[]>;
  /** 可选原生分页；旧参加者继续支持原读取，新页面在缺分页接点时明确不可用。 */
  referencePage?(tx: Tx, input: BusinessMentionScope & { cursor?: BusinessMentionCursor }): Promise<{
    items: BusinessMentionReference[]; nextCursor: BusinessMentionCursor | null }>;
}
