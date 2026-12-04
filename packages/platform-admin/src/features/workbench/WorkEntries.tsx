/** 工作台只汇集原通知和审核入口；读取与办理仍由原页面负责，不建立消息或审批副本。 */
import { useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { useNavigate } from "react-router-dom";
import { corePageText, isCoreVersionSupported, type CoreRegisteredPage, type CoreScopeReference } from "@rental-os/core-contracts";
import { usePlatformApplication } from "../../application-context";
import { useAdminRuntime } from "../../runtime";
import { useCoreSession } from "../../core/useCoreSession";
import { useCoreScope } from "../../core/useCoreScope";
import { coreWorkLocation } from "../../core/work-sources";
import { useLocale } from "../../app/locale";
import { Button, Empty, ListSection } from "../../components/ui";

export function WorkEntries({ chosen }: { chosen: string }) {
  const { pages = new Map() } = usePlatformApplication(), cores = useCoreSession(), { locale } = useLocale();
  const text = (zh: string, en: string) => locale === "en-US" ? en : zh;
  const entries = [...pages.values()].filter(page => page.definition.workEntry && (chosen === "*" || chosen === page.coreId)
    && cores.canAccess(page.coreId, page.definition.permissions));
  return <>{(["notifications", "approvals"] as const).map(kind => {
    const selected = entries.filter(page => page.definition.workEntry?.kind === kind);
    return <ListSection key={kind} title={kind === "notifications" ? text("通知入口", "Notifications") : text("审批入口", "Reviews & approvals")}>
      {selected.length ? <ul className="workbench-links">{selected.map(page => <WorkEntry key={page.key} page={page} />)}</ul>
        : <Empty description={kind === "notifications" ? text("当前范围没有已接入且获权的通知入口", "No connected notification page is available in this scope")
          : text("当前范围没有已接入且获权的审批入口", "No connected review page is available in this scope")} />}
    </ListSection>;
  })}</>;
}

function WorkEntry({ page }: { page: CoreRegisteredPage<unknown> }) {
  const { pages = new Map(), getCoreContainer } = usePlatformApplication(), runtime = useAdminRuntime();
  const cores = useCoreSession(), { locale } = useLocale(), navigate = useNavigate();
  const active = useRef(true);
  useLayoutEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const containerKey = useSyncExternalStore(runtime.subscribe, () => JSON.stringify(getCoreContainer?.(page.coreId, page.definition.id)) ?? "");
  const container: CoreScopeReference["container"] = containerKey ? JSON.parse(containerKey) : undefined;
  const scope = useCoreScope(page.coreId, container), range = page.definition.workEntry?.data;
  const supported = scope.data?.status === "bound" && (!range || isCoreVersionSupported(scope.data.binding.dataVersion, range));
  const current = () => active.current && scope.ready && scope.isCurrent() && supported
    && (JSON.stringify(getCoreContainer?.(page.coreId, page.definition.id)) ?? "") === containerKey
    && cores.canAccess(page.coreId, page.definition.permissions);
  const text = (zh: string, en: string) => locale === "en-US" ? en : zh;
  const name = cores.data?.cores.find(entry => entry.core.id === page.coreId)?.core.name ?? page.coreId;
  const label = scope.isPending ? text("读取中", "Loading") : scope.error ? text("重试", "Retry")
    : !scope.ready ? text("尚未就绪", "Not ready") : !supported ? text("需升级此 Core", "Core upgrade required") : text("打开", "Open");
  return <li><span>{name} · {corePageText(page.definition.title, locale)}</span>
    <Button disabled={scope.isPending || !scope.error && !current()} onClick={() => {
      if (scope.error) { void scope.refetch(); return; }
      if (!current()) return;
      const href = coreWorkLocation(page, { coreId: page.coreId, pageId: page.definition.id }, pages,
        target => target.key === page.key && current());
      if (href) navigate(href);
    }}>{label}</Button>
  </li>;
}
