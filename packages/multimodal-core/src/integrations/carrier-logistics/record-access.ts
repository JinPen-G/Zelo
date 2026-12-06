/** 交换对象名只映射已有运输schema；逐对象复用合同/委托和轨迹保管规则。 */
import { serviceClock } from "@rental-os/platform-server/service-identities";
import type { CarrierContext } from "../carriers/ports";
import type { CarrierSourceNative } from "../carrier-sources/ports";
import type { LogisticsAuthority, LogisticsFacts } from "./authority";
import type { LogisticsKind } from "./contracts";
import { originalRecordIn, SourceRecord } from "./records";
import { trackingSourcesIn } from "./tracking";
export function transportFamily(type: string, project = false): { family: SourceRecord["family"]; kind: string } | undefined {
  const kind = type.split(".").at(-1)!;
  if (kind === "project_plan" || kind === "project-plan") return { family: "project_plans", kind: "plan" };
  if (kind === "waybill") return { family: "waybills", kind };
  if (["handover", "stay", "task"].includes(kind)) return { family: "handovers", kind };
  if (["binding", "tracking"].includes(kind)) return { family: "containers", kind };
  if (["plan", "commission", "position", "movement"].includes(kind)) return { family: project && kind !== "commission" ? "project_plans" : "plans", kind };
  return undefined;
}
export async function currentTransportRecord<Native extends CarrierSourceNative>(facts: LogisticsFacts<Native>, original: SourceRecord) {
  const source = facts.source, kind = original.record.kind, id = original.record.value.id, family = original.family;
  const value = family === "project_plans" ? await source.plans.projects.get(kind as "plan", id) : family === "plans" ? await source.plans.get(kind as "plan", id)
    : family === "waybills" ? await source.waybills.get(kind as "waybill", id) : family === "handovers" ? await source.handovers.get(kind as "handover", id) : await source.containers.get(kind as "binding", id);
  return value ? originalRecordIn(source, family, kind, id, value.revision) : undefined;
}
export async function exchangeRecordAllowed<Native extends CarrierSourceNative>(context: CarrierContext<Native>, authority: LogisticsAuthority<Native>, facts: LogisticsFacts<Native>, userId: string, record: SourceRecord) {
  await authority.memberIn(context, facts.scope.enterpriseId, userId, record.record.kind as LogisticsKind);
  if (record.family !== "containers" || record.record.kind !== "tracking") return authority.recordAllowedIn(facts, record);
  const result = await trackingSourcesIn(context, facts, authority, { anchor: facts.anchor, kind: "tracking", mode: "history", id: record.record.value.id,
    limit: 99, cutoffAt: (await serviceClock(context.native)).toISOString() });
  return result.complete && result.records.some(value => value.record.value.id === record.record.value.id && value.record.value.revision === record.record.value.revision);
}
