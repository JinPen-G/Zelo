/** 后台只办当前获权客户组织地址；复用公共页面、表单、确认与原操作恢复，个人资料不在此开放。 */
import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Alert, CoreList, CorePage, Form, Input, QueryState, Select, UnsavedChangesGuard, useCoreForm, useCoreRequest, type CoreAdminPageAction } from "@rental-os/platform-admin/core";
import { Button, DataTableText, FormSection, RecordDetailLayout, RecordFacts } from "@rental-os/platform-admin/ui";
import { AddressBookCatalog, AddressBookReference, AddressDetail, AddressFields, AddressPage, type AddressPurpose, type AddressSummary } from "../../src/customer-profile/contracts";
import { destination, options, permit, ProfileFeedback, purposeLabels, useProfileNavigation, useProfileOperation } from "./shared";
const organization = (params: Record<string, string>) => AddressBookReference.options[1].parse({ kind: "customer", enterpriseId: params.enterpriseId, customerId: params.customerId });
const queryFor = (book: { enterpriseId: string; customerId: string }) => ({ kind: "customer", enterpriseId: book.enterpriseId, customerId: book.customerId });
export function AddressBooksPage() {
  const { request, queryKey } = useCoreRequest(), { navigate } = useProfileNavigation();
  const query = useQuery({ queryKey: [...queryKey, "address-books"], queryFn: async ({ signal }) => AddressBookCatalog.parse(await request("/profile/address-books", { signal })) });
  return <CorePage><QueryState loading={query.isPending} error={query.error} onRetry={() => query.refetch({ throwOnError: true })}>
    {query.data && !query.data.books.length && <Alert type="info" title="当前没有可读的客户组织地址簿" description="地址簿按原客户组织关系及当前业务权限开放。" />}
    <RecordFacts items={(query.error ? [] : query.data?.books ?? []).filter(row => row.reference.kind === "customer").map(row => ({ key: JSON.stringify(row.reference), label: row.label,
      value: <Button onClick={() => row.reference.kind === "customer" && navigate("customer-addresses", { enterpriseId: row.reference.enterpriseId, customerId: row.reference.customerId })}>查看地址簿</Button> }))} />
  </QueryState></CorePage>;
}
export function OrganizationAddressesPage() {
  const { params, navigate } = useProfileNavigation(), book = organization(params), { request, queryKey } = useCoreRequest();
  const [offset, setOffset] = useState(0), [limit, setLimit] = useState(20), [purpose, setPurpose] = useState<AddressPurpose>();
  const key = [...queryKey, "addresses", book.enterpriseId, book.customerId, purpose, offset, limit];
  const query = useQuery({ queryKey: key, queryFn: async ({ signal }) => AddressPage.parse(await request("/profile/addresses", { params: { ...queryFor(book), purpose, offset, limit }, signal })) });
  const route = { enterpriseId: book.enterpriseId, customerId: book.customerId };
  return <CorePage actions={[{ id: "back", label: "返回地址簿", kind: "navigate", slot: "navigation", to: destination("customer-address-books") },
    { id: "new", label: "新增地址", kind: "navigate", emphasis: "primary", permissions: permit("addresses:manage"), disabled: !query.data?.canManage || Boolean(query.error), to: destination("customer-address-create", route) }]}>
    <CoreList<AddressSummary> query={query} queryKey={key} rowKey="id" pagination={{ offset, limit, onChange: (next, size) => { setOffset(next); setLimit(size); } }}
      controls={<Select allowClear placeholder="收发用途" value={purpose} options={options(purposeLabels)} onChange={value => { setPurpose(value); setOffset(0); }} />}
      columns={[{ title: "地址", key: "label", render: (_, row) => <DataTableText primary={row.label || purposeLabels[row.purpose]} secondary={row.region} /> },
        { title: "联系人", dataIndex: "contact" }, { title: "电话", dataIndex: "phone" }, { title: "默认", dataIndex: "isDefault", render: value => value ? "默认" : "—" },
        { title: "操作", key: "actions", render: (_, row) => <Button onClick={() => navigate("customer-address-detail", { ...route, recordId: row.id })}>查看地址</Button> }]} />
  </CorePage>;
}
type Values = AddressFields & { purpose: AddressPurpose; makeDefault: boolean };
export function OrganizationAddressEditor() {
  const { params } = useProfileNavigation(), book = organization(params), id = params.recordId, { request, queryKey } = useCoreRequest();
  const operation = useProfileOperation(id), [form] = Form.useForm<Values>(), opened = useRef<{ addressRevision: number; bookRevision: number } | undefined>(undefined);
  const country = Form.useWatch("countryCode", form);
  const catalog = useQuery({ queryKey: [...queryKey, "address-books"], queryFn: async ({ signal }) => AddressBookCatalog.parse(await request("/profile/address-books", { signal })) });
  const page = useQuery({ queryKey: [...queryKey, "address-book", book.enterpriseId, book.customerId], enabled: !id,
    queryFn: async ({ signal }) => AddressPage.parse(await request("/profile/addresses", { params: { ...queryFor(book), offset: 0, limit: 1 }, signal })) });
  const detail = useQuery({ queryKey: [...queryKey, "address", book.enterpriseId, book.customerId, id], enabled: Boolean(id),
    queryFn: async ({ signal }) => AddressDetail.parse(await request(`/profile/addresses/${id}`, { params: queryFor(book), signal })) });
  const policy = catalog.data?.countries.find(row => row.countryCode === country);
  const disabled = !operation.ready || operation.busy || operation.unknown || Boolean(operation.receipt) || !catalog.data || catalog.isFetching || Boolean(catalog.error)
    || (id ? !detail.data?.canManage || detail.isFetching || Boolean(detail.error) : !page.data?.canManage || page.isFetching || Boolean(page.error));
  const editor = useCoreForm({ form, permissions: permit("addresses:manage"), disabled, onSave: values => {
    if (!opened.current) throw new Error("地址版本尚未读取");
    const { purpose, makeDefault, ...fields } = values;
    return operation.execute("/profile/addresses", { book, id, expectedRevision: opened.current.addressRevision, expectedBookRevision: opened.current.bookRevision,
      purpose, makeDefault, fields: AddressFields.parse(fields) });
  } });
  useEffect(() => {
    if (editor.dirty || operation.busy || operation.unknown) return;
    if (id && detail.data) { const value = detail.data; opened.current = { addressRevision: value.value.revision, bookRevision: value.bookRevision };
      form.setFieldsValue({ ...value.value.fields, purpose: value.value.purpose, makeDefault: false }); }
    else if (!id && page.data) opened.current = { addressRevision: 0, bookRevision: page.data.bookRevision };
  }, [detail.data, page.data, id, form, editor.dirty, operation.busy, operation.unknown]);
  const route = { enterpriseId: book.enterpriseId, customerId: book.customerId };
  const actions: CoreAdminPageAction<Values>[] = [{ id: "back", label: "返回地址簿", kind: "navigate", slot: "navigation", to: destination("customer-addresses", route) }];
  if (operation.unknown) actions.push({ id: "reconcile", label: "核对原提交", kind: "command", execute: operation.reconcile });
  else if (operation.receipt) actions.push({ id: "result", label: "查看地址", kind: "navigate", to: destination("customer-address-detail", { ...route, recordId: operation.receipt.profile.id }) });
  else actions.push({ id: "save", label: "保存地址", kind: "save", emphasis: "primary", form, onSave: editor.submit, disabled });
  const fields = [{ name: "label", label: "地址备注名", max: 80 }, { name: "contactName", label: "联系人", max: 80, required: true },
    { name: "contactPhone", label: "电话", max: 40, required: true }, { name: "province", label: "省份", max: 40 }, { name: "city", label: "城市", max: 40 },
    { name: "district", label: "区县", max: 40 }, { name: "street", label: "街道与门牌", max: 300, required: true }, { name: "postalCode", label: "邮编", max: 20 }, { name: "notes", label: "补充说明", max: 500 }];
  return <Form form={form} layout="vertical" initialValues={{ purpose: "recipient", countryCode: "CN", makeDefault: false, label: "", province: "", city: "", district: "", postalCode: "", notes: "" }} {...editor.formProps}>
    <CorePage actions={actions}><ProfileFeedback operation={operation} /><UnsavedChangesGuard dirty={editor.dirty} busy={editor.busy || operation.busy} />
      <QueryState loading={catalog.isPending || (id ? detail.isPending : page.isPending)} error={catalog.error ?? (id ? detail.error : page.error)} onRetry={async () => { await catalog.refetch({ throwOnError: true }); await (id ? detail : page).refetch({ throwOnError: true }); }}>
        <FormSection title="联系与地址"><Form.Item name="purpose" label="用途" rules={[{ required: true }]}><Select disabled={Boolean(id)} options={options(purposeLabels)} /></Form.Item>
          <Form.Item name="countryCode" label="国家或地区" rules={[{ required: true }]}><Select options={(catalog.data?.countries ?? []).map(row => ({ value: row.countryCode, label: row.label }))} /></Form.Item>
          {fields.map(field => <Form.Item key={field.name} name={field.name} label={field.label} rules={[{ required: Boolean(field.required || policy?.required.includes(field.name as typeof policy.required[number])), max: field.max }]}>
            <Input maxLength={field.max} /></Form.Item>)}
          <Form.Item name="makeDefault" label="默认选择" rules={[{ required: true }]}><Select options={[{ value: false, label: "保留当前默认选择" }, { value: true, label: "设为本用途默认地址" }]} /></Form.Item>
        </FormSection>
      </QueryState>
    </CorePage>
  </Form>;
}
export function OrganizationAddressDetail() {
  const { params, navigate } = useProfileNavigation(), book = organization(params), id = params.recordId, { request, queryKey } = useCoreRequest(), operation = useProfileOperation(id);
  const query = useQuery({ queryKey: [...queryKey, "address", book.enterpriseId, book.customerId, id], queryFn: async ({ signal }) => AddressDetail.parse(await request(`/profile/addresses/${id}`, { params: queryFor(book), signal })) });
  const data = query.error ? undefined : query.data, value = data?.value, route = { enterpriseId: book.enterpriseId, customerId: book.customerId };
  const disabled = !data?.canManage || query.isFetching || !operation.ready || operation.busy || operation.unknown || Boolean(operation.receipt);
  const refresh = async () => { await query.refetch({ throwOnError: true }); if (!operation.unknown) operation.prepareNext(); };
  const execute = (action: "delete" | "set_default" | "clear_default") => operation.execute("/profile/address-actions", { book, id, expectedRevision: value!.revision, expectedBookRevision: data!.bookRevision, action });
  const actions: CoreAdminPageAction<unknown>[] = [{ id: "back", label: "返回地址簿", kind: "navigate", slot: "navigation", to: destination("customer-addresses", route) },
    { id: "refresh", label: "刷新", kind: "command", intent: "refresh", execute: refresh }];
  if (operation.unknown) actions.push({ id: "reconcile", label: "核对原提交", kind: "command", execute: operation.reconcile });
  if (value) actions.push({ id: "edit", label: "编辑地址", kind: "navigate", permissions: permit("addresses:manage"), disabled, to: destination("customer-address-edit", { ...route, recordId: id }) },
    { id: "default", label: data!.isDefault ? "清除默认" : "设为默认", kind: "command", permissions: permit("addresses:manage"), disabled,
      confirmation: data!.isDefault ? "清除此用途默认地址？不会自动改选其他地址。" : "将本地址设为该用途默认？历史订单仍保留原快照。", execute: () => execute(data!.isDefault ? "clear_default" : "set_default") },
    { id: "delete", label: "删除地址", kind: "command", permissions: permit("addresses:manage"), disabled, confirmTone: "danger",
      confirmation: "删除后编辑中的需求须重新选择。历史订单保留已确认快照；默认选择只清空，不自动改选。", execute: () => execute("delete") });
  return <RecordDetailLayout title={value?.fields.label || "客户组织地址"} onBack={() => navigate("customer-addresses", route)} header={<CorePage actions={actions}>{null}</CorePage>}>
    <ProfileFeedback operation={operation} /><QueryState loading={query.isPending} error={query.error} onRetry={refresh}>{value && <RecordFacts items={[
      { key: "purpose", label: "用途", value: purposeLabels[value.purpose] }, { key: "contact", label: "联系人", value: value.fields.contactName },
      { key: "phone", label: "电话", value: value.fields.contactPhone }, { key: "address", label: "地址", value: [value.fields.countryCode, value.fields.province, value.fields.city, value.fields.district, value.fields.street].filter(Boolean).join(" ") },
      { key: "postcode", label: "邮编", value: value.fields.postalCode || "未填写" }, { key: "notes", label: "补充说明", value: value.fields.notes || "无" },
      { key: "default", label: "默认选择", value: data!.isDefault ? "本用途默认" : "非默认" }, { key: "revision", label: "版本", value: value.revision }
    ]} />}</QueryState>
  </RecordDetailLayout>;
}
