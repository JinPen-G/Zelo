/** 原全局Guard建立身份，本适配仅解析业务合同并调用同一服务；导入不启动或连接数据库。 */
import { Body, Controller, Get, Header, HttpCode, HttpException, Inject, Module, Param, Post, Query,
  type DynamicModule, type FactoryProvider, type ModuleMetadata } from "@nestjs/common";
import type { CorePrincipal } from "@rental-os/core-contracts";
import { z } from "zod";
import { MultimodalError } from "./contracts";
import { MULTIMODAL_HTTP as HTTP } from "./http";
import { MultimodalService } from "./service";
import { createTransportHttpHandlers } from "./transport-resources/http";
import { createResourceSafetyHttpHandlers } from "./resource-safety/http";
import { createCommunicationHttpHandlers } from "./communications/http";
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
  private get transport() { return createTransportHttpHandlers(this.service.transportResources); }
  @Get(HTTP.transportPage.path) @Header("Cache-Control", "no-store")
  transportPage(@Query() query: unknown) { return this.invoke(who => this.transport.transportPage(who, query)); }
  @Get(HTTP.transportGet.path) @Header("Cache-Control", "no-store")
  transportGet(@Param() params: unknown) { return this.invoke(who => this.transport.transportGet(who, params)); }
  @Get(HTTP.transportHistory.path) @Header("Cache-Control", "no-store")
  transportHistory(@Param() params: unknown, @Query() query: unknown) { return this.invoke(who => this.transport.transportHistory(who, params, query)); }
  @Post(HTTP.transportSavePublic.path) @HttpCode(200)
  transportSavePublic(@Body() body: unknown) { return this.invoke(who => this.transport.transportSavePublic(who, body)); }
  @Post(HTTP.transportSaveEnterprise.path) @HttpCode(200)
  transportSaveEnterprise(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => this.transport.transportSaveEnterprise(who, params, body)); }
  @Post(HTTP.transportDecidePublic.path) @HttpCode(200)
  transportDecidePublic(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => this.transport.transportDecidePublic(who, params, body)); }
  @Post(HTTP.transportDecideEnterprise.path) @HttpCode(200)
  transportDecideEnterprise(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => this.transport.transportDecideEnterprise(who, params, body)); }
  @Post(HTTP.transportReview.path) @HttpCode(200)
  transportReview(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => this.transport.transportReview(who, params, body)); }
  private get safety() { return createResourceSafetyHttpHandlers(this.service.resourceSafety); }
  @Get(HTTP.safetyPage.path) @Header("Cache-Control", "no-store")
  safetyPage(@Query() query: unknown) { return this.invoke(who => this.safety.safetyPage(who, query)); }
  @Get(HTTP.safetyGet.path) @Header("Cache-Control", "no-store")
  safetyGet(@Param() params: unknown) { return this.invoke(who => this.safety.safetyGet(who, params)); }
  @Get(HTTP.safetyHistory.path) @Header("Cache-Control", "no-store")
  safetyHistory(@Param() params: unknown, @Query() query: unknown) { return this.invoke(who => this.safety.safetyHistory(who, params, query)); }
  @Post(HTTP.safetySave.path) @HttpCode(200)
  safetySave(@Body() body: unknown) { return this.invoke(who => this.safety.safetySave(who, body)); }
  @Post(HTTP.safetyDecide.path) @HttpCode(200)
  safetyDecide(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => this.safety.safetyDecide(who, params, body)); }
  @Post(HTTP.safetyReview.path) @HttpCode(200)
  safetyReview(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => this.safety.safetyReview(who, params, body)); }
  @Post(HTTP.safetyReadiness.path) @HttpCode(200) @Header("Cache-Control", "no-store")
  safetyReadiness(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => this.safety.safetyReadiness(who, params, body)); }
  @Get(HTTP.safetyImpacts.path) @Header("Cache-Control", "no-store")
  safetyImpacts(@Param() params: unknown) { return this.invoke(who => this.safety.safetyImpacts(who, params)); }
  private get communications() { return createCommunicationHttpHandlers(this.service.communications); }
  @Get(HTTP.messages.path) @Header("Cache-Control", "no-store")
  messages(@Query() query: unknown) { return this.invoke(who => this.communications.messages(who, query)); }
  @Get(HTTP.messageSubscriptions.path) @Header("Cache-Control", "no-store")
  messageSubscriptions() { return this.invoke(who => this.communications.messageSubscriptions(who)); }
  @Get(HTTP.message.path) @Header("Cache-Control", "no-store")
  message(@Param() params: unknown) { return this.invoke(who => this.communications.message(who, params)); }
  @Post(HTTP.messageChange.path) @HttpCode(200)
  messageChange(@Body() body: unknown) { return this.invoke(who => this.communications.messageChange(who, body)); }
  @Post(HTTP.messageSubscribe.path) @HttpCode(200)
  messageSubscribe(@Body() body: unknown) { return this.invoke(who => this.communications.messageSubscribe(who, body)); }
  @Get(HTTP.supportPage.path) @Header("Cache-Control", "no-store")
  supportPage(@Query() query: unknown) { return this.invoke(who => this.communications.supportPage(who, query)); }
  @Get(HTTP.supportDetail.path) @Header("Cache-Control", "no-store")
  supportDetail(@Param() params: unknown) { return this.invoke(who => this.communications.supportDetail(who, params)); }
  @Post(HTTP.supportCreate.path) @HttpCode(200)
  supportCreate(@Body() body: unknown) { return this.invoke(who => this.communications.supportCreate(who, body)); }
  @Post(HTTP.supportResponse.path) @HttpCode(200)
  supportResponse(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => this.communications.supportResponse(who, params, body)); }
  @Post(HTTP.supportAction.path) @HttpCode(200)
  supportAction(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => this.communications.supportAction(who, params, body)); }
  @Post(HTTP.supportAssign.path) @HttpCode(200)
  supportAssign(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => this.communications.supportAssign(who, params, body)); }
  private paging(query: Record<string, unknown>) {
    const number = (value: unknown) => typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value;
    return { ...query, ...(query.offset !== undefined ? { offset: number(query.offset) } : {}),
      ...(query.limit !== undefined ? { limit: number(query.limit) } : {}) };
  }
  @Get(HTTP.billingCharges.path) @Header("Cache-Control", "no-store")
  billingCharges(@Param() params: unknown, @Query() query: Record<string, unknown>) { return this.invoke(who => this.service.billing.charges(who,
    HTTP.billingCharges.params.parse(params).enterpriseId, this.paging(query))); }
  @Get(HTTP.billingCharge.path) @Header("Cache-Control", "no-store")
  billingCharge(@Param() params: unknown) { return this.invoke(who => { const p = HTTP.billingCharge.params.parse(params); return this.service.billing.getCharge(who, p.enterpriseId, p.recordId); }); }
  @Post(HTTP.saveBillingCharge.path) @HttpCode(200)
  saveBillingCharge(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => this.service.billing.saveCharge(who, HTTP.saveBillingCharge.params.parse(params).enterpriseId, body)); }
  @Post(HTTP.changeBillingCharge.path) @HttpCode(200)
  changeBillingCharge(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => { const p = HTTP.changeBillingCharge.params.parse(params); return this.service.billing.changeChargeState(who, p.enterpriseId, p.recordId, body); }); }
  @Get(HTTP.billingTaxes.path) @Header("Cache-Control", "no-store")
  billingTaxes(@Param() params: unknown, @Query() query: Record<string, unknown>) { return this.invoke(who => this.service.billing.taxes(who,
    HTTP.billingTaxes.params.parse(params).enterpriseId, this.paging(query))); }
  @Get(HTTP.billingTax.path) @Header("Cache-Control", "no-store")
  billingTax(@Param() params: unknown) { return this.invoke(who => { const p = HTTP.billingTax.params.parse(params); return this.service.billing.getTax(who, p.enterpriseId, p.recordId); }); }
  @Post(HTTP.saveBillingTax.path) @HttpCode(200)
  saveBillingTax(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => this.service.billing.saveTax(who, HTTP.saveBillingTax.params.parse(params).enterpriseId, body)); }
  @Post(HTTP.publishBillingTax.path) @HttpCode(200)
  publishBillingTax(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => { const p = HTTP.publishBillingTax.params.parse(params); return this.service.billing.changeTaxState(who, p.enterpriseId, p.recordId, body); }); }
  @Get(HTTP.billingRules.path) @Header("Cache-Control", "no-store")
  billingRules(@Param() params: unknown, @Query() query: Record<string, unknown>) { return this.invoke(who => this.service.billing.rules(who,
    HTTP.billingRules.params.parse(params).enterpriseId, this.paging(query))); }
  @Get(HTTP.billingRule.path) @Header("Cache-Control", "no-store")
  billingRule(@Param() params: unknown) { return this.invoke(who => { const p = HTTP.billingRule.params.parse(params); return this.service.billing.getRule(who, p.enterpriseId, p.recordId); }); }
  @Post(HTTP.saveBillingRule.path) @HttpCode(200)
  saveBillingRule(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => this.service.billing.saveRule(who, HTTP.saveBillingRule.params.parse(params).enterpriseId, body)); }
  @Post(HTTP.publishBillingRule.path) @HttpCode(200)
  publishBillingRule(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => { const p = HTTP.publishBillingRule.params.parse(params); return this.service.billing.changeRuleState(who, p.enterpriseId, p.recordId, body); }); }
  @Post(HTTP.calculateBilling.path) @HttpCode(200) @Header("Cache-Control", "no-store")
  calculateBilling(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => this.service.billing.calculate(who, HTTP.calculateBilling.params.parse(params).enterpriseId, body)); }
  @Get(HTTP.benefitRules.path) @Header("Cache-Control", "no-store")
  benefitRules(@Param() params: unknown, @Query() query: Record<string, unknown>) { return this.invoke(who => this.service.benefits.rules(who, HTTP.benefitRules.params.parse(params).enterpriseId, this.paging(query))); }
  @Get(HTTP.benefitRule.path) @Header("Cache-Control", "no-store")
  benefitRule(@Param() params: unknown) { return this.invoke(who => { const p = HTTP.benefitRule.params.parse(params); return this.service.benefits.getRule(who, p.enterpriseId, p.recordId); }); }
  @Post(HTTP.saveBenefitRule.path) @HttpCode(200)
  saveBenefitRule(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => this.service.benefits.saveRule(who, HTTP.saveBenefitRule.params.parse(params).enterpriseId, body)); }
  @Post(HTTP.changeBenefitRule.path) @HttpCode(200)
  changeBenefitRule(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => { const p = HTTP.changeBenefitRule.params.parse(params); return this.service.benefits.changeRule(who, p.enterpriseId, p.recordId, body); }); }
  @Get(HTTP.benefitCoupons.path) @Header("Cache-Control", "no-store")
  benefitCoupons(@Param() params: unknown, @Query() query: Record<string, unknown>) { return this.invoke(who => this.service.benefits.coupons(who, HTTP.benefitCoupons.params.parse(params).enterpriseId, this.paging(query))); }
  @Get(HTTP.benefitReservation.path) @Header("Cache-Control", "no-store")
  benefitReservation(@Param() params: unknown) { return this.invoke(who => { const p = HTTP.benefitReservation.params.parse(params); return this.service.benefits.reservation(who, p.enterpriseId, p.recordId); }); }
  @Post(HTTP.issueBenefitCoupon.path) @HttpCode(200)
  issueBenefitCoupon(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => this.service.benefits.issueCoupon(who, HTTP.issueBenefitCoupon.params.parse(params).enterpriseId, body)); }
  @Post(HTTP.revokeBenefitCoupon.path) @HttpCode(200)
  revokeBenefitCoupon(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => { const p = HTTP.revokeBenefitCoupon.params.parse(params); return this.service.benefits.revokeCoupon(who, p.enterpriseId, p.recordId, body); }); }
  @Get(HTTP.benefitPointsLedger.path) @Header("Cache-Control", "no-store")
  benefitPointsLedger(@Param() params: unknown, @Query() query: Record<string, unknown>) { return this.invoke(who => this.service.benefits.ledger(who, HTTP.benefitPointsLedger.params.parse(params).enterpriseId, this.paging(query))); }
  @Get(HTTP.benefitRewards.path) @Header("Cache-Control", "no-store")
  benefitRewards(@Param() params: unknown, @Query() query: Record<string, unknown>) { return this.invoke(who => this.service.benefits.rewards(who, HTTP.benefitRewards.params.parse(params).enterpriseId, this.paging(query))); }
  @Post(HTTP.awardBenefitSuggestion.path) @HttpCode(200)
  awardBenefitSuggestion(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => this.service.benefits.awardSuggestion(who, HTTP.awardBenefitSuggestion.params.parse(params).enterpriseId, body)); }
  @Post(HTTP.revokeBenefitReward.path) @HttpCode(200)
  revokeBenefitReward(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => { const p = HTTP.revokeBenefitReward.params.parse(params); return this.service.benefits.revokeReward(who, p.enterpriseId, p.recordId, body); }); }
  @Post(HTTP.expireBenefits.path) @HttpCode(200)
  expireBenefits(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => this.service.benefits.expire(who, HTTP.expireBenefits.params.parse(params).enterpriseId, body)); }
  @Post(HTTP.previewBenefits.path) @HttpCode(200) @Header("Cache-Control", "no-store")
  previewBenefits(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => this.service.benefits.preview(who, HTTP.previewBenefits.params.parse(params).enterpriseId, body)); }
  private async invoke<T>(work: (who: CorePrincipal) => Promise<T>) {
    try { return await work(this.principal.current()); }
    catch (error) {
      if (error instanceof z.ZodError) throw new HttpException({ code: "input_invalid", message: "请核对业务资料、日期及必填项" }, 400);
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
