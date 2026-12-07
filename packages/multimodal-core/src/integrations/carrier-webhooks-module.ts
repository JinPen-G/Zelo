/** 委托Webhook贡献原结果的服务HTTP合同及资产；认证、签名、投递仍由宿主唯一公共模块提供。 */
import type { WebhookConnector } from "@rental-os/platform-server/external-webhooks";
import type { SubdomainModuleContribution } from "../subdomains/contracts";
import type { CarrierSourceNative } from "./carrier-sources/ports";
import { CARRIER_WEBHOOK_RESULT_HTTP } from "./carrier-webhook-result-http";
import { carrierWebhookResultOpenApiSchema } from "./carrier-webhook-result-openapi";
type Context = Readonly<{ carrierWebhookConnector: WebhookConnector<CarrierSourceNative> }>;
const files = ["carrier-webhooks-host", "integrations/carrier-webhooks-module", "integrations/carrier-webhook-result-http", "integrations/carrier-webhook-result-openapi",
  ...["index", "contracts", "ports", "source", "connector"].map(name => `integrations/carrier-webhooks/${name}`),
  ...["contracts", "ports", "service", "storage"].map(name => `integrations/carrier-webhook-results/${name}`)];
export const carrierWebhooksModule = {
  id: "carrier-webhooks", createServices: (context: Context): Context => context,
  http: {}, serviceHttp: { carrierWebhookOriginalResult: CARRIER_WEBHOOK_RESULT_HTTP }, permissions: [], openApiSchema: carrierWebhookResultOpenApiSchema,
  controllers: [], providers: [], adminEntry: "admin/integrations/carriers/index.tsx",
  assets: ["src/integrations/carrier-webhooks/README.md", "src/integrations/carrier-webhook-results/README.md",
    ...files.flatMap(name => [`src/${name}.ts`, `dist/${name}.js`, `dist/${name}.d.ts`])]
} as const satisfies SubdomainModuleContribution<Context, Context, Record<never, never>>;
