/** 已发布模板的有限持续消费：原委托、原意图和原派发围栏共账；不创建通用Runtime或制造后台会话。 */
import { randomUUID } from "node:crypto";
import { ForbiddenException, ServiceUnavailableException } from "@nestjs/common";
import type { CorePrincipal } from "@rental-os/core-contracts";
import type { CoreHostSqlClient } from "@rental-os/core-host/mysql";
import type { PlatformCoreAccess, PlatformCoreTransaction, PlatformCoreBusinessAudit } from "@rental-os/platform-core-host";
import type { PlatformPrincipalAuthority } from "@rental-os/platform-server/principal";
import type { AutomationIdentityReader } from "@rental-os/platform-server/automation";
import { requestFingerprint } from "@rental-os/platform-contracts/request-fingerprint";
import { CRM_CORE_ID, CrmError, CrmIdSchema } from "./contracts";
import { MysqlCrmRepository } from "./mysql";
import { lockCrmServiceMember } from "./collaboration-services";
import { MysqlCrmOutreachStore } from "./outreach-mysql";
import { createCrmOutreachAuthority } from "./outreach-platform";
import { createCrmOutreachRunAuthority } from "./outreach-run-platform";
import { createMysqlCrmOutreachTemplates } from "./outreach-template-mysql";
import { CrmOutreachTemplateService } from "./outreach-template-service";
import { createMysqlCrmOutreachDelivery } from "./outreach-delivery-mysql";
import { CrmOutreachDeliveryService, crmOutreachQuietTime, type CrmOutreachChannel } from "./outreach-delivery-service";
import { CrmOutreachRelationSchema } from "./outreach-contracts";
import { CrmOutreachControlsSchema, CrmOutreachDeliverySchema, type DispatchCrmOutreachSchema } from "./outreach-delivery-contracts";
import { MysqlCrmOutreachRuns, claimCrmOutreachRun, type CrmOutreachRunClaim, type CrmOutreachRunAudit } from "./outreach-run-mysql";
import { ScheduleCrmOutreachSchema, ControlCrmOutreachRunSchema, CrmOutreachRunSchema, CrmOutreachRunViewSchema, CrmOutreachRunPageSchema,
  CrmOutreachRunQuerySchema, CrmOutreachRunReceiptSchema, CrmOutreachRunReceiptLookupSchema, CrmOutreachRunStepSchema,
  type CrmOutreachRun, type CrmOutreachRunStep, type CrmOutreachRunReceipt, type CrmOutreachRunNoticeSchema } from "./outreach-run-contracts";
import type { z } from "zod";
type Scope = { customerId: string; contactId?: string };
type Notice = z.infer<typeof CrmOutreachRunNoticeSchema>;
const sameScope = (left: Scope, right: Scope) => left.customerId === right.customerId && left.contactId === right.contactId;
const json = (value: unknown) => typeof value === "string" ? JSON.parse(value) : value;
export const crmOutreachRunOperationId = (tenantId: string, runId: string, sequence: number, action: "prepare" | "dispatch") =>
  `or${requestFingerprint([tenantId,"crm.outreach.run",runId,sequence,action]).slice(0,32)}`;

export class CrmOutreachRunService<Tx extends PlatformCoreTransaction> {
  private readonly authority;
  private readonly humanOutreach;
  constructor(private readonly input: { database: CoreHostSqlClient<Tx>; users: AutomationIdentityReader<Tx>; principals: PlatformPrincipalAuthority<Tx>;
    access: PlatformCoreAccess<Tx>; audit: PlatformCoreBusinessAudit<Tx>; channel?: CrmOutreachChannel<Tx>;
    workerState?: () => "disabled" | "stopped" | "running" }, private readonly clock: () => Date = () => new Date()) {
    this.authority = createCrmOutreachRunAuthority(input); this.humanOutreach = createCrmOutreachAuthority(input);
  }
  private audit = (tx: Tx, value: CrmOutreachRunAudit) => this.input.audit.recordCoreBusinessReceipt(tx,{tenantId:value.tenantId,userId:value.actorId,
    coreId:CRM_CORE_ID,targetType:"crm-outreach-run",targetId:value.runId,operationId:value.operationId,revision:value.revision,fingerprint:value.fingerprint,state:value.state});
  private store(tx: Tx, tenantId: string, worker = false) { return new MysqlCrmOutreachRuns(tx,tenantId,value=>this.audit(tx,value),worker?"outreach_worker":"operator"); }
  private sameTransaction(tx: Tx): CoreHostSqlClient<Tx> { return { $transaction: work=>work(tx) }; }
  private templates(tx: Tx, delegated = false) {
    return new CrmOutreachTemplateService(createMysqlCrmOutreachTemplates({ database:this.sameTransaction(tx),
      authorize:(delegated?this.authority.delegated:this.humanOutreach).authorizeTemplate,
      audit:(same,tenantId,{actorId,fingerprint,result})=>this.input.audit.recordCoreBusinessReceipt(same,{tenantId,userId:actorId,coreId:CRM_CORE_ID,
        targetType:"crm-outreach-template",targetId:result.authorizationId,operationId:result.operationId,revision:result.revision,fingerprint,state:result.action})
    }),this.clock);
  }
  private async context(tx: Tx, principal: CorePrincipal, scope: Scope) {
    const access=await this.humanOutreach.authorize(tx,{principal,scope,action:"read",purpose:"original_receipt"});
    await new MysqlCrmOutreachStore(tx,{principal,scope,action:"read",purpose:"original_receipt"},access,async()=>{throw Error("Read only");}).context();
    await access.revalidate();
  }
  private human<T>(principal: CorePrincipal, scope: Scope, action: "read" | "schedule" | "control" | "resume",
    work:(tx:Tx,store:MysqlCrmOutreachRuns<Tx>,lease:Awaited<ReturnType<typeof this.authority.human>>)=>Promise<T>) {
    CrmIdSchema.parse(scope.customerId);
    return this.input.database.$transaction(async tx=>{
      this.transactionTenants.set(tx,principal.tenantId);
      const lease=await this.authority.human(tx,principal,action,scope.contactId);
      await new MysqlCrmRepository(tx,principal.tenantId,async()=>{throw Error("Outreach cannot change settings");}).lockSettings();
      const result=await work(tx,this.store(tx,principal.tenantId),lease);await lease.revalidate();return result;
    },{isolationLevel:"ReadCommitted"});
  }
  private own(run:CrmOutreachRun|undefined,principal:CorePrincipal,scope:Scope):CrmOutreachRun {
    if(!run||run.ownerId!==principal.subjectId||!sameScope(run,scope)) throw new CrmError("not_found","原触达委托不在当前本人范围");return run;
  }
  private async original(store:MysqlCrmOutreachRuns<Tx>,principal:CorePrincipal,scope:Scope,operationId:string,fingerprint:string) {
    const value=await store.receipt(operationId);if(!value)return;
    if(value.actorId!==principal.subjectId||value.fingerprint!==fingerprint) throw new CrmError("operation_conflict","持续触达原键已用于其他请求");
    this.own((await store.read(value.result.runId))?.value,principal,scope);return value.result;
  }
  private async record(store:MysqlCrmOutreachRuns<Tx>,run:CrmOutreachRun,operationId:string,action:CrmOutreachRunReceipt["action"],fingerprint:string,reason:string) {
    const result=CrmOutreachRunReceiptSchema.parse({operationId,runId:run.id,revision:run.revision,action});
    await store.saveReceipt(run.ownerId,fingerprint,result,reason);return result;
  }
  async schedule(principal:CorePrincipal,customerId:string,authorizationId:string,input:unknown) {
    const command=ScheduleCrmOutreachSchema.parse(input),scope={customerId,contactId:command.contactId};CrmIdSchema.parse(authorizationId);
    const fingerprint=requestFingerprint([principal.tenantId,principal.subjectId,scope,"crm.outreach.schedule",authorizationId,command]);
    const original=await this.human(principal,scope,"schedule",async(tx,store)=>{await this.context(tx,principal,scope);
      return this.original(store,principal,scope,command.operationId,fingerprint);});
    if(original)return original;
    // 此处尚未保存委托；已核定的缺通道按明确拒绝返回，未知依赖故障仍保留原键核对。
    if(!this.input.channel||await this.input.channel.status(principal.tenantId)!=="configured") throw new CrmError("state_conflict","当前没有可用的实际触达通道，持续委托不可启动");
    return this.human(principal,scope,"schedule",async(tx,store,lease)=>{
      const previous=await this.original(store,principal,scope,command.operationId,fingerprint);if(previous)return previous;
      const detail=await this.templates(tx).read(principal,customerId,authorizationId,{contactId:command.contactId}),authorization=detail.authorization;
      if(detail.eligibility!=="eligible"||authorization.revision!==command.expectedAuthorizationRevision||authorization.definitionHash!==command.definitionHash
        ||!authorization.publication||command.occurrences>authorization.definition.totalIntentLimit-detail.consumedIntents)
        throw new CrmError("state_conflict","原模板、当前关系或剩余额度不允许该有限委托");
      this.future(command.firstAt,authorization.definition.expiresAt);
      if(Date.parse(command.firstAt)+(command.occurrences-1)*command.intervalHours*3600000>=Date.parse(authorization.definition.expiresAt))
        throw new CrmError("state_conflict","有限排期不能越过原授权有效期");
      const at=this.now().toISOString(),run=CrmOutreachRunSchema.parse({...scope,id:randomUUID(),ownerId:principal.subjectId,authorizationId,
        publishedRevision:authorization.publication.revision,definitionHash:authorization.definitionHash,mode:authorization.definition.mode,
        revision:1,state:"running",notice:"none",firstAt:command.firstAt,nextAt:command.firstAt,intervalHours:command.intervalHours,
        occurrences:command.occurrences,confirmed:0,expiresAt:authorization.definition.expiresAt,createdAt:at,updatedAt:at,delegationHash:lease.hash,reason:command.reason});
      await store.insert(run);return this.record(store,run,command.operationId,"scheduled",fingerprint,command.reason);
    });
  }
  query(principal:CorePrincipal,customerId:string,input:unknown) {
    const query=CrmOutreachRunQuerySchema.parse(input),scope={customerId,contactId:query.contactId};
    return this.human(principal,scope,"read",async(tx,store)=>{await this.context(tx,principal,scope);const values=await store.list(principal.subjectId,customerId,query);
      const rows=await Promise.all(values.slice(0,query.limit).map(run=>this.view(tx,store,run))),last=rows.at(-1);
      return CrmOutreachRunPageSchema.parse({rows,next:values.length>query.limit&&last?{id:last.id,createdAt:last.createdAt}:null});});
  }
  read(principal:CorePrincipal,customerId:string,id:string,input:unknown) {
    const scope={customerId,...CrmOutreachRelationSchema.parse(input)};CrmIdSchema.parse(id);
    return this.human(principal,scope,"read",async(tx,store)=>{await this.context(tx,principal,scope);
      return this.view(tx,store,this.own((await store.read(id))?.value,principal,scope));});
  }
  control(principal:CorePrincipal,customerId:string,id:string,action:"pause"|"resume"|"stop"|"reconcile",input:unknown) {
    const command=ControlCrmOutreachRunSchema.parse(input),scope={customerId,contactId:command.contactId};CrmIdSchema.parse(id);
    if(!["pause","resume","stop","reconcile"].includes(action)||action!=="resume"&&command.firstAt) throw new CrmError("denied","持续触达动作或继续时间未登记");
    const fingerprint=requestFingerprint([principal.tenantId,principal.subjectId,scope,`crm.outreach.${action}`,id,command]);
    return this.human(principal,scope,action==="resume"?"resume":"control",async(tx,store,lease)=>{
      const original=await this.original(store,principal,scope,command.operationId,fingerprint);if(original)return original;
      const run=this.own((await store.read(id))?.value,principal,scope);
      if(run.revision!==command.expectedRevision) throw new CrmError("revision_conflict","原持续委托已变化，请重读");
      let change:Partial<CrmOutreachRun>;
      if(action==="resume") {
        if(run.state!=="paused"||run.confirmed>=run.occurrences||!command.firstAt) throw new CrmError("state_conflict","仅未结束、已暂停且明确给出新时间的委托可继续，unknown不能重派");
        const step=await store.step(run.id,run.confirmed+1);
        const detail=await this.templates(tx).read(principal,customerId,run.authorizationId,{contactId:scope.contactId});
        if(detail.eligibility!=="eligible"&&!(step&&detail.eligibility==="quota_exhausted")||detail.authorization.revision!==run.publishedRevision||detail.authorization.definitionHash!==run.definitionHash)
          throw new CrmError("state_conflict","原授权或关系已失效，不能续跑");
        this.future(command.firstAt,run.expiresAt);
        if(Date.parse(command.firstAt)+(run.occurrences-run.confirmed-1)*run.intervalHours*3600000>=Date.parse(run.expiresAt))
          throw new CrmError("state_conflict","新的剩余排期不能越过原授权期限");
        if(step) {
          const delivery=await this.delivery(tx,run,step);if(delivery) throw new CrmError("state_conflict","当前步骤已跨派发围栏，先核原结果");
          const access=await this.humanOutreach.authorize(tx,{principal,scope,action:"read",purpose:"original_receipt"});
          const intent=await new MysqlCrmOutreachStore(tx,{principal,scope,action:"read",purpose:"original_receipt"},access,async()=>{throw Error("Read only");}).intent(step.intentId);
          if(!intent||intent.state==="cancelled"||Date.parse(intent.snapshot.expiresAt)<=Date.parse(command.firstAt))
            throw new CrmError("state_conflict","原已准备内容已取消或过期，不能换键补发");
          await access.revalidate();
        }
        change={state:"running",notice:"none",nextAt:command.firstAt,delegationHash:lease.hash};
      } else if(action==="reconcile") {
        if(!["requires_review","paused"].includes(run.state)) throw new CrmError("state_conflict","仅原待核对或暂停委托可办理结果核定");
        const step=await store.step(run.id,run.confirmed+1),delivery=step&&await this.delivery(tx,run,step);
        if(!step||!delivery) throw new CrmError("state_conflict","没有可核对的原派发围栏");
        if(delivery.state==="accepted"||delivery.state==="not_accepted") {
          await store.saveStep({...step,finishedAt:delivery.finishedAt,outcome:delivery.state});
          const confirmed=run.confirmed+(delivery.state==="accepted"?1:0);
          change=delivery.state==="accepted"?{confirmed,state:confirmed===run.occurrences?"completed":"paused",notice:confirmed===run.occurrences?"none":"manually_paused",nextAt:null}
            :{state:"failed",notice:"not_accepted",nextAt:null};
        } else change={state:"requires_review",notice:"original_result_unknown",nextAt:null};
      } else {
        if(["completed","stopped","failed"].includes(run.state)) throw new CrmError("state_conflict","原委托已经终止");
        if(action==="pause"&&run.state==="requires_review") throw new CrmError("state_conflict","待核对不能通过暂停再继续变成可重派");
        change={state:action==="pause"?"paused":"stopped",notice:action==="pause"?"manually_paused":"manually_stopped",nextAt:null};
      }
      const next=this.changed(run,change);await store.update(run,next);
      await tx.$executeRaw`UPDATE crm_outreach_runs SET lease_token=NULL,lease_until=NULL WHERE tenant_id=${principal.tenantId} AND id=${run.id}`;
      return this.record(store,next,command.operationId,({pause:"paused",resume:"resumed",stop:"stopped",reconcile:"reconciled"} as const)[action],fingerprint,command.reason);
    });
  }
  receipt(principal:CorePrincipal,customerId:string,id:string,input:unknown) {
    const scope={customerId,...CrmOutreachRelationSchema.parse(input)};CrmIdSchema.parse(id);
    return this.human(principal,scope,"read",async(_tx,store)=>{const value=await store.receipt(id);
      if(!value||value.actorId!==principal.subjectId)return CrmOutreachRunReceiptLookupSchema.parse({status:"unavailable"});
      this.own((await store.read(value.result.runId))?.value,principal,scope);return CrmOutreachRunReceiptLookupSchema.parse({status:"recorded",receipt:value.result});});
  }
  private async view(tx:Tx,store:MysqlCrmOutreachRuns<Tx>,run:CrmOutreachRun) {
    const {delegationHash: _private,...value}=run,step=await store.step(run.id,Math.min(run.confirmed+1,run.occurrences));
    const [intent]=step?await tx.$queryRaw<Array<{state:"pending_approval"|"approved"|"cancelled"}>>`SELECT state FROM crm_outreach_intents WHERE tenant_id=${store.tenantId} AND id=${step.intentId}`:[];
    const delivery=step&&await this.delivery(tx,run,step);
    return CrmOutreachRunViewSchema.parse({...value,...(step?{currentIntentId:step.intentId}:{}),...(intent?{currentIntentState:intent.state}:{}),
      ...(delivery?{currentDeliveryState:delivery.state}:{}),worker:this.input.workerState?.()??"disabled"});
  }
  private async delivery(tx:Tx,run:CrmOutreachRun,step:CrmOutreachRunStep) {
    const [row]=await tx.$queryRaw<Array<{value:unknown}>>`SELECT value FROM crm_outreach_deliveries WHERE tenant_id=${this.currentTenant(tx,run)} AND intent_id=${step.intentId} FOR UPDATE`;
    if(!row)return;const value=CrmOutreachDeliverySchema.parse(json(row.value));
    if(value.intentId!==step.intentId||value.ownerId!==run.ownerId||!sameScope(value,run)||value.contentHash!==step.contentHash
      ||value.dispatchKey!==requestFingerprint([value.tenantId,"crm.outreach",value.intentId])) throw new CrmError("state_conflict","原步骤运输结果关联无法核定");
    return value;
  }
  private readonly transactionTenants=new WeakMap<Tx,string>();
  private currentTenant(tx:Tx,_run:CrmOutreachRun) { const tenantId=this.transactionTenants.get(tx);if(!tenantId) throw new CrmError("denied","原触达事务缺少可信租户范围");return tenantId; }
  private async withClaim<T>(claim:CrmOutreachRunClaim,work:(tx:Tx,run:CrmOutreachRun,actor:CorePrincipal)=>Promise<T>) {
    if(this.input.workerState&&this.input.workerState()!=="running")throw new CrmError("state_conflict","当前触达消费已停止，不能开始新派发");
    return this.input.database.$transaction(async tx=>{
      this.transactionTenants.set(tx,claim.tenantId);
      // 与人类入口保持Tenant/成员→CRM设置→委托的锁序；元数据领取不先持委托锁等待身份锁。
      await lockCrmServiceMember(tx,this.input.users,{tenantId:claim.tenantId,userId:claim.ownerId});
      await new MysqlCrmRepository(tx,claim.tenantId,async()=>{throw Error("Outreach cannot change settings");}).lockSettings();
      const row=await this.store(tx,claim.tenantId,true).read(claim.id);
      if(!row||row.leaseToken!==claim.token||!row.leaseUntil||row.leaseUntil.getTime()<=this.now().getTime()||!["running","waiting_approval"].includes(row.value.state))
        throw new CrmError("state_conflict","原持续触达租约或停止状态已变化");
      if(row.value.ownerId!==claim.ownerId)throw new CrmError("denied","原持续触达委托负责人不一致");
      return this.authority.withDelegate(tx,claim.tenantId,row.value,async actor=>{
        await new MysqlCrmRepository(tx,claim.tenantId,async()=>{throw Error("Outreach cannot change settings");}).lockSettings();
        const result=await work(tx,row.value,actor);
        if(this.input.workerState&&this.input.workerState()!=="running")throw new CrmError("state_conflict","触达消费停止发生在本次围栏提交前");
        return result;
      });
    },{isolationLevel:"ReadCommitted"});
  }
  async advanceOnce() {
    if(this.input.workerState&&this.input.workerState()!=="running")return false;
    const claim=await this.input.database.$transaction(tx=>claimCrmOutreachRun(tx,this.now(),randomUUID()),{isolationLevel:"ReadCommitted"});
    if(!claim)return false;
    try {
      const ready=await this.withClaim(claim,async(tx,run,actor)=>{
        const store=this.store(tx,claim.tenantId,true),now=this.now();
        if(Date.parse(run.expiresAt)<=now.getTime()) {await store.update(run,this.changed(run,{state:"stopped",notice:"expired",nextAt:null}));return;}
        const [interaction]=await tx.$queryRaw<Array<{id:string}>>`SELECT id FROM crm_manual_activities WHERE tenant_id=${claim.tenantId}
          AND object_type='customer' AND object_id=${run.customerId} AND revoked=FALSE
          AND JSON_UNQUOTE(JSON_EXTRACT(value,'$.recordedAt'))>${run.createdAt} LIMIT 1`;
        if(interaction){await store.update(run,this.changed(run,{state:"stopped",notice:"interaction_recorded",nextAt:null}));return;}
        let step=await store.step(run.id,run.confirmed+1);
        if(step&&await this.delivery(tx,run,step)) return {settle:true as const};
        const detail=await this.templates(tx,true).read(actor,run.customerId,run.authorizationId,{contactId:run.contactId});
        if(detail.authorization.revision!==run.publishedRevision||detail.authorization.definitionHash!==run.definitionHash
          ||detail.eligibility!=="eligible"&&!(step&&detail.eligibility==="quota_exhausted")) {
          await store.update(run,this.changed(run,{state:"stopped",notice:detail.eligibility==="expired"?"expired":"authorization_changed",nextAt:null}));return;
        }
        if(!step) {
          const operationId=crmOutreachRunOperationId(claim.tenantId,run.id,run.confirmed+1,"prepare");
          const receipt=await this.templates(tx,true).prepare(actor,run.customerId,run.authorizationId,{operationId,contactId:run.contactId,
            expectedRevision:run.publishedRevision,definitionHash:run.definitionHash});
          if(!receipt.intentId)throw new CrmError("state_conflict","原持续准备缺少意图收据");
          const access=await this.authority.delegated.authorize(tx,{principal:actor,scope:run,action:"read",purpose:"original_receipt"});
          const intent=await new MysqlCrmOutreachStore(tx,{principal:actor,scope:run,action:"read",purpose:"original_receipt"},access,async()=>{throw Error("Read only");}).intent(receipt.intentId);
          if(!intent)throw new CrmError("state_conflict","原持续意图不可核定");
          step=CrmOutreachRunStepSchema.parse({runId:run.id,sequence:run.confirmed+1,prepareOperationId:operationId,
            dispatchOperationId:crmOutreachRunOperationId(claim.tenantId,run.id,run.confirmed+1,"dispatch"),intentId:intent.id,contentHash:intent.contentHash,
            preparedAt:intent.createdAt,finishedAt:null,outcome:null});await store.saveStep(step);await access.revalidate();
        }
        const access=await this.authority.delegated.authorize(tx,{principal:actor,scope:run,action:"read",purpose:"original_receipt"});
        const intent=await new MysqlCrmOutreachStore(tx,{principal:actor,scope:run,action:"read",purpose:"original_receipt"},access,async()=>{throw Error("Read only");}).intent(step.intentId);
        if(!intent||intent.state==="cancelled"||Date.parse(intent.snapshot.expiresAt)<=now.getTime()) {
          await store.update(run,this.changed(run,{state:"stopped",notice:"eligibility_changed",nextAt:null}));return;
        }
        if(intent.state==="pending_approval") {await store.update(run,this.changed(run,{state:"waiting_approval",notice:"awaiting_approval",nextAt:new Date(now.getTime()+60_000).toISOString()}));return;}
        const delivery=createMysqlCrmOutreachDelivery({database:this.sameTransaction(tx),authorize:this.authority.delegated.authorizeDelivery,audit:async()=>{throw Error("Read only");}});
        const controls=await delivery.run({principal:actor,scope:run,action:"delivery_read",purpose:"original_receipt"},async store=>({value:await store.controls(),timeZone:await store.timeZone()}));
        if(controls.value.settings.paused) {await store.update(run,this.changed(run,{state:"paused",notice:"tenant_paused",nextAt:null}));return;}
        if(crmOutreachQuietTime(now,controls.timeZone,controls.value.settings.quietHours)) {
          await store.update(run,this.changed(run,{state:"running",notice:"quiet_or_limited",nextAt:new Date(now.getTime()+300_000).toISOString()}));return;
        }
        await access.revalidate();
        return {step,run,command:{operationId:step.dispatchOperationId,contactId:run.contactId,expectedRevision:intent.revision,contentHash:intent.contentHash,
          expectedControlsRevision:controls.value.revision,reason:"按本人原有限触达委托派发"} satisfies z.infer<typeof DispatchCrmOutreachSchema>};
      });
      if(ready&&"settle" in ready) await this.settle(claim);
      else if(ready) {
        const underlying=createMysqlCrmOutreachDelivery({database:this.input.database,authorize:this.authority.delegated.authorizeDelivery,audit:this.deliveryAudit});
        const delegated=createMysqlCrmOutreachDelivery({database:{$transaction:work=>this.withClaim(claim,(tx,_run,actor)=>{
          this.activeActor.set(tx,actor);return work(tx).finally(()=>this.activeActor.delete(tx));})},
          authorize:async(tx,request)=>{
            const actor=this.activeActor.get(tx);if(!actor||request.principal!==dispatchActor||!request.scope||!sameScope(request.scope,ready.run)
              ||!["send","delivery_read"].includes(request.action)) throw new CrmError("denied","原委托只能派发本步骤");
            return this.authority.delegated.authorizeDelivery(tx,{...request,principal:actor});
          },audit:this.deliveryAudit});
        const dispatchActor:CorePrincipal={tenantId:claim.tenantId,subjectId:ready.run.ownerId,audience:"operator"};
        await new CrmOutreachDeliveryService({...delegated,complete:underlying.complete},this.input.channel,this.clock)
          .dispatch(dispatchActor,ready.run.customerId,ready.step.intentId,ready.command);
        await this.settle(claim);
      }
    } catch(error) {
      if(error instanceof ServiceUnavailableException) await this.defer(claim,"channel_unavailable");
      else if(error instanceof ForbiddenException||error instanceof CrmError&&["denied","not_found"].includes(error.code)) await this.finish(claim,"delegation_changed");
      else if(error instanceof CrmError&&error.code==="state_conflict") {
        // 先核已存在围栏。即使COMMIT失应答，时钟/租约和异常本身都不能授权第二次运输。
        if(!await this.settle(claim)) await this.defer(claim,"quiet_or_limited");
      } else {await this.settle(claim);throw error;}
    } finally {await this.input.database.$transaction(tx=>this.store(tx,claim.tenantId,true).release(claim),{isolationLevel:"ReadCommitted"});}
    return true;
  }
  private readonly activeActor=new WeakMap<Tx,CorePrincipal>();
  private deliveryAudit = (tx:Tx,tenantId:string,value:{actorId:string;targetId:string;operationId:string;revision:number;fingerprint:string;state:string})=>
    this.input.audit.recordCoreBusinessReceipt(tx,{tenantId,userId:value.actorId,coreId:CRM_CORE_ID,targetType:"crm-outreach-delivery",targetId:value.targetId,
      operationId:value.operationId,revision:value.revision,fingerprint:requestFingerprint([value.fingerprint,"outreach_worker"]),state:value.state});
  private async settle(claim:CrmOutreachRunClaim) {
    return this.input.database.$transaction(async tx=>{
      this.transactionTenants.set(tx,claim.tenantId);const store=this.store(tx,claim.tenantId,true),row=await store.read(claim.id);
      if(!row)return false;const run=row.value,step=await store.step(run.id,run.confirmed+1),delivery=step&&await this.delivery(tx,run,step);
      if(!step||!delivery)return false;
      if(delivery.state==="accepted"||delivery.state==="not_accepted") await store.saveStep({...step,finishedAt:delivery.finishedAt,outcome:delivery.state});
      if(row.leaseToken!==claim.token||!["running","waiting_approval"].includes(run.state)) {
        // 停止只禁止后继，不抹除运输已经受理的事实。租约已易主时也不能借结果核对续跑。
        if(delivery.state==="accepted") {
          const confirmed=run.confirmed+1,terminal=["stopped","failed","completed"].includes(run.state);
          await store.update(run,this.changed(run,{confirmed,nextAt:null,
            state:terminal?run.state:confirmed===run.occurrences?"completed":"paused",
            notice:terminal?run.notice:confirmed===run.occurrences?"none":"manually_paused"}));
        }
        return true;
      }
      const confirmed=run.confirmed+(delivery.state==="accepted"?1:0);
      const nextAt=delivery.state==="accepted"&&confirmed<run.occurrences?new Date(this.now().getTime()+run.intervalHours*3600000).toISOString():null;
      const change:Partial<CrmOutreachRun>=delivery.state==="accepted"?{confirmed,state:confirmed===run.occurrences?"completed":"running",notice:"none",nextAt}
        :delivery.state==="not_accepted"?{state:"failed",notice:"not_accepted",nextAt:null}:{state:"requires_review",notice:"original_result_unknown",nextAt:null};
      if(nextAt&&Date.parse(nextAt)>=Date.parse(run.expiresAt))Object.assign(change,{state:"stopped",notice:"expired",nextAt:null});
      await store.update(run,this.changed(run,change));return true;
    },{isolationLevel:"ReadCommitted"});
  }
  private async finish(claim:CrmOutreachRunClaim,notice:Notice) {
    await this.settle(claim);
    await this.progress(claim,{state:"stopped",notice,nextAt:null});
  }
  private defer(claim:CrmOutreachRunClaim,notice:Notice) {return this.progress(claim,{notice,nextAt:new Date(this.now().getTime()+300_000).toISOString()});}
  private progress(claim:CrmOutreachRunClaim,change:Partial<CrmOutreachRun>) {
    return this.input.database.$transaction(async tx=>{const store=this.store(tx,claim.tenantId,true),row=await store.read(claim.id);
      if(row?.leaseToken===claim.token&&["running","waiting_approval"].includes(row.value.state))await store.update(row.value,this.changed(row.value,change));
    },{isolationLevel:"ReadCommitted"});
  }
  private changed(run:CrmOutreachRun,changes:Partial<CrmOutreachRun>) {
    if(run.revision===Number.MAX_SAFE_INTEGER)throw new CrmError("revision_conflict","持续触达修订已达上限");
    return CrmOutreachRunSchema.parse({...run,...changes,revision:run.revision+1,updatedAt:this.now().toISOString()});
  }
  private now() {const value=this.clock();if(!Number.isFinite(value.getTime()))throw new CrmError("state_conflict","持续触达时钟不可核定");return value;}
  private future(at:string,expiresAt:string) {if(Date.parse(at)<this.now().getTime()||Date.parse(at)>=Date.parse(expiresAt))
    throw new CrmError("state_conflict","新排期须从当前时刻开始且在原授权期限内，不能补发过期积压");}
}
