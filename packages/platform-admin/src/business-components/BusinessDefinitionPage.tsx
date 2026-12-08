/** 版本化扩展字段编辑器；先预览影响，显式确认同一摘要，类型变化不能隐式改写历史值。 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { BusinessDescriptor, BusinessField, BusinessRecord, BusinessValues } from "@rental-os/core-contracts/business-components";
import { BusinessValueInput } from "./BusinessFields";
import { CorePage, useCorePageHost } from "../core";
import { ActionButton, Alert, Button, Input, ListSection, Select, Switch, Table } from "../components/ui";
import { Space } from "antd";
import { useBusinessRequest } from "./client";
import type { BusinessPageRoutes } from "./BusinessListPage";

export function BusinessDefinitionPage({ objectType, routes }: { objectType: string; routes: BusinessPageRoutes }) {
  const host = useCorePageHost(), { call, queryKey } = useBusinessRequest(objectType), [fields, setFields] = useState<BusinessField[]>();
  const [revision, setRevision] = useState(0), [plan, setPlan] = useState<{ digest: string; affected: number; errors: Array<{ objectId: string; fields: string[] }> }>();
  const [history, setHistory] = useState<Array<{ revision: number; updatedAt: string }>>(), [error, setError] = useState<unknown>();
  const [migration, setMigration] = useState<Array<{ objectId: string; expectedRevision: number; values: BusinessValues }>>([]);
  const description = useQuery({ queryKey: [...queryKey, "describe"], queryFn: ({ signal }) => call<BusinessDescriptor>("describe", {}, signal) });
  const descriptor = description.data;
  const current = fields ?? descriptor?.configuredFields ?? [];
  const change = (next: BusinessField[]) => { if (!fields) setRevision(descriptor?.definitionRevision ?? 0); setFields(next); setPlan(undefined); };
  const request = () => ({ expectedRevision: fields ? revision : descriptor!.definitionRevision, definition: { fields: current }, migration });
  return <CorePage actions={[{ id: "back", kind: "navigate", label: "返回列表", to: { coreId: host.page.coreId, pageId: routes.list } }]}>
    {Boolean(error || description.error) && <Alert type="error" title={error instanceof Error ? error.message : "定义读取失败"} />}
    <ListSection title="扩展字段">
      <p>字段标识保持不变；改名不改变引用，停用保留历史。结构变更先预览现有资料影响。</p>
      {current.map((field, index) => { const update = (patch: Partial<BusinessField>) => change(current.map((item, at) => at === index ? { ...item, ...patch } : item));
        return <ListSection key={field.id} title={field.id}>
          <Space wrap><Input aria-label={`${field.id}显示名称`} value={field.label} maxLength={80} onChange={event => update({ label: event.target.value })} />
            <Select aria-label={`${field.id}字段类型`} value={field.type} options={Object.entries({ text: "文本", number: "数字", date: "日期", boolean: "是／否", enum: "选项" }).map(([value, label]) => ({ value, label }))}
              onChange={type => update({ type, options: type === "enum" ? [{ value: "first", label: "选项一" }] : undefined })} />
            <Select aria-label={`${field.id}表单分组`} value={field.group} options={descriptor?.groups.map(group => ({ value: group.id, label: group.label }))}
              onChange={group => update({ group })} />
            <Select aria-label={`${field.id}权限方案`} value={descriptor?.extensionProfiles.find(profile => JSON.stringify(profile.permissions) === JSON.stringify(field.permissions))?.id}
              options={descriptor?.extensionProfiles.map(profile => ({ value: profile.id, label: profile.label }))}
              onChange={id => { const profile = descriptor?.extensionProfiles.find(profile => profile.id === id); if (profile) update({ permissions: profile.permissions }); }} />
            <label>必填 <Switch checked={field.required} onChange={required => update({ required })} /></label>
            <label>启用 <Switch checked={field.active} onChange={active => update({ active })} /></label>
          </Space>
          {field.type === "enum" && <Input.TextArea aria-label={`${field.id}枚举选项`} value={field.options?.map(option => `${option.value}=${option.label}`).join("\n")}
            onChange={event => update({ options: event.target.value.split("\n").map(line => { const [value, ...label] = line.split("="); return { value, label: label.join("=") }; }) })} />}
        </ListSection>;
      })}
      <Space wrap><Button disabled={!descriptor || current.length >= 32} onClick={() => { if (!descriptor) return;
        change([...current, { id: `x_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`, label: "新字段", type: "text", required: false,
          active: true, editable: true, maxLength: 1000, group: descriptor.groups[0].id, queryable: true, sortable: true,
          permissions: descriptor.extensionProfiles[0].permissions }]); }}>新增扩展字段</Button>
        <ActionButton label="预览影响" intent="review" disabled={!descriptor} onAction={async () => { try { setPlan(await call("preview-definition", request())); } catch (e) { setError(e); throw e; } }} />
        {plan && <ActionButton label="确认保存新版本" intent="confirm" disabled={Boolean(plan.errors.length)} onAction={async () => {
          await call("save-definition", { ...request(), digest: plan.digest }); setFields(undefined); setPlan(undefined); setMigration([]); await description.refetch();
        }} />}
        <ActionButton label="查看定义历史" intent="review" onAction={async () => setHistory(await call("history", { kind: "definition", id: "current" }))} />
      </Space>
      {plan && <Alert type={plan.errors.length ? "warning" : "info"} title={`影响 ${plan.affected} 个对象`}
        description={plan.errors.length ? `${plan.errors.length} 个对象的历史值不兼容；需要显式迁移值后重新预览。` : "确认后追加新版本，旧版本继续保留。"} />}
      {Boolean(plan?.errors.length) && <ActionButton label="读取不兼容对象并填写迁移值" onAction={async () => {
        const targets = await Promise.all(plan!.errors.map(async item => {
          const record = await call<BusinessRecord>("get", { id: item.objectId });
          return { objectId: record.id, expectedRevision: record.extensionRevision,
            values: Object.fromEntries(item.fields.map(id => [id, record.values[id] ?? null])) };
        })); setMigration(targets);
      }} />}
      {migration.map((row, at) => <ListSection key={row.objectId} title={`迁移对象 ${row.objectId}`}>
        {Object.keys(row.values).map(id => { const field = current.find(field => field.id === id); return field && <label key={id}>{field.label}
          <BusinessValueInput field={field} value={row.values[id]} onChange={value => {
            setMigration(migration.map((item, index) => index === at ? { ...item, values: { ...item.values, [id]: value } } : item)); setPlan(undefined);
          }} /></label>; })}
      </ListSection>)}
      {history && <Table rowKey="revision" dataSource={history} pagination={false} columns={[{ title: "版本", dataIndex: "revision" }, { title: "保存时间", dataIndex: "updatedAt" }]} />}
    </ListSection>
  </CorePage>;
}
