/** 本人计划发布与原服务候选接纳；被动API不代表主动发现，候选审核不创建正式线索或联系许可。 */
import { randomUUID } from "node:crypto";
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from "@nestjs/common";
import type { CorePrincipal } from "@rental-os/core-contracts";
import type { CoreHostSqlClient } from "@rental-os/core-host/mysql";
import type { PlatformCoreBusinessAudit, PlatformCoreTransaction } from "@rental-os/platform-core-host";
import type { CoreServiceIdentityAuthority, CoreServiceOperationScope, CoreServiceOperationTarget, ServicePrincipal } from "@rental-os/core-contracts/service-identities";
import { serviceAudit, type ServiceHttpOperation } from "@rental-os/platform-server/service-identities";
import { requestFingerprint } from "@rental-os/platform-contracts/request-fingerprint";
import { CRM_CORE_ID, CrmError, CrmIdSchema } from "./contracts";
import { MysqlCrmRepository } from "./mysql";
import type { CrmAcquisitionAction, createCrmAcquisitionAuthority } from "./acquisition-platform";
import { MysqlCrmAcquisition, crmAcquisitionEventKey, crmAcquisitionExternalKey, crmAcquisitionReportFingerprint } from "./acquisition-mysql";
import { assessCrmAcquisitionCandidate } from "./acquisition-assessment";
import { CreateCrmAcquisitionPlanSchema, SaveCrmAcquisitionPlanSchema, PublishCrmAcquisitionPlanSchema, ControlCrmAcquisitionPlanSchema,
  CrmAcquisitionPlanSchema, CrmAcquisitionPlanQuerySchema, CrmAcquisitionPlanPageSchema, CrmAcquisitionPlanDetailSchema,
  CrmAcquisitionPublicationQuerySchema, CrmAcquisitionPublicationPageSchema, CrmAcquisitionPublicationSchema,
  CrmAcquisitionCandidateQuerySchema, CrmAcquisitionCandidatePageSchema, CrmAcquisitionCandidateSchema,
  CrmAcquisitionReportQuerySchema, CrmAcquisitionReportPageSchema, CrmAcquisitionReportSchema, ReviewCrmAcquisitionCandidateSchema,
  CrmAcquisitionReceiptSchema, CrmAcquisitionReceiptLookupSchema, CrmAcquisitionIngressReceiptSchema, ReceiveCrmAcquisitionCandidateSchema,
  CRM_ACQUISITION_SERVICE_FIELDS, type CrmAcquisitionPlan, type CrmAcquisitionDefinition, type CrmAcquisitionReportInput,
  type CrmAcquisitionCandidate, type CrmAcquisitionIngressReceipt, type CrmAcquisitionReceipt } from "./acquisition-contracts";

async function databaseClock<Tx extends PlatformCoreTransaction>(tx: Tx) {
  const rows = await tx.$queryRaw<Array<{ at: Date }>>`SELECT UTC_TIMESTAMP(3) AS at`;
  if (rows.length !== 1 || !(rows[0].at instanceof Date) || !Number.isFinite(rows[0].at.getTime())) throw new CrmError("state_conflict", "获客原观察时间不可核定");
  return rows[0].at;
}
async function serviceResult<T>(work: () => Promise<T>): Promise<T> {
  try { return await work(); }
  catch (error) {
    if (!(error instanceof CrmError)) throw error;
    if (error.code === "denied") throw new ForbiddenException(error.message);
    if (error.code === "not_found") throw new NotFoundException(error.message);
    throw new ConflictException(error.message);
  }
}
const target = (report: CrmAcquisitionReportInput): CoreServiceOperationTarget => ({ coreId: CRM_CORE_ID, operation: "acquisition.candidate", version: 1,
  objectId: report.planId, fields: [...CRM_ACQUISITION_SERVICE_FIELDS.slice(0,4), ...Object.keys(report.fields)], purpose: "original_receipt" });
function validScope(scope: Readonly<CoreServiceOperationScope>) {
  if (scope.coreId !== CRM_CORE_ID || scope.operation !== "acquisition.candidate" || scope.version !== 1 || scope.objects.mode !== "selected"
    || !scope.objects.ids.length || scope.fields.some(field => !(CRM_ACQUISITION_SERVICE_FIELDS as readonly string[]).includes(field))
    || CRM_ACQUISITION_SERVICE_FIELDS.slice(0,5).some(field => !scope.fields.includes(field)))
    throw new CrmError("denied", "获客服务仅接受选定计划和已登记来源字段");
}
export class CrmAcquisitionService<Tx extends PlatformCoreTransaction> {
  readonly services: { authority: CoreServiceIdentityAuthority<Tx>; operations: ServiceHttpOperation<Tx>[] };
  constructor(private readonly input: { database: CoreHostSqlClient<Tx>; authorization: ReturnType<typeof createCrmAcquisitionAuthority<Tx>>;
    audit: PlatformCoreBusinessAudit<Tx>; ingressConfigured?: () => boolean }, private readonly id: () => string = randomUUID) {
    const authority: CoreServiceIdentityAuthority<Tx> = { coreId: CRM_CORE_ID,
      operations: [{ id: "acquisition.candidate", version: 1, fields: CRM_ACQUISITION_SERVICE_FIELDS }],
      assertGrant: (tx, request) => serviceResult(async () => {
        validScope(request.scope);
        if (!this.configured() || request.scope.objects.mode !== "selected") throw new CrmError("denied", "当前宿主尚未装配被动获客服务");
        const planIds = [...request.scope.objects.ids].sort();
        for (const userId of [...new Set([request.managerUserId, request.ownerUserId])].sort())
          await input.authorization.member(tx, request.tenantId, userId, "publish", "business", async () => {
            await this.lock(tx, request.tenantId);
            for (const planId of planIds) {
              const plan = await this.plan(this.store(tx, request.tenantId), planId, userId);
              if (plan.state === "archived") throw new CrmError("denied", "归档计划不能取得新来源授权");
            }
          });
      }),
      assertCurrent: (tx, principal, scope, current) => serviceResult(async () => {
        validScope(scope);
        if (principal.kind !== "service" || principal.audience !== "service" || current.coreId !== CRM_CORE_ID
          || current.operation !== scope.operation || current.version !== 1 || current.purpose !== "original_receipt"
          || !current.objectId || scope.objects.mode !== "selected" || !scope.objects.ids.includes(current.objectId)
          || current.fields.some(field => !scope.fields.includes(field))) throw new CrmError("denied", "原获客来源或计划范围不符");
        await input.authorization.member(tx, principal.tenantId, principal.ownerUserId, "receive", "original_receipt", async () => {
          await this.lock(tx, principal.tenantId); await this.plan(this.store(tx, principal.tenantId), current.objectId!, principal.ownerUserId);
        });
      })
    };
    const operation: ServiceHttpOperation<Tx> = { coreId: CRM_CORE_ID, operation: "acquisition.candidate", version: 1,
      parse: value => {
        const report = ReceiveCrmAcquisitionCandidateSchema.safeParse(value);
        if (!report.success) throw new BadRequestException("来源候选不符合获客字段及证据合同");
        return { target: target(report.data), value: report.data };
      },
      invoke: (tx, lease, value) => serviceResult(async () => {
        const report = ReceiveCrmAcquisitionCandidateSchema.parse(value);
        if (!("coreId" in lease.scope)) throw new CrmError("denied", "不是CRM获客服务范围");
        await lease.revalidate(); await authority.assertCurrent(tx, lease.principal, lease.scope, target(report));
        const result = await this.receive(tx, lease.principal, report); await lease.revalidate(); return result;
      })
    };
    this.services = { authority, operations: [operation] };
  }
  private configured() { return this.input.ingressConfigured?.() === true; }
  private availability() { return { passiveApi: this.configured() ? "configured" as const : "unavailable" as const, activeDiscovery: "unavailable" as const }; }
  private lock(tx: Tx, tenantId: string) { return new MysqlCrmRepository(tx, tenantId, async () => { throw Error("Acquisition cannot change settings"); }).lockSettings(); }
  private store(tx: Tx, tenantId: string) {
    return new MysqlCrmAcquisition(tx, tenantId, (actorId, fingerprint, result) => this.input.audit.recordCoreBusinessReceipt(tx, {
      tenantId, userId: actorId, coreId: CRM_CORE_ID, targetType: result.candidateId ? "crm-acquisition-candidate" : "crm-acquisition-plan",
      targetId: result.candidateId ?? result.planId, operationId: result.operationId, revision: result.revision, fingerprint, state: result.action }));
  }
  private run<T>(principal: CorePrincipal, action: CrmAcquisitionAction, purpose: "business" | "original_receipt",
    work: (store: MysqlCrmAcquisition<Tx>, tx: Tx, proof: { delegationHash?: string; revalidate(): Promise<void> }) => Promise<T>) {
    return this.input.database.$transaction(tx => this.input.authorization.human(tx, principal, action, purpose, async proof => {
      await this.lock(tx, principal.tenantId); const result = await work(this.store(tx, principal.tenantId), tx, proof); await proof.revalidate(); return result;
    }), { isolationLevel: "ReadCommitted" });
  }
  private async plan(store: MysqlCrmAcquisition<Tx>, id: string, ownerId: string): Promise<CrmAcquisitionPlan> {
    const plan = await store.readPlan(CrmIdSchema.parse(id), ownerId); if (!plan) throw new CrmError("not_found", "获客计划不在当前本人范围"); return plan;
  }
  private async candidate(store: MysqlCrmAcquisition<Tx>, planId: string, id: string, ownerId: string) {
    await this.plan(store, planId, ownerId); const value = await store.readCandidate(planId, CrmIdSchema.parse(id), ownerId);
    if (!value) throw new CrmError("not_found", "来源候选不在当前本人计划范围"); return value;
  }
  query(principal: CorePrincipal, input: unknown) {
    const query = CrmAcquisitionPlanQuerySchema.parse(input);
    return this.run(principal, "read", "original_receipt", async store => {
      const values = await store.listPlans(principal.subjectId, query), rows = values.slice(0,query.limit), last = rows.at(-1);
      return CrmAcquisitionPlanPageSchema.parse({ rows, next: values.length > query.limit && last ? { id: last.id, createdAt: last.createdAt } : null, availability: this.availability() });
    });
  }
  read(principal: CorePrincipal, planId: string) { return this.run(principal, "read", "original_receipt", async store =>
    CrmAcquisitionPlanDetailSchema.parse({ plan: await this.plan(store, planId, principal.subjectId), availability: this.availability() })); }
  publications(principal: CorePrincipal, planId: string, input: unknown) {
    const query = CrmAcquisitionPublicationQuerySchema.parse(input);
    return this.run(principal, "read", "original_receipt", async store => {
      await this.plan(store, planId, principal.subjectId); const values = await store.publications(planId, query.before, query.limit + 1), rows = values.slice(0,query.limit);
      return CrmAcquisitionPublicationPageSchema.parse({ rows, next: values.length > query.limit ? rows.at(-1)!.version : null });
    });
  }
  queryCandidates(principal: CorePrincipal, planId: string, input: unknown) {
    const query = CrmAcquisitionCandidateQuerySchema.parse(input);
    return this.run(principal, "read", "original_receipt", async store => {
      await this.plan(store, planId, principal.subjectId); const values = await store.listCandidates(planId, principal.subjectId, query), rows = values.slice(0,query.limit), last = rows.at(-1);
      return CrmAcquisitionCandidatePageSchema.parse({ rows, next: values.length > query.limit && last ? { id: last.id, createdAt: last.createdAt } : null });
    });
  }
  readCandidate(principal: CorePrincipal, planId: string, candidateId: string) {
    return this.run(principal, "read", "original_receipt", store => this.candidate(store, planId, candidateId, principal.subjectId));
  }
  reports(principal: CorePrincipal, planId: string, candidateId: string, input: unknown) {
    const query = CrmAcquisitionReportQuerySchema.parse(input);
    return this.run(principal, "read", "original_receipt", async store => {
      await this.candidate(store, planId, candidateId, principal.subjectId); const values = await store.listReports(planId, candidateId, principal.subjectId, query);
      const rows = values.slice(0,query.limit), last = rows.at(-1);
      return CrmAcquisitionReportPageSchema.parse({ rows, next: values.length > query.limit && last ? { id: last.id, createdAt: last.recordedAt } : null });
    });
  }
  private definition(value: CrmAcquisitionDefinition, now: Date, current?: CrmAcquisitionPlan) {
    if (new Date(value.expiresAt).toISOString() !== value.expiresAt || Date.parse(value.expiresAt) <= now.getTime()
      || Date.parse(value.expiresAt) > now.getTime() + 366 * 86400000 || value.reportLimit < value.candidateLimit
      || current && (value.candidateLimit < current.candidateCount || value.reportLimit < current.reportCount))
      throw new CrmError("state_conflict", "获客期限或累计数量上限不可用，额度不能随重发布清零");
    for (const list of Object.values(value.target).filter(Array.isArray))
      if (new Set(list.map(item => item.normalize("NFKC").trim().toLocaleLowerCase("en-US"))).size !== list.length)
        throw new CrmError("state_conflict", "客群条件不能重复");
  }
  private revision(current: { revision: number }, expected: number) {
    if (current.revision !== expected || current.revision >= Number.MAX_SAFE_INTEGER) throw new CrmError("revision_conflict", "原获客修订已变化，请重新读取");
  }
  private async previous(store: MysqlCrmAcquisition<Tx>, principal: CorePrincipal, operationId: string, fingerprint: string) {
    const original = await store.originalOperation(operationId); if (!original) return;
    if (original.actorId !== principal.subjectId || original.fingerprint !== fingerprint) throw new CrmError("operation_conflict", "原获客操作键已用于其他请求");
    await this.plan(store, original.result.planId, principal.subjectId); return original.result;
  }
  private async write(principal: CorePrincipal, action: CrmAcquisitionAction, operationId: string, fingerprint: string,
    work: (store: MysqlCrmAcquisition<Tx>, tx: Tx, proof: { delegationHash?: string; revalidate(): Promise<void> }) => Promise<CrmAcquisitionReceipt>) {
    const previous = await this.run(principal, "read", "original_receipt", store => this.previous(store, principal, operationId, fingerprint)); if (previous) return previous;
    return this.run(principal, action, "business", async (store, tx, proof) => {
      const original = await this.previous(store, principal, operationId, fingerprint); if (original) return original;
      const result = CrmAcquisitionReceiptSchema.parse(await work(store, tx, proof)); await store.saveOperation(principal.subjectId, fingerprint, result); return result;
    });
  }
  create(principal: CorePrincipal, input: unknown) {
    const command = CreateCrmAcquisitionPlanSchema.parse(input), fingerprint = requestFingerprint([principal.tenantId,principal.subjectId,"acquisition.create",command]);
    return this.write(principal,"manage",command.operationId,fingerprint,async (store,tx) => {
      const now = await databaseClock(tx); this.definition(command.definition, now);
      const value = CrmAcquisitionPlanSchema.parse({ id: this.id(), ownerId: principal.subjectId, revision: 1, state: "draft", draft: command.definition,
        draftHash: requestFingerprint(command.definition), publication: null, candidateCount: 0, reportCount: 0, createdAt: now.toISOString(), updatedAt: now.toISOString() });
      await store.insertPlan(value); await store.version("plan",value,"created",principal.subjectId,now);
      return { operationId: command.operationId, planId: value.id, candidateId: null, revision: value.revision, action: "created" };
    });
  }
  save(principal: CorePrincipal, planId: string, input: unknown) {
    CrmIdSchema.parse(planId); const command = SaveCrmAcquisitionPlanSchema.parse(input), fingerprint = requestFingerprint([principal.tenantId,principal.subjectId,"acquisition.save",planId,command]);
    return this.write(principal,"manage",command.operationId,fingerprint,async (store,tx) => {
      const current = await this.plan(store,planId,principal.subjectId), now = await databaseClock(tx); this.revision(current,command.expectedRevision);
      if (!["draft","paused"].includes(current.state)) throw new CrmError("state_conflict", "已发布获客范围须先暂停，不能修改历史版本");
      this.definition(command.definition,now,current);
      const value = CrmAcquisitionPlanSchema.parse({ ...current, revision: current.revision + 1, draft: command.definition, draftHash: requestFingerprint(command.definition), updatedAt: now.toISOString() });
      await store.updatePlan(current,value); await store.version("plan",value,"saved",principal.subjectId,now,command.reason);
      return { operationId: command.operationId, planId, candidateId: null, revision: value.revision, action: "saved" };
    });
  }
  publish(principal: CorePrincipal, planId: string, input: unknown) {
    CrmIdSchema.parse(planId); const command = PublishCrmAcquisitionPlanSchema.parse(input), fingerprint = requestFingerprint([principal.tenantId,principal.subjectId,"acquisition.publish",planId,command]);
    return this.write(principal,"publish",command.operationId,fingerprint,async (store,tx,proof) => {
      const current = await this.plan(store,planId,principal.subjectId), now = await databaseClock(tx); this.revision(current,command.expectedRevision);
      if (!this.configured() || !proof.delegationHash || !["draft","paused"].includes(current.state) || current.draftHash !== command.draftHash
        || current.publication && current.publication.version >= Number.MAX_SAFE_INTEGER) throw new CrmError("state_conflict", "当前来源、草稿或发布范围不可用");
      this.definition(current.draft,now,current);
      if (current.candidateCount >= current.draft.candidateLimit || current.reportCount >= current.draft.reportLimit)
        throw new CrmError("state_conflict", "原累计获客额度已用完，须明确修订上限而不能重置计数");
      const publication = CrmAcquisitionPublicationSchema.parse({ planId, version: (current.publication?.version ?? 0) + 1, definition: current.draft,
        definitionHash: current.draftHash, delegationHash: proof.delegationHash, at: now.toISOString(), publishedBy: principal.subjectId });
      const value = CrmAcquisitionPlanSchema.parse({ ...current, revision: current.revision + 1, state: "published", publication, updatedAt: now.toISOString() });
      await store.insertPublication(publication); await store.updatePlan(current,value); await store.version("plan",value,"published",principal.subjectId,now,command.reason);
      return { operationId: command.operationId, planId, candidateId: null, revision: value.revision, action: "published" };
    });
  }
  control(principal: CorePrincipal, planId: string, input: unknown) {
    CrmIdSchema.parse(planId); const command = ControlCrmAcquisitionPlanSchema.parse(input), fingerprint = requestFingerprint([principal.tenantId,principal.subjectId,"acquisition.control",planId,command]);
    return this.write(principal,"control",command.operationId,fingerprint,async (store,tx) => {
      const current = await this.plan(store,planId,principal.subjectId), now = await databaseClock(tx); this.revision(current,command.expectedRevision);
      if (command.action === "pause" && !["published","running"].includes(current.state)
        || command.action === "complete" && !["published","running","paused"].includes(current.state)
        || command.action === "archive" && !["draft","completed"].includes(current.state)) throw new CrmError("state_conflict", "当前获客状态不接受本次控制");
      const state = ({ pause: "paused", complete: "completed", archive: "archived" } as const)[command.action];
      const value = CrmAcquisitionPlanSchema.parse({ ...current,revision:current.revision+1,state,updatedAt:now.toISOString() });
      await store.updatePlan(current,value); await store.version("plan",value,state,principal.subjectId,now,command.reason);
      return { operationId:command.operationId,planId,candidateId:null,revision:value.revision,action:state };
    });
  }
  review(principal: CorePrincipal, planId: string, candidateId: string, input: unknown) {
    CrmIdSchema.parse(planId); CrmIdSchema.parse(candidateId);
    const command = ReviewCrmAcquisitionCandidateSchema.parse(input), fingerprint = requestFingerprint([principal.tenantId,principal.subjectId,"acquisition.review",planId,candidateId,command]);
    return this.write(principal,"review",command.operationId,fingerprint,async (store,tx) => {
      const plan = await this.plan(store,planId,principal.subjectId), current = await this.candidate(store,planId,candidateId,principal.subjectId);
      this.revision(current,command.expectedRevision);
      if (plan.state === "archived") throw new CrmError("state_conflict", "归档计划的原候选只读");
      const now = await databaseClock(tx), value = CrmAcquisitionCandidateSchema.parse({ ...current, revision: current.revision + 1,
        state: command.action === "exclude" ? "excluded" : "requires_review", review: { action: command.action, reason: command.reason, actorId: principal.subjectId, at: now.toISOString() }, updatedAt: now.toISOString() });
      await store.updateCandidate(current,value); await store.version("candidate",value,command.action,principal.subjectId,now,command.reason);
      return { operationId:command.operationId,planId,candidateId,revision:value.revision,action:command.action === "exclude" ? "excluded" : "held" };
    });
  }
  receipt(principal: CorePrincipal, operationId: string) {
    CrmIdSchema.parse(operationId); return this.run(principal,"read","original_receipt",async store => {
      const original = await store.originalOperation(operationId);
      if (!original || original.actorId !== principal.subjectId) return CrmAcquisitionReceiptLookupSchema.parse({ status:"unavailable" });
      await this.plan(store,original.result.planId,principal.subjectId); return CrmAcquisitionReceiptLookupSchema.parse({ status:"recorded",receipt:original.result });
    });
  }
  private async receive(tx: Tx, principal: ServicePrincipal, report: CrmAcquisitionReportInput): Promise<CrmAcquisitionIngressReceipt> {
    return this.input.authorization.member(tx,principal.tenantId,principal.ownerUserId,"receive","original_receipt",async () => {
      await this.lock(tx,principal.tenantId); const store = this.store(tx,principal.tenantId);
      const original = await store.originalReport(principal.serviceId,report.sourceEventId);
      if (original) {
        if (original.source.ownerUserId !== principal.ownerUserId || original.input.planId !== report.planId
          || crmAcquisitionReportFingerprint(principal.tenantId,principal.serviceId,original.input) !== crmAcquisitionReportFingerprint(principal.tenantId,principal.serviceId,report))
          throw new CrmError("operation_conflict", "原来源事件已有其他输入或计划，不能重复造候选");
        return original.receipt;
      }
      return this.input.authorization.member(tx,principal.tenantId,principal.ownerUserId,"receive","business",async proof => {
        if (!this.configured()) throw new CrmError("denied", "当前被动来源已停用");
        await this.input.authorization.requireNewBusiness(tx,principal.tenantId);
        const current = await this.plan(store,report.planId,principal.ownerUserId), publication = current.publication, now = await databaseClock(tx);
        if (!publication || !["published","running"].includes(current.state) || publication.version !== report.publishedVersion
          || publication.delegationHash !== proof.delegationHash || Date.parse(publication.definition.expiresAt) <= now.getTime()
          || current.reportCount >= publication.definition.reportLimit || current.revision >= Number.MAX_SAFE_INTEGER)
          throw new CrmError("state_conflict", "原获客版本、委托、期限或额度已停止，须明确重新发布未来接入");
        if (new Date(report.observedAt).toISOString() !== report.observedAt || Date.parse(report.observedAt) > now.getTime()
          || Date.parse(report.observedAt) < Date.parse(publication.at) || Object.values(report.fields).some(field => field
            && (new Date(field.obtainedAt).toISOString() !== field.obtainedAt || Date.parse(field.obtainedAt) > Date.parse(report.observedAt))))
          throw new CrmError("state_conflict", "来源取得时间不可核定，重新发布不补接过期积压");
        const reportId = `ar${crmAcquisitionEventKey(principal.tenantId,principal.serviceId,report.sourceEventId).slice(0,32)}`;
        const source = { kind:"service" as const, serviceId:principal.serviceId, ownerUserId:principal.ownerUserId, authentication:principal.authentication };
        const external = await store.external(principal.serviceId,report.externalId); let candidate: CrmAcquisitionCandidate | undefined;
        if (!external) {
          if (current.candidateCount >= publication.definition.candidateLimit) throw new CrmError("state_conflict", "原计划候选额度已用完");
          const assessment = assessCrmAcquisitionCandidate(publication.definition,report.fields);
          candidate = CrmAcquisitionCandidateSchema.parse({ id:`ac${crmAcquisitionExternalKey(principal.tenantId,principal.serviceId,report.externalId).slice(0,32)}`,
            planId:current.id,publishedVersion:publication.version,ownerId:principal.ownerUserId,revision:1,state:assessment.match === "excluded" ? "excluded" : "needs_verification",
            externalId:report.externalId,source,initialReportId:reportId,latestReportId:reportId,initialFields:report.fields,assessment,reportCount:1,review:null,
            createdAt:now.toISOString(),updatedAt:now.toISOString() });
          await store.insertCandidate(candidate);
        } else if (external.ownerId === principal.ownerUserId && external.planId === current.id) {
          const previous = await this.candidate(store,current.id,external.id,principal.ownerUserId);
          if (previous.reportCount >= 100 || previous.revision >= Number.MAX_SAFE_INTEGER) throw new CrmError("state_conflict", "该来源候选的原报告容量或修订已达上限");
          const assessment = assessCrmAcquisitionCandidate(publication.definition,report.fields);
          candidate = CrmAcquisitionCandidateSchema.parse({ ...previous,revision:previous.revision+1,latestReportId:reportId,assessment,
            state:previous.review ? previous.state : assessment.match === "excluded" ? "excluded" : "needs_verification",reportCount:previous.reportCount+1,updatedAt:now.toISOString() });
          await store.updateCandidate(previous,candidate);
        }
        // 其他计划的同源外部ID只返回处理结果，不释放该候选标识、归属或字段，也不自动合并。
        const receipt = CrmAcquisitionIngressReceiptSchema.parse({ reportId,planId:current.id,status:candidate ? "candidate_recorded" : "duplicate_source",
          candidateId:candidate?.id ?? null,candidateRevision:candidate?.revision ?? null });
        await store.insertReport(CrmAcquisitionReportSchema.parse({ id:reportId,source,input:report,recordedAt:now.toISOString(),receipt }));
        if (candidate) await store.version("candidate",candidate,external ? "source_reported" : "discovered",null,now);
        const candidateCount = current.candidateCount + (external ? 0 : 1), reportCount = current.reportCount + 1;
        const next = CrmAcquisitionPlanSchema.parse({ ...current,revision:current.revision+1,candidateCount,reportCount,
          state:candidateCount >= publication.definition.candidateLimit || reportCount >= publication.definition.reportLimit ? "completed" : "running",updatedAt:now.toISOString() });
        await store.updatePlan(current,next); await store.version("plan",next,"source_received",null,now);
        await serviceAudit(tx,principal.tenantId,null,"crm.acquisition.source-received",principal.serviceId,
          { planId:current.id,reportId,candidateId:receipt.candidateId,ownerUserId:principal.ownerUserId,publishedVersion:publication.version,
            fingerprint:crmAcquisitionReportFingerprint(principal.tenantId,principal.serviceId,report),status:receipt.status });
        const latest = await this.plan(store,current.id,principal.ownerUserId);
        if (!this.configured() || requestFingerprint(latest) !== requestFingerprint(next)
          || Date.parse(publication.definition.expiresAt) <= (await databaseClock(tx)).getTime()) throw new CrmError("denied", "来源提交前的计划或期限已变化");
        await proof.revalidate(); return receipt;
      });
    });
  }
}
