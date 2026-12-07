/** 普通Webhook读取只参加原execution及同一Native；复用实际服务租约、企业批准范围和原计划／消息权威。 */
import type { CorePrincipal } from "@rental-os/core-contracts";
import { requestFingerprint } from "@rental-os/platform-contracts/request-fingerprint";
import type { ServiceIdentitiesApplication } from "@rental-os/platform-server/service-identities";
import { MultimodalError } from "../contracts";
import { multimodalNative } from "../mysql";
import type { MultimodalExecution, MultimodalRepository } from "../service";
import type { CarrierSourceNative } from "../integrations/carrier-sources/ports";
import type { CarrierWebhookOperatorContext } from "../integrations/carrier-webhook-management/ports";
import type { CarrierWebhookResultOptions } from "../integrations/carrier-webhook-results/ports";
import type { CarrierWebhookOriginalResult } from "../integrations/carrier-webhook-results/contracts";
import type { CarrierWebhookOperatorHistoryRead } from "../integrations/carrier-logistics/webhook-read-contracts";
import { createCarrierWebhookReadParticipants, type CarrierWebhookReadParticipantOptions,
  type CarrierWebhookReadParticipants } from "../integrations/carrier-logistics/webhook-read-participants";

export interface CarrierWebhookReadApi {
  original(principal: CorePrincipal, input: unknown): Promise<CarrierWebhookOriginalResult>;
  history(principal: CorePrincipal, input: unknown): Promise<CarrierWebhookOperatorHistoryRead>;
}
export interface CarrierWebhookReadAssemblyHost<Native extends CarrierSourceNative>
  extends Pick<CarrierWebhookReadParticipantOptions<Native>, "principals" | "authentication" | "communication" | "connectionScopes" | "plans"> {
  source: CarrierWebhookResultOptions<Native>;
  /** 薄宿主返回其唯一公共服务身份实例；依赖尚未构造时不能由Core替代。 */
  services(): Pick<ServiceIdentitiesApplication<Native>, "withConnection"> | undefined;
  nativeForStore(store: MultimodalRepository): Native;
}

export function createCarrierWebhookReadAssembly<Native extends CarrierSourceNative>(input: CarrierWebhookReadAssemblyHost<Native>
  & { execution: MultimodalExecution }): CarrierWebhookReadApi {
  const run = <T>(principal: CorePrincipal, work: (reads: CarrierWebhookReadParticipants<Native>, native: Native) => Promise<T>) => {
    if (principal.audience !== "operator") throw new MultimodalError("denied", "Webhook普通读取只接受当前人工会话");
    const principalHash = requestFingerprint(principal);
    return input.execution.run({ principal, permission: "carrier-integrations:read", purpose: "original_receipt",
      write: false, startsNewBusiness: false, targetAudience: "operator" }, async (store, access) => {
      const native = input.nativeForStore(store), services = input.services();
      if (!Object.is(multimodalNative(store), native) || "$transaction" in native || typeof access.revalidate !== "function"
        || access.tenantId !== principal.tenantId || access.userId !== principal.subjectId || !access.principal
        || requestFingerprint(access.principal) !== principalHash)
        throw new MultimodalError("denied", "Webhook读取须保留原仓储、人工主体、权限及Native");
      if (!services || typeof services.withConnection !== "function")
        throw new MultimodalError("state_conflict", "原公共服务租约尚未装配，不能读取Webhook结果");
      const context: CarrierWebhookOperatorContext<Native> = { native, tenantId: access.tenantId, store, access, principal };
      const accessHash = requestFingerprint(access), revalidate = access.revalidate, query = native.$queryRaw, execute = native.$executeRaw;
      const assert = () => {
        if ("$transaction" in native || native.$queryRaw !== query || native.$executeRaw !== execute
          || context.store !== store || context.access !== access || context.principal !== principal
          || !Object.is(multimodalNative(store), native) || requestFingerprint(principal) !== principalHash
          || requestFingerprint(input.principals.current()) !== principalHash || requestFingerprint(access) !== accessHash
          || access.revalidate !== revalidate || input.services() !== services)
          throw new MultimodalError("denied", "Webhook原读取上下文、主体或服务实例已变化");
      };
      assert();
      const reads = createCarrierWebhookReadParticipants({ ...input,
        authentication: { async findUserByIdInMysqlTransaction(id, transaction) {
          assert();
          if (transaction !== native || id !== principal.subjectId)
            throw new MultimodalError("denied", "Webhook人工读取不能借其他主体或事务");
          const user = await input.authentication.findUserByIdInMysqlTransaction(id, transaction);
          assert(); return user;
        } }, async contextIn(transaction, current) {
          assert();
          if (transaction !== native || requestFingerprint(current) !== principalHash)
            throw new MultimodalError("denied", "Webhook复权离开原人工执行上下文");
          await revalidate.call(access);
          assert(); return context;
        }, services: { withConnection(transaction, connection, target, assertBinding, workInLease) {
          assert();
          if (transaction !== native) throw new MultimodalError("denied", "Webhook服务租约须参加同一原Native");
          return services.withConnection(transaction, connection, target, assertBinding, workInLease);
        } }
      });
      const value = await work(reads, native);
      assert(); return value;
    });
  };
  // 每次只捕获本次原execution的上下文；不跨请求保留身份、权限或Native，内部源收据不提供HTTP出口。
  return {
    original: (principal, value) => run(principal, (reads, native) => reads.operator.originalIn(native, value)),
    history: (principal, value) => run(principal, (reads, native) => reads.operator.historyIn(native, value))
  };
}
