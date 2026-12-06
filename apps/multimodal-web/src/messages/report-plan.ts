/** 原报告订阅路由的展示补充；保留原动作/字段/收据和ClientLifetime，不创建调度、身份或另一套订阅。 */
import type { ClientRoute } from "@rental-os/platform-client-contracts";
import { PUBLISHING_CLIENT_ROUTES } from "@rental-os/multimodal-core/client-publishing";

const explanation = "日、周报告确认后由原周期作业在 Asia/Shanghai 08:00 生成上一完整期间报告；漏期只补 168 小时内最近一次。月报须接通原公共月首日历，草稿不生成或投递报告。";
export function withReportPlanDescription(routes: readonly ClientRoute[]): ClientRoute[] {
  const reports = new Set<string>([PUBLISHING_CLIENT_ROUTES.reports, PUBLISHING_CLIENT_ROUTES.report, PUBLISHING_CLIENT_ROUTES.createReport]);
  return routes.map(route => !reports.has(route.id) ? route : { ...route, async load(request, scope, lifetime) {
    const page = await route.load(request, scope, lifetime); lifetime.assertCurrent();
    return { ...page, description: [page.description, explanation].filter(Boolean).join(" ") };
  } });
}
