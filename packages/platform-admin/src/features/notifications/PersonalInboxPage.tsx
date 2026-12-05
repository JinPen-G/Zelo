/** 普通成员只读本人已送达通知；沿原公共列表/会话，不承接管理控制或本机消息状态。 */
import { useLayoutEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAdminRuntime, useAdminSession } from "../../runtime";
import { useLocale } from "../../app/locale";
import { PageHeading, QueryState, resolveAdminBrandName } from "../../shell";
import { Button, ListSection, Result, Table } from "../../components/ui";
import { canReadPersonalInbox, readPersonalInbox } from "./personal-inbox";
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
  const [cursors, setCursors] = useState<Array<string | undefined>>([undefined]), cursor = cursors[cursors.length - 1];
  const active = useRef(true);
  useLayoutEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const current = () => active.current && runtime.currentSessionEpoch() === epoch && runtime.getSession() === session
    && session.sessionVerified && canReadPersonalInbox(session.user);
  const result = useQuery({ queryKey: ["personal-inbox", epoch, cursor], retry: false, gcTime: 0, meta: { liveRefresh: false },
    queryFn: ({ signal }) => readPersonalInbox(runtime, cursor, AbortSignal.any([signal, runtime.currentSessionSignal()]), current) });
  const rows = current() && !result.error ? result.data?.rows ?? [] : [], busy = result.isPending || result.isFetching;
  const text = (zh: string, en: string) => locale === "en-US" ? en : zh;
  return <div className="platform-workbench">
    <PageHeading brandName={resolveAdminBrandName(session.tenant, session.user)} title={text("我的通知", "My notifications")} />
    <ListSection title={text("已送达通知", "Delivered notifications")}>
      <QueryState loading={result.isPending} error={result.error} onRetry={() => result.refetch({ throwOnError: true })}
        transitionKey={JSON.stringify([epoch, cursor, Boolean(result.error)])}>
        <Table rowKey="id" dataSource={rows} pagination={false} sorting={false} loading={result.isPending} refreshing={result.isFetching}
          onRefresh={() => result.refetch({ throwOnError: true })}
          locale={{ emptyText: result.data?.nextCursor ? text("本页没有当前可见通知，请继续查看下一页", "No visible notifications on this page. Continue to the next page.")
            : text("当前没有可见的已送达通知", "No delivered notifications are currently visible") }}
          columns={[{ title: text("标题", "Title"), dataIndex: "title" },
            { title: text("内容", "Message"), render: (_, row) => <p className="personal-inbox-message">{row.text}</p> },
            { title: text("送达时间", "Delivered"), render: (_, row) => formatNoticeTime(row.sentAt, locale) }]} />
        <div className="workbench-pager" aria-label={text("通知分页", "Notification pages")}>
          <Button disabled={busy || Boolean(result.error) || cursors.length === 1} onClick={() => {
            if (current()) setCursors(value => value.length > 1 ? value.slice(0, -1) : value);
          }}>{text("上一页", "Previous")}</Button>
          <span>{text(`第 ${cursors.length} 页`, `Page ${cursors.length}`)}</span>
          <Button disabled={busy || Boolean(result.error) || !result.data?.nextCursor} onClick={() => {
            const next = result.data?.nextCursor;
            if (current() && next) setCursors(value => value[value.length - 1] === cursor ? [...value, next] : value);
          }}>{text("下一页", "Next")}</Button>
        </div>
      </QueryState>
    </ListSection>
  </div>;
}
