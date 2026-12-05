/** 交出选择保留当次原预留和运单版本；只读复核不能替代原服务的事务校验。 */
import { ProjectHandoverPreparation, MULTIMODAL_PROJECT_HANDOVER_HTTP } from "../../src/project-handover-contracts";
import type { Waybill } from "../../src/waybills/contracts";
import { executionKey, type CoreRequest } from "./project-selection";
type Preparation = ReturnType<typeof ProjectHandoverPreparation.parse>;
type Target = Preparation["rows"][number];
export const projectDestinationKey = (page: Preparation, target: Target) => JSON.stringify([page.waybillId, page.waybillRevision, target.id, target.revision,
  target.receiverEnterpriseId, target.receiverCommissionId, executionKey(target.receiverExecution)]);
export async function readProjectSending(request: CoreRequest, enterpriseId: string, waybillId: string, offset: number, signal?: AbortSignal) {
  const route = MULTIMODAL_PROJECT_HANDOVER_HTTP.projectHandoverPreparation;
  const result = ProjectHandoverPreparation.parse(await request(`/${route.path.replace(":enterpriseId", enterpriseId).replace(":id", waybillId)}`,
    { signal, params: { offset, limit: 20 } }));
  if (result.waybillId !== waybillId) throw new Error("原交出准备与当前运单不符"); return result;
}
export async function verifyProjectSending(request: CoreRequest, enterpriseId: string, waybill: Waybill, selectedKey: unknown, offset: number) {
  if (!waybill.projectExecution || waybill.operatorEnterpriseId !== enterpriseId || waybill.state !== "arrived") throw new Error("须沿本企业已到达的原项目运单交出");
  const page = await readProjectSending(request, enterpriseId, waybill.id, offset);
  const target = page.rows.find(row => projectDestinationKey(page, row) === selectedKey);
  if (!target || page.waybillRevision !== waybill.revision || target.receiverExecution.projectId !== waybill.projectExecution.projectId
    || target.receiverCommissionId !== (target.receiverExecution.basis.kind === "commission" ? target.receiverExecution.basis.id : null))
    throw new Error("原运单或接收预留版本已变化；输入仍保留，请重新核对并选择");
  return { stationStayId: target.id, receiverEnterpriseId: target.receiverEnterpriseId, receiverCommissionId: target.receiverCommissionId,
    receiverExecution: target.receiverExecution, expectedWaybillRevision: page.waybillRevision };
}
