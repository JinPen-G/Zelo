/** 自动化公共管理投影。规则定义/动作输入由 Core 正式 schema 提供；状态不替代原收据或执行授权。 */
export const PLATFORM_AUTOMATION_PATH = "/platform/automation" as const;
export const PLATFORM_AUTOMATION_PERMISSION = "system:integration:manage" as const;
/** 独立的本人通知及处理状态入口；不授予自动化配置、执行控制或其他收件人读取权。 */
export const PLATFORM_PERSONAL_INBOX_PATH = "/platform/me/notifications" as const;
export interface PersonalInboxMessage { id: string; title: string; text: string; sentAt: string }
export interface PersonalInboxPage { rows: PersonalInboxMessage[]; nextCursor: string | null }
export const AUTOMATION_EXECUTION_STATES = ["queued", "waiting_approval", "running", "success", "failed", "denied",
  "retry_wait", "unknown", "manual", "cancelled", "cancel_requested", "skipped"] as const;
export type AutomationExecutionState = typeof AUTOMATION_EXECUTION_STATES[number];
export const AUTOMATION_EXECUTION_REASONS = ["scheduled", "event_received", "conditions_false", "sequence_gap", "late_event",
  "unsupported_version", "permission_revoked", "core_unavailable", "approval_required", "approval_changed", "preparation_changed",
  "original_result_required", "original_success", "original_failure", "not_submitted", "retry_exhausted", "cancelled_before_dispatch",
  "cancel_requested", "rule_disabled", "overlap_skipped", "capacity", "loop_limit", "retention_expired", "dependency_unavailable"] as const;
export type AutomationExecutionReason = typeof AUTOMATION_EXECUTION_REASONS[number];

export interface AutomationRuleSummary<Definition = Record<string, unknown>> {
  id: string; revision: number; name: string; enabled: boolean;
  publishedVersion: number | null; publishedHash: string | null;
  delegateUserId: string; createdAt: string; updatedAt: string;
  definition: Definition;
}
/** 止损停用只释放控制元数据，不随响应泄露已失去Core/字段读取权的草稿或字面值。 */
export interface AutomationRuleDisabled { id: string; revision: number; enabled: false; publishedVersion: number | null }
export interface AutomationExecutionSummary {
  id: string; ruleId: string; ruleVersion: number; ruleHash: string; actionKey: string;
  /** 原执行所绑定发布版的委托账号；旧宿主可省略，不能从当前规则或查看者推定。 */
  delegateUserId?: string;
  eventId: string | null; scheduledFor: string | null; state: AutomationExecutionState; reason: AutomationExecutionReason;
  attempt: number; maxAttempts: number; nextAttemptAt: string | null;
  startedAt: string | null; finishedAt: string | null; createdAt: string;
  originalResult: { type: string; id: string } | null;
  approvalReference: string | null;
  /** 失应答只允许核对同一动作键；不是重发按钮的许可。 */
  recovery: "read_original_result" | "manual_review" | "none";
}
export interface AutomationScheduleOccurrence {
  at: string; localDate: string; localTime: string; timeZone: string; offsetMinutes: number;
  selection: "only" | "earlier" | "later";
}
export interface AutomationSchedulePreview {
  occurrences: AutomationScheduleOccurrence[];
  skippedMissingDates: string[];
  truncated: boolean;
  policies: { missingTime: "skip"; repeatedTime: "earlier" | "later"; catchUp: "skip" | "latest" | "bounded";
    catchUpLimit: number; catchUpHours: number; overlap: "skip" | "queue_one" };
}
export interface AutomationWorkerResult { claimed: number; reconciled: number; succeeded: number; deferred: number; unavailable: boolean }
