/** 当前权限下的诊断投影。维护者沿原会话/角色锁，业务对象沿所属服务的原 ACL。
 * 不新增凭据权威、不从历史关联/客户端范围授予权限，也不修复或执行观察到的操作。 */
import { ForbiddenException } from "@nestjs/common";
import type { SystemUserRow } from "@rental-os/platform-contracts";
import { assertPlatformDiagnosticSnapshot, DIAGNOSTIC_LAYERS, PLATFORM_DIAGNOSTICS_FORMAT,
  PLATFORM_DIAGNOSTICS_PERMISSION, type DiagnosticLayer, type DiagnosticObjectSnapshot,
  type PlatformDiagnosticSnapshot } from "@rental-os/platform-contracts/diagnostics";
import { PlatformPrincipalAuthority } from "../modules/platform/platform-principal.authority";
import type { PlatformAuthTransaction } from "../modules/platform/platform-auth-data-store";
import { hasEffectivePermission } from "../permission-match";
import { PlatformDiagnosticRecorder, type DiagnosticReference } from "./recorder";

export interface PlatformDiagnosticsHost<Tx extends PlatformAuthTransaction> {
  recorder: PlatformDiagnosticRecorder;
  /** 同一真实数据库与原账号仓储；不能另接诊断专用身份库或缓存角色。 */
  transaction<T>(work: (transaction: Tx) => Promise<T>): Promise<T>;
  principals: PlatformPrincipalAuthority<Tx>;
  source: PlatformDiagnosticSnapshot["source"];
  runtimeSettings?: PlatformDiagnosticSnapshot["runtimeSettings"];
  /** 只读原来源。未装配/无证据返回缺项；禁止探针发业务动作或初始化数据库。 */
  readLayers(transaction: Tx): Promise<readonly DiagnosticLayer[]>;
}
const allowed = (user: SystemUserRow) => user.isSaasAdmin === true
  && hasEffectivePermission(user.permissions, PLATFORM_DIAGNOSTICS_PERMISSION);

export class PlatformDiagnosticsApplication<Tx extends PlatformAuthTransaction = PlatformAuthTransaction> {
  constructor(private readonly host: PlatformDiagnosticsHost<Tx>) {}

  async read(limit = 100): Promise<PlatformDiagnosticSnapshot> {
    const actor = this.host.principals.current();
    return this.host.transaction(async transaction => {
      const lease = await this.host.principals.lock(transaction, actor, actor.tenantId);
      if (!allowed(lease.user)) throw new ForbiddenException("诊断需要当前 SaaS 维护权限");
      const observed = await this.host.readLayers(transaction);
      if (new Set(observed.map(item => item.layer)).size !== observed.length) throw new Error("diagnostic_layer_duplicate");
      const layers: DiagnosticLayer[] = DIAGNOSTIC_LAYERS.map(layer => observed.find(item => item.layer === layer)
        ?? { layer, state: "not_checked", reason: "host_observation_required", evidence: "none", observedAt: null });
      const result: PlatformDiagnosticSnapshot = { format: PLATFORM_DIAGNOSTICS_FORMAT, observedAt: new Date().toISOString(),
        instanceId: this.host.recorder.instanceId, projection: { audience: "maintainer", currentAuthority: "revalidated",
          historicalAccess: false, executionGranted: false }, source: { ...this.host.source }, layers,
        ...(this.host.runtimeSettings ? { runtimeSettings: structuredClone(this.host.runtimeSettings) } : {}),
        ...this.host.recorder.read({ mode: "maintainer" }, limit) };
      assertPlatformDiagnosticSnapshot(result);
      if (!allowed(await lease.revalidate())) throw new ForbiddenException("诊断返回前维护权限已变化");
      return result;
    });
  }
}

/** 06/02等消费者在原对象读取事务内供给有限引用和末次复权；没有独立按脱敏 ID 查询的匿名出口。 */
export async function readAuthorizedObjectDiagnostics(recorder: PlatformDiagnosticRecorder, authority: {
  withAccess<T>(read: (lease: { references: readonly DiagnosticReference[]; revalidate(): Promise<void> }) => Promise<T>): Promise<T>
}, limit = 100): Promise<DiagnosticObjectSnapshot> {
  return authority.withAccess(async lease => {
    const result = recorder.read({ mode: "authorized_object", references: lease.references }, limit);
    await lease.revalidate();
    return { format: PLATFORM_DIAGNOSTICS_FORMAT, observedAt: new Date().toISOString(), projection: {
      audience: "authorized_object", currentAuthority: "revalidated", historicalAccess: false, executionGranted: false
    }, observations: result.observations, truncated: result.coverage.truncated };
  });
}
