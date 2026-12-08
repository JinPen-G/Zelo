/** 套餐调整先读取预览，明确确认才建原账单。任何表单变化均使旧预览失效。 */
import { useState } from "react";
import type { CommerceChangeKind, CommerceChangePreview, CommercePlanVersion, CommerceTenantView, PreviewCommerceChangeRequest } from "@rental-os/platform-contracts/commerce";
import { ActionButton, Alert, ConfirmAction, Form, Select } from "../../components/ui";
import type { CommerceClient } from "./client";
import { commerceAmount, CommercePreview } from "./presentation";
import { useCommerceCommand, useCommerceOriginalKey, useCommerceText } from "./state";
import styles from "./Commerce.module.css";

export function CommerceChangeForm({ tenant, plans, api, operator, onInvoice, onPreview, previewOnly = false }: {
  tenant: CommerceTenantView; plans: readonly CommercePlanVersion[]; api: CommerceClient; operator: boolean;
  onInvoice(id: string): void; onPreview?(preview?: CommerceChangePreview): void; previewOnly?: boolean;
}) {
  const text = useCommerceText(), command = useCommerceCommand(operator), original = useCommerceOriginalKey(tenant.tenantId, "invoice");
  const [form] = Form.useForm<{ kind: CommerceChangeKind; targetPlanVersionId?: string }>();
  const next = tenant.scheduledTerm;
  const initialKind = next ? "cancel" : tenant.plan && tenant.status !== "trial" ? "renew" : "purchase";
  const kind = Form.useWatch("kind", form) ?? initialKind, [preview, setPreview] = useState<CommerceChangePreview>();
  const cancel = { value: "cancel", label: next ? text("下期结束后取消", "Cancel after the next period") : text("期末取消", "Cancel at period end") };
  const choices = next ? next.status === "confirmed" && !next.cancelAtPeriodEnd && !previewOnly ? [cancel] : [] : [
    { value: "purchase", label: text("开通 / 试用转付费", "Purchase / convert trial") },
    ...(tenant.plan ? [{ value: "renew", label: text("续期", "Renew") },
      { value: "upgrade", label: text("即时升级", "Upgrade now") }, { value: "downgrade", label: text("期末降级", "Downgrade at period end") },
      ...(!tenant.cancelAtPeriodEnd && !previewOnly ? [cancel] : [])] : [])
  ];
  const request = (values: { kind: CommerceChangeKind; targetPlanVersionId?: string }): PreviewCommerceChangeRequest => ({ kind: values.kind,
    expectedRevision: tenant.revision, ...(values.kind !== "cancel" ? { targetPlanVersionId: values.kind === "renew" ? tenant.plan?.id : values.targetPlanVersionId } : {}) });
  const readPreview = () => command.run(async () => api.preview(request(await form.validateFields())), value => { setPreview(value); onPreview?.(value); }, true);
  const submit = () => command.run(() => {
    if (!preview) throw new Error("commerce_preview_required");
    return original.submit(operationKey => api.create({ kind: preview.kind, expectedRevision: preview.expectedRevision,
      ...(preview.targetPlanVersionId ? { targetPlanVersionId: preview.targetPlanVersionId } : {}), expectedPreview: preview, operationKey }));
  }, result => { original.observed(result.operationKey); onInvoice(result.value.id); }, true);
  if (tenant.status === "legacy") return <Alert type="info" title={text("此租户继续使用原年费合同", "This tenant retains its annual contract")}
    description={text("通用月度目录不会自动替换原 STANDARD / PRO。请在原版本与订阅入口办理。", "The monthly catalog does not replace an existing STANDARD / PRO contract. Use the original subscription page.")} />;
  if (tenant.status === "unavailable") return <Alert type="warning" title={text("原订阅依据不完整，请经营者核对后办理。", "The original subscription evidence must be verified before changes.")} />;
  return <div className={styles.stack}>
    {command.error && <Alert type="warning" title={command.error} />}
    {original.storageUnavailable && <Alert type="error" title={text("浏览器无法保留原操作键，暂不可提交。", "The browser cannot retain the original operation reference. Submission is unavailable.")} />}
    {original.saved && <Alert type="warning" title={text("上次账单请求需要核对", "Check the previous invoice request")}
      description={<div className={styles.actions}><span className={styles.value}>{original.saved}</span><ActionButton variant="secondary"
        label={text("读取原账单", "Read original invoice")} disabled={command.busy} onAction={() => command.run(async () => {
          const operationKey = original.original(); return { operationKey, value: await api.original(operationKey) };
        }, result => { original.observed(result.operationKey); onInvoice(result.value.id); })} /></div>} />}
    {choices.length === 0 ? <p className={styles.note}>{text("请先核对下期服务和原账。已付款期间不会被新账单覆盖。", "Review the next period and its original invoice. A new invoice cannot replace a paid period.")}</p>
      : <Form form={form} layout="vertical" initialValues={{ kind: initialKind }}
      disabled={command.busy || !!original.saved || original.storageUnavailable} onValuesChange={() => { setPreview(undefined); onPreview?.(undefined); }}
      onFinish={() => { void readPreview().catch(() => undefined); }} className={styles.form}>
      <div className={styles.grid}>
        <Form.Item name="kind" label={text("办理事项", "Change")} rules={[{ required: true }]}><Select options={choices} /></Form.Item>
        {kind !== "cancel" && kind !== "renew" && <Form.Item name="targetPlanVersionId" label={text("目标套餐版本", "Target plan version")}
          rules={[{ required: true }]}><Select options={plans.filter(plan => !plan.retiredAt).map(plan => ({ value: plan.id,
            label: `${plan.name} · v${plan.version} · ${commerceAmount(plan.policy.price)}/${text("月", "mo")}` }))} /></Form.Item>}
      </div>
      <ActionButton variant="secondary" label={text("预览变化与应付金额", "Preview change and amount")} disabled={command.busy || !!original.saved || original.storageUnavailable} onAction={readPreview} />
    </Form>}
    {preview && choices.some(choice => choice.value === preview.kind) && <><CommercePreview value={preview} />{!previewOnly && <div className={styles.actions}>
      <ConfirmAction tone="neutral" label={text("确认建立账单", "Confirm invoice")} disabled={command.busy || !!original.saved || original.storageUnavailable}
        onConfirm={submit} />
      <span className={styles.note}>{text("这一步建立账单；非零款项须原付款确认后办理。", "This creates an invoice. Non-zero amounts require confirmed payment before application.")}</span>
    </div>}</>}
  </div>;
}
