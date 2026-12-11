/** 货主和承运商沿本 Core 的获权企业及成员关系分别办理；公共账号仍由底座管理。 */
import { useState, type ComponentType } from "react";
import { useQuery } from "@tanstack/react-query";
import type { CoreAdminContribution } from "@rental-os/core-contracts";
import { CoreList, CorePage, Button, DataTableText, Input, Select, QueryState, ListSection, Table, useCoreRequest, type CoreAdminPageAction } from "@rental-os/platform-admin/core";
import { RecordDetailLayout, RecordDetailStack, RecordFacts } from "@rental-os/platform-admin/ui";
import { EnterpriseSchema, type Enterprise, type Party, type Qualification, type SettlementAccount, type CustomerMember } from "@rental-os/multimodal-core/contracts";
import { MULTIMODAL_HTTP as HTTP } from "@rental-os/multimodal-core/http";
import { DirectoryFormPage, directoryForms } from "./directory-form";
import { EnterpriseMembersPage } from "./members";
import { useDirectoryNavigation, DirectoryStatus, destination, enterpriseQualifications, partyDestination, partyQualifications, permit, options, scopeLabels, stateLabels, memberLabels, qualificationLabels } from "./directory-shared";

const managementPage = { customer: "shipper-management", carrier: "carrier-management" } as const;

function DirectoryHome({ kind }: { kind: Party["kind"] | "finance" }) {
  const { request, queryKey } = useCoreRequest(), { navigate, can } = useDirectoryNavigation();
  const [offset, setOffset] = useState(0), [limit, setLimit] = useState(20), [search, setSearch] = useState("");
  const key = [...queryKey, "directory-enterprises", offset, limit, search];
  const query = useQuery({ queryKey: key, queryFn: async ({ signal }) => HTTP.page.response.parse(await request("/enterprise-pages", { params: { offset, limit, search: search.trim() || undefined }, signal })) });
  return <CorePage summary={kind === "finance" ? "登记和核验企业用于收款或付款的银行账户。" : undefined}><CoreList<Enterprise> query={query} queryKey={key} rowKey="id"
    pagination={{ offset, limit, onChange: (next, size) => { setOffset(next); setLimit(size); } }}
    controls={<Input value={search} allowClear maxLength={160} placeholder="企业名称或信用代码" aria-label="搜索企业" onChange={event => { setSearch(event.target.value); setOffset(0); }} />}
    columns={[{ title: "办理企业", key: "name", render: (_, row) => <DataTableText primary={row.legalName} secondary={row.creditCode} /> },
      { title: "联系人", dataIndex: "contactName" }, { title: "操作", key: "actions", render: (_, row) => <>
        {kind === "customer" && can("parties:read") && <Button onClick={() => navigate("customers", { enterpriseId: row.id })}>货主档案</Button>}
        {kind === "carrier" && <>
          {(row.state === "active" || row.state === "suspended") && can("members:read") && <Button onClick={() => navigate("carrier-members", { enterpriseId: row.id })}>企业成员</Button>}
          {can("qualifications:read") && <Button onClick={() => navigate("enterprise-qualifications", { enterpriseId: row.id })}>本企业资质</Button>}
          {can("parties:read") && <Button onClick={() => navigate("carriers", { enterpriseId: row.id })}>合作承运商</Button>}
        </>}
        {kind === "finance" && can("accounts:read") && <Button onClick={() => navigate("accounts", { enterpriseId: row.id, subjectId: "enterprise" })}>查看银行账户</Button>}
      </> }]} /></CorePage>;
}
function PartiesPage({ kind }: { kind: Party["kind"] }) {
  const { params, navigate, can } = useDirectoryNavigation(), { enterpriseId } = params;
  const { request, queryKey } = useCoreRequest(), [offset, setOffset] = useState(0), [limit, setLimit] = useState(20), [search, setSearch] = useState(""), [state, setState] = useState<string>();
  const key = [...queryKey, "parties", enterpriseId, kind, offset, limit, search, state];
  const query = useQuery({ queryKey: key, queryFn: async ({ signal }) => HTTP.partyPage.response.parse(await request(`/enterprises/${enterpriseId}/party-pages`, { params: { kind, offset, limit, search: search.trim() || undefined, state }, signal })) });
  return <CorePage actions={[{ id: "back", kind: "navigate", label: "选择办理企业", slot: "navigation", to: destination(managementPage[kind]) },
    { id: "new", kind: "navigate", label: kind === "customer" ? "新增货主" : "登记合作承运商", emphasis: "primary", permissions: permit("parties:manage"),
      to: destination("party-edit", { enterpriseId, subjectId: kind, recordId: "new" }) }]}>
    <CoreList<Party> query={query} queryKey={key} rowKey="id" pagination={{ offset, limit, onChange: (next, size) => { setOffset(next); setLimit(size); } }}
      controls={<><Input value={search} allowClear maxLength={160} aria-label={kind === "customer" ? "搜索货主" : "搜索合作承运商"} placeholder="名称或信用代码" onChange={event => { setSearch(event.target.value); setOffset(0); }} />
        <Select value={state} allowClear aria-label="主体状态" placeholder="全部状态" options={options({ draft: stateLabels.draft, active: stateLabels.active, inactive: stateLabels.inactive })} onChange={value => { setState(value); setOffset(0); }} /></>}
      columns={[{ title: kind === "customer" ? "货主" : "合作承运商", key: "name", render: (_, row) => <DataTableText primary={row.legalName} secondary={row.registrationCode ?? "自然人"} /> },
        { title: "联系人", dataIndex: "contactName" }, { title: "联系电话", dataIndex: "contactPhone" },
        { title: "状态", dataIndex: "state", render: value => <DirectoryStatus state={value} /> },
        { title: "操作", key: "actions", render: (_, row) => {
          const detail = partyDestination(kind, enterpriseId, row.id);
          return <><Button onClick={() => navigate(detail.pageId, detail.params)}>查看资料</Button>
            {kind === "customer" && can("customer-members:read") && <Button onClick={() => navigate("customer-members", { enterpriseId, subjectId: row.id })}>货主成员</Button>}
          </>;
        } }]} />
  </CorePage>;
}
function PartyDetailPage({ kind }: { kind?: Party["kind"] }) {
  const { params, navigate } = useDirectoryNavigation(), { enterpriseId, partyId } = params, { request, queryKey } = useCoreRequest();
  const query = useQuery({ queryKey: [...queryKey, "party", enterpriseId, partyId], queryFn: async ({ signal }) => HTTP.party.response.parse(await request(`/enterprises/${enterpriseId}/parties/${partyId}`, { signal })) });
  const mismatch = kind && query.data && query.data.kind !== kind;
  const error = query.error ?? (mismatch ? new Error("该主体不在当前目录中。") : undefined);
  const value = error ? undefined : query.data, subject = { enterpriseId, subjectId: partyId };
  const directory = kind ?? value?.kind;
  const back = directory ? destination(directory === "carrier" ? "carriers" : "customers", { enterpriseId }) : destination("detail", { enterpriseId });
  const actions: CoreAdminPageAction<unknown>[] = [{ id: "back", kind: "navigate", label: "返回列表", slot: "navigation", to: back },
    { id: "refresh", kind: "command", label: "刷新资料", slot: "tools", intent: "refresh", pending: query.isFetching, execute: () => query.refetch({ throwOnError: true }) }];
  if (value) actions.push(...[
    { id: "edit", kind: "navigate" as const, label: "编辑资料", permissions: permit("parties:manage"), to: destination("party-edit", { ...subject, recordId: partyId }) },
    { id: "state", kind: "navigate" as const, label: "状态管理", permissions: permit("parties:manage"), to: destination("party-state", { ...subject, recordId: partyId }) },
    { id: "qualifications", kind: "navigate" as const, label: value.kind === "carrier" ? "承运资质" : "主体资质", permissions: permit("qualifications:read"), to: partyQualifications(value.kind, enterpriseId, partyId) },
    { id: "accounts", kind: "navigate" as const, label: "收付款账户", permissions: permit("accounts:read"), to: destination("accounts", subject) },
    ...(value.kind === "customer" ? [{ id: "members", kind: "navigate" as const, label: "货主成员", permissions: permit("customer-members:read"), to: destination("customer-members", subject) }]
      : !value.linkedEnterpriseId ? [{ id: "link", kind: "navigate" as const, label: "关联入驻企业", permissions: permit("parties:manage"), to: destination("carrier-link", { ...subject, recordId: partyId }) }] : [])]);
  if (value?.kind === "customer" && value.entityKind === "organization" && value.registrationCode && !value.linkedEnterpriseId)
    actions.push({ id: "link-customer", kind: "navigate", label: "核验关联采购企业", permissions: permit("parties:manage"),
      to: destination("customer-link", { ...subject, recordId: partyId }) });
  if (value?.kind === "customer" && value.entityKind === "organization")
    actions.push({ id: "addresses", kind: "navigate", label: "组织地址簿", permissions: permit("addresses:read"),
      to: destination("customer-addresses", { enterpriseId, customerId: partyId }) });
  return <RecordDetailLayout title={value?.legalName ?? "主体资料"} onBack={() => navigate(back.pageId, back.params)}
    header={<CorePage title={value?.legalName ?? "主体资料"} actions={actions}>{null}</CorePage>} status={value && <DirectoryStatus state={value.state} />}
    facts={value ? [{ key: "code", label: "信用代码", value: value.registrationCode ?? "自然人客户" }, { key: "contact", label: "联系人", value: value.contactName }, { key: "phone", label: "联系电话", value: value.contactPhone }] : undefined}>
    <QueryState loading={query.isPending} error={error} onRetry={() => query.refetch({ throwOnError: true })}>{value && <RecordDetailStack>
      <ListSection title="主体与服务"><RecordFacts items={[{ key: "address", label: "联系地址", value: value.address, wide: true },
        { key: "scopes", label: "服务范围", value: value.serviceScopes.map(scope => scopeLabels[scope]).join("、") || "客户主体" },
        { key: "source", label: "资料来源", value: value.kind === "carrier" && !value.linkedEnterpriseId ? "外部企业、人工代录" : "人工登记" },
        { key: "link", label: "入驻关联", value: value.linkedEnterpriseId ?? "未关联", wide: true }]} /></ListSection>
      <ListSection title="核验依据"><RecordFacts items={[{ key: "evidence", label: "登记或变更依据", value: value.evidence, wide: true },
        { key: "linkEvidence", label: "关联核验依据", value: value.linkageEvidence ?? "尚无关联记录", wide: true }]} /></ListSection>
    </RecordDetailStack>}</QueryState>
  </RecordDetailLayout>;
}
function SubjectRecordsPage({ kind, qualificationOwner }: {
  kind: "qualifications" | "accounts" | "customer-members"; qualificationOwner?: "enterprise" | Party["kind"];
}) {
  const { params, navigate, can } = useDirectoryNavigation(), { enterpriseId } = params, { request, queryKey } = useCoreRequest();
  const subjectId = qualificationOwner === "enterprise" ? "enterprise" : params.subjectId ?? params.partyId;
  const isEnterprise = subjectId === "enterprise", subjectParams = isEnterprise ? {} : { partyId: subjectId };
  const base = `/enterprises/${enterpriseId}`, path = kind === "customer-members" ? `${base}/parties/${subjectId}/members` : `${base}/${kind}`;
  const subject = useQuery({ queryKey: [...queryKey, "directory-subject", enterpriseId, subjectId], queryFn: async ({ signal }) => {
    const value = await request(isEnterprise ? base : `${base}/parties/${subjectId}`, { signal });
    return isEnterprise ? EnterpriseSchema.parse(value) : HTTP.party.response.parse(value);
  } });
  const key = [...queryKey, kind, enterpriseId, subjectId];
  const query = useQuery({ queryKey: key, queryFn: async ({ signal }) => {
    const value = await request(path, { params: subjectParams, signal });
    return kind === "qualifications" ? HTTP.qualifications.response.parse(value) : kind === "accounts" ? HTTP.accounts.response.parse(value) : HTTP.customerMembers.response.parse(value);
  } });
  const editPage = kind === "qualifications" ? "qualification-edit" : kind === "accounts" ? "account-edit" : "customer-member-edit";
  const refresh = async () => { await Promise.all([query.refetch({ throwOnError: true }), subject.refetch({ throwOnError: true })]); };
  const commonParams = { enterpriseId, subjectId }, editable = can(`${kind}:manage`);
  type Row = Qualification & { validity: string } | SettlementAccount | CustomerMember;
  const columns = kind === "qualifications" ? [
    { title: "资格", key: "title", render: (_: unknown, row: Row) => "title" in row && <DataTableText primary={row.title} secondary={row.certificateNumber} /> },
    { title: "类别", key: "category", render: (_: unknown, row: Row) => "category" in row ? qualificationLabels[row.category] : null },
    { title: "有效期", key: "dates", render: (_: unknown, row: Row) => "validFrom" in row ? `${row.validFrom} 至 ${row.validUntil ?? "无固定到期日"}` : null },
    { title: "状态", key: "state", render: (_: unknown, row: Row) => "validity" in row && <DirectoryStatus state={row.validity} /> }
  ] : kind === "accounts" ? [
    { title: "银行账户", key: "account", render: (_: unknown, row: Row) => "accountName" in row && <DataTableText primary={row.accountName} secondary={row.bankName} /> },
    { title: "账号", key: "number", render: (_: unknown, row: Row) => "accountNumber" in row ? row.accountNumber : null },
    { title: "币种", key: "currency", render: (_: unknown, row: Row) => "currency" in row ? row.currency : null },
    { title: "核验状态", key: "state", render: (_: unknown, row: Row) => "state" in row && <DirectoryStatus state={row.state} /> }
  ] : [
    { title: "账号编号", key: "user", render: (_: unknown, row: Row) => "userId" in row ? row.userId : null },
    { title: "货主角色", key: "role", render: (_: unknown, row: Row) => "role" in row ? memberLabels[row.role] : null },
    { title: "成员关系", key: "state", render: (_: unknown, row: Row) => "active" in row && <DirectoryStatus state={row.active ? "active" : "revoked"} /> },
    { title: "委托依据", dataIndex: "evidence" }
  ];
  const profile = subject.data && "kind" in subject.data ? subject.data : undefined;
  const matchesOwner = !qualificationOwner || qualificationOwner === "enterprise" || !profile || profile.kind === qualificationOwner;
  const error = query.error || subject.error || (!matchesOwner ? new Error("该主体不在当前资质目录中。") : undefined);
  const back = isEnterprise ? kind === "accounts" ? destination("directory") : destination("detail", { enterpriseId })
    : profile ? partyDestination(profile.kind, enterpriseId, subjectId) : destination("party-detail", { enterpriseId, partyId: subjectId });
  return <CorePage summary={matchesOwner ? subject.data?.legalName : undefined} actions={[{ id: "back", kind: "navigate", label: isEnterprise && kind === "accounts" ? "返回收付款账户" : "返回主体资料", slot: "navigation",
    to: back },
    { id: "new", kind: "navigate", label: kind === "customer-members" ? "关联货主账号" : kind === "accounts" ? "登记银行账户" : "登记资质", emphasis: "primary",
      permissions: permit(`${kind}:manage`), disabled: !subject.data || Boolean(error), to: destination(editPage, { ...commonParams, recordId: "new" }) }]}>
    <QueryState loading={query.isPending || subject.isPending} error={error} onRetry={refresh}><ListSection>
      <Table<Row> rowKey={row => "id" in row ? row.id : row.userId} dataSource={query.data} pagination={false} refreshing={query.isFetching} onRefresh={refresh}
        columns={[...columns, { title: "操作", key: "actions", render: (_, row) => <>
          <Button onClick={() => navigate(editPage, { ...commonParams, recordId: "id" in row ? row.id : row.userId })}>{editable && (!("state" in row) || row.state === "draft") ? "编辑" : "查看"}</Button>
          {editable && "state" in row && ["draft", "verified"].includes(row.state) && <Button onClick={() => navigate(kind === "accounts" ? "account-review" : "qualification-review", { ...commonParams, recordId: row.id })}>核验处理</Button>}
        </> }]} />
    </ListSection></QueryState>
  </CorePage>;
}
export function directoryPages(): CoreAdminContribution<ComponentType>["pages"] {
  return [{ id: "directory", path: "/directory", title: "收付款账户", menu: {}, permissions: [...permit("enterprise:read"), ...permit("accounts:read")], component: () => <DirectoryHome kind="finance" /> },
    { id: managementPage.customer, path: "/shippers", title: "货主管理", menu: {}, permissions: [...permit("enterprise:read"), ...permit("parties:read")], component: () => <DirectoryHome kind="customer" /> },
    { id: managementPage.carrier, path: "/carriers", title: "承运商管理", menu: {}, permissions: permit("enterprise:read"), component: () => <DirectoryHome kind="carrier" /> },
    { id: "carrier-members", path: "/enterprises/:enterpriseId/carrier-members", title: "承运企业成员", parent: managementPage.carrier,
      permissions: [...permit("enterprise:read"), ...permit("members:read")], component: () => <EnterpriseMembersPage fromCarrierManagement /> },
    { id: "customers", path: "/enterprises/:enterpriseId/customers", title: "货主档案", parent: managementPage.customer, permissions: permit("parties:read"), component: () => <PartiesPage kind="customer" /> },
    { id: "carriers", path: "/enterprises/:enterpriseId/carriers", title: "合作承运商", parent: managementPage.carrier, permissions: permit("parties:read"), component: () => <PartiesPage kind="carrier" /> },
    { id: "shipper-detail", path: "/enterprises/:enterpriseId/customers/:partyId", title: "货主资料", parent: "customers", permissions: permit("parties:read"), component: () => <PartyDetailPage kind="customer" /> },
    { id: "carrier-party-detail", path: "/enterprises/:enterpriseId/carriers/:partyId", title: "承运商资料", parent: "carriers", permissions: permit("parties:read"), component: () => <PartyDetailPage kind="carrier" /> },
    { id: "party-detail", path: "/enterprises/:enterpriseId/parties/:partyId", title: "主体资料", parent: "detail", permissions: permit("parties:read"), component: PartyDetailPage },
    { id: "enterprise-qualifications", path: "/enterprises/:enterpriseId/qualifications", title: "企业资质", parent: "detail", permissions: permit("qualifications:read"), component: () => <SubjectRecordsPage kind="qualifications" qualificationOwner="enterprise" /> },
    { id: "shipper-qualifications", path: "/enterprises/:enterpriseId/customers/:partyId/qualifications", title: "主体资质", parent: "shipper-detail", permissions: permit("qualifications:read"), component: () => <SubjectRecordsPage kind="qualifications" qualificationOwner="customer" /> },
    { id: "carrier-qualifications", path: "/enterprises/:enterpriseId/carriers/:partyId/qualifications", title: "承运资质", parent: "carrier-party-detail", permissions: permit("qualifications:read"), component: () => <SubjectRecordsPage kind="qualifications" qualificationOwner="carrier" /> },
    ...(["qualifications", "accounts", "customer-members"] as const).map(kind => ({ id: kind, path: `/enterprises/:enterpriseId/subjects/:subjectId/${kind}`,
      title: { qualifications: "资质资料", accounts: "收付款账户", "customer-members": "货主成员" }[kind], parent: { qualifications: "detail", accounts: "directory", "customer-members": "customers" }[kind], permissions: permit(`${kind}:read`), component: () => <SubjectRecordsPage kind={kind} /> })),
    ...Object.entries(directoryForms).map(([kind, config]) => ({ id: kind, path: `/enterprises/:enterpriseId/subjects/:subjectId/${kind}/:recordId`, title: config.title,
      parent: kind === "customer-member-edit" ? "customer-members" : kind.startsWith("qualification-") ? "qualifications" : kind.startsWith("account-") ? "accounts" : "detail",
      permissions: permit(config.read), component: () => <DirectoryFormPage kind={kind as keyof typeof directoryForms} /> }))];
}
