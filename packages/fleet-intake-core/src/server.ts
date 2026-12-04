/** 首次配置只消费公共绑定事务；不创建账户或授予公共权限，不在运行时执行DDL。 */
import { z } from "zod";
import { CoreBindingSchema, CoreOperationReferenceSchema, defineCoreInitializer, isCoreVersionSupported,
  type CoreBinding, type CoreScopeReference, type CoreScopeRequest, type CoreServerContribution, type CoreTransaction } from "@rental-os/core-contracts";
import { IdSchema, MemberProfileSchema, RevisionSchema, type FleetMemberProfile } from "./contracts";
import { FleetIntakeError } from "./errors";
import { FLEET_INTAKE_CORE_ID as ID, FLEET_INTAKE_CORE_VERSION as VERSION,
  FLEET_INTAKE_DATA_VERSION as DATA, FLEET_INTAKE_DATA_READABLE as READABLE } from "./identity";

export const FleetInitializationSchema = z.object({ administratorEmail: z.string().trim().email().max(320) }).strict();
export const FleetConfigurationSchema = z.object({ tenantId: IdSchema, revision: RevisionSchema,
  createdBy: IdSchema, createdAt: z.string().datetime() }).strict();
export type FleetConfiguration = z.infer<typeof FleetConfigurationSchema>;
export interface FleetInitializationRepository {
  configuration(): Promise<FleetConfiguration | undefined>;
  /** 两行只在同一有效Core绑定事务中插入，不更新已存在配置/管理员。 */
  initialize(configuration: FleetConfiguration, administrator: FleetMemberProfile): Promise<void>;
}
export interface FleetServerAuthority {
  resolveAuthorizedBinding(request: CoreScopeRequest): Promise<CoreBinding | undefined>;
  readConfiguration(binding: CoreBinding): Promise<FleetConfiguration | undefined>;
  initializationRepository(transaction: CoreTransaction, scope: CoreScopeReference): FleetInitializationRepository;
  assessRemoval?: CoreServerContribution["assessRemoval"];
}
function readable(value: CoreBinding): CoreBinding | undefined {
  const result = CoreBindingSchema.safeParse(value);
  return result.success && result.data.coreId === ID && !result.data.container
    && isCoreVersionSupported(result.data.dataVersion, READABLE) ? result.data : undefined;
}
export function createFleetIntakeServer(authority: FleetServerAuthority, clock: () => Date = () => new Date()): CoreServerContribution {
  return {
    coreId: ID, implementationVersion: VERSION,
    async resolveScope(request) {
      if (request.principal.audience !== "operator" || request.scope.coreId !== ID || request.scope.container
        || request.scope.tenantId !== request.principal.tenantId) return { status: "denied" };
      const resolved = await authority.resolveAuthorizedBinding(request);
      if (!resolved) return { status: "unbound" };
      const binding = readable(resolved);
      return binding?.tenantId === request.principal.tenantId ? { status: "resolved", binding } : { status: "denied" };
    },
    async readReadiness(value) {
      const binding = readable(value);
      if (!binding) return { status: "unavailable", code: "fleet_data_version", message: "車隊進件綁定或資料版本不符。" };
      try {
        const config = FleetConfigurationSchema.safeParse(await authority.readConfiguration(binding));
        if (!config.success || config.data.tenantId !== binding.tenantId)
          return { status: "unavailable", code: "fleet_configuration_missing", message: "車隊進件尚未完成首次設定。" };
        return { status: "ready" };
      } catch {
        return { status: "unavailable", code: "fleet_configuration_unavailable", message: "目前無法核實車隊進件設定。" };
      }
    },
    initialization: defineCoreInitializer(FleetInitializationSchema, async (context, input) => {
      const binding = readable(context.binding), operation = CoreOperationReferenceSchema.safeParse(context.operation);
      if (!binding || binding.tenantId !== context.principal.tenantId || context.principal.audience !== "operator"
        || binding.dataVersion !== DATA || binding.revision !== 1 || !operation.success
        || operation.data.coreId !== ID || operation.data.tenantId !== binding.tenantId || operation.data.container
        || operation.data.action !== "initialize" || operation.data.implementationVersion !== VERSION)
        throw new FleetIntakeError("denied", "初始化主體、綁定與原操作範圍不符。");
      const store = authority.initializationRepository(context.transaction, { coreId: ID, tenantId: binding.tenantId });
      if (await store.configuration()) throw new FleetIntakeError("conflict", "車隊進件已完成首次設定，不能覆寫。");
      const configuration = FleetConfigurationSchema.parse({ tenantId: binding.tenantId, revision: 1,
        createdBy: context.principal.subjectId, createdAt: clock().toISOString() });
      const administrator = MemberProfileSchema.parse({ memberId: context.principal.subjectId, role: "admin", active: true,
        canViewAllQuotes: true, revision: 1, email: input.administratorEmail,
        directorId: null, executiveId: null, directSupervisorId: null, region: "" });
      await store.initialize(configuration, administrator);
    }),
    ...(authority.assessRemoval ? { assessRemoval: authority.assessRemoval.bind(authority) } : {})
  };
}
