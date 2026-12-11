/** 官网尚未在当前后端挂载的公开接口预留契约：严格校验输入与响应，不伪造业务数据。 */
import { z } from "zod";

export const PublicTrackingQuerySchema = z.object({
  orderNo: z.string().trim().min(3, "请输入联运项目号或主订单号").max(80),
  verificationCode: z.string().trim().min(4, "请输入委托查询验证码或收货手机后 4 位").max(32),
});

export type PublicTrackingQuery = z.infer<typeof PublicTrackingQuerySchema>;

export const PublicTrackingNodeSchema = z.object({
  id: z.string().min(1),
  occurredAt: z.string().min(1),
  updatedAt: z.string().optional(),
  mode: z.string().optional(),
  location: z.string().min(1),
  statusLabel: z.string().min(1),
  sourceLabel: z.string().min(1),
  detail: z.string().optional(),
  isException: z.boolean().optional(),
});

export const PublicTrackingResultSchema = z.object({
  orderNo: z.string().min(1),
  tradeMode: z.string().optional(),
  origin: z.string().min(1),
  destination: z.string().min(1),
  currentStatus: z.string().min(1),
  etaLabel: z.string().optional(),
  etaStatus: z.string().optional(),
  updatedAt: z.string().optional(),
  nodes: z.array(PublicTrackingNodeSchema),
});

export type PublicTrackingResult = z.infer<typeof PublicTrackingResultSchema>;

export type PublicTrackingFetchState =
  | { status: "found"; data: PublicTrackingResult }
  | { status: "not_found"; message: string }
  | { status: "endpoint_reserved"; endpoint: string; message: string };

/**
 * 预留接口：Q01 公开匿名运踪查询
 * 目标契约：GET /api/cores/multimodal/public/portal/tracking?orderNo=...&code=...
 * 返回脱敏节点摘要，隐藏合同单价、总价、货值及完整个人联系方式。
 */
export async function fetchPublicTracking(
  query: PublicTrackingQuery,
  signal?: AbortSignal,
): Promise<PublicTrackingFetchState> {
  const parsed = PublicTrackingQuerySchema.parse(query);
  const endpoint = `/api/cores/multimodal/public/portal/tracking?orderNo=${encodeURIComponent(parsed.orderNo)}&code=${encodeURIComponent(parsed.verificationCode)}`;
  try {
    const response = await fetch(endpoint, {
      method: "GET",
      credentials: "omit",
      cache: "no-store",
      headers: { Accept: "application/json" },
      signal,
    });
    if (response.status === 404 || response.status === 501) {
      return {
        status: "endpoint_reserved",
        endpoint: "GET /api/cores/multimodal/public/portal/tracking",
        message: "当前后端尚未挂载公开匿名运踪端点，前端已完成请求校验与节点时间线界面预留；已登录货主可直接进入货主中心查询完整运踪。",
      };
    }
    if (!response.ok) {
      return {
        status: "not_found",
        message: "未查询到匹配的运踪记录，或当前查询码未获授权，请核对单号与验证码后重试。",
      };
    }
    const body = (await response.json()) as { data?: unknown };
    const validated = PublicTrackingResultSchema.safeParse(body?.data ?? body);
    if (!validated.success) {
      return {
        status: "not_found",
        message: "公开运踪数据格式校验未通过，请稍后重试或登录货主中心查看。",
      };
    }
    return { status: "found", data: validated.data };
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    return {
      status: "endpoint_reserved",
      endpoint: "GET /api/cores/multimodal/public/portal/tracking",
      message: "公开匿名运踪接口暂未连通，已保留您输入的查询条件；如需查看完整订单进度请登录货主中心。",
    };
  }
}

export const ShipperAccountApplicationSchema = z.object({
  applicantType: z.enum(["enterprise", "individual"]),
  entityName: z.string().trim().min(2, "请填写企业名称或个人姓名").max(120),
  registrationCode: z.string().trim().max(64).optional(),
  contactName: z.string().trim().min(2, "请填写联系人姓名").max(60),
  phone: z.string().trim().min(6, "请填写有效联系电话").max(32),
  email: z.string().trim().email("请填写有效邮箱地址").optional().or(z.literal("")),
  businessSummary: z.string().trim().min(6, "请简要说明拟办运输或合作业务").max(500),
});

export type ShipperAccountApplicationInput = z.infer<typeof ShipperAccountApplicationSchema>;

export type ShipperApplicationResult =
  | { status: "submitted"; applicationNo: string }
  | { status: "endpoint_reserved"; endpoint: string; message: string }
  | { status: "error"; message: string };

/**
 * 预留接口：§1.4.1 访客在线提交货主开户申请
 * 目标契约：POST /api/cores/multimodal/public/portal/account-applications
 */
export async function submitShipperAccountApplication(
  input: ShipperAccountApplicationInput,
  signal?: AbortSignal,
): Promise<ShipperApplicationResult> {
  const parsed = ShipperAccountApplicationSchema.parse(input);
  const endpoint = "/api/cores/multimodal/public/portal/account-applications";
  try {
    const response = await fetch(endpoint, {
      method: "POST",
      credentials: "omit",
      cache: "no-store",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(parsed),
      signal,
    });
    if (response.status === 404 || response.status === 501) {
      return {
        status: "endpoint_reserved",
        endpoint: `POST ${endpoint}`,
        message: "当前后端尚未挂载公开货主开户申请接口，前端表单与字段校验已就绪并保留您已填内容；如需立即体验请使用已有货主账号登录。",
      };
    }
    if (!response.ok) {
      return {
        status: "error",
        message: "提交开户申请未成功，请核对填写内容后重试。",
      };
    }
    const body = (await response.json()) as { data?: { applicationNo?: string }; applicationNo?: string };
    const applicationNo = body?.data?.applicationNo ?? body?.applicationNo ?? "待回执";
    return { status: "submitted", applicationNo };
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    return {
      status: "endpoint_reserved",
      endpoint: `POST ${endpoint}`,
      message: "公开开户申请接口暂未连通，已保留您的表单内容。",
    };
  }
}
