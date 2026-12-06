/** 原绑定收据参加者的同Native包装；公共NULL索引未兼容时拒绝保存，不创建仓储、连接或事务。 */
import { MultimodalError } from "../contracts";
import type { Enterprise } from "../enterprise-contracts";
import type { MultimodalSqlTransaction } from "../mysql";
import { createKnowledgeBindingOperations } from "./operations";
import type { BindingOperations, StoredBindingReceipt } from "./ports";

export function createKnowledgeBindingStorageOperations(native: MultimodalSqlTransaction, tenantId: string, writable: boolean,
  original: { enterprise(id: string): Promise<Enterprise | undefined>; audit(receipt: StoredBindingReceipt): Promise<void> }): BindingOperations {
  if (!original || typeof original.enterprise !== "function" || typeof original.audit !== "function")
    throw new MultimodalError("state_conflict", "原知识绑定企业或审计参加者尚未装配");
  const operations = createKnowledgeBindingOperations(native, tenantId, writable, {
    enterprise: (current, tenant, id) => {
      if (current !== native || tenant !== tenantId) throw new MultimodalError("denied", "知识绑定企业查询必须参加原租户事务");
      return original.enterprise(id);
    },
    audit: (current, receipt) => {
      if (current !== native || receipt.tenantId !== tenantId) throw new MultimodalError("denied", "知识绑定审计必须参加原租户事务");
      return original.audit(receipt);
    }
  });
  return {
    operation: id => operations.operation(id),
    saveReceipt: receipt => {
      // 只读沿原参加者拒绝；可写公共收据先拦下，不能靠伪造企业或旧域结果通过030。
      if (writable && receipt.enterpriseId === null)
        throw new MultimodalError("state_conflict", "公共知识绑定原操作索引尚未兼容独立收据，请按原操作号核对");
      return operations.saveReceipt(receipt);
    }
  };
}
