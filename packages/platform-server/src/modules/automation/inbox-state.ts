/** 本人处理状态附着原送达记录，不复制正文、不触发派送。原会话锁串行化状态、收据及停止围栏；
 * 收据只存本人操作元数据，原通知清理/撤权后仍可核对本人原结果，不借此读取源业务正文。 */
import { createHash } from "node:crypto";
import { ConflictException, ForbiddenException, NotFoundException } from "@nestjs/common";
import type { SystemUserRow } from "@rental-os/platform-contracts";
import { PersonalInboxQuerySchema, PersonalInboxStatePageSchema, PersonalInboxCommandSchema, PersonalInboxReceiptSchema,
  PersonalInboxOperationIdSchema, PersonalInboxStateSchema, type PersonalInboxQuery, type PersonalInboxCommand,
  type PersonalInboxReceipt } from "@rental-os/core-contracts/automation/http";
import type { PlatformPrincipalAuthority } from "../platform/platform-principal.authority";
import type { AutomationIdentityTransaction } from "./authority";
import type { AutomationRuleAccess } from "./rules";
import { AUTOMATION_TRANSACTION_OPTIONS, parseAutomationJson, type AutomationDatabase } from "./store";

type StateRow = { notificationId: string; isRead: boolean | number; archived: boolean | number; revision: number };
const boolean = (value: boolean | number) => {
  if (![true, false, 0, 1].includes(value)) throw new Error("personal_notification_state_invalid");
  return value === true || value === 1;
};
const state = (row: StateRow) => PersonalInboxStateSchema.parse({ id: row.notificationId, read: boolean(row.isRead),
  archived: boolean(row.archived), revision: row.revision });
const fingerprint = (command: PersonalInboxCommand) => createHash("sha256")
  .update(JSON.stringify([command.notificationId, command.expectedRevision, command.action])).digest("hex");

export class PlatformPersonalInboxState<Tx extends AutomationIdentityTransaction> {
  constructor(protected readonly database: AutomationDatabase<Tx>, protected readonly principals: PlatformPrincipalAuthority<Tx>,
    protected readonly access: Pick<AutomationRuleAccess<Tx>, "assertExecution">) {}
  private run<T>(work: (transaction: Tx, user: SystemUserRow) => Promise<T>) {
    return this.database.$transaction(async transaction => {
      const principal = this.principals.current(), lease = await this.principals.lock(transaction, principal, principal.tenantId);
      if (lease.user.isSaasAdmin) throw new ForbiddenException("本人通知只供当前租户成员处理");
      const result = await work(transaction, lease.user);
      if ((await lease.revalidate()).isSaasAdmin) throw new ForbiddenException("当前成员身份已变化");
      return result;
    }, AUTOMATION_TRANSACTION_OPTIONS);
  }
  query(input: PersonalInboxQuery) {
    const { view, cursor } = PersonalInboxQuerySchema.parse(input);
    return this.run(async (tx, user) => {
      const at = cursor ? new Date(cursor.sentAt) : null, id = cursor?.id ?? "";
      const scanned = await tx.$queryRaw<Array<StateRow & { businessId: string; requestJson: unknown; sentAt: Date }>>`
        SELECT n.id AS notificationId,n.businessId,n.requestJson,n.sentAt,
          COALESCE(s.isRead,FALSE) AS isRead,COALESCE(s.archived,FALSE) AS archived,COALESCE(s.revision,0) AS revision
        FROM NotificationSendLog n LEFT JOIN personal_notification_states s
          ON s.tenantId=n.tenantId AND s.userId=${user.id} AND s.notificationId=n.id
        WHERE n.tenantId=${user.tenantId} AND n.targetType='user' AND n.targetName=${user.id}
          AND n.templateCode='automation-in-app-1' AND n.status='delivered' AND n.sentAt IS NOT NULL
          AND ((${view}='archived' AND COALESCE(s.archived,FALSE)=TRUE)
            OR (${view}='inbox' AND COALESCE(s.archived,FALSE)=FALSE)
            OR (${view}='unread' AND COALESCE(s.archived,FALSE)=FALSE AND COALESCE(s.isRead,FALSE)=FALSE))
          AND (${at} IS NULL OR n.sentAt<${at} OR (n.sentAt=${at} AND n.id<${id}))
        ORDER BY n.sentAt DESC,n.id DESC LIMIT 51`;
      const rows = [];
      for (const row of scanned.slice(0, 50)) {
        try { await this.access.assertExecution(tx, user, row.businessId); }
        catch (error) { if (error instanceof ForbiddenException || error instanceof NotFoundException) continue; throw error; }
        const content = parseAutomationJson<{ title: string; text: string }>(row.requestJson);
        rows.push({ ...state(row), title: content.title, text: content.text, sentAt: row.sentAt.toISOString() });
      }
      const last = scanned[49];
      return PersonalInboxStatePageSchema.parse({ rows, nextCursor: scanned.length > 50
        ? { id: last.notificationId, sentAt: last.sentAt.toISOString() } : null });
    });
  }
  private async receipt(tx: Tx, user: SystemUserRow, operationId: string) {
    const rows = await tx.$queryRaw<Array<{ requestHash: string; receipt: unknown }>>`
      SELECT requestHash,receipt FROM personal_notification_operations
      WHERE tenantId=${user.tenantId} AND userId=${user.id} AND operationId=${operationId}`;
    return rows.length ? { hash: rows[0].requestHash, value: PersonalInboxReceiptSchema.parse(parseAutomationJson(rows[0].receipt)) } : null;
  }
  result(operationId: string) {
    PersonalInboxOperationIdSchema.parse(operationId);
    return this.run(async (tx, user) => {
      const stored = await this.receipt(tx, user, operationId);
      return stored ? { status: "observed" as const, receipt: stored.value } : { status: "not_observed" as const, operationId };
    });
  }
  /** stop只终结同一尚未提交的键；晚到命令读到stopped，不能再次应用。已有结果不可覆盖。 */
  command(input: PersonalInboxCommand, stop = false) {
    const command = PersonalInboxCommandSchema.parse(input), hash = fingerprint(command);
    return this.run(async (tx, user) => {
      const stored = await this.receipt(tx, user, command.operationId);
      if (stored) {
        if (stored.hash !== hash) throw new ConflictException("原操作号已经用于另一项通知处理");
        return stored.value;
      }
      let outcome: PersonalInboxReceipt["outcome"] = "stopped", updated: PersonalInboxReceipt["state"] = null;
      if (!stop) {
        const notifications = await tx.$queryRaw<Array<{ businessId: string }>>`
          SELECT businessId FROM NotificationSendLog WHERE tenantId=${user.tenantId} AND id=${command.notificationId}
            AND targetType='user' AND targetName=${user.id} AND templateCode='automation-in-app-1'
            AND status='delivered' AND sentAt IS NOT NULL FOR UPDATE`;
        if (notifications.length !== 1) throw new NotFoundException("当前通知不可用");
        await this.access.assertExecution(tx, user, notifications[0].businessId);
        const states = await tx.$queryRaw<StateRow[]>`SELECT notificationId,isRead,archived,revision FROM personal_notification_states
          WHERE tenantId=${user.tenantId} AND userId=${user.id} AND notificationId=${command.notificationId} FOR UPDATE`;
        const current = state(states[0] ?? { notificationId: command.notificationId, isRead: false, archived: false, revision: 0 });
        outcome = current.revision === command.expectedRevision ? "applied" : "conflict";
        if (outcome === "applied") {
          updated = { ...current, revision: current.revision + 1,
            read: command.action === "read" ? true : command.action === "unread" ? false : current.read,
            archived: command.action === "archive" ? true : command.action === "restore" ? false : current.archived };
          await tx.$executeRaw`INSERT INTO personal_notification_states (tenantId,userId,notificationId,isRead,archived,revision,updatedAt)
            VALUES (${user.tenantId},${user.id},${command.notificationId},${updated.read},${updated.archived},${updated.revision},UTC_TIMESTAMP(3))
            ON DUPLICATE KEY UPDATE isRead=VALUES(isRead),archived=VALUES(archived),revision=VALUES(revision),updatedAt=VALUES(updatedAt)`;
        }
      }
      const now = (await tx.$queryRaw<Array<{ at: Date }>>`SELECT UTC_TIMESTAMP(3) AS at`)[0].at;
      const receipt = PersonalInboxReceiptSchema.parse({ ...command, outcome, state: updated, recordedAt: now.toISOString() });
      await tx.$executeRaw`INSERT INTO personal_notification_operations (tenantId,userId,operationId,requestHash,receipt,createdAt)
        VALUES (${user.tenantId},${user.id},${command.operationId},${hash},${JSON.stringify(receipt)},${now})`;
      return receipt;
    });
  }
}
