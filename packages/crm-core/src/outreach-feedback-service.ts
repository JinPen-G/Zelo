/** 同一服务身份原事务接纳反馈；读原账走当前运营会话。供应商/邮箱识别仍由真实连接器负责。 */
import { BadRequestException, HttpException } from "@nestjs/common";
import type { CorePrincipal } from "@rental-os/core-contracts";
import type { CoreServiceIdentityAuthority, CoreServiceOperationTarget } from "@rental-os/core-contracts/service-identities";
import type { CoreHostSqlClient } from "@rental-os/core-host/mysql";
import type { PlatformCoreTransaction } from "@rental-os/platform-core-host";
import { serviceClock, type ServiceHttpOperation } from "@rental-os/platform-server/service-identities";
import { CrmError, CrmIdSchema, CRM_CORE_ID } from "./contracts";
import { CrmOutreachRelationSchema } from "./outreach-contracts";
import { ReceiveCrmOutreachFeedbackSchema, ReceiveCrmOutreachBounceSchema, CrmOutreachFeedbackQuerySchema,
  CrmOutreachFeedbackPageSchema, type CrmOutreachFeedbackReport } from "./outreach-feedback-contracts";
import { assertCrmOutreachFeedbackScope, crmOutreachFeedbackTarget, CRM_OUTREACH_FEEDBACK_FIELDS, CRM_OUTREACH_FEEDBACK_OPERATIONS,
  type CrmOutreachFeedbackScope, type CrmOutreachFeedbackOperation, type createCrmOutreachFeedbackAuthority } from "./outreach-feedback-platform";
import { MysqlCrmOutreachFeedback } from "./outreach-feedback-mysql";
import { MysqlCrmOutreachPending } from "./outreach-feedback-pending-mysql";
import { CrmOutreachPendingQuerySchema, CrmOutreachPendingPageSchema } from "./outreach-feedback-pending-contracts";

async function serviceResult<T>(work: () => Promise<T>): Promise<T> {
  try { return await work(); }
  catch (error) {
    if (error instanceof CrmError) throw new HttpException({ code: error.code, message: error.message },
      error.code === "denied" ? 403 : error.code === "not_found" ? 404 : 409);
    throw error;
  }
}
export class CrmOutreachFeedbackService<Tx extends PlatformCoreTransaction> {
  readonly services: { authority: CoreServiceIdentityAuthority<Tx>; operations: readonly ServiceHttpOperation<Tx>[] };
  constructor(private readonly input: { database: CoreHostSqlClient<Tx>;
    authorization: ReturnType<typeof createCrmOutreachFeedbackAuthority<Tx>>; configured?: () => boolean }) {
    const validate = (target: CoreServiceOperationTarget) => {
      if (target.coreId !== CRM_CORE_ID || !(CRM_OUTREACH_FEEDBACK_OPERATIONS as readonly string[]).includes(target.operation) || target.version !== 1
        || !target.objectId || target.purpose !== "original_receipt") throw new CrmError("denied", "不是已登记的原邮件反馈");
    };
    const authority: CoreServiceIdentityAuthority<Tx> = { coreId: CRM_CORE_ID,
      operations: CRM_OUTREACH_FEEDBACK_OPERATIONS.map(id => ({ id, version: 1, fields: CRM_OUTREACH_FEEDBACK_FIELDS })),
      assertGrant: (tx, request) => serviceResult(async () => {
        if (!this.configured()) throw new CrmError("denied", "当前宿主未装配受信反馈入口");
        for (const userId of [...new Set([request.managerUserId, request.ownerUserId])].sort())
          await input.authorization.grant(tx, { tenantId: request.tenantId, userId }, request.scope);
      }),
      assertCurrent: (tx, principal, scope, target) => serviceResult(async () => {
        if (!this.configured()) throw new CrmError("denied", "当前宿主未装配受信反馈入口");
        assertCrmOutreachFeedbackScope(scope); validate(target);
        if (target.operation !== scope.operation || scope.objects.mode !== "selected" || !scope.objects.ids.includes(target.objectId!)
          || target.fields.some(field => !scope.fields.includes(field))) throw new CrmError("denied", "反馈不在原服务的对象或字段范围");
        await input.authorization.withService(tx, principal, { customerId: target.objectId! }, scope.operation as CrmOutreachFeedbackOperation, async () => undefined);
      })
    };
    const operations: ServiceHttpOperation<Tx>[] = CRM_OUTREACH_FEEDBACK_OPERATIONS.map(operation => ({
      coreId: CRM_CORE_ID, operation, version: 1,
      parse: value => {
        const parsed = operation.startsWith("outreach.bounce") ? ReceiveCrmOutreachBounceSchema.safeParse(value) : ReceiveCrmOutreachFeedbackSchema.safeParse(value);
        if (!parsed.success) throw new BadRequestException("CRM反馈不符合原消息关联合同");
        const report = parsed.data;
        return { target: crmOutreachFeedbackTarget(report, operation, report.kind === "reply"), value: report };
      },
      invoke: (tx, lease, value) => serviceResult(async () => {
        const report: CrmOutreachFeedbackReport = operation.startsWith("outreach.bounce")
          ? ReceiveCrmOutreachBounceSchema.parse(value) : ReceiveCrmOutreachFeedbackSchema.parse(value);
        if (!("coreId" in lease.scope)) throw new CrmError("denied", "不是CRM反馈服务范围");
        await lease.revalidate();
        await authority.assertCurrent(tx, lease.principal, lease.scope, crmOutreachFeedbackTarget(report, operation, report.kind === "reply"));
        return input.authorization.withService(tx, lease.principal, report, operation, async (revalidate, pendingAvailable) => {
          const at = await serviceClock(tx), pending = pendingAvailable ? new MysqlCrmOutreachPending(tx, lease.principal.tenantId) : undefined;
          if (operation.endsWith(".pending")) {
            if (!pending) throw new CrmError("denied", "当前绑定尚未提供待核报告账");
            const result = await pending.enqueue(lease.principal, report, at);
            await revalidate(); await lease.revalidate(); return result;
          }
          await pending?.assertOriginal(lease.principal, report);
          const result = await new MysqlCrmOutreachFeedback(tx, lease.principal.tenantId).receive(lease.principal, report, at);
          await pending?.resolve(lease.principal, report, result, at);
          await revalidate(); await lease.revalidate(); return result;
        });
      })
    }));
    this.services = { authority, operations };
  }
  private configured() { return this.input.configured?.() === true; }
  query(principal: CorePrincipal, customerId: string, value: unknown) {
    const query = CrmOutreachFeedbackQuerySchema.parse(value), scope = this.scope(customerId, query.contactId);
    return this.input.database.$transaction(tx => this.input.authorization.human(tx, principal, scope, async pendingAvailable => {
      const values = await new MysqlCrmOutreachFeedback(tx, principal.tenantId).list(principal.subjectId, scope, query);
      const rows = values.slice(0, query.limit), last = rows.at(-1);
      return CrmOutreachFeedbackPageSchema.parse({ rows, next: values.length > query.limit && last ? { id: last.id, createdAt: last.recordedAt } : null,
        ingress: this.configured() ? "configured" : "unavailable", pendingRecordsAvailable: pendingAvailable });
    }), { isolationLevel: "ReadCommitted" });
  }
  read(principal: CorePrincipal, customerId: string, id: string, value: unknown) {
    const scope = this.scope(customerId, CrmOutreachRelationSchema.parse(value).contactId); CrmIdSchema.parse(id);
    return this.input.database.$transaction(tx => this.input.authorization.human(tx, principal, scope, async () => {
      const result = await new MysqlCrmOutreachFeedback(tx, principal.tenantId).read(principal.subjectId, scope, id);
      if (!result) throw new CrmError("not_found", "原反馈不在当前本人联系关系范围"); return result;
    }), { isolationLevel: "ReadCommitted" });
  }
  queryPending(principal: CorePrincipal, customerId: string, value: unknown) {
    const query = CrmOutreachPendingQuerySchema.parse(value), scope = this.scope(customerId, query.contactId);
    return this.input.database.$transaction(tx => this.input.authorization.human(tx, principal, scope, async () => {
      const values = await new MysqlCrmOutreachPending(tx, principal.tenantId).list(principal.subjectId, scope, query);
      const rows = values.slice(0, query.limit), last = rows.at(-1);
      return CrmOutreachPendingPageSchema.parse({ rows, next: values.length > query.limit && last ? { id: last.id, createdAt: last.recordedAt } : null,
        ingress: this.configured() ? "configured" : "unavailable" });
    }, true), { isolationLevel: "ReadCommitted" });
  }
  readPending(principal: CorePrincipal, customerId: string, id: string, value: unknown) {
    const scope = this.scope(customerId, CrmOutreachRelationSchema.parse(value).contactId); CrmIdSchema.parse(id);
    return this.input.database.$transaction(tx => this.input.authorization.human(tx, principal, scope, async () => {
      const result = await new MysqlCrmOutreachPending(tx, principal.tenantId).read(principal.subjectId, scope, id);
      if (!result) throw new CrmError("not_found", "原待核报告不在当前本人联系范围"); return result;
    }, true), { isolationLevel: "ReadCommitted" });
  }
  private scope(customerId: string, contactId?: string): CrmOutreachFeedbackScope {
    CrmIdSchema.parse(customerId); if (contactId) CrmIdSchema.parse(contactId); return { customerId, ...(contactId ? { contactId } : {}) };
  }
}
