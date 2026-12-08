/** 本人通知沿公共列表/会话处理；正文与状态均读服务端，原操作引用另按主体保留。 */
import { useLayoutEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAdminRuntime, useAdminSession } from "../../runtime";
import { useLocale } from "../../app/locale";
import { PageHeading, QueryState, resolveAdminBrandName } from "../../shell";
import { ActionButton, Alert, Button, ListFilterItem, ListSection, Result, Segmented, Table } from "../../components/ui";
import type { PersonalInboxQuery } from "@rental-os/core-contracts/automation/http";
import { canReadPersonalInbox, queryPersonalInbox } from "./personal-inbox";
import { usePersonalInboxActions } from "./usePersonalInboxActions";
import { formatNoticeTime } from "./HeaderNotifications";
import "../workbench/workbench.css";
import "./personal-inbox.css";

export function PersonalInboxPage() {
  const session = useAdminSession(), runtime = useAdminRuntime(), { locale } = useLocale();
  if (!session.sessionVerified || !canReadPersonalInbox(session.user))
    return <Result status="403" title={locale === "en-US" ? "A verified tenant member session is required" : "请使用已验证的租户成员账号"} />;
  return <PersonalInboxContent key={runtime.currentSessionEpoch()} />;
}

function PersonalInboxContent() {
  const runtime = useAdminRuntime(), session = useAdminSession(), { locale } = useLocale(), epoch = runtime.currentSessionEpoch();
  const [view, setView] = useState<PersonalInboxQuery["view"]>("inbox");
  const [cursors, setCursors] = useState<Array<PersonalInboxQuery["cursor"]>>([undefined]), cursor = cursors[cursors.length - 1];
  const active = useRef(true);
  useLayoutEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const current = () => active.current && runtime.currentSessionEpoch() === epoch && runtime.getSession() === session
    && session.sessionVerified && canReadPersonalInbox(session.user);
  const result = useQuery({ queryKey: ["personal-inbox-state", epoch, view, cursor], retry: false, gcTime: 0, meta: { liveRefresh: false },
    queryFn: ({ signal }) => queryPersonalInbox(runtime, { view, cursor }, AbortSignal.any([signal, runtime.currentSessionSignal()]), current) });
  const actions = usePersonalInboxActions(() => result.refetch({ throwOnError: true }));
  const rows = current() && !result.error ? result.data?.rows ?? [] : [], busy = result.isPending || result.isFetching;
  const text = (zh: string, en: string) => locale === "en-US" ? en : zh;
  return <div className="platform-workbench">
    <PageHeading brandName={resolveAdminBrandName(session.tenant, session.user)} title={text("我的通知", "My notifications")} />
    {actions.unavailable && actions.error && <Alert type="warning" title={text("暂不能保存处理状态，请恢复浏览器存储后重新打开页面", "State changes are unavailable. Restore browser storage and reopen this page.")} />}
    {actions.pending && <Alert type={actions.busy ? "info" : "warning"} title={actions.busy
      ? text("正在处理通知，请稍候", "Processing this notification. Please wait.") : text("原操作结果待核对", "An operation needs reconciliation")}
      description={<><p>{text("保留原操作号；停止只阻止尚未执行的操作，已保存结果保持。", "Keep the original reference. Stopping prevents an unapplied operation; saved results remain.")} {actions.pending.operationId}</p>
        <div className="workbench-account"><ActionButton variant="secondary" intent="review" label={text("核对原结果", "Check original result")} disabled={actions.busy} onAction={() => actions.recover(false)} />
          <ActionButton variant="secondary" intent="stop" label={text("停止待核操作", "Stop pending operation")} disabled={actions.busy} onAction={() => actions.recover(true)} /></div></>} />}
    {actions.error && !actions.pending && !actions.unavailable && <Alert type="error" title={text("未能完成处理，请刷新当前通知后再操作", "The operation could not complete. Refresh the notifications before continuing.")} />}
    {actions.receipt && <Alert type={actions.receipt.outcome === "conflict" ? "warning" : "info"}
      title={actions.receipt.outcome === "applied" ? text("处理已保存，当前状态以刷新结果为准", "Saved. Refreshed results show the current state.")
        : actions.receipt.outcome === "stopped" ? text("原操作已停止，未修改通知", "The original operation was stopped without changing the notification.")
          : text("通知已被其他操作修改，请按当前状态重新办理", "Another operation changed this notification. Use its current state to continue.")} />}
    <ListSection title={text("已送达通知", "Delivered notifications")} controls={<ListFilterItem label={text("处理状态", "Notification state")} priority>
      <Segmented<PersonalInboxQuery["view"]> aria-label={text("处理状态", "Notification state")} value={view}
        options={[{ value: "inbox", label: text("收件箱", "Inbox") }, { value: "unread", label: text("未读", "Unread") }, { value: "archived", label: text("已归档", "Archived") }]}
        onChange={value => { if (current()) { setView(value); setCursors([undefined]); } }} /></ListFilterItem>}>
      <QueryState loading={result.isPending} error={result.error} onRetry={() => result.refetch({ throwOnError: true })}
        transitionKey={JSON.stringify([epoch, view, cursor, Boolean(result.error)])}>
        <Table rowKey="id" dataSource={rows} pagination={false} sorting={false} loading={result.isPending} refreshing={result.isFetching}
          onRefresh={() => result.refetch({ throwOnError: true })}
          locale={{ emptyText: result.data?.nextCursor ? text("本页没有当前可见通知，请继续查看下一页", "No visible notifications on this page. Continue to the next page.")
            : text("当前没有可见的已送达通知", "No delivered notifications are currently visible") }}
          columns={[{ title: text("状态", "State"), render: (_, row) => row.read ? text("已读", "Read") : text("未读", "Unread") },
            { title: text("标题", "Title"), dataIndex: "title" },
            { title: text("内容", "Message"), render: (_, row) => <p className="personal-inbox-message">{row.text}</p> },
            { title: text("送达时间", "Delivered"), render: (_, row) => formatNoticeTime(row.sentAt, locale) },
            { key: "actions", title: text("操作", "Actions"), render: (_, row) => <div className="workbench-account">
              <ActionButton variant="secondary" intent="confirm" disabled={actions.blocked || busy || !current() || Boolean(result.error)}
                label={row.read ? text("标为未读", "Mark unread") : text("标为已读", "Mark read")}
                onAction={() => actions.change(row, row.read ? "unread" : "read")} />
              <ActionButton variant="secondary" intent={row.archived ? "undo" : "confirm"} disabled={actions.blocked || busy || !current() || Boolean(result.error)}
                label={row.archived ? text("移回收件箱", "Restore to inbox") : text("归档", "Archive")}
                onAction={() => actions.change(row, row.archived ? "restore" : "archive")} /></div> }]} />
        <div className="workbench-pager" aria-label={text("通知分页", "Notification pages")}>
          <Button disabled={busy || Boolean(result.error) || cursors.length === 1} onClick={() => {
            if (current()) setCursors(value => value.length > 1 ? value.slice(0, -1) : value);
          }}>{text("上一页", "Previous")}</Button>
          <span>{text(`第 ${cursors.length} 页`, `Page ${cursors.length}`)}</span>
          <Button disabled={busy || Boolean(result.error) || cursors.length === 1} onClick={() => { if (current()) setCursors([undefined]); }}>{text("回到最新", "Latest")}</Button>
          <Button disabled={busy || Boolean(result.error) || !result.data?.nextCursor} onClick={() => {
            const next = result.data?.nextCursor;
            if (current() && next) setCursors(value => value[value.length - 1] === cursor ? [...value, next] : value);
          }}>{text("下一页", "Next")}</Button>
        </div>
      </QueryState>
    </ListSection>
  </div>;
}
