import { useLocale } from "../../app/locale";
import type { AutomationExecutionState, AutomationExecutionReason } from "@rental-os/platform-contracts/automation";

export function useAutomationText() {
  const { locale } = useLocale();
  return (zh: string, en: string) => locale === "en-US" ? en : zh;
}
export const executionLabels: Record<AutomationExecutionState, [string, string]> = {
  queued: ["等待执行", "Queued"], waiting_approval: ["等待原批准", "Awaiting approval"], running: ["执行中", "Running"],
  success: ["已成功", "Succeeded"], failed: ["确定失败", "Failed"], denied: ["已拒绝", "Denied"], retry_wait: ["等待有限重试", "Retry scheduled"],
  unknown: ["结果待核", "Outcome unknown"], manual: ["待人工处理", "Needs attention"], cancelled: ["已取消", "Cancelled"],
  cancel_requested: ["取消待核", "Cancellation requested"], skipped: ["已跳过", "Skipped"]
};
export const reasonLabels: Record<AutomationExecutionReason, [string, string]> = {
  scheduled: ["计划已到期", "Schedule due"], event_received: ["事件已登记", "Event recorded"], conditions_false: ["条件不满足", "Conditions not met"],
  sequence_gap: ["来源序号缺失，请核原记录", "Source sequence has a gap"], late_event: ["迟到事件，请核原记录", "Late event"],
  unsupported_version: ["事件版本不兼容", "Event version incompatible"], permission_revoked: ["委托或对象权限已失效", "Current access denied"],
  core_unavailable: ["业务 Core 不可用", "Core unavailable"], approval_required: ["请在原业务入口完成批准", "Approve in the original business flow"],
  approval_changed: ["批准已变化，请重新核对", "Approval changed"], preparation_changed: ["准备内容已变化", "Prepared content changed"],
  original_result_required: ["只核对原动作结果，不重发", "Read the original result; do not resend"], original_success: ["原结果确认成功", "Original result confirmed success"],
  original_failure: ["原结果确认失败", "Original result confirmed failure"], not_submitted: ["原动作确认未提交", "Original action confirmed not submitted"],
  retry_exhausted: ["已用完重试次数", "Retry limit reached"], cancelled_before_dispatch: ["派发前已取消", "Cancelled before dispatch"],
  cancel_requested: ["已请求取消，实际结果待核", "Cancellation requested; verify outcome"], rule_disabled: ["规则已停用", "Rule disabled"],
  overlap_skipped: ["按计划重叠政策跳过", "Skipped by overlap policy"], capacity: ["等待可用容量", "Waiting for capacity"],
  loop_limit: ["达到因果链限制", "Causal chain limit reached"], retention_expired: ["超过重放期限", "Replay window expired"],
  dependency_unavailable: ["依赖暂不可用，请核配置", "Dependency unavailable; check configuration"]
};
