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
import { createOrdersHttpHandlers } from "./orders/http";
import { createTransportPlansHttpHandlers } from "./transport-plans/http";
import { createWaybillsHttpHandlers } from "./waybills/http";
import { createBookingsHttpHandlers } from "./waybills/booking-http";
export interface MultimodalHttpApplication { service: MultimodalService; httpPrincipals: { current(): CorePrincipal } }
const applicationToken = Symbol("multimodal.application"), principalToken = Symbol("multimodal.principal");
@Controller("cores/multimodal")
export class MultimodalController {
  constructor(@Inject(MultimodalService) private readonly service: MultimodalService,
    @Inject(principalToken) private readonly principal: MultimodalHttpApplication["httpPrincipals"]) {}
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
  private get orders() { return createOrdersHttpHandlers(this.service.orders); }
  @Get(HTTP.ordersPage.path) @Header("Cache-Control", "no-store")
  ordersPage(@Param() params: unknown, @Query() query: unknown) { return this.invoke(who => this.orders.ordersPage(who, params, query)); }
  @Get(HTTP.ordersGet.path) @Header("Cache-Control", "no-store")
  ordersGet(@Param() params: unknown) { return this.invoke(who => this.orders.ordersGet(who, params)); }
  @Get(HTTP.ordersInquiry.path) @Header("Cache-Control", "no-store")
  ordersInquiry(@Param() params: unknown) { return this.invoke(who => this.orders.ordersInquiry(who, params)); }
  @Post(HTTP.ordersReceive.path) @HttpCode(200)
  ordersReceive(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => this.orders.ordersReceive(who, params, body)); }
  @Post(HTTP.ordersQuoteSave.path) @HttpCode(200)
  ordersQuoteSave(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => this.orders.ordersQuoteSave(who, params, body)); }
  @Post(HTTP.ordersQuoteSubmit.path) @HttpCode(200)
  ordersQuoteSubmit(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => this.orders.ordersQuoteSubmit(who, params, body)); }
  @Post(HTTP.ordersQuoteReview.path) @HttpCode(200)
  ordersQuoteReview(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => this.orders.ordersQuoteReview(who, params, body)); }
  @Post(HTTP.ordersSignature.path) @HttpCode(200)
  ordersSignature(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => this.orders.ordersSignature(who, params, body)); }
  @Post(HTTP.ordersDelivery.path) @HttpCode(200)
  ordersDelivery(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => this.orders.ordersDelivery(who, params, body)); }
  @Get(HTTP.ordersPool.path) @Header("Cache-Control", "no-store")
  ordersPool(@Query() query: unknown) { return this.invoke(who => this.orders.ordersPool(who, query)); }
  @Get(HTTP.ordersPoolGet.path) @Header("Cache-Control", "no-store")
  ordersPoolGet(@Param() params: unknown) { return this.invoke(who => this.orders.ordersPoolGet(who, params)); }
  @Get(HTTP.ordersPoolShares.path) @Header("Cache-Control", "no-store")
  ordersPoolShares(@Param() params: unknown) { return this.invoke(who => this.orders.ordersPoolShares(who, params)); }
  @Post(HTTP.ordersAssign.path) @HttpCode(200)
  ordersAssign(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => this.orders.ordersAssign(who, params, body)); }
  @Get(HTTP.customerOrdersPage.path) @Header("Cache-Control", "no-store")
  customerOrdersPage(@Query() query: unknown) { return this.invoke(who => this.orders.customerOrdersPage(who, query)); }
  @Get(HTTP.customerOrdersGet.path) @Header("Cache-Control", "no-store")
  customerOrdersGet(@Param() params: unknown) { return this.invoke(who => this.orders.customerOrdersGet(who, params)); }
  @Post(HTTP.customerDemandSave.path) @HttpCode(200)
  customerDemandSave(@Body() body: unknown) { return this.invoke(who => this.orders.customerDemandSave(who, body)); }
  @Post(HTTP.customerDemandSubmit.path) @HttpCode(200)
  customerDemandSubmit(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => this.orders.customerDemandSubmit(who, params, body)); }
  @Post(HTTP.customerDemandWithdraw.path) @HttpCode(200)
  customerDemandWithdraw(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => this.orders.customerDemandWithdraw(who, params, body)); }
  @Get(HTTP.customerDemandShares.path) @Header("Cache-Control", "no-store")
  customerDemandShares(@Param() params: unknown) { return this.invoke(who => this.orders.customerDemandShares(who, params)); }
  @Post(HTTP.customerDemandSplit.path) @HttpCode(200)
  customerDemandSplit(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => this.orders.customerDemandSplit(who, params, body)); }
  @Get(HTTP.customerDemandRepeat.path) @Header("Cache-Control", "no-store")
  customerDemandRepeat(@Param() params: unknown) { return this.invoke(who => this.orders.customerDemandRepeat(who, params)); }
  @Post(HTTP.customerQuoteAccept.path) @HttpCode(200)
  customerQuoteAccept(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => this.orders.customerQuoteAccept(who, params, body)); }
  @Post(HTTP.customerOrderSignature.path) @HttpCode(200)
  customerOrderSignature(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => this.orders.customerOrderSignature(who, params, body)); }
  @Post(HTTP.customerServiceConfirm.path) @HttpCode(200)
  customerServiceConfirm(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => this.orders.customerServiceConfirm(who, params, body)); }
  @Post(HTTP.customerTemplateSave.path) @HttpCode(200)
  customerTemplateSave(@Body() body: unknown) { return this.invoke(who => this.orders.customerTemplateSave(who, body)); }
  @Post(HTTP.customerTemplateDecide.path) @HttpCode(200)
  customerTemplateDecide(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => this.orders.customerTemplateDecide(who, params, body)); }
  @Post(HTTP.customerTemplateGenerate.path) @HttpCode(200)
  customerTemplateGenerate(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => this.orders.customerTemplateGenerate(who, params, body)); }
  @Get(HTTP.customerOrderReceipt.path) @Header("Cache-Control", "no-store")
  customerOrderReceipt(@Param() params: unknown) { return this.invoke(who => this.service.customerOrderReceipt(who, HTTP.customerOrderReceipt.params.parse(params).operationId)); }
  private get plans() { return createTransportPlansHttpHandlers(this.service.transportPlans); }
  @Get(HTTP.plansPage.path) @Header("Cache-Control", "no-store")
  plansPage(@Param() params: unknown, @Query() query: unknown) { return this.invoke(who => this.plans.plansPage(who, params, query)); }
  @Get(HTTP.plansGet.path) @Header("Cache-Control", "no-store")
  plansGet(@Param() params: unknown) { return this.invoke(who => this.plans.plansGet(who, params)); }
  @Get(HTTP.plansLedger.path) @Header("Cache-Control", "no-store")
  plansLedger(@Param() params: unknown) { return this.invoke(who => this.plans.plansLedger(who, params)); }
  @Post(HTTP.plansSave.path) @HttpCode(200)
  plansSave(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => this.plans.plansSave(who, params, body)); }
  @Post(HTTP.plansConfirm.path) @HttpCode(200)
  plansConfirm(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => this.plans.plansConfirm(who, params, body)); }
  @Post(HTTP.plansReceive.path) @HttpCode(200)
  plansReceive(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => this.plans.plansReceive(who, params, body)); }
  @Post(HTTP.plansRestructure.path) @HttpCode(200)
  plansRestructure(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => this.plans.plansRestructure(who, params, body)); }
  @Post(HTTP.plansReserve.path) @HttpCode(200)
  plansReserve(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => this.plans.plansReserve(who, params, body)); }
  @Post(HTTP.plansRelease.path) @HttpCode(200)
  plansRelease(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => this.plans.plansRelease(who, params, body)); }
  @Post(HTTP.plansFreeze.path) @HttpCode(200)
  plansFreeze(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => this.plans.plansFreeze(who, params, body)); }
  @Post(HTTP.plansThaw.path) @HttpCode(200)
  plansThaw(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => this.plans.plansThaw(who, params, body)); }
  @Post(HTTP.commissionsSave.path) @HttpCode(200)
  commissionsSave(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => this.plans.commissionsSave(who, params, body)); }
  @Post(HTTP.commissionsIssue.path) @HttpCode(200)
  commissionsIssue(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => this.plans.commissionsIssue(who, params, body)); }
  @Post(HTTP.commissionsCancel.path) @HttpCode(200)
  commissionsCancel(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => this.plans.commissionsCancel(who, params, body)); }
  @Post(HTTP.commissionsExternal.path) @HttpCode(200)
  commissionsExternal(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => this.plans.commissionsExternal(who, params, body)); }
  @Get(HTTP.commissionsReceived.path) @Header("Cache-Control", "no-store")
  commissionsReceived(@Param() params: unknown, @Query() query: unknown) { return this.invoke(who => this.plans.commissionsReceived(who, params, query)); }
  @Get(HTTP.commissionsReceivedGet.path) @Header("Cache-Control", "no-store")
  commissionsReceivedGet(@Param() params: unknown) { return this.invoke(who => this.plans.commissionsReceivedGet(who, params)); }
  @Post(HTTP.commissionsRespond.path) @HttpCode(200)
  commissionsRespond(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => this.plans.commissionsRespond(who, params, body)); }
  @Post(HTTP.plansDocument.path) @HttpCode(200)
  plansDocument(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => this.plans.plansDocument(who, params, body)); }
  @Get(HTTP.waybillsPage.path) @Header("Cache-Control", "no-store")
  waybillsPage(@Param() params: unknown, @Query() query: Record<string, unknown>) { return this.invoke(who => createWaybillsHttpHandlers(this.service.waybills).waybillsPage(who, params, query)); }
  @Get(HTTP.waybillsGet.path) @Header("Cache-Control", "no-store")
  waybillsGet(@Param() params: unknown) { return this.invoke(who => createWaybillsHttpHandlers(this.service.waybills).waybillsGet(who, params)); }
  @Get(HTTP.waybillsTasks.path) @Header("Cache-Control", "no-store")
  waybillsTasks(@Param() params: unknown, @Query() query: Record<string, unknown>) { return this.invoke(who => createWaybillsHttpHandlers(this.service.waybills).waybillsTasks(who, params, query)); }
  @Get(HTTP.waybillsTask.path) @Header("Cache-Control", "no-store")
  waybillsTask(@Param() params: unknown) { return this.invoke(who => createWaybillsHttpHandlers(this.service.waybills).waybillsTask(who, params)); }
  @Get(HTTP.waybillsCargo.path) @Header("Cache-Control", "no-store")
  waybillsCargo(@Param() params: unknown) { return this.invoke(who => createWaybillsHttpHandlers(this.service.waybills).waybillsCargo(who, params)); }
  @Get(HTTP.waybillsDocuments.path) @Header("Cache-Control", "no-store")
  waybillsDocuments(@Param() params: unknown) { return this.invoke(who => createWaybillsHttpHandlers(this.service.waybills).waybillsDocuments(who, params)); }
  @Get(HTTP.tripsCapacities.path) @Header("Cache-Control", "no-store")
  tripsCapacities(@Param() params: unknown) { return this.invoke(who => createWaybillsHttpHandlers(this.service.waybills).tripsCapacities(who, params)); }
  @Post(HTTP.waybillsSave.path) @HttpCode(200)
  waybillsSave(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => createWaybillsHttpHandlers(this.service.waybills).waybillsSave(who, params, body)); }
  @Post(HTTP.waybillsAssign.path) @HttpCode(200)
  waybillsAssign(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => createWaybillsHttpHandlers(this.service.waybills).waybillsAssign(who, params, body)); }
  @Post(HTTP.waybillsLoad.path) @HttpCode(200)
  waybillsLoad(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => createWaybillsHttpHandlers(this.service.waybills).waybillsLoad(who, params, body)); }
  @Post(HTTP.waybillsUnload.path) @HttpCode(200)
  waybillsUnload(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => createWaybillsHttpHandlers(this.service.waybills).waybillsUnload(who, params, body)); }
  @Post(HTTP.waybillsCancel.path) @HttpCode(200)
  waybillsCancel(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => createWaybillsHttpHandlers(this.service.waybills).waybillsCancel(who, params, body)); }
  @Post(HTTP.waybillsDelete.path) @HttpCode(200)
  waybillsDelete(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => createWaybillsHttpHandlers(this.service.waybills).waybillsDelete(who, params, body)); }
  @Post(HTTP.tripsSave.path) @HttpCode(200)
  tripsSave(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => createWaybillsHttpHandlers(this.service.waybills).tripsSave(who, params, body)); }
  @Post(HTTP.tripsSchedule.path) @HttpCode(200)
  tripsSchedule(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => createWaybillsHttpHandlers(this.service.waybills).tripsSchedule(who, params, body)); }
  @Post(HTTP.tripsDepart.path) @HttpCode(200)
  tripsDepart(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => createWaybillsHttpHandlers(this.service.waybills).tripsDepart(who, params, body)); }
  @Post(HTTP.tripsArrive.path) @HttpCode(200)
  tripsArrive(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => createWaybillsHttpHandlers(this.service.waybills).tripsArrive(who, params, body)); }
  @Post(HTTP.tripsFinish.path) @HttpCode(200)
  tripsFinish(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => createWaybillsHttpHandlers(this.service.waybills).tripsFinish(who, params, body)); }
  @Post(HTTP.tripsCancel.path) @HttpCode(200)
  tripsCancel(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => createWaybillsHttpHandlers(this.service.waybills).tripsCancel(who, params, body)); }
  @Post(HTTP.carrierDocumentsRegister.path) @HttpCode(200)
  carrierDocumentsRegister(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => createWaybillsHttpHandlers(this.service.waybills).carrierDocumentsRegister(who, params, body)); }
  @Get(HTTP.customerBookingPreview.path) @Header("Cache-Control", "no-store")
  customerBookingPreview(@Param() params: unknown, @Query() query: Record<string, unknown>) { return this.invoke(who => createBookingsHttpHandlers(this.service.waybills).customerBookingPreview(who, params, query)); }
  @Get(HTTP.customerBookingsPage.path) @Header("Cache-Control", "no-store")
  customerBookingsPage(@Query() query: Record<string, unknown>) { return this.invoke(who => createBookingsHttpHandlers(this.service.waybills).customerBookingsPage(who, query)); }
  @Get(HTTP.customerBookingGet.path) @Header("Cache-Control", "no-store")
  customerBookingGet(@Param() params: unknown) { return this.invoke(who => createBookingsHttpHandlers(this.service.waybills).customerBookingGet(who, params)); }
  @Post(HTTP.customerBookingRequest.path) @HttpCode(200)
  customerBookingRequest(@Body() body: unknown) { return this.invoke(who => createBookingsHttpHandlers(this.service.waybills).customerBookingRequest(who, body)); }
  @Post(HTTP.customerBookingRespond.path) @HttpCode(200)
  customerBookingRespond(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => createBookingsHttpHandlers(this.service.waybills).customerBookingRespond(who, params, body)); }
  @Post(HTTP.customerBookingCancel.path) @HttpCode(200)
  customerBookingCancel(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => createBookingsHttpHandlers(this.service.waybills).customerBookingCancel(who, params, body)); }
  @Get(HTTP.customerBookingReceipt.path) @Header("Cache-Control", "no-store")
  customerBookingReceipt(@Param() params: unknown) { return this.invoke(who => createBookingsHttpHandlers(this.service.waybills).customerBookingReceipt(who, params)); }
  @Post(HTTP.bookingOffer.path) @HttpCode(200)
  bookingOffer(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => createBookingsHttpHandlers(this.service.waybills).bookingOffer(who, params, body)); }
  @Post(HTTP.bookingExternal.path) @HttpCode(200)
  bookingExternal(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => createBookingsHttpHandlers(this.service.waybills).bookingExternal(who, params, body)); }
  @Post(HTTP.bookingCancel.path) @HttpCode(200)
  bookingCancel(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => createBookingsHttpHandlers(this.service.waybills).bookingCancel(who, params, body)); }
  @Post(HTTP.bookingReject.path) @HttpCode(200)
  bookingReject(@Param() params: unknown, @Body() body: unknown) { return this.invoke(who => createBookingsHttpHandlers(this.service.waybills).bookingReject(who, params, body)); }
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
      { provide: principalToken, inject: [applicationToken], useFactory: (application: MultimodalHttpApplication) => application.httpPrincipals }
    ] };
  }
}
