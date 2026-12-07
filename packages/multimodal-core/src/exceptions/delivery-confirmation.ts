/** 已核签收共用原数量提交点；调用者先完成本人签署或纸签异体核验，本方法不提供独立授权/事务入口。 */
import type { z } from "zod";
import type { Order } from "../orders/contracts";
import { DeliverySchema, type Delivery, type DeliveryProxy, type DeliverySignature, type ExceptionRecord } from "./contracts";
import type { ExceptionsWorkflow } from "./context";
import type { ExceptionCargoTransactions } from "./ledger";
import type { ExceptionsContext } from "./ports";

export async function commitDeliveryConfirmationIn(workflow: ExceptionsWorkflow, cargo: ExceptionCargoTransactions, context: ExceptionsContext,
  order: Order, previous: Delivery, actorEnterpriseId: string | null, operationId: string, signature: z.infer<typeof DeliverySignature>,
  actual: Delivery["actual"], evidence: string, action: "confirm_delivery" | "verify_delivery_proxy", proxy?: DeliveryProxy) {
  const result = await cargo.confirmIn(context, order, previous, actual, operationId, signature.signedAt, evidence);
  const value = DeliverySchema.parse({ ...previous, ...workflow.stamp(context, order, previous.operatorEnterpriseId, previous), state: "confirmed",
    actual, signature, ...(proxy ? { proxy } : {}), movementId: result.movementId,
    deliveredPositionIds: result.deliveredPositionIds, incidentIds: result.incidents.map(incident => incident.id) });
  const records: ExceptionRecord[] = [{ kind: "delivery", value }, ...result.incidents.map(incident => ({ kind: "incident" as const, value: incident }))];
  for (const record of records) await context.store.exceptions.save(record, record.value.revision - 1);
  const receipt = workflow.result(context, order, actorEnterpriseId, operationId, action, records);
  await workflow.event(context, receipt, "delivery_confirmed", evidence); return receipt;
}
