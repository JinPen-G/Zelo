/** Core自有表的参数化MySQL适配。事务来自底座；不创建连接、账户、租户或自动迁移。 */
import { sqltag as sql, join as sqlJoin } from "@prisma/client/runtime/library";
import { isDeepStrictEqual } from "node:util";
import type { CoreHostSqlClient, CoreHostSqlTransaction } from "@rental-os/core-host/mysql";
import { IdSchema, MemberProfileSchema, OperationIdSchema, PlanCodeSchema, PlanInputSchema, QuoteNumberSchema,
  RevisionSchema, StoredResultSchema, type PageQuery, type PlanRecord } from "./contracts";
import { FleetIntakeError, nextRevision, normalizeKey } from "./errors";
import { canReadQuote } from "./service";
import type { FleetAccess, FleetExecution, FleetExecutionRequest, FleetNotice, FleetRepository, FleetStoredReceipt, IntakeSimAssignment } from "./ports";
import type { QuoteRecord, ReviewerAssignments } from "./quotes";
import { MysqlFleetRegistry } from "./registry-mysql";
import { EquipmentIdSchema, EquipmentRecordSchema, equipmentCodeKey, type EquipmentQuery, type EquipmentRecord } from "./equipment";
import { FleetGroupRecordSchema, fleetGroupIdentity, type FleetGroup, type FleetGroupKind } from "./groups";
import { cidKey, vehicleCidRecord, type VehicleCid } from "./cids";
import { SimRecordSchema, simCarrierCheck, type BlankCard, type CarrierRow, type SimCarrierSnapshot, type SimRecord } from "./sims";

const json = (value: unknown): unknown => typeof value === "string" ? JSON.parse(value) : value;
const conflict = () => { throw new FleetIntakeError("conflict", "資料已變更，請重新讀取原結果。"); };
type EquipmentRow = { id: string; kind: string; codeKey: string; status: string; revision: number | bigint; data: unknown };
type GroupRow = Omit<FleetGroup, "revision"> & { revision: bigint | number };
type CidRow = Omit<VehicleCid, "assignedAt" | "revision"> & { assignedAt: Date | null; revision: bigint | number };
type SimRow = Omit<SimRecord, "revision"> & { revision: number | bigint };
const simProjection = sql`s.number,s.iccid,s.state,s.case_number AS caseNumber,s.cid,s.group_name AS groupName,s.customer,
  s.plate,s.blocked_iccid AS blockedIccid,s.revision`;
function simRow(row: SimRow) {
  return SimRecordSchema.parse({ ...row, revision: Number(row.revision) });
}
const cidProjection = sql`c.cid_key AS cidKey,c.cid,c.model_id AS modelId,c.group_name AS groupName,
  c.customer,c.assigned_at AS assignedAt,c.case_number AS caseNumber,c.revision`;
function cidRow(row: CidRow) {
  return vehicleCidRecord({ ...row, assignedAt: row.assignedAt?.toISOString() ?? null, revision: Number(row.revision) });
}
const groupProjection = sql`group_key AS groupKey, group_type AS groupType, group_value AS groupValue,
  group_name AS groupName, group_position AS groupPosition, customer, sales, reserved_for AS reservedFor, reservation_id AS reservationId, revision`;
function groupRow(row: GroupRow) {
  const group = FleetGroupRecordSchema.parse({ ...row, revision: Number(row.revision) });
  const identity = fleetGroupIdentity(group.groupType, group.groupValue);
  if (identity.groupKey !== group.groupKey || identity.groupName !== group.groupName
    || (group.reservedFor === null) !== (group.reservationId === null))
    throw new Error("fleet_group_projection_mismatch");
  return group;
}
function equipmentRow(row: EquipmentRow): EquipmentRecord {
  const record = EquipmentRecordSchema.parse(json(row.data));
  if (record.id !== row.id || record.kind !== row.kind || record.status !== row.status
    || equipmentCodeKey(record.code) !== row.codeKey || record.revision !== Number(row.revision))
    throw new Error("fleet_equipment_projection_mismatch");
  return record;
}
export interface FleetMysqlParticipants<Tx extends CoreHostSqlTransaction> {
  readQuoteFile(tx: Tx, tenantId: string, number: string, purpose: import("./delivery").QuoteFilePurpose,
    fileId: string, actorId: string, version: number): Promise<import("./delivery").FleetFrozenFile>;
  authorize(tx: Tx, request: FleetExecutionRequest): Promise<FleetAccess & { revalidate(): Promise<void> }>;
  reviewerAllowed(tx: Tx, tenantId: string, memberId: string): Promise<boolean>;
  assertTemplateFile(tx: Tx, tenantId: string, fileId: string, actorId: string, planCode: string): Promise<void>;
  audit(tx: Tx, tenantId: string, receipt: FleetStoredReceipt): Promise<void>;
  assertMember(tx: Tx, tenantId: string, memberId: string): Promise<{ id: string; name: string; phone: string }>;
}

export class MysqlFleetRepository<Tx extends CoreHostSqlTransaction> extends MysqlFleetRegistry<Tx> implements FleetRepository {
  constructor(tx: Tx, tenantId: string, private readonly participants: FleetMysqlParticipants<Tx>) {
    super(tx, IdSchema.parse(tenantId), participants.assertMember);
  }
  async lock(): Promise<void> {
    const rows = await this.tx.$queryRaw<Array<{ tenantId: string }>>`
      SELECT tenant_id AS tenantId FROM core_fleet_intake_settings WHERE tenant_id=${this.tenantId} FOR UPDATE`;
    if (rows.length !== 1 || rows[0].tenantId !== this.tenantId) throw new FleetIntakeError("unavailable", "車隊進件尚未完成首次設定。");
  }
  async equipmentItem(id: string) {
    const rows = await this.tx.$queryRaw<EquipmentRow[]>`
      SELECT id,kind,code_key AS codeKey,status,revision,data FROM core_fleet_intake_equipment
      WHERE tenant_id=${this.tenantId} AND id=${EquipmentIdSchema.parse(id)}`;
    if (rows.length > 1) throw new Error("fleet_equipment_not_unique");
    return rows[0] ? equipmentRow(rows[0]) : null;
  }
  async equipment(query: EquipmentQuery, availableOnly: boolean) {
    const matchKind = query.kind === undefined ? sql`1=1` : sql`kind=${query.kind}`;
    const matchStatus = availableOnly ? sql`status='銷售中'` : sql`1=1`;
    const where = sql`tenant_id=${this.tenantId} AND ${matchKind} AND ${matchStatus}
      AND (LOCATE(${normalizeKey(query.search)},code_key)>0 OR LOCATE(${query.search},JSON_UNQUOTE(JSON_EXTRACT(data,'$.name')))>0)`;
    const rows = await this.tx.$queryRaw<EquipmentRow[]>(sql`
      SELECT id,kind,code_key AS codeKey,status,revision,data FROM core_fleet_intake_equipment
      WHERE ${where} ORDER BY kind,code_key,id LIMIT ${query.limit} OFFSET ${query.offset}`);
    const total = await this.count(sql`SELECT COUNT(*) AS total FROM core_fleet_intake_equipment WHERE ${where}`);
    return { rows: rows.map(equipmentRow), total };
  }
  async putEquipment(input: EquipmentRecord, expected: number | null) {
    const record = EquipmentRecordSchema.parse(input);
    const { id, kind, status, revision } = record, codeKey = equipmentCodeKey(record.code);
    if (revision !== (expected ?? 0) + 1) return conflict();
    const duplicates = await this.tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM core_fleet_intake_equipment
      WHERE tenant_id=${this.tenantId} AND kind=${kind} AND code_key=${codeKey} AND id<>${id} LIMIT 1`;
    if (duplicates.length) throw new FleetIntakeError("conflict", "此類別已有相同料號。");
    const data = JSON.stringify(record);
    const changed = expected === null ? await this.tx.$executeRaw`
      INSERT INTO core_fleet_intake_equipment (tenant_id,id,kind,code_key,status,revision,data)
      VALUES (${this.tenantId},${id},${kind},${codeKey},${status},${revision},${data})`
      : await this.tx.$executeRaw`UPDATE core_fleet_intake_equipment
        SET code_key=${codeKey},status=${status},revision=${revision},data=${data}
        WHERE tenant_id=${this.tenantId} AND id=${id} AND kind=${kind} AND revision=${expected}`;
    if (changed !== 1) return conflict();
  }
  async groups(query: PageQuery) {
    const where = sql`tenant_id=${this.tenantId} AND (LOCATE(${normalizeKey(query.search)},group_key)>0
      OR LOCATE(${query.search},group_name)>0 OR LOCATE(${query.search},customer)>0)`;
    const rows = await this.tx.$queryRaw<GroupRow[]>(sql`SELECT ${groupProjection}
      FROM core_fleet_intake_groups WHERE ${where} ORDER BY group_type,group_number,group_name
      LIMIT ${query.limit} OFFSET ${query.offset}`);
    return { rows: rows.map(groupRow), total: await this.count(sql`SELECT COUNT(*) AS total FROM core_fleet_intake_groups WHERE ${where}`) };
  }
  async group(key: string) {
    const rows = await this.tx.$queryRaw<GroupRow[]>(sql`SELECT ${groupProjection} FROM core_fleet_intake_groups
      WHERE tenant_id=${this.tenantId} AND group_key=${key}`);
    if (rows.length > 1) throw new Error("fleet_group_not_unique");
    return rows[0] ? groupRow(rows[0]) : null;
  }
  async reservedGroup(number: string) {
    const rows = await this.tx.$queryRaw<GroupRow[]>(sql`SELECT ${groupProjection} FROM core_fleet_intake_groups
      WHERE tenant_id=${this.tenantId} AND reserved_for=${QuoteNumberSchema.parse(number)}`);
    if (rows.length > 1) throw new Error("fleet_group_reservation_not_unique");
    return rows[0] ? groupRow(rows[0]) : null;
  }
  async lastGroupValue(kind: Exclude<FleetGroupKind, "其它">) {
    const rows = await this.tx.$queryRaw<Array<{ value: string }>>`
      SELECT group_value AS value FROM core_fleet_intake_groups WHERE tenant_id=${this.tenantId} AND group_type=${kind}
      ORDER BY group_number DESC LIMIT 1`;
    return rows[0]?.value ?? null;
  }
  async putGroup(input: FleetGroup, expected: number | null) {
    const group = groupRow(input);
    if (group.revision !== (expected ?? 0) + 1 || expected !== null && !group.reservedFor) return conflict();
    const number = group.groupType === "其它" ? null : BigInt(group.groupValue);
    const changed = expected === null ? await this.tx.$executeRaw`
      INSERT INTO core_fleet_intake_groups
        (tenant_id,group_key,group_type,group_value,group_name,group_position,group_number,customer,sales,reserved_for,reservation_id,revision)
      VALUES (${this.tenantId},${group.groupKey},${group.groupType},${group.groupValue},${group.groupName},${group.groupPosition},${number},
        ${group.customer},${group.sales},${group.reservedFor},${group.reservationId},${group.revision})`
      : await this.tx.$executeRaw`UPDATE core_fleet_intake_groups SET group_position=${group.groupPosition},revision=${group.revision}
        WHERE tenant_id=${this.tenantId} AND group_key=${group.groupKey} AND reserved_for=${group.reservedFor}
          AND reservation_id=${group.reservationId} AND revision=${expected}`;
    if (changed !== 1) return conflict();
  }
  async deleteGroupReservation(input: FleetGroup) {
    const group = groupRow(input);
    if (!group.reservedFor) return conflict();
    const changed = await this.tx.$executeRaw`DELETE FROM core_fleet_intake_groups WHERE tenant_id=${this.tenantId}
      AND group_key=${group.groupKey} AND reserved_for=${group.reservedFor}
      AND reservation_id=${group.reservationId} AND revision=${group.revision}`;
    if (changed !== 1) return conflict();
  }
  async cids(query: PageQuery) {
    const where = sql`c.tenant_id=${this.tenantId} AND (LOCATE(${normalizeKey(query.search)},c.cid_key)>0
      OR LOCATE(${query.search},c.group_name)>0 OR LOCATE(${query.search},c.customer)>0)`;
    const rows = await this.tx.$queryRaw<CidRow[]>(sql`SELECT ${cidProjection},JSON_UNQUOTE(JSON_EXTRACT(e.data,'$.name')) AS model
      FROM core_fleet_intake_cids c JOIN core_fleet_intake_equipment e ON e.tenant_id=c.tenant_id AND e.id=c.model_id AND e.kind='device'
      WHERE ${where} ORDER BY c.cid_key LIMIT ${query.limit} OFFSET ${query.offset}`);
    const total = await this.count(sql`SELECT COUNT(*) AS total FROM core_fleet_intake_cids c WHERE ${where}`);
    return { rows: rows.map(cidRow), total };
  }
  async cid(key: string) {
    const rows = await this.tx.$queryRaw<CidRow[]>(sql`SELECT ${cidProjection},c.model FROM core_fleet_intake_cids c
      WHERE c.tenant_id=${this.tenantId} AND c.cid_key=${key}`);
    if (rows.length > 1) throw new Error("fleet_cid_not_unique");
    return rows[0] ? cidRow(rows[0]) : null;
  }
  async caseCid(number: string) {
    const rows = await this.tx.$queryRaw<CidRow[]>(sql`SELECT ${cidProjection},c.model FROM core_fleet_intake_cids c
      WHERE c.tenant_id=${this.tenantId} AND c.case_number=${QuoteNumberSchema.parse(number)}`);
    if (rows.length > 1) throw new Error("fleet_case_cid_not_unique");
    return rows[0] ? cidRow(rows[0]) : null;
  }
  async putCid(input: VehicleCid, expected: number | null) {
    const record = vehicleCidRecord(input);
    if (record.revision !== (expected ?? 0) + 1) return conflict();
    const at = record.assignedAt === null ? null : new Date(record.assignedAt);
    const changed = expected === null ? await this.tx.$executeRaw`
      INSERT INTO core_fleet_intake_cids (tenant_id,cid_key,cid,model_id,model,group_name,customer,assigned_at,case_number,revision)
      VALUES (${this.tenantId},${record.cidKey},${record.cid},${record.modelId},${record.model},${record.groupName},
        ${record.customer},${at},${record.caseNumber},${record.revision})`
      : await this.tx.$executeRaw`UPDATE core_fleet_intake_cids
        SET group_name=${record.groupName},customer=${record.customer},assigned_at=${at},case_number=${record.caseNumber},revision=${record.revision}
        WHERE tenant_id=${this.tenantId} AND cid_key=${record.cidKey} AND model_id=${record.modelId} AND revision=${expected}`;
    if (changed !== 1) return conflict();
  }
  async intakeSimAssignment(number: string): Promise<IntakeSimAssignment | null> {
    const rows = await this.tx.$queryRaw<Array<Omit<IntakeSimAssignment, "revision"> & { revision: number | bigint }>>`
      SELECT number,cid,group_name AS groupName,revision FROM core_fleet_intake_sims
      WHERE tenant_id=${this.tenantId} AND case_number=${QuoteNumberSchema.parse(number)}`;
    if (rows.length > 1) throw new Error("fleet_case_sim_not_unique");
    return rows[0] ? { ...rows[0], revision: RevisionSchema.parse(Number(rows[0].revision)) } : null;
  }
  async syncIntakeSimGroup(assignment: IntakeSimAssignment, groupName: string, actorId: string, at: string) {
    const previous = await this.sim(assignment.number);
    if (!previous || previous.revision !== assignment.revision || previous.cid !== assignment.cid || previous.groupName !== assignment.groupName)
      return conflict();
    await this.putSim({ ...previous, groupName, revision: nextRevision(previous.revision) }, previous, actorId, "更新進件群組", at);
  }
  async sim(number: string) {
    const rows = await this.tx.$queryRaw<SimRow[]>(sql`SELECT ${simProjection} FROM core_fleet_intake_sims s
      WHERE s.tenant_id=${this.tenantId} AND s.number=${number}`);
    if (rows.length > 1) throw new Error("fleet_sim_not_unique");
    return rows[0] ? simRow(rows[0]) : null;
  }
  async simCarrier(record: SimRecord): Promise<SimCarrierSnapshot | null> {
    const rows = await this.tx.$queryRaw<Array<Omit<SimCarrierSnapshot, "replacementConfirmed"> & { replacementConfirmed: number | bigint }>>`
      SELECT m.active_status AS activeStatus,r.iccid AS reportedCard,r.status AS reportedStatus,
        CASE WHEN b.iccid IS NULL THEN 0 ELSE 1 END AS replacementConfirmed
      FROM core_fleet_intake_sim_carrier_meta m
      LEFT JOIN core_fleet_intake_sim_carrier_rows r ON r.tenant_id=m.tenant_id AND r.number=${record.number}
      LEFT JOIN core_fleet_intake_sim_blank_cards b ON b.tenant_id=m.tenant_id AND b.iccid=${record.iccid}
        AND b.bound_number=${record.number} AND b.snapshot_id=m.snapshot_id
      WHERE m.tenant_id=${this.tenantId}`;
    if (rows.length > 1) throw new Error("fleet_sim_carrier_not_unique");
    return rows[0] ? { ...rows[0], replacementConfirmed: Number(rows[0].replacementConfirmed) === 1 } : null;
  }
  async sims(query: PageQuery) {
    const where = sql`s.tenant_id=${this.tenantId} AND (LOCATE(${query.search},s.number)>0 OR LOCATE(${query.search},s.iccid)>0
      OR LOCATE(${query.search},s.customer)>0 OR LOCATE(${query.search},s.group_name)>0 OR LOCATE(${query.search},s.cid)>0)`;
    const rows = await this.tx.$queryRaw<Array<SimRow & { activeStatus: string | null; reportedCard: string | null;
      reportedStatus: string | null; replacementConfirmed: number | bigint }>>(sql`
      SELECT ${simProjection},m.active_status AS activeStatus,r.iccid AS reportedCard,r.status AS reportedStatus,
        CASE WHEN b.iccid IS NULL THEN 0 ELSE 1 END AS replacementConfirmed
      FROM core_fleet_intake_sims s
      LEFT JOIN core_fleet_intake_sim_carrier_meta m ON m.tenant_id=s.tenant_id
      LEFT JOIN core_fleet_intake_sim_carrier_rows r ON r.tenant_id=m.tenant_id AND r.number=s.number
      LEFT JOIN core_fleet_intake_sim_blank_cards b ON b.tenant_id=m.tenant_id AND b.iccid=s.iccid
        AND b.bound_number=s.number AND b.snapshot_id=m.snapshot_id
      WHERE ${where} ORDER BY s.number LIMIT ${query.limit} OFFSET ${query.offset}`);
    const result = rows.map(({ activeStatus, reportedCard, reportedStatus, replacementConfirmed, ...row }) => {
      const record = simRow(row);
      const carrier = activeStatus === null ? null : { activeStatus, reportedCard, reportedStatus, replacementConfirmed: Number(replacementConfirmed) === 1 };
      return { ...record, carrierCheck: simCarrierCheck(record, carrier) };
    });
    return { rows: result, total: await this.count(sql`SELECT COUNT(*) AS total FROM core_fleet_intake_sims s WHERE ${where}`) };
  }
  async assertSimCardAvailable(number: string, iccid: string, previousCard: string | null) {
    const duplicates = await this.tx.$queryRaw<Array<{ number: string }>>`SELECT number FROM core_fleet_intake_sims
      WHERE tenant_id=${this.tenantId} AND iccid=${iccid} AND number<>${number} LIMIT 1`;
    if (duplicates.length) throw new FleetIntakeError("conflict", "此 SIM 卡號已綁定其他門號。");
    if (previousCard === iccid) return;
    const inventory = await this.tx.$queryRaw<Array<{ iccid: string }>>`SELECT iccid FROM core_fleet_intake_sim_blank_cards
      WHERE tenant_id=${this.tenantId} AND iccid=${iccid}`;
    if (inventory.length) throw new FleetIntakeError("conflict", "此卡號已登錄於空卡管理，請由空卡管理確認補卡。");
  }
  async assertSimCidAvailable(number: string, cid: string) {
    const duplicates = await this.tx.$queryRaw<Array<{ number: string }>>`SELECT number FROM core_fleet_intake_sims
      WHERE tenant_id=${this.tenantId} AND cid_key=${cidKey(cid)} AND number<>${number} LIMIT 1`;
    if (duplicates.length) throw new FleetIntakeError("conflict", "此 CID 已有使用中或預留的門號。");
  }
  async blankCards(query: PageQuery) {
    const where = sql`tenant_id=${this.tenantId} AND (LOCATE(${query.search},iccid)>0 OR LOCATE(${query.search},bound_number)>0)`;
    type Row = Omit<BlankCard, "importedAt" | "boundAt"> & { importedAt: Date; boundAt: Date | null };
    const rows = await this.tx.$queryRaw<Row[]>(sql`SELECT iccid,imported_at AS importedAt,bound_number AS boundNumber,bound_at AS boundAt
      FROM core_fleet_intake_sim_blank_cards WHERE ${where} ORDER BY imported_at DESC,iccid
      LIMIT ${query.limit} OFFSET ${query.offset}`);
    return { rows: rows.map(row => ({ ...row, importedAt: row.importedAt.toISOString(), boundAt: row.boundAt?.toISOString() ?? null })),
      total: await this.count(sql`SELECT COUNT(*) AS total FROM core_fleet_intake_sim_blank_cards WHERE ${where}`) };
  }
  async importBlankCards(cards: readonly string[], at: string) {
    let added = 0;
    for (let index = 0; index < cards.length; index += 500) {
      const batch = cards.slice(index, index + 500), keys = sqlJoin(batch);
      const used = await this.tx.$queryRaw<Array<{ card: string }>>(sql`SELECT card FROM (
        SELECT iccid AS card FROM core_fleet_intake_sims WHERE tenant_id=${this.tenantId} AND iccid IN (${keys})
        UNION ALL SELECT blocked_iccid AS card FROM core_fleet_intake_sims WHERE tenant_id=${this.tenantId} AND blocked_iccid IN (${keys})
        UNION ALL SELECT iccid AS card FROM core_fleet_intake_sim_carrier_rows WHERE tenant_id=${this.tenantId} AND iccid IN (${keys})
        UNION ALL SELECT iccid AS card FROM core_fleet_intake_sim_blank_cards
          WHERE tenant_id=${this.tenantId} AND iccid IN (${keys}) AND bound_at IS NOT NULL
        UNION ALL SELECT JSON_UNQUOTE(JSON_EXTRACT(before_data,'$.iccid')) AS card FROM core_fleet_intake_sim_events
          WHERE tenant_id=${this.tenantId} AND action IN ('退租待補卡','補卡換綁','空卡補卡換綁')
          AND JSON_UNQUOTE(JSON_EXTRACT(before_data,'$.iccid')) IN (${keys})
        ) AS used_cards LIMIT 1`);
      if (used[0]) throw new FleetIntakeError("conflict", `卡號 ${used[0].card} 已綁定或曾使用。`);
      const existing = new Set((await this.tx.$queryRaw<Array<{ iccid: string }>>(sql`SELECT iccid
        FROM core_fleet_intake_sim_blank_cards WHERE tenant_id=${this.tenantId} AND iccid IN (${keys})`)).map(row => row.iccid));
      const fresh = batch.filter(card => !existing.has(card));
      if (!fresh.length) continue;
      const values = sqlJoin(fresh.map(card => sql`(${this.tenantId},${card},${new Date(at)})`));
      if (await this.tx.$executeRaw(sql`INSERT INTO core_fleet_intake_sim_blank_cards (tenant_id,iccid,imported_at) VALUES ${values}`)
        !== fresh.length) return conflict();
      added += fresh.length;
    }
    return added;
  }
  async assertBlankReplacement(number: string, iccid: string) {
    const rows = await this.tx.$queryRaw<Array<{ iccid: string }>>`SELECT b.iccid FROM core_fleet_intake_sim_blank_cards b
      WHERE b.tenant_id=${this.tenantId} AND b.iccid=${iccid} AND b.bound_at IS NULL AND b.bound_number IS NULL
      AND NOT EXISTS (SELECT 1 FROM core_fleet_intake_sims s WHERE s.tenant_id=b.tenant_id AND (s.iccid=b.iccid OR s.blocked_iccid=b.iccid))
      AND NOT EXISTS (SELECT 1 FROM core_fleet_intake_sim_carrier_rows r WHERE r.tenant_id=b.tenant_id AND r.iccid=b.iccid AND r.number<>${number})`;
    if (rows.length !== 1 || rows[0].iccid !== iccid)
      throw new FleetIntakeError("conflict", `卡號 ${iccid} 已無法使用，請重新載入並核對電信清冊。`);
  }
  async markBlankBound(number: string, iccid: string, actorId: string, at: string) {
    const changed = await this.tx.$executeRaw`UPDATE core_fleet_intake_sim_blank_cards SET bound_number=${number},
      bound_at=${new Date(at)},bound_by=${IdSchema.parse(actorId)},snapshot_id=(
        SELECT snapshot_id FROM core_fleet_intake_sim_carrier_meta WHERE tenant_id=${this.tenantId}
      ) WHERE tenant_id=${this.tenantId} AND iccid=${iccid} AND bound_at IS NULL AND bound_number IS NULL`;
    if (changed !== 1) return conflict();
  }
  async replaceCarrierSnapshot(snapshotId: string, rows: readonly CarrierRow[], activeStatus: string, at: string) {
    await this.tx.$executeRaw`INSERT INTO core_fleet_intake_sim_carrier_meta (tenant_id,snapshot_id,imported_at,active_status)
      VALUES (${this.tenantId},${OperationIdSchema.parse(snapshotId)},${new Date(at)},${activeStatus})
      ON DUPLICATE KEY UPDATE snapshot_id=VALUES(snapshot_id),imported_at=VALUES(imported_at),active_status=VALUES(active_status)`;
    await this.tx.$executeRaw`DELETE FROM core_fleet_intake_sim_carrier_rows WHERE tenant_id=${this.tenantId}`;
    for (let index = 0; index < rows.length; index += 500) {
      const batch = rows.slice(index, index + 500);
      const values = sqlJoin(batch.map(row => sql`(${this.tenantId},${row.number},${row.iccid},${row.status})`));
      if (await this.tx.$executeRaw(sql`INSERT INTO core_fleet_intake_sim_carrier_rows (tenant_id,number,iccid,status) VALUES ${values}`)
        !== batch.length) return conflict();
    }
  }
  async insertMissingCarrierNumbers(numbers: readonly string[], actorId: string, at: string) {
    let added = 0;
    const actor = IdSchema.parse(actorId);
    for (let index = 0; index < numbers.length; index += 500) {
      const batch = numbers.slice(index, index + 500);
      const existing = new Set((await this.tx.$queryRaw<Array<{ number: string }>>(sql`SELECT number
        FROM core_fleet_intake_sims WHERE tenant_id=${this.tenantId} AND number IN (${sqlJoin(batch)})`)).map(row => row.number));
      const fresh = batch.filter(number => !existing.has(number));
      if (!fresh.length) continue;
      const records = fresh.map(number => SimRecordSchema.parse({ number, iccid: null, state: "pending", caseNumber: null, cid: null,
        groupName: null, customer: null, plate: null, blockedIccid: null, revision: 1 }));
      const values = sqlJoin(records.map(row => sql`(${this.tenantId},${row.number},'pending',1)`));
      const events = sqlJoin(records.map(row => sql`(${this.tenantId},${row.number},1,${actor},'匯入待確認門號',${new Date(at)},${JSON.stringify(row)})`));
      if (await this.tx.$executeRaw(sql`INSERT INTO core_fleet_intake_sims (tenant_id,number,state,revision) VALUES ${values}`)
        !== records.length) return conflict();
      if (await this.tx.$executeRaw(sql`INSERT INTO core_fleet_intake_sim_events
        (tenant_id,number,revision,actor_id,action,occurred_at,after_data) VALUES ${events}`) !== records.length) return conflict();
      added += records.length;
    }
    return added;
  }
  async putSim(input: SimRecord, previous: SimRecord | null, actorId: string, action: string, at: string) {
    const record = SimRecordSchema.parse(input);
    if (record.revision !== nextRevision(previous?.revision ?? null) || previous && previous.number !== record.number) return conflict();
    const key = record.cid ? cidKey(record.cid) : null;
    const changed = previous === null ? await this.tx.$executeRaw`INSERT INTO core_fleet_intake_sims
      (tenant_id,number,iccid,state,case_number,cid_key,cid,group_name,customer,plate,blocked_iccid,revision)
      VALUES (${this.tenantId},${record.number},${record.iccid},${record.state},${record.caseNumber},${key},${record.cid},
        ${record.groupName},${record.customer},${record.plate},${record.blockedIccid},${record.revision})`
      : await this.tx.$executeRaw`UPDATE core_fleet_intake_sims SET iccid=${record.iccid},state=${record.state},case_number=${record.caseNumber},
        cid_key=${key},cid=${record.cid},group_name=${record.groupName},customer=${record.customer},plate=${record.plate},
        blocked_iccid=${record.blockedIccid},revision=${record.revision}
        WHERE tenant_id=${this.tenantId} AND number=${record.number} AND revision=${previous.revision}`;
    if (changed !== 1) return conflict();
    const inserted = await this.tx.$executeRaw`INSERT INTO core_fleet_intake_sim_events
      (tenant_id,number,revision,actor_id,action,occurred_at,before_data,after_data)
      VALUES (${this.tenantId},${record.number},${record.revision},${IdSchema.parse(actorId)},${action},${new Date(at)},
        ${previous ? JSON.stringify(previous) : null},${JSON.stringify(record)})`;
    if (inserted !== 1) return conflict();
  }
  async plan(code: string): Promise<PlanRecord | null> {
    const key = PlanCodeSchema.parse(code);
    const rows = await this.tx.$queryRaw<Array<{ code: string; revision: bigint | number; data: unknown }>>`
      SELECT code, revision, data FROM core_fleet_intake_plans WHERE tenant_id=${this.tenantId} AND code=${key}`;
    if (rows.length > 1) throw new Error("fleet_plan_not_unique");
    return rows[0] ? this.planRow(rows[0]) : null;
  }
  async plans(query: PageQuery) {
    const where = sql`tenant_id=${this.tenantId} AND (LOCATE(${query.search}, code)>0 OR LOCATE(${query.search}, JSON_UNQUOTE(JSON_EXTRACT(data, '$.name')))>0)`;
    const rows = await this.tx.$queryRaw<Array<{ code: string; revision: bigint | number; data: unknown }>>(sql`
      SELECT code, revision, data FROM core_fleet_intake_plans WHERE ${where} ORDER BY code LIMIT ${query.limit} OFFSET ${query.offset}`);
    const total = await this.count(sql`SELECT COUNT(*) AS total FROM core_fleet_intake_plans WHERE ${where}`);
    return { rows: rows.map(row => this.planRow(row)), total };
  }
  async putPlan(plan: PlanRecord, expected: number | null) {
    const { revision, ...data } = plan; PlanInputSchema.parse(data); RevisionSchema.parse(revision);
    if (revision !== (expected ?? 0) + 1) return conflict();
    const changed = expected === null ? await this.tx.$executeRaw`
      INSERT INTO core_fleet_intake_plans (tenant_id, code, revision, data)
      VALUES (${this.tenantId}, ${plan.code}, ${revision}, ${JSON.stringify(data)})`
      : await this.tx.$executeRaw`UPDATE core_fleet_intake_plans SET revision=${revision}, data=${JSON.stringify(data)}
      WHERE tenant_id=${this.tenantId} AND code=${plan.code} AND revision=${expected}`;
    if (changed !== 1) return conflict();
  }
  async reviewers(salesId: string): Promise<ReviewerAssignments> {
    const rows = await this.tx.$queryRaw<Array<{ data: unknown }>>`
      SELECT data FROM core_fleet_intake_members WHERE tenant_id=${this.tenantId} AND member_id=${IdSchema.parse(salesId)}`;
    if (rows.length !== 1) return {};
    const member = MemberProfileSchema.parse(json(rows[0].data));
    if (member.memberId !== salesId || !member.active || member.role !== "sales") return {};
    const result: ReviewerAssignments = {};
    for (const [stage, memberId] of [["處長", member.directorId], ["副總", member.executiveId]] as const) {
      if (!memberId) continue;
      const candidates = await this.tx.$queryRaw<Array<{ data: unknown }>>`
        SELECT data FROM core_fleet_intake_members WHERE tenant_id=${this.tenantId} AND member_id=${memberId}`;
      if (candidates.length !== 1) continue;
      const profile = MemberProfileSchema.parse(json(candidates[0].data));
      if (profile.memberId !== memberId || !profile.active || profile.role !== "approver") continue;
      result[stage] = { memberId, role: profile.role, active: await this.participants.reviewerAllowed(this.tx, this.tenantId, memberId) };
    }
    return result;
  }
  async quote(number: string): Promise<QuoteRecord | null> {
    const rows = await this.tx.$queryRaw<QuoteRow[]>`
      SELECT number, owner_id AS ownerId, revision, status, first_reviewer_id AS firstReviewerId, data
      FROM core_fleet_intake_quotes WHERE tenant_id=${this.tenantId} AND number=${QuoteNumberSchema.parse(number)}`;
    if (rows.length > 1) throw new Error("fleet_quote_not_unique");
    return rows[0] ? this.quoteRow(rows[0]) : null;
  }
  async quotes(query: PageQuery, access: FleetAccess) {
    if (access.tenantId !== this.tenantId) throw new FleetIntakeError("denied", "案件範圍不符。");
    const visibility = access.profile.canViewAllQuotes ? sql`1=1` : access.actor.role === "approver"
      ? sql`(owner_id=${access.actor.memberId} OR (status='pending' AND first_reviewer_id=${access.actor.memberId}))`
      : sql`owner_id=${access.actor.memberId}`;
    const where = sql`tenant_id=${this.tenantId} AND ${visibility} AND (LOCATE(${query.search}, number)>0 OR LOCATE(${query.search}, customer)>0)`;
    const rows = await this.tx.$queryRaw<QuoteRow[]>(sql`SELECT number, owner_id AS ownerId, revision, status,
      first_reviewer_id AS firstReviewerId, data FROM core_fleet_intake_quotes WHERE ${where}
      ORDER BY updated_at DESC, number DESC LIMIT ${query.limit} OFFSET ${query.offset}`);
    const result = rows.map(row => this.quoteRow(row));
    if (result.some(row => !canReadQuote(row, access))) throw new Error("fleet_quote_projection_mismatch");
    return { rows: result, total: await this.count(sql`SELECT COUNT(*) AS total FROM core_fleet_intake_quotes WHERE ${where}`) };
  }
  async intakeQuotes(query: PageQuery) {
    const where = sql`tenant_id=${this.tenantId} AND JSON_TYPE(JSON_EXTRACT(data,'$.delivery.signedContract'))='OBJECT'
      AND (LOCATE(${query.search},number)>0 OR LOCATE(${query.search},customer)>0)`;
    const rows = await this.tx.$queryRaw<QuoteRow[]>(sql`SELECT number, owner_id AS ownerId, revision, status,
      first_reviewer_id AS firstReviewerId, data FROM core_fleet_intake_quotes WHERE ${where}
      ORDER BY updated_at DESC,number DESC LIMIT ${query.limit} OFFSET ${query.offset}`);
    return { rows: rows.map(row => this.quoteRow(row)),
      total: await this.count(sql`SELECT COUNT(*) AS total FROM core_fleet_intake_quotes WHERE ${where}`) };
  }
  async putQuote(record: QuoteRecord, expected: number | null) {
    QuoteNumberSchema.parse(record.number); IdSchema.parse(record.salesId); RevisionSchema.parse(record.revision);
    if (record.revision !== (expected ?? 0) + 1) return conflict();
    const reviewer = record.status === "pending" ? record.reviewerIds[0] ?? null : null;
    const changed = expected === null ? await this.tx.$executeRaw`INSERT INTO core_fleet_intake_quotes
      (tenant_id, number, owner_id, revision, status, first_reviewer_id, customer, data, updated_at)
      VALUES (${this.tenantId}, ${record.number}, ${record.salesId}, ${record.revision}, ${record.status}, ${reviewer},
      ${record.snapshot.values.customer}, ${JSON.stringify(record)}, ${new Date(record.updatedAt)})`
      : await this.tx.$executeRaw`UPDATE core_fleet_intake_quotes SET revision=${record.revision}, status=${record.status},
      first_reviewer_id=${reviewer}, customer=${record.snapshot.values.customer}, data=${JSON.stringify(record)}, updated_at=${new Date(record.updatedAt)}
      WHERE tenant_id=${this.tenantId} AND number=${record.number} AND owner_id=${record.salesId} AND revision=${expected}`;
    if (changed !== 1) return conflict();
  }
  async reservationOwner(number: string) {
    const rows = await this.tx.$queryRaw<Array<{ ownerId: string }>>`
      SELECT owner_id AS ownerId FROM core_fleet_intake_reservations WHERE tenant_id=${this.tenantId} AND number=${QuoteNumberSchema.parse(number)}`;
    if (rows.length > 1) throw new Error("fleet_reservation_not_unique");
    return rows[0]?.ownerId ?? null;
  }
  async reserve(day: string, ownerId: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error("fleet_reservation_day_invalid");
    IdSchema.parse(ownerId);
    const rows = await this.tx.$queryRaw<Array<{ sequence: number }>>`
      SELECT sequence FROM core_fleet_intake_counters WHERE tenant_id=${this.tenantId} AND day=${day}`;
    if (rows.length > 1) throw new Error("fleet_counter_not_unique");
    const previous = rows[0]?.sequence ?? 0, sequence = previous + 1;
    if (!Number.isSafeInteger(sequence) || sequence < 1 || sequence > 999) throw new FleetIntakeError("conflict", "當日案件單號已用完。");
    const number = `${day.slice(2).replaceAll("-", "")}_${String(sequence).padStart(3, "0")}`;
    const changed = rows.length ? await this.tx.$executeRaw`UPDATE core_fleet_intake_counters SET sequence=${sequence}
      WHERE tenant_id=${this.tenantId} AND day=${day} AND sequence=${previous}`
      : await this.tx.$executeRaw`INSERT INTO core_fleet_intake_counters (tenant_id, day, sequence) VALUES (${this.tenantId}, ${day}, ${sequence})`;
    if (changed !== 1) return conflict();
    const inserted = await this.tx.$executeRaw`INSERT INTO core_fleet_intake_reservations (tenant_id, number, owner_id)
      VALUES (${this.tenantId}, ${number}, ${ownerId})`;
    if (inserted !== 1) return conflict();
    return number;
  }
  async receipt(operationId: string): Promise<FleetStoredReceipt | null> {
    const rows = await this.tx.$queryRaw<Array<{ actorId: string; fingerprint: string; action: string; result: unknown; createdAt: Date }>>`
      SELECT actor_id AS actorId, fingerprint, action, result, created_at AS createdAt FROM core_fleet_intake_operations
      WHERE tenant_id=${this.tenantId} AND operation_id=${OperationIdSchema.parse(operationId)}`;
    if (rows.length > 1) throw new Error("fleet_receipt_not_unique");
    if (!rows[0]) return null;
    const { createdAt, ...value } = rows[0];
    return { ...value, operationId, result: StoredResultSchema.parse(json(value.result)), at: createdAt.toISOString() };
  }
  async saveReceipt(receipt: FleetStoredReceipt) {
    OperationIdSchema.parse(receipt.operationId); IdSchema.parse(receipt.actorId); StoredResultSchema.parse(receipt.result);
    const changed = await this.tx.$executeRaw`INSERT INTO core_fleet_intake_operations
      (tenant_id, operation_id, actor_id, fingerprint, action, result, created_at)
      VALUES (${this.tenantId}, ${receipt.operationId}, ${receipt.actorId}, ${receipt.fingerprint}, ${receipt.action}, ${JSON.stringify(receipt.result)}, ${new Date(receipt.at)})`;
    if (changed !== 1) return conflict();
    await this.participants.audit(this.tx, this.tenantId, receipt);
  }
  async notify(notice: FleetNotice) {
    // 唯一业务键防止重复审批回放追加邮件；实际运输由选装dispatcher沿同一底座SMTP/通知执行。
    const rows = await this.tx.$queryRaw<Array<{ data: unknown }>>`
      SELECT data FROM core_fleet_intake_notices WHERE tenant_id=${this.tenantId} AND notice_key=${notice.key}`;
    const data = JSON.stringify(notice);
    if (rows.length > 1 || rows[0] && !isDeepStrictEqual(json(rows[0].data), JSON.parse(data))) throw new Error("fleet_notice_conflict");
    if (!rows.length) {
      const changed = await this.tx.$executeRaw`INSERT INTO core_fleet_intake_notices (tenant_id, notice_key, number, recipient_id, data, state)
        VALUES (${this.tenantId}, ${notice.key}, ${notice.number}, ${notice.recipientId}, ${data}, 'pending')`;
      if (changed !== 1) return conflict();
    }
  }
  assertTemplateFile(fileId: string, actorId: string, planCode: string) {
    return this.participants.assertTemplateFile(this.tx, this.tenantId, IdSchema.parse(fileId), IdSchema.parse(actorId), PlanCodeSchema.parse(planCode));
  }
  readQuoteFile(number: string, purpose: import("./delivery").QuoteFilePurpose, fileId: string, actorId: string, version: number) {
    return this.participants.readQuoteFile(this.tx, this.tenantId, QuoteNumberSchema.parse(number), purpose, fileId, IdSchema.parse(actorId), version);
  }
  private planRow(row: { code: string; revision: bigint | number; data: unknown }): PlanRecord {
    const data = PlanInputSchema.parse(json(row.data)), revision = RevisionSchema.parse(Number(row.revision));
    if (data.code !== row.code) throw new Error("fleet_plan_projection_mismatch");
    return { ...data, revision };
  }
  private quoteRow(row: QuoteRow): QuoteRecord {
    const value = json(row.data) as QuoteRecord;
    if (!value || value.number !== row.number || value.salesId !== row.ownerId || value.revision !== Number(row.revision)
      || value.status !== row.status || (value.status === "pending" ? value.reviewerIds?.[0] ?? null : null) !== row.firstReviewerId
      || !value.snapshot || !Array.isArray(value.history)) throw new Error("fleet_quote_projection_mismatch");
    return value;
  }
  private async count(query: Parameters<Tx["$queryRaw"]>[0]) {
    const rows = await this.tx.$queryRaw<Array<{ total: number | bigint }>>(query);
    if (rows.length !== 1 || !Number.isSafeInteger(Number(rows[0].total)) || Number(rows[0].total) < 0) throw new Error("fleet_count_invalid");
    return Number(rows[0].total);
  }
}
interface QuoteRow { number: string; ownerId: string; revision: number | bigint; status: string; firstReviewerId: string | null; data: unknown }

export function createMysqlFleetExecution<Tx extends CoreHostSqlTransaction>(database: CoreHostSqlClient<Tx>, participants: FleetMysqlParticipants<Tx>): FleetExecution {
  return { run: (request, work) => database.$transaction(async tx => {
    const access = await participants.authorize(tx, request);
    if (access.tenantId !== request.principal.tenantId || access.actor.memberId !== request.principal.subjectId)
      throw new FleetIntakeError("denied", "交易範圍與目前身分不符。");
    const repository = new MysqlFleetRepository(tx, access.tenantId, participants);
    if (request.mutation) await repository.lock();
    const result = await work(repository, access);
    await access.revalidate();
    return result;
  }, { isolationLevel: "ReadCommitted" }) };
}
