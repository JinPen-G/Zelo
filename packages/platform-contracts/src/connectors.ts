/** 发现只返回原配置摘要/声明；凭据、原消息正文和支付金额不进入通用连接器目录。 */
import type { TenantIntegrationConfigSummary, TenantIntegrationProviderDefinition } from "./tenant-integrations";
export const CONNECTORS_PATH = "/platform/connectors" as const;
export interface ConnectorDiscovery<Declaration = unknown> {
  declaration: Declaration;
  configuration: TenantIntegrationConfigSummary | null;
  fields: TenantIntegrationProviderDefinition["fields"];
  state: "missing_configuration" | "disabled" | "configured_unverified" | "last_check_passed" | "last_check_failed";
  configurationRevision: string | null;
  /** 固定原路由类别；消费者按已登记capability/provider映射，不运行任意目录URL。 */
  configurationEntry: "tenant_integrations";
  resultEntry: "tenant_dispatch" | "original_file" | "original_payment";
}
