/** 公共工作中心只消费同源 HTTP/schema 与宿主会话。页面不能提交身份、模型提示或工具目录。 */
import { validateAiLeafSchemaValue } from "@rental-os/platform-contracts/ai-gateway";
import { AI_PUBLIC_WORK_CENTER_OPERATIONS as operations, AI_PUBLIC_WORK_CENTER_SCHEMAS as schemas,
  AI_PUBLIC_WORK_CENTER_PERMISSION, publicWorkCenterPath, type AiPublicWorkCenterOperation } from "@rental-os/platform-contracts/ai-work-center";
import type { AiAdminHost } from "../host";
import { createAiSettingsRequest } from "../platform-model-settings/request";
import { settingsSummary } from "../tenant-model-settings/model-settings-session";

/** 仅为页面选取显示字段；请求和响应的唯一校验依据仍是正式 schema。 */
export type WorkCenterRecord = Record<string, unknown>;
export const record = (value: unknown): WorkCenterRecord | null => value !== null && typeof value === "object" && !Array.isArray(value)
  ? value as WorkCenterRecord : null;
export const text = (value: unknown) => typeof value === "string" ? value : "";
export const records = (value: unknown): WorkCenterRecord[] => Array.isArray(value)
  ? value.map(record).filter((row): row is WorkCenterRecord => row !== null) : [];

export function workCenterValue(action: AiPublicWorkCenterOperation, side: "input" | "output", value: unknown) {
  const schema = schemas[operations[action][side === "input" ? 2 : 3]];
  if (!schema || !validateAiLeafSchemaValue(schema, value, schemas)) throw Error("AI_INVALID_RESPONSE");
  return structuredClone(value) as WorkCenterRecord;
}

export function createPublicWorkCenterClient(host: AiAdminHost) {
  const request = createAiSettingsRequest(host);
  return Object.freeze({ async consume(action: AiPublicWorkCenterOperation, input: unknown, signal?: AbortSignal) {
    const data = workCenterValue(action, "input", input);
    const result = await request<unknown>(publicWorkCenterPath(action), {
      audience: "tenant", permission: AI_PUBLIC_WORK_CENTER_PERMISSION, workspace: "absent", write: operations[action][4],
    }, { method: "post", data, signal, headers: { "Cache-Control": "no-store" },
      timeout: action === "start" || action === "reconcile" ? 120000 : 16000 });
    // The original settings reader also validates the URI-bearing BYOK summary;
    // the generic leaf validator deliberately does not accept URI formats.
    return action === "allowText" ? { ...settingsSummary(result, host.getSession().tenant!.tenantId) } : workCenterValue(action, "output", result);
  } });
}
