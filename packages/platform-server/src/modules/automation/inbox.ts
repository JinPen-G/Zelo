/** 本人通知只读原送达账；管理与成员入口共用逐条原结果ACL，不创建通知或扩大收件人。
 * 成员入口用原operator会话主体围栏，无规则管理权限要求，也不返回管理执行引用。 */
import { ForbiddenException, NotFoundException } from "@nestjs/common";
import type { SystemUserRow } from "@rental-os/platform-contracts";
import type { PersonalInboxPage } from "@rental-os/platform-contracts/automation";
import { PersonalInboxPageSchema } from "@rental-os/core-contracts/automation/http";
import type { PlatformPrincipalAuthority } from "../platform/platform-principal.authority";
import type { AutomationIdentityTransaction } from "./authority";
import type { AutomationRuleAccess } from "./rules";
import { AUTOMATION_TRANSACTION_OPTIONS, parseAutomationJson, type AutomationDatabase, type AutomationTransaction } from "./store";

export async function readAutomationInbox<Tx extends AutomationTransaction>(transaction: Tx, user: SystemUserRow,
  access: Pick<AutomationRuleAccess<Tx>, "assertExecution">, cursor = "") {
  const scanned = await transaction.$queryRaw<Array<{ id: string; businessId: string; requestJson: unknown; sentAt: Date }>>`
    SELECT id,businessId,requestJson,sentAt FROM NotificationSendLog WHERE tenantId=${user.tenantId}
      AND targetType='user' AND targetName=${user.id} AND templateCode='automation-in-app-1' AND status='delivered'
      AND id>${cursor} ORDER BY id LIMIT 51`;
  const rows = [];
  for (const row of scanned.slice(0, 50)) {
    try { await access.assertExecution(transaction, user, row.businessId); }
    catch (error) { if (error instanceof ForbiddenException || error instanceof NotFoundException) continue; throw error; }
    const content = parseAutomationJson<{ title: string; text: string }>(row.requestJson);
    if (!content || typeof content.title !== "string" || !content.title || content.title.length > 100
      || typeof content.text !== "string" || !content.text || content.text.length > 1000)
      throw new Error("automation_notification_content_invalid");
    rows.push({ id: row.id, executionId: row.businessId, title: content.title, text: content.text, sentAt: row.sentAt.toISOString() });
  }
  return { rows, nextCursor: scanned.length > 50 ? scanned[49].id : null };
}

export class PlatformPersonalInbox<Tx extends AutomationIdentityTransaction> {
  constructor(private readonly database: AutomationDatabase<Tx>, private readonly principals: PlatformPrincipalAuthority<Tx>,
    private readonly access: Pick<AutomationRuleAccess<Tx>, "assertExecution">) {}
  read(cursor = ""): Promise<PersonalInboxPage> {
    return this.database.$transaction(async transaction => {
      const principal = this.principals.current();
      const lease = await this.principals.lock(transaction, principal, principal.tenantId);
      if (lease.user.isSaasAdmin) throw new ForbiddenException("本人通知只供当前租户成员读取");
      const page = await readAutomationInbox(transaction, lease.user, this.access, cursor);
      if ((await lease.revalidate()).isSaasAdmin) throw new ForbiddenException("当前租户成员身份已变化");
      return PersonalInboxPageSchema.parse({ rows: page.rows.map(({ id, title, text, sentAt }) => ({ id, title, text, sentAt })), nextCursor: page.nextCursor });
    }, AUTOMATION_TRANSACTION_OPTIONS);
  }
}
