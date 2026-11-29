/** Current tenant capability observation under the original configuration principal.
 * Reads original evidence only; never creates scope, probes or decrypts a credential. */
import type { Prisma, PrismaClient } from '@prisma/client';
import { requestFingerprint as hash } from '@rental-os/platform-contracts/request-fingerprint';
import type { AiTenantModelDevelopment } from '@rental-os/platform-contracts/ai-model-development';
import { ModelGatewayError, ProviderCapabilityReader, capabilityNameSchema, capabilityVerificationSchema,
  capabilityProfileFingerprint } from '@rental-os/platform-server/ai-gateway';
import type { TenantConfigurationTransactionParticipant } from '../tenant-configuration-transactions';
import { readStoredTenantModelConfiguration } from '../runtime/tenant-model-config.repository';
import { AiModelConfigurationRevisionConflictError, tenantModelMode } from '../runtime/model-config-compatibility';
import { parseAiProviderProfileRecord } from '../runtime/provider-profile.repository';
import { aiPersistenceScopeColumns } from '../runtime/persistence-scope';
import { PrismaTextCapabilityEvidenceReader, type TextProbeEvidenceDatabase } from './text-capability-evidence.reader';
import { listCapabilityEvidence } from './provider-capability-evidence';

export type TenantModelDevelopmentDatabase = TextProbeEvidenceDatabase & Pick<PrismaClient,
  'aiTenantModelConfiguration' | 'aiScope' | 'aiProviderProfile' | 'aiProviderCapabilityEvidence'>;
export async function readTenantModelDevelopment(db: TenantModelDevelopmentDatabase,
  participant: TenantConfigurationTransactionParticipant<Prisma.TransactionClient>,
  context: { tenantId: string; actorId: string }, expectedRevision: number, signal?: AbortSignal): Promise<AiTenantModelDevelopment> {
  const denied = () => new ModelGatewayError('FORBIDDEN');
  const current = () => db.$transaction(async tx => {
    const lease = await participant.begin(tx, context);
    try {
      const selected = await readStoredTenantModelConfiguration(tx, context.tenantId);
      if (!selected || selected.tenantId !== context.tenantId) throw new ModelGatewayError('CONFIG_INVALID');
      if (selected.revision !== expectedRevision) throw new AiModelConfigurationRevisionConflictError();
      const columns = aiPersistenceScopeColumns({ kind: 'tenant', tenantId: context.tenantId });
      const scope = await tx.aiScope.findUnique({ where: { scopeKey: columns.scopeKey } });
      if (scope && Object.entries(columns).some(([key, value]) => scope[key as keyof typeof scope] !== value)) throw denied();
      const row = scope && tenantModelMode(selected) === 'tenant_managed' ? await tx.aiProviderProfile.findFirst({ where: {
        scopeId: scope.id, scopeKind: 'TENANT', profileKey: 'default', serviceMode: 'tenant_managed' } }) : null;
      const profile = row ? parseAiProviderProfileRecord(row) : null;
      if (profile && (profile.scopeId !== scope!.id || profile.scopeKind !== 'TENANT' || profile.serviceMode !== 'tenant_managed'
        || profile.profileKey !== 'default' || profile.role !== 'DEFAULT' || profile.configRevision !== expectedRevision)) throw denied();
      return { selectedHash: hash(selected), mode: tenantModelMode(selected), profile };
    } finally {
      // A missing row or stale revision still leaves through the same current
      // authority check; neither is permission to fall back to a root read.
      try { await lease.revalidate(); if (signal?.aborted) throw denied(); }
      finally { lease.close(); }
    }
  }, { isolationLevel: 'Serializable', maxWait: 2500, timeout: 5000 });
  const before = await current(), profile = before.profile;
  if (!profile) {
    if (hash(await current()) !== hash(before)) throw denied();
    return { state: 'unavailable', reason: before.mode !== 'tenant_managed' ? 'tenant_profile_not_selected' : 'profile_not_recorded',
      configurationRevision: expectedRevision, observedAt: new Date().toISOString(), execution: 'read_only_no_probe_or_dispatch' };
  }
  const repository = { list: listCapabilityEvidence.bind(null, db) }, rows = await repository.list(profile);
  if (rows.some(row => row.observedRevision > profile.configRevision)) throw denied();
  const reader = new ProviderCapabilityReader(repository, { liveEvidenceVerifier: new PrismaTextCapabilityEvidenceReader(db) });
  const enabled = profile.enabled && profile.disabledAt === null;
  const preflight = enabled ? await reader.preflight(profile, capabilityNameSchema.options) : null;
  const items = capabilityNameSchema.options.map(capability => {
    const row = rows.find(value => value.capability === capability), proof = capabilityVerificationSchema.safeParse(row?.details?.verification);
    return { capability, allowed: profile.allowedCapabilities.includes(capability), readiness: !enabled ? 'configuration_disabled' as const
      : preflight && profile.allowedCapabilities.includes(capability) && !preflight.missing.includes(capability)
        ? 'verified_supported' as const : 'unverified' as const,
      recorded: row ? { status: row.status, source: row.source, observedRevision: row.observedRevision,
        checkedAt: row.checkedAt.toISOString(), expiresAt: row.expiresAt?.toISOString() ?? null,
        mode: proof.success ? proof.data.evidence : 'not_attested' as const,
        applicability: row.observedRevision === profile.configRevision ? 'current_configuration' as const : 'historical_configuration' as const } : null };
  });
  const latest = await repository.list(profile), after = await current();
  if (signal?.aborted || hash(rows) !== hash(latest) || hash(before) !== hash(after)
    || !after.profile || capabilityProfileFingerprint(after.profile) !== capabilityProfileFingerprint(profile)) throw denied();
  const now = new Date();
  for (const item of items) if (item.readiness === 'verified_supported' && (!item.recorded?.expiresAt
    || Date.parse(item.recorded.expiresAt) <= now.getTime() || Date.parse(item.recorded.checkedAt) > now.getTime())) item.readiness = 'unverified';
  return { state: 'observed', evidence: { profileId: profile.id, configurationRevision: expectedRevision, enabled,
    observedAt: now.toISOString(), items, execution: 'read_only_no_probe_or_dispatch', admission: 'not_granted' } };
}
