/** 静态字段的标量编辑；空数字不转成0，空值/布尔/枚举保留正式类型。 */
import type { CoreEventField, CoreEventValue } from "@rental-os/core-contracts/events";
import { Button, Input, Select } from "../../components/ui";
import { useAutomationText } from "./labels";
import styles from "./Automation.module.css";

export function AutomationValueInput({ field, multiple = false, value, onChange }: {
  field?: CoreEventField; multiple?: boolean; value?: unknown; onChange?(value: unknown): void;
}) {
  const text = useAutomationText();
  if (!field) return <Input disabled placeholder={text("先选择字段", "Select a field first")} />;
  if (multiple) {
    const values: unknown[] = Array.isArray(value) ? value : value === undefined ? [] : [value];
    return <div className={styles.stack}>{values.map((item, index) => <div className={styles.line} key={index}>
      <AutomationValueInput field={field} value={item} onChange={next => onChange?.(values.map((old, at) => at === index ? next : old))} />
      <Button onClick={() => onChange?.(values.filter((_, at) => at !== index))}>{text("移除", "Remove")}</Button>
    </div>)}<Button disabled={values.length >= 20} onClick={() => onChange?.([...values, undefined])}>{text("添加候选值", "Add a value")}</Button></div>;
  }
  const choices = field.choices ?? (field.type === "boolean" ? [true, false, ...(field.nullable ? [null] : [])] : undefined);
  if (choices) return <Select value={value === undefined ? undefined : JSON.stringify(value)} allowClear
    onChange={key => onChange?.(key === undefined ? undefined : choices.find(item => JSON.stringify(item) === key))}
    options={choices.map(item => ({ value: JSON.stringify(item), label: item === null ? text("空值", "Null")
      : item === true ? text("是", "Yes") : item === false ? text("否", "No") : String(item) }))} />;
  const control = <Input type={field.type === "number" ? "number" : "text"} maxLength={field.maxLength ?? 2000}
    value={value === undefined || value === null ? "" : String(value)} disabled={value === null}
    onChange={event => { const raw = event.target.value; onChange?.(field.type === "number" ? raw === "" ? undefined : Number(raw) : raw); }} />;
  return field.nullable ? <div className={styles.line}><Select value={value === null ? "null" : "value"}
    options={[{ value: "value", label: text("填写值", "Value") }, { value: "null", label: text("空值", "Null") }]}
    onChange={choice => onChange?.(choice === "null" ? null : undefined)} />{control}</div> : control;
}
