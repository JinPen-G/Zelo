/** 将原承运读取与委托事件组合为唯一服务权威；仅参加宿主原事务，不创建身份或发送器。 */
import type { ServiceIdentityParticipants } from "@rental-os/platform-server/service-identities";
import { MultimodalError } from "./contracts";
import { createMysqlMultimodalRepository, lockMultimodalTenant, type MultimodalSqlTransaction } from "./mysql";
import { createCarrierWebhooks, type CarrierWebhookOptions } from "./integrations/carrier-webhooks";
import { createCarrierWebhookResultReader } from "./integrations/carrier-webhook-results/service";
import { createCarrierWebhookResultOperation } from "./integrations/carrier-webhook-result-http";
import type { CarrierSourceNative } from "./integrations/carrier-sources/ports";

export function composeCarrierWebhookHost<Tx extends CarrierSourceNative & MultimodalSqlTransaction>(input: {
  participants: ServiceIdentityParticipants<Tx>;
  authentication: CarrierWebhookOptions<Tx>["authentication"];
  assertBoundIn(native: Tx, tenantId: string): Promise<void>;
}) {
  const parents = input.participants.cores.filter(value => value.coreId === "multimodal");
  if (parents.length !== 1) throw new MultimodalError("state_conflict", "委托事件需要唯一原多式联运服务权威");
  const joinIn: CarrierWebhookOptions<Tx>["joinIn"] = async (native, tenantId) => {
    if ("$transaction" in native) throw new MultimodalError("denied", "委托Webhook必须参加原事务");
    await input.assertBoundIn(native, tenantId);
    await lockMultimodalTenant(native, tenantId, false);
    return { native, tenantId, store: createMysqlMultimodalRepository(native, tenantId) };
  };
  const webhooks = createCarrierWebhooks<Tx>({ authentication: input.authentication, joinIn });
  const results = createCarrierWebhookResultReader({ connector: webhooks.connector, joinIn });
  const operation = createCarrierWebhookResultOperation(results);
  if (input.participants.operations.some(value => value.coreId === operation.coreId
    && value.operation === operation.operation && value.version === operation.version))
    throw new MultimodalError("state_conflict", "原委托Webhook结果入口重复登记");
  return { connector: webhooks.connector, participants: { ...input.participants,
    cores: input.participants.cores.map(value => value === parents[0] ? webhooks.composeAuthority(value) : value),
    operations: [...input.participants.operations, operation] } };
}
