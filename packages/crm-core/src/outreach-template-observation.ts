/** 原模板与派发依据同源核定；撤回不改旧正文，unknown占用不按日期自动释放。 */
import { sqltag as sql } from "@prisma/client/runtime/library";
import type { CoreHostSqlTransaction } from "@rental-os/core-host/mysql";
import { requestFingerprint } from "@rental-os/platform-contracts/request-fingerprint";
import { CrmError } from "./contracts";
import { CrmOutreachTemplateSchema, type CrmOutreachTemplate } from "./outreach-template-contracts";
import type { CrmOutreachScope } from "./outreach-service";
import { sameContactPointRelation } from "./contact-point-service";
import { matchesCrmOutreachTemplate } from "./outreach-template-service";
import type { CrmOutreachIntent } from "./outreach-contracts";
import { hasCrmOutreachFeedbackStop } from "./outreach-feedback-observation";

export type CrmOutreachTemplateRow = { id: string; customerId: string; contactId: string | null; pointId: string; ownerId: string;
  state: string; revision: bigint | number; definitionHash: string; createdAt: Date; expiresAt: Date; value: unknown };
export const crmOutreachTemplateColumns = sql`id,customer_id AS customerId,contact_id AS contactId,point_id AS pointId,owner_id AS ownerId,
  state,revision,definition_hash AS definitionHash,created_at AS createdAt,expires_at AS expiresAt,value`;
export function decodeCrmOutreachTemplate(row: CrmOutreachTemplateRow, ownerId: string, scope: CrmOutreachScope) {
  const value = CrmOutreachTemplateSchema.parse(typeof row.value === "string" ? JSON.parse(row.value) : row.value), { definition } = value;
  if (value.id !== row.id || value.ownerId !== ownerId || value.ownerId !== row.ownerId || !sameContactPointRelation(definition, scope)
    || definition.customerId !== row.customerId || definition.contactId !== (row.contactId ?? undefined) || definition.pointId !== row.pointId
    || value.state !== row.state || value.revision !== Number(row.revision) || value.definitionHash !== row.definitionHash
    || value.definitionHash !== requestFingerprint(definition) || value.createdAt !== row.createdAt.toISOString()
    || definition.startsAt !== value.createdAt || definition.expiresAt !== row.expiresAt.toISOString()
    || Date.parse(definition.expiresAt) <= Date.parse(definition.startsAt) || Date.parse(definition.expiresAt) - Date.parse(definition.startsAt) > 720 * 3600000
    || Date.parse(value.updatedAt) < Date.parse(value.createdAt)
    || value.state === "draft" && (value.revision !== 1 || value.publication || value.revocation || value.updatedAt !== value.createdAt)
    || value.state === "published" && (!value.publication || value.revocation || value.revision !== value.publication.revision || value.updatedAt !== value.publication.at)
    || value.publication && (value.publication.actorId !== ownerId || value.publication.revision !== 2 || value.publication.definitionHash !== value.definitionHash
      || Date.parse(value.publication.at) < Date.parse(value.createdAt) || Date.parse(value.publication.at) >= Date.parse(definition.expiresAt))
    || value.state === "revoked" && (!value.revocation || value.revocation.actorId !== ownerId || value.revocation.at !== value.updatedAt
      || value.revision !== (value.publication ? 3 : 2) || value.publication && Date.parse(value.revocation.at) < Date.parse(value.publication.at)))
    throw new CrmError("state_conflict", "原触达模板、授权与索引不一致");
  return value;
}
export async function readCrmOutreachTemplate(tx: CoreHostSqlTransaction, tenantId: string, ownerId: string, scope: CrmOutreachScope, id: string) {
  const rows = await tx.$queryRaw<CrmOutreachTemplateRow[]>(sql`SELECT ${crmOutreachTemplateColumns} FROM crm_outreach_templates
    WHERE tenant_id=${tenantId} AND id=${id} AND owner_id=${ownerId} AND customer_id=${scope.customerId}
      AND contact_id <=> ${scope.contactId ?? null} FOR UPDATE`);
  if (rows.length > 1) throw new CrmError("state_conflict", "模板授权观察不唯一");
  return rows[0] && decodeCrmOutreachTemplate(rows[0], ownerId, scope);
}
export async function assertCrmOutreachTemplateDelivery(tx: CoreHostSqlTransaction, tenantId: string, ownerId: string,
  intent: CrmOutreachIntent, at: Date, feedbackRecordsAvailable = false) {
  if (intent.snapshot.template.kind !== "published") return;
  const authorization = await readCrmOutreachTemplate(tx, tenantId, ownerId, intent.snapshot, intent.snapshot.template.authorizationId);
  if (!authorization || authorization.state !== "published" || Date.parse(authorization.definition.expiresAt) <= at.getTime()
    || !matchesCrmOutreachTemplate(intent, authorization)) throw new CrmError("state_conflict", "原模板授权已撤回、过期或不再匹配");
  if (feedbackRecordsAvailable && await hasCrmOutreachFeedbackStop(tx, tenantId, authorization.definition,
    authorization.definition.purpose, authorization.createdAt)) throw new CrmError("state_conflict", "原模板准备后已有回复或退订，不能继续旧序列");
  const uses = await tx.$queryRaw<Array<{ intentId: string; sourceKey: string; publishedRevision: bigint | number; definitionHash: string }>>`
    SELECT intent_id AS intentId,source_key AS sourceKey,published_revision AS publishedRevision,definition_hash AS definitionHash
    FROM crm_outreach_template_uses WHERE tenant_id=${tenantId} AND authorization_id=${authorization.id} AND intent_id=${intent.id}`;
  if (uses.length !== 1 || uses[0].sourceKey !== intent.sourceKey || Number(uses[0].publishedRevision) !== authorization.publication!.revision
    || uses[0].definitionHash !== authorization.definitionHash) throw new CrmError("state_conflict", "原意图缺少唯一授权占用事实");
  const [count] = await tx.$queryRaw<Array<{ total: number | bigint }>>`SELECT COUNT(*) AS total FROM crm_outreach_deliveries d
    JOIN crm_outreach_template_uses u ON u.tenant_id=d.tenant_id AND u.intent_id=d.intent_id
    WHERE u.tenant_id=${tenantId} AND u.authorization_id=${authorization.id}
      AND (d.state IN ('dispatch_fenced','unknown') OR d.state='accepted' AND d.fenced_at>${new Date(at.getTime() - 24 * 3600000)})`;
  const total = Number(count?.total);
  if (!Number.isSafeInteger(total) || total < 0) throw new CrmError("state_conflict", "原模板的每日额度占用无法核定");
  if (total >= authorization.definition.rolling24HourLimit) throw new CrmError("state_conflict", "已达到原授权的滚动24小时触达额度");
}
