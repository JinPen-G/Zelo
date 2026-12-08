/** 只比较原配置摘要与本次明确候选，给出保存前影响；不含密钥、不调用供应商。
 * 这份资料不是能力证明，实际新任务继续由原Profile、Gateway及预算权威核定。
 */
import type { AiTenantModelSettingsInputDraft, AiTenantModelSettingsSummaryDraft } from "@rental-os/platform-contracts/ai-usage";

export function reviewAiModelSettingsChange(previous: AiTenantModelSettingsSummaryDraft | null | undefined, next: AiTenantModelSettingsInputDraft) {
  const fields: Array<"mode" | "enabled" | "protocol" | "endpoint" | "model" | "models" | "credentials"> = [];
  if (!previous || previous.mode !== next.mode) fields.push("mode");
  if (!previous || previous.enabled !== next.enabled) fields.push("enabled");
  if (next.mode === "tenant_managed") {
    if (previous?.mode !== "tenant_managed" || previous.protocol !== next.protocol) fields.push("protocol");
    if (previous?.mode !== "tenant_managed" || previous.baseUrl !== next.baseUrl) fields.push("endpoint");
    if (previous?.mode !== "tenant_managed" || previous.model !== next.model) fields.push("model");
    if (previous?.mode !== "tenant_managed" || JSON.stringify(previous.models ?? [previous.model]) !== JSON.stringify(next.models ?? [next.model])) fields.push("models");
    if (next.secretChange.operation !== "retain") fields.push("credentials");
  }
  const conflict = previous ? next.configId !== previous.configId || next.expectedRevision !== previous.configRevision : next.expectedRevision !== 0;
  const invalidProtocol = next.mode === "tenant_managed" && !["openai_chat_completions", "openai_responses", "anthropic_messages"].includes(next.protocol);
  const bindingChanged = fields.some(field => field !== "enabled");
  return { format: "zelo-ai-model-change-review-1" as const, expectedRevision: next.expectedRevision,
    previousRevision: previous?.configRevision ?? 0, fields,
    state: conflict ? "revision_conflict" as const : invalidProtocol ? "unsupported_protocol" as const
      : fields.length ? "review_required" as const : "unchanged" as const,
    checks: {
      inputs: bindingChanged ? "verify_selected_profile" as const : "original_admission" as const,
      structuredOutput: "requires_original_capability_evidence" as const,
      toolCalling: "requires_original_capability_evidence" as const,
      historicalContext: "retain_original_binding_no_conversion" as const,
      budget: previous?.mode !== next.mode ? "billing_track_changed_recheck_original_ledger" as const : "original_ledger_no_reset" as const
    },
    inFlight: "retain_original_binding" as const, unknown: "read_original_result_no_redispatch" as const,
    connectionEvidence: bindingChanged ? "previous_evidence_not_reusable" as const : previous?.connectionState ?? "not_tested",
    effects: { writesConfiguration: false, modelCalls: false, executionGranted: false } as const };
}
