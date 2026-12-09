/** 仅选装入口挂载的货主 Task 接口；沿公共客户 Guard，读原号不重发创建。 */
import { Body, Controller, Header, HttpCode, HttpException, Inject, Module, Post, Req } from "@nestjs/common";
import { CoreHttpRouteSchema, CoreOpenApiContributionSchema, coreOpenApiSchema } from "@rental-os/core-contracts";
import { AiTaskRepositoryError } from "@rental-os/ai-native-server/task-errors";
import { PlatformDatabaseClient } from "@rental-os/platform-api/database";
import { SecretBox, SubscriptionService } from "@rental-os/platform-server";
import { PlatformClientAuthService } from "@rental-os/platform-server/client-auth";
import { MultimodalError } from "@rental-os/multimodal-core/contracts";
import { z, ZodError } from "zod";
import type { MultimodalClientTaskExtension } from "./app.module";
import type { composeMultimodalApplication } from "./assembly";
import { createCustomerTransportTaskRequests, TransportTaskCreation, TransportTaskOutcomeUnknown, TransportTaskPreparationReceipt,
  TransportTaskPrepare, type SelectedTransportTaskDatabase } from "./client-ai-transport";

const transport = "my/transport/tasks", token = Symbol("multimodal.client.transport.tasks");
const uuid = z.string().uuid(), prepared = z.object({ operationId: uuid, state: z.enum(["observed", "not_observed"]),
  original: z.object({ inputRef: uuid, orderId: uuid, orderRevision: z.number().int().positive(), expiresAt: z.string().datetime() }).strict().nullable(),
  retryable: z.literal(false) }).strict();
const created = z.object({ state: z.enum(["observed", "not_observed", "unknown"]), creationKey: z.string(), retryable: z.literal(false),
  nextAction: z.enum(["reconcile", "read_original_task"]), task: z.object({ taskId: uuid, runId: uuid, status: z.string(), revision: z.number().int().positive() }).strict().nullable() }).strict();
const endpoints = {
  prepare: { path: `${transport}/prepare`, purpose: "business", summary: "登记本人查运原请求", body: TransportTaskPrepare, response: prepared },
  preparation: { path: `${transport}/preparation-receipt`, purpose: "original_receipt", summary: "按操作号核对查运原请求", body: TransportTaskPreparationReceipt, response: prepared },
  create: { path: `${transport}/create`, purpose: "business", summary: "从本人查运原请求创建任务", body: TransportTaskCreation, response: created },
  creation: { path: `${transport}/creation-receipt`, purpose: "original_receipt", summary: "核对本人原任务创建结果", body: TransportTaskCreation, response: created }
} as const;
type Request = { headers: { authorization?: unknown }; aborted?: boolean; once?(event: "aborted", callback: () => void): unknown;
  removeListener?(event: "aborted", callback: () => void): unknown;
  res?: { once(event: "close", callback: () => void): unknown; removeListener(event: "close", callback: () => void): unknown } };
type Requests = ReturnType<typeof createCustomerTransportTaskRequests>;
type Action = keyof typeof endpoints;

function httpError(error: unknown) {
  if (error instanceof ZodError) return new HttpException({ code: "input_invalid", message: "请核对原操作号、合同和修订号" }, 400);
  if (error instanceof TransportTaskOutcomeUnknown) return new HttpException({ code: error.code,
    message: "请按原号核对任务结果", retryable: false }, 409);
  if (error instanceof AiTaskRepositoryError) {
    if (error.code === "AI_ACCESS_DENIED") return new HttpException({ code: error.code, message: "当前客户或合同不可访问" }, 403);
    if (error.code === "AI_REVISION_CONFLICT") return new HttpException({ code: error.code, message: "查运原依据已变更" }, 409);
    if (error.code === "AI_INVALID_INPUT") return new HttpException({ code: error.code, message: "查运任务输入不符" }, 400);
  }
  if (error instanceof MultimodalError && error.code === "denied")
    return new HttpException({ code: error.code, message: "当前客户、合同或场景不可访问" }, 403);
  return new HttpException({ code: "AI_RESOURCE_UNAVAILABLE", message: "货主任务暂不可用" }, 503);
}

@Controller("cores/multimodal")
class CustomerTransportTaskController {
  constructor(@Inject(token) private readonly requests: Requests) {}

  private async consume(action: Action, request: Request, raw: unknown) {
    const cancellation = new AbortController(), abort = () => cancellation.abort();
    if (request.aborted) abort();
    request.once?.("aborted", abort); request.res?.once("close", abort);
    try { return await this.requests.consume(action, request, raw, AbortSignal.any([cancellation.signal, AbortSignal.timeout(60000)])); }
    catch (error) { throw httpError(error); }
    finally { request.removeListener?.("aborted", abort); request.res?.removeListener("close", abort); }
  }
  @Post(endpoints.prepare.path) @HttpCode(200) @Header("Cache-Control", "no-store")
  prepare(@Req() request: Request, @Body() raw: unknown) { return this.consume("prepare", request, raw); }
  @Post(endpoints.preparation.path) @HttpCode(200) @Header("Cache-Control", "no-store")
  preparation(@Req() request: Request, @Body() raw: unknown) { return this.consume("preparation", request, raw); }
  @Post(endpoints.create.path) @HttpCode(200) @Header("Cache-Control", "no-store")
  create(@Req() request: Request, @Body() raw: unknown) { return this.consume("create", request, raw); }
  @Post(endpoints.creation.path) @HttpCode(200) @Header("Cache-Control", "no-store")
  creation(@Req() request: Request, @Body() raw: unknown) { return this.consume("creation", request, raw); }
}

@Module({})
class CustomerTransportTaskModule {}

/** Routes, request and response shapes share the actual guarded controller declarations. */
export function customerTransportTaskExtension(): MultimodalClientTaskExtension {
  const routes = [], paths: Record<string, Record<string, unknown>> = {};
  for (const [action, route] of Object.entries(endpoints)) {
    const id = `customer-transport-task-${action}`, permission = { resource: "orders", action: "self" };
    routes.push(CoreHttpRouteSchema.parse({ id, path: `/${route.path}`, method: "POST", audiences: ["client"],
      permissions: [permission], purpose: route.purpose, startsNewBusiness: false }));
    paths[`/api/cores/multimodal/${route.path}`] = { post: { operationId: `multimodal.${id}`, summary: route.summary,
      security: [{ bearerAuth: [] }], "x-core-permissions": ["multimodal:orders:self"], "x-core-audiences": ["client"],
      "x-core-purpose": route.purpose, "x-core-starts-new-business": false,
      requestBody: { required: true, content: { "application/json": { schema: coreOpenApiSchema(route.body) } } },
      responses: { 200: { description: "原请求或原任务创建结果", content: { "application/json": { schema: { type: "object",
        required: ["data", "requestId"], properties: { data: coreOpenApiSchema(route.response), requestId: { type: "string" } } } } } },
      400: { description: "原参数无效" }, 401: { description: "原会话失效" }, 403: { description: "权限、权益或发布不足" },
      409: { description: "原依据已变化或结果只能查原号" }, 503: { description: "原权威或固定数据不可用" } } } };
  }
  const openApi = CoreOpenApiContributionSchema.parse({ paths, schemas: {} });
  return { routes, openApi, register(options) {
    return { module: CustomerTransportTaskModule, imports: options.imports, controllers: [CustomerTransportTaskController],
      providers: [{ provide: token, inject: [PlatformDatabaseClient, options.assembly, PlatformClientAuthService, SecretBox, SubscriptionService],
        useFactory: (database: PlatformDatabaseClient, assembly: ReturnType<typeof composeMultimodalApplication>,
          auth: PlatformClientAuthService, secrets: SecretBox, subscriptions: SubscriptionService) => {
          if (!assembly.clientAiData) throw new Error("货主任务缺少正式选装数据观察");
          // The same pool passed the selected schema and delegate check in the host assembly.
          return createCustomerTransportTaskRequests({ database: database as unknown as SelectedTransportTaskDatabase,
            clientAiData: assembly.clientAiData, core: assembly.multimodal, auth, secrets, subscriptions });
        } }] };
  } };
}
