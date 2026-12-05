/** SaaS 运维页沿当前维护权限组合诊断与原安全概览；只有配套宿主启用诊断读取。 */
import { useLocale } from "../../app/locale";
import { canManagePublicResource } from "../../application-access";
import { Result, Tabs } from "../../components/ui";
import { useAdminSession } from "../../runtime";
import { PageHeader } from "./PlatformPageHeader";
import { PlatformSecurityOverview } from "./PlatformSecuritySettings";
import { PlatformDiagnosticsPanel } from "./PlatformDiagnosticsPanel";

export function PlatformOperationsPage({ diagnosticsEnabled = false }: { diagnosticsEnabled?: boolean }) {
  const { t, locale } = useLocale();
  const { user, sessionVerified } = useAdminSession();
  if (!sessionVerified || !canManagePublicResource(user, "saas", "system:params:manage"))
    return <Result status="403" title="403" />;
  return <><PageHeader title={t("平台运维中心")} />{diagnosticsEnabled
    ? <Tabs aria-label={t("平台运维中心")} items={[
      { key: "diagnostics", label: locale === "en-US" ? "Runtime diagnostics" : "运行诊断", children: <PlatformDiagnosticsPanel /> },
      { key: "security", label: t("安全基线"), children: <PlatformSecurityOverview /> }
    ]} /> : <PlatformSecurityOverview />}</>;
}
