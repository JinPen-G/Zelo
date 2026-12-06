/** 复核原operations索引，只读已有收据；结果投影仍由所属领域提供。 */
import type { AutomationTransaction } from "@rental-os/platform-server/automation";
import { OutboundDomainReceipt } from "./contracts";
import { fail } from "../carriers/rules";
export async function originalReceiptIndexIn(native: AutomationTransaction, tenantId: string, operationId: string) {
  const rows = await native.$queryRaw<Array<{ actorId: string; fingerprint: string; enterpriseId: string }>>`
    SELECT actor_id AS actorId,fingerprint,enterprise_id AS enterpriseId FROM multimodal_operations
    WHERE tenant_id=${tenantId} AND operation_id=${operationId}`;
  if (!rows.length) return undefined;
  if (rows.length !== 1) return fail("state_conflict", "原业务收据索引重复");
  return OutboundDomainReceipt.parse({ tenantId, operationId, ...rows[0] });
}
