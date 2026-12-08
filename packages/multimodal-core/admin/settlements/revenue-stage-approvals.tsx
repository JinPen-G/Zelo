/** 从原已提供服务节点核准阶段净额；复用普通表单、当前权限和原号恢复，不发出资金或确认收入。 */
import { useRef, useState, type ComponentType } from "react";
import type { z } from "zod";
import type { CoreAdminContribution } from "@rental-os/core-contracts";
import { Alert, CorePage, Form, Input, QueryState, Select, UnsavedChangesGuard, useCoreForm, useCoreRequest, useCoreSession,
  type CoreAdminPageAction } from "@rental-os/platform-admin/core";
import { DataTableMoney, FormSection, ListSection, RecordFacts, Table } from "@rental-os/platform-admin/ui";
import { ChargeSchema, SettlementId, type Charge } from "../../src/settlements/contracts";
import { ConfirmRevenueStageApproval, RevenueStageApprovalLookup, RevenueStageApprovalReceipt } from "../../src/settlements/revenue-stage-approvals/contracts";
import { useMultimodalOriginalOperation, transportOperationFailure } from "../transport-resources/operation";
import { at, destination, permit, settlementPath, useSettlementNavigation } from "./shared";
import { revenueStageApprovalPageId as page, useRevenueStageApprovalView } from "./revenue-stage-picker";

const fields = ConfirmRevenueStageApproval.omit({ operationId: true, sourceFingerprint: true });
const locator = ConfirmRevenueStageApproval.pick({ operationId: true, performanceId: true, sourceFingerprint: true }).strip();
type Values = z.infer<typeof fields>;
function RevenueStageApprovalPage() {
  const { params } = useSettlementNavigation(), { queryKey } = useCoreRequest();
  return <RevenueStageApprovalEditor key={JSON.stringify([queryKey, params])} />;
}
function RevenueStageApprovalEditor() {
  const { params, can } = useSettlementNavigation(), session = useCoreSession();
  const enterpriseId = SettlementId.parse(params.enterpriseId), chargeId = SettlementId.parse(params.chargeId), tenantId = session.data?.tenantId;
  const { query, current, readable } = useRevenueStageApprovalView(enterpriseId, chargeId), writable = readable && can("settlements:revenue");
  const path = settlementPath(enterpriseId, `charges/${chargeId}/revenue-stage-approvals`), [form] = Form.useForm<Values>();
  const selected = Form.useWatch("performanceId", form), currentRead = useRef(readable), issued = useRef<z.infer<typeof locator> | undefined>(undefined);
  currentRead.current = readable;
  const [reviewed, setReviewed] = useState<{ performanceId: string; sourceFingerprint: string }>();
  const operation = useMultimodalOriginalOperation<RevenueStageApprovalReceipt>({ module: "revenue-stage-approval", receipt(input) {
    if (!currentRead.current) throw new DOMException("当前阶段收入读取权已变化", "AbortError");
    const receipt = RevenueStageApprovalReceipt.parse(input), command = issued.current, value = receipt.value;
    if (receipt.tenantId !== tenantId || receipt.enterpriseId !== enterpriseId || value.tenantId !== tenantId || value.enterpriseId !== enterpriseId
      || value.chargeId !== chargeId || receipt.operationId !== value.operationId || !command || command.operationId !== receipt.operationId
      || command.performanceId !== value.performanceId || command.sourceFingerprint !== value.sourceFingerprint)
      throw new Error("原核准收据与费用、阶段或本次原号不一致");
    return receipt;
  }, lookup: input => RevenueStageApprovalLookup.parse(input), identity(receipt) {
    return { id: receipt.value.chargeId, tenantId: receipt.tenantId, enterpriseId: receipt.enterpriseId, subjectId: receipt.value.approvedBy };
  }, recovery: { command(input) { const value = locator.parse(input); issued.current = value; return value; },
    lookup: (read, operationId) => read(`${path}/operations/${operationId}`) } }, chargeId, enterpriseId);
  const choice = current?.choices.find(value => value.source.id === selected), receipt = readable ? operation.receipt : undefined;
  const changed = Boolean(reviewed && current && (!choice || choice.source.id !== reviewed.performanceId || choice.sourceFingerprint !== reviewed.sourceFingerprint));
  const locked = !writable || !current || operation.unknown || operation.busy || !operation.ready || Boolean(receipt);
  const editor = useCoreForm({ form, permissions: permit("settlements:revenue"), disabled: locked || !choice || !reviewed || changed,
    onSave: async input => {
      if (locked || !choice || !reviewed || changed || input.performanceId !== choice.source.id || !session.isCurrent("multimodal") || !can("settlements:revenue"))
        throw new Error("请重新选择并核对原阶段节点");
      const raw = input.maximumRecognizableNet.trim();
      if (!/^(0|[1-9]\d{0,23})(\.\d{1,2})?$/.test(raw)) throw new Error("请填写有效净额，最多两位小数");
      const [whole, fraction = ""] = raw.split(".");
      const values = fields.parse({ ...input, maximumRecognizableNet: `${whole}.${fraction.padEnd(2, "0")}` });
      return operation.execute(path, { ...values, sourceFingerprint: reviewed.sourceFingerprint });
    } });
  const actions: CoreAdminPageAction<Values>[] = [
    { id: "back", kind: "navigate", label: "返回原费用", slot: "navigation", to: destination("settlement-detail", { enterpriseId, kind: "charges", recordId: chargeId }) },
    { id: "refresh", kind: "command", label: "刷新原阶段及净额", slot: "tools", intent: "refresh", permissions: permit("settlements:read"),
      disabled: !readable || operation.busy || editor.busy, execute: () => query.refetch({ throwOnError: true }) }
  ];
  if (operation.unknown) actions.push({ id: "recover", kind: "command", label: "核对原核准结果", permissions: permit("settlements:read"),
    disabled: !readable || !operation.ready || operation.busy, execute: async () => { const value = await operation.reconcile(); editor.markClean(); return value; } });
  else if (receipt) actions.push({ id: "continue", kind: "command", label: "继续核准其他阶段", permissions: permit("settlements:revenue"), disabled: !writable,
    execute: async () => { await query.refetch({ throwOnError: true }); form.resetFields(); setReviewed(undefined); operation.prepareNext(); editor.markClean(); } });
  else actions.push({ id: "confirm", kind: "save", label: "确认已核实的阶段净额", permissions: permit("settlements:revenue"), emphasis: "primary",
    disabled: locked || !choice || !reviewed || changed || choice.maximumRecognizableNet === null, form, onSave: editor.submit });

  return <Form form={form} layout="vertical" {...editor.formProps}>
    <UnsavedChangesGuard dirty={editor.dirty || operation.unknown} busy={editor.busy || operation.busy} />
    <CorePage<Values> title="核准阶段收入净额" actions={actions}>
      <QueryState loading={query.isPending && readable} error={query.error} onRetry={() => query.refetch({ throwOnError: true })}>{null}</QueryState>
      {operation.unknown && <Alert type="warning" title="核准结果待核对" description="按原操作号读取结果后再继续。" />}
      {Boolean(operation.failure || editor.error) && <Alert type="error" title="本次阶段核准未能继续" description={transportOperationFailure(operation.failure || editor.error)} />}
      {receipt && <Alert type="success" title={`已核准阶段净额 ${receipt.value.maximumRecognizableNet} 元`} description="收入确认仍从原费用办理；核准不确认收款或开票。" />}
      {current && <>
        <FormSection title="原费用及净额"><RecordFacts items={[
          { key: "charge", label: "原费用", value: current.chargeName },
          { key: "net", label: "当前原费用净额", value: <DataTableMoney formatted={`CNY ${current.net}`} /> },
          { key: "available", label: "尚未分配的核准净额", value: current.availableForApprovalNet === null ? "尚待核实" : <DataTableMoney formatted={`CNY ${current.availableForApprovalNet}`} /> }
        ]} /></FormSection>
        {current.reasons.length > 0 && <Alert type="info" title="原阶段及金额依据待核实" description={current.reasons.join("；")} />}
        {!receipt && <FormSection title="本次财务核准">
          <Form.Item name="performanceId" label="原已提供服务节点" rules={[{ required: true }]}><Select disabled={locked} allowClear
            options={current.choices.map(value => ({ value: value.source.id, label: `${at(value.source.completedAt)} · ${value.source.kind === "service_delivery" ? "客户验收" : value.source.kind === "transport_delivery" ? "实际签收" : "实际交接"}` }))}
            onSelect={id => { const value = current.choices.find(value => value.source.id === id); if (value) setReviewed({ performanceId: value.source.id, sourceFingerprint: value.sourceFingerprint }); }} /></Form.Item>
          {choice && <RecordFacts items={[
            { key: "maximum", label: "本节点最高可核准净额", value: choice.maximumRecognizableNet === null ? "尚待核实" : <DataTableMoney formatted={`CNY ${choice.maximumRecognizableNet}`} /> },
            { key: "recognized", label: "本节点已有确认净额", value: <DataTableMoney formatted={`CNY ${choice.recognizedNet}`} /> },
            { key: "basis", label: "原服务确认依据", value: choice.evidence, wide: true }
          ]} />}
          {changed && <Alert type="warning" title="原阶段或金额来源已变化" description="保留本次输入，重新选中原阶段并核对后保存。" />}
          <Form.Item name="maximumRecognizableNet" label="核准的阶段累计净额（元）" rules={[{ required: true }]}><Input disabled={locked} inputMode="decimal" maxLength={27} /></Form.Item>
          <Form.Item name="decisionReference" label="财务核准单号及行号" rules={[{ required: true }]}><Input disabled={locked} maxLength={160} /></Form.Item>
          <Form.Item name="reason" label="阶段金额核准说明" rules={[{ required: true }]}><Input disabled={locked} maxLength={300} /></Form.Item>
          <Form.Item name="evidence" label="原条款及已提供阶段金额凭据" rules={[{ required: true }]}><Input.TextArea disabled={locked} rows={3} maxLength={2000} /></Form.Item>
        </FormSection>}
        <ListSection title="已核准的不可变阶段依据"><Table rowKey={row => row.value.id} pagination={false} dataSource={current.approvals} columns={[
          { title: "核准单号", render: (_value, row) => row.value.decisionReference },
          { title: "阶段累计净额（元）", render: (_value, row) => row.value.maximumRecognizableNet },
          { title: "当前可确认净额（元）", render: (_value, row) => row.availableNet ?? "尚待核实" },
          { title: "核准时间", render: (_value, row) => at(row.value.approvedAt) },
          { title: "核准凭据", render: (_value, row) => row.value.evidence }
        ]} /></ListSection>
      </>}
    </CorePage>
  </Form>;
}
export function revenueStageApprovalPages(): CoreAdminContribution<ComponentType>["pages"] {
  return [{ id: page, path: "/enterprises/:enterpriseId/settlements/charges/:chargeId/revenue-stage-approvals", title: "核准阶段收入净额",
    parent: "settlements-enterprise", permissions: permit("settlements:read"), component: RevenueStageApprovalPage }];
}
export const createPages = revenueStageApprovalPages;
export function revenueStageApprovalAction(enterpriseId: string, input: Charge): Extract<CoreAdminPageAction<unknown>, { kind: "navigate" }> | undefined {
  const value = ChargeSchema.parse(input);
  if (value.enterpriseId !== enterpriseId || value.direction !== "receivable" || value.state !== "confirmed" || !["order", "service"].includes(value.source.kind)) return;
  return { id: "revenue-stage-approval", kind: "navigate", label: "核准阶段收入净额", permissions: permit("settlements:read"), to: destination(page, { enterpriseId, chargeId: value.id }) };
}
