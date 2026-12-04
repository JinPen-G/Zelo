/** 人类沿原签名会话发布委托；后台沿持久委托及公共当前账号/角色锁，仅在原事务开放原触达用例。 */
import type { CorePrincipal } from "@rental-os/core-contracts";
import { isCoreVersionSupported, MemberCoreAssignmentSchema, TenantCoreGrantSchema } from "@rental-os/core-contracts";
import { createMysqlCoreDeploymentAdmission } from "@rental-os/core-host/mysql-deployment-admission";
import type { PlatformCoreAccess, PlatformCoreTransaction } from "@rental-os/platform-core-host";
import type { SystemUserRow } from "@rental-os/platform-contracts";
import { PLATFORM_AUTOMATION_PERMISSION } from "@rental-os/platform-contracts/automation";
import { requestFingerprint } from "@rental-os/platform-contracts/request-fingerprint";
import { withAutomationDelegate, type AutomationIdentityReader } from "@rental-os/platform-server/automation";
import type { PlatformPrincipalAuthority } from "@rental-os/platform-server/principal";
import { hasEffectivePermission } from "@rental-os/platform-server/permission-match";
import { CRM_CORE_ID, CRM_DATA_READABLE, CrmError } from "./contracts";
import { lockCrmServiceMember } from "./collaboration-services";
import { createCrmOutreachAuthority } from "./outreach-platform";
import type { CrmOutreachRun } from "./outreach-run-contracts";
const explicitRun = ["crm:outreach-run:read", "crm:outreach-run:schedule", "crm:automation:read", "crm:automation:run",
  "crm:outreach:read", "crm:outreach:prepare", "crm:outreach:send", "crm:outreach-template:read", "crm:outreach-template:use"];

export function createCrmOutreachRunAuthority<Tx extends PlatformCoreTransaction>(input: {
  principals: PlatformPrincipalAuthority<Tx>; users: AutomationIdentityReader<Tx>; access: PlatformCoreAccess<Tx>;
}) {
  async function member(tx: Tx, user: SystemUserRow) {
    const rows = await tx.$queryRaw<Array<{ state: string; revision: number | bigint; operationId: string }>>`SELECT state,revision,operation_id AS operationId
      FROM platform_member_core_assignments WHERE tenant_id=${user.tenantId} AND core_id=${CRM_CORE_ID} AND user_id=${user.id} FOR UPDATE`;
    const value = rows[0] && MemberCoreAssignmentSchema.parse({ ...rows[0],revision:Number(rows[0].revision),tenantId:user.tenantId,coreId:CRM_CORE_ID,userId:user.id });
    if (rows.length !== 1 || value?.state !== "assigned") throw new CrmError("denied", "原触达委托成员资格已撤回");
    return value;
  }
  async function binding(tx: Tx, user: SystemUserRow) {
    const value = await input.access.binding(tx,{tenantId:user.tenantId,coreId:CRM_CORE_ID});
    if (!value || value.container || !isCoreVersionSupported(value.dataVersion,{...CRM_DATA_READABLE,minInclusive:"0.1.40"}))
      throw new CrmError("denied", "当前CRM数据未提供持续触达委托");
    return value;
  }
  async function delegation(tx: Tx, user: SystemUserRow, contactId?: string) {
    const effective = ["crm:customer:read", "crm:contact-point:read", PLATFORM_AUTOMATION_PERMISSION, ...(contactId ? ["crm:contact:read"] : [])];
    if (user.isSaasAdmin || !user.isActive || user.mustChangePassword || !["own","all"].includes(user.dataScope)
      || explicitRun.some(code=>!user.permissions.includes(code)) || effective.some(code=>!hasEffectivePermission(user.permissions,code)))
      throw new CrmError("denied", "当前账号缺少原有限触达委托与本人关系权限");
    await input.access.requireMember(tx,user,CRM_CORE_ID); await input.access.requireBusinessAdmission(tx,CRM_CORE_ID);
    const currentBinding = await binding(tx,user), assignment = await member(tx,user);
    const grants = await tx.$queryRaw<Array<{state:string;revision:number|bigint;operationId:string}>>`SELECT state,revision,operation_id AS operationId
      FROM platform_tenant_core_grants WHERE tenant_id=${user.tenantId} AND core_id=${CRM_CORE_ID} FOR UPDATE`;
    const grant = grants[0] && TenantCoreGrantSchema.parse({...grants[0],revision:Number(grants[0].revision),tenantId:user.tenantId,coreId:CRM_CORE_ID});
    const admission = await createMysqlCoreDeploymentAdmission(tx).readCurrent(CRM_CORE_ID);
    if (grants.length!==1 || grant?.state!=="enabled" || admission.state!=="accepting") throw new CrmError("denied", "原CRM触达准入已变化");
    const [controls] = await tx.$queryRaw<Array<{revision:number|bigint}>>`SELECT revision FROM crm_outreach_controls WHERE tenant_id=${user.tenantId} FOR UPDATE`;
    // 记录原修订而非仅enabled布尔值，停用再开/撤员再分配不能自动续跑旧委托。
    return requestFingerprint([user.id,user.tenantId,user.isActive,user.mustChangePassword,user.dataScope,assignment,grant,admission,currentBinding,
      Number(controls?.revision??0),explicitRun.map(code=>[code,user.permissions.includes(code)]),effective.map(code=>[code,hasEffectivePermission(user.permissions,code)]),
      user.permissions.includes("crm:outreach:approve")]);
  }
  type Proof = { principal: CorePrincipal; run: CrmOutreachRun; user: SystemUserRow; revalidate(): Promise<SystemUserRow> };
  const proofs = new WeakMap<Tx,Proof>();
  const delegated = createCrmOutreachAuthority<Tx>({access:input.access,principals:{async lock(tx,actor,tenantId) {
    const proof=proofs.get(tx);
    if (!proof || proof.principal!==actor || tenantId!==proof.principal.tenantId
      || actor.tenantId!==proof.principal.tenantId || actor.subjectId!==proof.run.ownerId || actor.audience!=="operator")
      throw new CrmError("denied", "触达后台必须持有当前原事务委托，不能构造会话或跨范围");
    return { principal:{tenantId:actor.tenantId,subjectId:actor.subjectId,audience:"operator"},user:proof.user,revalidate:proof.revalidate };
  }}});
  return { delegated,
    async human(tx:Tx,principal:CorePrincipal,action:"read"|"schedule"|"control"|"resume",contactId?:string) {
      if(principal.audience!=="operator") throw new CrmError("denied","有限触达仅接受原运营会话");
      const signed=await input.principals.lock(tx,principal,principal.tenantId),user=await signed.revalidate();
      const code=`crm:outreach-run:${action==="resume"?"control":action}`;
      if(user.isSaasAdmin||!["own","all"].includes(user.dataScope)||!user.permissions.includes(code)) throw new CrmError("denied","缺少本人持续触达动作权");
      await member(tx,user);await binding(tx,user);
      const hash=action==="schedule"||action==="resume"?await delegation(tx,user,contactId):undefined;
      return { user,hash,revalidate:async()=>{
        const current=await signed.revalidate();await member(tx,current);await binding(tx,current);
        if(!current.permissions.includes(code)||current.dataScope!==user.dataScope||hash&&await delegation(tx,current,contactId)!==hash)
          throw new CrmError("denied","持续触达释放或提交前的当前资格已变化");
      }};
    },
    async withDelegate<T>(tx:Tx,tenantId:string,run:CrmOutreachRun,work:(actor:CorePrincipal)=>Promise<T>) {
      const actor:CorePrincipal={tenantId,subjectId:run.ownerId,audience:"operator"};
      return withAutomationDelegate(tx,input.users,{tenantId,userId:run.ownerId,audience:"operator"},async()=>{
        const originals=await tx.$queryRaw<Array<{ownerId:string;value:unknown}>>`SELECT owner_id AS ownerId,value FROM crm_outreach_runs
          WHERE tenant_id=${tenantId} AND id=${run.id} FOR UPDATE`;
        const original=originals[0]&&(typeof originals[0].value==="string"?JSON.parse(originals[0].value):originals[0].value);
        if(originals.length!==1||originals[0].ownerId!==run.ownerId||requestFingerprint(original)!==requestFingerprint(run))
          throw new CrmError("denied","后台执行缺少原已提交委托，不接受自造运行事实");
        const user=await lockCrmServiceMember(tx,input.users,{tenantId,userId:run.ownerId});
        if(await delegation(tx,user,run.contactId)!==run.delegationHash) throw new CrmError("denied","原持续触达委托修订已变化，必须显式重新预览继续");
        const revalidate=async()=>{
          const current=await lockCrmServiceMember(tx,input.users,{tenantId,userId:run.ownerId});
          if(await delegation(tx,current,run.contactId)!==run.delegationHash) throw new CrmError("denied","派发或提交前的原持续触达资格已变化");
          return current;
        };
        proofs.set(tx,{principal:actor,run,user,revalidate});
        try { const result=await work(actor);await revalidate();return result; } finally { proofs.delete(tx); }
      });
    }
  };
}
