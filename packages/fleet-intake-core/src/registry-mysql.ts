/** 客户/区域/人员关系/目标使用Core租户事务；不写公共账号、角色或密码。写者先持Core设置锁。 */
import { sqltag as sql } from "@prisma/client/runtime/library";
import type { CoreHostSqlTransaction } from "@rental-os/core-host/mysql";
import { CustomerInputSchema, IdSchema, MemberProfileSchema, OperationIdSchema, RegionInputSchema,
  RevisionSchema, TargetYearSchema, type CustomerRecord, type FleetMemberProfile, type PageQuery, type RegionRecord, type SalesTargets } from "./contracts";
import { FleetIntakeError, nextRevision, normalizeKey } from "./errors";

const json = (value: unknown): unknown => typeof value === "string" ? JSON.parse(value) : value;
const conflict = (): never => { throw new FleetIntakeError("conflict", "資料已變更或重複，請重新讀取。"); };
const one = (value: number) => { if (value !== 1) return conflict(); };
type DataRow = { id: string; key: string; revision: number | bigint; data: unknown };

export class MysqlFleetRegistry<Tx extends CoreHostSqlTransaction> {
  constructor(protected readonly tx: Tx, protected readonly tenantId: string,
    private readonly memberParticipant: (tx: Tx, tenantId: string, id: string) => Promise<{ id: string; name: string; phone: string }>) {}
  async customer(id: string) {
    const rows = await this.tx.$queryRaw<DataRow[]>`SELECT id, lookup_key AS \`key\`, revision, data FROM core_fleet_intake_customers
      WHERE tenant_id=${this.tenantId} AND id=${OperationIdSchema.parse(id)}`;
    if (rows.length > 1) throw new Error("fleet_customer_not_unique");
    return rows[0] ? this.customerRow(rows[0]) : null;
  }
  async customers(query: PageQuery) {
    const where = sql`tenant_id=${this.tenantId} AND (LOCATE(${query.search}, lookup_key)>0 OR LOCATE(${query.search}, JSON_UNQUOTE(JSON_EXTRACT(data, '$.customer')))>0)`;
    const rows = await this.tx.$queryRaw<DataRow[]>(sql`SELECT id, lookup_key AS \`key\`, revision, data FROM core_fleet_intake_customers
      WHERE ${where} ORDER BY lookup_key, id LIMIT ${query.limit} OFFSET ${query.offset}`);
    return { rows: rows.map(row => this.customerRow(row)), total: await this.registryCount(sql`SELECT COUNT(*) AS total FROM core_fleet_intake_customers WHERE ${where}`) };
  }
  async putCustomer(record: CustomerRecord, expected: number | null) {
    OperationIdSchema.parse(record.id); RevisionSchema.parse(record.revision);
    if (record.revision !== (expected ?? 0) + 1) return conflict();
    const duplicates = await this.tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM core_fleet_intake_customers
      WHERE tenant_id=${this.tenantId} AND lookup_key=${record.lookupKey} AND id<>${record.id} LIMIT 1`;
    if (duplicates.length) return conflict();
    const { id, revision, lookupKey, ...data } = record; CustomerInputSchema.parse(data);
    one(expected === null ? await this.tx.$executeRaw`INSERT INTO core_fleet_intake_customers (tenant_id,id,lookup_key,revision,data)
      VALUES (${this.tenantId},${id},${lookupKey},${revision},${JSON.stringify(data)})`
      : await this.tx.$executeRaw`UPDATE core_fleet_intake_customers SET lookup_key=${lookupKey},revision=${revision},data=${JSON.stringify(data)}
        WHERE tenant_id=${this.tenantId} AND id=${id} AND revision=${expected}`);
  }
  async region(id: string) {
    const rows = await this.tx.$queryRaw<DataRow[]>`SELECT id, name_key AS \`key\`, revision, data FROM core_fleet_intake_regions
      WHERE tenant_id=${this.tenantId} AND id=${OperationIdSchema.parse(id)}`;
    if (rows.length > 1) throw new Error("fleet_region_not_unique");
    return rows[0] ? this.regionRow(rows[0]) : null;
  }
  async regionByKey(key: string) {
    const rows = await this.tx.$queryRaw<DataRow[]>`SELECT id, name_key AS \`key\`, revision, data FROM core_fleet_intake_regions
      WHERE tenant_id=${this.tenantId} AND name_key=${key}`;
    if (rows.length > 1) throw new Error("fleet_region_not_unique");
    return rows[0] ? this.regionRow(rows[0]) : null;
  }
  async regions(query: PageQuery) {
    const where = sql`tenant_id=${this.tenantId} AND LOCATE(${normalizeKey(query.search)}, name_key)>0`;
    const rows = await this.tx.$queryRaw<DataRow[]>(sql`SELECT id,name_key AS \`key\`,revision,data FROM core_fleet_intake_regions
      WHERE ${where} ORDER BY JSON_EXTRACT(data,'$.active') DESC,name_key,id LIMIT ${query.limit} OFFSET ${query.offset}`);
    return { rows: rows.map(row => this.regionRow(row)), total: await this.registryCount(sql`SELECT COUNT(*) AS total FROM core_fleet_intake_regions WHERE ${where}`) };
  }
  async putRegion(record: RegionRecord, previous: RegionRecord | null) {
    if (record.revision !== nextRevision(previous?.revision ?? null)) return conflict();
    const other = await this.regionByKey(record.key);
    if (other && other.id !== record.id) return conflict();
    const data = RegionInputSchema.parse({ name: record.name, active: record.active });
    one(previous ? await this.tx.$executeRaw`UPDATE core_fleet_intake_regions SET name_key=${record.key},revision=${record.revision},data=${JSON.stringify(data)}
      WHERE tenant_id=${this.tenantId} AND id=${record.id} AND revision=${previous.revision}`
      : await this.tx.$executeRaw`INSERT INTO core_fleet_intake_regions (tenant_id,id,name_key,revision,data)
        VALUES (${this.tenantId},${record.id},${record.key},${record.revision},${JSON.stringify(data)})`);
    if (previous && previous.name !== record.name) {
      const members = await this.tx.$queryRaw<Array<{ memberId: string; data: unknown }>>`SELECT member_id AS memberId,data FROM core_fleet_intake_members
        WHERE tenant_id=${this.tenantId} AND JSON_UNQUOTE(JSON_EXTRACT(data,'$.region'))=${previous.name}`;
      for (const row of members) {
        const member = this.memberRow(row);
        await this.putMember({ ...member, region: record.name, revision: nextRevision(member.revision) }, member.revision);
      }
    }
  }
  async member(id: string) {
    const rows = await this.tx.$queryRaw<Array<{ memberId: string; data: unknown }>>`SELECT member_id AS memberId,data FROM core_fleet_intake_members
      WHERE tenant_id=${this.tenantId} AND member_id=${IdSchema.parse(id)}`;
    if (rows.length > 1) throw new Error("fleet_member_not_unique");
    return rows[0] ? this.memberRow(rows[0]) : null;
  }
  async members(query: PageQuery) {
    const where = sql`tenant_id=${this.tenantId} AND (LOCATE(${query.search},member_id)>0 OR LOCATE(${query.search},JSON_UNQUOTE(JSON_EXTRACT(data,'$.email')))>0)`;
    const rows = await this.tx.$queryRaw<Array<{ memberId: string; data: unknown }>>(sql`SELECT member_id AS memberId,data FROM core_fleet_intake_members
      WHERE ${where} ORDER BY member_id LIMIT ${query.limit} OFFSET ${query.offset}`);
    return { rows: rows.map(row => this.memberRow(row)), total: await this.registryCount(sql`SELECT COUNT(*) AS total FROM core_fleet_intake_members WHERE ${where}`) };
  }
  async putMember(record: FleetMemberProfile, expected: number | null) {
    MemberProfileSchema.parse(record);
    if (record.revision !== nextRevision(expected)) return conflict();
    if (record.email) {
      const duplicate = await this.tx.$queryRaw<Array<{ memberId: string }>>`SELECT member_id AS memberId FROM core_fleet_intake_members
        WHERE tenant_id=${this.tenantId} AND member_id<>${record.memberId}
        AND LOWER(JSON_UNQUOTE(JSON_EXTRACT(data,'$.email')))=${record.email.toLowerCase()} LIMIT 1`;
      if (duplicate.length) throw new FleetIntakeError("conflict", "Email已被其他Core人員使用。");
    }
    one(expected === null ? await this.tx.$executeRaw`INSERT INTO core_fleet_intake_members (tenant_id,member_id,data)
      VALUES (${this.tenantId},${record.memberId},${JSON.stringify(record)})`
      : await this.tx.$executeRaw`UPDATE core_fleet_intake_members SET data=${JSON.stringify(record)}
        WHERE tenant_id=${this.tenantId} AND member_id=${record.memberId} AND JSON_EXTRACT(data,'$.revision')=${expected}`);
  }
  async memberHasOpenWork(previous: FleetMemberProfile) {
    if (previous.role === "sales") return (await this.tx.$queryRaw<Array<{ number: string }>>`SELECT number FROM core_fleet_intake_quotes
      WHERE tenant_id=${this.tenantId} AND owner_id=${previous.memberId}
      AND COALESCE(JSON_TYPE(JSON_EXTRACT(data,'$.delivery.signedContract')),'NULL')<>'OBJECT' LIMIT 1`).length > 0;
    if (previous.role !== "approver") return false;
    const pending = await this.tx.$queryRaw<Array<{ number: string }>>`SELECT number FROM core_fleet_intake_quotes
      WHERE tenant_id=${this.tenantId} AND status='pending' AND JSON_CONTAINS(JSON_EXTRACT(data,'$.reviewerIds'),${JSON.stringify(previous.memberId)}) LIMIT 1`;
    if (pending.length) return true;
    return (await this.tx.$queryRaw<Array<{ memberId: string }>>`SELECT member_id AS memberId FROM core_fleet_intake_members
      WHERE tenant_id=${this.tenantId} AND (JSON_UNQUOTE(JSON_EXTRACT(data,'$.directorId'))=${previous.memberId}
      OR JSON_UNQUOTE(JSON_EXTRACT(data,'$.executiveId'))=${previous.memberId}) LIMIT 1`).length > 0;
  }
  assertMember(id: string) { return this.memberParticipant(this.tx, this.tenantId, IdSchema.parse(id)); }
  async targets(year: number, salesId: string) {
    const rows = await this.tx.$queryRaw<Array<{ year: number; salesId: string; revision: bigint | number; amounts: unknown }>>`SELECT year,sales_id AS salesId,revision,amounts
      FROM core_fleet_intake_targets WHERE tenant_id=${this.tenantId} AND year=${TargetYearSchema.parse(year)} AND sales_id=${IdSchema.parse(salesId)}`;
    if (rows.length > 1) throw new Error("fleet_targets_not_unique");
    return rows[0] ? this.targetRow(rows[0]) : null;
  }
  async targetsForYear(year: number) {
    const rows = await this.tx.$queryRaw<Array<{ year: number; salesId: string; revision: bigint | number; amounts: unknown }>>`SELECT year,sales_id AS salesId,revision,amounts
      FROM core_fleet_intake_targets WHERE tenant_id=${this.tenantId} AND year=${TargetYearSchema.parse(year)} ORDER BY sales_id`;
    return rows.map(row => this.targetRow(row));
  }
  async putTargets(record: SalesTargets, expected: number | null) {
    this.targetRow({ ...record, amounts: record.targets });
    if (record.revision !== nextRevision(expected)) return conflict();
    one(expected === null ? await this.tx.$executeRaw`INSERT INTO core_fleet_intake_targets (tenant_id,year,sales_id,revision,amounts)
      VALUES (${this.tenantId},${record.year},${record.salesId},${record.revision},${JSON.stringify(record.targets)})`
      : await this.tx.$executeRaw`UPDATE core_fleet_intake_targets SET revision=${record.revision},amounts=${JSON.stringify(record.targets)}
        WHERE tenant_id=${this.tenantId} AND year=${record.year} AND sales_id=${record.salesId} AND revision=${expected}`);
  }
  private customerRow(row: DataRow): CustomerRecord {
    const data = CustomerInputSchema.parse(json(row.data));
    if (row.key !== (data.taxId ? `tax:${normalizeKey(data.taxId)}` : `name:${normalizeKey(data.customer)}`)) throw new Error("fleet_customer_projection_mismatch");
    return { ...data, id: OperationIdSchema.parse(row.id), lookupKey: row.key, revision: RevisionSchema.parse(Number(row.revision)) };
  }
  private regionRow(row: DataRow): RegionRecord {
    const data = RegionInputSchema.parse(json(row.data));
    if (normalizeKey(data.name) !== row.key) throw new Error("fleet_region_projection_mismatch");
    return { ...data, id: OperationIdSchema.parse(row.id), key: row.key, revision: RevisionSchema.parse(Number(row.revision)) };
  }
  private memberRow(row: { memberId: string; data: unknown }) {
    const record = MemberProfileSchema.parse(json(row.data));
    if (record.memberId !== row.memberId) throw new Error("fleet_member_projection_mismatch");
    return record;
  }
  private targetRow(row: { year: number; salesId: string; revision: bigint | number; amounts: unknown }): SalesTargets {
    const targets = json(row.amounts);
    if (!Array.isArray(targets) || targets.length !== 12 || targets.some(v => v !== null && (!Number.isSafeInteger(v) || v < 0)))
      throw new Error("fleet_targets_invalid");
    return { year: TargetYearSchema.parse(row.year), salesId: IdSchema.parse(row.salesId), revision: RevisionSchema.parse(Number(row.revision)), targets };
  }
  private async registryCount(query: Parameters<Tx["$queryRaw"]>[0]) {
    const rows = await this.tx.$queryRaw<Array<{ total: number | bigint }>>(query), value = Number(rows[0]?.total);
    if (rows.length !== 1 || !Number.isSafeInteger(value) || value < 0) throw new Error("fleet_count_invalid");
    return value;
  }
}
