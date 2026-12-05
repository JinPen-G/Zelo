/** 本人提及沿原评论/对象权威分页读取；只导航登记详情，不存已读副本或派发通知。 */
import { useLayoutEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { corePageKey, resolveCorePageLocation } from "@rental-os/core-contracts";
import type { BusinessMentionCursor, BusinessMentionPage } from "@rental-os/core-contracts/business-components-http";
import { usePlatformApplication } from "../application-context";
import { useAdminRuntime } from "../runtime";
import { useLocale } from "../app/locale";
import { CorePage, useCorePageHost } from "../core/CorePage";
import { QueryState } from "../components/QueryState";
import { Button, DataTableText, ListFilterBar, ListSection, Table } from "../components/ui";
import { useBusinessRequest } from "./client";

export function BusinessMentionsPage({ objectType, listPage, detailPage, objectParam = "itemId" }: {
  objectType: string; listPage: string; detailPage: string; objectParam?: string;
}) {
  const host = useCorePageHost(), runtime = useAdminRuntime(), { getCoreContainer } = usePlatformApplication(), { locale } = useLocale();
  const { call, queryKey } = useBusinessRequest(objectType), epoch = runtime.currentSessionEpoch();
  const live = useRef(host); live.current = host;
  const active = useRef(true);
  useLayoutEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const current = () => active.current && runtime.currentSessionEpoch() === epoch && live.current.lifetimeKey === host.lifetimeKey
    && live.current.canAccess(host.page.coreId, host.page.definition.permissions);
  const [position, setPosition] = useState<{ index: number; cursors: Array<BusinessMentionCursor | undefined> }>({ index: 0, cursors: [undefined] });
  const cursor = position.cursors[position.index], cursorKey = JSON.stringify(cursor ?? null);
  const query = useQuery({ queryKey: [...queryKey, "mention-page", cursor],
    queryFn: async ({ signal }) => {
      const page = await call<BusinessMentionPage>("mention-page", cursor ? { cursor } : {}, signal);
      if (!current() || signal.aborted) throw new DOMException("原提及页面已失效", "AbortError");
      const next = page.nextCursor;
      if (next && cursor && (next.createdAt > cursor.createdAt || next.createdAt === cursor.createdAt && next.id >= cursor.id))
        throw new Error("提及分页位置未向前推进，请刷新后重试");
      return page;
    }, retry: false, gcTime: 0, meta: { liveRefresh: false } });
  const busy = query.isPending || query.isFetching;
  const items = !query.error && current() ? query.data?.items ?? [] : [];
  const text = (zh: string, en: string) => locale === "en-US" ? en : zh;
  const target = (objectId: string) => {
    const page = host.pages.get(corePageKey(host.page.coreId, detailPage));
    if (!current() || !page || !host.canAccess(page.coreId, page.definition.permissions)
      || JSON.stringify(getCoreContainer?.(page.coreId, detailPage)) !== JSON.stringify(host.binding?.container)) return null;
    try { return resolveCorePageLocation(host.pages, { coreId: page.coreId, pageId: detailPage, params: { [objectParam]: objectId } }); }
    catch { return null; }
  };
  const move = (direction: -1 | 1) => {
    if (!current() || busy || query.error || direction === -1 && position.index === 0 || direction === 1 && !query.data?.nextCursor) return;
    const next = query.data?.nextCursor;
    setPosition(value => {
      if (value.index !== position.index || JSON.stringify(value.cursors[value.index] ?? null) !== cursorKey) return value;
      return direction === -1 ? { ...value, index: value.index - 1 }
        : { index: value.index + 1, cursors: [...value.cursors.slice(0, value.index + 1), next!] };
    });
  };
  return <CorePage actions={[{ id: "records", kind: "navigate", label: text("返回记录", "Back to records"),
    to: { coreId: host.page.coreId, pageId: listPage } }]}>
    <ListSection title={text("提及我的评论", "Comments mentioning me")}>
      <QueryState loading={query.isPending} error={query.error} onRetry={query.refetch}
        transitionKey={JSON.stringify([host.lifetimeKey, cursorKey, Boolean(query.error)])}>
        <Table<BusinessMentionPage["items"][number]> rowKey="id" dataSource={items} pagination={false} sorting={false}
          refreshing={query.isFetching} onRefresh={query.refetch}
          locale={{ emptyText: query.data?.nextCursor ? text("本页暂无可查看的提及，可以继续下一页", "No available mentions on this page. Continue to the next page.")
            : text("当前没有可查看的提及", "No available mentions") }}
          columns={[{ title: text("当前评论", "Current comment"), key: "text", render: (_, row) => <DataTableText primary={row.text}
            secondary={new Date(row.updatedAt).toLocaleString(locale)} /> },
          { title: text("操作", "Action"), key: "actions", render: (_, row) => <Button disabled={busy || !target(row.objectId)}
            onClick={() => { const href = target(row.objectId); if (href && !busy && !query.error) host.navigate(href); }}>{text("打开记录", "Open record")}</Button> }]} />
        <nav aria-label={text("提及分页", "Mention pages")}><ListFilterBar>
          <Button disabled={busy || !!query.error || position.index === 0} onClick={() => move(-1)}>{text("上一页", "Previous")}</Button>
          <span>{text(`第 ${position.index + 1} 页`, `Page ${position.index + 1}`)}</span>
          <Button disabled={busy || !!query.error || !query.data?.nextCursor} onClick={() => move(1)}>{text("下一页", "Next")}</Button>
          {position.index > 0 && <Button disabled={busy} onClick={() => {
            if (current()) setPosition({ index: 0, cursors: [undefined] });
          }}>{text("返回最新提及", "Latest mentions")}</Button>}
        </ListFilterBar></nav>
      </QueryState>
    </ListSection>
  </CorePage>;
}
