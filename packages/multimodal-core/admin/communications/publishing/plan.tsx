/** 展示原日/周计划和补跑边界，不在页面计算日历、生成报告或启用作业。 */
import { RecordFacts } from "@rental-os/platform-admin/ui";
import type { ReportSubscription } from "../../../src/communications/publishing/contracts";

export function ReportSubscriptionPlan({ period, job }: { period: ReportSubscription["criteria"]["period"]; job?: ReportSubscription["job"] }) {
  const time = period === "daily" ? "每日 08:00" : period === "weekly" ? "每周一 08:00" : "每月首日；须接通原公共月首日历";
  return <RecordFacts items={[
    { key: "time", label: "计划时间", value: `${time} · Asia/Shanghai` },
    { key: "period", label: "报告期间", value: "上一完整期间，以原计划时间作为数据截止" },
    { key: "catch-up", label: "漏期处理", value: period === "monthly" ? "月报公共日历尚未接入，草稿不生成或投递报告。"
      : "原作业只补 168 小时内最近一次，不自动补齐所有漏期。" },
    { key: "activation", label: "生效条件", value: "保存后另行确认；须有原周期作业、当前本人及企业报告授权。" },
    ...(job ? [{ key: "original-plan", label: "原周期计划", value: `${job.ruleId} · 发布版本 ${job.revision}` }] : [])
  ]} />;
}
