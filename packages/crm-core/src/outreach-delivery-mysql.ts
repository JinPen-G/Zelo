/** 共享CRM设置锁串行联系拒绝与派发围栏；频控跨规则/负责人，unknown占用不会按TTL释放。 */
import { sqltag as sql } from "@prisma/client/runtime/library";
import type { CoreHostSqlClient, CoreHostSqlTransaction } from "@rental-os/core-host/mysql";
import { requestFingerprint } from "@rental-os/platform-contracts/request-fingerprint";
import { CrmError, CrmTimeZoneSchema, CrmMemberIdSchema } from "./contracts";
import { MysqlCrmRepository } from "./mysql";
import { MysqlCrmOutreachStore } from "./outreach-mysql";
import type { CrmOutreachAccess } from "./outreach-service";
import type { CrmOutreachSnapshot } from "./outreach-contracts";
import { CrmOutreachControlsSchema, CrmOutreachControlsReceiptSchema, CrmOutreachDeliverySchema, CrmOutreachDeliveryReceiptSchema,
  type CrmOutreachControls, type CrmOutreachDelivery } from "./outreach-delivery-contracts";
import { crmDefaultOutreachControls, type CrmOutreachDeliveryExecution, type CrmOutreachDeliveryRequest, type CrmOutreachDeliveryStore,
  type CrmStoredOutreachControlsReceipt, type CrmStoredOutreachDeliveryReceipt } from "./outreach-delivery-service";
import { assertCrmOutreachTemplateDelivery } from "./outreach-template-observation";
import { assertCrmOutreachRunDispatch } from "./outreach-run-observation";
import { assertCrmOutreachFeedbackDispatch, hasCrmOutreachPendingFeedback } from "./outreach-feedback-observation";

const json = (value: unknown) => typeof value === "string" ? JSON.parse(value) : value;
export interface CrmOutreachDeliveryAudit { actorId: string; targetId: string; operationId: string; revision: number; fingerprint: string; state: string }
export type CrmOutreachDeliveryRow = { tenantId: string; intentId: string; customerId: string; contactId: string | null; ownerId: string; operationId: string;
  dispatchKey: string; destinationKey: string; purpose: string; contentHash: string; state: string; fencedAt: Date; value: unknown };
export const crmOutreachDeliveryColumns = sql`tenant_id AS tenantId,intent_id AS intentId,customer_id AS customerId,contact_id AS contactId,owner_id AS ownerId,operation_id AS operationId,
  dispatch_key AS dispatchKey,destination_key AS destinationKey,purpose,content_hash AS contentHash,state,fenced_at AS fencedAt,value`;
export function decodeCrmOutreachDelivery(row: CrmOutreachDeliveryRow) {
  const value = CrmOutreachDeliverySchema.parse(json(row.value));
  if (value.tenantId !== row.tenantId || value.intentId !== row.intentId || value.customerId !== row.customerId || value.contactId !== (row.contactId ?? undefined)
    || value.ownerId !== row.ownerId || value.operationId !== row.operationId || value.dispatchKey !== row.dispatchKey
    || value.contentHash !== row.contentHash || value.state !== row.state || value.fencedAt !== row.fencedAt.toISOString()
    || value.messageId !== `${value.dispatchKey}@crm.invalid` || value.state === "dispatch_fenced" && (value.finishedAt || value.evidence !== "dispatch_committed")
    || value.state !== "dispatch_fenced" && (!value.finishedAt || Date.parse(value.finishedAt) < Date.parse(value.fencedAt)
      || value.evidence !== ({ accepted: "smtp_accepted", not_accepted: "smtp_not_accepted", unknown: "result_unknown" } as const)[value.state]))
    throw new CrmError("state_conflict", "原外发围栏与运输事实不一致");
  return value;
}
class MysqlCrmOutreachDeliveryStore<Tx extends CoreHostSqlTransaction> implements CrmOutreachDeliveryStore {
  constructor(private readonly tx: Tx, private readonly request: CrmOutreachDeliveryRequest, private readonly access: CrmOutreachAccess,
    private readonly audit: (value: CrmOutreachDeliveryAudit) => Promise<void>) {}
  get outreach() {
    if (!this.request.scope) throw new CrmError("denied", "租户触达配置不授客户正文读取权");
    return new MysqlCrmOutreachStore(this.tx, { principal: this.request.principal, scope: this.request.scope, action: "read", purpose: this.request.purpose },
      this.access, async () => { throw new CrmError("denied", "派发不能修改原意图或联系依据"); });
  }
  async controls() {
    const rows = await this.tx.$queryRaw<Array<{ revision: number | bigint; value: unknown }>>`SELECT revision,value FROM crm_outreach_controls
      WHERE tenant_id=${this.access.tenantId} FOR UPDATE`;
    if (!rows.length) return crmDefaultOutreachControls();
    const value = CrmOutreachControlsSchema.parse(json(rows[0].value));
    if (rows.length !== 1 || value.revision !== Number(rows[0].revision) || !value.revision || !value.updatedAt || !value.updatedBy)
      throw new CrmError("state_conflict", "CRM触达控制与原修订不一致");
    return value;
  }
  async timeZone() {
    const [row] = await this.tx.$queryRaw<Array<{ timeZone: string }>>`SELECT time_zone AS timeZone FROM crm_settings WHERE tenant_id=${this.access.tenantId}`;
    if (!row) throw new CrmError("not_initialized", "CRM时区尚未初始化"); return CrmTimeZoneSchema.parse(row.timeZone);
  }
  async saveControls(previous: CrmOutreachControls, value: CrmOutreachControls, reason: string) {
    if (this.request.action !== "configure" || value.revision !== previous.revision + 1 || value.updatedBy !== this.access.userId)
      throw new CrmError("denied", "触达控制必须沿当前专门管理权更新");
    const changed = previous.revision ? await this.tx.$executeRaw`UPDATE crm_outreach_controls SET revision=${value.revision},value=${JSON.stringify(value)}
      WHERE tenant_id=${this.access.tenantId} AND revision=${previous.revision}`
      : await this.tx.$executeRaw`INSERT INTO crm_outreach_controls (tenant_id,revision,value) VALUES (${this.access.tenantId},${value.revision},${JSON.stringify(value)})`;
    if (changed !== 1) throw new CrmError("revision_conflict", "触达控制提交前发生变化");
    const written = await this.tx.$executeRaw`INSERT INTO crm_outreach_control_versions (tenant_id,revision,actor_id,at,reason,value)
      VALUES (${this.access.tenantId},${value.revision},${this.access.userId},${new Date(value.updatedAt!)},${reason},${JSON.stringify(value)})`;
    if (written !== 1) throw new CrmError("state_conflict", "触达控制原版本未记录");
  }
  async controlsReceipt(id: string) {
    const [row] = await this.tx.$queryRaw<Array<{ actorId: string; fingerprint: string; result: unknown }>>`SELECT actor_id AS actorId,fingerprint,result
      FROM crm_outreach_control_operations WHERE tenant_id=${this.access.tenantId} AND operation_id=${id}`;
    if (!row) return;
    const result = CrmOutreachControlsReceiptSchema.parse(json(row.result));
    if (result.operationId !== id) throw new CrmError("state_conflict", "触达控制原收据不一致");
    return { actorId: CrmMemberIdSchema.parse(row.actorId), fingerprint: row.fingerprint, result };
  }
  async saveControlsReceipt(value: CrmStoredOutreachControlsReceipt) {
    const inserted = await this.tx.$executeRaw`INSERT INTO crm_outreach_control_operations (tenant_id,operation_id,actor_id,fingerprint,result)
      VALUES (${this.access.tenantId},${value.result.operationId},${value.actorId},${value.fingerprint},${JSON.stringify(value.result)})`;
    if (inserted !== 1) throw new CrmError("state_conflict", "触达控制原操作未记录");
    await this.audit({ actorId: value.actorId, targetId: this.access.tenantId, operationId: value.result.operationId,
      revision: value.result.revision, fingerprint: value.fingerprint, state: value.result.action });
  }
  async delivery(id: string) {
    if (!this.request.scope) throw new CrmError("denied", "缺少原派发联系范围");
    const [row] = await this.tx.$queryRaw<CrmOutreachDeliveryRow[]>(sql`SELECT ${crmOutreachDeliveryColumns} FROM crm_outreach_deliveries
      WHERE tenant_id=${this.access.tenantId} AND intent_id=${id} AND owner_id=${this.access.userId}
        AND customer_id=${this.request.scope.customerId} AND contact_id <=> ${this.request.scope.contactId ?? null} FOR UPDATE`);
    if (!row) return;
    const value = decodeCrmOutreachDelivery(row), intent = await this.outreach.intent(id);
    if (!intent || value.contentHash !== intent.contentHash || row.destinationKey !== intent.snapshot.destinationKey || row.purpose !== intent.snapshot.purpose)
      throw new CrmError("state_conflict", "原派发与固定意图不一致");
    return value;
  }
  async reserve(value: CrmOutreachDelivery, snapshot: CrmOutreachSnapshot, controls: CrmOutreachControls) {
    if (this.request.action !== "send" || !this.request.scope || value.tenantId !== this.access.tenantId || value.ownerId !== this.access.userId
      || value.customerId !== this.request.scope.customerId || value.contactId !== this.request.scope.contactId
      || value.state !== "dispatch_fenced" || controls.revision !== value.controlsRevision || controls.settings.paused
      || value.contentHash !== requestFingerprint(snapshot) || await this.delivery(value.intentId))
      throw new CrmError("state_conflict", "当前派发不符合原批准、限制或唯一键");
    const now = new Date(value.fencedAt), since = new Date(now.getTime() - 24 * 3600000);
    const intent = await this.outreach.intent(value.intentId);
    if (!intent) throw new CrmError("not_found", "原派发意图不可读");
    if (snapshot.template.kind === "published") {
      if (!this.access.authorizationsAvailable) throw new CrmError("denied", "当前绑定未提供原模板授权");
      await assertCrmOutreachTemplateDelivery(this.tx, this.access.tenantId, this.access.userId, intent, now, Boolean(this.access.feedbackRecordsAvailable));
    }
    if (this.access.persistentOutreachAvailable) await assertCrmOutreachRunDispatch(this.tx, this.access.tenantId, intent, now);
    if (this.access.feedbackRecordsAvailable) await assertCrmOutreachFeedbackDispatch(this.tx, this.access.tenantId, intent);
    if (this.access.pendingFeedbackRecordsAvailable && await hasCrmOutreachPendingFeedback(this.tx, this.access.tenantId, intent.snapshot, intent.snapshot.destinationKey))
      throw new CrmError("state_conflict", "原地址仍有尚未核定的回复或拒绝报告，不能继续派发");
    // controls/CRM设置行锁由执行器持有；计数与INSERT共用同一观察，规则和负责人不分账。
    // 已确认受理按原发生时间进入滚动窗口；未核定围栏/unknown一直占用，不能靠跨日消失。
    const [count] = await this.tx.$queryRaw<Array<{ tenantCount: bigint | number; destinationCount: bigint | number | null }>>`SELECT COUNT(*) AS tenantCount,
      SUM(destination_key=${snapshot.destinationKey} AND purpose=${snapshot.purpose}) AS destinationCount FROM crm_outreach_deliveries
      WHERE tenant_id=${this.access.tenantId} AND (state IN ('dispatch_fenced','unknown') OR state='accepted' AND fenced_at>${since})`;
    const total = Number(count?.tenantCount), destinationCount = Number(count?.destinationCount ?? 0);
    if (!Number.isSafeInteger(total) || total < 0 || !Number.isSafeInteger(destinationCount) || destinationCount < 0)
      throw new CrmError("state_conflict", "触达频控占用无法核定");
    const [last] = await this.tx.$queryRaw<Array<{ at: Date | null }>>`SELECT MAX(fenced_at) AS at FROM crm_outreach_deliveries
      WHERE tenant_id=${this.access.tenantId} AND destination_key=${snapshot.destinationKey} AND purpose=${snapshot.purpose} AND state<>'not_accepted'`;
    if (!last || last.at !== null && !(last.at instanceof Date)) throw new CrmError("state_conflict", "原联系间隔无法核定");
    if (total >= controls.settings.tenant24HourLimit || destinationCount >= controls.settings.destination24HourLimit
      || last.at && now.getTime() - last.at.getTime() < controls.settings.minimumIntervalHours * 3600000)
      throw new CrmError("state_conflict", "已达到租户或该联系目的的频控限制");
    const written = await this.tx.$executeRaw`INSERT INTO crm_outreach_deliveries
      (tenant_id,intent_id,customer_id,contact_id,owner_id,operation_id,dispatch_key,destination_key,purpose,content_hash,state,fenced_at,value)
      VALUES (${this.access.tenantId},${value.intentId},${value.customerId},${value.contactId ?? null},${value.ownerId},${value.operationId},${value.dispatchKey},
        ${snapshot.destinationKey},${snapshot.purpose},${value.contentHash},${value.state},${now},${JSON.stringify(value)})`;
    if (written !== 1) throw new CrmError("state_conflict", "原派发围栏未保存");
  }
  async receipt(id: string) {
    const [row] = await this.tx.$queryRaw<Array<{ actorId: string; intentId: string; fingerprint: string; result: unknown }>>`SELECT actor_id AS actorId,
      intent_id AS intentId,fingerprint,result FROM crm_outreach_delivery_operations WHERE tenant_id=${this.access.tenantId} AND operation_id=${id}`;
    if (!row) return;
    const result = CrmOutreachDeliveryReceiptSchema.parse(json(row.result));
    if (result.operationId !== id || result.intentId !== row.intentId) throw new CrmError("state_conflict", "原派发收据索引不一致");
    return { actorId: CrmMemberIdSchema.parse(row.actorId), fingerprint: row.fingerprint, result };
  }
  async saveReceipt(value: CrmStoredOutreachDeliveryReceipt, reason: string) {
    const inserted = await this.tx.$executeRaw`INSERT INTO crm_outreach_delivery_operations (tenant_id,operation_id,intent_id,actor_id,fingerprint,reason,result)
      VALUES (${this.access.tenantId},${value.result.operationId},${value.result.intentId},${value.actorId},${value.fingerprint},${reason},${JSON.stringify(value.result)})`;
    if (inserted !== 1) throw new CrmError("state_conflict", "原派发请求未记录");
    await this.audit({ actorId: value.actorId, targetId: value.result.intentId, operationId: value.result.operationId, revision: 1,
      fingerprint: value.fingerprint, state: value.result.action });
  }
}
const immutable = (value: CrmOutreachDelivery) => requestFingerprint({ ...value, state: "dispatch_fenced", finishedAt: null, evidence: "dispatch_committed" });
export function createMysqlCrmOutreachDelivery<Tx extends CoreHostSqlTransaction>(input: {
  database: CoreHostSqlClient<Tx>; authorize(tx: Tx, request: CrmOutreachDeliveryRequest): Promise<CrmOutreachAccess>;
  audit(tx: Tx, tenantId: string, value: CrmOutreachDeliveryAudit): Promise<void>;
}): CrmOutreachDeliveryExecution<Tx> {
  return {
    run: (request, work, prepared) => input.database.$transaction(async tx => {
      const access = await input.authorize(tx, request);
      await new MysqlCrmRepository(tx, access.tenantId, async () => { throw Error("Outreach cannot change CRM configuration"); }).lockSettings();
      if (prepared) await prepared.assertCurrent(tx);
      const result = await work(new MysqlCrmOutreachDeliveryStore(tx, request, access, value => input.audit(tx, access.tenantId, value)), access);
      if (prepared) await prepared.assertCurrent(tx);
      await access.revalidate(); return result;
    }, { isolationLevel: "ReadCommitted" }),
    complete: (inputValue, outcome, at) => input.database.$transaction(async tx => {
      const value = CrmOutreachDeliverySchema.parse(inputValue);
      if (!["accepted", "not_accepted", "unknown"].includes(outcome) || value.state !== "dispatch_fenced" || value.finishedAt)
        throw new CrmError("state_conflict", "原通道结果无法核定");
      const [row] = await tx.$queryRaw<CrmOutreachDeliveryRow[]>(sql`SELECT ${crmOutreachDeliveryColumns} FROM crm_outreach_deliveries
        WHERE tenant_id=${value.tenantId} AND intent_id=${value.intentId} FOR UPDATE`);
      if (!row) throw new CrmError("state_conflict", "运输结果缺少原已提交派发围栏");
      const previous = decodeCrmOutreachDelivery(row);
      if (immutable(previous) !== immutable(value)) throw new CrmError("state_conflict", "运输结果与原发送键或账户不一致");
      if (previous.state !== "dispatch_fenced") {
        if (previous.state !== outcome) throw new CrmError("state_conflict", "已核定原结果不能被其他证据覆盖");
        return;
      }
      const next = CrmOutreachDeliverySchema.parse({ ...previous, state: outcome, finishedAt: at,
        evidence: ({ accepted: "smtp_accepted", not_accepted: "smtp_not_accepted", unknown: "result_unknown" } as const)[outcome] });
      if (Date.parse(next.finishedAt!) < Date.parse(value.fencedAt)) throw new CrmError("state_conflict", "原运输结果时间早于派发围栏");
      const written = await tx.$executeRaw`UPDATE crm_outreach_deliveries SET state=${next.state},value=${JSON.stringify(next)}
        WHERE tenant_id=${value.tenantId} AND intent_id=${value.intentId} AND dispatch_key=${value.dispatchKey} AND state='dispatch_fenced'`;
      if (written !== 1) throw new CrmError("state_conflict", "原运输结果未写入");
      const key = requestFingerprint(["crm.outreach.transport-result", value.tenantId, value.dispatchKey]);
      const operationId = `${key.slice(0, 8)}-${key.slice(8, 12)}-4${key.slice(13, 16)}-a${key.slice(17, 20)}-${key.slice(20, 32)}`;
      await input.audit(tx, value.tenantId, { actorId: value.ownerId, targetId: value.intentId, operationId, revision: 2,
        fingerprint: requestFingerprint(next), state: next.state });
    }, { isolationLevel: "ReadCommitted" })
  };
}
