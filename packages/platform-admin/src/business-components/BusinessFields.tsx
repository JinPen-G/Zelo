/** 分组/条件表单消费服务端投影及同源字段校验；原Form持有草稿，Core仍独立验证提交。 */
import dayjs from "dayjs";
import type { AriaAttributes } from "react";
import { InputNumber, type FormInstance } from "antd";
import { BusinessValuesSchema, validateBusinessValue, visibleBusinessField,
  type BusinessDescriptor, type BusinessField, type BusinessScalar, type BusinessValues } from "@rental-os/core-contracts/business-components";
import { DatePicker, Form, Input, ListSection, Select, Switch } from "../components/ui";

type FieldAccessibility = Pick<AriaAttributes, "aria-describedby" | "aria-invalid" | "aria-label"> & { id?: string };
function DateField({ value, onChange, disabled, ...accessibility }: FieldAccessibility & { value?: string | null; onChange?: (value: string | null) => void; disabled?: boolean }) {
  return <DatePicker {...accessibility} value={value ? dayjs(value) : null} disabled={disabled} onChange={value => onChange?.(value ? value.format("YYYY-MM-DD") : null)} />;
}
export function BusinessValueInput({ field, value, onChange, disabled, ...accessibility }: FieldAccessibility & {
  field: BusinessField; value?: BusinessScalar; onChange?: (value: BusinessScalar) => void; disabled?: boolean;
}) {
  const control = { "aria-label": field.label, ...accessibility };
  if (field.type === "boolean") return <Switch {...control} checked={value === true} disabled={disabled} onChange={checked => onChange?.(checked)} />;
  if (field.type === "number") return <InputNumber {...control} value={typeof value === "number" ? value : null} min={field.min} max={field.max}
    disabled={disabled} onChange={next => onChange?.(next === null ? null : Number(next))} />;
  if (field.type === "date") return <DateField {...control} value={typeof value === "string" ? value : null} disabled={disabled} onChange={onChange} />;
  if (field.type === "enum") return <Select {...control} value={typeof value === "string" ? value : undefined} disabled={disabled} allowClear={!field.required}
    options={field.options} onChange={next => onChange?.(next ?? null)} />;
  return <Input {...control} value={typeof value === "string" ? value : ""} maxLength={field.maxLength ?? 4000} disabled={disabled} onChange={event => onChange?.(event.target.value)} />;
}
export function editableBusinessValues(descriptor: BusinessDescriptor, values: BusinessValues): BusinessValues {
  return BusinessValuesSchema.parse(Object.fromEntries(descriptor.fields.filter(field => descriptor.writableFields.includes(field.id)
    && visibleBusinessField(field, values)).flatMap(field => values[field.id] === undefined ? [] : [[field.id, values[field.id]]])));
}
export function BusinessFields({ descriptor, form, disabled = false }: {
  descriptor: BusinessDescriptor; form: FormInstance<BusinessValues>; disabled?: boolean;
}) {
  const values = Form.useWatch([], form) ?? form.getFieldsValue(true);
  return <>{descriptor.groups.map(group => {
    const fields = descriptor.fields.filter(field => field.group === group.id && descriptor.writableFields.includes(field.id) && visibleBusinessField(field, values));
    if (!fields.length) return null;
    return <ListSection title={group.label} key={group.id}>{fields.map(field => <Form.Item key={field.id} name={field.id} label={field.label}
      rules={[{ validator: async (_rule, value: BusinessScalar | undefined) => { const error = validateBusinessValue(field, value); if (error) throw new Error(error); } }]}
      required={field.required}><BusinessValueInput field={field} disabled={disabled} /></Form.Item>)}</ListSection>;
  })}</>;
}
export function businessValueLabel(field: BusinessField, value: BusinessScalar | undefined): string {
  if (value === undefined || value === null || value === "") return "—";
  return field.type === "enum" ? field.options?.find(option => option.value === value)?.label ?? String(value)
    : field.type === "boolean" ? value ? "是" : "否" : String(value);
}
