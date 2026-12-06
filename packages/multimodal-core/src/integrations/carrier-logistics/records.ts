/** 读取原领域schema与准确版本，不引入运输计算或状态更新。 */
import { z } from "zod";
import { requestFingerprint } from "@rental-os/platform-contracts/request-fingerprint";
import { PlanRecordSchema } from "../../transport-plans/contracts";
import { ProjectPlanRecordSchema } from "../../transport-plans/project-contracts";
import { WaybillRecordSchema } from "../../waybills/contracts";
import { HandoverRecordSchema } from "../../handovers/contracts";
import { ContainerRecordSchema } from "../../handovers/containers/contracts";
import { fail } from "../carriers/rules";
import type { LogisticsRepositories } from "./ports";
export const SourceRecord = z.discriminatedUnion("family", [
  z.object({ family: z.literal("plans"), record: PlanRecordSchema }), z.object({ family: z.literal("project_plans"), record: ProjectPlanRecordSchema }),
  z.object({ family: z.literal("waybills"), record: WaybillRecordSchema }), z.object({ family: z.literal("handovers"), record: HandoverRecordSchema }),
  z.object({ family: z.literal("containers"), record: ContainerRecordSchema })]);
export type SourceRecord = z.infer<typeof SourceRecord>;
export async function originalRecordIn<Native>(source: LogisticsRepositories<Native>, family: SourceRecord["family"], kind: string, id: string, revision: number): Promise<SourceRecord | undefined> {
  // 原枚举parse先于仓储调用；不会将外部kind用于表名或SQL。
  const schemas = { plans: PlanRecordSchema, project_plans: ProjectPlanRecordSchema, waybills: WaybillRecordSchema, handovers: HandoverRecordSchema, containers: ContainerRecordSchema };
  const option = schemas[family].options.find(value => value.shape.kind.value === kind);
  if (!option) return undefined;
  let value: unknown;
  if (family === "plans") value = await source.plans.version(kind as "plan", id, revision);
  else if (family === "project_plans") value = await source.plans.projects.version(kind as "plan", id, revision);
  else if (family === "waybills") value = await source.waybills.version(kind as "waybill", id, revision);
  else if (family === "handovers") value = await source.handovers.version(kind as "handover", id, revision);
  else value = await source.containers.version(kind as "binding", id, revision);
  if (!value) return undefined;
  const record = SourceRecord.parse({ family, record: { kind, value } }), saved = record.record.value;
  if (saved.tenantId !== source.tenantId || saved.id !== id || saved.revision !== revision) return fail("state_conflict", "原版本租户、对象或修订与请求不符");
  return record;
}
export async function assertOriginalRecordIn<Native>(source: LogisticsRepositories<Native>, record: SourceRecord) {
  const value = record.record.value, original = await originalRecordIn(source, record.family, record.record.kind, value.id, value.revision);
  if (!original || requestFingerprint(original) !== requestFingerprint(record)) fail("state_conflict", "来源记录与原仓储准确版本不符");
}
