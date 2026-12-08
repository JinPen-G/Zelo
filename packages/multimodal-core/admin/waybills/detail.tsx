/** 分派、装卸及发到沿原对象版本和公共确认；未知结果仅核原收据，实际发生时间不从页面猜测。 */
import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button, CoreList, CorePage, DataTableText, Form, ListSection, QueryState, Select, Table, UnsavedChangesGuard, useCoreForm, useCoreRequest, useCoreSession, type CoreAdminPageAction } from "@rental-os/platform-admin/core";
import { FormSection, RecordDetailLayout } from "@rental-os/platform-admin/ui";
import { AssignWaybill, LoadWaybill, TripCapacityOptions, TripOccurrence, WaybillAction, WaybillCargoOptions, WaybillDocumentsProjection, WaybillRecordSchema, WaybillsPage, type Trip, type Waybill } from "../../src/waybills/contracts";
import { dateField, destination, documentTypes, noteField, OccurrenceFields, options, permit, quantityField, textField, unitLabels, useWaybillOperation, useWaybillsNavigation, WaybillFacts, WaybillFeedback, WaybillRecordChoice, waybillStates } from "./shared";
import { BookingDetailPage } from "./bookings";
import { RailwayRequestView } from "../../src/waybills/rail-requests/contracts";
import { waybillCommissionOrigin } from "./commission-origin";
import { WaybillHandoverResults } from "./handover-results";

type Values = Record<string, unknown>;
export function WaybillDetailPage() { const { params } = useWaybillsNavigation(); return params.kind === "booking" ? <BookingDetailPage key={`${params.enterpriseId}:${params.recordId}`} /> : <WaybillDetail key={`${params.enterpriseId}:${params.kind}:${params.recordId}`} />; }
/** 只读本企业原趟次的获权运单；分页不是整趟完成依据，业务仍在原运单页办理。 */
function TripWaybills({ enterpriseId, trip, disabled }: { enterpriseId: string; trip: Trip; disabled: boolean }) {
  const { request, queryKey } = useCoreRequest(), session = useCoreSession(), { can, navigate } = useWaybillsNavigation();
  const [offset, setOffset] = useState(0), [limit, setLimit] = useState(20), tenantId = session.data?.tenantId;
  const readable = Boolean(tenantId) && trip.tenantId === tenantId && trip.enterpriseId === enterpriseId && can("waybills:read");
  const key = [...queryKey, "trip-waybills", enterpriseId, trip.id, trip.revision, offset, limit];
  const query = useQuery({ queryKey: key, enabled: readable, meta: { liveRefresh: false }, queryFn: async ({ signal }) => {
    const page = WaybillsPage.parse(await request("/enterprises/" + enterpriseId + "/transport-execution",
      { signal, params: { kind: "waybill", tripId: trip.id, offset, limit } }));
    const rows = page.rows.map(record => {
      if (record.kind !== "waybill" || record.value.tenantId !== tenantId || record.value.operatorEnterpriseId !== enterpriseId || record.value.tripId !== trip.id)
        throw new Error("原运单不属于当前企业的本趟运输");
      return record.value;
    });
    return { rows, total: page.total };
  } });
  const current = readable && query.isSuccess && !query.error && !query.isFetching && !query.isPlaceholderData && query.fetchStatus === "idle";
  if (!readable) return null;
  return <ListSection title="本趟运单"><CoreList<Waybill> query={query} queryKey={key} rowKey="id"
    pagination={{ offset, limit, onChange: (next, size) => { setOffset(next); setLimit(size); } }}
    columns={[{ title: "运单", key: "waybill", render: (_, value) => <DataTableText primary={value.number} secondary={value.orderNumber} /> },
      { title: "状态", key: "state", render: (_, value) => waybillStates[value.state] },
      { title: "操作", key: "actions", render: (_, value) => <Button disabled={disabled || !current}
        onClick={() => { if (!disabled && current) navigate("waybills-detail", { enterpriseId, kind: "waybill", recordId: value.id }); }}>查看办理</Button> }]} /></ListSection>;
}

function WaybillDetail() {
  const { params, can, navigate } = useWaybillsNavigation(), { enterpriseId, kind, recordId } = params, { request, queryKey } = useCoreRequest(), [form] = Form.useForm<Values>();
  const [action, setAction] = useState<string>(), capacityBasis = useRef<string | undefined>(undefined), operation = useWaybillOperation(recordId, enterpriseId);
  const session = useCoreSession(), detailKey = [...queryKey, "waybill-detail", enterpriseId, kind, recordId];
  const query = useQuery({ queryKey: detailKey, refetchOnMount: kind === "waybill" ? "always" : true, meta: { liveRefresh: false }, queryFn: async ({ signal }) => {
    const record = WaybillRecordSchema.parse(await request(`/enterprises/${enterpriseId}/transport-execution/${kind}/${recordId}`, { signal }));
    if (record.kind !== kind || record.value.id !== recordId) throw new Error("原运输对象不符"); return record;
  } });
  const record = query.data, value = record?.value, operator = value && ("operatorEnterpriseId" in value ? value.operatorEnterpriseId : value.enterpriseId) === enterpriseId;
  const documents = useQuery({ queryKey: [...queryKey, "waybill-documents", enterpriseId, recordId], enabled: kind === "waybill", queryFn: async ({ signal }) =>
    WaybillDocumentsProjection.parse(await request(`/enterprises/${enterpriseId}/waybills/${recordId}/documents`, { signal })) });
  const bulk = record?.kind === "waybill" && record.value.railwayService === "bulk_request", bookingId = Form.useWatch("bookingId", form) as string | undefined,
    selectedWagons = Form.useWatch("railWagonIds", form) as string[] | undefined;
  const railway = useQuery({ queryKey: [...queryKey, "waybill-railway-request", enterpriseId, bookingId], enabled: action === "assign" && bulk && Boolean(bookingId), meta: { liveRefresh: false }, queryFn: async ({ signal }) => {
    const view = RailwayRequestView.parse(await request(`/enterprises/${enterpriseId}/railway-requests/${bookingId}`, { signal }));
    if (view.bookingId !== bookingId || record?.kind !== "waybill" || view.orderId !== record.value.orderId || view.request?.source.flowId !== record.value.flowId)
      throw new Error("原铁路请车不属于本实际运单"); return view;
  } });
  const cargo = useQuery({ queryKey: [...queryKey, "waybill-cargo-options", enterpriseId, recordId, bulk, bookingId, railway.data?.revision], enabled: action === "assign" && (!bulk || Boolean(railway.data)),
    meta: { liveRefresh: false }, queryFn: async ({ signal }) => {
      if (bulk) {
        if (!railway.data?.request || record?.kind !== "waybill") throw new Error("须读取本运单的原请车预留");
        return WaybillCargoOptions.parse({ waybillId: recordId, revision: record.value.revision, rows: railway.data.goodsOptions.map(value => ({ positionId: value.positionId,
          revision: value.revision, batchId: value.batchId, lineId: value.lineId, title: value.title, unit: value.unit, available: value.available, node: railway.data!.request!.source.from })) });
      }
      return WaybillCargoOptions.parse(await request(`/enterprises/${enterpriseId}/waybills/${recordId}/cargo-options`, { signal }));
    } });
  const tripId = Form.useWatch("tripId", form) as string | undefined;
  const railTrip = useQuery({ queryKey: [...queryKey, "waybill-railway-trip", enterpriseId, tripId], enabled: action === "assign" && bulk && Boolean(tripId), meta: { liveRefresh: false }, queryFn: async ({ signal }) => {
    const result = WaybillRecordSchema.parse(await request(`/enterprises/${enterpriseId}/transport-execution/trip/${tripId}`, { signal }));
    if (result.kind !== "trip" || result.value.assignment.mode !== "rail" || result.value.enterpriseId !== enterpriseId) throw new Error("不是本企业原铁路趟次"); return result.value;
  } });
  const capacities = useQuery({ queryKey: [...queryKey, "waybill-capacity-options", enterpriseId, tripId], enabled: action === "assign" && Boolean(tripId), meta: { liveRefresh: false }, queryFn: async ({ signal }) =>
    TripCapacityOptions.parse(await request(`/enterprises/${enterpriseId}/trips/${tripId}/capacity-options`, { signal })) });
  useEffect(() => {
    if (action !== "assign" || !capacities.data || capacities.data.tripId !== tripId) return;
    if (bulk && (!railTrip.data || railTrip.data.assignment.mode !== "rail")) return;
    const key = `${tripId}:${capacities.data.revision}:${bulk ? JSON.stringify(selectedWagons ?? []) : "all"}`; if (capacityBasis.current === key) return;
    const schedule = railTrip.data?.assignment.mode === "rail" ? railTrip.data.assignment.schedule.id : undefined;
    form.setFieldValue("capacities", capacities.data.rows.filter(value => !bulk || value.target.id === schedule || selectedWagons?.includes(value.target.id))
      .flatMap(value => value.dimensions.map(dimension => ({ target: value.target, unit: dimension.unit, quantity: null })))); capacityBasis.current = key;
  }, [action, tripId, capacities.data, bulk, selectedWagons, railTrip.data]);
  const available: Record<string, string> = {};
  if (operator && record?.kind === "waybill") {
    if (record.value.state === "draft" && can("waybills:manage")) { Object.assign(available, { assign: "分派货物与趟次", cancel: "取消本运单" }); if (!record.value.railwayBookingId) available["delete-draft"] = "删除未使用草稿"; }
    if (record.value.state === "planned") { if (can("waybills:execute")) available.load = "确认实际装载"; if (can("waybills:manage")) available.cancel = bulk ? "取消本单并恢复原份额" : "取消并释放预留"; }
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
      if (bulk && (!railway.data || railway.error || railway.isFetching || !railTrip.data || railTrip.error || railTrip.isFetching || !selectedWagons?.length)) throw new Error("请核同一原请车批复及本单实际车皮");
      return operation.execute(path, AssignWaybill.parse({ ...base, tripId, bookingId: values.bookingId ?? null, ...(bulk ? { railwayAllocationOperationId: values.railwayAllocationOperationId } : {}), expectedTripRevision: capacities.data.revision, capacities: values.capacities,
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
  const currentSource = query.isSuccess && query.fetchStatus === "idle" && !query.isPlaceholderData
    && value?.tenantId === session.data?.tenantId && session.isCurrent("multimodal") && can("waybills:read");
  const sourceNavigationDisabled = disabled || editor.dirty || !currentSource;
  const actions: CoreAdminPageAction<Values>[] = [{ id: "back", kind: "navigate", label: "运单与调度", slot: "navigation", to: destination("waybills-enterprise", { enterpriseId }) }];
  if (record?.kind === "waybill") {
    if (record.value.railwayBookingId) actions.push({ id: "railway-request", kind: "navigate", label: "原铁路请车与货票核对", to: destination("railway-request-detail", { enterpriseId, bookingId: record.value.railwayBookingId }) });
    if (record.value.enterpriseId === enterpriseId) actions.push({ id: "order", kind: "navigate", label: "原主合同", permissions: permit("orders:read"), to: destination("orders-detail", { enterpriseId, kind: "order", recordId: record.value.orderId }) },
      { id: "plan", kind: "navigate", label: "运输计划与货物", permissions: permit("plans:read"), to: record.value.projectExecution
        ? destination("transport-project-plans", { enterpriseId, projectId: record.value.projectExecution.projectId }) : destination("transport-plans-order", { enterpriseId, orderId: record.value.orderId }) });
    if (operator && record.value.state === "arrived" && record.value.arrivedAt) actions.push({ id: "handover", kind: "navigate", label: "准备本运单交接",
      disabled: sourceNavigationDisabled, permissions: [...permit("handovers:read"), ...permit("handovers:manage")],
      to: destination("handovers-prepare", { enterpriseId, kind: "handover", sourceId: record.value.id }) });
    if (!record.value.reverseExecution && record.value.state === "arrived") actions.push({ id: "delivery", kind: "navigate", label: "核对本批交付",
      disabled: unavailable || editor.busy || editor.dirty, permissions: permit("exceptions:read"),
      to: destination("exceptions-delivery-from-waybill", { enterpriseId, orderId: record.value.orderId,
        side: record.value.enterpriseId === enterpriseId ? "owner" : "supplier", waybillId: record.value.id }) });
    if (!["draft", "cancelled", "deleted"].includes(record.value.state)) actions.push({ id: "exceptions", kind: "navigate", label: "签收与异常记录",
      disabled: unavailable || editor.busy || editor.dirty, permissions: permit("exceptions:read"),
      to: destination("exceptions-order", { enterpriseId, orderId: record.value.orderId, side: record.value.enterpriseId === enterpriseId ? "owner" : "supplier" }) });
    if (operator && record.value.reverseExecution && record.value.state === "arrived") actions.push({ id: "reverse-return-handover", kind: "navigate", label: "最终退回交出",
      permissions: permit("exceptions:read"), to: destination("exceptions-reverse-return-handover", { enterpriseId, waybillId: recordId }) });
    const origin = waybillCommissionOrigin(record.value, enterpriseId, session.data?.tenantId);
    if (origin) actions.push({ id: "commission", kind: "navigate", label: "原分段委托", permissions: permit("plans:read"), disabled: sourceNavigationDisabled,
      to: destination(origin.pageId, origin.params) });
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
      {operator && record?.kind === "trip" && <TripWaybills key={enterpriseId + ":" + record.value.id} enterpriseId={enterpriseId} trip={record.value} disabled={disabled || editor.dirty} />}
      {currentSource && record?.kind === "waybill" && !record.value.reverseExecution && ["arrived", "handover", "completed"].includes(record.value.state)
        && <WaybillHandoverResults bill={record.value} enterpriseId={enterpriseId} sourceKey={detailKey} navigationDisabled={sourceNavigationDisabled} />}
      {kind === "waybill" && <ListSection title="本运单承运原始单据"><QueryState loading={documents.isPending} error={documents.error} onRetry={() => documents.refetch({ throwOnError: true })}>
        <Table rowKey="id" pagination={false} dataSource={documents.data?.rows ?? []} columns={[{ title: "原单号", dataIndex: "number" }, { title: "类型", dataIndex: "documentType", render: value => documentTypes[value as keyof typeof documentTypes] },
          { title: "真实签发方", dataIndex: "issuer" }, { title: "本单分配", key: "cargo", render: (_, value) => value.allocations.flatMap(value => value.cargo).map(line => `${line.quantity} ${line.unit}`).join("、") }]} />
      </QueryState></ListSection>}
      {!operation.receipt && Object.keys(available).length > 0 && <ListSection title="本次办理"><Select aria-label="运输动作" disabled={disabled || editor.dirty} value={action} options={options(available)} onChange={next => {
        setAction(next); form.resetFields(); capacityBasis.current = undefined;
        form.setFieldsValue(next === "load" && record?.kind === "waybill" ? { measurements: record.value.cargo.map(line => ({ lineId: line.lineId,
          measurement: { gross: null, tare: null, net: null, weightUnit: "tonne", volumeM3: null, source: "", externalReference: "", evidence: "" } })) } : next === "assign" ? { allocations: [], capacities: [], railWagonIds: [] } : {}); editor.markClean();
      }} />
        {action && <>{noteField(["evidence"], "本次真实依据", disabled)}
          {["load", "unload", "depart", "arrive"].includes(action) && <><OccurrenceFields disabled={disabled} />{dateField(["occurrence", "occurredAt"], "实际发生时间", disabled)}</>}
          {action === "assign" && <><Form.Item name="tripId" label="已预留资源的趟次" rules={[{ required: true }]}><WaybillRecordChoice enterpriseId={enterpriseId} kind="trip" state="scheduled" mode={record?.kind === "waybill" ? record.value.mode : undefined} disabled={disabled} /></Form.Item>
            <Form.Item name="bookingId" label={bulk ? "本次原大宗请车" : "复用本客户已确认班期预订（可选）"} rules={[{ required: bulk }]}
              extra="实际运单承接原确认份额；铁路分批配车只使用本批余量。"><WaybillRecordChoice enterpriseId={enterpriseId} kind="booking" state="confirmed" mode={record?.kind === "waybill" ? record.value.mode : undefined} disabled={disabled}
                selectable={candidate => candidate.kind === "booking" && (bulk ? Boolean(candidate.value.railwayRequest && record?.kind === "waybill"
                  && candidate.value.railwayRequest.source.orderId === record.value.orderId && candidate.value.railwayRequest.source.flowId === record.value.flowId) : !candidate.value.railwayRequest)}
                onChange={() => { form.setFieldValue("allocations", []); form.setFieldValue("railwayAllocationOperationId", undefined); }} /></Form.Item>
            {bulk && <><QueryState loading={Boolean(bookingId && railway.isPending)} error={railway.error} onRetry={() => railway.refetch({ throwOnError: true })}>{null}</QueryState>
              <Form.Item name="railwayAllocationOperationId" label="本次真实配车批复" rules={[{ required: true }]}><Select disabled={disabled || !railway.data || Boolean(railway.error)} options={railway.data?.request?.allocations.map(value => ({ value: value.operationId,
                label: `${value.allocationReference} · ${value.wagonType} · ${value.confirmedWagons}辆` }))} /></Form.Item>
              <QueryState loading={Boolean(tripId && railTrip.isPending)} error={railTrip.error} onRetry={() => railTrip.refetch({ throwOnError: true })}>{null}</QueryState>
              <Form.Item name="railWagonIds" label="本实际运单使用的车皮" rules={[{ required: true }]}><Select mode="multiple" disabled={disabled || !railTrip.data || Boolean(railTrip.error)}
                options={railTrip.data?.assignment.mode === "rail" ? railTrip.data.assignment.wagons.map(value => ({ value: value.id, label: capacities.data?.rows.find(row => row.target.id === value.id)?.title ?? "原车皮" })) : []} /></Form.Item></>}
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
