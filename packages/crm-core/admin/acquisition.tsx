/** 获客业务正文沿底座表单/列表/动作生命周期；来源候选不是正式线索，浏览器只保留原操作编号。 */
import { useEffect, useLayoutEffect, useRef, useState, type ComponentType } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { resolveCorePageLocation, type CoreAdminContribution } from "@rental-os/core-contracts";
import { CorePage, UnsavedChangesGuard, useCoreForm, useCorePageHost, useCoreRequest, useLocale } from "@rental-os/platform-admin/core";
import { useAdminSession } from "@rental-os/platform-admin/runtime";
import { readSettingsReference, retainSettingsReference, clearSettingsReference } from "@rental-os/platform-admin/forms";
import { ActionButton, Alert, Button, Checkbox, ConfirmAction, DataTableText, Form, FormSection, Input, ListFilterBar, ListFilterItem,
  ListSection, QueryState, RecordDetailLayout, RecordDetailStack, RecordFacts, SaveButton, Select, Table } from "@rental-os/platform-admin/ui";
import { CRM_CORE_ID, CrmIdSchema, CrmAcquisitionDefinitionSchema, CrmAcquisitionPlanPageSchema, CrmAcquisitionPlanDetailSchema,
  CrmAcquisitionPublicationPageSchema, CrmAcquisitionCandidatePageSchema, CrmAcquisitionCandidateSchema, CrmAcquisitionReportPageSchema,
  CrmAcquisitionReceiptSchema, CrmAcquisitionReceiptLookupSchema, CreateCrmAcquisitionPlanSchema, SaveCrmAcquisitionPlanSchema,
  PublishCrmAcquisitionPlanSchema, ControlCrmAcquisitionPlanSchema, ReviewCrmAcquisitionCandidateSchema,
  VerifyCrmAcquisitionCandidateSchema, CrmAcquisitionReportSchema, CrmAcquisitionVerifiedFieldsSchema, CrmAcquisitionDuplicatePageSchema,
  ScoreCrmAcquisitionCandidateSchema, CRM_ACQUISITION_SCORE_CRITERIA, type CrmAcquisitionScoring,
  CRM_ACQUISITION_VALUE_FIELDS, type CrmAcquisitionVerifiedFields, type CrmDuplicateCursorSchema,
  type CrmAcquisitionDefinition, type CrmAcquisitionPlan, type CrmAcquisitionCandidate, type CrmAcquisitionReceipt,
  type CrmAcquisitionPlanQuerySchema, type CrmAcquisitionCandidateQuerySchema, type CrmAcquisitionReportQuerySchema,
  type CrmAcquisitionFields } from "@rental-os/crm-core/contracts";
import type { z } from "zod";

const read = [{ resource:"acquisition",action:"read" }];
type Reference = { operationId:string };
const reference = (value:unknown):Reference|null => {
  if (!value || typeof value!=="object" || Object.keys(value).length!==1 || !("operationId" in value)) return null;
  const parsed=CrmIdSchema.safeParse(value.operationId);return parsed.success?{operationId:parsed.data}:null;
};
const storage=()=>{try{return window.localStorage;}catch{return undefined;}};
function useAcquisitionOperation(planId?:string,candidateId?:string) {
  const host=useCorePageHost(),session=useAdminSession(),{request,queryKey}=useCoreRequest(),client=useQueryClient(),{locale}=useLocale();
  const text=(zh:string,en:string)=>locale==="en-US"?en:zh;
  const key=JSON.stringify(["core-operation",session.tenant?.tenantId,session.user?.id,CRM_CORE_ID,"acquisition",planId??"new",candidateId??null]);
  const readJournal=()=>readSettingsReference(storage(),key,reference),[journal,setJournal]=useState(readJournal);
  const [busy,setBusy]=useState(false),[failed,setFailed]=useState(false),[denied,setDenied]=useState(false),[confirmed,setConfirmed]=useState<CrmAcquisitionReceipt>();
  const active=useRef(false);useLayoutEffect(()=>{active.current=true;return()=>{active.current=false;};},[]);
  useEffect(()=>{const change=(event:StorageEvent)=>{if(event.key===null||event.key===key)setJournal(readJournal());};
    window.addEventListener("storage",change);return()=>window.removeEventListener("storage",change);},[key]);
  const can=(action:string)=>session.user?.permissions?.includes(`crm:acquisition:${action}`)===true&&host.canAccess(CRM_CORE_ID,[{resource:"acquisition",action}]);
  const current=Boolean(session.user?.id)&&can("read")&&!denied;
  const locked=busy||Boolean(journal.pending||journal.blocked||confirmed),enabled=current&&!locked;
  const run=async<T,>(work:()=>Promise<T>)=>{
    if(!navigator.locks)throw Error(text("当前浏览器不支持安全提交","Safe submission is unavailable"));
    setBusy(true);setFailed(false);
    try{return await navigator.locks.request(key,{ifAvailable:true},async lock=>{if(!lock||!active.current)throw Error("CRM acquisition submission unavailable");return work();});}
    catch(error){if(active.current)setFailed(true);throw error;}finally{if(active.current)setBusy(false);}
  };
  const confirm=async(original:Reference,result:CrmAcquisitionReceipt)=>{
    if(result.operationId!==original.operationId||planId&&result.planId!==planId||candidateId&&result.candidateId!==candidateId)throw Error("CRM acquisition original receipt mismatch");
    if(!active.current)return;clearSettingsReference(storage(),key,original);setJournal(readJournal());setConfirmed(result);
    await client.invalidateQueries({queryKey,refetchType:"none"});
  };
  const dispatch=(path:string,build:()=>{operationId:string},action:CrmAcquisitionReceipt["action"])=>run(async()=>{
    const old=readJournal();if(!current||locked||old.pending||old.blocked)throw Error("CRM acquisition needs current authority and original reconciliation");
    const command=build(),original={operationId:command.operationId};retainSettingsReference(storage(),key,original);const saved=readJournal();setJournal(saved);
    if(saved.blocked||saved.pending?.operationId!==original.operationId)throw Error("CRM acquisition journal unavailable");
    let result:CrmAcquisitionReceipt;
    try{result=CrmAcquisitionReceiptSchema.parse(await request(path,{method:"post",data:command,retryAuthentication:false}));}
    catch(error){const response=(error as {response?:{status?:number;data?:{code?:string}}})?.response;
      const code=response?.data?.code;
      // 仅明确未提交的事务拒绝释放原键；运输失败和原键冲突继续核对，不能替换意图。
      if(active.current&&(response?.status===400&&code==="input_invalid"||response?.status===403&&code==="denied"
        ||response?.status===404&&code==="not_found"||response?.status===409&&(code==="revision_conflict"||code==="state_conflict"))){
        clearSettingsReference(storage(),key,original);setJournal(readJournal());
        if(response?.status===403){setDenied(true);client.removeQueries({queryKey});}
      }throw error;
    }
    if(result.action!==action)throw Error("CRM acquisition original action mismatch");await confirm(original,result);return result;
  });
  const reconcile=()=>run(async()=>{const original=readJournal().pending;if(!original)throw Error("CRM acquisition original operation missing");
    const result=CrmAcquisitionReceiptLookupSchema.parse(await request(`/acquisition/operations/${encodeURIComponent(original.operationId)}`,{retryAuthentication:false}));
    if(result.status!=="recorded")throw Error(text("原结果仍待核对，请保留原编号","Keep the original ID while the result remains unresolved"));
    await confirm(original,result.receipt);return result.receipt;});
  const open=(pageId:string,params:Record<string,string>={})=>host.navigate(resolveCorePageLocation(host.pages,{coreId:CRM_CORE_ID,pageId,params}));
  return {host,session,request,queryKey,locale,text,can,current,locked,enabled,journal,busy,failed,confirmed,dispatch,reconcile,open,
    reset:()=>{if(journal.pending||journal.blocked||busy)throw Error("CRM acquisition original operation unresolved");setConfirmed(undefined);setFailed(false);}};
}
type Operation=ReturnType<typeof useAcquisitionOperation>;
function OperationNotice({operation:o}:{operation:Operation}) {
  return <>{!o.current&&<Alert type="warning" title={o.text("当前获客范围不可用","Acquisition scope unavailable")}/>}
    {o.journal.blocked&&<Alert type="error" title={o.text("原操作存储不可用，提交已暂停","Original operation storage unavailable")}/>}
    {o.journal.pending&&<Alert type="warning" title={o.text("获客操作结果待核对","Acquisition result needs reconciliation")} description={<RecordDetailStack>
      <span>{o.journal.pending.operationId}</span><ActionButton label={o.text("核对原操作","Read original operation")} disabled={o.busy} onAction={o.reconcile}/></RecordDetailStack>}/>}
    {o.failed&&<Alert type="warning" title={o.text("操作未确认，请检查输入、权限或原操作","Check input, authority or the original operation")}/>}
    {o.confirmed&&<Alert type="success" title={o.text("原获客操作已确认","Original acquisition operation confirmed")} description={<Button onClick={()=>o.open(o.confirmed!.candidateId?"acquisition-candidate-detail":"acquisition-plan-detail",
      {planId:o.confirmed!.planId,...(o.confirmed!.candidateId?{candidateId:o.confirmed!.candidateId}:{})})}>{o.text("查看原记录","View original record")}</Button>}/>}</>;
}
const states={draft:["草稿","Draft"],published:["已发布，等待来源","Published, waiting for source"],running:["正在接纳来源","Receiving source reports"],paused:["已暂停","Paused"],completed:["已完成接入","Intake completed"],archived:["已归档","Archived"]} as const;
const candidateStates={needs_verification:["待核实","Needs verification"],excluded:["已排除","Excluded"],requires_review:["待人工处理","Requires review"],verified:["已人工核定","Human verified"],ready:["评分达门槛，待接纳","Score qualified; admission pending"]} as const;
const planState=(o:Operation,value:keyof typeof states)=>o.text(states[value][0],states[value][1]);
const candidateState=(o:Operation,value:keyof typeof candidateStates)=>o.text(candidateStates[value][0],candidateStates[value][1]);
const time=(o:Operation,value:string)=>new Date(value).toLocaleString(o.locale,{hour12:false});
const base=(id:string)=>`/acquisition/plans/${encodeURIComponent(id)}`;
const localTime=(value:string)=>{const date=new Date(value);return new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,23);};
type ScoreCriterion=typeof CRM_ACQUISITION_SCORE_CRITERIA[number];
const scoreLabels:Record<ScoreCriterion,readonly [string,string]>={verified_identity:["已核定身份","Verified identity"],verified_need:["已核定需求","Verified need"],
  contact_point:["已核定联系方式","Verified contact point"],named_contact:["已核定联系人","Verified named contact"],industry_match:["行业符合画像","Industry matches profile"],
  region_match:["地区符合画像","Region matches profile"],size_match:["规模符合画像","Size matches profile"],need_match:["需求关键词命中","Need term matched"],role_match:["联系人职能命中","Contact role matched"]};
type Draft={name:string;target:CrmAcquisitionDefinition["target"];candidateLimit:string;reportLimit:string;expiresLocal:string;reason?:string;
  scoringEnabled:boolean;scoringWeights:Partial<Record<ScoreCriterion,string>>;scoringThreshold:string};
const draftOf=(value:CrmAcquisitionDefinition):Draft=>({name:value.name,target:value.target,candidateLimit:String(value.candidateLimit),reportLimit:String(value.reportLimit),expiresLocal:localTime(value.expiresAt),
  scoringEnabled:Boolean(value.scoring),scoringThreshold:value.scoring?String(value.scoring.threshold):"",scoringWeights:Object.fromEntries(value.scoring?.rules.map(rule=>[rule.criterion,String(rule.weight)])??[])});
const definitionOf=(value:Draft)=>CrmAcquisitionDefinitionSchema.parse({name:value.name,source:"service_api",target:value.target,
  candidateLimit:Number(value.candidateLimit),reportLimit:Number(value.reportLimit),expiresAt:new Date(value.expiresLocal).toISOString(),
  ...(value.scoringEnabled?{scoring:{version:1,threshold:Number(value.scoringThreshold),rules:CRM_ACQUISITION_SCORE_CRITERIA.flatMap(criterion=>value.scoringWeights?.[criterion]?.trim()
    ?[{criterion,weight:Number(value.scoringWeights[criterion])}]:[])}}:{})});
const newDraft=():Draft=>({name:"",target:{kind:"organization",industries:[],regions:[],sizes:[],needTerms:[],contactRoles:[],excludeTerms:[]},candidateLimit:"100",reportLimit:"500",expiresLocal:localTime(new Date(Date.now()+30*86400000).toISOString()),
  scoringEnabled:false,scoringThreshold:"",scoringWeights:{}});
function DefinitionFields({operation:o,reason=false,scoringAvailable=false}:{operation:Operation;reason?:boolean;scoringAvailable?:boolean}) {
  const scoringEnabled=Form.useWatch("scoringEnabled");
  return <><Form.Item name="name" label={o.text("计划名称","Plan name")} rules={[{required:true},{max:100}]}><Input maxLength={100}/></Form.Item>
    <Form.Item name={["target","kind"]} label={o.text("目标主体","Target kind")} rules={[{required:true}]}><Select options={[
      {value:"organization",label:o.text("企业","Organization")},{value:"person",label:o.text("个人","Person")},{value:"either",label:o.text("企业或个人","Either")} ]}/></Form.Item>
    {([["industries","行业","Industries"],["regions","地区","Regions"],["sizes","规模","Sizes"],["needTerms","需求关键词","Need terms"],
      ["contactRoles","联系人职能关键词","Contact role terms"],["excludeTerms","排除关键词","Excluded terms"]] as const).map(([name,zh,en])=><Form.Item key={name} name={["target",name]} label={o.text(zh,en)}
        rules={[{type:"array",max:10}]}><Select mode="tags" maxCount={10} options={[]} tokenSeparators={[","]} placeholder={o.text("输入后回车，最多10项","Enter up to 10 terms")}/></Form.Item>)}
    <Form.Item name="candidateLimit" label={o.text("累计候选上限（1～1000）","Cumulative candidate limit (1–1000)")} rules={[{required:true},{pattern:/^[1-9][0-9]*$/}]}><Input inputMode="numeric"/></Form.Item>
    <Form.Item name="reportLimit" label={o.text("累计来源报告上限（1～5000）","Cumulative report limit (1–5000)")} rules={[{required:true},{pattern:/^[1-9][0-9]*$/}]}><Input inputMode="numeric"/></Form.Item>
    <Form.Item name="expiresLocal" label={o.text("接入截止时间（此浏览器本地时间）","Intake deadline (browser local time)")} rules={[{required:true}]}><Input type="datetime-local" step="0.001"/></Form.Item>
    <Form.Item name="scoringEnabled" valuePropName="checked"><Checkbox disabled={!scoringAvailable}>{o.text("配置候选规则评分","Configure candidate rule scoring")}</Checkbox></Form.Item>
    {scoringEnabled&&<>
      <Alert type="info" title={o.text("分数由明确权重和门槛决定","Scores use explicit weights and a threshold")}
        description={o.text("未填的项不计分，总分不超过100。画像匹配项须有对应客群条件；联系方式得分不表示可联系或成交概率。发布后规则冻结。","Blank items award no points; total weight is at most 100. Profile matches require corresponding terms. Contact points imply neither permission nor conversion probability. Rules freeze on publication.")}/>
      {CRM_ACQUISITION_SCORE_CRITERIA.map(criterion=><Form.Item key={criterion} name={["scoringWeights",criterion]} label={o.text(scoreLabels[criterion][0],scoreLabels[criterion][1])}
        rules={[{pattern:/^[1-9][0-9]*$/}]}><Input inputMode="numeric" maxLength={3} disabled={!scoringAvailable} placeholder={o.text("权重1～100，留空不计分","Weight 1–100; blank awards no points")}/></Form.Item>)}
      <Form.Item name="scoringThreshold" label={o.text("接纳分数门槛","Admission score threshold")} rules={[{required:true},{pattern:/^[1-9][0-9]*$/}]}><Input inputMode="numeric" maxLength={3} disabled={!scoringAvailable}/></Form.Item>
    </>}
    {reason&&<Form.Item name="reason" label={o.text("修订依据","Revision reason")} rules={[{required:true},{max:240}]}><Input.TextArea maxLength={240}/></Form.Item>}</>;
}
function ScoringRule({operation:o,rule}:{operation:Operation;rule:CrmAcquisitionScoring}) {
  return <ListSection title={o.text("规则评分配置","Rule scoring configuration")}><RecordFacts items={[
    {key:"threshold",label:o.text("分数门槛","Score threshold"),value:rule.threshold},
    {key:"maximum",label:o.text("总分","Maximum points"),value:rule.rules.reduce((sum,item)=>sum+item.weight,0)}]}/>
    <Table rowKey="criterion" dataSource={rule.rules} pagination={false} columns={[
      {key:"criterion",title:o.text("评分条件","Criterion"),render:(_,row)=>o.text(scoreLabels[row.criterion][0],scoreLabels[row.criterion][1])},
      {key:"weight",title:o.text("权重","Weight"),dataIndex:"weight"}
    ]}/></ListSection>;
}
function PlanList() {
  const o=useAcquisitionOperation(),[state,setState]=useState<z.infer<typeof CrmAcquisitionPlanQuerySchema>["state"]>(),[filter,setFilter]=useState<z.infer<typeof CrmAcquisitionPlanQuerySchema>>({limit:20});
  const query=useQuery({queryKey:[...o.queryKey,"acquisition-plans",filter],enabled:o.enabled,retry:false,gcTime:0,refetchOnWindowFocus:false,meta:{liveRefresh:false},
    queryFn:async({signal})=>{const page=CrmAcquisitionPlanPageSchema.parse(await o.request("/acquisition/plans/query",{method:"post",data:filter,signal,retryAuthentication:false}));
      if(page.rows.some(row=>row.ownerId!==o.session.user?.id))throw Error("CRM acquisition plan page owner mismatch");return page;}});
  const ready=o.enabled&&query.isSuccess&&!query.isFetching&&!query.error,page=ready?query.data:undefined;
  const reload=async()=>{if(o.journal.pending||o.journal.blocked)throw Error("CRM acquisition original operation unresolved");const result=await query.refetch();if(result.error||!result.data)throw result.error??Error("CRM acquisition read failed");o.reset();return result.data;};
  return <CorePage actions={[{id:"new",kind:"navigate",label:o.text("新建获客计划","New acquisition plan"),emphasis:"primary",permissions:[{resource:"acquisition",action:"manage"}],to:{coreId:CRM_CORE_ID,pageId:"acquisition-plan-new"}},
    {id:"refresh",kind:"command",slot:"tools",label:o.text("重新读取","Read again"),disabled:o.locked,execute:reload}]}><OperationNotice operation={o}/>
    {o.current&&<ListFilterBar><ListFilterItem label={o.text("计划状态","Plan state")}><Select value={state} allowClear disabled={query.isFetching}
      options={Object.keys(states).map(value=>({value,label:planState(o,value as keyof typeof states)}))} onChange={value=>setState(value as typeof state)}/></ListFilterItem>
      <Button type="primary" disabled={query.isFetching||o.locked} onClick={()=>setFilter({state,limit:20})}>{o.text("查询","Query")}</Button></ListFilterBar>}
    {o.current&&<QueryState loading={query.isPending||query.isFetching} error={query.error} onRetry={reload}>{page&&<>
      <Alert type="info" title={o.text("主动发现来源尚未接通","Active discovery source unavailable")} description={page.availability.passiveApi==="configured"?
        o.text("已装配受控API被动接入；发布后仍须单独授权来源服务。","Controlled passive API is configured; each source still needs explicit authorization."):
        o.text("可保存计划草稿，当前被动API也未启用。","Drafts can be saved; the passive API is currently disabled.")}/>
      <ListSection title={o.text("本人获客计划","My acquisition plans")}><Table<CrmAcquisitionPlan> rowKey="id" dataSource={page.rows} pagination={false} columns={[
        {key:"name",title:o.text("计划","Plan"),render:(_,row)=><DataTableText primary={row.draft.name} secondary={planState(o,row.state)}/>},
        {key:"counts",title:o.text("累计接纳","Cumulative intake"),render:(_,row)=><DataTableText primary={`${row.candidateCount} ${o.text("个候选","candidates")}`} secondary={`${row.reportCount} ${o.text("份来源报告","source reports")}`}/>},
        {key:"version",title:o.text("版本","Version"),render:(_,row)=>row.publication?.version??o.text("未发布","Unpublished")},
        {key:"actions",title:o.text("操作","Actions"),render:(_,row)=><Button onClick={()=>o.open("acquisition-plan-detail",{planId:row.id})}>{o.text("查看","View")}</Button>}
      ]}/></ListSection><RecordDetailStack>{filter.before&&<Button onClick={()=>setFilter({...filter,before:undefined})}>{o.text("第一页","First page")}</Button>}
        {page.next&&<Button onClick={()=>setFilter({...filter,before:page.next!})}>{o.text("下一页","Next page")}</Button>}</RecordDetailStack></> }</QueryState>}
  </CorePage>;
}
function NewPlan() {
  const o=useAcquisitionOperation(),[form]=Form.useForm<Draft>();
  const availability=useQuery({queryKey:[...o.queryKey,"acquisition-availability"],enabled:o.enabled,retry:false,gcTime:0,refetchOnWindowFocus:false,meta:{liveRefresh:false},
    queryFn:async({signal})=>{const value=CrmAcquisitionPlanPageSchema.parse(await o.request("/acquisition/plans/query",{method:"post",data:{limit:1},signal,retryAuthentication:false}));
      if(value.rows.some(row=>row.ownerId!==o.session.user?.id))throw Error("CRM acquisition availability scope mismatch");return value.availability;}});
  const available=o.enabled&&availability.isSuccess&&!availability.isFetching&&!availability.error;
  const editor=useCoreForm({form,permissions:[...read,{resource:"acquisition",action:"manage"}],disabled:!available||!o.can("manage"),
    onSave:values=>o.dispatch("/acquisition/plans",()=>CreateCrmAcquisitionPlanSchema.parse({operationId:crypto.randomUUID(),definition:definitionOf(values)}),"created")});
  useEffect(()=>{form.setFieldsValue(newDraft());editor.markClean();},[]);
  return <Form form={form} layout="vertical" {...editor.formProps}><CorePage actions={[{id:"back",kind:"navigate",slot:"navigation",label:o.text("获客计划","Acquisition plans"),to:{coreId:CRM_CORE_ID,pageId:"acquisition-plans"}}]}>
    <UnsavedChangesGuard dirty={editor.dirty||Boolean(o.journal.pending)} busy={o.busy||editor.busy}/><OperationNotice operation={o}/>
    {o.enabled&&<QueryState loading={availability.isPending||availability.isFetching} error={availability.error} onRetry={async()=>{const result=await availability.refetch();if(result.error||!result.data)throw result.error??Error("CRM scoring availability unavailable");return result.data;}}>
      {available&&<FormSection title={o.text("保存获客客群与上限","Save target profile and limits")} description={o.text("当前来源为受控API被动接入，保存草稿不会搜索或发送消息。","The current source is a controlled passive API. Saving a draft does not search or send messages.")}>
        <DefinitionFields operation={o} scoringAvailable={availability.data?.candidateScoring}/><SaveButton form={form} onSave={editor.submit} disabled={!o.can("manage")||o.locked||editor.busy} label={o.text("保存计划草稿","Save plan draft")}/></FormSection>}
    </QueryState>}
  </CorePage></Form>;
}
function PlanDetail({planId}:{planId:string}) {
  const o=useAcquisitionOperation(planId),[editing,setEditing]=useState(false),[decision,setDecision]=useState<"publish"|"pause"|"complete"|"archive">(),[versionBefore,setVersionBefore]=useState<number>();
  const [form]=Form.useForm<Draft>(),[decisionForm]=Form.useForm<{reason:string}>(),hydrated=useRef<number|undefined>(undefined);
  const query=useQuery({queryKey:[...o.queryKey,"acquisition-plan",planId],enabled:o.enabled,retry:false,gcTime:0,refetchOnWindowFocus:false,meta:{liveRefresh:false},
    queryFn:async({signal})=>{const value=CrmAcquisitionPlanDetailSchema.parse(await o.request(base(planId),{signal,retryAuthentication:false}));
      if(value.plan.id!==planId||value.plan.ownerId!==o.session.user?.id)throw Error("CRM acquisition plan scope mismatch");return value;}});
  const ready=o.enabled&&query.isSuccess&&!query.isFetching&&!query.error,detail=ready?query.data:undefined,plan=detail?.plan;
  const versions=useQuery({queryKey:[...o.queryKey,"acquisition-publications",planId,versionBefore],enabled:Boolean(plan),retry:false,gcTime:0,refetchOnWindowFocus:false,meta:{liveRefresh:false},
    queryFn:async({signal})=>{const page=CrmAcquisitionPublicationPageSchema.parse(await o.request(`${base(planId)}/publications/query`,{method:"post",data:{before:versionBefore,limit:20},signal,retryAuthentication:false}));
      if(page.rows.some(row=>row.planId!==planId||row.publishedBy!==o.session.user?.id))throw Error("CRM acquisition publication scope mismatch");return page;}});
  const editor=useCoreForm({form,permissions:[...read,{resource:"acquisition",action:"manage"}],disabled:!plan||!editing||!o.can("manage")||o.locked,
    onSave:values=>o.dispatch(`${base(planId)}/save`,()=>{if(!plan)throw Error("CRM acquisition current plan unavailable");return SaveCrmAcquisitionPlanSchema.parse({operationId:crypto.randomUUID(),expectedRevision:plan.revision,reason:values.reason,definition:definitionOf(values)});},"saved")});
  const control=useCoreForm({form:decisionForm,permissions:[...read,{resource:"acquisition",action:decision==="publish"?"publish":"control"}],disabled:!plan||!decision||o.locked,
    onSave:values=>o.dispatch(`${base(planId)}/${decision==="publish"?"publish":"control"}`,()=>{
      if(!plan||!decision)throw Error("CRM acquisition decision needs current plan");const command={operationId:crypto.randomUUID(),expectedRevision:plan.revision,reason:values.reason};
      return decision==="publish"?PublishCrmAcquisitionPlanSchema.parse({...command,draftHash:plan.draftHash}):ControlCrmAcquisitionPlanSchema.parse({...command,action:decision});
    },decision==="publish"?"published":decision==="pause"?"paused":decision==="complete"?"completed":"archived")});
  useEffect(()=>{if(!plan||!editing||editor.dirty||editor.busy||hydrated.current===plan.revision)return;form.resetFields();form.setFieldsValue(draftOf(plan.draft));editor.markClean();hydrated.current=plan.revision;},[plan,editing,editor.dirty,editor.busy]);
  const reload=async()=>{if(o.journal.pending||o.journal.blocked)throw Error("CRM acquisition original operation unresolved");setEditing(false);setDecision(undefined);form.resetFields();decisionForm.resetFields();editor.markClean();control.markClean();
    const result=await query.refetch();if(result.error||!result.data)throw result.error??Error("CRM acquisition plan read failed");o.reset();return result.data;};
  const start=(action:typeof decision)=>{setDecision(action);decisionForm.resetFields();control.markClean();};
  const publicationPage=plan&&versions.isSuccess&&!versions.isFetching&&!versions.error?versions.data:undefined;
  return <RecordDetailLayout title={plan?.draft.name??o.text("获客计划","Acquisition plan")} header={<></>} onBack={()=>o.open("acquisition-plans")}>
    <CorePage actions={[{id:"back",kind:"navigate",slot:"navigation",label:o.text("获客计划","Acquisition plans"),to:{coreId:CRM_CORE_ID,pageId:"acquisition-plans"}},
      {id:"candidates",kind:"navigate",label:o.text("候选池","Candidates"),to:{coreId:CRM_CORE_ID,pageId:"acquisition-candidates",params:{planId}}},
      {id:"refresh",kind:"command",slot:"tools",label:o.text("读取当前状态","Read current state"),disabled:o.busy||Boolean(o.journal.pending||o.journal.blocked)||editor.dirty||control.dirty,execute:reload}]}>
      <UnsavedChangesGuard dirty={editor.dirty||control.dirty||Boolean(o.journal.pending)} busy={o.busy||editor.busy||control.busy}/><OperationNotice operation={o}/>
      {o.current&&<QueryState loading={query.isPending||query.isFetching} error={query.error} onRetry={reload}>{plan&&<>
        <RecordFacts items={[{key:"state",label:o.text("状态","State"),value:planState(o,plan.state)},{key:"version",label:o.text("发布版本","Published version"),value:plan.publication?.version??o.text("未发布","Unpublished")},
          {key:"candidateCount",label:o.text("累计候选","Cumulative candidates"),value:`${plan.candidateCount} / ${plan.draft.candidateLimit}`},{key:"reportCount",label:o.text("累计报告","Cumulative reports"),value:`${plan.reportCount} / ${plan.draft.reportLimit}`},
          {key:"expires",label:o.text("草稿截止时间","Draft deadline"),value:time(o,plan.draft.expiresAt)},
          {key:"source",label:o.text("被动接入","Passive intake"),value:detail!.availability.passiveApi==="configured"?o.text("服务API已装配","Service API configured"):o.text("当前未启用","Currently disabled")} ]}/>
        <Alert type="info" title={o.text("候选仍须核实、查重与接纳","Candidates still need verification, duplicate checks and admission")} description={o.text("可显式配置并冻结规则评分；主动发现、负责人分配和线索接纳尚未接通。分数不等于成交概率或联系许可。","Rule scoring can be explicitly configured and frozen. Active discovery, assignment and lead admission are unavailable. A score is neither a probability nor contact permission.")}/>
        {!editing&&plan.draft.scoring&&<ScoringRule operation={o} rule={plan.draft.scoring}/>}
        {!editing&&!decision&&<RecordDetailStack>
          {["draft","paused"].includes(plan.state)&&o.can("manage")&&<Button onClick={()=>{setEditing(true);hydrated.current=undefined;editor.markClean();}}>{o.text("修改草稿","Edit draft")}</Button>}
          {["draft","paused"].includes(plan.state)&&o.can("publish")&&o.can("receive")&&detail!.availability.passiveApi==="configured"&&<Button type="primary" onClick={()=>start("publish")}>{o.text("发布未来接入","Publish future intake")}</Button>}
          {["published","running"].includes(plan.state)&&o.can("control")&&<Button onClick={()=>start("pause")}>{o.text("暂停接入","Pause intake")}</Button>}
          {["published","running","paused"].includes(plan.state)&&o.can("control")&&<Button onClick={()=>start("complete")}>{o.text("结束接入","Complete intake")}</Button>}
          {["draft","completed"].includes(plan.state)&&o.can("control")&&<Button danger onClick={()=>start("archive")}>{o.text("归档计划","Archive plan")}</Button>}
        </RecordDetailStack>}
        {editing&&<Form form={form} layout="vertical" {...editor.formProps}><FormSection title={o.text("获客计划草稿","Acquisition draft")}><DefinitionFields operation={o} reason scoringAvailable={detail!.availability.candidateScoring}/>
          <RecordDetailStack><SaveButton form={form} onSave={editor.submit} disabled={editor.busy||o.locked} label={o.text("保存修订","Save revision")}/>
            <ConfirmAction label={o.text("取消填写","Cancel editing")} prompt={o.text("放弃未保存的草稿修改？","Discard unsaved draft changes?")} disabled={editor.busy||o.busy} onConfirm={async()=>{setEditing(false);form.resetFields();editor.markClean();}}/></RecordDetailStack></FormSection></Form>}
        {decision&&<Form form={decisionForm} layout="vertical" {...control.formProps}><FormSection title={o.text("确认计划操作","Confirm plan operation")}>
          <Form.Item name="reason" label={o.text("原因","Reason")} rules={[{required:true},{max:240}]}><Input.TextArea maxLength={240}/></Form.Item>
          <RecordDetailStack><ConfirmAction tone={decision==="publish"?"neutral":"danger"} label={o.text("确认操作","Confirm operation")} disabled={control.busy||o.locked}
            prompt={decision==="publish"?o.text("发布新的冻结版本，仅接纳发布后原来源事件？累计数量保留。","Publish a frozen version for future source events? Cumulative counts are retained."):
              o.text("停止新的来源接入并保留原候选、报告与结果？","Stop future intake and retain original candidates, reports and results?")}
            onConfirm={async()=>control.submit(await decisionForm.validateFields())}/><Button disabled={control.busy||o.busy} onClick={()=>{setDecision(undefined);decisionForm.resetFields();control.markClean();}}>{o.text("取消操作","Cancel decision")}</Button></RecordDetailStack>
        </FormSection></Form>}
        <QueryState loading={versions.isPending||versions.isFetching} error={versions.error} onRetry={async()=>{const result=await versions.refetch();if(result.error||!result.data)throw result.error??Error("CRM acquisition versions unavailable");return result.data;}}>
          {publicationPage&&<ListSection title={o.text("原发布版本","Original publications")}><Table rowKey="version" dataSource={publicationPage.rows} pagination={false}
            expandable={{expandedRowRender:row=>row.definition.scoring?<ScoringRule operation={o} rule={row.definition.scoring}/>:<span>{o.text("原版本未配置评分","No scoring in this version")}</span>}} columns={[
            {key:"version",title:o.text("版本","Version"),dataIndex:"version"},{key:"name",title:o.text("原画像","Original profile"),render:(_,row)=><DataTableText primary={row.definition.name} secondary={[...row.definition.target.industries,...row.definition.target.regions].join("、")||o.text("无行业和地区限制","No industry or region restriction")}/>},
            {key:"at",title:o.text("发布和截止","Published / deadline"),render:(_,row)=><DataTableText primary={time(o,row.at)} secondary={time(o,row.definition.expiresAt)}/>}
          ]}/><RecordDetailStack>{versionBefore&&<Button onClick={()=>setVersionBefore(undefined)}>{o.text("最新版本","Latest versions")}</Button>}{publicationPage.next&&<Button onClick={()=>setVersionBefore(publicationPage.next!)}>{o.text("更早版本","Earlier versions")}</Button>}</RecordDetailStack></ListSection>}
        </QueryState>
      </>}</QueryState>}
    </CorePage>
  </RecordDetailLayout>;
}
const fieldLabels={name:["名称","Name"],kind:["主体类型","Kind"],industry:["行业","Industry"],region:["地区","Region"],size:["规模","Size"],demand:["需求","Demand"],
  contactName:["联系人","Contact name"],contactRole:["职能","Contact role"],email:["邮箱","Email"],phone:["电话","Phone"]} as const;
function SourceFields({operation:o,fields}:{operation:Operation;fields:CrmAcquisitionFields}) {
  const rows=Object.entries(fields).filter((entry):entry is [keyof CrmAcquisitionFields,NonNullable<CrmAcquisitionFields[keyof CrmAcquisitionFields]>]=>Boolean(entry[1])).map(([key,value])=>({key,...value}));
  return <Table rowKey="key" dataSource={rows} pagination={false} columns={[
    {key:"field",title:o.text("字段","Field"),render:(_,row)=>o.text(fieldLabels[row.key][0],fieldLabels[row.key][1])},
    {key:"value",title:o.text("来源值","Source value"),render:(_,row)=><DataTableText primary={row.value} secondary={row.verification==="source_verified"?o.text("来源声明已核验，待CRM核实","Source reports verification; CRM review remains required"):o.text("来源尚未核验","Source unverified")}/>},
    {key:"evidence",title:o.text("取得时间及依据","Obtained / evidence"),render:(_,row)=><DataTableText primary={time(o,row.obtainedAt)} secondary={row.evidenceRef}/>}
  ]}/>;
}
type VerificationDraft = Omit<CrmAcquisitionVerifiedFields,"kind"> & {kind?:"organization"|"person";reason:string};
const nullable=(value:string|null|undefined)=>value?.trim()||null;
function VerificationPanel({operation:o,plan,candidate,available,duplicatesAvailable,scoringAvailable,onDirtyChange}:{operation:Operation;plan:CrmAcquisitionPlan;
  candidate:CrmAcquisitionCandidate;available:boolean;duplicatesAvailable:boolean;scoringAvailable:boolean;onDirtyChange:(dirty:boolean)=>void}) {
  const [editing,setEditing]=useState(false),[showDuplicates,setShowDuplicates]=useState(false),[cursor,setCursor]=useState<z.infer<typeof CrmDuplicateCursorSchema>>();
  const [form]=Form.useForm<VerificationDraft>(),hydrated=useRef<string|undefined>(undefined);
  const recordPath=`${base(plan.id)}/candidates/${encodeURIComponent(candidate.id)}`;
  const source=useQuery({queryKey:[...o.queryKey,"acquisition-verification-report",plan.id,candidate.id,candidate.latestReportId],
    enabled:editing&&o.enabled&&available,retry:false,gcTime:0,refetchOnWindowFocus:false,meta:{liveRefresh:false},
    queryFn:async({signal})=>{const report=CrmAcquisitionReportSchema.parse(await o.request(`${recordPath}/reports/${encodeURIComponent(candidate.latestReportId)}`,{signal,retryAuthentication:false}));
      if(report.id!==candidate.latestReportId||report.input.planId!==plan.id||report.receipt.candidateId!==candidate.id||report.source.ownerUserId!==o.session.user?.id)
        throw Error("CRM acquisition verification source mismatch");return report;}});
  const basis=source.isSuccess&&!source.isFetching&&!source.error?source.data:undefined;
  const editor=useCoreForm({form,permissions:[...read,{resource:"acquisition",action:"verify"}],disabled:!editing||!basis||!available||!o.can("verify")||plan.state==="archived"||o.locked,
    onSave:values=>o.dispatch(`${recordPath}/verify`,()=>{if(!basis)throw Error("CRM original verification report unavailable");
      const {reason,...entered}=values,fields=CrmAcquisitionVerifiedFieldsSchema.parse({...entered,
        industry:nullable(values.industry),region:nullable(values.region),size:nullable(values.size),contactName:nullable(values.contactName),
        contactRole:nullable(values.contactRole),email:nullable(values.email),phone:nullable(values.phone)});
      return VerifyCrmAcquisitionCandidateSchema.parse({operationId:crypto.randomUUID(),expectedRevision:candidate.revision,reportId:basis.id,fields,reason});},"verified")});
  useEffect(()=>{onDirtyChange(editor.dirty||editor.busy);return()=>onDirtyChange(false);},[editor.dirty,editor.busy,onDirtyChange]);
  useEffect(()=>{const key=JSON.stringify([basis?.id,candidate.revision]);if(!editing||!basis||editor.dirty||editor.busy||hydrated.current===key)return;
    // 来源变化只供核对，重新打开表单保留人工值，避免再次保存时无意覆盖既有修正。
    const fields=basis.input.fields;form.resetFields();form.setFieldsValue(candidate.verification?{...candidate.verification.fields,reason:""}:{name:fields.name.value,kind:fields.kind?.value==="unknown"?undefined:fields.kind?.value,
      demand:fields.demand?.value??"",industry:fields.industry?.value??null,region:fields.region?.value??null,size:fields.size?.value??null,
      contactName:fields.contactName?.value??null,contactRole:fields.contactRole?.value??null,email:fields.email?.value??null,phone:fields.phone?.value??null,reason:""});
    editor.markClean();hydrated.current=key;},[editing,basis,candidate.revision,editor.dirty,editor.busy]);
  const verification=candidate.verification,current=available&&["verified","ready"].includes(candidate.state)&&verification?.publishedVersion===plan.publication?.version;
  const duplicates=useQuery({queryKey:[...o.queryKey,"acquisition-duplicates",plan.id,candidate.id,candidate.revision,cursor],
    enabled:showDuplicates&&o.enabled&&duplicatesAvailable&&current,retry:false,gcTime:0,refetchOnWindowFocus:false,meta:{liveRefresh:false},
    queryFn:async({signal})=>{const result=CrmAcquisitionDuplicatePageSchema.parse(await o.request(`${recordPath}/duplicates/query`,{method:"post",
      data:{expectedRevision:candidate.revision,after:cursor,limit:20},signal,retryAuthentication:false}));
      if(result.candidateId!==candidate.id||result.candidateRevision!==candidate.revision)throw Error("CRM acquisition duplicate basis changed");return result;}});
  const duplicatePage=duplicates.isSuccess&&!duplicates.isFetching&&!duplicates.error&&current?duplicates.data.page:undefined;
  const verifiedRows=verification?CRM_ACQUISITION_VALUE_FIELDS.filter(key=>verification.fields[key]!==null||verification.overrides.includes(key))
    .map(key=>({key,value:verification.fields[key]??o.text("人工清空，原来源值保留","Cleared by human; source retained"),corrected:verification.overrides.includes(key)})):[];
  return <>
    <UnsavedChangesGuard dirty={editor.dirty||Boolean(o.journal.pending)} busy={editor.busy||o.busy}/>
    {candidate.sourceConflicts?.length? <Alert type="warning" title={o.text("来源出现新差异，人工核定值已保留","New source differences; human values retained")}
      description={candidate.sourceConflicts.map(key=>o.text(fieldLabels[key][0],fieldLabels[key][1])).join("、")}/>:null}
    {verification&&<ListSection title={o.text("人工核定快照","Human verification snapshot")}><Table rowKey="key" dataSource={verifiedRows} pagination={false} columns={[
      {key:"field",title:o.text("字段","Field"),render:(_,row)=>o.text(fieldLabels[row.key][0],fieldLabels[row.key][1])},
      {key:"value",title:o.text("核定值","Verified value"),render:(_,row)=><DataTableText primary={row.value} secondary={row.corrected?o.text("人工修正","Human correction"):o.text("按原报告确认","Confirmed from original report")}/>}
    ]}/><RecordFacts items={[{key:"reason",label:o.text("核定依据","Verification reason"),value:verification.reason},
      {key:"at",label:o.text("核定时间","Verified at"),value:time(o,verification.at)},
      {key:"version",label:o.text("原客群版本","Target version"),value:verification.publishedVersion}]}/></ListSection>}
    {candidate.score&&<ListSection title={o.text("原规则评分快照","Original rule score snapshot")}><RecordFacts items={[
      {key:"points",label:o.text("分数与总分","Points / maximum"),value:`${candidate.score.points} / ${candidate.score.maximum}`},
      {key:"threshold",label:o.text("原门槛","Original threshold"),value:candidate.score.threshold},
      {key:"eligibility",label:o.text("原计算结果","Original calculation"),value:candidate.score.eligible?o.text("达到分数门槛","Threshold met"):o.text("未达到门槛","Below threshold")},
      {key:"version",label:o.text("原发布版本","Original publication"),value:candidate.score.publishedVersion},
      {key:"at",label:o.text("计算时间","Calculated at"),value:time(o,candidate.score.at)}]}/>
      {!current&&<Alert type="warning" title={o.text("原评分仅供历史核对，须重新核定当前资料","Historical score; verify the current details again")}/>}
      <Table rowKey="criterion" dataSource={candidate.score.reasons} pagination={false} columns={[
        {key:"criterion",title:o.text("评分条件","Criterion"),render:(_,row)=>o.text(scoreLabels[row.criterion][0],scoreLabels[row.criterion][1])},
        {key:"points",title:o.text("得分与权重","Awarded / weight"),render:(_,row)=>`${row.awarded} / ${row.weight}`},
        {key:"reason",title:o.text("依据","Reason"),render:(_,row)=>row.reason==="matched"?o.text("已核定字段命中","Verified field matched"):
          row.reason==="missing"?o.text("资料缺失","Missing value"):row.reason==="no_target_terms"?o.text("画像未配置该条件","No corresponding profile terms"):o.text("未符合画像","Outside profile")}
      ]}/></ListSection>}
    {!editing&&plan.publication?.definition.scoring&&<ScoringRule operation={o} rule={plan.publication.definition.scoring}/>}
    {!editing&&scoringAvailable&&o.can("score")&&plan.state!=="archived"&&<ActionButton label={o.text("按已发布规则评分","Score with published rules")}
      disabled={!current||o.locked||!plan.publication?.definition.scoring} onAction={()=>o.dispatch(`${recordPath}/score`,()=>
        ScoreCrmAcquisitionCandidateSchema.parse({operationId:crypto.randomUUID(),expectedRevision:candidate.revision}),"scored")}/>}
    {!editing&&available&&o.can("verify")&&plan.state!=="archived"&&<Button disabled={o.locked} onClick={()=>{hydrated.current=undefined;setEditing(true);setShowDuplicates(false);}}>
      {o.text("核定候选资料","Verify candidate details")}</Button>}
    {editing&&<QueryState loading={source.isPending||source.isFetching} error={source.error} onRetry={async()=>{const result=await source.refetch();if(result.error||!result.data)throw result.error??Error("CRM verification source unavailable");return result.data;}}>
      {basis&&<Form form={form} layout="vertical" {...editor.formProps}><FormSection title={o.text("核定最新来源资料","Verify latest source details")}
        description={o.text("核对来源并填写实际确认值；保存不会创建线索或授予联系许可。","Confirm actual values against the source. Saving does not create a lead or grant contact permission.")}>
        <SourceFields operation={o} fields={basis.input.fields}/>
        <Form.Item name="name" label={o.text("核定名称","Verified name")} rules={[{required:true},{max:160}]}><Input maxLength={160}/></Form.Item>
        <Form.Item name="kind" label={o.text("核定主体类型","Verified kind")} rules={[{required:true}]}><Select options={[
          {value:"organization",label:o.text("企业","Organization")},{value:"person",label:o.text("个人","Person")} ]}/></Form.Item>
        <Form.Item name="demand" label={o.text("已核实需求","Verified demand")} rules={[{required:true},{max:1000}]}><Input.TextArea maxLength={1000}/></Form.Item>
        {(["industry","region","size","contactName","contactRole","email","phone"] as const).map(name=><Form.Item key={name} name={name}
          label={o.text(fieldLabels[name][0],fieldLabels[name][1])} rules={[{max:name==="email"?254:name==="contactName"?160:80}]}><Input/></Form.Item>)}
        <Form.Item name="reason" label={o.text("核实或修正依据","Verification / correction reason")} rules={[{required:true},{max:240}]}><Input.TextArea maxLength={240}/></Form.Item>
        <RecordDetailStack><SaveButton form={form} onSave={editor.submit} disabled={editor.busy||o.locked||!basis} label={o.text("保存核定快照","Save verification snapshot")}/>
          <ConfirmAction label={o.text("取消核定","Cancel verification")} prompt={o.text("放弃未保存的核定值？","Discard unsaved verification values?")} disabled={editor.busy||o.busy}
            onConfirm={async()=>{setEditing(false);form.resetFields();editor.markClean();}}/></RecordDetailStack>
      </FormSection></Form>}
    </QueryState>}
    {!editing&&duplicatesAvailable&&<Button disabled={!current||o.locked} onClick={()=>{setCursor(undefined);setShowDuplicates(value=>!value);}}>{o.text("核对业务重复候选","Review business duplicates")}</Button>}
    {showDuplicates&&current&&<QueryState loading={duplicates.isPending||duplicates.isFetching} error={duplicates.error} onRetry={async()=>{const result=await duplicates.refetch();if(result.error||!result.data)throw result.error??Error("CRM acquisition duplicates unavailable");return result.data;}}>
      {duplicatePage&&<ListSection title={o.text("当前获权重复候选","Currently authorized duplicate candidates")}>
        <Alert type="info" title={o.text("相同字段只提示候选，不证明同一主体","Matching fields suggest candidates; they do not prove identity")}
          description={o.text("仅查询当前客户、线索及联系字段范围；无匹配不表示其他范围没有重复。尚未接纳正式线索。","Only current customer, lead and contact-field scopes are searched. No match says nothing about other scopes. A formal lead has not been admitted.")}/>
        <Table rowKey={row=>`${row.recordType}:${row.id}`} dataSource={duplicatePage.rows} pagination={false} columns={[
          {key:"name",title:o.text("记录","Record"),render:(_,row)=><DataTableText primary={row.name} secondary={row.recordType==="customer"?o.text("客户","Customer"):o.text("线索","Lead")}/>},
          {key:"matches",title:o.text("匹配依据","Matched fields"),render:(_,row)=>row.matches.map(key=>o.text(fieldLabels[key][0],fieldLabels[key][1])).join("、")},
          {key:"revision",title:o.text("当前修订","Current revision"),dataIndex:"revision"}
        ]}/><RecordDetailStack>{cursor&&<Button onClick={()=>setCursor(undefined)}>{o.text("第一页","First page")}</Button>}
          {duplicatePage.next&&<Button onClick={()=>setCursor(duplicatePage.next)}>{o.text("下一页","Next page")}</Button>}</RecordDetailStack>
      </ListSection>}
    </QueryState>}
  </>;
}
function Candidates({planId,candidateId}:{planId:string;candidateId?:string}) {
  const o=useAcquisitionOperation(planId,candidateId),[filter,setFilter]=useState<z.infer<typeof CrmAcquisitionCandidateQuerySchema>>({limit:20}),[reportFilter,setReportFilter]=useState<z.infer<typeof CrmAcquisitionReportQuerySchema>>({limit:20}),[reviewing,setReviewing]=useState(false);
  const [form]=Form.useForm<{action:"exclude"|"hold";reason:string}>(),[verificationDirty,setVerificationDirty]=useState(false);
  const planQuery=useQuery({queryKey:[...o.queryKey,"acquisition-candidate-plan",planId],enabled:o.enabled,retry:false,gcTime:0,refetchOnWindowFocus:false,meta:{liveRefresh:false},
    queryFn:async({signal})=>{const result=CrmAcquisitionPlanDetailSchema.parse(await o.request(base(planId),{signal,retryAuthentication:false}));if(result.plan.id!==planId||result.plan.ownerId!==o.session.user?.id)throw Error("CRM candidate plan scope mismatch");return result;}});
  const query=useQuery({queryKey:[...o.queryKey,"acquisition-candidates",planId,candidateId,filter],enabled:o.enabled&&planQuery.isSuccess&&!planQuery.isFetching&&!planQuery.error,
    retry:false,gcTime:0,refetchOnWindowFocus:false,meta:{liveRefresh:false},queryFn:async({signal})=>{
      if(candidateId){const detail=CrmAcquisitionCandidateSchema.parse(await o.request(`${base(planId)}/candidates/${encodeURIComponent(candidateId)}`,{signal,retryAuthentication:false}));
        if(detail.id!==candidateId||detail.planId!==planId||detail.ownerId!==o.session.user?.id)throw Error("CRM candidate scope mismatch");return {detail};}
      const page=CrmAcquisitionCandidatePageSchema.parse(await o.request(`${base(planId)}/candidates/query`,{method:"post",data:filter,signal,retryAuthentication:false}));
      if(page.rows.some(row=>row.planId!==planId||row.ownerId!==o.session.user?.id))throw Error("CRM candidate page scope mismatch");return {page};}});
  const ready=o.enabled&&planQuery.isSuccess&&!planQuery.isFetching&&!planQuery.error&&query.isSuccess&&!query.isFetching&&!query.error,detail=ready?query.data?.detail:undefined,page=ready?query.data?.page:undefined;
  const reports=useQuery({queryKey:[...o.queryKey,"acquisition-candidate-reports",planId,candidateId,reportFilter],enabled:Boolean(detail),retry:false,gcTime:0,refetchOnWindowFocus:false,meta:{liveRefresh:false},
    queryFn:async({signal})=>{const result=CrmAcquisitionReportPageSchema.parse(await o.request(`${base(planId)}/candidates/${encodeURIComponent(candidateId!)}/reports/query`,{method:"post",data:reportFilter,signal,retryAuthentication:false}));
      if(result.rows.some(row=>row.input.planId!==planId||row.receipt.candidateId!==candidateId||row.source.ownerUserId!==o.session.user?.id))throw Error("CRM candidate reports scope mismatch");return result;}});
  const editor=useCoreForm({form,permissions:[...read,{resource:"acquisition",action:"review"}],disabled:!detail||!reviewing||!o.can("review")||planQuery.data?.plan.state==="archived"||o.locked,
    onSave:values=>o.dispatch(`${base(planId)}/candidates/${encodeURIComponent(candidateId!)}/review`,()=>{if(!detail)throw Error("CRM candidate current revision unavailable");
      return ReviewCrmAcquisitionCandidateSchema.parse({...values,operationId:crypto.randomUUID(),expectedRevision:detail.revision});},values.action==="exclude"?"excluded":"held")});
  const reload=async()=>{if(o.journal.pending||o.journal.blocked)throw Error("CRM candidate original operation unresolved");setReviewing(false);form.resetFields();editor.markClean();
    const current=await planQuery.refetch();if(current.error||!current.data)throw current.error??Error("CRM candidate plan unavailable");
    const result=await query.refetch();if(result.error||!result.data)throw result.error??Error("CRM candidate read failed");o.reset();return result.data;};
  const reportPage=detail&&reports.isSuccess&&!reports.isFetching&&!reports.error?reports.data:undefined;
  const content=<CorePage actions={[{id:"back",kind:"navigate",slot:"navigation",label:o.text(candidateId?"候选池":"获客计划",candidateId?"Candidates":"Acquisition plan"),
    to:{coreId:CRM_CORE_ID,pageId:candidateId?"acquisition-candidates":"acquisition-plan-detail",params:{planId}}},
    {id:"refresh",kind:"command",slot:"tools",label:o.text("读取当前状态","Read current state"),disabled:o.busy||editor.dirty||verificationDirty||Boolean(o.journal.pending||o.journal.blocked),execute:reload}]}>
    <UnsavedChangesGuard dirty={editor.dirty||Boolean(o.journal.pending)} busy={o.busy||editor.busy}/><OperationNotice operation={o}/>
    {o.current&&<QueryState loading={planQuery.isPending||planQuery.isFetching||query.isPending||query.isFetching} error={planQuery.error??query.error} onRetry={reload}>
      {page&&<><ListSection title={o.text("来源候选池","Source candidates")}><Table<CrmAcquisitionCandidate> rowKey="id" dataSource={page.rows} pagination={false} columns={[
        {key:"name",title:o.text("候选","Candidate"),render:(_,row)=><DataTableText primary={row.initialFields.name.value} secondary={candidateState(o,row.state)}/>},
        {key:"source",title:o.text("原来源","Original source"),render:(_,row)=><DataTableText primary={row.externalId} secondary={`${row.reportCount} ${o.text("份来源报告","source reports")}`}/>},
        {key:"match",title:o.text("画像匹配","Profile match"),render:(_,row)=>row.assessment.match==="matched"?o.text("匹配，仍待核实","Matched; verification required"):row.assessment.match==="excluded"?o.text("不满足画像","Outside profile"):o.text("资料不完整","Incomplete evidence")},
        {key:"actions",title:o.text("操作","Actions"),render:(_,row)=><Button onClick={()=>o.open("acquisition-candidate-detail",{planId,candidateId:row.id})}>{o.text("查看","View")}</Button>}
      ]}/></ListSection><RecordDetailStack>{filter.before&&<Button onClick={()=>setFilter({...filter,before:undefined})}>{o.text("第一页","First page")}</Button>}{page.next&&<Button onClick={()=>setFilter({...filter,before:page.next!})}>{o.text("下一页","Next page")}</Button>}</RecordDetailStack></>}
      {detail&&<><RecordFacts items={[{key:"state",label:o.text("候选状态","Candidate state"),value:candidateState(o,detail.state)},{key:"external",label:o.text("原来源标识","Original external ID"),value:detail.externalId},
        {key:"version",label:o.text("首次接纳版本","First intake version"),value:detail.publishedVersion},{key:"count",label:o.text("来源报告数","Source reports"),value:detail.reportCount},
        {key:"review",label:o.text("人工处理依据","Human review reason"),value:detail.review?.reason??o.text("尚未核定","Not reviewed")}]}/>
        <Alert type="info" title={o.text("来源资料不等于联系许可","Source data does not establish contact permission")} description={o.text("追加报告单独保留；核定与规则评分不会自动创建线索、客户或联系点。","Additional reports are retained separately. Verification and rule scoring do not automatically create leads, customers or contact points.")}/>
        <ListSection title={o.text("首次来源字段","Initial source fields")}><SourceFields operation={o} fields={detail.initialFields}/></ListSection>
        {!reviewing&&o.can("review")&&planQuery.data?.plan.state!=="archived"&&<Button disabled={verificationDirty} onClick={()=>{setReviewing(true);form.setFieldsValue({action:"hold",reason:""});editor.markClean();}}>{o.text("处理候选","Review candidate")}</Button>}
        {reviewing&&<Form form={form} layout="vertical" {...editor.formProps}><FormSection title={o.text("候选人工处理","Human candidate review")}>
          <Form.Item name="action" label={o.text("处理方式","Decision")} rules={[{required:true}]}><Select options={[{value:"hold",label:o.text("交人工核实","Hold for review")},{value:"exclude",label:o.text("排除","Exclude")} ]}/></Form.Item>
          <Form.Item name="reason" label={o.text("依据","Reason")} rules={[{required:true},{max:240}]}><Input.TextArea maxLength={240}/></Form.Item>
          <RecordDetailStack><SaveButton form={form} onSave={editor.submit} disabled={editor.busy||o.locked} label={o.text("保存处理结果","Save review")}/>
            <ConfirmAction label={o.text("取消填写","Cancel editing")} prompt={o.text("放弃未保存的处理依据？","Discard the unsaved review?")} disabled={editor.busy||o.busy} onConfirm={async()=>{setReviewing(false);form.resetFields();editor.markClean();}}/></RecordDetailStack>
        </FormSection></Form>}
        {!reviewing&&planQuery.data&&<VerificationPanel operation={o} plan={planQuery.data.plan} candidate={detail}
          available={planQuery.data.availability.candidateVerification} duplicatesAvailable={planQuery.data.availability.duplicateReview}
          scoringAvailable={planQuery.data.availability.candidateScoring} onDirtyChange={setVerificationDirty}/>}
        <QueryState loading={reports.isPending||reports.isFetching} error={reports.error} onRetry={async()=>{const result=await reports.refetch();if(result.error||!result.data)throw result.error??Error("CRM candidate reports unavailable");return result.data;}}>
          {reportPage&&<ListSection title={o.text("追加来源报告","Source report history")}><Table rowKey="id" dataSource={reportPage.rows} pagination={false} expandable={{expandedRowRender:row=><SourceFields operation={o} fields={row.input.fields}/>}} columns={[
            {key:"time",title:o.text("时间","Time"),render:(_,row)=><DataTableText primary={time(o,row.recordedAt)} secondary={o.text("按原报告展开查看字段","Expand to view original fields")}/>},
            {key:"source",title:o.text("来源事件","Source event"),render:(_,row)=><DataTableText primary={row.input.sourceEventId} secondary={`${o.text("计划版本","Plan version")} ${row.input.publishedVersion}`}/>},
            {key:"name",title:o.text("来源名称","Reported name"),render:(_,row)=>row.input.fields.name.value}
          ]}/><RecordDetailStack>{reportFilter.before&&<Button onClick={()=>setReportFilter({...reportFilter,before:undefined})}>{o.text("最新报告","Latest reports")}</Button>}{reportPage.next&&<Button onClick={()=>setReportFilter({...reportFilter,before:reportPage.next!})}>{o.text("更早报告","Earlier reports")}</Button>}</RecordDetailStack></ListSection>}
        </QueryState>
      </>}
    </QueryState>}
  </CorePage>;
  return candidateId?<RecordDetailLayout title={detail?.initialFields.name.value??o.text("来源候选","Source candidate")} header={<></>} onBack={()=>o.open("acquisition-candidates",{planId})}>{content}</RecordDetailLayout>:content;
}
function AcquisitionPage() {
  const host=useCorePageHost(),plan=CrmIdSchema.optional().safeParse(host.params?.planId),candidate=CrmIdSchema.optional().safeParse(host.params?.candidateId);
  if(!plan.success||!candidate.success)return <CorePage><Alert type="error" title="当前获客记录范围不可用"/></CorePage>;
  const key=JSON.stringify([host.lifetimeKey,host.page.definition.id,plan.data,candidate.data]);
  if(host.page.definition.id==="acquisition-plan-new")return <NewPlan key={key}/>;
  if(candidate.data&&plan.data)return <Candidates key={key} planId={plan.data} candidateId={candidate.data}/>;
  if(host.page.definition.id==="acquisition-candidates"&&plan.data)return <Candidates key={key} planId={plan.data}/>;
  if(plan.data)return <PlanDetail key={key} planId={plan.data}/>;
  return <PlanList key={key}/>;
}
export function crmAcquisitionPages():CoreAdminContribution<ComponentType>["pages"] {
  return [
    {id:"acquisition-plans",path:"/acquisition",title:{default:"获客计划",translations:{"en-US":"Acquisition plans"}},menu:{order:60},permissions:read,component:AcquisitionPage},
    {id:"acquisition-plan-new",path:"/acquisition/new",title:{default:"新建获客计划",translations:{"en-US":"New acquisition plan"}},parent:"acquisition-plans",permissions:[...read,{resource:"acquisition",action:"manage"}],component:AcquisitionPage},
    {id:"acquisition-plan-detail",path:"/acquisition/:planId",title:{default:"获客计划",translations:{"en-US":"Acquisition plan"}},parent:"acquisition-plans",permissions:read,component:AcquisitionPage},
    {id:"acquisition-candidates",path:"/acquisition/:planId/candidates",title:{default:"来源候选池",translations:{"en-US":"Source candidates"}},parent:"acquisition-plan-detail",permissions:read,component:AcquisitionPage},
    {id:"acquisition-candidate-detail",path:"/acquisition/:planId/candidates/:candidateId",title:{default:"来源候选",translations:{"en-US":"Source candidate"}},parent:"acquisition-candidates",permissions:read,component:AcquisitionPage}
  ];
}
