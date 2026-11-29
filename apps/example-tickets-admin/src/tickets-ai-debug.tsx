/** 原工单请求的纯校验/只读事实调试。输入只留当前页面；不保存正文、不创建任务或执行动作。
 * 当前宿主的请求和身份围栏由父级提供，事实不能作为后续批准/执行的客户端证明。
 */
import { useEffect, useId, useRef, useState } from "react";
import { TICKETS_START_TOOL, validateTicketsAiInput, type TicketsAiTaskResponses } from "@rental-os/example-tickets-core/ai-http";
import { TICKETS_CORE_VERSION } from "@rental-os/example-tickets-core";
import { useLocale } from "@rental-os/platform-admin/locale";
import { ActionButton, Alert, Button, CopyButton, Input } from "@rental-os/platform-admin/ui";
import styles from "./tickets-ai-debug.module.css";

type Validation = ReturnType<typeof validateTicketsAiInput>;
type Facts = TicketsAiTaskResponses["readFacts"];
export function TicketsAiDebug({ ticketId, ticketRevision, subject, tenant, disabled, readFacts }: {
  ticketId: string; ticketRevision: number; subject: string; tenant: string; disabled: boolean;
  readFacts(value: unknown): Promise<Facts>;
}) {
  const { locale } = useLocale(), en = locale === "en-US", text = (zh: string, english: string) => en ? english : zh;
  const inputId = useId(), helpId = useId(), sequence = useRef(0), inFlight = useRef(false);
  const initial = () => JSON.stringify({ ticketId, expectedRevision: ticketRevision, operationId: crypto.randomUUID() }, null, 2);
  const [input, setInput] = useState(initial), [validation, setValidation] = useState<Validation>();
  const [syntax, setSyntax] = useState(false), [facts, setFacts] = useState<Facts>(), [busy, setBusy] = useState(false), [failed, setFailed] = useState(false);
  useEffect(() => () => { sequence.current++; }, []);
  const parse = () => {
    setFacts(undefined); setFailed(false);
    let value: unknown;
    try { value = JSON.parse(input); setSyntax(false); }
    catch { setSyntax(true); setValidation(undefined); return { valid: false as const }; }
    const result = validateTicketsAiInput(value); setValidation(result);
    return { valid: result.valid, value };
  };
  const read = async () => {
    const parsed = parse();
    if (!parsed.valid || disabled || inFlight.current) throw new Error(text("请先修正输入或核对当前权限", "Correct the input and check current access first"));
    const generation = sequence.current; inFlight.current = true; setBusy(true);
    try {
      const result = await readFacts(parsed.value);
      if (generation !== sequence.current) return;
      if (result.original.command.ticketId !== ticketId || result.original.principal.subjectId !== subject || result.original.principal.tenantId !== tenant)
        throw new Error("原事实不属于当前工单和身份");
      setFacts(result);
    } catch (error) { if (generation === sequence.current) setFailed(true); throw error; }
    finally { inFlight.current = false; if (generation === sequence.current) setBusy(false); }
  };
  const errors = {
    required: "A required field is missing. Use the original request schema.", type: "The field type does not match the request schema.",
    unknown_field: "Remove undeclared fields. Do not send identity or approval evidence.", range: "Check the field's length and numeric limits.",
    format: "Use the format declared by the original schema.", choice: "Use a value declared by this schema version.",
    constraint: "Review the schema's version and related-field constraints."
  };
  return <details className={styles.panel} data-tickets-ai-debug="input">
    <summary>{text("工具接入调试", "Tool integration debugging")}</summary>
    <div className={styles.stack}>
      <p><code>{TICKETS_START_TOOL.code}</code> · v{TICKETS_START_TOOL.version} · Core {TICKETS_CORE_VERSION}</p>
      <p>{text("当前宿主", "Current host")}：{window.location.origin} · {text("租户", "Tenant")} {tenant} · {text("成员", "Member")} {subject}</p>
      <p id={helpId}>{text("校验只检查输入。读取事实会访问当前宿主的业务数据，不保存输入、不扣模型费、不批准或执行。准备、批准与执行仍使用下方独立操作和原任务额度。",
        "Validation only checks input. Reading facts accesses this host's business data, without saving input, charging a model, approving or executing. Preparation, approval and execution use the separate actions below and the original task allowance.")}</p>
      <label htmlFor={inputId}>{text("工具输入 JSON", "Tool input JSON")}</label>
      <Input.TextArea id={inputId} aria-describedby={helpId} value={input} rows={5} maxLength={8192} disabled={busy || disabled}
        onChange={event => { sequence.current++; setInput(event.target.value); setValidation(undefined); setFacts(undefined); setSyntax(false); setFailed(false); }} />
      <div className={styles.actions}>
        <Button disabled={busy || disabled} onClick={parse}>{text("仅校验输入", "Validate input only")}</Button>
        <ActionButton intent="review" disabled={busy || disabled} label={text("只读当前事实", "Read current facts")} onAction={read} />
        <Button disabled={busy || disabled} onClick={() => { sequence.current++; setInput(initial()); setValidation(undefined); setFacts(undefined); setSyntax(false); setFailed(false); }}>
          {text("使用当前工单输入", "Use current ticket input")}</Button>
      </div>
      {syntax && <Alert type="error" title={text("输入不是有效 JSON", "Input is not valid JSON")}
        description={text("核对括号、逗号与双引号。原输入未发送。", "Check brackets, commas and double quotes. No input was sent.")} />}
      {validation && <div aria-live="polite">
        {validation.valid ? <p>{text("输入校验通过；尚未读取事实或取得执行权。", "Input is valid. No facts were read or execution granted.")}</p>
          : <><ul>{validation.issues.map((issue, index) => <li key={index}><code>{issue.field || "$"}</code>：{en ? errors[issue.code] : `${issue.reason}。${issue.repair}`}<br />
            <span className={styles.meta}>{issue.module} · {issue.file} · {issue.symbol}</span></li>)}</ul>
            <CopyButton value={JSON.stringify(validation)} label={text("复制脱敏错误", "Copy redacted errors")} /></>}
      </div>}
      {failed && <Alert type="warning" title={text("未取得当前事实", "Current facts are unavailable")}
        description={text("核对工单编号、版本、受派成员和当前权限。此操作没有创建任务或执行工单。", "Check the ticket, revision, assignee and current access. This action did not create a task or execute the ticket.")} />}
      {facts && <section aria-label={text("当前受权事实", "Current authorized facts")} className={styles.stack}>
        <p><strong>{facts.original.fact.subject}</strong> · {text("版本", "Revision")} {facts.original.fact.revision}</p>
        <p>{facts.original.fact.description || text("未填写说明", "No description")}</p>
        <p>{text("工单分类", "Ticket category")}：{facts.original.fact.category === "support" ? text("使用支持", "Support")
          : facts.original.fact.category === "maintenance" ? text("维护检修", "Maintenance") : text("未分类", "Unclassified")}</p>
        <p>{text("事实来源", "Fact source")}：example-tickets.ticket · <code>{facts.original.fact.id}</code></p>
        <p>{text("受派成员", "Assignee")}：{facts.original.fact.assigneeId ?? text("未分派", "Unassigned")} · {new Date(facts.observedAt).toLocaleString(locale)}</p>
        <p className={styles.meta}>{text("这次只读结果不占用操作键。正式准备会重新核对事实，不能将此页面结果充当批准。", "This read did not claim an operation key. Preparation rechecks the facts; this page is not approval evidence.")}</p>
      </section>}
    </div>
  </details>;
}
