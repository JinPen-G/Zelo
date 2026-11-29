/** 可序列化的记录对象贡献；页面与服务共用，导入不加载数据库或Nest。 */
import { BusinessObjectSchema } from "@rental-os/core-contracts/business-components";
import { CORE_ID, CORE_VERSION } from "./contracts";
const permission = (action: string) => `${CORE_ID}:item:${action}`;
const rights = { read: permission("read"), write: permission("read"), query: permission("read"), export: permission("export") };
export const RECORD_OBJECT = BusinessObjectSchema.parse({ coreId: CORE_ID, id: "record", label: "业务记录", version: CORE_VERSION, surfaces: ["admin"],
  groups: [{ id: "identity", label: "记录资料" }, { id: "review", label: "审核说明" }],
  fields: [
    { id: "title", label: "标题", type: "text", required: true, maxLength: 160, group: "identity", queryable: true, sortable: true, permissions: rights },
    { id: "category", label: "分类", type: "enum", defaultValue: "general", required: true, group: "identity", queryable: true, sortable: true,
      options: [{ value: "general", label: "普通记录" }, { value: "review", label: "待审核记录" }], permissions: rights },
    { id: "description", label: "审核说明", type: "text", required: true, maxLength: 4000, group: "review", when: { field: "category", equals: "review" },
      queryable: true, permissions: rights },
    { id: "state", label: "状态", type: "enum", editable: false, group: "identity", queryable: true, sortable: true,
      options: [{ value: "active", label: "未归档" }, { value: "archived", label: "已归档" }], permissions: rights }
    ,{ id: "visibility", label: "记录可见范围", type: "enum", defaultValue: "private", required: true, group: "identity", queryable: true,
      options: [{ value: "private", label: "仅创建者" }, { value: "tenant", label: "租户内获权成员（需共享权限）" }], permissions: rights }
  ], defaultColumns: ["title", "category", "state"],
  extensionProfiles: [{ id: "ordinary", label: "普通字段", permissions: rights },
    { id: "private", label: "敏感字段", permissions: { read: permission("private"), write: permission("private"), query: permission("private"), export: permission("private") } }],
  actions: [
    { id: "create", label: "新建记录", kind: "create", permission: permission("create"), confirmation: "确认新增当前资料", startsNewBusiness: true },
    { id: "update", label: "保存记录", kind: "update", permission: permission("update"), confirmation: "确认保存当前版本" },
    { id: "archive", label: "归档记录", kind: "command", permission: permission("archive"), bulk: true, limit: 100, confirmation: "归档后不能继续编辑，历史资料保留" }
  ], permissions: { read: permission("read"), configure: permission("configure"), extendRead: permission("read"), extendWrite: permission("update"),
    share: permission("share"), transfer: permission("export"), comment: permission("comment"), moderate: permission("moderate"), attach: permission("attach") },
  extensions: true, comments: true, attachments: true });

export const COMPONENT_PERMISSIONS = [
  { action: "configure", name: "配置记录扩展字段" }, { action: "share", name: "共享本人记录视图" },
  { action: "export", name: "导入导出受权记录" }, { action: "comment", name: "评论本人记录" },
  { action: "moderate", name: "管理受权记录的评论" }, { action: "attach", name: "管理本人记录附件" },
  { action: "private", name: "读取及编辑敏感扩展字段" }
].map(value => ({ resource: "item", ...value }));
