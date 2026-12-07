/** 报告与内容作业共用原数据库Native登记；报告上下文仍独立核消息权限，不创建作业或授权。 */
import type { CorePrincipal } from "@rental-os/core-contracts";
import type { CoreHostSqlClient } from "@rental-os/core-host/mysql";
import type { SystemUserRow } from "@rental-os/platform-contracts";
import { requestFingerprint } from "@rental-os/platform-contracts/request-fingerprint";
import { assertAutomationTransaction, type AutomationDatabase, type AutomationIdentityReader,
  type AutomationIdentityTransaction } from "@rental-os/platform-server/automation";
import { MultimodalError } from "./contracts";
import { createMysqlMultimodalRepository, createMysqlMultimodalExecution, lockMultimodalTenant,
  type MultimodalSqlTransaction } from "./mysql";
import type { MultimodalAccess } from "./service";
import type { PublishingContext } from "./communications/publishing/ports";
import { createMysqlReportJobNatives } from "./communications/report-jobs/natives";
import type { ReportJobPurpose } from "./communications/report-jobs/ports";

/** 窄仓储只保留SQL合同；本表仅在原数据库回调存活时把同一引用收窄回宿主的实际Native类型。 */
export function createReportJobNativeSource<Native extends MultimodalSqlTransaction & AutomationIdentityTransaction>(
  original: CoreHostSqlClient<Native>
) {
  const current = new WeakMap<MultimodalSqlTransaction, Native>();
  const database: AutomationDatabase<Native> = {
    $transaction<T>(work: (native: Native) => Promise<T>, options?: Parameters<AutomationDatabase<Native>["$transaction"]>[1]) {
      return original.$transaction(async native => {
        assertAutomationTransaction(native);
        if (current.has(native)) throw new MultimodalError("denied", "原数据库事务不能重复登记报告Native");
        current.set(native, native);
        try { return await work(native); }
        finally { current.delete(native); }
      }, { ...options, isolationLevel: "ReadCommitted" });
    }
  };
  const natives = createMysqlReportJobNatives<Native>({ nativeIn: async native => current.get(native) });
  return { database, natives, nativeIn: async (native: MultimodalSqlTransaction) => current.get(native) };
}

export type ReportCoreCurrentAccess = MultimodalAccess & { principal: CorePrincipal };
export function createReportCoreContext<Native extends MultimodalSqlTransaction & AutomationIdentityTransaction>(input: {
  identities: AutomationIdentityReader<Native>;
  accessForUser(native: Native, user: SystemUserRow, purpose: "business" | "original_receipt",
    audience: "operator", permission: "messages:read" | "messages:manage"): Promise<ReportCoreCurrentAccess>;
  original: Pick<Parameters<typeof createMysqlMultimodalExecution<Native>>[1], "audit" | "event" | "publishingEvent">;
}) {
  return async function withContextIn<T>(native: Native, user: SystemUserRow, purpose: ReportJobPurpose,
    work: (context: PublishingContext) => Promise<T>): Promise<T> {
    assertAutomationTransaction(native);
    if (!["prepare", "execute", "read_original_result"].includes(purpose))
      throw new MultimodalError("denied", "报告只接受原准备、执行或结果读取阶段");
    const actor = { tenantId: user.tenantId, userId: user.id }, writable = purpose === "execute";
    const permission = purpose === "read_original_result" ? "messages:read" : "messages:manage";
    const currentAccess = async () => {
      const currentUser = await input.identities.findUserByIdInMysqlTransaction(actor.userId, native);
      if (!currentUser || currentUser.id !== actor.userId || currentUser.tenantId !== actor.tenantId
        || user.id !== actor.userId || user.tenantId !== actor.tenantId)
        throw new MultimodalError("denied", "报告原委托账号或租户已变化");
      const access = await input.accessForUser(native, currentUser,
        purpose === "read_original_result" ? "original_receipt" : "business", "operator", permission);
      if (access.tenantId !== actor.tenantId || access.userId !== actor.userId || access.principal.audience !== "operator"
        || access.principal.tenantId !== actor.tenantId || access.principal.subjectId !== actor.userId)
        throw new MultimodalError("denied", "报告当前Core范围与原委托不符");
      return access;
    };
    const access = await currentAccess(), principal = access.principal, fingerprint = requestFingerprint(access);
    await lockMultimodalTenant(native, actor.tenantId, writable);
    const store = createMysqlMultimodalRepository(native, actor.tenantId, writable, {
      audit: receipt => input.original.audit(native, receipt),
      append: event => {
        if (!input.original.event) throw new MultimodalError("state_conflict", "报告原消息事件参加者未装配");
        return input.original.event(native, event);
      },
      appendPublishing: event => {
        if (!input.original.publishingEvent) throw new MultimodalError("state_conflict", "报告原发布事件参加者未装配");
        return input.original.publishingEvent(native, event);
      }
    });
    const context: PublishingContext = { store, access, principal };
    const assertContext = () => {
      if (context.store !== store || context.access !== access || context.principal !== principal
        || access.principal !== principal || requestFingerprint(access) !== fingerprint)
        throw new MultimodalError("denied", "报告原Core上下文在办理期间变化");
      assertAutomationTransaction(native);
    };
    try {
      assertContext();
      const result = await work(context);
      assertContext();
      if (writable) await store.flushCommunications();
      assertContext();
      if (requestFingerprint(await currentAccess()) !== fingerprint)
        throw new MultimodalError("denied", "报告提交前当前Core范围已变化");
      return result;
    } finally { assertContext(); }
  };
}
