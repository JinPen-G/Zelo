'use strict';
/** 旧同仓开发锁只记录 Prisma 输入。这里准备独立普通 v1 候选，并只读核对成对的恢复材料。 */
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { createRequire } = require('node:module');
const { isDeepStrictEqual } = require('node:util');
const pack = require('./package-rental-host.cjs');

const root = path.resolve(__dirname, '..');
const legacyDirectory = path.join(root, 'apps/rental-api/prisma-development');
const legacyLock = path.join(legacyDirectory, 'core.deployment.lock.json');
const development = path.join(root, 'output/development');
const receiptPath = path.join(development, 'workspace.json');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const encode = value => Buffer.from(JSON.stringify(value, null, 2) + '\n');
const platformBaselineFormat = 'zelo-development-platform-baseline-1';
const rentalBaselineFormat = 'zelo-development-rental-baseline-1';
const observationFormat = 'zelo-activation-baseline-observation-1';
const activationContractFile = 'packages/core-contracts/dist/capability-activation.js';
const samePath = (value, expected) => typeof value === 'string' && path.isAbsolute(value) && path.relative(expected, value) === '';
const jsonInput = file => {
  if (path.resolve(file).split(path.sep).some(part => /^\.env(?:\.|$)/iu.test(part)))
    throw Error('安装账与部署锁输入不能是环境配置');
  return pack.readOrdinary(file, 8 * 1024 * 1024);
};

function readLegacyWorkspace() {
  const { CoreDeploymentLockSchema } = require('@rental-os/core-contracts');
  const previousBytes = jsonInput(legacyLock), previous = CoreDeploymentLockSchema.parse(JSON.parse(previousBytes));
  const receiptBytes = jsonInput(receiptPath), receipt = JSON.parse(receiptBytes);
  if (receipt.format !== 'zelo-source-development-1' || receipt.release !== false || !samePath(receipt.sourceRoot, root)
    || !samePath(receipt.lock, legacyLock) || receipt.baseCommit !== previous.platform.source.commit
    || receipt.platform !== previous.platform.versions.platform || !/^[a-f\d]{64}$/u.test(receipt.sourceSha256 ?? '')
    || !Number.isFinite(Date.parse(receipt.generatedAt)) || previous.dataCapabilities?.length
    || previous.cores[0]?.manifest.id !== 'rental' || !previous.cores.some(({ manifest }) => manifest.id === 'crm')
    || !isDeepStrictEqual(receipt.cores, previous.cores.map(({ manifest }) => ({ id: manifest.id, version: manifest.version,
      dataVersion: manifest.data.version, migrations: manifest.data.migrations.length })))
    || !isDeepStrictEqual(receipt.packageSha256, Object.fromEntries(previous.cores.map(({ manifest, sha256 }) => [manifest.id, sha256]))))
    throw Error('旧开发锁缺同工作区原生成记录，或原底座与 Core 选择已经变化');
  const prisma = pack.readTree(path.join(root, 'apps/platform-api/prisma'), () => true);
  const prismaSha256 = hash([...prisma].sort(([left], [right]) => left.localeCompare(right))
    .map(([file, bytes]) => file + '\0' + hash(bytes)).join('\n'));
  if (prismaSha256 !== previous.platform.sha256) throw Error('现存 Prisma 原字节不能复算旧开发摘要');
  for (const migration of previous.platform.data.migrations)
    if (hash(prisma.get(migration.file.slice('prisma/'.length)) ?? Buffer.alloc(0)) !== migration.sha256)
      throw Error('旧开发锁的公共迁移原文变化：' + migration.id);
  return { previous, previousBytes, receiptSha256: hash(receiptBytes), prisma, prismaSha256 };
}

function inspectLegacyPlatformBaseline(options = {}) {
  const { previous, previousBytes, receiptSha256, prisma, prismaSha256 } = readLegacyWorkspace();
  const archives = pack.selectPreviousCoreArchives(previous, options);
  const packages = [];
  const corePackages = previous.cores.map(pin => {
    const archive = archives.get(pin.manifest.id);
    try {
      const selected = pack.readFixedCorePackage(root, pin, archive);
      if (options.observerTree !== undefined) packages.push(selected);
      return { coreId: pin.manifest.id, sha256: pin.sha256, state: 'verified', source: archive ? 'archive' : 'workspace', files: selected.files.size };
    } catch {
      return { coreId: pin.manifest.id, sha256: pin.sha256, state: 'unavailable', source: archive ? 'archive' : 'workspace' };
    }
  });
  const verified = corePackages.every(core => core.state === 'verified');
  let observer;
  if (verified && options.observerTree !== undefined) {
    const { createLegacyBaselineReader } = require('./rental-host-activation.cjs');
    if (previous.platform.versions.node !== process.versions.node) throw Error('当前 Node 版本与所选原普通锁不同');
    const expectedSchema = pack.readOrdinary(path.join(legacyDirectory, 'schema.prisma')).toString('utf8');
    createLegacyBaselineReader({ observerTree: options.observerTree, previous, prisma, expectedSchema, corePackages: packages });
    observer = { status: 'loaded', tree: options.observerTree };
  }
  const latest = readLegacyWorkspace();
  if (!previousBytes.equals(latest.previousBytes) || receiptSha256 !== latest.receiptSha256)
    throw Error('预检期间原开发锁或普通运行材料已变化，请重新检查');
  return { status: 'legacy_prisma_only', deployment: 'not-prepared', lockSha256: hash(previousBytes), receiptSha256,
    prismaSha256, platformVersion: previous.platform.versions.platform, baseCommit: previous.platform.source.commit,
    migrationCount: previous.platform.data.migrations.length, cores: previous.cores.map(({ manifest }) => manifest.id),
    corePackages, ...(observer && { observer }), next: verified ? 'capture-platform-baseline' : null };
}

async function readFixedPlatformSource(source) {
  const { readPlatformSourceFromGit, packPlatformSource } = require('@rental-os/core-contracts/platform-source');
  const names = ['GIT_NO_LAZY_FETCH', 'GIT_NO_REPLACE_OBJECTS'];
  const values = names.map(name => process.env[name]);
  for (const name of names) process.env[name] = '1';
  let fixed;
  try { fixed = await readPlatformSourceFromGit(root, source); }
  finally {
    names.forEach((name, index) => {
      if (values[index] === undefined) delete process.env[name]; else process.env[name] = values[index];
    });
  }
  return { fixed, archive: packPlatformSource(fixed) };
}

async function readPinnedPlatformArchive(previous, previousPath, archivePath) {
  const { CORE_ARCHIVE_LIMITS, matchesInstalledCoreArchive, readCoreArchive } = require('@rental-os/core-contracts/archive');
  if (samePath(previousPath, legacyLock)) {
    let legacy;
    try { legacy = readLegacyWorkspace(); } catch { /* Standard locks still follow the exact archive check. */ }
    if (legacy && isDeepStrictEqual(legacy.previous, previous))
      throw Error('所选开发锁只含 Prisma 原摘要。先用 prepare-platform-baseline 准备独立普通 v1 升级，再从实际已采用的标准锁准备 v3。');
  }
  let archive;
  if (archivePath) archive = pack.readOrdinary(archivePath, CORE_ARCHIVE_LIMITS.totalBytes);
  else {
    const material = await readFixedPlatformSource(previous.platform.source);
    archive = material.archive.bytes;
    if (hash(archive) !== previous.platform.sha256 && matchesInstalledCoreArchive(material.fixed.files, previous.platform.sha256)) {
      // 原归档合同仅允许历史 Linux/Windows gzip 的 OS 字节差异；交付仍回读完整原 SHA。
      archive = Buffer.from(archive);
      archive[9] = archive[9] === 3 ? 10 : 3;
    }
  }
  if (hash(archive) !== previous.platform.sha256)
    throw Error(archivePath ? '所提供完整底座归档与原 v1 pin 不同。'
      : '从原固定源码重制的归档与原 v1 pin 不同。保留原锁并核对原归档；若为旧开发材料，先检查编译所在工作区的旧基线。');
  return { archive, platformFiles: readCoreArchive(archive, previous.platform.sha256).files };
}

function readActivationObservation(file, previousLockSha256, requireLockWitness = false) {
  const bytes = jsonInput(file), value = JSON.parse(bytes);
  const keys = Object.keys(value ?? {}).sort().join(',');
  const captured = keys === 'format,lockSha256,observed,originalMigrations' && value.format === observationFormat;
  if (captured && (!/^[a-f0-9]{64}$/u.test(previousLockSha256 ?? '') || value.lockSha256 !== previousLockSha256))
    throw Error('采集基线与所选原 v1 锁摘要不同，请对当前已采用的普通锁重新采集');
  if (!captured && requireLockWitness) throw Error('此候选须使用与当前已采用普通锁绑定的采集文件');
  if ((!captured && keys !== 'observed,originalMigrations') || !Array.isArray(value?.originalMigrations))
    throw Error('基线输入须为原同事务观察器返回的 originalMigrations 与 observed');
  return { observed: { originalMigrations: value.originalMigrations, observed: value.observed }, baselineSha256: hash(bytes),
    ...(captured ? { baselineLockSha256: value.lockSha256 } : {}) };
}

function originalMigrationHistorySha256(receipts) {
  return hash(encode(receipts));
}

/** 普通前进阶段不执行迁移。重采结果必须保留前一候选记录的同一批原账。 */
function requireOriginalHistoryContinuity(lock, observed, prepared, requireCoreActivationHistory) {
  const receipts = requireCoreActivationHistory(lock, observed);
  if (receipts.length !== prepared.originalHistoryCount
    || originalMigrationHistorySha256(receipts) !== prepared.originalHistorySha256)
    throw Error('采集的原迁移身份与已采用普通候选的原账不同');
  return receipts;
}

function loadCandidateActivationContract(directory) {
  const fromCandidate = createRequire(path.join(directory, 'apps/rental-api/package.json'));
  const file = fromCandidate.resolve('@rental-os/core-contracts/capability-activation');
  if (!samePath(file, path.join(directory, activationContractFile))) throw Error('启用合同须来自所选候选的固定编译产物');
  return fromCandidate(file);
}

function platformBaselineDirectory(candidate) {
  if (!/^[a-z0-9][a-z0-9-]{0,62}$/u.test(candidate ?? '')) throw Error('--candidate 须指定 1–63 字符的小写候选名');
  return path.join(development, 'platform-baseline-' + candidate);
}

function requireForwardPlatformSource(sourceCommit, previous, api) {
  const { readBuildSnapshot } = require('./rental-build-snapshot.cjs');
  const snapshot = readBuildSnapshot(sourceCommit, root, ['package.json', 'package-lock.json']);
  const read = file => JSON.parse(snapshot.files.get(path.join(root, file).split(path.sep).join('/')));
  const version = api.CoreReleaseVersionSchema.parse(read('package.json').version);
  if (api.compareCoreReleaseVersions(version, previous.platform.versions.platform) <= 0)
    throw Error(`原开发锁为 ${previous.platform.versions.platform}。固定底座提交须使用前进版本，不能以同版本更换摘要。`);
  const incompatible = previous.cores.filter(({ manifest }) => !api.isCoreVersionSupported(version, manifest.compatibility.platform));
  if (incompatible.length) throw Error(`底座 ${version} 不在已装 Core 的兼容范围：` + incompatible.map(({ manifest }) => manifest.id).join('、'));
  const lock = read('package-lock.json');
  if (lock.version !== version || lock.packages?.['']?.version !== version)
    throw Error('固定底座根 package.json、npm 锁 version 及 packages[""].version 须声明同一版本');
  return version;
}

/** 普通候选一次只前进一个包，保留其余 pin 与所有原数据。 */
function requireOrdinaryBaselineTransition(previous, current, format) {
  const { compareCoreReleaseVersions } = require('@rental-os/core-contracts');
  const forward = (before, after, beforeVersion, afterVersion) => before.source.repository === after.source.repository
    && compareCoreReleaseVersions(afterVersion, beforeVersion) > 0;
  let valid = !previous.dataCapabilities?.length && !current.dataCapabilities?.length;
  if (format === platformBaselineFormat) {
    const { platform: oldVersion, ...oldRuntime } = previous.platform.versions;
    const { platform: newVersion, ...newRuntime } = current.platform.versions;
    valid &&= isDeepStrictEqual(previous.cores, current.cores) && isDeepStrictEqual(oldRuntime, newRuntime)
      && isDeepStrictEqual(previous.platform.data, current.platform.data)
      && forward(previous.platform, current.platform, oldVersion, newVersion);
  } else if (format === rentalBaselineFormat) {
    const index = previous.cores.findIndex(pin => pin.manifest.id === 'rental');
    const before = previous.cores[index]?.manifest, after = current.cores[index]?.manifest;
    valid &&= before && after?.id === 'rental' && after.entries.ai === 'dist/ai.js'
      && isDeepStrictEqual(previous.platform, current.platform) && previous.cores.length === current.cores.length
      && previous.cores.every((pin, position) => position === index || isDeepStrictEqual(pin, current.cores[position]))
      && isDeepStrictEqual(before.scope, after.scope) && isDeepStrictEqual(before.data, after.data)
      && forward(before, after, before.version, after.version);
  } else valid = false;
  if (!valid) throw Error('普通候选须保留原数据、其他包与顺序，并从同一来源前进所选版本');
}

function readPreparedData(directory) {
  return pack.readTree(directory, file => file === 'core.deployment.lock.json' || file === 'schema.prisma'
    || /^migrations\/(?:migration_lock\.toml|[^/]+\/migration\.sql)$/u.test(file));
}

function requireSamePreparedData(directory, candidateFiles, receipts) {
  const priorFiles = readPreparedData(directory);
  if (priorFiles.size !== candidateFiles.size
    || [...candidateFiles].some(([file, bytes]) => !priorFiles.has(file)
      || file !== 'core.deployment.lock.json' && !Buffer.from(bytes).equals(priorFiles.get(file)))
    || receipts.some(receipt => !priorFiles.has(`migrations/${receipt.migrationName}/migration.sql`)
      || hash(priorFiles.get(`migrations/${receipt.migrationName}/migration.sql`)) !== receipt.checksum))
    throw Error('普通 v1 候选未能逐字节保留原组合 schema、迁移目录和历史账对应关系');
}

async function readVerifiedOrdinaryCandidate(directory, lockSha256, contextSha256, web = false) {
  const { lockFile, contextFile } = require('./rental-host-activation.cjs');
  const lockPath = path.join(directory, lockFile), contextPath = path.join(directory, contextFile);
  const lockBytes = jsonInput(lockPath);
  if (hash(lockBytes) !== lockSha256) throw Error('所选普通候选的锁摘要与指定值不同');
  const contextBytes = jsonInput(contextPath), contextDigest = hash(contextBytes);
  if (contextSha256 !== undefined && contextDigest !== contextSha256) throw Error('所选普通候选的上下文摘要与指定值不同');
  const { launchEnvironment, verifyMaterials } = require('./dev-workspace-ai.cjs');
  const verified = await verifyMaterials(launchEnvironment({}, web, directory, false), web, directory, { publicAi: false });
  const requireUnchanged = () => {
    if (!lockBytes.equals(jsonInput(lockPath)) || !contextBytes.equals(jsonInput(contextPath)))
      throw Error('核对期间所选普通候选的锁或上下文已变化');
  };
  requireUnchanged();
  if (verified.lockSha256 !== lockSha256 || verified.contextSha256 !== contextDigest)
    throw Error('实际核对结果与所选普通候选的锁或上下文不同');
  const pinned = new Map(JSON.parse(contextBytes).files.map(({ file, sha256 }) => [file, sha256]));
  const requirePinned = (file, bytes) => {
    if (hash(bytes) !== pinned.get(file)) throw Error('所选普通候选材料与上下文不同：' + file);
    return bytes;
  };
  return { verified, requireUnchanged, requirePinned };
}

function describeBaseline(output, result, archiveSha256, originalHistoryCount) {
  const { lockFile, contextFile, storageDirectory } = require('./rental-host-activation.cjs');
  const reference = 'platform-' + archiveSha256;
  return { status: 'prepared', deployment: 'pending', directory: output, lock: path.join(output, lockFile),
    lockSha256: result.context.deploymentLockSha256, context: path.join(output, contextFile), contextSha256: hash(result.contextBytes),
    storageRoot: path.join(output, storageDirectory), platformArchive: path.join(output, storageDirectory, 'archives', reference + '.tgz'),
    archiveSha256, reference, originalHistoryCount, pendingMigrations: 0 };
}

function activationReadOnlyUrl(environment) {
  try {
    const parsed = new URL(environment.ZELO_ACTIVATION_BASELINE_DATABASE_URL ?? '');
    if (parsed.protocol !== 'mysql:' || !['127.0.0.1', 'localhost', '[::1]'].includes(parsed.hostname)
      || !parsed.username || !/^\/[^/]+$/u.test(parsed.pathname) || parsed.hash
      || [...parsed.searchParams.keys()].some(key => key.toLowerCase() === 'socket')) throw Error();
    return parsed.href;
  } catch { throw Error('ZELO_ACTIVATION_BASELINE_DATABASE_URL 须为已授权的本机 MySQL 只读连接'); }
}

async function requireReadOnlyConnection(reader) {
  const [session] = await reader.$queryRaw`SELECT CONNECTION_ID() AS connectionId, @@SESSION.transaction_read_only AS readOnly`;
  const id = String(session?.connectionId);
  if (!/^[1-9][0-9]*$/u.test(id) || Number(session?.readOnly) !== 1) throw Error('无法确认 MySQL 会话为只读');
  return id;
}

/** 显式读取本机安装。只向原观察入口提供同事务的读能力，不把连接配置写入输出。 */
async function readActivationDatabase(directory, expectedSchema, observe, environment = process.env) {
  const databaseUrl = new URL(activationReadOnlyUrl(environment));
  databaseUrl.searchParams.set('connection_limit', '1');
  const client = path.join(directory, 'apps/rental-api/generated/client/index.js');
  pack.readOrdinary(client, 32 * 1024 * 1024);
  const actualSchema = pack.readOrdinary(path.join(path.dirname(client), 'schema.prisma')).toString('utf8');
  if (!require('./build-selected-prisma.cjs').samePrismaSchema(actualSchema, expectedSchema))
    throw Error('安装观察须使用与所选锁组合 schema 一致的专属 Client');
  let connection;
  try {
    const { PrismaClient } = require(client);
    connection = new PrismaClient({ datasourceUrl: databaseUrl.href });
    // 本进程的独立会话由服务器限制为只读。若连接池换了连接，先停止采集。
    await connection.$executeRaw`SET SESSION TRANSACTION READ ONLY`;
    const connectionId = await requireReadOnlyConnection(connection);
    return await connection.$transaction(async transaction => {
      if (await requireReadOnlyConnection(transaction) !== connectionId) throw Error('读取期间 MySQL 会话已变化');
      return observe(Object.freeze({ $queryRaw: transaction.$queryRaw.bind(transaction) }));
    }, { isolationLevel: 'RepeatableRead', maxWait: 5000, timeout: 30000 });
  } catch { throw Error('无法核定完整原迁移账与实际物理结构。请核对当前安装、所选 Core 和只读连接权限。'); }
  finally { if (connection) await connection.$disconnect().catch(() => { throw Error('原安装观察连接未正常结束'); }); }
}

/** 操作员显式采集当前普通安装。只有授权的本机连接能进入原同事务读取器。 */
async function capturePlatformBaseline({ name, installed, previousLock, platformArchive, previousRentalPackage, previousCoreArchives,
  sourceCommit, observerTree, lockSha256 }, environment = process.env) {
  if (!/^[a-z0-9][a-z0-9-]{0,62}$/u.test(name ?? '') || !/^[a-f0-9]{64}$/u.test(lockSha256 ?? ''))
    throw Error('须提供基线文件名和实际正在使用的 v1 锁 SHA256');
  if ((installed && previousLock) || (platformArchive && !previousLock)
    || (previousLock && (!path.isAbsolute(previousLock) || !/\.json$/iu.test(previousLock)))
    || (platformArchive && (!path.isAbsolute(platformArchive) || !/\.tgz$/iu.test(platformArchive))))
    throw Error('须选择默认旧开发锁、已采用普通候选或显式标准 v1 锁，只有显式标准锁可指定完整归档');
  if (sourceCommit !== undefined && (installed || previousLock || !/^[a-f0-9]{40}$/u.test(sourceCommit)))
    throw Error('--source-commit 只用于旧开发锁，并须指定完整固定提交');
  if (observerTree !== undefined && (sourceCommit !== undefined || installed || previousLock || !/^[a-f0-9]{40}$/u.test(observerTree)))
    throw Error('--observer-tree 只用于旧开发锁，并须与 --source-commit 二选一');
  const fixedObserver = sourceCommit ?? observerTree;
  if (previousRentalPackage && !fixedObserver) throw Error('旧 Rental 归档须配合固定源码，由同次原读观察器读取');
  if (previousCoreArchives?.length && (installed || (!previousLock && !fixedObserver)))
    throw Error('原 Core 归档只用于显式标准锁或从固定源码读取旧开发锁；已采用候选使用其自带原包');
  const { lockFile, createLegacyBaselineReader } = require('./rental-host-activation.cjs');
  const directory = installed ? platformBaselineDirectory(installed) : root;
  const filename = installed ? path.join(directory, lockFile) : previousLock ?? legacyLock;
  const output = path.join(development, `ai-baseline-${name}.json`);
  pack.ordinaryDirectories(development);
  if (fs.existsSync(output)) throw Error('基线文件已存在，请选择新名称');
  const legacy = installed || previousLock ? undefined : readLegacyWorkspace();
  const bytes = legacy?.previousBytes ?? jsonInput(filename);
  if (hash(bytes) !== lockSha256) throw Error('所选 v1 锁与当前安装负责人指定的摘要不符');
  activationReadOnlyUrl(environment);
  const { CoreDeploymentLockSchema } = require('@rental-os/core-contracts');
  const lock = CoreDeploymentLockSchema.parse(JSON.parse(bytes));
  if (lock.platform.versions.node !== process.versions.node) throw Error('当前 Node 版本与所选原普通锁不同');
  const { selectActivationHost } = require('./rental-host-lock.cjs');
  const profile = selectActivationHost(lock.cores);
  let adopted;
  if (installed) {
    const { launchEnvironment, verifyMaterials } = require('./dev-workspace-ai.cjs');
    adopted = await verifyMaterials(launchEnvironment({}, false, directory, false), false, directory, { publicAi: false });
    if (adopted.lockSha256 !== lockSha256) throw Error('已采用普通候选的实际锁已变化');
    const fromRental = createRequire(path.join(directory, 'apps/rental-api/package.json'));
    fromRental('./dist/bootstrap.js').requirePinnedRentalPrismaRuntime(process.env);
  } else if (previousLock) {
    await readPinnedPlatformArchive(lock, filename, platformArchive);
  }
  const corePackages = adopted ? undefined : pack.readFixedCorePackages(root, lock, { previousCoreArchives, previousRentalPackage });
  const expectedSchema = pack.readOrdinary(path.join(path.dirname(filename), 'schema.prisma')).toString('utf8');
  let readBaseline;
  if (fixedObserver) {
    readBaseline = createLegacyBaselineReader({ sourceCommit, observerTree, previous: lock, prisma: legacy.prisma, expectedSchema, corePackages });
  } else {
    const fromHost = createRequire(path.resolve(directory, profile.ordinaryEntry));
    try {
      readBaseline = profile.id === 'rental-collaboration'
        ? fromHost('./rental-collaboration-baseline.js').createRentalCrmActivationBaseline(lock)
        : fromHost('@rental-os/rental-api/activation-baseline').createRentalActivationBaseline(lock);
    } catch (error) {
      if (legacy && error?.code === 'MODULE_NOT_FOUND') throw Error('旧开发宿主缺基线观察器，请用 --source-commit 或 --observer-tree 选择固定源码');
      throw error;
    }
  }
  const observation = await readActivationDatabase(directory, expectedSchema, readBaseline, environment);
  if (adopted) requireOriginalHistoryContinuity(lock, observation.originalMigrations, adopted,
    loadCandidateActivationContract(directory).requireCoreActivationHistory);
  if (!bytes.equals(jsonInput(filename)) || (legacy && readLegacyWorkspace().receiptSha256 !== legacy.receiptSha256))
    throw Error('读取期间原运行锁或普通运行材料已变化，未写入基线');

  // 原迁移账仅保存到操作者的指定开发目录，命令输出只给材料摘要与数量。
  const material = encode({ format: observationFormat, lockSha256,
    originalMigrations: observation.originalMigrations, observed: observation.observed });
  pack.writeExclusiveMaterial(output, material, 8 * 1024 * 1024, 0o600);
  return { status: 'observed', deployment: 'not-prepared', baseline: output, sha256: hash(material), lockSha256,
    originalMigrations: observation.originalMigrations.length, originalHistorySha256: originalMigrationHistorySha256(observation.originalMigrations),
    ...(sourceCommit && { observerCommit: sourceCommit }), ...(observerTree && { observerTree }) };
}

async function preparePlatformBaseline({ candidate, baseline, sourceCommit, previousRentalPackage, previousCoreArchives }) {
  const output = platformBaselineDirectory(candidate);
  if (fs.existsSync(output)) throw Error('普通 v1 候选目录已存在');
  const old = readLegacyWorkspace(), { previous } = old;
  const api = require('@rental-os/core-contracts');
  const { selectActivationHost } = require('./rental-host-lock.cjs');
  const { assembleDevelopmentCandidate, publish } = require('./rental-host-activation.cjs');
  if (previous.platform.versions.node !== process.versions.node) throw Error('当前 Node 版本与原开发锁不同');
  const forwardVersion = requireForwardPlatformSource(sourceCommit, previous, api);
  const input = readActivationObservation(baseline, hash(old.previousBytes), true);
  const corePackages = pack.readFixedCorePackages(root, previous, { previousCoreArchives, previousRentalPackage });
  const { fixed, archive } = await readFixedPlatformSource({ ...previous.platform.source, commit: sourceCommit });
  if (fixed.version !== forwardVersion) throw Error('实际底座归档版本与固定提交的根版本不同');
  const prefix = 'apps/platform-api/prisma/';
  const archivedPrisma = new Map([...fixed.files].filter(([file]) => file.startsWith(prefix))
    .map(([file, bytes]) => [file.slice(prefix.length), Buffer.from(bytes)]));
  if (!isDeepStrictEqual(archivedPrisma, old.prisma))
    throw Error('本次开发材料只准备原数据不变的普通升级；公共 Prisma schema 或原迁移不同，请走原迁移升级入口。');
  const proposed = { versions: { ...previous.platform.versions, platform: fixed.version }, source: fixed.source,
    sha256: archive.sha256, data: previous.platform.data };
  const request = { kind: 'platform', release: proposed };
  const check = result => {
    if (!result.ok) throw Error('正式底座升级预检拒绝：' + result.issues.map(item => `${item.owner}/${item.code}`).join(', '));
    if (result.status !== 'candidate' || result.migrations.length) throw Error('普通基线不能包含待执行迁移');
    requireOrdinaryBaselineTransition(previous, result.candidate, platformBaselineFormat);
    return result.candidate;
  };
  let historyCount;
  const result = assembleDevelopmentCandidate({ sourceCommit }, { ...old, platformRelease: proposed, corePackages,
    profile: selectActivationHost(previous.cores), platformFiles: fixed.files, archive: archive.bytes, ...input }, (compiled, prepared) => {
    const receipts = compiled.requireCoreActivationHistory(previous, input.observed.originalMigrations);
    const observed = compiled.requireCoreActivationBaseline(previous, input.observed.observed);
    const candidateLock = check(compiled.planCoreUpdate(previous, request, observed));
    if (!isDeepStrictEqual(prepared.lock, candidateLock)) throw Error('普通 v1 底座候选与正式升级计划不同');
    requireSamePreparedData(legacyDirectory, prepared.files, receipts);
    historyCount = receipts.length;
    return { prepared, provenance: { format: platformBaselineFormat, deployment: 'pending', status: 'prepared',
      previousLockSha256: hash(old.previousBytes), previousWorkspaceReceiptSha256: old.receiptSha256,
      originalHistorySha256: originalMigrationHistorySha256(receipts), originalHistoryCount: receipts.length, baselineSha256: input.baselineSha256,
      migrations: [] } };
  });
  const latest = readLegacyWorkspace();
  if (!latest.previousBytes.equals(old.previousBytes) || latest.receiptSha256 !== old.receiptSha256)
    throw Error('准备期间原开发锁已经变化，请重取原基线');
  publish(output, result);
  return describeBaseline(output, result, archive.sha256, historyCount);
}

/** 从已采用普通候选前进 Rental 标准包。仍使用普通锁与原数据，不装配 AI 运行时。 */
async function prepareRentalBaseline({ candidate, installed, baseline, sourceCommit }) {
  const output = platformBaselineDirectory(candidate), installedDirectory = platformBaselineDirectory(installed);
  if (fs.existsSync(output)) throw Error('普通 v1 候选目录已存在');
  const { CoreDeploymentLockSchema, compareCoreReleaseVersions } = require('@rental-os/core-contracts');
  const { selectActivationHost } = require('./rental-host-lock.cjs');
  const { readBuildSnapshot } = require('./rental-build-snapshot.cjs');
  const { assembleDevelopmentCandidate, publish, lockFile, storageDirectory } = require('./rental-host-activation.cjs');
  const previousLock = path.join(installedDirectory, lockFile), previousBytes = jsonInput(previousLock);
  const previous = CoreDeploymentLockSchema.parse(JSON.parse(previousBytes)), profile = selectActivationHost(previous.cores);
  const input = readActivationObservation(baseline, hash(previousBytes), true);
  const rental = previous.cores.find(pin => pin.manifest.id === 'rental').manifest;
  const metadataPath = 'packages/rental-core/package.json';
  const source = readBuildSnapshot(sourceCommit, root, [metadataPath]);
  const metadata = JSON.parse(source.files.get(path.join(root, metadataPath).split(path.sep).join('/')));
  if (metadata.name !== '@rental-os/rental-core' || rental.source.repository !== 'https://github.com/JinPen-G/Zelo'
    || compareCoreReleaseVersions(metadata.version, rental.version) <= 0)
    throw Error(`标准 Rental 包须来自 Zelo 固定提交及高于已安装 ${rental.version} 的前进版本`);

  const installedMaterial = await readVerifiedOrdinaryCandidate(installedDirectory, hash(previousBytes));
  const contract = loadCandidateActivationContract(installedDirectory);
  const receipts = requireOriginalHistoryContinuity(previous, input.observed.originalMigrations, installedMaterial.verified,
    contract.requireCoreActivationHistory);
  const observed = contract.requireCoreActivationBaseline(previous, input.observed.observed);
  const archiveFile = path.join(installedDirectory, storageDirectory, 'archives', `platform-${previous.platform.sha256}.tgz`);
  const { archive, platformFiles } = await readPinnedPlatformArchive(previous, previousLock, archiveFile);
  const result = assembleDevelopmentCandidate({ sourceCommit, standardRental: true }, { previous, previousBytes, profile,
    installedDirectory, archive, platformFiles, ...input }, (compiled, prepared, pin) => {
    const plan = compiled.planCoreUpdate(previous, { kind: 'core', coreId: 'rental', release: pin }, observed);
    if (!plan.ok) throw Error('正式 Rental 升级预检拒绝：' + plan.issues.map(item => `${item.owner}/${item.code}`).join(', '));
    if (plan.status !== 'candidate' || plan.migrations.length || !isDeepStrictEqual(plan.candidate, prepared.lock))
      throw Error('普通 v1 Rental 候选须与无迁移的正式升级计划相同');
    requireOrdinaryBaselineTransition(previous, prepared.lock, rentalBaselineFormat);
    requireSamePreparedData(path.dirname(previousLock), prepared.files, receipts);
    return { prepared, provenance: { format: rentalBaselineFormat, deployment: 'pending', status: 'prepared',
      previousLockSha256: hash(previousBytes), originalHistorySha256: originalMigrationHistorySha256(receipts), originalHistoryCount: receipts.length,
      baselineSha256: input.baselineSha256, migrations: [] } };
  });
  installedMaterial.requireUnchanged();
  publish(output, result);
  const selected = result.activeLock.cores.find(pin => pin.manifest.id === 'rental');
  return { ...describeBaseline(output, result, previous.platform.sha256, receipts.length),
    rentalVersion: selected.manifest.version, rentalSha256: selected.sha256, standardAiEntry: selected.manifest.entries.ai };
}

/** 核对普通候选的直接前任。旧开发锁只有原数据和包身份，不能据此证明旧启动产物可重放。 */
async function checkOrdinaryRecovery({ candidate, lockSha256, contextSha256, baseline, previousCandidate, previousContextSha256,
  previousCoreArchives }) {
  const isDigest = value => /^[a-f0-9]{64}$/u.test(value ?? '');
  if (!isDigest(lockSha256) || !isDigest(contextSha256) || !path.isAbsolute(baseline ?? '') || !/\.json$/iu.test(baseline)
    || (previousCandidate === undefined && previousContextSha256 !== undefined)
    || (previousCandidate !== undefined && (!isDigest(previousContextSha256) || previousCandidate === candidate || previousCoreArchives?.length)))
    throw Error('须提供候选锁、上下文的固定摘要和原采集 JSON；固定前任须另给其上下文摘要');
  const directory = platformBaselineDirectory(candidate);
  const priorDirectory = previousCandidate === undefined ? undefined : platformBaselineDirectory(previousCandidate);
  const { previousFile, provenanceFile, deploymentDirectory } = require('./rental-host-activation.cjs');
  const current = await readVerifiedOrdinaryCandidate(directory, lockSha256, contextSha256, true);
  const pinnedInput = file => current.requirePinned(file, jsonInput(path.join(directory, file)));
  const previousBytes = pinnedInput(previousFile), previousLockSha256 = hash(previousBytes);
  const provenance = JSON.parse(pinnedInput(provenanceFile));
  if (provenance.format !== (priorDirectory ? rentalBaselineFormat : platformBaselineFormat))
    throw Error('回退只接受当前普通候选的直接前任');
  const input = readActivationObservation(baseline, previousLockSha256, true);
  if (input.baselineSha256 !== provenance.baselineSha256) throw Error('回退须使用普通候选准备时固定的原采集文件');
  const previous = require('@rental-os/core-contracts').CoreDeploymentLockSchema.parse(JSON.parse(previousBytes));
  const contract = loadCandidateActivationContract(directory);
  const receipts = requireOriginalHistoryContinuity(previous, input.observed.originalMigrations, current.verified, contract.requireCoreActivationHistory);
  contract.requireCoreActivationBaseline(previous, input.observed.observed);
  const data = readPreparedData(path.join(directory, deploymentDirectory));
  for (const [file, bytes] of data) current.requirePinned(`${deploymentDirectory}/${file}`, bytes);
  let recovery;
  if (priorDirectory) {
    const prior = await readVerifiedOrdinaryCandidate(priorDirectory, previousLockSha256, previousContextSha256, true);
    if (prior.verified.originalHistorySha256 !== current.verified.originalHistorySha256
      || prior.verified.originalHistoryCount !== current.verified.originalHistoryCount)
      throw Error('直接前任与当前普通候选的原迁移账不同');
    requireSamePreparedData(path.join(priorDirectory, deploymentDirectory), data, receipts);
    prior.requireUnchanged();
    recovery = { kind: 'fixed-ordinary', previousContextSha256,
      startArgs: ['node', 'scripts/dev-workspace.cjs', 'start', '--platform-baseline', previousCandidate] };
  } else {
    const requireLegacyIdentity = legacy => {
      if (!legacy.previousBytes.equals(previousBytes) || legacy.receiptSha256 !== provenance.previousWorkspaceReceiptSha256)
        throw Error('当前旧开发锁或原运行收据与准备时不同');
    };
    const legacy = readLegacyWorkspace();
    requireLegacyIdentity(legacy);
    pack.readFixedCorePackages(root, legacy.previous, { previousCoreArchives });
    requireSamePreparedData(legacyDirectory, data, receipts);
    requireLegacyIdentity(readLegacyWorkspace());
    recovery = { kind: 'legacy', runtime: 'separate-paired-runtime-required' };
  }
  current.requireUnchanged();
  return { status: 'materials-verified', database: 'not-checked', lockSha256, contextSha256, previousLockSha256,
    originalHistorySha256: current.verified.originalHistorySha256, pendingMigrations: 0, recovery };
}

const recoveryUsage = '用法：node scripts/rental-platform-baseline.cjs check-recovery --candidate <名称> --lock-sha256 <候选锁 SHA256> '
  + '--context-sha256 <候选上下文 SHA256> --baseline <原采集 JSON 绝对路径> '
  + '[--previous-candidate <直接前任名称> --previous-context-sha256 <前任上下文 SHA256> | --previous-core-archive <Core-ID=绝对 TGZ> ...]';

module.exports = { inspectLegacyPlatformBaseline, readPinnedPlatformArchive, readActivationObservation, platformBaselineDirectory,
  readActivationDatabase, capturePlatformBaseline, preparePlatformBaseline, prepareRentalBaseline, requireOrdinaryBaselineTransition,
  originalMigrationHistorySha256, requireOriginalHistoryContinuity, loadCandidateActivationContract, activationContractFile };

if (require.main === module) {
  (async () => {
    const [command, ...args] = process.argv.slice(2);
    if (command === '--help' && !args.length) { console.log(recoveryUsage); return; }
    if (command !== 'check-recovery') throw Error(recoveryUsage);
    const names = { '--candidate': 'candidate', '--lock-sha256': 'lockSha256', '--context-sha256': 'contextSha256',
      '--baseline': 'baseline', '--previous-candidate': 'previousCandidate', '--previous-context-sha256': 'previousContextSha256' };
    const options = {};
    for (let index = 0; index < args.length; index += 2) {
      const [flag, value] = args.slice(index, index + 2);
      if (!value || value.startsWith('--')) throw Error(recoveryUsage);
      if (flag === '--previous-core-archive') (options.previousCoreArchives ??= []).push(value);
      else {
        if (!Object.hasOwn(names, flag) || Object.hasOwn(options, names[flag])) throw Error(recoveryUsage);
        options[names[flag]] = value;
      }
    }
    console.log(JSON.stringify(await checkOrdinaryRecovery(options)));
  })().catch(error => { console.error(error.message); process.exitCode = 1; });
}
