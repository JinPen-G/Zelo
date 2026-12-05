/** 只投影原候选的两份锁定快照；不查询当前目录、不授予权限或推断实际迁移／回退成功。 */
import { coreDeploymentHostVersions, corePermissionCode, isCoreVersionSupported,
  type CoreDataContract, type CoreVersionRange } from "@rental-os/core-contracts";
import type { CorePackagePreparationPlan } from "@rental-os/platform-core-host/core-package-preparation/protocol";

export const candidateVersionRange = (range: CoreVersionRange) => `${range.minInclusive} ≤ v < ${range.maxExclusive}`;

export function reviewCorePackageCandidate(plan: CorePackagePreparationPlan) {
  const { base, candidate } = plan;
  const previousCores = new Map(base.cores.map(core => [core.manifest.id, core.manifest]));
  const previousCapabilities = new Map((base.dataCapabilities ?? []).map(capability => [capability.id, capability]));
  const modules: Array<{ id: string; name: string; version: string; previousVersion?: string;
    data: CoreDataContract; previousData?: CoreDataContract }> = [
    { id: "platform", name: "platform", version: candidate.platform.versions.platform,
      previousVersion: base.platform.versions.platform, data: candidate.platform.data, previousData: base.platform.data },
    ...candidate.cores.map(({ manifest }) => ({ id: `core:${manifest.id}`, name: manifest.name, version: manifest.version,
      previousVersion: previousCores.get(manifest.id)?.version, data: manifest.data, previousData: previousCores.get(manifest.id)?.data })),
    ...(candidate.dataCapabilities ?? []).map(capability => ({ id: `platform-capability:${capability.id}`, name: capability.id,
      version: capability.version, previousVersion: previousCapabilities.get(capability.id)?.version,
      data: capability.data, previousData: previousCapabilities.get(capability.id)?.data }))
  ];
  const changeOrder = { added: 0, removed: 1, renamed: 2, retained: 3 };
  const permissions = candidate.cores.flatMap(({ manifest }) => {
    const previous = new Map(previousCores.get(manifest.id)?.permissions.map(permission => [corePermissionCode(manifest.id, permission), permission]));
    const next = new Map(manifest.permissions.map(permission => [corePermissionCode(manifest.id, permission), permission]));
    return [...new Set([...next.keys(), ...previous.keys()])].map(code => {
      const before = previous.get(code), after = next.get(code);
      return { code, coreId: manifest.id, coreName: manifest.name, before: before?.name, after: after?.name,
        change: !before ? "added" as const : !after ? "removed" as const
          : before.name !== after.name ? "renamed" as const : "retained" as const };
    });
  }).sort((left, right) => changeOrder[left.change] - changeOrder[right.change]);
  // 原预检保证历史链按原顺序保留；这里比较快照前缀，绝不把清单差异称为数据库待执行账。
  const data = modules.map(module => ({ ...module,
    historyMatches: (module.previousData?.migrations ?? []).every((migration, index) => {
      const next = module.data.migrations[index];
      return next?.id === migration.id && next.file === migration.file && next.sha256 === migration.sha256;
    }),
    previousReadsCandidate: module.previousData ? isCoreVersionSupported(module.data.version, module.previousData.readable) : undefined
  }));
  const migrations = data.flatMap(module => module.historyMatches
    ? module.data.migrations.slice(module.previousData?.migrations.length ?? 0).map((migration, index) => ({ ...migration,
      key: `${module.id}:${migration.id}`, owner: module.id, name: module.name,
      order: (module.previousData?.migrations.length ?? 0) + index + 1 })) : []);
  const host = coreDeploymentHostVersions(candidate);
  const requirements: Array<{ id: string; owner: string; field: string; expected: string; actual?: string }> = [];
  const add = (owner: string, field: string, expected: CoreVersionRange | string, actual?: string) => {
    requirements.push({ id: `${owner}:${field}`, owner, field,
      expected: typeof expected === "string" ? expected : candidateVersionRange(expected), actual });
  };
  for (const { manifest } of candidate.cores) {
    const owner = `core:${manifest.id}`;
    add(owner, "platform", manifest.compatibility.platform, host.platform);
    add(owner, "contract", manifest.compatibility.contract, host.contract);
    add(owner, "node", manifest.runtime.node, host.node);
    for (const required of manifest.requires)
      add(owner, `capability:${required.capability}`, required.version,
        Object.hasOwn(host.capabilities, required.capability) ? host.capabilities[required.capability] : undefined);
  }
  for (const capability of candidate.dataCapabilities ?? []) {
    const owner = `platform-capability:${capability.id}`;
    add(owner, "platform", capability.compatibility.platform, host.platform);
    add(owner, "contract", capability.compatibility.contract, host.contract);
    add(owner, "node", capability.runtime.node, host.node);
    add(owner, "data:platform", capability.prerequisites.platform, candidate.platform.data.version);
    for (const required of capability.prerequisites.cores) {
      const core = candidate.cores.find(pin => pin.manifest.id === required.coreId)?.manifest;
      add(owner, `data:core:${required.coreId}`, required.version, core?.data.version);
      for (const migration of required.migrations ?? [])
        add(owner, `migration:${required.coreId}:${migration.id}`, migration.sha256,
          core?.data.migrations.find(entry => entry.id === migration.id)?.sha256);
    }
  }
  return { modules, permissions, data, migrations, requirements };
}
