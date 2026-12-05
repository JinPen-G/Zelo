/** 商户核验参加唯一操作账和原审计；保存企业快照，跨领域操作号不能复用。 */
import { MultimodalError } from "./contracts";
import type { MultimodalSqlTransaction } from "./mysql";
import type { Enterprise } from "./enterprise-contracts";
import type { StoredOperationReceipt } from "./service";
import { decodeMerchantVerificationReceipt, MysqlMerchantVerificationRepository } from "./integrations/merchant-verification/mysql";
type Row = Parameters<typeof decodeMerchantVerificationReceipt>[2];
export function createMerchantVerificationRepository(tx: MultimodalSqlTransaction, tenantId: string, writable: boolean,
  original: { enterprise(id: string): Promise<Enterprise | undefined>; audit(value: StoredOperationReceipt): Promise<void> }) {
  const operation = async (operationId: string) => {
    const rows = await tx.$queryRaw<Row[]>`SELECT actor_id AS actorId,fingerprint,enterprise_id AS enterpriseId,result,
      merchant_verification_result AS merchantVerificationResult FROM multimodal_operations
      WHERE tenant_id=${tenantId} AND operation_id=${operationId}`;
    if (!rows[0]) return { status: "absent" as const };
    const receipt = decodeMerchantVerificationReceipt(tenantId, operationId, rows[0]);
    return receipt ? { status: "recorded" as const, receipt } : { status: "other" as const };
  };
  return new MysqlMerchantVerificationRepository(tx, tenantId, writable, { operation, async saveReceipt(value) {
    if (!writable || value.tenantId !== tenantId) throw new MultimodalError("denied", "当前事务不能写入商户核验原收据");
    const enterprise = await original.enterprise(value.enterpriseId);
    if (!enterprise || enterprise.tenantId !== tenantId) throw new MultimodalError("not_found", "原企业不存在");
    decodeMerchantVerificationReceipt(tenantId, value.operationId, { actorId: value.actorId, fingerprint: value.fingerprint,
      enterpriseId: enterprise.id, result: enterprise, merchantVerificationResult: value });
    if ((await operation(value.operationId)).status !== "absent") throw new MultimodalError("operation_conflict", "原操作号已用于其他办理");
    await tx.$executeRaw`INSERT INTO multimodal_operations (tenant_id,operation_id,actor_id,fingerprint,enterprise_id,result,merchant_verification_result)
      VALUES (${tenantId},${value.operationId},${value.actorId},${value.fingerprint},${enterprise.id},${JSON.stringify(enterprise)},${JSON.stringify(value)})`;
    await original.audit(value);
  } });
}
