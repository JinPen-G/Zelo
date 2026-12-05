/** 原全局Guard建立身份，本适配仅解析业务合同并调用同一服务；导入不启动或连接数据库。 */
import { Body, Controller, Get, Header, HttpCode, HttpException, Inject, Module, Param, Post, Query,
  type DynamicModule, type FactoryProvider, type ModuleMetadata } from "@nestjs/common";
import type { CorePrincipal } from "@rental-os/core-contracts";
import { z } from "zod";
import { MultimodalError } from "./contracts";
import { MULTIMODAL_HTTP as HTTP } from "./http";
import { MultimodalService } from "./service";
export interface MultimodalHttpApplication { service: MultimodalService; principals: { current(): CorePrincipal } }
const applicationToken = Symbol("multimodal.application"), principalToken = Symbol("multimodal.principal");
@Controller("cores/multimodal")
export class MultimodalController {
  constructor(@Inject(MultimodalService) private readonly service: MultimodalService,
    @Inject(principalToken) private readonly principal: MultimodalHttpApplication["principals"]) {}
  @Get(HTTP.page.path) @Header("Cache-Control", "no-store")
  page(@Query() query: Record<string, unknown>) {
    const number = (value: unknown) => typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value;
    return this.invoke(who => this.service.page(who, { ...query,
      ...(query.offset !== undefined ? { offset: number(query.offset) } : {}), ...(query.limit !== undefined ? { limit: number(query.limit) } : {}) }));
  }
  @Get(HTTP.get.path) @Header("Cache-Control", "no-store")
  get(@Param() params: unknown) { return this.invoke(who => this.service.get(who, HTTP.get.params.parse(params).enterpriseId)); }
  @Get(HTTP.receipt.path) @Header("Cache-Control", "no-store")
  receipt(@Param() params: unknown) { return this.invoke(who => this.service.receipt(who, HTTP.receipt.params.parse(params).operationId)); }
  @Post(HTTP.submit.path) @HttpCode(200)
  submit(@Body() body: unknown) { return this.invoke(who => this.service.submit(who, body)); }
  @Post(HTTP.review.path) @HttpCode(200)
  review(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => this.service.review(who, HTTP.review.params.parse(params).enterpriseId, body)); }
  @Post(HTTP.resubmit.path) @HttpCode(200)
  resubmit(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => this.service.resubmit(who, HTTP.resubmit.params.parse(params).enterpriseId, body)); }
  @Post(HTTP.activate.path) @HttpCode(200)
  activate(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => this.service.activate(who, HTTP.activate.params.parse(params).enterpriseId, body)); }
  @Post(HTTP.availability.path) @HttpCode(200)
  availability(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => this.service.setAvailability(who, HTTP.availability.params.parse(params).enterpriseId, body)); }
  @Get(HTTP.members.path) @Header("Cache-Control", "no-store")
  members(@Param() params: unknown) { return this.invoke(who => this.service.members(who, HTTP.members.params.parse(params).enterpriseId)); }
  @Post(HTTP.setMember.path) @HttpCode(200)
  setMember(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => this.service.setMember(who, HTTP.setMember.params.parse(params).enterpriseId, body)); }
  @Get(HTTP.partyPage.path) @Header("Cache-Control", "no-store")
  partyPage(@Param() params: unknown, @Query() query: Record<string, unknown>) {
    const number = (value: unknown) => typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value;
    return this.invoke(who => this.service.directory.page(who, HTTP.partyPage.params.parse(params).enterpriseId, { ...query,
      ...(query.offset !== undefined ? { offset: number(query.offset) } : {}), ...(query.limit !== undefined ? { limit: number(query.limit) } : {}) }));
  }
  @Get(HTTP.party.path) @Header("Cache-Control", "no-store")
  party(@Param() params: unknown) { return this.invoke(who => { const p = HTTP.party.params.parse(params); return this.service.directory.get(who, p.enterpriseId, p.partyId); }); }
  @Post(HTTP.saveParty.path) @HttpCode(200)
  saveParty(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => this.service.directory.saveParty(who, HTTP.saveParty.params.parse(params).enterpriseId, body)); }
  @Post(HTTP.decideParty.path) @HttpCode(200)
  decideParty(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => { const p = HTTP.decideParty.params.parse(params); return this.service.directory.decideParty(who, p.enterpriseId, p.partyId, body); }); }
  @Post(HTTP.linkCarrier.path) @HttpCode(200)
  linkCarrier(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => { const p = HTTP.linkCarrier.params.parse(params); return this.service.directory.linkCarrier(who, p.enterpriseId, p.partyId, body); }); }
  @Get(HTTP.qualifications.path) @Header("Cache-Control", "no-store")
  qualifications(@Param() params: unknown, @Query() query: unknown) { return this.invoke(who => this.service.directory.qualifications(who,
    HTTP.qualifications.params.parse(params).enterpriseId, HTTP.qualifications.query.parse(query).partyId ?? null)); }
  @Post(HTTP.saveQualification.path) @HttpCode(200)
  saveQualification(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => this.service.directory.saveQualification(who, HTTP.saveQualification.params.parse(params).enterpriseId, body)); }
  @Post(HTTP.verifyQualification.path) @HttpCode(200)
  verifyQualification(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => { const p = HTTP.verifyQualification.params.parse(params); return this.service.directory.verifyQualification(who, p.enterpriseId, p.recordId, body); }); }
  @Get(HTTP.accounts.path) @Header("Cache-Control", "no-store")
  accounts(@Param() params: unknown, @Query() query: unknown) { return this.invoke(who => this.service.directory.accounts(who,
    HTTP.accounts.params.parse(params).enterpriseId, HTTP.accounts.query.parse(query).partyId ?? null)); }
  @Post(HTTP.saveAccount.path) @HttpCode(200)
  saveAccount(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => this.service.directory.saveAccount(who, HTTP.saveAccount.params.parse(params).enterpriseId, body)); }
  @Post(HTTP.verifyAccount.path) @HttpCode(200)
  verifyAccount(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => { const p = HTTP.verifyAccount.params.parse(params); return this.service.directory.verifyAccount(who, p.enterpriseId, p.recordId, body); }); }
  @Get(HTTP.customerMembers.path) @Header("Cache-Control", "no-store")
  customerMembers(@Param() params: unknown) { return this.invoke(who => { const p = HTTP.customerMembers.params.parse(params); return this.service.directory.customerMembers(who, p.enterpriseId, p.partyId); }); }
  @Post(HTTP.setCustomerMember.path) @HttpCode(200)
  setCustomerMember(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => { const p = HTTP.setCustomerMember.params.parse(params); return this.service.directory.setCustomerMember(who, p.enterpriseId, p.partyId, body); }); }
  private async invoke<T>(work: (who: CorePrincipal) => Promise<T>) {
    try { return await work(this.principal.current()); }
    catch (error) {
      if (error instanceof z.ZodError) throw new HttpException({ code: "input_invalid", message: "请核对主体资料、日期及必填项" }, 400);
      if (error instanceof MultimodalError) throw new HttpException({ code: error.code, message: error.message },
        error.code === "denied" ? 403 : error.code === "not_found" ? 404 : 409);
      throw error;
    }
  }
}
@Module({})
export class MultimodalHttpModule {
  static registerFactory(options: { imports?: ModuleMetadata["imports"] } & Pick<FactoryProvider<MultimodalHttpApplication>, "inject" | "useFactory">): DynamicModule {
    return { module: MultimodalHttpModule, imports: options.imports ?? [], controllers: [MultimodalController], providers: [
      { provide: applicationToken, inject: options.inject ?? [], useFactory: options.useFactory },
      { provide: MultimodalService, inject: [applicationToken], useFactory: (application: MultimodalHttpApplication) => application.service },
      { provide: principalToken, inject: [applicationToken], useFactory: (application: MultimodalHttpApplication) => application.principals }
    ] };
  }
}
