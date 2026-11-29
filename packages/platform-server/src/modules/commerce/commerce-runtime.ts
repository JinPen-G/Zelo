/** 宿主显式选装的唯一经营服务组，消费同一database/Auth/订阅/SecretBox，不创建Client。 */
import type { SecretBox } from "../../common/secret-box";
import type { SubscriptionService } from "../subscription/subscription.service";
import type { SqlRateLimitStore } from "../public-rate-limit/rate-limit.store";
import type { CommerceDatabase } from "./commerce-store";
import { CommerceAccess } from "./commerce-access";
import { CommerceCatalogService } from "./commerce-catalog.service";
import { CommerceConfigService } from "./commerce-config.service";
import { CommerceOnboardingService } from "./commerce-onboarding.service";
import { CommerceSeats } from "./commerce-seats";
import { CommerceBillingService } from "./commerce-billing.service";
import { CommercePaymentsService } from "./commerce-payments.service";
import { CommerceEvents } from "./commerce-events";

export function createPlatformCommerce(options: { database: CommerceDatabase & SqlRateLimitStore; secrets: SecretBox;
  subscriptions: SubscriptionService; allowSelfService: boolean; allowLocalHttp: boolean; seats: CommerceSeats; events?: boolean }) {
  const access = new CommerceAccess(options.database), configs = new CommerceConfigService(access, options.secrets, options);
  const events = new CommerceEvents(options.database, options.events);
  const billing = new CommerceBillingService(access, options.subscriptions, options.seats, options.seats.usage, events);
  return { catalog: new CommerceCatalogService(access), configs, billing,
    onboarding: new CommerceOnboardingService(options.database, configs, options.subscriptions, undefined, events),
    payments: new CommercePaymentsService(billing, configs), seats: options.seats, usage: options.seats.usage, events };
}
export type PlatformCommerceRuntime = ReturnType<typeof createPlatformCommerce>;
export const PLATFORM_COMMERCE = Symbol("platform.commerce.runtime");
