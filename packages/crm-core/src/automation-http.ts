/** 首次跟进模板HTTP与领域schema同源；不提供跨Core队列推进或租户全局停派发。 */
import { z } from "zod";
import { CrmIdSchema } from "./contract-values";
import { CrmAutomationSettingsSchema, CrmAutomationDraftPreviewSchema, CrmAutomationReceiptSchema, CrmAutomationReceiptLookupSchema,
  CrmFirstFollowUpInputSchema, SaveCrmFirstFollowUpSchema, PublishCrmFirstFollowUpSchema, DisableCrmFirstFollowUpSchema } from "./automation-contracts";
const business = { resource: "automation", purpose: "business", startsNewBusiness: false } as const;
export const CRM_AUTOMATION_HTTP = {
  automationSettings: { ...business, method: "GET", path: "automation/first-follow-up", permission: "read",
    summary: "读取本人首次跟进模板和当前宿主接入状态", response: CrmAutomationSettingsSchema },
  automationPreview: { ...business, method: "POST", path: "automation/first-follow-up/preview", permission: "manage",
    summary: "预览受控首次跟进规则的原定义摘要", body: CrmFirstFollowUpInputSchema, response: CrmAutomationDraftPreviewSchema },
  automationSave: { ...business, method: "POST", path: "automation/first-follow-up/save", permission: "manage",
    summary: "以原操作键保存本人自动跟进草稿", body: SaveCrmFirstFollowUpSchema, response: CrmAutomationReceiptSchema },
  automationPublish: { ...business, method: "POST", path: "automation/first-follow-up/publish", permission: "publish",
    summary: "按修订和原预览摘要发布不可变跟进版本", body: PublishCrmFirstFollowUpSchema, response: CrmAutomationReceiptSchema },
  automationDisable: { ...business, method: "POST", path: "automation/first-follow-up/disable", permission: "publish",
    summary: "停用本人原跟进规则并保留已派发结果", body: DisableCrmFirstFollowUpSchema, response: CrmAutomationReceiptSchema },
  automationReceipt: { ...business, method: "GET", path: "automation/operations/:operationId", permission: "read", purpose: "original_receipt",
    params: z.object({ operationId: CrmIdSchema }).strict(), summary: "核对本人原自动化配置操作", response: CrmAutomationReceiptLookupSchema }
} as const;
