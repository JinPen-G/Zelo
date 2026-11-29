/**
 * 工单的Nest HTTP适配；宿主原Guard/ALS提供当前主体，输入仍由本Core唯一schema解析。
 * 模块不会绕过原全局Guard、自动授权或装配进主应用；未知路由继续默认拒绝。
 */
import { Body, Controller, Get, Header, HttpCode, HttpException, Inject, Module, Param, Post, Query, Req, type DynamicModule, type FactoryProvider, type ModuleMetadata } from "@nestjs/common";
import type { CorePrincipal } from "@rental-os/core-contracts";
import { z } from "zod";
import { TicketError } from "./contracts";
import { TICKETS_HTTP, TICKETS_HTTP_BASE } from "./http";
import { TicketsService } from "./service";
import { createTicketsAiStatus, type TicketAiStatus } from "./ai-status";

export interface TicketsPrincipalAccessor { current(): CorePrincipal }
const principalToken = Symbol("example-tickets.current-principal");
const ticketsHttpApplicationToken = Symbol("example-tickets.http-application");
const aiStatusToken = Symbol("example-tickets.ai-status");
export interface TicketsAiHttpStatus {
  read(principal: CorePrincipal, ticketId: string, query?: unknown, request?: unknown): Promise<TicketAiStatus>;
}
export interface TicketsHttpApplication { service: TicketsService; principals: TicketsPrincipalAccessor; aiStatus?: TicketsAiHttpStatus }
const queryNumber = (value: unknown) => typeof value === "string" && /^\d+$(?![\s\S])/.test(value) ? Number(value) : value;
const listInput = (query: Record<string, unknown>) => ({ ...query,
  ...(query.offset !== undefined ? { offset: queryNumber(query.offset) } : {}),
  ...(query.limit !== undefined ? { limit: queryNumber(query.limit) } : {}) });

@Controller(TICKETS_HTTP_BASE)
export class TicketsController {
  constructor(@Inject(TicketsService) private readonly service: TicketsService,
    @Inject(principalToken) private readonly principal: TicketsPrincipalAccessor,
    @Inject(aiStatusToken) private readonly aiStatus: TicketsAiHttpStatus) {}

  @Get(TICKETS_HTTP.list.path)
  list(@Query() query: Record<string, unknown>) {
    return this.invoke(who => this.service.list(who, listInput(query)));
  }

  @Get(TICKETS_HTTP.page.path)
  page(@Query() query: Record<string, unknown>) {
    return this.invoke(who => this.service.page(who, listInput(query)));
  }

  @Get(TICKETS_HTTP.counts.path)
  statusCounts(@Query() query: Record<string, unknown>) {
    return this.invoke(who => this.service.statusCounts(who, TICKETS_HTTP.counts.query.parse(query)));
  }

  @Get(TICKETS_HTTP.get.path)
  get(@Param() params: unknown) {
    return this.invoke(who => this.service.get(who, TICKETS_HTTP.get.params.parse(params).ticketId));
  }

  @Get(TICKETS_HTTP.aiStatus.path) @Header("Cache-Control", "no-store")
  readAiStatus(@Param() params: unknown, @Query() query: unknown, @Req() request: unknown) {
    return this.invoke(who => this.aiStatus.read(who, TICKETS_HTTP.aiStatus.params.parse(params).ticketId, query, request));
  }

  @Get(TICKETS_HTTP.receipt.path)
  receipt(@Param() params: unknown) {
    return this.invoke(who => this.service.receipt(who, TICKETS_HTTP.receipt.params.parse(params).operationId));
  }

  @Post(TICKETS_HTTP.create.path) @HttpCode(200)
  create(@Body() body: unknown) {
    return this.invoke(who => this.service.create(who, TICKETS_HTTP.create.body.parse(body)));
  }

  @Post(TICKETS_HTTP.assign.path) @HttpCode(200)
  assign(@Param() params: unknown, @Body() body: unknown) {
    return this.invoke(who => this.service.assign(who, { ...TICKETS_HTTP.assign.params.parse(params), ...TICKETS_HTTP.assign.body.parse(body) }));
  }

  @Post(TICKETS_HTTP.start.path) @HttpCode(200)
  start(@Param() params: unknown, @Body() body: unknown) {
    return this.invoke(who => this.service.start(who, { ...TICKETS_HTTP.start.params.parse(params), ...TICKETS_HTTP.start.body.parse(body) }));
  }

  @Post(TICKETS_HTTP.categorize.path) @HttpCode(200)
  categorize(@Param() params: unknown, @Body() body: unknown) {
    return this.invoke(who => this.service.categorize(who, { ...TICKETS_HTTP.categorize.params.parse(params), ...TICKETS_HTTP.categorize.body.parse(body) }));
  }

  @Post(TICKETS_HTTP.close.path) @HttpCode(200)
  close(@Param() params: unknown, @Body() body: unknown) {
    return this.invoke(who => this.service.close(who, { ...TICKETS_HTTP.close.params.parse(params), ...TICKETS_HTTP.close.body.parse(body) }));
  }

  private async invoke<T>(work: (principal: CorePrincipal) => Promise<T>): Promise<T> {
    try { return await work(this.principal.current()); }
    catch (error) {
      if (error instanceof z.ZodError) throw new HttpException({ code: "input_invalid", message: "输入不符合工单接口要求" }, 400);
      if (error instanceof TicketError) {
        const status = error.code === "denied" ? 403 : error.code === "not_found" ? 404 : 409;
        throw new HttpException({ code: error.code, message: error.message }, status);
      }
      throw error;
    }
  }
}

@Module({})
export class TicketsHttpModule {
  static register(service: TicketsService, principal: TicketsPrincipalAccessor, aiStatus = createTicketsAiStatus({ service })): DynamicModule {
    return { module: TicketsHttpModule, controllers: [TicketsController], providers: [
      { provide: TicketsService, useValue: service }, { provide: principalToken, useValue: principal }, { provide: aiStatusToken, useValue: aiStatus }
    ] };
  }

  /** 主宿主从导出的依赖创建同一个业务实例，子模块不重建数据库或公共Auth。 */
  static registerFactory(options: { imports?: ModuleMetadata["imports"] } & Pick<FactoryProvider<TicketsHttpApplication>, "inject" | "useFactory">): DynamicModule {
    return { module: TicketsHttpModule, imports: options.imports ?? [], controllers: [TicketsController], providers: [
      { provide: ticketsHttpApplicationToken, inject: options.inject ?? [], useFactory: options.useFactory },
      { provide: TicketsService, inject: [ticketsHttpApplicationToken], useFactory: (application: TicketsHttpApplication) => application.service },
      { provide: aiStatusToken, inject: [ticketsHttpApplicationToken], useFactory: (application: TicketsHttpApplication) =>
        application.aiStatus ?? createTicketsAiStatus({ service: application.service }) },
      { provide: principalToken, inject: [ticketsHttpApplicationToken], useFactory: (application: TicketsHttpApplication) => application.principals }
    ] };
  }
}
