/** 官网后台贡献；由公共Shell/Router登记，页面的数据和动作都调用MM04正式接口。 */
import { type ComponentType } from "react";
import { useQuery } from "@tanstack/react-query";
import { Calendar, FileText, Handshake } from "lucide-react";
import dayjs from "dayjs";
import type { CoreAdminContribution } from "@rental-os/core-contracts";
import { AppliedListSearch, useMultimodalListState } from "../transport-resources/shared";
import { CorePage, DataTableText, Select, useCoreRequest } from "@rental-os/platform-admin/core";
import { CardBadge, CardFacts, CardSection, DatePicker, Tabs, type ListCard } from "@rental-os/platform-admin/ui";
import { Button as NativeButton } from "@rental-os/platform-admin/native-ui";
import { PortalContent, PortalComment, PortalReport, PortalCooperation, PortalPage, type PortalRecord } from "../../src/portal/contracts";
import { destination, kinds, options, permit, recordTitle, states, usePortalNavigation } from "./shared";
import { PortalEditorPage } from "./editor";
import { PortalDetailPage, PortalCategoryPage } from "./records";
import { PortalSchedulesPage } from "./schedules";
import {
  CardDividerRow,
  CardMetaList,
  CardMetaRow,
  CardPillRow,
  CardStack,
  columnRole,
  MultimodalList,
  RowAction,
  RowActions,
  shortAt,
  ShortCode,
  StatusPill,
  TabularText,
} from "../list-ui";

function portalStateTone(row: PortalRecord) {
  if ("state" in row) {
    if (["published", "approved", "resolved", "accepted"].includes(row.state)) return "success" as const;
    if (["pending_review", "in_review", "submitted", "draft", "scheduled"].includes(row.state)) return "warning" as const;
    if (["rejected", "hidden", "removed"].includes(row.state)) return "error" as const;
    return "neutral" as const;
  }
  if (row.kind === "category") return row.active ? ("success" as const) : ("neutral" as const);
  return "neutral" as const;
}

function portalStateText(row: PortalRecord) {
  return "state" in row ? (states[row.state] ?? row.state) : row.kind === "category" ? (row.active ? "启用" : "停用") : "已保存";
}

function PortalHome() {
  const { can, navigate } = usePortalNavigation(), { request, queryKey } = useCoreRequest();
  const [selected, setKind] = useMultimodalListState(queryKey, "portal-tab", "content");
  const tabs = [{ key: "content", label: "内容与新闻" }, { key: "category", label: "统一分类" },
    ...(can("portal-moderation:manage") ? [{ key: "comment", label: "评论审核" }, { key: "report", label: "举报处理" }] : []),
    ...(can("portal-cooperation:manage") ? [{ key: "cooperation", label: "合作申请" }] : [])];
  const kind = tabs.some(tab => tab.key === selected) ? selected : "content";
  const [filters, setFilters] = useMultimodalListState([...queryKey, kind], "portal-filters", {
    contentKind: undefined as string | undefined, state: undefined as string | undefined,
    enterpriseId: "", search: "", categoryId: "", from: "", until: "", offset: 0, limit: 20
  });
  const { contentKind, state, enterpriseId, search, categoryId, from, until, offset, limit } = filters;
  const apply = (patch: Partial<typeof filters>) => setFilters({ ...filters, offset: 0, ...patch });
  const schema = kind === "content" ? PortalContent : kind === "comment" ? PortalComment
    : kind === "report" ? PortalReport : kind === "cooperation" ? PortalCooperation : undefined;
  const searchLabel = kind === "content" ? "标题或摘要" : kind === "category" ? "分类名称" : kind === "cooperation" ? "申请企业" : undefined;
  const create = kind === "category" ? can("portal:manage") : kind === "content" && (can("portal:manage") || can("portal-enterprise:manage"));
  const key = [...queryKey, "portal", kind, contentKind, state, enterpriseId, search, categoryId, from, until, offset, limit];
  const query = useQuery({ queryKey: key, meta: { liveRefresh: false }, queryFn: async ({ signal }) => PortalPage.parse(await request(`/portal/records/${kind}`, { signal,
    params: { offset, limit, search, state, contentKind: kind === "content" ? contentKind : undefined, enterpriseId: kind === "content" && enterpriseId ? enterpriseId : undefined,
      categoryId: kind === "content" && categoryId ? categoryId : undefined, from: kind === "content" && from ? new Date(from).toISOString() : undefined, until: kind === "content" && until ? new Date(until).toISOString() : undefined } })) });
  const cardView: (ListCard<PortalRecord> & { defaultView: "list" }) | undefined = ["content", "category", "cooperation"].includes(kind) ? {
    defaultView: "list",
    kind: "catalog",
    title: row => recordTitle(row),
    subtitle: row => row.kind === "content" ? `${kinds[row.data.kind]} · v${row.revision}` : `v${row.revision}`,
    status: row => <>
      <StatusPill tone={portalStateTone(row)}>{portalStateText(row)}</StatusPill>
      {row.kind === "content" && <CardBadge>{kinds[row.data.kind]}</CardBadge>}
    </>,
    body: row => {
      if (row.kind === "content") {
        return <CardStack>
          <CardMetaList>
            {row.summary && <CardMetaRow icon={FileText}>{row.summary}</CardMetaRow>}
            <CardMetaRow icon={Calendar} muted>计划发布：{shortAt(row.publishAt)}</CardMetaRow>
          </CardMetaList>
          <CardDividerRow label="更新时间" value={shortAt(row.updatedAt)} />
        </CardStack>;
      }
      if (row.kind === "category") {
        return <CardStack>
          <CardPillRow label="适用内容类型" items={row.contentKinds.map(v => ({ key: v, label: kinds[v], subtle: true }))} />
          <CardDividerRow label="更新时间" value={shortAt(row.updatedAt)} />
        </CardStack>;
      }
      if (row.kind === "cooperation") {
        return <CardStack>
          <CardMetaList>
            <CardMetaRow icon={Handshake}>{row.opportunitySnapshot.title}</CardMetaRow>
            <CardMetaRow icon={Calendar} muted>提交更新：{shortAt(row.updatedAt)}</CardMetaRow>
          </CardMetaList>
        </CardStack>;
      }
      return null;
    },
    details: row => (
      <CardSection title="官网资料">
        <CardFacts items={[
          { label: "标题 / 名称", value: recordTitle(row) },
          ...(row.kind === "content" ? [{ label: "内容类型", value: kinds[row.data.kind] }, { label: "计划发布", value: shortAt(row.publishAt) }] : []),
          ...(row.kind === "category" ? [{ label: "适用类型", value: row.contentKinds.map(v => kinds[v]).join("、") }] : []),
          ...(row.kind === "cooperation" ? [{ label: "目标合作机会", value: row.opportunitySnapshot.title }] : []),
          { label: "状态", value: portalStateText(row) },
          { label: "版本", value: `v${row.revision}` },
          { label: "更新时间", value: shortAt(row.updatedAt) },
        ]} />
      </CardSection>
    ),
    actions: (row, afterClose) => row.kind === "category"
      ? (can("portal:manage") ? <NativeButton variant="secondary" size="sm" onClick={() => afterClose(() => navigate("portal-category", { id: row.id }))}>编辑分类</NativeButton> : null)
      : <NativeButton variant="secondary" size="sm" onClick={() => afterClose(() => navigate("portal-detail", { kind: row.kind, id: row.id }))}>查看详情</NativeButton>,
  } : undefined;
  return <CorePage title="官网内容与合作" view={<Tabs activeKey={kind} onChange={value => setKind(value)} items={tabs} />}
    actions={create ? [{ id: "new", kind: "navigate", label: kind === "category" ? "新增分类" : "新建内容",
      to: destination(kind === "category" ? "portal-category" : "portal-edit", { id: "new" }), emphasis: "primary" }] : []}>
    <MultimodalList<PortalRecord> key={kind} query={query} queryKey={key} rowKey="id" caption="官网内容与合作" cardView={cardView}
      pagination={{ offset, limit, onChange: (next, size) => apply({ offset: next, limit: size }) }} controls={<>
      {searchLabel && <AppliedListSearch key={kind} label={searchLabel} placeholder={searchLabel} value={search} onApply={search => apply({ search })} />}
      {kind === "content" && <><Select aria-label="内容类型" value={contentKind} options={options(kinds)} allowClear placeholder="全部内容类型" onChange={value => apply({ contentKind: value })} />
        <AppliedListSearch label="获权企业标识" value={enterpriseId} placeholder="获权企业标识" onApply={enterpriseId => apply({ enterpriseId })} />
        <AppliedListSearch label="分类标识" value={categoryId} placeholder="分类标识" onApply={categoryId => apply({ categoryId })} />
        <DatePicker aria-label="发布开始时间" showTime value={from ? dayjs(from) : null} onChange={value => apply({ from: value?.toISOString() ?? "" })} /><DatePicker aria-label="发布截止时间" showTime value={until ? dayjs(until) : null} onChange={value => apply({ until: value?.toISOString() ?? "" })} /></>}
      {schema && <Select aria-label="办理状态" value={state} options={schema.shape.state.options.map(value => ({ value, label: states[value] }))} allowClear placeholder="全部状态" onChange={value => apply({ state: value })} />}
    </>} columns={[
      { key: "name", ...columnRole.primary(220), title: ({ content: "标题", category: "分类名称", cooperation: "申请企业", comment: "评论内容", report: "举报原因" } as Record<string, string>)[kind], render: (_, row) => <DataTableText primary={recordTitle(row)} secondary={row.kind === "content" ? (row.summary || `版本 v${row.revision}`) : `版本 v${row.revision}`} /> },
      ...(kind === "content" ? [{ key: "contentKind", title: "内容类型", ...columnRole.compact(104), render: (_: unknown, row: PortalRecord) => row.kind === "content" ? kinds[row.data.kind] : "—" }] : []),
      { key: "scope", ...(kind === "content" ? columnRole.dateTime(148) : kind === "comment" || kind === "report" ? columnRole.code(148) : columnRole.text(168)), title: kind === "content" ? "计划发布时间" : kind === "category" ? "适用类型" : kind === "cooperation" ? "合作机会" : "关联内容",
        render: (_, row) => row.kind === "content" ? <TabularText>{shortAt(row.publishAt)}</TabularText> : row.kind === "category" ? row.contentKinds.map(value => kinds[value]).join("、")
          : row.kind === "cooperation" ? row.opportunitySnapshot.title : "contentId" in row ? <ShortCode value={row.contentId} /> : "—" },
      { key: "state", title: "状态", ...columnRole.status(108), render: (_, row) => <StatusPill tone={portalStateTone(row)}>{portalStateText(row)}</StatusPill> },
      { key: "updatedAt", ...columnRole.dateTime(148), title: "更新时间", render: (_, row) => <TabularText>{shortAt(row.updatedAt)}</TabularText> },
      { ...columnRole.actions(96), title: "操作", render: (_, row) => <RowActions>{row.kind === "category"
        ? (can("portal:manage") ? <RowAction onClick={() => navigate("portal-category", { id: row.id })}>编辑分类</RowAction> : null)
        : <RowAction onClick={() => navigate("portal-detail", { kind: row.kind, id: row.id })}>查看详情</RowAction>}</RowActions> },
    ]} />
  </CorePage>;
}
export function portalPages(): CoreAdminContribution<ComponentType>["pages"] {
  return [{ id: "portal", path: "/portal", title: "官网内容与合作", menu: { order: 4 }, permissions: permit("portal:read"), component: PortalHome },
    { id: "portal-edit", path: "/portal/edit/:id", title: "编辑官网内容", parent: "portal", permissions: permit("portal:read"), component: PortalEditorPage },
    { id: "portal-detail", path: "/portal/records/:kind/:id", title: "官网资料与办理", parent: "portal", permissions: permit("portal:read"), component: PortalDetailPage },
    { id: "portal-schedules", path: "/portal/content/:id/schedules", title: "定时发布", parent: "portal", permissions: permit("portal:read"), component: PortalSchedulesPage },
    { id: "portal-category", path: "/portal/categories/:id", title: "内容分类", parent: "portal", permissions: permit("portal:manage"), component: PortalCategoryPage }];
}
