/** 车机与配件价格使用整数分。案件保留选用时的品名，即使目录随后改名、停售或下架。 */
import { z } from "zod";
import { ExpectedSchema, OperationIdSchema, PageQuerySchema, RevisionSchema } from "./contracts";
import { assertRevision, FleetIntakeError, nextRevision, normalizeKey } from "./errors";

export const EquipmentIdSchema = z.string().uuid();
const EquipmentKindSchema = z.enum(["device", "accessory"]);
const EquipmentStatusSchema = z.enum(["銷售中", "暫停", "下架"]);
const cents = z.number().int().safe().nonnegative().refine(value => value % 100 === 0);
export const EquipmentInputSchema = z.object({
  kind: EquipmentKindSchema,
  code: z.string().trim().min(1).max(60),
  name: z.string().trim().min(1).max(120),
  costCents: cents,
  priceCents: cents,
  status: EquipmentStatusSchema
}).strict();
export const EquipmentRecordSchema = EquipmentInputSchema.extend({
  id: EquipmentIdSchema,
  revision: RevisionSchema,
  statusHistory: z.array(z.object({ status: EquipmentStatusSchema, time: z.string().datetime() }).strict()).min(1)
}).strict();
export const SaveEquipmentSchema = z.object({
  operationId: OperationIdSchema,
  id: EquipmentIdSchema.nullable(),
  expected: ExpectedSchema,
  record: EquipmentInputSchema
}).strict();
export const EquipmentQuerySchema = PageQuerySchema.extend({ kind: EquipmentKindSchema.optional() }).strict();
export type EquipmentRecord = z.infer<typeof EquipmentRecordSchema>;
export type EquipmentQuery = z.infer<typeof EquipmentQuerySchema>;
type EquipmentSelection = { id: string; name: string; code?: string };
type SavedSelection = { deviceItem?: EquipmentSelection; accessoryItems?: EquipmentSelection[]; deviceModel?: string; accessories?: string };
const SelectionIdSchema = z.union([EquipmentIdSchema, z.literal("legacy")]);
export const EquipmentSelectionSchema = z.object({
  deviceSelection: SelectionIdSchema,
  accessorySelections: z.array(SelectionIdSchema).max(100)
}).strict().refine(input => new Set(input.accessorySelections).size === input.accessorySelections.length, "請選擇不同的配件品項。");

export function equipmentCodeKey(code: string): string {
  const key = normalizeKey(code);
  if (!key || key.length > 320) throw new FleetIntakeError("invalid", "請填寫有效的料號。");
  return key;
}

export function saveEquipmentRecord(input: unknown, id: string, previous: EquipmentRecord | null, expected: number | null, at: string): EquipmentRecord {
  const parsed = EquipmentInputSchema.parse(input);
  assertRevision(previous?.revision ?? null, expected);
  if (previous && (previous.id !== id || previous.kind !== parsed.kind))
    throw new FleetIntakeError("invalid", "品項類別不可變更。");
  equipmentCodeKey(parsed.code);
  const statusHistory = [...(previous?.statusHistory ?? [])];
  if (previous?.status !== parsed.status) statusHistory.push({ status: parsed.status, time: at });
  return EquipmentRecordSchema.parse({ ...parsed, id, statusHistory, revision: nextRevision(previous?.revision ?? null) });
}

export async function resolveEquipmentSelection(
  input: z.infer<typeof EquipmentSelectionSchema>,
  previous: SavedSelection,
  read: (id: string) => Promise<EquipmentRecord | null>
) {
  const savedDevice = previous.deviceItem ?? (previous.deviceModel ? { id: "legacy", name: previous.deviceModel } : undefined);
  const savedAccessories = previous.accessoryItems ?? (previous.accessories ? [{ id: "legacy", name: previous.accessories }] : []);
  async function select(kind: EquipmentRecord["kind"], id: string, saved: EquipmentSelection[]) {
    const existing = saved.find(item => item.id === id);
    if (existing) return { ...existing };
    const item = id === "legacy" ? null : await read(id);
    if (!item || item.id !== id || item.kind !== kind || item.status !== "銷售中")
      throw new FleetIntakeError("invalid", "所選車機或配件已無法選用，請重新選擇銷售中的品項。");
    return { id: item.id, code: item.code, name: item.name };
  }
  const deviceItem = await select("device", input.deviceSelection, savedDevice ? [savedDevice] : []);
  const accessoryItems = [];
  for (const id of input.accessorySelections) accessoryItems.push(await select("accessory", id, savedAccessories));
  return { deviceItem, deviceModel: deviceItem.name, accessoryItems, accessories: accessoryItems.map(item => item.name).join("、") };
}
