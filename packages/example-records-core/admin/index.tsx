/** 记录Core只贡献路由和对象声明；通用列表/详情/表单/字段/传输/讨论由公共后台实现。 */
import type { ComponentType } from "react";
import type { CoreAdminContribution } from "@rental-os/core-contracts";
import { Alert, CorePage, QueryState, useCoreBinding, useLocale, type CoreAdminPageAction } from "@rental-os/platform-admin/core";
import { BusinessListPage, BusinessRecordPage, BusinessDefinitionPage, BusinessTransferPage, BusinessMentionsPage } from "@rental-os/platform-admin/business-components";
import { CORE_ID, CORE_VERSION } from "@rental-os/example-records-core/contracts";
const routes = { list: "items", create: "create", detail: "detail", fields: "fields", transfer: "transfer", mentions: "mentions" };
const page = (pageId: string) => ({ coreId: CORE_ID, pageId });
const permission = (action: string) => [{ resource: "item", action }];
export function ItemsPage() { return <BusinessListPage objectType="record" routes={routes} />; }
export function CreateItemPage() { return <BusinessRecordPage objectType="record" routes={routes} create />; }
export function ItemDetailPage() { return <BusinessRecordPage objectType="record" routes={routes} />; }
function FieldsPage() { return <BusinessDefinitionPage objectType="record" routes={routes} />; }
function TransferPage() { return <BusinessTransferPage objectType="record" routes={routes} />; }
function MentionsPage() { return <BusinessMentionsPage objectType="record" listPage={routes.list} detailPage={routes.detail} />; }
/** 条目没有额外初始化配置；首次设置使用平台绑定服务，重新进入只读取原绑定。 */
export function ItemsSetupPage() {
  const setting = useCoreBinding(CORE_ID), { locale } = useLocale();
  const text = (zh: string, en: string) => locale === "en-US" ? en : zh;
  const actions: CoreAdminPageAction<Record<string, unknown>>[] = [];
  if (setting.original && setting.canManage) actions.push({ id: "reconcile", kind: "command", intent: "review", emphasis: "primary",
    label: text("核对原设置", "Read original setup"), disabled: setting.busy, execute: setting.reconcile });
  else if (setting.binding) actions.push({ id: "items", kind: "navigate", label: text("进入条目", "Open items"),
    emphasis: "primary", to: page("items") });
  else if (setting.canInitialize) actions.push({ id: "initialize", kind: "command", intent: "confirm", emphasis: "primary",
    label: text("完成条目设置", "Complete item setup"), disabled: setting.busy || setting.loading || Boolean(setting.error),
    execute: () => setting.initialize() });
  return <CorePage actions={actions}>
    <QueryState loading={setting.loading} error={setting.error} onRetry={setting.refetch}>
      {!setting.canManage ? <Alert type="info" title={text("请联系租户管理员完成条目设置", "Ask your tenant administrator to complete item setup")} />
        : setting.binding ? <p>{text("条目设置已完成，已有条目与操作记录继续保留。", "Item setup is complete. Existing items and operation records are retained.")}</p>
          : <p>{text("条目不需要额外配置，完成设置后即可按当前权限使用。", "No additional configuration is needed. Complete setup to use items with your current access.")}</p>}
    </QueryState>
    {setting.original && <Alert type="warning" title={text("原设置结果待核对", "The original setup needs confirmation")}
      description={`${text("请先核对原操作，暂未取得收据不表示可以重新提交。核对编号", "Read the original operation first. A missing receipt does not permit resubmission. Reference")} ${setting.original.operationId}`} />}
    {!setting.original && setting.failure === "rejected" && <Alert type="error" title={text("设置被拒绝，请核对当前权限和状态", "Setup was rejected. Check your current access and state")} />}
  </CorePage>;
}

export function createAdmin(): CoreAdminContribution<ComponentType> {
  return { coreId: CORE_ID, implementationVersion: CORE_VERSION, pages: [
    { id: "items", path: "/items", title: "业务记录", menu: {}, permissions: permission("read"), component: ItemsPage },
    { id: "mentions", path: "/mentions", title: { default: "我的提及", translations: { "en-US": "My mentions" } }, parent: "items",
      workEntry: { kind: "notifications" }, permissions: permission("read"), component: MentionsPage },
    { id: "setup", path: "/setup", title: "记录设置", purpose: "configuration", menu: { order: 10 }, permissions: [], component: ItemsSetupPage },
    { id: "create", path: "/items/new", title: "新建记录", parent: "items", permissions: [...permission("read"), ...permission("create")], component: CreateItemPage },
    { id: "detail", path: "/items/:itemId", title: "记录详情", parent: "items", permissions: permission("read"), component: ItemDetailPage },
    { id: "fields", path: "/fields", title: "扩展字段", parent: "items", permissions: [...permission("read"), ...permission("configure")], component: FieldsPage },
    { id: "transfer", path: "/transfers", title: "导入与原批次", parent: "items", permissions: permission("read"), component: TransferPage }
  ] };
}
