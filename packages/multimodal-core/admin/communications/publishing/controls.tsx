/** 原发布者状态入口复用同一通知及详情路由；只显示原版本引用，不读取受限正文或另建撤回操作。 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CoreList, CorePage, Select, useCoreRequest } from "@rental-os/platform-admin/core";
import { Button, DataTableText, RecordFacts } from "@rental-os/platform-admin/ui";
import { parseNotificationControlPage, type NotificationControl } from "../../../src/communications/publishing/contracts";
import { at, destination, options, publishingStates, usePublishingNavigation } from "./shared";

export function NotificationControlsPage() {
  const { request, queryKey } = useCoreRequest(), { navigate } = usePublishingNavigation();
  const [offset, setOffset] = useState(0), [limit, setLimit] = useState(20), [state, setState] = useState<NotificationControl["state"]>();
  const key = [...queryKey, "notification-controls", offset, limit, state];
  const query = useQuery({ queryKey: key, queryFn: async ({ signal }) => parseNotificationControlPage(await request("/notification-controls", { params: { offset, limit, state }, signal })) });
  const data = !query.error && !query.isFetching ? query.data : undefined;
  return <CorePage actions={[{ id: "back", label: "通知发布", kind: "navigate", slot: "navigation", to: destination("notification-publishing") }]}>
    <CoreList<NotificationControl> query={{ ...query, data }} queryKey={key} rowKey="id"
      pagination={{ offset, limit, onChange: (nextOffset, nextLimit) => { setOffset(nextOffset); setLimit(nextLimit); } }}
      controls={<Select placeholder="全部原状态" value={state} options={options(publishingStates)} allowClear onChange={value => { setState(value); setOffset(0); }} />}
      columns={[
        { title: "通知引用", key: "notification", render: (_, row) => <DataTableText primary={row.id} secondary={`当前版本 ${row.revision}`} /> },
        { title: "原状态", dataIndex: "state", render: value => publishingStates[value as NotificationControl["state"]] },
        { title: "最近更新", dataIndex: "updatedAt", render: at },
        { title: "操作", key: "action", render: (_, row) => <Button disabled={query.isFetching} onClick={() => navigate("notification-detail", { recordId: row.id })}>查看状态</Button> }
      ]} />
  </CorePage>;
}

export function NotificationControlFacts({ control }: { control: NotificationControl }) {
  return <RecordFacts items={[
    { key: "notification", label: "原通知", value: control.id }, { key: "enterprise", label: "发布主体", value: control.enterpriseId ?? "公共运营" },
    { key: "revision", label: "当前版本", value: control.revision }, { key: "state", label: "原状态", value: publishingStates[control.state] },
    { key: "updated", label: "最近更新", value: at(control.updatedAt) },
    { key: "publication", label: "原发布版本", value: control.publication?.revision ?? "尚未发布" },
    { key: "operation", label: "原投递操作", value: control.publication?.operationId ?? "尚无原投递操作" },
    { key: "withdrawn", label: "原撤回时间", value: at(control.publication?.withdrawnAt ?? null) }
  ]} />;
}
