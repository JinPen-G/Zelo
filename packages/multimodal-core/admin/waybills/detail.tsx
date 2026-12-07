/** 分派、装卸及发到沿原对象版本和公共确认；未知结果仅核原收据，实际发生时间不从页面猜测。 */
import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button, CorePage, Form, ListSection, QueryState, Select, Table, UnsavedChangesGuard, useCoreForm, useCoreRequest, type CoreAdminPageAction } from "@rental-os/platform-admin/core";
import { FormSection, RecordDetailLayout } from "@rental-os/platform-admin/ui";
import { AssignWaybill, LoadWaybill, TripCapacityOptions, TripOccurrence, WaybillAction, WaybillCargoOptions, WaybillDocumentsProjection, WaybillRecordSchema } from "../../src/waybills/contracts";
import { dateField, destination, documentTypes, noteField, OccurrenceFields, options, permit, quantityField, textField, unitLabels, useWaybillOperation, useWaybillsNavigation, WaybillFacts, WaybillFeedback, WaybillRecordChoice, waybillStates } from "./shared";
import { BookingDetailPage } from "./bookings";

type Values = Record<string, unknown>;
export function WaybillDetailPage() { const { params } = useWaybillsNavigation(); return params.kind === "booking" ? <BookingDetailPage key={`${params.enterpriseId}:${params.recordId}`} /> : <WaybillDetail key={`${params.enterpriseId}:${params.kind}:${params.recordId}`} />; }
function WaybillDetail() {
  const { params, can, navigate } = useWaybillsNavigation(), { enterpriseId, kind, recordId } = params, { request, queryKey } = useCoreRequest(), [form] = Form.useForm<Values>();
  const [action, setAction] = useState<string>(), capacityBasis = useRef<string | undefined>(undefined), operation = useWaybillOperation(recordId, enterpriseId);
  const query = useQuery({ queryKey: [...queryKey, "waybill-detail", enterpriseId, kind, recordId], meta: { liveRefresh: false }, queryFn: async ({ signal }) => {
    const record = WaybillRecordSchema.parse(await request(`/enterprises/${enterpriseId}/transport-execution/${kind}/${recordId}`, { signal }));
    if (record.kind !== kind || record.value.id !== recordId) throw new Error("原运输对象不符"); return record;
  } });
  const record = query.data, value = record?.value, operator = value && ("operatorEnterpriseId" in value ? value.operatorEnterpriseId : value.enterpriseId) === enterpriseId;
  const documents = useQuery({ queryKey: [...queryKey, "waybill-documents", enterpriseId, recordId], enabled: kind === "waybill", queryFn: async ({ signal }) =>
    WaybillDocumentsProjection.parse(await request(`/enterprises/${enterpriseId}/waybills/${recordId}/documents`, { signal })) });
  const cargo = useQuery({ queryKey: [...queryKey, "waybill-cargo-options", enterpriseId, recordId], enabled: action === "assign", meta: { liveRefresh: false }, queryFn: async ({ signal }) =>
    WaybillCargoOptions.parse(await request(`/enterprises/${enterpriseId}/waybills/${recordId}/cargo-options`, { signal })) });
  const tripId = Form.useWatch("tripId", form) as string | undefined;
  const capacities = useQuery({ queryKey: [...queryKey, "waybill-capacity-options", enterpriseId, tripId], enabled: action === "assign" && Boolean(tripId), meta: { liveRefresh: false }, queryFn: async ({ signal }) =>
    TripCapacityOptions.parse(await request(`/enterprises/${enterpriseId}/trips/${tripId}/capacity-options`, { signal })) });
  useEffect(() => {
    if (action !== "assign" || !capacities.data || capacities.data.tripId !== tripId) return;
    const key = `${tripId}:${capacities.data.revision}`; if (capacityBasis.current === key) return;
    form.setFieldValue("capacities", capacities.data.rows.flatMap(value => value.dimensions.map(dimension => ({ target: value.target, unit: dimension.unit, quantity: null })))); capacityBasis.current = key;
  }, [action, tripId, capacities.data]);
  const available: Record<string, string> = {};
  if (operator && record?.kind === "waybill") {
    if (record.value.state === "draft" && can("waybills:manage")) Object.assign(available, { assign: "分派货物与趟次", cancel: "取消本运单", "delete-draft": "删除未使用草稿" });
    if (record.value.state === "planned") { if (can("waybills:execute")) available.load = "确认实际装载"; if (can("waybills:manage")) available.cancel = "取消并释放预留"; }
    if (record.value.state === "loaded" && can("waybills:execute")) available.unload = "未发货物卸回原节点";
  }
  if (operator && record?.kind === "trip") {
    if (record.value.state === "draft" && can("waybills:manage")) available.schedule = "确认资源预留";
    if (can("waybills:execute")) {
      if (["draft", "scheduled"].includes(record.value.state)) available.cancel = "取消未发趟次";
      if (record.value.state === "scheduled") available.depart = "登记实际发运";
      if (record.value.state === "departed") available.arrive = "登记实际到达";
      if (record.value.state === "arrived") available.finish = "结束趟次并释放资源";
    }
  }
  const permission = ["assign", "schedule", "delete-draft"].includes(action ?? "") || kind === "waybill" && action === "cancel" ? "waybills:manage" : "waybills:execute";
  const unavailable = !record || Boolean(query.error) || query.isFetching || operation.busy || operation.unknown || Boolean(operation.receipt) || !operation.ready;
  const editor = useCoreForm({ form, permissions: permit(permission), disabled: unavailable, onSave: async () => {
    if (!record || !action || !available[action] || unavailable) throw new Error("当前对象或动作不可办理");
    const values = form.getFieldsValue(true), base = { operationId: crypto.randomUUID(), expectedRevision: record.value.revision, evidence: values.evidence };
    const path = `/enterprises/${enterpriseId}/${kind === "waybill" ? "waybills" : "trips"}/${recordId}/${action}`;
    if (action === "assign") {
      if (!cargo.data || cargo.error || cargo.isFetching || cargo.data.revision !== record.value.revision || !capacities.data || capacities.error || capacities.isFetching) throw new Error("请读取当前货物和趟次容量后分派");
      return operation.execute(path, AssignWaybill.parse({ ...base, tripId, bookingId: values.bookingId ?? null, expectedTripRevision: capacities.data.revision, capacities: values.capacities,
        allocations: (values.allocations as Array<{ positionId: string; quantity: string }>).map(allocation => { const position = cargo.data!.rows.find(value => value.positionId === allocation.positionId);
          return { ...allocation, expectedRevision: position?.revision, lineId: position?.lineId }; }) }));
    }
    if (["load", "unload", "depart", "arrive"].includes(action)) {
      const occurrence = { ...values.occurrence as object, evidence: values.evidence };
      return operation.execute(path, action === "load" ? LoadWaybill.parse({ ...base, occurrence, measurements: values.measurements }) : TripOccurrence.parse({ ...base, occurrence }));
    }
    return operation.execute(path, WaybillAction.parse(base));
  } });
  const disabled = unavailable || editor.busy;
  const actions: CoreAdminPageAction<Values>[] = [{ id: "back", kind: "navigate", label: "运单与调度", slot: "navigation", to: destination("waybills-enterprise", { enterpriseId }) }];
  if (record?.kind === "waybill") {
    if (record.value.enterpriseId === enterpriseId) actions.push({ id: "order", kind: "navigate", label: "原主合同", permissions: permit("orders:read"), to: destination("orders-detail", { enterpriseId, kind: "order", recordId: record.value.orderId }) },
      { id: "plan", kind: "navigate", label: "运输计划与货物", permissions: permit("plans:read"), to: record.value.projectExecution
        ? destination("transport-project-plans", { enterpriseId, projectId: record.value.projectExecution.projectId }) : destination("transport-plans-order", { enterpriseId, orderId: record.value.orderId }) });
    if (operator && record.value.reverseExecution && record.value.state === "arrived") actions.push({ id: "reverse-return-handover", kind: "navigate", label: "最终退回交出",
      permissions: permit("exceptions:read"), to: destination("exceptions-reverse-return-handover", { enterpriseId, waybillId: recordId }) });
    if (record.value.commissionId) actions.push({ id: "commission", kind: "navigate", label: "原分段委托", permissions: permit("plans:read"), to: destination(record.value.enterpriseId === enterpriseId ? "transport-plans-detail" : "transport-plans-received", { enterpriseId, kind: "commission", recordId: record.value.commissionId }) });
    if (operator && record.value.tripId) {
      actions.push({ id: "trip", kind: "navigate", label: "本趟发到办理", to: destination("waybills-detail", { enterpriseId, kind: "trip", recordId: record.value.tripId }) });
      if (["loaded", "departed"].includes(record.value.state)) actions.push({ id: "event-draft", kind: "navigate", label: "准备整趟物流材料",
        disabled: unavailable || editor.busy || editor.dirty, permissions: permit("waybills:execute"), to: destination("transport-event-draft-create", {
          enterpriseId, waybillId: record.value.id, eventKind: record.value.state === "loaded" ? "depart" : "arrive"
        }) });
    }
  }
  if (operator && value?.state === "draft" && (kind === "waybill" || kind === "trip")) actions.push({ id: "edit", kind: "navigate", label: "编辑草稿", permissions: permit("waybills:manage"), to: destination("waybills-edit", { enterpriseId, kind, recordId, commissionId: record?.kind === "waybill" ? record.value.commissionId ?? "none" : "none" }) });
  if (operation.unknown) actions.push({ id: "reconcile", kind: "command", label: "核对原办理", execute: async () => { const result = await operation.reconcile(); editor.markClean(); return result; } });
  else if (operation.receipt) actions.push({ id: "reload", kind: "command", label: "读取当前版本继续办理", execute: async () => { await query.refetch({ throwOnError: true }); operation.prepareNext(); form.resetFields(); setAction(undefined); capacityBasis.current = undefined; editor.markClean(); } });
  else if (action && available[action]) actions.push({ id: "execute", kind: "command", label: available[action], permissions: permit(permission), disabled, pending: editor.busy, emphasis: "primary",
    confirmation: `确认${available[action]}？请核对实际对象、数量、时间及原凭证。到达不代替交接，已装载占用不会因计划到期自动释放。`, execute: async () => { const result = await editor.submit(await form.validateFields()); editor.markClean(); return result; } });
  return <Form form={form} layout="vertical" {...editor.formProps}><UnsavedChangesGuard dirty={editor.dirty || operation.unknown} busy={editor.busy || operation.busy} />
    <RecordDetailLayout title="运输执行办理" status={value ? waybillStates[value.state] : undefined} onBack={() => navigate("waybills-enterprise", { enterpriseId })}
      header={<CorePage<Values> title="运输执行办理" actions={actions}>{null}</CorePage>}>
      <WaybillFeedback operation={operation} error={editor.error} /><QueryState loading={query.isPending} error={query.error} onRetry={() => query.refetch({ throwOnError: true })}>{record && <WaybillFacts record={record} />}</QueryState>
      {kind === "waybill" && <ListSection title="本运单承运原始单据"><QueryState loading={documents.isPending} error={documents.error} onRetry={() => documents.refetch({ throwOnError: true })}>
        <Table rowKey="id" pagination={false} dataSource={documents.data?.rows ?? []} columns={[{ title: "原单号", dataIndex: "number" }, { title: "类型", dataIndex: "documentType", render: value => documentTypes[value as keyof typeof documentTypes] },
          { title: "真实签发方", dataIndex: "issuer" }, { title: "本单分配", key: "cargo", render: (_, value) => value.allocations.flatMap(value => value.cargo).map(line => `${line.quantity} ${line.unit}`).join("、") }]} />
      </QueryState></ListSection>}
      {!operation.receipt && Object.keys(available).length > 0 && <ListSection title="本次办理"><Select aria-label="运输动作" disabled={disabled || editor.dirty} value={action} options={options(available)} onChange={next => {
        setAction(next); form.resetFields(); capacityBasis.current = undefined;
        form.setFieldsValue(next === "load" && record?.kind === "waybill" ? { measurements: record.value.cargo.map(line => ({ lineId: line.lineId,
          measurement: { gross: null, tare: null, net: null, weightUnit: "tonne", volumeM3: null, source: "", externalReference: "", evidence: "" } })) } : next === "assign" ? { allocations: [], capacities: [] } : {}); editor.markClean();
      }} />
        {action && <>{noteField(["evidence"], "本次真实依据", disabled)}
          {["load", "unload", "depart", "arrive"].includes(action) && <><OccurrenceFields disabled={disabled} />{dateField(["occurrence", "occurredAt"], "实际发生时间", disabled)}</>}
          {action === "assign" && <><Form.Item name="tripId" label="已预留资源的趟次" rules={[{ required: true }]}><WaybillRecordChoice enterpriseId={enterpriseId} kind="trip" state="scheduled" mode={record?.kind === "waybill" ? record.value.mode : undefined} disabled={disabled} /></Form.Item>
            <Form.Item name="bookingId" label="复用本客户已确认班期预订（可选）" extra="选择后沿用已确认份额，不再重复占用班期；客户、班次和数量由原服务核对。"><WaybillRecordChoice enterpriseId={enterpriseId} kind="booking" state="confirmed" mode={record?.kind === "waybill" ? record.value.mode : undefined} disabled={disabled} /></Form.Item>
            <QueryState loading={cargo.isPending} error={cargo.error} onRetry={() => cargo.refetch({ throwOnError: true })}>{null}</QueryState>
            <Form.List name="allocations">{(fields, { add, remove }) => <>{fields.map(field => <FormSection key={field.key} title={`实际货物领用 ${field.name + 1}`}>
              <Form.Item name={[field.name, "positionId"]} label="起点实存" rules={[{ required: true }]}><Select disabled={disabled || !cargo.data || Boolean(cargo.error)} options={cargo.data?.rows.map(value => ({ value: value.positionId, label: `${value.title} · 批次 ${value.batchId} · 可用 ${value.available} ${value.unit}` }))} /></Form.Item>
              {quantityField([field.name, "quantity"], "本次领用量", disabled)}<Button disabled={disabled} onClick={() => remove(field.name)}>移除此领用</Button>
            </FormSection>)}<Button disabled={disabled || !cargo.data || fields.length >= 100} onClick={() => add({ positionId: undefined, quantity: null })}>添加领用位置</Button></>}</Form.List>
            {tripId && <QueryState loading={capacities.isPending} error={capacities.error} onRetry={() => capacities.refetch({ throwOnError: true })}>{null}</QueryState>}
            <Form.List name="capacities">{fields => <>{fields.map(field => { const item = form.getFieldValue(["capacities", field.name]), target = capacities.data?.rows.find(value => value.target.id === item?.target?.id), dimension = target?.dimensions.find(value => value.unit === item.unit);
              return <FormSection key={field.key} title={`${target?.title ?? "原资源"} · ${unitLabels[item?.unit as keyof typeof unitLabels] ?? "容量"}`}>
                {dimension && <p>原确认 {dimension.confirmed ?? "未知"}，已有占用 {dimension.occupied}</p>}{quantityField([field.name, "quantity"], "本运单占用量", disabled)}
              </FormSection>; })}</>}</Form.List></>}
          {action === "load" && <Form.List name="measurements">{fields => <>{fields.map(field => <FormSection key={field.key} title={`真实装载计量 ${field.name + 1}`}>
            <Form.Item name={[field.name, "measurement", "weightUnit"]} label="重量单位" rules={[{ required: true }]}><Select disabled={disabled} options={options({ kg: "千克", tonne: "吨" })} /></Form.Item>
            {quantityField([field.name, "measurement", "gross"], "毛重", disabled)}{quantityField([field.name, "measurement", "tare"], "皮重", disabled)}{quantityField([field.name, "measurement", "net"], "净重", disabled)}{quantityField([field.name, "measurement", "volumeM3"], "实测体积（立方米）", disabled)}
            {dateField([field.name, "measurement", "measuredAt"], "实际计量时间", disabled)}{textField([field.name, "measurement", "source"], "计量来源", 160, disabled)}{textField([field.name, "measurement", "externalReference"], "原计量凭证号", 160, disabled)}{noteField([field.name, "measurement", "evidence"], "计量依据", disabled)}
          </FormSection>)}</>}</Form.List>}
        </>}
      </ListSection>}
    </RecordDetailLayout>
  </Form>;
}
