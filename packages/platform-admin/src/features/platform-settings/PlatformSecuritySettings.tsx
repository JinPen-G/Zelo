/** 原安全基线表单与概览。宿主供给当前会话、请求和缓存，草稿保护及单次保存沿原适配。 */
import { useRef, useState } from "react";
import { InputNumber } from "antd";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { Lock, ShieldCheck } from "lucide-react";
import type { SystemSecurityBaselineConfig } from "@rental-os/platform-contracts";
import { usePlatformSettingsApi } from "./client";
import { canReadSecurityBaseline, canWriteSecurityBaseline, PLATFORM_SETTINGS_ROUTES } from "./platformSettingsAccess";
import { useAdminRuntime, useAdminSession } from "../../runtime";
import { useLocale } from "../../app/locale";
import { resolveAdminBrandName } from "../../app/branding";
import { useServerFormSync } from "../../app/useServerFormSync";
import { QueryState } from "../../components/QueryState";
import { PageHeading } from "../../components/PageHeading";
import { SettingsWorkspace } from "../../components/settings/SettingsWorkspace";
import { WorkspacePageActions } from "../../components/workspace/WorkspaceHeader";
import { ActionButton, Alert, App, Button, ConfirmAction, DataTableStatus, Form, SaveButton, Select, Switch } from "../../components/ui";
import ui from "../../components/platform/PlatformConsole.module.css";
import styles from "./PlatformSettings.module.css";

const MASKING_FIELDS = [
  { key: "phone", label: "手机号", hint: "列表与导出视图中默认隐藏中间四位号码" },
  { key: "identityNo", label: "身份证", hint: "仅保留首尾校验位，防止证件号明文外泄" },
  { key: "driverLicenseNo", label: "资质证件", hint: "对驾驶证与行业资质编号应用统一脱敏规则" },
  { key: "email", label: "邮箱", hint: "对客户及运营联系邮箱前缀做局部遮蔽" },
  { key: "apiKey", label: "API Key", hint: "配置页与审计记录禁止回显完整凭据明文" },
] as const;

export function PlatformSecuritySettings() {
  const { t } = useLocale();
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const api = usePlatformSettingsApi();
  const runtime = useAdminRuntime();
  const { user, sessionVerified } = useAdminSession();
  const epoch = runtime.currentSessionEpoch();
  const allowed = sessionVerified && canReadSecurityBaseline(user);
  const canSave = sessionVerified && canWriteSecurityBaseline(user);
  const pending = useRef<Promise<SystemSecurityBaselineConfig> | null>(null);
  const [form] = Form.useForm<SystemSecurityBaselineConfig>();
  const [resetVersion, setResetVersion] = useState(0);
  const security = useQuery({ queryKey: ["security-baseline", runtime.currentSessionEpoch()], queryFn: ({ signal }) => api.securityBaseline(signal), enabled: allowed, meta: { liveRefresh: false } });
  const isCurrent = useServerFormSync(form, security.data, () => { if (security.data) form.setFieldsValue(security.data); }, String(resetVersion));
  const save = useMutation({
    mutationFn: (config: SystemSecurityBaselineConfig) => {
      const current = runtime.getSession();
      if (runtime.currentSessionEpoch() !== epoch || !current.sessionVerified || !canWriteSecurityBaseline(current.user)) throw new Error(t("当前没有平台参数管理权限"));
      if (!isCurrent()) throw new Error(t("服务端配置已变更，请重新打开本页核对后再保存"));
      return api.saveSecurityBaseline(config);
    },
    onSuccess: async () => {
      if (runtime.currentSessionEpoch() !== epoch) return;
      message.success(t("安全基线已保存"));
      try { await queryClient.invalidateQueries({ queryKey: ["security-baseline", epoch] }, { throwOnError: true }); }
      catch { message.warning(t("安全基线已保存，读取失败，请重新读取。")); }
    },
    onError: (error: Error) => message.error(error.message || t("安全基线保存失败")),
  });
  function submit(values: SystemSecurityBaselineConfig) {
    if (pending.current) return pending.current;
    const request = save.mutateAsync(values);
    pending.current = request;
    void request.finally(() => { if (pending.current === request) pending.current = null; }).catch(() => undefined);
    return request;
  }
  if (!allowed) return <Alert type="warning" showIcon title={t("当前没有平台参数管理权限")} />;

  const enabledMaskCount = security.data
    ? MASKING_FIELDS.filter(field => security.data!.masking[field.key]).length : 0;

  return <QueryState loading={security.isLoading} error={security.error} onRetry={() => security.refetch({ throwOnError: true })}>
    {security.data && <div className={ui.root}>
      {/* 当前生效安全基线精简摘要条 */}
      <div className={ui.inlineSummaryBar} aria-label={t("当前安全基线概览")}>
        <span className={ui.inlineSummaryItem}>
          <span className={`${ui.inlineSummaryDot} ${security.data.loginRateLimit.enabled ? ui.inlineSummaryDotOn : ""}`} />
          <span>{t("登录保护")}：{t(security.data.loginRateLimit.enabled ? "已启用" : "未启用")}</span>
        </span>
        <span className={ui.inlineSummaryItem}>
          <span className={`${ui.inlineSummaryDot} ${ui.inlineSummaryDotOn}`} />
          <span>{t("密码最小长度")}：{security.data.passwordPolicy.minLength}</span>
        </span>
        <span className={ui.inlineSummaryItem}>
          <span className={`${ui.inlineSummaryDot} ${enabledMaskCount > 0 ? ui.inlineSummaryDotOn : ""}`} />
          <span>{t("敏感字段脱敏")}：{enabledMaskCount} / {MASKING_FIELDS.length}</span>
        </span>
        <span className={ui.inlineSummaryItem}>
          <span className={ui.inlineSummaryDot} />
          <span>{t("二次确认")}：{t("预留配置")}</span>
        </span>
      </div>

      <Form form={form} layout="vertical" disabled={!canSave || save.isPending} onFinish={values => { void submit(values).catch(() => undefined); }}>
        <WorkspacePageActions>{canSave && <SaveButton label={t("保存安全基线")} form={form} pending={save.isPending} onSave={submit} />}</WorkspacePageActions>
        <SettingsWorkspace sections={[
          { key: "login", label: t("登录限流"), description: t("失败锁定与统计窗口"), content: <section className={ui.panelCard}>
            <div className={ui.panelHeader}>
              <div className={ui.panelTitleBlock}>
                <h3 className={ui.panelTitle}>{t("登录限流")}</h3>
                <p className={ui.panelSubtitle}>{t("当账号在统计窗口内连续输错密码达到上限时自动触发临时锁定。")}</p>
              </div>
            </div>
            <div className={ui.panelBody}>
              <div className={ui.settingList}>
                <div className={ui.settingRow}>
                  <div className={ui.settingMeta}>
                    <span className={ui.settingLabel}>{t("启用失败锁定")}</span>
                    <span className={ui.settingHint}>{t("开启后将对全平台管理员及租户账号统一执行登录防爆破保护。")}</span>
                  </div>
                  <div className={ui.settingControl}>
                    <Form.Item name={["loginRateLimit", "enabled"]} valuePropName="checked"><Switch /></Form.Item>
                  </div>
                </div>
              </div>
              <div className={ui.numberGrid}>
                {([["maxFailures", "最大失败次数"], ["windowMinutes", "统计窗口（分钟）"], ["lockMinutes", "锁定时长（分钟）"]] as const).map(([key, label]) => (
                  <Form.Item key={key} name={["loginRateLimit", key]} label={t(label)} rules={[{ required: true, type: "number", min: 1 }]}>
                    <InputNumber min={1} style={{ width: "100%" }} />
                  </Form.Item>
                ))}
              </div>
            </div>
          </section> },
          { key: "password", label: t("密码策略"), description: t("长度、复杂度与有效期"), content: <section className={ui.panelCard}>
            <div className={ui.panelHeader}>
              <div className={ui.panelTitleBlock}>
                <h3 className={ui.panelTitle}>{t("密码策略")}</h3>
                <p className={ui.panelSubtitle}>{t("规范全平台新设与重置密码的最低复杂度门槛及轮换周期。")}</p>
              </div>
            </div>
            <div className={ui.panelBody}>
              <div className={`${ui.numberGrid} ${ui.numberGridTwo}`} style={{ paddingTop: 0 }}>
                <Form.Item name={["passwordPolicy", "minLength"]} label={t("最小长度")} rules={[{ required: true, type: "number", min: 8 }]}><InputNumber min={8} style={{ width: "100%" }} /></Form.Item>
                <Form.Item name={["passwordPolicy", "expireDays"]} label={t("有效天数")} rules={[{ required: true, type: "number", min: 0 }]}><InputNumber min={0} style={{ width: "100%" }} /></Form.Item>
              </div>
              <div className={ui.settingList}>
                {([
                  ["requireLetter", "必须含字母", "新密码至少包含一个英文字母"],
                  ["requireNumber", "必须含数字", "新密码至少包含一个阿拉伯数字"],
                  ["disallowDefaultPassword", "禁用默认密码", "禁止账号继续沿用初始或弱默认口令"],
                ] as const).map(([key, label, hint]) => (
                  <div className={ui.settingRow} key={key}>
                    <div className={ui.settingMeta}>
                      <span className={ui.settingLabel}>{t(label)}</span>
                      <span className={ui.settingHint}>{t(hint)}</span>
                    </div>
                    <div className={ui.settingControl}>
                      <Form.Item name={["passwordPolicy", key]} valuePropName="checked"><Switch /></Form.Item>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section> },
          { key: "masking", label: t("敏感信息脱敏"), description: t("核心字段展示掩码"), content: <section className={ui.panelCard}>
            <div className={ui.panelHeader}>
              <div className={ui.panelTitleBlock}>
                <h3 className={ui.panelTitle}>{t("敏感信息脱敏")}</h3>
                <p className={ui.panelSubtitle}>{t("控制后台常规查询与日志输出时默认隐藏的个人及凭据字段。")}</p>
              </div>
            </div>
            <div className={ui.panelBody}>
              <div className={ui.settingList}>
                {MASKING_FIELDS.map(field => (
                  <div className={ui.settingRow} key={field.key}>
                    <div className={ui.settingMeta}>
                      <span className={ui.settingLabel}>{t(field.label)}</span>
                      <span className={ui.settingHint}>{t(field.hint)}</span>
                    </div>
                    <div className={ui.settingControl}>
                      <Form.Item name={["masking", field.key]} valuePropName="checked"><Switch /></Form.Item>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section> },
          { key: "confirmation", label: t("二次确认"), description: t("受控动作配置预留"), content: <section className={ui.panelCard}>
            <div className={ui.panelHeader}>
              <div className={ui.panelTitleBlock}>
                <h3 className={ui.panelTitle}>{t("高风险操作二次确认")}</h3>
                <p className={ui.panelSubtitle}>{t("登记需要强身份核验的高敏动作清单（当前为预留配置能力）。")}</p>
              </div>
              <DataTableStatus tone="neutral">{t("预留能力")}</DataTableStatus>
            </div>
            <div className={ui.panelBody}>
              <Alert type="warning" showIcon title={t("二次确认校验仍为预留能力")} description={t("此处保存受控动作配置，不能作为生产操作已通过身份核验的依据。")} />
              <div className={ui.settingList}>
                <div className={ui.settingRow}>
                  <div className={ui.settingMeta}>
                    <span className={ui.settingLabel}>{t("启用")}</span>
                    <span className={ui.settingHint}>{t("预留开关：启用后供后续二次核验链路读取受控动作列表。")}</span>
                  </div>
                  <div className={ui.settingControl}>
                    <Form.Item name={["secondConfirmation", "enabled"]} valuePropName="checked"><Switch /></Form.Item>
                  </div>
                </div>
              </div>
              <Form.Item name={["secondConfirmation", "actions"]} label={t("受控动作")} style={{ marginBottom: 0 }}>
                <Select mode="tags" tokenSeparators={[","]} />
              </Form.Item>
            </div>
          </section> },
        ]} footer={<>
          {save.error && <Alert type="error" showIcon title={save.error.message} />}
          <span className={ui.panelSubtitle} style={{ marginInlineEnd: "auto" }}>{t("所有分区的修改将随顶栏「保存安全基线」一并提交。")}</span>
          <ConfirmAction tone="neutral" label={t("重新读取配置")} disabled={save.isPending || security.isFetching} prompt={t("重新读取会清除尚未保存的修改，是否继续？")} onConfirm={async () => {
            await security.refetch({ throwOnError: true });
            // Explicitly reloading permits discarding a stale draft; background refetch never does.
            form.resetFields(); setResetVersion(value => value + 1); save.reset();
          }} />
        </>} />
        {!canSave && <p className={styles.context}>{t("当前仅可查看，全平台安全设置须由获权的平台管理员保存。")}</p>}
      </Form>
    </div>}
  </QueryState>;
}

/** 运维概览读取原全平台安全基线，租户工具继续由所属宿主提供。 */
export function PlatformSecurityOverview() {
  const { t } = useLocale();
  const navigate = useNavigate();
  const api = usePlatformSettingsApi();
  const runtime = useAdminRuntime();
  const { user, sessionVerified } = useAdminSession();
  const allowed = sessionVerified && canReadSecurityBaseline(user);
  const security = useQuery({ queryKey: ["security-baseline", runtime.currentSessionEpoch()], queryFn: ({ signal }) => api.securityBaseline(signal), enabled: allowed, meta: { liveRefresh: false } });
  if (!allowed) return <Alert type="warning" showIcon title={t("当前没有平台参数管理权限")} />;

  const data = security.data;
  const enabledMasks = data ? MASKING_FIELDS.filter(field => data.masking[field.key]).map(field => t(field.label)) : [];
  const passwordRules = data ? [
    data.passwordPolicy.requireLetter ? t("含字母") : null,
    data.passwordPolicy.requireNumber ? t("含数字") : null,
    data.passwordPolicy.disallowDefaultPassword ? t("禁用默认密码") : null,
    data.passwordPolicy.expireDays > 0 ? `${data.passwordPolicy.expireDays}${t("天轮换")}` : t("无强制过期"),
  ].filter(Boolean).join(" · ") : "";

  const overviewFacts = data ? [
    {
      key: "login-lock",
      label: t("启用失败锁定"),
      value: <DataTableStatus tone={data.loginRateLimit.enabled ? "success" : "neutral"}>{t(data.loginRateLimit.enabled ? "已启用" : "未启用")}</DataTableStatus>,
      sub: `${t("失败")} ${data.loginRateLimit.maxFailures} ${t("次锁定")} ${data.loginRateLimit.lockMinutes} ${t("分钟")} · ${data.loginRateLimit.windowMinutes}${t("分钟窗口")}`,
      large: false,
    },
    {
      key: "password-length",
      label: t("密码最小长度"),
      value: data.passwordPolicy.minLength,
      sub: passwordRules,
      large: true,
    },
    {
      key: "masking-fields",
      label: t("敏感信息脱敏"),
      value: `${enabledMasks.length} / ${MASKING_FIELDS.length}`,
      sub: enabledMasks.length ? enabledMasks.join("、") : t("未开启字段脱敏"),
      large: true,
    },
    {
      key: "second-confirmation",
      label: t("二次确认"),
      value: <DataTableStatus tone="neutral">{t("校验能力尚未开放")}</DataTableStatus>,
      sub: `${t("已登记受控动作")} ${data.secondConfirmation.actions.length} ${t("项")}`,
      large: false,
    },
  ] : [];

  return <QueryState loading={security.isLoading} error={security.error} onRetry={() => security.refetch({ throwOnError: true })}>
    {data && <div className={ui.root}>
      {/* 全平台安全基线 Hero 卡片 + 4 列连通事实栏 */}
      <section className={ui.heroCard} aria-label={t("安全基线")}>
        <div className={ui.heroTop}>
          <div className={ui.heroLead}>
            <span className={ui.heroIcon}><ShieldCheck size={18} strokeWidth={1.75} aria-hidden="true" /></span>
            <div className={ui.heroIdentity}>
              <div className={ui.heroTitleRow}>
                <h2 className={ui.heroTitle}>{t("全平台安全基线")}</h2>
                <DataTableStatus tone={data.loginRateLimit.enabled ? "success" : "warning"}>
                  {t(data.loginRateLimit.enabled ? "保护生效中" : "登录锁定未启用")}
                </DataTableStatus>
              </div>
              <p className={ui.heroDesc}>{t("跨租户统一生效的登录保护、密码强度与敏感字段脱敏配置状态。")}</p>
            </div>
          </div>
          <div className={ui.heroActions}>
            <ActionButton label={t("刷新")} variant="secondary" pending={security.isFetching} onAction={() => security.refetch({ throwOnError: true })} />
            <Button type="primary" onClick={() => navigate(PLATFORM_SETTINGS_ROUTES.security.path)}>{t("管理安全基线")}</Button>
          </div>
        </div>
        <div className={ui.factsStrip}>
          {overviewFacts.map(item => (
            <div className={ui.factCell} key={item.key}>
              <span className={ui.factLabel}>{item.label}</span>
              <span className={item.large ? `${ui.factValue} ${ui.factValueLarge}` : ui.factValue}>{item.value}</span>
              <span className={ui.factSub}>{item.sub}</span>
            </div>
          ))}
        </div>
      </section>

      {/* 克制中性访问边界说明卡 */}
      <section className={ui.boundaryCard} aria-label={t("访问范围说明")}>
        <span className={ui.boundaryIcon}><Lock size={15} strokeWidth={1.75} aria-hidden="true" /></span>
        <div className={ui.boundaryBody}>
          <h3 className={ui.boundaryTitle}>{t("租户运维能力不在平台账号的访问范围内")}</h3>
          <p className={ui.boundaryDesc}>{t("文件、通知、异步任务与适配器数据须在对应租户的授权范围内管理。平台参数权限不会开放这些数据。")}</p>
        </div>
      </section>
    </div>}
  </QueryState>;
}

export function PlatformSecurityPage() {
  const { t } = useLocale();
  const { tenant, user } = useAdminSession();
  return <>
    <PageHeading title={t("平台参数")} brandName={resolveAdminBrandName(tenant, user)} summary={t("全平台的登录保护、密码策略与敏感信息设置")} />
    <PlatformSecuritySettings />
  </>;
}
