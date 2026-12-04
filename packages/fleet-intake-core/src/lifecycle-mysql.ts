/** 从宿主绑定句柄取得的同一事务，只读首次设置并插入两条初始业务事实。 */
import type { CoreHostSqlTransaction } from "@rental-os/core-host/mysql";
import { IdSchema, MemberProfileSchema, type FleetMemberProfile } from "./contracts";
import { FleetIntakeError } from "./errors";
import { FleetConfigurationSchema, type FleetConfiguration, type FleetInitializationRepository } from "./server";

export class MysqlFleetInitialization implements FleetInitializationRepository {
  private readonly tenantId: string;
  constructor(private readonly tx: CoreHostSqlTransaction, tenantId: string) { this.tenantId = IdSchema.parse(tenantId); }
  async configuration(): Promise<FleetConfiguration | undefined> {
    const rows = await this.tx.$queryRaw<Array<{ tenantId: string; revision: bigint | number; createdBy: string; createdAt: Date }>>`
      SELECT tenant_id AS tenantId, revision, created_by AS createdBy, created_at AS createdAt
      FROM core_fleet_intake_settings WHERE tenant_id=${this.tenantId}`;
    if (!rows.length) return;
    if (rows.length !== 1 || rows[0].tenantId !== this.tenantId) throw new Error("fleet_configuration_scope_mismatch");
    return FleetConfigurationSchema.parse({ ...rows[0], revision: Number(rows[0].revision), createdAt: rows[0].createdAt.toISOString() });
  }
  async initialize(configuration: FleetConfiguration, administrator: FleetMemberProfile): Promise<void> {
    const config = FleetConfigurationSchema.parse(configuration), member = MemberProfileSchema.parse(administrator);
    if (config.tenantId !== this.tenantId || config.revision !== 1 || config.createdBy !== member.memberId
      || member.revision !== 1 || member.role !== "admin" || !member.active || !member.canViewAllQuotes
      || member.directorId !== null || member.executiveId !== null || member.directSupervisorId !== null || member.region !== "")
      throw new FleetIntakeError("denied", "首次設定或管理員關聯不符合目前範圍。");
    // 不用upsert：公共父锁之外仍由唯一键拒绝重复初始化，不覆盖任何历史。
    const settings = await this.tx.$executeRaw`INSERT INTO core_fleet_intake_settings (tenant_id, revision, created_by, created_at)
      VALUES (${this.tenantId}, ${config.revision}, ${config.createdBy}, ${new Date(config.createdAt)})`;
    if (settings !== 1) throw new Error("fleet_initialization_settings_not_inserted");
    const members = await this.tx.$executeRaw`INSERT INTO core_fleet_intake_members (tenant_id, member_id, data)
      VALUES (${this.tenantId}, ${member.memberId}, ${JSON.stringify(member)})`;
    if (members !== 1) throw new Error("fleet_initialization_member_not_inserted");
  }
}
