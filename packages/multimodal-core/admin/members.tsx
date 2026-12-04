/** 企业关系管理使用原公共表格、表单与原操作恢复；角色不替代平台账号权限或Core分配。 */
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Alert, Button, CorePage, Form, Input, ListSection, QueryState, Select, Table, UnsavedChangesGuard,
  useCoreForm, useCorePageHost, useCoreRequest, useCoreSession, type CoreAdminPageAction } from "@rental-os/platform-admin/core";
import { EnterpriseSchema, SetEnterpriseMember, type EnterpriseMember } from "@rental-os/multimodal-core/contracts";
import { MULTIMODAL_HTTP as HTTP } from "@rental-os/multimodal-core/http";
import { useEnterpriseOperation } from "./operations";
const roles = { administrator: "企业管理员", business: "业务", dispatch: "调度", operations: "运输作业", finance: "财务" };
type Values = { userId: string; role: EnterpriseMember["role"]; active: boolean; evidence: string };
export function EnterpriseMembersPage() {
  const host = useCorePageHost(), id = host.params?.enterpriseId;
  if (!id) throw new Error("企业成员页面缺少登记参数");
  const { request, queryKey } = useCoreRequest(), session = useCoreSession(), operation = useEnterpriseOperation(id), [form] = Form.useForm<Values>();
  const [selected, setSelected] = useState<EnterpriseMember | null>();
  const enterprise = useQuery({ queryKey: [...queryKey, "enterprise", id], queryFn: async ({ signal }) => EnterpriseSchema.parse(await request(`/enterprises/${id}`, { signal })) });
  const query = useQuery({ queryKey: [...queryKey, "enterprise-members", id], queryFn: async ({ signal }) => HTTP.members.response.parse(await request(`/enterprises/${id}/members`, { signal })) });
  const canManage = host.canAccess("multimodal", [{ resource: "members", action: "manage" }])
    && query.data?.some(member => member.userId === session.data?.subjectId && member.active && member.role === "administrator");
  useEffect(() => { if (operation.receipt) void query.refetch(); }, [operation.receipt]);
  const unavailable = !query.data || query.isFetching || Boolean(query.error) || !enterprise.data || Boolean(enterprise.error);
  const editor = useCoreForm({ form, permissions: [{ resource: "members", action: "manage" }],
    disabled: unavailable || !operation.ready || operation.busy || operation.unknown || Boolean(operation.receipt),
    onSave: async (values: Values) => {
      if (selected === undefined || unavailable) throw new Error("请先读取当前关系并选择办理对象");
      const { operationId: _id, ...body } = SetEnterpriseMember.parse({ ...values,
        expectedRevision: selected?.revision ?? 0, operationId: crypto.randomUUID() });
      return operation.execute(`/enterprises/${id}/members`, body);
    } });
  const busy = editor.busy || operation.busy;
  const disabled = unavailable || busy || !operation.ready || operation.unknown || Boolean(operation.receipt);
  const begin = (member: EnterpriseMember | null) => {
    if (disabled || editor.dirty || selected !== undefined) return;
    setSelected(member); form.setFieldsValue(member ?? { userId: "", role: "business", active: true, evidence: "" }); editor.markClean();
  };
  const actions: CoreAdminPageAction<Values>[] = [{ id: "back", kind: "navigate", label: "返回企业资料", slot: "navigation",
    to: { coreId: "multimodal", pageId: "detail", params: { enterpriseId: id } } }];
  if (operation.unknown) actions.push({ id: "reconcile", kind: "command", intent: "review", label: "核对原提交", disabled: busy,
    execute: async () => { const result = await operation.reconcile(); editor.markClean(); return result; } });
  else if (selected !== undefined && !operation.receipt) actions.push({ id: "save", kind: "save", intent: "confirm", label: "保存成员关系", emphasis: "primary",
    permissions: [{ resource: "members", action: "manage" }], disabled, form, onSave: editor.submit });
  return <Form form={form} layout="vertical" {...editor.formProps}><UnsavedChangesGuard dirty={editor.dirty || operation.unknown} busy={busy} />
    <CorePage<Values> actions={actions} summary={enterprise.data?.legalName}>
      <Alert type="info" title="按企业授权办理业务" description="账号创建、改密及多式联运分配由原公共账号管理人员办理。企业角色仅限定本企业职责，不会增加公共权限。" />
      {operation.unknown && <Alert type="warning" title="提交结果待核对" description={`保留原操作号：${operation.operationId}`} />}
      {operation.receipt && <Alert type="success" title="成员关系已保存" description={operation.receipt.member?.active ? "成员已启用，实际办理仍须具备相应公共权限。" : "成员关系已撤销，原行为记录保留。"} />}
      {!operation.unknown && Boolean(operation.failure || editor.error) && <Alert type="error" title="未能保存，请核对原账号授权、修订和企业状态" />}
      <QueryState loading={query.isPending || enterprise.isPending} error={query.error || enterprise.error} onRetry={async () => { await Promise.all([query.refetch(), enterprise.refetch()]); }}>
        <ListSection title="企业成员">
          {canManage && <Button disabled={disabled || selected !== undefined} onClick={() => begin(null)}>关联已有账号</Button>}
          <Table<EnterpriseMember> rowKey="userId" dataSource={query.data ?? []} pagination={false} columns={[
            { title: "账号编号", dataIndex: "userId" }, { title: "企业角色", dataIndex: "role", render: (role: EnterpriseMember["role"]) => roles[role] },
            { title: "状态", dataIndex: "active", render: (active: boolean) => active ? "启用" : "已撤销" },
            { title: "委托依据", dataIndex: "evidence" },
            ...(canManage ? [{ title: "操作", key: "actions", render: (_: unknown, member: EnterpriseMember) => <Button disabled={disabled || selected !== undefined} onClick={() => begin(member)}>办理角色或状态</Button> }] : [])
          ]} />
        </ListSection>
      </QueryState>
      {selected !== undefined && <ListSection title={selected ? "变更企业成员关系" : "关联原账号"}>
        <Form.Item name="userId" label="原账号编号" rules={[{ required: true }, { max: 191 }]}><Input disabled={disabled || Boolean(selected)} /></Form.Item>
        <Form.Item name="role" label="企业业务角色" rules={[{ required: true }]}><Select disabled={disabled} options={Object.entries(roles).map(([value, label]) => ({ value, label }))} /></Form.Item>
        <Form.Item name="active" label="关系状态" rules={[{ required: true }]}><Select disabled={disabled} options={[{ value: true, label: "启用" }, { value: false, label: "撤销" }]} /></Form.Item>
        <Form.Item name="evidence" label="委托或变更依据" rules={[{ required: true }, { max: 2000 }]}><Input.TextArea disabled={disabled} /></Form.Item>
      </ListSection>}
    </CorePage>
  </Form>;
}
