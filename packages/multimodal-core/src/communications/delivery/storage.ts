/** 短信日志、独立收据及审计加入根仓储的原Native；旧公共操作索引未兼容时明确拒绝，不伪造企业或旧域结果。 */
import { MultimodalError, type Enterprise } from "../../contracts";
import type { MultimodalSqlTransaction } from "../../mysql";
import { MysqlSmsRepository } from "./mysql";
import { createSmsOperations } from "./operations";
import type { StoredSmsReceipt } from "./ports";

export function createSmsDeliveryRepository(native: MultimodalSqlTransaction, tenantId: string, writable: boolean,
  original: { enterprise(id: string): Promise<Enterprise | undefined>; audit(receipt: StoredSmsReceipt): Promise<void> }): MysqlSmsRepository {
  const operations = createSmsOperations(native, tenantId, writable, {
    enterprise: (current, tenant, id) => {
      if (current !== native || tenant !== tenantId) throw new MultimodalError("denied", "短信企业查询必须参加原事务");
      return original.enterprise(id);
    },
    audit: (current, receipt) => {
      if (current !== native) throw new MultimodalError("denied", "短信审计必须参加原事务");
      return original.audit(receipt);
    }
  });
  return new MysqlSmsRepository(native, tenantId, writable, {
    operation: id => operations.operation(id),
    saveReceipt: receipt => {
      if (receipt.enterpriseId === null) throw new MultimodalError("state_conflict", "公共短信原操作索引尚未兼容独立收据，请保留原站内通知");
      return operations.saveReceipt(receipt);
    }
  });
}
