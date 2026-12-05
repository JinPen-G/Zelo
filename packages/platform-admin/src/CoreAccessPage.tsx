/** 公共目录选择真实租户/成员和已登记Core；授权命令及原结果由同一Core管理面板处理。 */
import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { Blocks, Building2, UserCheck, X } from "lucide-react";
import type { CoreSessionContext } from "@rental-os/core-contracts";
import type { PlatformTenantSummary, SystemUserRow } from "@rental-os/platform-contracts";
import { Alert, Button, DataTableStatus, Empty, Result, Select } from "./components/ui";
import { PageHeading, QueryState } from "./shell";
import { CoreDeploymentAdmissionPanel, CoreMemberAssignmentPanel, CoreTenantGrantPanel, useCoreManagementApi, useCoreSession } from "./core";
import { useAdminSession } from "./runtime";
import { useLocale } from "./app/locale";
import { usePlatformApplication } from "./application-context";
import { canManagePublicResource } from "./application-access";
import ui from "./components/platform/PlatformConsole.module.css";

type Target = { id: string; name: string; label: string; status: "active" | "frozen" | "disabled" };

function AccessDirectory({ audience, cores, targets, loading, error, retry }: {
  audience: "saas" | "tenant"; cores: readonly Pick<CoreSessionContext["assignable"][number], "id" | "name" | "version">[];
  targets: readonly Target[]; loading: boolean; error: unknown; retry: () => unknown;
}) {
  const { brandName } = usePlatformApplication(), { locale } = useLocale(), en = locale === "en-US";
  const [params, setParams] = useSearchParams();
  const target = targets.find(item => item.id === params.get("target"));
  const core = cores.find(item => item.id === params.get("core"));
  const title = audience === "saas" ? en ? "Tenant Core access" : "租户 Core 授权" : en ? "Member Core access" : "成员 Core 分配";
  const targetLabel = audience === "saas" ? en ? "Tenant" : "目标租户" : en ? "Member" : "目标成员";
  const selectionMissing = params.has("target") && !target || params.has("core") && !core;
  const choose = (key: "target" | "core", value: string | undefined) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    setParams(next);
  };
  const clearAll = () => {
    const next = new URLSearchParams(params);
    next.delete("target");
    next.delete("core");
    setParams(next);
  };
  const targetStatusTone = target?.status === "active" ? "success" : target?.status === "frozen" ? "warning" : "neutral";
  const targetStatusLabel = target?.status === "active"
    ? (en ? "Active" : "正常")
    : target?.status === "frozen" ? (en ? "Frozen" : "已冻结") : (en ? "Disabled" : "已停用");

  return <><PageHeading title={title} brandName={brandName} />
    <QueryState loading={loading} error={error} onRetry={retry}>
      <div className={ui.root}>
        {selectionMissing && <Alert type="warning" title={en ? "The selection is outside the current authorized directory. Choose it again." : "所选对象不在当前授权目录中，请重新选择。"} />}
        {!error && !loading && (!cores.length
          ? <section className={ui.panelCard}><div className={ui.stateCard}>
            <span className={ui.stateIcon}><Blocks size={20} strokeWidth={1.75} aria-hidden="true" /></span>
            <Empty description={audience === "saas" ? en ? "No Core is registered in this deployment." : "当前部署尚未注册业务 Core。"
              : en ? "Ask your SaaS administrator to enable a Core for this tenant." : "请联系 SaaS 管理员为租户开通业务 Core。"} />
          </div></section>
          : <>
            {/* 顶部授权对象与业务 Core 选择工作栏 */}
            <section className={ui.panelCard} aria-label={en ? "Target and Core selection" : "授权对象与 Core 选择"}>
              <div className={ui.panelHeader}>
                <div className={ui.panelTitleBlock}>
                  <div className={ui.panelTitleGroup}>
                    <h2 className={ui.panelTitle}>{en ? "Directory & Core selector" : "授权对象与业务 Core"}</h2>
                    <span className={ui.panelCount}>{en ? `${targets.length} entries · ${cores.length} Cores` : `${targets.length} 个对象 · ${cores.length} 个 Core`}</span>
                  </div>
                  <p className={ui.panelSubtitle}>{audience === "saas"
                    ? (en ? "Select a tenant and a registered Core to inspect live deployment admission and tenant access grants." : "选择租户与已注册业务 Core，读取当前部署准入与租户授权状态。")
                    : (en ? "Select a member and an assigned Core to manage member access." : "选择成员与已开通业务 Core，管理该成员的访问分配。")}</p>
                </div>
                {(target || core) && <div className={ui.panelActions}>
                  <Button type="text" size="small" onClick={clearAll}><X size={14} aria-hidden="true" />{en ? "Clear selection" : "清除选择"}</Button>
                </div>}
              </div>
              <div className={ui.selectorBar}>
                {targets.length > 0 && <div className={ui.selectorField}>
                  <span className={ui.selectorFieldLabel}>{targetLabel}</span>
                  <Select<string> showSearch={{ optionFilterProp: "label" }} allowClear popupMatchSelectWidth={false}
                    style={{ width: "100%" }} aria-label={targetLabel}
                    placeholder={audience === "saas" ? en ? "Choose a tenant" : "选择租户" : en ? "Choose a member" : "选择成员"}
                    value={target?.id} options={targets.map(item => ({ value: item.id, label: item.label }))}
                    onChange={value => choose("target", value)} />
                </div>}
                <div className={`${ui.selectorField} ${ui.selectorFieldCore}`}>
                  <span className={ui.selectorFieldLabel}>{en ? "Business Core" : "业务 Core"}</span>
                  <Select<string> aria-label={en ? "Business Core" : "业务 Core"} placeholder={en ? "Choose a Core" : "选择 Core"}
                    allowClear popupMatchSelectWidth={false} style={{ width: "100%" }}
                    value={core?.id} options={cores.map(item => ({ value: item.id, label: `${item.name} v${item.version}` }))}
                    onChange={value => choose("core", value)} />
                </div>
                {(target || core) && <div className={ui.selectorSummary}>
                  {target && <DataTableStatus tone={targetStatusTone}>{target.name} · {targetStatusLabel}</DataTableStatus>}
                  {core && <DataTableStatus tone="neutral">{`${core.name} v${core.version}`}</DataTableStatus>}
                </div>}
              </div>
            </section>

            {/* 部署准入属于已登记Core，首次安装没有业务租户时也须能核对。 */}
            {audience === "saas" && core && !target && !selectionMissing && <CoreDeploymentAdmissionPanel core={core} />}
            {/* 主体内容：选中后租户授权优先，未选态提供两步引导与快捷选择芯片 */}
            {!targets.length ? <section className={ui.panelCard}><div className={ui.panelBody}>
              <Empty description={audience === "saas" ? en ? "No manageable business tenants yet. Select a Core to check deployment admission."
                : "尚无可管理的业务租户，可先选择 Core 核对部署准入。" : en ? "No authorized directory entries." : "当前没有可管理的目录对象。"} />
            </div></section>
              : !selectionMissing && (target && core
                ? audience === "saas"
                  ? <div className={ui.splitGrid}>
                    <CoreTenantGrantPanel tenant={target} core={core} />
                    <CoreDeploymentAdmissionPanel core={core} />
                  </div>
                  : <CoreMemberAssignmentPanel member={target} core={core} />
                : <>
                  <section className={ui.panelCard} aria-label={en ? "Selection guide" : "操作引导"}>
                    <div className={ui.panelBody}>
                      <div className={ui.guideGrid}>
                        <div className={ui.guideStep}>
                          <span className={ui.stepIndex}>1</span>
                          <div className={ui.boundaryBody}>
                            <p className={ui.boundaryTitle}>{audience === "saas" ? (en ? "Choose a tenant" : "选择目标租户") : (en ? "Choose a member" : "选择目标成员")}</p>
                            <p className={ui.boundaryDesc}>{audience === "saas"
                              ? (en ? "Tenant grants only apply to active tenants; frozen or disabled accounts retain historical records." : "仅可对正常状态租户开通新 Core；冻结或停用租户保留既有授权记录。")
                              : (en ? "Select the member whose Core access should be verified or updated." : "选择需要核对或调整 Core 分配关系的成员账号。")}</p>
                          </div>
                        </div>
                        <div className={ui.guideStep}>
                          <span className={ui.stepIndex}>2</span>
                          <div className={ui.boundaryBody}>
                            <p className={ui.boundaryTitle}>{en ? "Choose a registered Core" : "选择已注册业务 Core"}</p>
                            <p className={ui.boundaryDesc}>{en ? "Reads real-time access receipts and deployment admission state from the server." : "选定后将实时读取服务端当前授权状态、修订号与部署准入预检结果。"}</p>
                          </div>
                        </div>
                      </div>
                      {!target && targets.length > 0 && <div className={ui.quickPickRow}>
                        <span className={ui.quickPickLabel}>{audience === "saas" ? (en ? "Quick pick tenant:" : "快捷选择租户：") : (en ? "Quick pick member:" : "快捷选择成员：")}</span>
                        {targets.slice(0, 6).map(item => <button key={item.id} type="button" className={ui.quickChip}
                          onClick={() => choose("target", item.id)}>
                          {audience === "saas" ? <Building2 size={13} aria-hidden="true" /> : <UserCheck size={13} aria-hidden="true" />}
                          <span>{item.name}</span>
                        </button>)}
                      </div>}
                      {!core && cores.length > 0 && <div className={ui.quickPickRow}>
                        <span className={ui.quickPickLabel}>{en ? "Quick pick Core:" : "快捷选择 Core："}</span>
                        {cores.slice(0, 6).map(item => <button key={item.id} type="button" className={ui.quickChip}
                          onClick={() => choose("core", item.id)}>
                          <Blocks size={13} aria-hidden="true" />
                          <span>{`${item.name} v${item.version}`}</span>
                        </button>)}
                      </div>}
                    </div>
                  </section>
                </>)}
          </>)}
      </div>
    </QueryState></>;
}

function TenantDirectory() {
  const { session } = usePlatformApplication(), api = useCoreManagementApi();
  const key = ["public-core-access-directory", session.currentSessionEpoch(), "saas"];
  const tenants = useQuery({ queryKey: [...key, "tenants"], queryFn: ({ signal }) =>
    session.runtime.request<PlatformTenantSummary[]>("/platform/tenants", { signal }), meta: { liveRefresh: false } });
  const cores = useQuery({ queryKey: [...key, "registered"], queryFn: ({ signal }) => api.registered(signal), meta: { liveRefresh: false } });
  return <AccessDirectory audience="saas" cores={cores.data ?? []} targets={(tenants.data ?? []).filter(item => item.tenantCode !== "platform")
    .map(item => ({ id: item.tenantId, name: item.tenantName, label: `${item.tenantName} (${item.tenantCode})`, status: item.tenantStatus }))}
    loading={tenants.isPending || cores.isPending} error={tenants.error || cores.error}
    retry={() => Promise.all([tenants.refetch(), cores.refetch()])} />;
}

function MemberDirectory() {
  const { session } = usePlatformApplication(), context = useCoreSession();
  const members = useQuery({ queryKey: ["public-core-access-directory", session.currentSessionEpoch(), "tenant", "members"],
    queryFn: ({ signal }) => session.runtime.request<SystemUserRow[]>("/platform/users", { signal }),
    enabled: context.data?.canManageMembers === true, meta: { liveRefresh: false } });
  if (context.data && !context.data.canManageMembers) return <Result status="403" title="403" />;
  return <AccessDirectory audience="tenant" cores={context.data?.assignable ?? []} targets={(members.data ?? [])
    .map(item => ({ id: item.id, name: item.displayName, label: `${item.displayName} (${item.account})`, status: item.isActive ? "active" : "disabled" }))}
    loading={context.isPending || !context.error && members.isPending} error={context.error || members.error}
    retry={async () => {
      const current = await context.refetch();
      if (current.isError) throw current.error;
      if (!current.data?.canManageMembers) return;
      const result = await members.refetch();
      if (result.isError) throw result.error;
    }} />;
}

export function CoreAccessPage({ audience }: { audience: "saas" | "tenant" }) {
  const { user, sessionVerified } = useAdminSession();
  if (!sessionVerified || !canManagePublicResource(user, audience, audience === "saas" ? "system:tenant:manage" : "system:user:manage"))
    return <Result status="403" title="403" />;
  return audience === "saas" ? <TenantDirectory /> : <MemberDirectory />;
}
