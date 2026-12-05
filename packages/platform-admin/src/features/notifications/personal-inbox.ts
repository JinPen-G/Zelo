/** 本人通知读取复用原会话；GET保持兼容，状态筛选由只读POST返回，不访问管理目录或执行控制。 */
import type { AuthUser } from "@rental-os/platform-contracts";
import { PLATFORM_PERSONAL_INBOX_PATH } from "@rental-os/platform-contracts/automation";
import { PersonalInboxPageSchema } from "@rental-os/core-contracts/automation/http";
import { PersonalInboxQuerySchema, PersonalInboxStatePageSchema, type PersonalInboxQuery } from "@rental-os/core-contracts/automation/http";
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

export async function queryPersonalInbox(runtime: AdminRuntime, input: PersonalInboxQuery, signal: AbortSignal, current: () => boolean) {
  const check = () => { if (signal.aborted || !current() || !canReadPersonalInbox(runtime.getSession().user))
    throw new DOMException("原通知读取范围已失效", "AbortError"); };
  check();
  const result = await runtime.request<unknown>(`${PLATFORM_PERSONAL_INBOX_PATH}/query`, {
    method: "post", data: PersonalInboxQuerySchema.parse(input), signal, retryAuthentication: true });
  check();
  const page = PersonalInboxStatePageSchema.parse(result), previous = input.cursor, next = page.nextCursor;
  if (previous && next && (next.sentAt > previous.sentAt || next.sentAt === previous.sentAt && next.id >= previous.id))
    throw new Error("本人通知后续位置无效");
  return page;
}
