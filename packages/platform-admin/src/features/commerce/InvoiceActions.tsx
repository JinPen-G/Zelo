/** 人工核款、Stripe测试、退款和待核账处理各自显式确认，失败后只查询原操作。 */
import { useState } from "react";
import type { CommerceChangePreview, CommerceInvoiceView, CommercePaymentResult, CommerceRefundView } from "@rental-os/platform-contracts/commerce";
import { ActionButton, Alert, Button, ConfirmAction, Form, Input, ListSection, RecordFacts, Select } from "../../components/ui";
import { commerceCheckoutUrl, type CommerceClient } from "./client";
import { commerceAmount, CommerceStatus } from "./presentation";
import { useCommerceCommand, useCommerceOriginalKey, useCommerceText } from "./state";
import styles from "./Commerce.module.css";

function PaymentDispatch({ invoice, row, api, refresh }: { invoice: CommerceInvoiceView; row: CommercePaymentResult;
  api: CommerceClient; refresh(): Promise<unknown> }) {
  const text = useCommerceText(), command = useCommerceCommand(), original = useCommerceOriginalKey(invoice.tenantId, `dispatch-payment:${row.id}`);
  const dispatch = (cancel = false) => command.run(() => original.submit(id => cancel ? api.cancelPayment(id) : api.dispatchPayment(id), row.id),
    async result => { await refresh(); original.observed(result.operationKey); }, true);
  return <>
    {command.error && <Alert type="warning" title={command.error} />}
    {original.saved && <ActionButton variant="secondary" label={text("核对原付款状态", "Check original payment state")} disabled={command.busy}
      onAction={() => command.run(async () => {
        const id = original.original(), value = (await api.invoice(invoice.id)).payments.find(payment => payment.id === id);
        if (!value || value.status === "prepared") throw new Error("commerce_original_still_unconfirmed"); return id;
      }, async id => { await refresh(); original.observed(id); })} />}
    <ConfirmAction tone="neutral" label={text("继续未派发付款", "Dispatch original payment")}
      disabled={command.busy || !!original.saved || original.storageUnavailable} onConfirm={() => dispatch()} />
    <ConfirmAction label={text("取消未派发付款", "Cancel undispatched payment")}
      disabled={command.busy || !!original.saved || original.storageUnavailable} onConfirm={() => dispatch(true)} />
  </>;
}

export function CommerceInvoicePayment({ invoice, api, operator, refresh }: {
  invoice: CommerceInvoiceView; api: CommerceClient; operator: boolean; refresh(): Promise<unknown>;
}) {
  const text = useCommerceText(), command = useCommerceCommand(operator), original = useCommerceOriginalKey(invoice.tenantId, `payment:${invoice.id}`);
  const [form] = Form.useForm<{ externalReference: string; reason: string }>();
  const [confirm, setConfirm] = useState<{ externalReference: string; reason: string }>();
  const unsettled = invoice.payments.some(row => row.status !== "failed");
  const start = () => command.run(() => original.submit(async operationKey => {
    if (operator) { if (!confirm) throw new Error("commerce_manual_review_required"); await api.manual(invoice.id, { ...confirm, amount: invoice.quote.price, operationKey }); }
    else await api.stripe(invoice.id, operationKey);
  }), async result => { original.observed(result.operationKey); setConfirm(undefined); form.resetFields(); await refresh(); }, true);
  return <ListSection title={text("付款与原结果", "Payment and original result")}>
    <div className={styles.stack}>
      {command.error && <Alert type="warning" title={command.error} />}
      {original.saved && <Alert type="warning" title={text("保留上次付款原键，先核对结果。", "The previous payment key is retained. Check its result first.")}
        description={<ActionButton variant="secondary" label={text("按原键读取付款", "Read original payment")} disabled={command.busy}
          onAction={() => command.run(async () => { const operationKey = original.original(); const value = await api.originalPayment(operationKey);
            if (value.invoiceId !== invoice.id) throw new Error("commerce_original_invoice_mismatch"); return operationKey;
          }, async operationKey => { original.observed(operationKey); await refresh(); })} />} />}
      {original.storageUnavailable && <Alert type="error" title={text("无法保留原请求，暂不可发起付款。", "Cannot retain the original request. Payment submission is unavailable.")} />}
      {invoice.payments.length === 0 && <p className={styles.note}>{text("尚无付款记录。缺记录不证明外部付款从未发生。", "No payment record has been read. This does not prove an external payment never occurred.")}</p>}
      {invoice.payments.map(row => <div key={row.id} className={styles.stack}>
        <RecordFacts items={[
          { key: "id", label: text("付款编号", "Payment ID"), value: row.id, wide: true },
          { key: "method", label: text("渠道", "Method"), value: row.method === "manual" ? text("人工核款", "Manual confirmation") : "Stripe TEST" },
          { key: "amount", label: text("原金额", "Original amount"), value: commerceAmount(row.amount) },
          { key: "status", label: text("原结果", "Original result"), value: <CommerceStatus value={row.status} /> }
        ]} />
        <div className={styles.actions}>
          {row.method === "stripe_test" && ["pending", "unknown", "dispatching"].includes(row.status) && <ActionButton variant="secondary"
            label={text("查询原Stripe交易", "Query original Stripe payment")} disabled={command.busy}
            onAction={() => command.run(() => api.queryPayment(row.id), async () => { await refresh(); }, true)} />}
          {!operator && row.nextAction === "open_checkout" && commerceCheckoutUrl(row.checkoutUrl) && <Button type="primary"
            href={commerceCheckoutUrl(row.checkoutUrl)} target="_blank" rel="noopener noreferrer">{text("打开原测试付款页", "Open original test checkout")}</Button>}
          {!operator && row.nextAction === "dispatch_original" && <PaymentDispatch invoice={invoice} row={row} api={api} refresh={refresh} />}
        </div>
      </div>)}
      {invoice.status === "open" && !unsettled && <>
        {operator && <Form form={form} layout="vertical" disabled={command.busy || !!original.saved} onValuesChange={() => setConfirm(undefined)}
          onFinish={values => setConfirm(values)} className={styles.form}>
          <Form.Item name="externalReference" label={text("已核实的外部凭据编号", "Verified external reference")}
            rules={[{ required: true, pattern: /^[A-Za-z0-9._:/-]{8,191}$/u }]}><Input autoComplete="off" /></Form.Item>
          <Form.Item name="reason" label={text("核款依据", "Confirmation evidence")} rules={[{ required: true, whitespace: true, max: 512 }]}><Input.TextArea /></Form.Item>
          <ActionButton variant="secondary" label={text("复核人工核款", "Review manual confirmation")} disabled={command.busy || !!original.saved}
            onAction={async () => { setConfirm(await form.validateFields()); }} />
        </Form>}
        {(!operator || confirm) && <div className={styles.actions}><span>{commerceAmount(invoice.quote.price)}</span>
          <ConfirmAction tone="neutral" label={operator ? text("确认已收到原款项", "Confirm funds received") : text("发起Stripe测试付款", "Start Stripe test payment")}
            disabled={command.busy || !!original.saved || original.storageUnavailable} onConfirm={start} /></div>}
        <p className={styles.note}>{text("浏览器返回不确认付款。结果待核时只查询原交易，不能换键重付。", "Returning to this page does not confirm payment. Query the original transaction when its outcome is unknown.")}</p>
      </>}
    </div>
  </ListSection>;
}

function RefundOriginal({ tenantId, row, api, refresh }: { tenantId: string; row: CommerceRefundView; api: CommerceClient; refresh(): Promise<unknown> }) {
  const text = useCommerceText(), command = useCommerceCommand(true), [form] = Form.useForm<{ reference: string }>();
  const original = useCommerceOriginalKey(tenantId, `dispatch-refund:${row.id}`);
  const [reference, setReference] = useState<string>();
  const submit = (work: (id: string) => Promise<CommerceRefundView>) => command.run(() => original.submit(work, row.id),
    async result => { await refresh(); original.observed(result.operationKey); setReference(undefined); }, true);
  return <div className={styles.stack}>
    <RecordFacts items={[
      { key: "id", label: text("退款编号", "Refund ID"), value: row.id, wide: true },
      { key: "amount", label: text("原退款金额", "Original refund amount"), value: commerceAmount(row.amount) },
      { key: "state", label: text("原结果", "Original result"), value: <CommerceStatus value={row.status} /> }
    ]} />
    {command.error && <Alert type="warning" title={command.error} />}
    {original.saved && <ActionButton variant="secondary" label={text("读取原退款记录", "Read original refund record")} disabled={command.busy}
      onAction={() => command.run(async () => {
        const id = original.original(), value = await api.readRefund(id);
        if (value.status === "prepared") throw new Error("commerce_original_still_unconfirmed"); return id;
      }, async id => { await refresh(); original.observed(id); })} />}
    {row.nextAction === "query_original" && <ActionButton variant="secondary" label={text("查询原退款", "Query original refund")} disabled={command.busy}
      onAction={() => command.run(() => api.queryRefund(row.id), async () => { await refresh(); }, true)} />}
    {row.nextAction === "dispatch_original" && <ConfirmAction label={text("继续未派发退款", "Dispatch original refund")}
      disabled={command.busy || !!original.saved || original.storageUnavailable} onConfirm={() => submit(id => api.dispatchRefund(id))} />}
    {row.nextAction === "confirm_manual" && <>
      <Form form={form} layout="vertical" onValuesChange={() => setReference(undefined)} disabled={command.busy || !!original.saved} className={styles.form}>
        <Form.Item name="reference" label={text("已核实退款凭据编号", "Verified refund reference")} rules={[{ required: true, pattern: /^[A-Za-z0-9._:/-]{8,191}$/u }]}><Input autoComplete="off" /></Form.Item>
        <ActionButton variant="secondary" label={text("复核退款凭据", "Review refund evidence")}
          onAction={async () => setReference((await form.validateFields()).reference)} />
      </Form>
      {reference && <ConfirmAction label={text("确认原款项已退回", "Confirm funds returned")} disabled={command.busy || !!original.saved || original.storageUnavailable}
        onConfirm={() => submit(id => api.manualRefund(id, reference))} />}
    </>}
  </div>;
}

export function CommerceInvoiceRefunds({ invoice, api, operator, refresh }: { invoice: CommerceInvoiceView; api: CommerceClient; operator: boolean; refresh(): Promise<unknown> }) {
  const text = useCommerceText(), command = useCommerceCommand(operator), original = useCommerceOriginalKey(invoice.tenantId, `refund:${invoice.id}`);
  const [form] = Form.useForm<{ paymentId: string; amountMinor: string; reason: string }>();
  const [candidate, setCandidate] = useState<{ paymentId: string; amountMinor: string; reason: string }>();
  const payments = invoice.payments.filter(row => row.status === "succeeded");
  return <ListSection title={text("退款", "Refunds")}><div className={styles.stack}>
    <p className={styles.note}>{text("退款仅返款，不自动改变原权益。需要停止或调整权益时，另作明确套餐变更。", "A refund returns funds without changing entitlements. Use a separate explicit plan change when required.")}</p>
    {invoice.refunds.length === 0 && <p>{text("尚无原退款记录。", "No refund records.")}</p>}
    {invoice.refunds.map(row => operator ? <RefundOriginal key={row.id} tenantId={invoice.tenantId} row={row} api={api} refresh={refresh} />
      : <div key={row.id} className={styles.actions}><span>{row.id}</span><span>{commerceAmount(row.amount)}</span><CommerceStatus value={row.status} /></div>)}
    {operator && <>
      {command.error && <Alert type="warning" title={command.error} />}
      {original.saved && <Alert type="warning" title={text("退款请求待核，不要重复退回款项。", "The refund request is unconfirmed. Do not refund again.")}
        description={<ActionButton variant="secondary" label={text("按原键读取退款", "Read original refund")} disabled={command.busy}
          onAction={() => command.run(async () => { const key = original.original(), value = await api.originalRefund(key);
            if (!invoice.payments.some(row => row.id === value.paymentId)) throw new Error("commerce_original_refund_mismatch"); return key;
          }, async key => { original.observed(key); await refresh(); })} />} />}
      {payments.length > 0 && <Form form={form} layout="vertical" disabled={command.busy || !!original.saved || original.storageUnavailable}
        onValuesChange={() => setCandidate(undefined)} onFinish={values => setCandidate(values)} className={styles.form}>
        <div className={styles.grid}>
          <Form.Item name="paymentId" label={text("原已确认付款", "Original confirmed payment")} rules={[{ required: true }]}>
            <Select options={payments.map(row => ({ value: row.id, label: `${row.id} · ${commerceAmount(row.amount)}` }))} /></Form.Item>
          <Form.Item name="amountMinor" label={text("退款金额（USD分）", "Refund amount (USD cents)")}
            rules={[{ required: true, pattern: /^[1-9][0-9]{0,7}$/u }]}><Input inputMode="numeric" /></Form.Item>
        </div>
        <Form.Item name="reason" label={text("退款原因", "Refund reason")} rules={[{ required: true, whitespace: true, max: 512 }]}><Input.TextArea /></Form.Item>
        <ActionButton variant="secondary" label={text("复核退款申请", "Review refund request")} disabled={command.busy || !!original.saved || original.storageUnavailable}
          onAction={async () => setCandidate(await form.validateFields())} />
      </Form>}
      {candidate && <div className={styles.actions}><span>{commerceAmount({ currency: "USD", minorUnit: 2, amountMinor: candidate.amountMinor })}</span>
        <ConfirmAction label={text("确认发起退款", "Confirm refund request")} disabled={command.busy || !!original.saved || original.storageUnavailable}
          onConfirm={() => command.run(() => original.submit(operationKey => api.refund({ operationKey, paymentId: candidate.paymentId,
            amount: { currency: "USD", minorUnit: 2, amountMinor: candidate.amountMinor }, reason: candidate.reason })), async result => {
            original.observed(result.operationKey); setCandidate(undefined); form.resetFields(); await refresh();
          }, true)} /></div>}
    </>}
  </div></ListSection>;
}

export function CommerceInvoiceResolution({ invoice, preview, api, refresh }: { invoice: CommerceInvoiceView;
  preview?: CommerceChangePreview; api: CommerceClient; refresh(): Promise<unknown> }) {
  const text = useCommerceText(), command = useCommerceCommand(true), original = useCommerceOriginalKey(invoice.tenantId, `resolution:${invoice.id}`);
  const [reason, setReason] = useState("");
  const invoke = (kind: "apply" | "close_refunded") => command.run(() => original.submit(operationKey => api.resolve(invoice.id, {
    kind, operationKey, reason, ...(kind === "apply" ? { preview } : {})
  })), async result => { original.observed(result.operationKey); await refresh(); }, true);
  if (invoice.status !== "paid_pending_review") return null;
  return <ListSection title={text("处理已到账待核款项", "Resolve paid invoice")}><div className={styles.stack}>
    <Alert type="warning" title={text("原付款已发生，原办理依据需要核对。", "Payment occurred, but its application requires review.")}
      description={text("重新应用须使用当前精确预览且金额等于原净到账。关闭须先全退。", "Reapplication requires a current exact preview matching net confirmed funds. Closing requires a full refund.")} />
    {command.error && <Alert type="warning" title={command.error} />}
    {original.saved && <ActionButton variant="secondary" label={text("核对原处理结果", "Check original resolution")} disabled={command.busy}
      onAction={() => command.run(async () => { const key = original.original(), result = await api.invoice(invoice.id);
        if (!result.resolution) throw new Error("commerce_resolution_unobserved"); return key;
      }, async key => { original.observed(key); await refresh(); })} />}
    <label>{text("处理依据", "Resolution evidence")}<Input.TextArea value={reason} maxLength={512} onChange={e => setReason(e.target.value)} /></label>
    <div className={styles.actions}>
      <ConfirmAction tone="neutral" label={text("按新预览应用原到账", "Apply original funds to new preview")}
        disabled={command.busy || !!original.saved || original.storageUnavailable || !reason.trim() || !preview}
        onConfirm={() => invoke("apply")} />
      <ConfirmAction label={text("确认已全退并关闭", "Close after full refund")}
        disabled={command.busy || !!original.saved || original.storageUnavailable || !reason.trim()}
        onConfirm={() => invoke("close_refunded")} />
    </div>
  </div></ListSection>;
}
