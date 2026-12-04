/** 有界授权、意图、不可释放的总额度、原收据和审计共用短事务；不运输消息。 */
import { empty, sqltag as sql } from "@prisma/client/runtime/library";
import type { CoreHostSqlClient, CoreHostSqlTransaction } from "@rental-os/core-host/mysql";
import { requestFingerprint } from "@rental-os/platform-contracts/request-fingerprint";
import { CrmError, CrmMemberIdSchema } from "./contracts";
import { MysqlCrmRepository } from "./mysql";
import { MysqlCrmOutreachStore } from "./outreach-mysql";
import { matchesCrmOutreachTemplate } from "./outreach-template-service";
import type { CrmOutreachTemplateStore, CrmOutreachTemplateRequest, CrmOutreachTemplateAccess,
  CrmOutreachTemplateExecution, CrmStoredOutreachTemplateReceipt } from "./outreach-template-service";
import { CrmOutreachTemplateReceiptSchema, CrmOutreachTemplateUseSchema, type CrmOutreachTemplate,
  type CrmOutreachTemplateQuery, type CrmOutreachTemplateUse } from "./outreach-template-contracts";
import { readCrmOutreachTemplate, decodeCrmOutreachTemplate, crmOutreachTemplateColumns, type CrmOutreachTemplateRow } from "./outreach-template-observation";
import type { CrmOutreachIntent } from "./outreach-contracts";
import { hasCrmOutreachFeedbackStop, hasCrmOutreachPendingFeedback } from "./outreach-feedback-observation";

export class MysqlCrmOutreachTemplateStore<Tx extends CoreHostSqlTransaction> implements CrmOutreachTemplateStore {
  constructor(private readonly tx: Tx, private readonly request: CrmOutreachTemplateRequest, private readonly access: CrmOutreachTemplateAccess,
    private readonly audit: (value: CrmStoredOutreachTemplateReceipt) => Promise<void>) {}
  get outreach() {
    return new MysqlCrmOutreachStore(this.tx, { principal: this.request.principal, scope: this.request.scope, action: "read", purpose: this.request.purpose },
      this.access, async () => { throw new CrmError("denied", "模板不能更新原联系同意或手工触达"); });
  }
  async list(query: CrmOutreachTemplateQuery) {
    const rows = await this.tx.$queryRaw<CrmOutreachTemplateRow[]>(sql`SELECT ${crmOutreachTemplateColumns} FROM crm_outreach_templates
      WHERE tenant_id=${this.access.tenantId} AND customer_id=${this.request.scope.customerId} AND owner_id=${this.access.userId}
        AND contact_id <=> ${this.request.scope.contactId ?? null}
        ${query.before ? sql`AND (created_at<${new Date(query.before.createdAt)} OR created_at=${new Date(query.before.createdAt)} AND BINARY id<BINARY ${query.before.id})` : empty}
      ORDER BY created_at DESC,BINARY id DESC LIMIT ${query.limit + 1}`);
    return rows.map(row => decodeCrmOutreachTemplate(row, this.access.userId, this.request.scope));
  }
  authorization(id: string) { return readCrmOutreachTemplate(this.tx, this.access.tenantId, this.access.userId, this.request.scope, id); }
  feedbackStop(authorization: CrmOutreachTemplate) {
    return this.access.feedbackRecordsAvailable ? hasCrmOutreachFeedbackStop(this.tx, this.access.tenantId,
      authorization.definition, authorization.definition.purpose, authorization.createdAt) : Promise.resolve(false);
  }
  feedbackPending(authorization: CrmOutreachTemplate) {
    return this.access.pendingFeedbackRecordsAvailable ? hasCrmOutreachPendingFeedback(this.tx, this.access.tenantId,
      authorization.definition, authorization.definition.destinationKey) : Promise.resolve(false);
  }
  async insert(value: CrmOutreachTemplate) {
    if (this.request.action !== "create" || value.ownerId !== this.access.userId || value.state !== "draft" || value.revision !== 1
      || value.publication || value.revocation || value.definitionHash !== requestFingerprint(value.definition)
      || value.definition.customerId !== this.request.scope.customerId || value.definition.contactId !== this.request.scope.contactId)
      throw new CrmError("denied", "模板草稿只能固定当前获权关系");
    const written = await this.tx.$executeRaw`INSERT INTO crm_outreach_templates
      (tenant_id,id,customer_id,contact_id,point_id,owner_id,state,revision,definition_hash,created_at,expires_at,value)
      VALUES (${this.access.tenantId},${value.id},${value.definition.customerId},${value.definition.contactId ?? null},${value.definition.pointId},${value.ownerId},
        ${value.state},${value.revision},${value.definitionHash},${new Date(value.createdAt)},${new Date(value.definition.expiresAt)},${JSON.stringify(value)})`;
    if (written !== 1) throw new CrmError("state_conflict", "模板原授权未写入"); await this.version(value);
  }
  async update(previous: CrmOutreachTemplate, value: CrmOutreachTemplate) {
    const publish = this.request.action === "publish", revoke = this.request.action === "revoke";
    if (!publish && !revoke || previous.ownerId !== this.access.userId || value.ownerId !== previous.ownerId || value.id !== previous.id
      || value.revision !== previous.revision + 1 || previous.state === "revoked" || publish && previous.state !== "draft"
      || value.state !== (publish ? "published" : "revoked")
      || requestFingerprint([value.definition, value.definitionHash, value.createdAt]) !== requestFingerprint([previous.definition, previous.definitionHash, previous.createdAt])
      || publish && (value.publication?.actorId !== this.access.userId || value.publication.revision !== value.revision || value.revocation
        || value.definition.mode === "bounded_automatic" && !this.access.automaticApprovalAllowed)
      || revoke && (value.revocation?.actorId !== this.access.userId || requestFingerprint(value.publication ?? null) !== requestFingerprint(previous.publication ?? null)))
      throw new CrmError("denied", "原模板发布或撤回不能修改内容、范围、版本和额度");
    const changed = await this.tx.$executeRaw`UPDATE crm_outreach_templates SET state=${value.state},revision=${value.revision},value=${JSON.stringify(value)}
      WHERE tenant_id=${this.access.tenantId} AND id=${previous.id} AND owner_id=${this.access.userId} AND customer_id=${this.request.scope.customerId}
        AND contact_id <=> ${this.request.scope.contactId ?? null} AND revision=${previous.revision} AND state=${previous.state} AND definition_hash=${previous.definitionHash}`;
    if (changed !== 1) throw new CrmError("revision_conflict", "原模板授权已变化"); await this.version(value);
  }
  private async version(value: CrmOutreachTemplate) {
    if (await this.tx.$executeRaw`INSERT INTO crm_outreach_template_versions (tenant_id,authorization_id,revision,actor_id,at,value)
      VALUES (${this.access.tenantId},${value.id},${value.revision},${this.access.userId},${new Date(value.updatedAt)},${JSON.stringify(value)})` !== 1)
      throw new CrmError("state_conflict", "原模板版本未保存");
  }
  async consumedIntents(id: string) {
    const [row] = await this.tx.$queryRaw<Array<{ total: number | bigint }>>`SELECT COUNT(*) AS total FROM crm_outreach_template_uses
      WHERE tenant_id=${this.access.tenantId} AND authorization_id=${id}`;
    const total = Number(row?.total);
    if (!Number.isSafeInteger(total) || total < 0 || total > 100) throw new CrmError("state_conflict", "原授权总额度占用无法核定"); return total;
  }
  async insertIntent(value: CrmOutreachIntent, authorization: CrmOutreachTemplate) {
    const current = await this.authorization(authorization.id);
    if (this.request.action !== "use" || !current || current.state !== "published" || requestFingerprint(current) !== requestFingerprint(authorization)
      || !matchesCrmOutreachTemplate(value, current) || current.definition.mode === "bounded_automatic" && !this.access.automaticApprovalAllowed)
      throw new CrmError("denied", "意图必须匹配当前原模板授权与批准资格");
    const store = new MysqlCrmOutreachStore(this.tx, { principal: this.request.principal, scope: this.request.scope, action: "prepare", purpose: "business",
      templateAuthorization: { authorizationId: current.id, publishedRevision: current.publication!.revision, definitionHash: current.definitionHash } }, this.access,
      async () => { throw new CrmError("denied", "模板意图使用自己的原操作收据"); });
    await store.insert(value);
  }
  async use(input: CrmOutreachTemplateUse, authorization: CrmOutreachTemplate) {
    const value = CrmOutreachTemplateUseSchema.parse(input), intent = await this.outreach.intent(value.intentId), current = await this.authorization(authorization.id);
    if (this.request.action !== "use" || !current || current.state !== "published" || requestFingerprint(current) !== requestFingerprint(authorization)
      || value.authorizationId !== current.id || value.publishedRevision !== current.publication!.revision || value.definitionHash !== current.definitionHash
      || !intent || value.sourceKey !== intent.sourceKey || value.at !== intent.createdAt || !matchesCrmOutreachTemplate(intent, current)
      || await this.consumedIntents(current.id) >= current.definition.totalIntentLimit)
      throw new CrmError("state_conflict", "模板意图不能绕过固定总额度或原唯一来源");
    if (await this.tx.$executeRaw`INSERT INTO crm_outreach_template_uses
      (tenant_id,authorization_id,source_key,intent_id,operation_id,published_revision,definition_hash,at,value)
      VALUES (${this.access.tenantId},${value.authorizationId},${value.sourceKey},${value.intentId},${value.operationId},${value.publishedRevision},
        ${value.definitionHash},${new Date(value.at)},${JSON.stringify(value)})` !== 1) throw new CrmError("state_conflict", "原模板总额度未占用");
  }
  async receipt(id: string) {
    const [row] = await this.tx.$queryRaw<Array<{ actorId: string; authorizationId: string; fingerprint: string; result: unknown }>>`
      SELECT actor_id AS actorId,authorization_id AS authorizationId,fingerprint,result FROM crm_outreach_template_operations
      WHERE tenant_id=${this.access.tenantId} AND operation_id=${id}`;
    if (!row) return;
    const result = CrmOutreachTemplateReceiptSchema.parse(typeof row.result === "string" ? JSON.parse(row.result) : row.result);
    if (result.operationId !== id || result.authorizationId !== row.authorizationId || (result.action === "intent_prepared") !== Boolean(result.intentId && result.intentRevision))
      throw new CrmError("state_conflict", "原模板操作收据不一致");
    return { actorId: CrmMemberIdSchema.parse(row.actorId), fingerprint: row.fingerprint, result };
  }
  async saveReceipt(value: CrmStoredOutreachTemplateReceipt) {
    if (value.actorId !== this.access.userId || value.result.customerId !== this.request.scope.customerId || value.result.contactId !== this.request.scope.contactId)
      throw new CrmError("denied", "模板收据只能记录原本人关系");
    if (await this.tx.$executeRaw`INSERT INTO crm_outreach_template_operations (tenant_id,operation_id,authorization_id,actor_id,fingerprint,result)
      VALUES (${this.access.tenantId},${value.result.operationId},${value.result.authorizationId},${value.actorId},${value.fingerprint},${JSON.stringify(value.result)})` !== 1)
      throw new CrmError("state_conflict", "原模板操作未记录");
    await this.audit(value);
  }
}
export function createMysqlCrmOutreachTemplates<Tx extends CoreHostSqlTransaction>(input: {
  database: CoreHostSqlClient<Tx>; authorize(tx: Tx, request: CrmOutreachTemplateRequest): Promise<CrmOutreachTemplateAccess>;
  audit(tx: Tx, tenantId: string, value: CrmStoredOutreachTemplateReceipt): Promise<void>;
}): CrmOutreachTemplateExecution {
  return { run: (request, work) => input.database.$transaction(async tx => {
    const access = await input.authorize(tx, request);
    if (request.action !== "read") await new MysqlCrmRepository(tx, access.tenantId, async () => { throw Error("Templates cannot change CRM settings"); }).lockSettings();
    const result = await work(new MysqlCrmOutreachTemplateStore(tx, request, access, value => input.audit(tx, access.tenantId, value)), access);
    await access.revalidate(); return result;
  }, { isolationLevel: "ReadCommitted" }) };
}
