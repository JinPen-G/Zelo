/** 委托Webhook只贡献静态资产；HTTP/签名/投递仍由宿主唯一公共模块提供。 */
import type { WebhookConnector } from "@rental-os/platform-server/external-webhooks";
import type { SubdomainModuleContribution } from "../subdomains/contracts";
import type { CarrierSourceNative } from "./carrier-sources/ports";
type Context = Readonly<{ carrierWebhookConnector: WebhookConnector<CarrierSourceNative> }>;
const files = ["carrier-webhooks-host", "integrations/carrier-webhooks-module",
  ...["index", "contracts", "ports", "source", "connector"].map(name => `integrations/carrier-webhooks/${name}`)];
export const carrierWebhooksModule = {
  id: "carrier-webhooks", createServices: (context: Context): Context => context,
  http: {}, serviceHttp: {}, permissions: [], openApiSchema: () => undefined,
  controllers: [], providers: [], adminEntry: "admin/integrations/carriers/index.tsx",
  assets: ["src/integrations/carrier-webhooks/README.md",
    ...files.flatMap(name => [`src/${name}.ts`, `dist/${name}.js`, `dist/${name}.d.ts`])]
} as const satisfies SubdomainModuleContribution<Context, Context, Record<never, never>>;
