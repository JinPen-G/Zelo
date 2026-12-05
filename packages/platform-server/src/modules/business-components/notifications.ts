/** 原通知/作业账的站内提及引用适配；与评论同Native提交，不保存正文、不外发、不标成功。
 * 此作业类型没有通用执行器。受权收件入口逐次读取当前对象及评论，queued不代表外部送达。 */
import type { BusinessSqlTransaction } from "./mysql";
import { BusinessMentionCursorSchema, type BusinessMentionCursor } from "@rental-os/core-contracts/business-components-http";
import type { BusinessMentionScope, BusinessNotificationPort } from "./ports";
import { businessDigest } from "./service";

export const BUSINESS_MENTION_JOB_TYPE = "business-components.mention-reference";
function readReference(row: { id: string; requestJson: unknown }, input: BusinessMentionScope) {
  const value = (typeof row.requestJson === "string" ? JSON.parse(row.requestJson) : row.requestJson) as Record<string, unknown> | null;
  if (!value || value.tenantId !== input.tenantId || value.coreId !== input.coreId || value.objectType !== input.objectType
    || value.recipientId !== input.recipientId || typeof value.objectId !== "string" || typeof value.commentId !== "string" || !Number.isSafeInteger(value.revision)) return [];
  return [{ id: row.id, objectId: value.objectId, commentId: value.commentId, revision: value.revision as number, recipientId: input.recipientId }];
}
export function createBusinessNotificationLedger<Tx extends BusinessSqlTransaction>(): BusinessNotificationPort<Tx> {
  return {
    async record(tx, event) {
      for (const recipientId of event.recipients) {
        const { recipients: _recipients, ...origin } = event, reference = { ...origin, recipientId };
        const id = `bcn_${businessDigest(reference).slice(0, 48)}`, jobId = `bcj_${businessDigest(reference).slice(0, 48)}`;
        const body = JSON.stringify(reference), businessType = `${event.coreId}.${event.objectType}`, now = new Date();
        // 固定原键，事务回滚不留下孤立通知/作业；冲突不覆盖原历史引用。
        await tx.$executeRaw`INSERT INTO NotificationSendLog (id, tenantId, businessType, businessId, targetType,
          channels, provider, status, requestJson, createdAt)
          VALUES (${id}, ${event.tenantId}, ${businessType}, ${event.objectId}, 'user', ${JSON.stringify(["in_app"])},
          'business-components-reference', 'queued', ${body}, ${now})`;
        await tx.$executeRaw`INSERT INTO AsyncJob (id, tenantId, jobType, businessType, businessId, status, payload, createdAt, updatedAt)
          VALUES (${jobId}, ${event.tenantId}, ${BUSINESS_MENTION_JOB_TYPE}, ${businessType}, ${event.objectId}, 'queued', ${body}, ${now}, ${now})`;
      }
    },
    async references(tx, input) {
      const rows = await tx.$queryRaw<Array<{ id: string; requestJson: unknown }>>`SELECT id, requestJson FROM NotificationSendLog
        WHERE tenantId = ${input.tenantId} AND provider = 'business-components-reference' AND status = 'queued'
        AND businessType = ${`${input.coreId}.${input.objectType}`}
        AND JSON_UNQUOTE(JSON_EXTRACT(requestJson, '$.recipientId')) = ${input.recipientId}
        ORDER BY createdAt DESC, id DESC LIMIT 100`;
      return rows.flatMap(row => readReference(row, input));
    },
    async referencePage(tx, input) {
      const cursor: BusinessMentionCursor | undefined = input.cursor && BusinessMentionCursorSchema.parse(input.cursor);
      const before = cursor ? new Date(cursor.createdAt) : null;
      const rows = await tx.$queryRaw<Array<{ id: string; requestJson: unknown; createdAt: Date }>>`SELECT id, requestJson, createdAt FROM NotificationSendLog
        WHERE tenantId = ${input.tenantId} AND provider = 'business-components-reference' AND status = 'queued'
        AND businessType = ${`${input.coreId}.${input.objectType}`}
        AND JSON_UNQUOTE(JSON_EXTRACT(requestJson, '$.recipientId')) = ${input.recipientId}
        AND (${!cursor} OR createdAt < ${before} OR (createdAt = ${before} AND id < ${cursor?.id ?? null}))
        ORDER BY createdAt DESC, id DESC LIMIT 51`;
      const scanned = rows.slice(0, 50), last = scanned.at(-1);
      // 以扫描位置推进。评论被删除或撤权时可以为空页，不能因过滤结果为空截断更早的受权提及。
      return { items: scanned.flatMap(row => readReference(row, input)), nextCursor: rows.length > 50 && last
        ? BusinessMentionCursorSchema.parse({ createdAt: last.createdAt.toISOString(), id: last.id }) : null };
    }
  };
}
