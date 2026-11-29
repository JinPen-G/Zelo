/** Read-only model development evidence. Uses the original capability projection;
 * no candidate credential, probe, policy change or execution grant is accepted. */
import { AI_USAGE_DRAFT_SCHEMAS, type AiPlatformModelCapabilityObservationDraft } from './ai-usage';
import { leafClosed as obj, leafEnum as choice, leafInt as int, leafTime as time } from './ai-leaf-schema';

export const AI_TENANT_MODEL_DEVELOPMENT = Object.freeze({
  path: '/ai-native/model-settings/capabilities', method: 'capabilities', permission: 'system:params:manage',
  request: obj({ expectedRevision: int(1, 4294967294) }),
  response: { oneOf: [
    obj({ state: choice('observed'), evidence: AI_USAGE_DRAFT_SCHEMAS.AiPlatformModelCapabilityObservationDraft }),
    obj({ state: choice('unavailable'), reason: choice('tenant_profile_not_selected', 'profile_not_recorded'),
      configurationRevision: int(1, 4294967294), observedAt: time, execution: choice('read_only_no_probe_or_dispatch') })
  ] }
});
export type AiTenantModelDevelopment = { state: 'observed'; evidence: AiPlatformModelCapabilityObservationDraft }
  | { state: 'unavailable'; reason: 'tenant_profile_not_selected' | 'profile_not_recorded'; configurationRevision: number;
    observedAt: string; execution: 'read_only_no_probe_or_dispatch' };
