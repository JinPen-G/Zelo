/** 本人通知只用原会话GET；客户端验证最小投影，不访问管理目录、规则或执行控制。 */
import type { AuthUser } from "@rental-os/platform-contracts";
import { PLATFORM_PERSONAL_INBOX_PATH } from "@rental-os/platform-contracts/automation";
import { PersonalInboxPageSchema } from "@rental-os/core-contracts/automation/http";
import type { AdminRuntime } from "../../runtime";

export const PERSONAL_INBOX_PAGE_PATH = "/work/notifications";
export const canReadPersonalInbox = (user?: AuthUser) => Boolean(user && !user.isSaasAdmin && !user.mustChangePassword);
export async function readPersonalInbox(runtime: AdminRuntime, cursor: string | undefined, signal: AbortSignal, current: () => boolean) {
  const assertCurrent = () => {
    if (signal.aborted || !current() || !canReadPersonalInbox(runtime.getSession().user))
      throw new DOMException("原通知读取范围已失效", "AbortError");
  };
  assertCurrent();
  const result = await runtime.request<unknown>(PLATFORM_PERSONAL_INBOX_PATH, { params: { cursor }, signal });
  assertCurrent();
  const page = PersonalInboxPageSchema.parse(result);
  if (page.nextCursor && cursor && page.nextCursor <= cursor) throw new Error("本人通知后续位置无效");
  return page;
}
