/** 有界声明式条件编辑；仅展示当前已发布且可查询的字段，不接受表达式或任意URL。 */
import type { BusinessField, BusinessFilter } from "@rental-os/core-contracts/business-components";
import { Button, Input, Select } from "../components/ui";
import { Space } from "antd";
import { BusinessValueInput } from "./BusinessFields";

export function BusinessQueryEditor({ fields, value, onChange, depth = 0 }: {
  fields: BusinessField[]; value?: BusinessFilter; onChange: (value: BusinessFilter | undefined) => void; depth?: number;
}) {
  const available = fields.filter(field => field.queryable);
  const blank = (): BusinessFilter | undefined => available[0] ? { field: available[0].id, op: "eq", value: null } : undefined;
  if (!value) return <Button disabled={!available.length} onClick={() => { const term = blank(); if (term) onChange({ and: [term] }); }}>添加筛选</Button>;
  if ("and" in value || "or" in value) {
    const mode = "and" in value ? "and" : "or", items = "and" in value ? value.and : value.or;
    const set = (next: BusinessFilter[]) => onChange(next.length ? { [mode]: next } as BusinessFilter : undefined);
    return <Space direction="vertical"><Select aria-label="筛选组合方式" value={mode} options={[{ value: "and", label: "全部条件满足" }, { value: "or", label: "任一条件满足" }]}
      onChange={next => onChange({ [next]: items } as BusinessFilter)} />
      {items.map((item, index) => <BusinessQueryEditor key={index} fields={fields} value={item} depth={depth + 1}
        onChange={next => set(items.flatMap((current, at) => at === index ? next ? [next] : [] : [current]))} />)}
      <Space><Button disabled={items.length >= 8} onClick={() => { const term = blank(); if (term) set([...items, term]); }}>添加条件</Button>
        <Button disabled={depth >= 2 || items.length >= 8} onClick={() => { const term = blank(); if (term) set([...items, { and: [term] }]); }}>添加条件组</Button>
        <Button onClick={() => onChange(undefined)}>移除条件组</Button></Space></Space>;
  }
  const field = available.find(field => field.id === value.field);
  const operations = [{ value: "eq", label: "等于" }, { value: "ne", label: "不等于" }, { value: "empty", label: "为空" },
    ...(field?.type === "text" ? [{ value: "contains", label: "包含" }] : []),
    ...(["number", "date"].includes(field?.type ?? "") ? [{ value: "gt", label: "大于" }, { value: "lt", label: "小于" }] : [])];
  return <Space wrap><Select aria-label="筛选字段" value={value.field} options={available.map(field => ({ value: field.id, label: field.label }))}
    onChange={next => onChange({ field: next, op: "eq", value: null })} />
    <Select aria-label="筛选方式" value={value.op} options={operations} onChange={next => onChange({ ...value, op: next, value: next === "empty" ? undefined : null })} />
    {field && value.op !== "empty" && <BusinessValueInput field={{ ...field, required: false }} value={Array.isArray(value.value) ? undefined : value.value}
      onChange={next => onChange({ ...value, value: next })} />}
    {!field && <Input disabled value="字段已不可用，请重新选择" />}
    <Button onClick={() => onChange(undefined)}>移除条件</Button></Space>;
}
