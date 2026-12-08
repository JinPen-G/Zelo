/** 请车表单沿原字段、版本引用和已获权选择；只构造闭合命令，不猜车数、货物量或原单关系。 */
import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button, Form, Input, QueryState, Select, useCoreRequest } from "@rental-os/platform-admin/core";
import { FormSection } from "@rental-os/platform-admin/ui";
import { ObserveRailRequest, RecordRailAllocation, RecordRailArrival, RecordRailLoading, RecordRailPlan, ReleaseRailRequest,
  RequestRailCancellation, RailwayRequestView, SubmitRailRequest, type RailwayRequestAction } from "../../src/waybills/rail-requests/contracts";
import { WaybillRecordSchema } from "../../src/waybills/contracts";
import type { z } from "zod";
import { dateField, noteField, options, quantityField, ReferenceSelect, textField, unitLabels, WaybillRecordChoice } from "./shared";
import { railwayCargoUnitLabels } from "./railway-request-facts";

type View = z.infer<typeof RailwayRequestView>;
type Goods = View["goodsOptions"];
export function RailwayGoodsFields({ rows, disabled }: { rows: Goods; disabled: boolean }) {
  return <Form.List name="lines">{(fields, { add, remove }) => <>{fields.map(field => <FormSection key={field.key} title={`到场货物 ${field.name + 1}`}>
    <Form.Item name={[field.name, "positionId"]} label="原起点实存" rules={[{ required: true }]}><Select disabled={disabled} options={rows
      .filter(value => !/^0(?:\.0+)?$/.test(value.available)).map(value => ({ value: value.positionId, label: `${value.title} · 可用 ${value.available} ${railwayCargoUnitLabels[value.unit]}` }))} /></Form.Item>
    {quantityField([field.name, "quantity"], "本次核对量", disabled)}<Button disabled={disabled} onClick={() => remove(field.name)}>移除此行</Button>
  </FormSection>)}<Button disabled={disabled || fields.length >= 100 || !rows.length} onClick={() => add({ positionId: undefined, quantity: null })}>添加原货物位置</Button></>}</Form.List>;
}
const wagonCount = (name: string, label: string, disabled: boolean) => <Form.Item name={name} label={label}
  normalize={value => value === "" || value === undefined ? undefined : Number(value)} rules={[{ required: true, type: "integer", min: 1, max: 10000 }]}>
  <Input type="number" min={1} max={10000} step={1} disabled={disabled} /></Form.Item>;
function LoadingFields({ enterpriseId, view, disabled }: { enterpriseId: string; view: View; disabled: boolean }) {
  const form = Form.useFormInstance(), id = Form.useWatch("waybillId", form) as string | undefined, { request, queryKey } = useCoreRequest();
  const query = useQuery({ queryKey: [...queryKey, "railway-loading-waybill", enterpriseId, id], enabled: Boolean(id), meta: { liveRefresh: false }, queryFn: async ({ signal }) => {
    const record = WaybillRecordSchema.parse(await request(`/enterprises/${enterpriseId}/transport-execution/waybill/${id}`, { signal }));
    if (record.kind !== "waybill" || record.value.railwayBookingId !== view.bookingId || record.value.operatorEnterpriseId !== enterpriseId) throw new Error("不是本次原请车的实际运单");
    return record.value;
  } });
  useEffect(() => { form.setFieldValue("expectedWaybillRevision", !query.error && !query.isFetching && query.data && query.data.id === id ? query.data.revision : undefined); }, [query.data, query.error, query.isFetching, id]);
  return <><Form.Item name="waybillId" label="本批已实装运单" rules={[{ required: true }]}><WaybillRecordChoice enterpriseId={enterpriseId} kind="waybill" mode="rail" disabled={disabled}
    selectable={record => record.kind === "waybill" && record.value.railwayBookingId === view.bookingId && ["loaded", "departed", "arrived", "handover", "completed"].includes(record.value.state)} /></Form.Item>
    {id && <QueryState loading={query.isPending} error={query.error} onRetry={() => query.refetch({ throwOnError: true })}>{null}</QueryState>}
    <Form.Item hidden name="expectedWaybillRevision" rules={[{ required: true }]}><Input /></Form.Item>
    {dateField(["occurredAt"], "实际装车核对时间", disabled)}{wagonCount("reportedWagons", "原凭证实际装车数", disabled)}
    <Form.Item name="correctsOperationId" label="更正哪次原核对（首次可空）" normalize={value => value ?? null}><Select disabled={disabled || !id} allowClear
      options={view.request?.loadings.filter(value => value.waybillId === id).map(value => ({ value: value.operationId, label: `${value.occurredAt} · 原报告 ${value.reportedWagons}辆` }))} /></Form.Item>
    <Form.Item name="documentId" label="原铁路货票" rules={[{ required: true }]}><WaybillRecordChoice enterpriseId={enterpriseId} kind="document" mode="rail" disabled={disabled || !id}
      selectable={record => record.kind === "document" && record.value.documentType === "rail_original" && record.value.allocations.some(value => value.waybillId === id)} /></Form.Item></>;
}
export function RailwayActionFields({ enterpriseId, view, action, disabled }: { enterpriseId: string; view: View; action: RailwayRequestAction; disabled: boolean }) {
  return <><FormSection title="本次办理依据">{noteField(["evidence"], "原凭证及核对依据", disabled)}</FormSection>
    {action === "record_rail_arrival" && <FormSection title="到场更正">{dateField(["occurredAt"], "原实货到场时间", disabled)}<RailwayGoodsFields rows={view.goodsOptions} disabled={disabled} /></FormSection>}
    {action === "record_rail_plan" && <FormSection title="原企业内部请车计划">{textField(["number"], "内部计划号", 160, disabled)}{dateField(["plannedAt"], "内部计划时间", disabled)}
      {textField(["wagonType"], "申请车种", 160, disabled)}{wagonCount("requestedWagons", "申请车数", disabled)}{textField(["loadingTrack"], "装车专用线", 160, disabled)}
      {textField(["loadingLocation"], "装车货位", 160, disabled)}{dateField(["loadingFrom"], "计划装车窗口开始", disabled)}{dateField(["loadingUntil"], "计划装车窗口截止", disabled)}</FormSection>}
    {action === "submit_rail_request" && <FormSection title="原95306提报">{textField(["provider"], "提报来源", 160, true)}{textField(["reference"], "真实95306申请号", 160, disabled)}{dateField(["submittedAt"], "原实际提报时间", disabled)}</FormSection>}
    {action === "observe_rail_request" && <FormSection title="原外部结果">{textField(["provider"], "原来源", 160, true)}{textField(["reference"], "原申请号", 160, true)}
      <Form.Item name="status" label="原明确结果" rules={[{ required: true }]}><Select disabled={disabled} options={options({ pending: "处理中", unknown: "结果未知", approved: "批复已到，另录准确配车", rejected: "明确拒绝", cancelled: "明确取消" })} /></Form.Item>
      {dateField(["occurredAt"], "原结果发生时间", disabled)}</FormSection>}
    {action === "record_rail_allocation" && <><FormSection title="本批真实配车">{textField(["provider"], "原来源", 160, true)}{textField(["reference"], "原申请号", 160, true)}
      {textField(["allocationReference"], "本批批复号", 160, disabled)}{dateField(["confirmedAt"], "原配车确认时间", disabled)}{textField(["wagonType"], "本批确认车种", 160, disabled)}
      {wagonCount("confirmedWagons", "本批确认车数", disabled)}{textField(["loadingTrack"], "装车专用线", 160, disabled)}{textField(["loadingLocation"], "装车货位", 160, disabled)}
      <Form.Item name="schedule" label="本企业原已核铁路安排" rules={[{ required: true }]}><ReferenceSelect kind="schedule" enterpriseId={enterpriseId} label="铁路安排" disabled={disabled} /></Form.Item></FormSection>
      <FormSection title="本批原确认货物份额" description="车数另列；各重量、体积或件数沿原班期维度填写。"><Form.List name="capacities">{(fields, { add, remove }) => <>{fields.map(field => <FormSection key={field.key} title={`原份额 ${field.name + 1}`}>
        <Form.Item name={[field.name, "unit"]} label="原容量单位" rules={[{ required: true }]}><Select disabled={disabled} options={options(Object.fromEntries(Object.entries(unitLabels).filter(([key]) => key !== "wagon")))} /></Form.Item>
        {quantityField([field.name, "quantity"], "本批确认量", disabled)}<Button disabled={disabled} onClick={() => remove(field.name)}>移除此维度</Button>
      </FormSection>)}<Button disabled={disabled || fields.length >= 7} onClick={() => add({ unit: undefined, quantity: null })}>添加原容量维度</Button></>}</Form.List></FormSection></>}
    {action === "record_rail_loading" && <FormSection title="实际装车与货票核对"><LoadingFields enterpriseId={enterpriseId} view={view} disabled={disabled} /></FormSection>}
    {action === "request_rail_cancellation" && <FormSection title="原取消请求">{dateField(["occurredAt"], "实际请求取消时间", disabled)}</FormSection>}
  </>;
}
export function railwayCommand(action: RailwayRequestAction, view: View, values: Record<string, unknown>, operationId: string): Record<string, unknown> {
  const base = { operationId, expectedRevision: view.revision, evidence: values.evidence };
  if (action === "record_rail_arrival") return RecordRailArrival.parse({ ...base, occurredAt: values.occurredAt, lines: (values.lines as Array<{ positionId: string; quantity: string }>).map(line => {
    const position = view.goodsOptions.find(value => value.positionId === line.positionId); return { ...line, expectedRevision: position?.revision };
  }) });
  if (action === "record_rail_plan") return RecordRailPlan.parse({ ...base, number: values.number, plannedAt: values.plannedAt, wagonType: values.wagonType, requestedWagons: values.requestedWagons,
    loadingTrack: values.loadingTrack, loadingLocation: values.loadingLocation, loadingFrom: values.loadingFrom, loadingUntil: values.loadingUntil });
  if (action === "submit_rail_request") return SubmitRailRequest.parse({ ...base, provider: values.provider, reference: values.reference, submittedAt: values.submittedAt });
  if (action === "observe_rail_request") return ObserveRailRequest.parse({ ...base, provider: values.provider, reference: values.reference, status: values.status, occurredAt: values.occurredAt });
  if (action === "record_rail_allocation") return RecordRailAllocation.parse({ ...base, provider: values.provider, reference: values.reference, allocationReference: values.allocationReference,
    confirmedAt: values.confirmedAt, wagonType: values.wagonType, confirmedWagons: values.confirmedWagons, loadingTrack: values.loadingTrack, loadingLocation: values.loadingLocation,
    schedule: values.schedule, capacities: values.capacities });
  if (action === "record_rail_loading") return RecordRailLoading.parse({ ...base, waybillId: values.waybillId, expectedWaybillRevision: values.expectedWaybillRevision,
    occurredAt: values.occurredAt, reportedWagons: values.reportedWagons, documentId: values.documentId, correctsOperationId: values.correctsOperationId ?? null });
  if (action === "request_rail_cancellation") return RequestRailCancellation.parse({ ...base, occurredAt: values.occurredAt });
  if (action === "release_rail_request") return ReleaseRailRequest.parse(base);
  throw new Error("请从原铁路执行任务建立请车记录");
}
