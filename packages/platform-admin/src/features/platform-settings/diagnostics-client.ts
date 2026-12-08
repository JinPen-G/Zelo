/** 正式脱敏诊断的唯一读取。只接收当前维护投影，时效沿原doctor消费者；不执行修复。 */
import { assertPlatformDiagnosticSnapshot, PLATFORM_DIAGNOSTICS_PATH,
  type PlatformDiagnosticSnapshot } from "@rental-os/platform-contracts/diagnostics";
import type { AdminRuntime } from "../../runtime";

export async function readPlatformDiagnostics(request: AdminRuntime["request"], signal?: AbortSignal): Promise<PlatformDiagnosticSnapshot> {
  const snapshot = await request<unknown>(`${PLATFORM_DIAGNOSTICS_PATH}?limit=200`, { signal });
  assertPlatformDiagnosticSnapshot(snapshot);
  if (snapshot.projection.audience !== "maintainer") throw new Error("diagnostic_maintenance_projection_required");
  const age = Date.now() - Date.parse(snapshot.observedAt);
  if (age < -30000 || age > 60000) throw new Error("diagnostic_snapshot_stale");
  return snapshot;
}
