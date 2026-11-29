/** 协作管理沿唯一后台会话；修改只提交一次，unknown只核原操作或原步骤。 */
import { useMemo } from "react";
import type { AuthUser } from "@rental-os/platform-contracts";
import type { CollaborationDefinition, CollaborationMapping, CollaborationRun, CollaborationReference,
  SaveCollaborationMapping } from "@rental-os/core-contracts/collaboration";
import { COLLABORATION_HTTP_PATH, COLLABORATION_PERMISSION } from "@rental-os/core-contracts/collaboration/http";
import { useAdminRuntime, type AdminRuntime } from "../../runtime";
export const COLLABORATION_PAGE_PATH = "/settings/collaboration";
export interface CollaborationDetail {
  run: CollaborationRun; state: string; steps: Array<{ stepId: string; executionId: string | null; actionKey: string | null;
    state: string; reason: string | null; originalResult: { type: string; id: string } | null;
    recovery: "read_original_result" | "not_dispatched" }>;
}
export function canManageCollaboration(user?: AuthUser) {
  const permissions = user?.tenantMembership?.permissions ?? user?.permissions ?? [];
  return Boolean(user && !user.isSaasAdmin && (permissions.includes("*") || permissions.includes(COLLABORATION_PERMISSION)));
}
export function createCollaborationApi(request: AdminRuntime["request"]) {
  const read = <T>(path: string, params?: unknown, signal?: AbortSignal) => request<T>(COLLABORATION_HTTP_PATH + path, { params, signal });
  const write = <T>(path: string, data: unknown) => request<T>(COLLABORATION_HTTP_PATH + path, { method: "post", data, retryAuthentication: false });
  return {
    catalog: (signal?: AbortSignal) => read<{ definitions: CollaborationDefinition[] }>("/catalog", undefined, signal),
    runs: (cursor?: string, signal?: AbortSignal) => read<{ rows: CollaborationRun[]; nextCursor: string | null }>("/runs", { cursor }, signal),
    detail: (id: string, signal?: AbortSignal) => read<CollaborationDetail>(`/runs/${encodeURIComponent(id)}`, undefined, signal),
    mappings: (input: { definitionId: string; definitionVersion: number; source: CollaborationReference; cursor?: string }) =>
      write<{ rows: CollaborationMapping[]; nextCursor: string | null; conflict: boolean }>("/mappings/query", input),
    mapping: (id: string, signal?: AbortSignal) => read<{ mapping: CollaborationMapping; observations: unknown }>(`/mappings/${encodeURIComponent(id)}`, undefined, signal),
    save: (input: SaveCollaborationMapping) => write<CollaborationMapping>("/mappings", input),
    receipt: (id: string) => read<{ state: "unknown" | "recorded"; operationId: string; mapping?: CollaborationMapping }>(`/mapping-operations/${encodeURIComponent(id)}`),
    history: (id: string) => write<{ rows: CollaborationMapping[]; nextRevision: number | null }>(`/mappings/${encodeURIComponent(id)}/history`, {}),
    select: (id: string, input: { revision: number; mappingId: string; mappingRevision: number }) => write<CollaborationRun>(`/runs/${encodeURIComponent(id)}/mapping`, input),
    step: (id: string, stepId: string, action: "resume" | "reconcile") => write<unknown>(`/runs/${encodeURIComponent(id)}/step`, { stepId, action })
  };
}
export function useCollaborationApi() {
  const runtime = useAdminRuntime(); return useMemo(() => createCollaborationApi(runtime.request), [runtime]);
}
