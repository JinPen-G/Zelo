/** 对象详情与条件表单共用正式动作；原键在当前身份命名空间保存，重开只读收据。 */
import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { BusinessActionInput, BusinessDescriptor, BusinessField, BusinessRecord, BusinessValues } from "@rental-os/core-contracts/business-components";
import { CorePage, Form, QueryState, UnsavedChangesGuard, useCoreForm, useCorePageHost, type CoreAdminPageAction } from "../core";
import { Alert, Button, ListSection, RecordFacts, Table } from "../components/ui";
import { Space } from "antd";
import { BusinessFields, businessValueLabel, editableBusinessValues } from "./BusinessFields";
import { isBusinessRejection, useBusinessRequest, useBusinessReferenceKey } from "./client";
import type { BusinessPageRoutes } from "./BusinessListPage";
import { BusinessDiscussion } from "./BusinessDiscussion";
import { useBusinessOperation } from "./operation-reference";

type ValueHistory = { revision: number; updatedAt: string; value: { values: BusinessValues; fields?: BusinessField[] } };

export function BusinessRecordPage({ objectType, routes, create = false }: { objectType: string; routes: BusinessPageRoutes; create?: boolean }) {
  const host = useCorePageHost(), objectId = host.params?.itemId, { call, queryKey } = useBusinessRequest(objectType);
  const [form] = Form.useForm<BusinessValues>(), [editing, setEditing] = useState(create), [error, setError] = useState<unknown>();
  const [createdId, setCreatedId] = useState<string>(), [history, setHistory] = useState<ValueHistory[]>();
  const storageKey = useBusinessReferenceKey(objectType, "operation", objectId ?? "create");
  const operation = useBusinessOperation(storageKey), pending = operation.reference;
  const description = useQuery({ queryKey: [...queryKey, "describe"], queryFn: ({ signal }) => call<BusinessDescriptor>("describe", {}, signal) });
  const descriptor = description.data;
  const initialized = useRef(false);
  useEffect(() => { if (create && descriptor && !initialized.current) {
    form.setFieldsValue(Object.fromEntries(descriptor.fields.filter(field => field.defaultValue !== undefined).map(field => [field.id, field.defaultValue])));
    initialized.current = true;
  } }, [create, descriptor, form]);
  const details = useQuery({ queryKey: [...queryKey, "detail", objectId], enabled: !create && Boolean(objectId),
    queryFn: ({ signal }) => call<BusinessRecord>("get", { id: objectId }, signal) });
  const current = details.data;
  const permission = (value: string) => [{ resource: value.split(":")[1], action: value.split(":")[2] }];
  const confirmed = (record?: BusinessRecord) => {
    setEditing(false); setError(undefined); editor.markClean();
    if (create && record) setCreatedId(record.id);
  };
  const execute = async (actionId: string, values: BusinessValues = {}) => operation.run(async scope => {
    if (!descriptor) throw new Error("请先等待读取完成");
    const action = descriptor.actions.find(action => action.id === actionId); if (!action) throw new Error("当前动作不可用");
    const input: BusinessActionInput = { actionId, operationId: crypto.randomUUID(), definitionRevision: descriptor.definitionRevision,
      extensionRevision: current?.extensionRevision ?? 0, ...(create ? {} : { objectId, expectedRevision: current?.revision }),
      values: action.kind === "command" ? {} : editableBusinessValues(descriptor, values) };
    // 落盘失败须在发出请求前停止，不能产生没有原键可定位的写入。
    await scope.claim(input.operationId); scope.assertCurrent();
    let receipt: { operationId: string; record?: BusinessRecord };
    try {
      receipt = await call("execute", input);
    } catch (failure) {
      // 仅原动作的确定拒绝释放原键；刷新失败不解释为原动作未提交。
      if (isBusinessRejection(failure)) await scope.release(input.operationId);
      throw failure;
    }
    scope.assertCurrent();
    if (receipt.operationId !== input.operationId) throw new Error("原收据与操作不一致");
    if (await scope.release(input.operationId, () => confirmed(receipt.record)) && !create) {
      const fresh = await details.refetch(); scope.assertCurrent();
      if (fresh.isError) setError(new Error("操作已提交，资料刷新失败，请重新读取"));
    }
  });
  const save = descriptor?.actions.find(action => action.kind === (create ? "create" : "update"));
  const editor = useCoreForm({ form, onSave: values => execute(save!.id, values), permissions: save ? permission(save.permission) : [],
    disabled: Boolean(operation.blocked || !save || description.isFetching || details.isFetching), onError: setError });
  const actions: CoreAdminPageAction<BusinessValues>[] = [{ id: "back", kind: "navigate", label: "返回列表", to: { coreId: host.page.coreId, pageId: routes.list } }];
  if (pending) actions.push({ id: "receipt", kind: "command", label: "核对原操作", intent: "review", emphasis: "primary", disabled: operation.busy, execute: () => operation.run(async scope => {
    await scope.accept(pending, () => {}); scope.assertCurrent();
    const receipt = await call<{ status: string; operationId: string; record?: BusinessRecord }>("receipt", { id: pending });
    if (receipt.status !== "recorded" || receipt.operationId !== pending) throw new Error("原收据尚不可用，请保留原键，不要重新提交");
    if (await scope.release(pending, () => confirmed(receipt.record)) && !create) await details.refetch();
  }) });
  else if (createdId) actions.push({ id: "created", kind: "navigate", label: "查看新记录", emphasis: "primary",
    to: { coreId: host.page.coreId, pageId: routes.detail, params: { itemId: createdId } } });
  else if (editing && save) actions.push({ id: "save", kind: "save", label: save.label, form, onSave: editor.submit, emphasis: "primary", permissions: permission(save.permission) });
  else if (current && descriptor) {
    if (save) actions.push({ id: "edit", kind: "command", label: "编辑记录", emphasis: "primary", permissions: permission(save.permission), execute: async () => {
      form.setFieldsValue(current.values); editor.markClean(); setEditing(true);
    } });
    for (const action of descriptor.actions.filter(action => action.kind === "command")) actions.push({ id: action.id, kind: "command", label: action.label,
      permissions: permission(action.permission), confirmation: action.confirmation, disabled: operation.blocked, execute: () => execute(action.id) });
  }
  return <Form form={form} layout="vertical" {...editor.formProps}>
    <UnsavedChangesGuard dirty={editor.dirty} busy={editor.busy} />
    <CorePage<BusinessValues> actions={actions}>
      {pending && <Alert type="warning" title="结果待核对" description={`原操作 ${pending}。重新打开仍只核对原收据。`} />}
      {operation.unavailable && <Alert type="warning" title="原操作存储或安全锁尚不可用，暂不能提交" />}
      {Boolean(operation.error) && <Alert type="error" title={operation.error instanceof Error ? operation.error.message : "原操作未完成"} />}
      {createdId && <Alert type="success" title="记录已创建" />}
      {Boolean(error || editor.error) && <Alert type="error" title={error instanceof Error ? error.message : editor.error instanceof Error ? editor.error.message : "操作未完成"} />}
      <QueryState loading={description.isPending || !create && details.isPending} error={description.error ?? details.error}
        onRetry={async () => { await description.refetch(); if (!create) await details.refetch(); }}>
        {descriptor && (editing ? <BusinessFields descriptor={descriptor} form={form} disabled={operation.blocked || editor.busy} />
          : current && <>{descriptor.groups.map(group => <ListSection key={group.id} title={group.label}>
            <RecordFacts items={descriptor.fields.filter(field => field.group === group.id).map(field => ({ key: field.id, label: field.label,
              value: businessValueLabel(field, current.values[field.id]), wide: field.type === "text" && (field.maxLength ?? 0) > 160 }))} /></ListSection>)}
            <Space><Button onClick={() => { void call<typeof history>("history", { kind: "values", id: current.id }).then(setHistory).catch(setError); }}>字段历史</Button></Space>
            {history && <ListSection title="历史版本"><Table rowKey="revision" dataSource={history} pagination={false}
              columns={[{ key: "revision", title: "版本", dataIndex: "revision" }, { key: "time", title: "保存时间", dataIndex: "updatedAt" },
                { key: "values", title: "历史值", render: (_, row) => Object.entries(row.value.values).map(([id, value]) => {
                  const field = row.value.fields?.find(field => field.id === id);
                  return `${field?.label ?? id}：${field ? businessValueLabel(field, value) : String(value ?? "—")}`;
                }).join("；") || "—" }]} /></ListSection>}
            <BusinessDiscussion objectType={objectType} objectId={current.id} descriptor={descriptor} />
          </>)}
      </QueryState>
    </CorePage>
  </Form>;
}
