'use strict';
/** 同仓多 Core 的固定前后台材料。复用原包、原账观察和公共构建器，只发布待部署候选。 */
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { createRequire } = require('node:module');
const { isDeepStrictEqual } = require('node:util');
const pack = require('./package-rental-host.cjs');
const { platformBaselineDirectory, readPinnedPlatformArchive, readActivationObservation,
  requireOriginalHistoryContinuity, loadCandidateActivationContract } = require('./rental-platform-baseline.cjs');
const { selectActivationHost, selectActivationWorkspaces, activationWebPackages, selectActivationWebLinks } = require('./rental-host-lock.cjs');
const { compileRentalPlatformSource, publicDirectories } = require('./rental-platform-build.cjs');
const { selectedCompilerOptions, samePrismaSchema } = require('./build-selected-prisma.cjs');

const root = path.resolve(__dirname, '..');
const slash = file => file.split(path.sep).join('/');
const absolute = file => slash(path.resolve(root, file));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const json = value => Buffer.from(JSON.stringify(value, null, 2) + '\n');
const candidateParent = path.join(root, 'output/development');
const deploymentDirectory = 'apps/rental-api/prisma-deployment';
const lockFile = `${deploymentDirectory}/core.deployment.lock.json`;
const previousFile = 'core.deployment.lock.json';
const contextFile = 'rental-host.context.json';
const provenanceFile = 'rental-host.deployment-provenance.json';
const buildFile = 'rental-host.build-provenance.json';
const runtimeSource = 'apps/rental-api/prisma/ai-extension/runtime-source.json';
const storage = 'CORE_PACKAGE_STORAGE_ROOT';
const storageDirectory = 'core-package-storage';
const publicDataDirectory = 'public-ai-data';
const clientDirectories = ['apps/platform-api/generated/client', 'apps/rental-api/generated/client'];
const webPlatformPaths = ['packages/platform-admin/src/', 'packages/platform-admin/config/', 'packages/platform-admin/public/',
  'packages/ui-arc/', 'packages/ui-motiq/runtime/'];
const publicWeb = 'packages/platform-admin';

function webPlatformTsconfigs(profile) {
  // CRM 通过 platform-admin 应用继承公共配置；Rental 和两份 AI 后台包直接继承公共配置。
  return [...(profile.webMode === 'rental-collaboration' ? ['apps/platform-admin/tsconfig.json'] : []), `${publicWeb}/tsconfig.json`];
}

function get(files, file) {
  const bytes = files.get(file);
  if (!bytes?.byteLength) throw Error('缺少固定构建或运行文件：' + file);
  return Buffer.from(bytes);
}
function describe(files) {
  return [...files].sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0)
    .map(([file, bytes]) => ({ file, sha256: hash(bytes) }));
}

function webFileAllowed(file, profile) {
  return !file.split('/').some(part => /^(?:dist(?:-|$)|output$|node_modules$|\.git$|\.env(?:\.|$)|test$|tests$|__tests__$)/iu.test(part))
    && (['package.json', 'tsconfig.base.json', `${publicWeb}/package.json`, ...webPlatformTsconfigs(profile)].includes(file)
      || [...webPlatformPaths, ...activationWebPackages.filter(directory => directory !== publicWeb).map(directory => directory + '/'),
        profile.web + '/', 'config/']
        .some(prefix => file.startsWith(prefix)));
}

function requireWebEvidence(evidence, profile, api) {
  const workspaces = [...activationWebPackages, profile.web];
  const required = ['package.json', 'tsconfig.base.json', 'config/environment.cjs', `${profile.web}/index.html`,
    `${profile.web}/vite.config.ts`, `${publicWeb}/config/vite.ts`, ...webPlatformTsconfigs(profile),
    ...workspaces.map(dir => `${dir}/package.json`), ...workspaces.filter(dir => dir !== publicWeb).map(dir => `${dir}/tsconfig.json`)];
  if (evidence?.app !== profile.web || evidence.mode !== profile.webMode || !Array.isArray(evidence.files)
    || evidence.files.length > api.CORE_ARCHIVE_LIMITS.files) throw Error('候选未登记同次 Web 源码和构建配置');
  const names = new Set();
  for (const item of evidence.files) {
    const file = api.CorePackagePathSchema.parse(item?.file), canonical = file.toLowerCase();
    if (!webFileAllowed(file, profile) || !/^[a-f0-9]{64}$/u.test(item.sha256 ?? '') || names.has(canonical))
      throw Error('候选 Web 材料越界或重复：' + file);
    names.add(canonical);
  }
  const missing = required.find(file => !names.has(file));
  if (missing) throw Error('候选缺少固定 Web 入口或构建依赖：' + missing);
}

function captureWebBuild(profile, source, platformFiles, api) {
  const { readBuildSnapshot } = require('./rental-build-snapshot.cjs');
  const snapshot = readBuildSnapshot(source.commit, root, [profile.web, ...activationWebPackages.filter(directory => directory !== publicWeb),
    'config', 'package.json', 'tsconfig.base.json']);
  const files = new Map([...snapshot.files].map(([file, bytes]) => [slash(path.relative(root, file)), bytes])
    .filter(([file]) => webFileAllowed(file, profile)));
  for (const [file, bytes] of platformFiles)
    if (file === `${publicWeb}/package.json` || webPlatformPaths.some(prefix => file.startsWith(prefix)) && webFileAllowed(file, profile))
      files.set(file, bytes);
  for (const file of webPlatformTsconfigs(profile)) files.set(file, get(platformFiles, file));
  const evidence = { app: profile.web, mode: profile.webMode, files: describe(files) };
  requireWebEvidence(evidence, profile, api);
  if ([...files.values()].some(bytes => bytes.length > api.CORE_ARCHIVE_LIMITS.fileBytes)
    || [...files.values()].reduce((sum, bytes) => sum + bytes.length, 0) > api.CORE_ARCHIVE_LIMITS.totalBytes)
    throw Error('候选 Web 运行材料超过原包读取上限');
  return { files, evidence };
}

function verifyWebBuild(directory, evidence, profile, lock) {
  const { CorePackagePathSchema } = require('@rental-os/core-contracts');
  const { CORE_ARCHIVE_LIMITS } = require('@rental-os/core-contracts/archive');
  const { readPackageArtifacts } = require('@rental-os/core-contracts/package');
  requireWebEvidence(evidence, profile, { CorePackagePathSchema, CORE_ARCHIVE_LIMITS });
  const { files } = readPackageArtifacts(directory, evidence.files, CORE_ARCHIVE_LIMITS.fileBytes, CORE_ARCHIVE_LIMITS.totalBytes);
  const links = selectActivationWebLinks(lock, dir => JSON.parse(get(files, `${dir}/package.json`)), profile);
  for (const [link, workspace] of links) {
    const entry = path.join(directory, link);
    if (!fs.lstatSync(entry).isSymbolicLink() || path.relative(path.join(directory, workspace), fs.realpathSync(entry)) !== '')
      throw Error('Web 工作区链接未指向同次候选：' + workspace);
  }
}
function candidateDirectory(name) {
  if (typeof name !== 'string' || !/^[a-z0-9][a-z0-9-]{0,62}$/u.test(name))
    throw Error('--candidate 须指定 1–63 字符的小写候选名');
  return path.join(candidateParent, `public-ai-${name}`);
}
function apiFor(read) {
  return Object.assign({}, ...['', '/archive', '/package', '/platform-source', '/deployment', '/phased-installation', '/capability-activation']
    .map(suffix => read('@rental-os/core-contracts' + suffix)));
}

function priorBaselineDirectory(previousLock) {
  const [candidate, ...relative] = slash(path.relative(candidateParent, previousLock)).split('/');
  const name = /^platform-baseline-([a-z0-9][a-z0-9-]{0,62})$/u.exec(candidate)?.[1];
  return name && relative.join('/') === lockFile ? platformBaselineDirectory(name) : undefined;
}

function selectActivationInputs({ previousLock, previousCoreArchives }) {
  const { CoreDeploymentLockSchema } = require('@rental-os/core-contracts');
  const previousBytes = pack.readOrdinary(previousLock, 8 * 1024 * 1024);
  const previous = CoreDeploymentLockSchema.parse(JSON.parse(previousBytes));
  if (previous.dataCapabilities?.length) throw Error('须选择实际安装且未启用数据能力的完整普通 v1 锁');
  const profile = selectActivationHost(previous.cores);
  if (previous.platform.versions.node !== process.versions.node)
    throw Error('当前 Node 版本与原底座锁不同');
  const installedDirectory = priorBaselineDirectory(previousLock);
  if (installedDirectory && previousCoreArchives?.length) throw Error('已采用普通候选须使用其自带原 Core 包');
  return { previous, previousBytes, profile, installedDirectory };
}

/** Schema 准备与候选构建核同一批原归档；读取原账和检查已采用宿主仍属于完整准备。 */
async function readActivationArchives({ previousLock, platformArchive, previousCoreArchives }, { previous, installedDirectory }) {
  if (installedDirectory) platformArchive ??= path.join(installedDirectory, storageDirectory, 'archives', `platform-${previous.platform.sha256}.tgz`);
  const { archive, platformFiles } = await readPinnedPlatformArchive(previous, previousLock, platformArchive);
  const corePackages = pack.readFixedCorePackages(installedDirectory ?? root, previous, { previousCoreArchives });
  return { archive, platformFiles, corePackages };
}

async function readPreparationInputs(options) {
  const inputs = selectActivationInputs(options);
  const { previous, previousBytes, installedDirectory } = inputs;
  const observation = readActivationObservation(options.baseline, hash(previousBytes), Boolean(installedDirectory));
  if (installedDirectory) {
    const { launchEnvironment, verifyMaterials } = require('./dev-workspace-ai.cjs');
    const environment = launchEnvironment({}, false, installedDirectory, false);
    const installed = await verifyMaterials(environment, false, installedDirectory, { publicAi: false });
    if (installed.lockSha256 !== hash(previousBytes)) throw Error('原普通基线的实际锁已变化');
    requireOriginalHistoryContinuity(previous, observation.observed.originalMigrations, installed,
      loadCandidateActivationContract(installedDirectory).requireCoreActivationHistory);
  }
  return { ...inputs, ...await readActivationArchives(options, inputs), ...observation };
}

/** 只解析 Prisma 5.22 的生成入口，核实际使用的 schema 并找出随包 native 引擎。 */
function requireSelectedClientRuntime(ts, runtime, schema, directory) {
  const fail = () => Error('所选 Prisma 5.22 Client 的入口、schema 或随包引擎选择不一致：' + directory);
  const parsed = ts.createSourceFile('index.js', runtime.toString('utf8'), ts.ScriptTarget.Latest, false, ts.ScriptKind.JS);
  if (parsed.parseDiagnostics.length) throw fail();
  const named = (node, name) => node && ts.isIdentifier(node) && node.text === name;
  const declarations = parsed.statements.flatMap(node => ts.isVariableStatement(node) ? [...node.declarationList.declarations] : []);
  const initializer = name => {
    const matches = declarations.filter(node => named(node.name, name));
    return matches.length === 1 ? matches[0].initializer : undefined;
  };
  const config = initializer('config'), client = initializer('PrismaClient');
  if (!config || !ts.isObjectLiteralExpression(config) || !client || !ts.isCallExpression(client)
    || !named(client.expression, 'getPrismaClient') || client.arguments.length !== 1 || !named(client.arguments[0], 'config')) throw fail();
  const exported = parsed.statements.some(statement => {
    if (!ts.isExpressionStatement(statement) || !ts.isBinaryExpression(statement.expression)) return false;
    const { left, right, operatorToken } = statement.expression;
    return operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isPropertyAccessExpression(left)
      && named(left.expression, 'exports') && named(left.name, 'PrismaClient') && named(right, 'PrismaClient');
  });
  if (!exported) throw fail();
  const fields = node => {
    if (!node || !ts.isObjectLiteralExpression(node)) throw fail();
    const result = new Map();
    for (const prop of node.properties) {
      if (!ts.isPropertyAssignment(prop) || !ts.isIdentifier(prop.name) && !ts.isStringLiteral(prop.name) || result.has(prop.name.text)) throw fail();
      result.set(prop.name.text, prop.initializer);
    }
    return result;
  };
  const values = fields(config);
  const version = values.get('clientVersion'), inline = values.get('inlineSchema');
  if (!version || !ts.isStringLiteral(version) || version.text !== '5.22.0'
    || !inline || !ts.isStringLiteral(inline) || !Buffer.from(inline.text, 'utf8').equals(schema)) throw fail();
  const generator = fields(values.get('generator')), type = fields(generator.get('config')).get('engineType');
  const binaryTargets = generator.get('binaryTargets');
  if (!type || !ts.isStringLiteral(type) || type.text !== 'library' || values.get('copyEngine')?.kind !== ts.SyntaxKind.TrueKeyword
    || values.has('prismaPath') || !binaryTargets || !ts.isArrayLiteralExpression(binaryTargets)) throw fail();
  const nativeTargets = binaryTargets.elements.map(fields).filter(item => item.get('native')?.kind === ts.SyntaxKind.TrueKeyword);
  const target = nativeTargets[0]?.get('value');
  if (nativeTargets.length !== 1 || !target || !ts.isStringLiteral(target) || !/^[a-z0-9][a-z0-9.-]*$/u.test(target.text)) throw fail();
  if (process.platform === 'win32') {
    if (target.text !== 'windows') throw fail();
    return 'query_engine-windows.dll.node';
  }
  if (process.platform === 'darwin') {
    if (target.text !== (process.arch === 'arm64' ? 'darwin-arm64' : 'darwin')) throw fail();
    return `libquery_engine-${target.text}.dylib.node`;
  }
  if (target.text === 'windows' || target.text.startsWith('darwin')) throw fail();
  return `libquery_engine-${target.text}.so.node`;
}

function readClient(declarationFile, expectedRoot, installedDirectory) {
  if (!path.isAbsolute(declarationFile) || path.basename(declarationFile) !== 'index.d.ts')
    throw Error('所选 Client 须指定本工作区专属 index.d.ts 的绝对路径');
  const parent = path.dirname(path.resolve(declarationFile)), location = slash(path.relative(root, parent));
  const installed = installedDirectory && path.relative(path.join(installedDirectory, expectedRoot), parent) === '';
  if (!installed && location !== expectedRoot && (expectedRoot !== clientDirectories[1]
    || !/^output\/development\/public-ai-client-[a-z0-9][a-z0-9-]{0,62}\/generated\/client$/u.test(location)))
    throw Error('所选 Client 须位于本工作区的专属生成目录');
  const files = pack.readTree(parent, file => /^(?:runtime\/)?[\w.-]+\.(?:js|mjs|ts|json|prisma|node|wasm)$/u.test(file));
  const metadata = JSON.parse(get(files, 'package.json'));
  if (metadata.main !== 'index.js' || metadata.version !== '5.22.0') throw Error('所选 Client 缺少原 Prisma 5.22.0 入口');
  const schema = get(files, 'schema.prisma');
  get(files, requireSelectedClientRuntime(require('typescript'), get(files, 'index.js'), schema, expectedRoot));
  return { files, directory: expectedRoot, client: absolute(`${expectedRoot}/index.d.ts`),
    schema: schema.toString('utf8'), declarations: get(files, 'index.d.ts').toString('utf8') };
}

function clientRecord(ts, selected, mode, schema) {
  if (!samePrismaSchema(selected.schema, schema)) throw Error('所选 Client 与原完整 schema 不一致：' + selected.directory);
  const checked = selectedCompilerOptions(ts, absolute(path.posix.dirname(path.posix.dirname(selected.directory)) + '/tsconfig.json'),
    {}, { mode, client: selected.client }, file => selected.files.get(path.basename(file))?.toString('utf8'));
  return { directory: selected.directory, mode, models: checked.models, schemaSha256: hash(schema), files: describe(selected.files) };
}

function requirePhysicalRuntime(destination, runtime, npmLock) {
  for (const item of runtime.resolutions) {
    const from = path.join(destination, item.from), owner = createRequire(from);
    const resolved = fs.realpathSync(owner.resolve(item.specifier));
    if (item.expected) {
      if (path.relative(path.join(destination, item.expected), resolved) !== '')
        throw Error('同次协作 AI 运行出口解析到了其他副本：' + item.specifier);
      continue;
    }
    const directory = path.join(root, item.dependency);
    const relative = path.relative(directory, resolved);
    const metadata = JSON.parse(pack.readOrdinary(path.join(directory, 'package.json')));
    if (!relative || relative.startsWith('..' + path.sep) || relative === '..' || path.isAbsolute(relative)
      || metadata.version !== npmLock.packages[item.dependency].version)
      throw Error('实际第三方模块未解析到当前工作区原锁：' + item.specifier);
  }
}

function packageData(build, memory, source) {
  const directory = 'packages/ai-native-data';
  const locate = name => absolute(`${directory}/dist-public/${name}.js`);
  const reader = memory.load(locate('public-data-package')), data = memory.load(locate('public-data'));
  const files = new Map([...data.PUBLIC_AI_DATA_FILES.map(item => item.file), 'LICENSE', 'README.public.md']
    .map(file => [file, get(build.snapshot.files, absolute(`${directory}/${file}`))]));
  for (const name of ['public-data', 'public-data-package', 'public-mysql-data']) for (const suffix of ['js', 'd.ts']) {
    const file = `${name}.${suffix}`;
    files.set(`dist/${file}`, Buffer.from(build.outputs.get(absolute(`${directory}/dist-public/${file}`))));
  }
  const result = reader.createPublicAiDataRelease({ files, source });
  reader.readPublicAiDataPackage(result.files, result.release);
  return result;
}

function fixedHostSources(sourceIdentity, paths, extra = [], readSource = require('./rental-build-snapshot.cjs').readBuildSnapshot) {
  const fixed = readSource(sourceIdentity, root, ['package-lock.json', 'tsconfig.base.json', 'LICENSE', ...paths, ...extra]);
  // 只有随后按部署锁读取的 Core 可以携带现成产物；项目编译从固定源码开始。
  const sourceFiles = new Map([...fixed.files].filter(([file]) =>
    !/(?:^|\/)(?:dist(?:-[^/]+)?|generated)\//u.test(slash(path.relative(root, file)))));
  const npmLockBytes = get(sourceFiles, absolute('package-lock.json')), npmLock = JSON.parse(npmLockBytes);
  if (!isDeepStrictEqual(npmLock, JSON.parse(pack.readOrdinary(path.join(root, 'package-lock.json')))))
    throw Error('当前工作区 npm 锁与所选固定协作源码不同');
  return { sourceFiles, npmLockBytes, npmLock };
}

function seedOptionalCoreDeclarations(seed, npmLock, profile, cores) {
  if (profile.id !== 'rental-collaboration' || cores.some(({ manifest }) => manifest.id === 'multimodal')) return;
  // 原协作源码只在编译时需要未启用参加者的声明。
  const optional = 'packages/multimodal-core', directory = path.join(root, optional);
  const { readCorePackageFiles } = require('@rental-os/core-contracts/package');
  const { CORE_ARCHIVE_LIMITS } = require('@rental-os/core-contracts/archive');
  const metadata = pack.readOrdinary(path.join(directory, 'package.json'));
  if (!npmLock.packages?.[optional] || JSON.parse(metadata).version !== npmLock.packages[optional].version)
    throw Error('缺少同一根锁的可选多式联运编译声明');
  for (const [file, bytes] of readCorePackageFiles(directory, CORE_ARCHIVE_LIMITS.fileBytes, CORE_ARCHIVE_LIMITS.totalBytes))
    if (file.endsWith('.d.ts') || file === 'package.json') seed.set(absolute(`${optional}/${file}`), bytes);
}

function selectBuildClient(build, selected, mode, directories) {
  for (const [file, bytes] of selected.files) if (!file.endsWith('.node') && !file.endsWith('.wasm'))
    build.virtual.set(absolute(`${selected.directory}/${file}`), bytes.toString('utf8'));
  for (const directory of directories) build.selectedClients.set(absolute(directory), { ...selected, mode });
}

function seedBuiltModules(build, seed) {
  for (const [file, bytes] of seed) if (/\/dist(?:-[\w-]+)?\/.*\.(?:js|cjs|json|d\.ts)$/u.test(file))
    build.outputs.set(file, Buffer.from(bytes).toString('utf8'));
}

/** 在首个普通候选尚未存在时，从固定源码组装原读观察器。仍使用旧锁、原 Prisma 字节和已装 Core。 */
function createLegacyBaselineReader({ sourceCommit, observerTree, previous, prisma, expectedSchema, corePackages }) {
  const { createBuild } = require('./check-rental-package-build.cjs');
  const { readObserverTree, snapshotFromFiles } = require('./rental-build-snapshot.cjs');
  const { createMemoryBuild } = require('./rental-build-memory.cjs');
  const profile = selectActivationHost(previous.cores);
  const projects = [...publicDirectories.map(directory => `${directory}/tsconfig.json`), ...profile.ordinaryProjects];
  const directories = new Set(projects.map(project => path.posix.dirname(project)));
  const observerSources = ['packages/core-contracts/src/capability-activation.ts', 'packages/core-host/src/mysql-capability-activation.ts',
    'apps/rental-api/src/activation-baseline.ts',
    ...(profile.id === 'rental-collaboration' ? ['apps/crm-api/src/rental-collaboration-baseline.ts'] : [])];
  if (Boolean(sourceCommit) === Boolean(observerTree)) throw Error('旧锁观察器须选择一个固定提交或本地源码树');
  const { sourceFiles, npmLock } = fixedHostSources(sourceCommit ?? observerTree, directories, observerSources,
    observerTree ? readObserverTree : undefined);
  const seed = new Map(sourceFiles);
  const prefix = absolute('apps/platform-api/prisma') + '/';
  const selectedPrisma = new Map([...seed].filter(([file]) => file.startsWith(prefix))
    .map(([file, bytes]) => [file.slice(prefix.length), bytes]));
  if (!isDeepStrictEqual(selectedPrisma, prisma)) throw Error('读观察器的固定源码改变了原底座 Prisma 材料');
  for (const { workspace, files } of corePackages)
    for (const [file, bytes] of files) seed.set(absolute(`${workspace}/${file}`), bytes);
  seedOptionalCoreDeclarations(seed, npmLock, profile, previous.cores);
  selectActivationWorkspaces(npmLock, directory => JSON.parse(get(seed, absolute(`${directory}/package.json`))),
    previous.cores, publicDirectories, false);
  const build = createBuild(path.join(root, 'node_modules'), { snapshot: snapshotFromFiles(sourceCommit, seed), quiet: true });
  if (build.ts.version !== npmLock.packages['node_modules/typescript']?.version) throw Error('观察器实际编译器与固定锁不同');
  seedBuiltModules(build, seed);
  const [platformClient, rentalClient] = clientDirectories.map(directory => readClient(path.join(root, directory, 'index.d.ts'), directory));
  clientRecord(build.ts, platformClient, 'platform', prisma.get('schema.prisma').toString('utf8'));
  clientRecord(build.ts, rentalClient, 'rental', expectedSchema);
  selectBuildClient(build, platformClient, 'platform', ['packages/platform-server', 'packages/platform-core-host', 'apps/platform-api']);
  selectBuildClient(build, rentalClient, 'rental', ['apps/rental-api', 'apps/crm-api']);
  for (const project of projects) build.compile(project);
  const { load } = createMemoryBuild(build);
  if (profile.id === 'rental-collaboration') {
    const entry = absolute(path.posix.dirname(profile.ordinaryEntry) + '/rental-collaboration-baseline.js');
    return load(entry).createRentalCrmActivationBaseline(previous);
  }
  return load(build.exported('@rental-os/rental-api/activation-baseline', true)).createRentalActivationBaseline(previous);
}

function assembleDevelopmentCandidate(options, input, prepareOrdinary) {
  const { createBuild } = require('./check-rental-package-build.cjs');
  const { snapshotFromFiles } = require('./rental-build-snapshot.cjs');
  const { createMemoryBuild } = require('./rental-build-memory.cjs');
  const archiveApi = require('@rental-os/core-contracts/archive');
  const platformApi = require('@rental-os/core-contracts/platform-source');
  const publicAiMode = prepareOrdinary === undefined, runtimePlatform = input.platformRelease ?? input.previous.platform;
  const standardRental = options.standardRental === true;
  if (standardRental && (publicAiMode || !input.installedDirectory || input.platformRelease))
    throw Error('Rental 标准能力包只从已采用的普通候选单独前进准备');
  const rentalMode = publicAiMode ? 'rental-ai' : 'rental';
  const rentalWorkspace = 'packages/rental-core';
  const projects = publicAiMode ? [...input.profile.projects, 'packages/ai-native-data/tsconfig.public.json']
    : input.profile.ordinaryProjects.flatMap(project => standardRental && project === 'apps/rental-api/tsconfig.json'
      ? [`${rentalWorkspace}/tsconfig.json`, project] : [project]);
  const source = { repository: 'https://github.com/JinPen-G/Zelo', commit: options.sourceCommit };
  const directories = new Set(projects.map(project => path.posix.dirname(project)));
  const { sourceFiles, npmLockBytes, npmLock } = fixedHostSources(source.commit, directories, standardRental ? ['scripts/miniprogram-shared-types.cjs'] : []);
  const files = new Map(), seed = new Map(sourceFiles);
  for (const [file, bytes] of input.platformFiles) if (publicDirectories.some(directory => file.startsWith(directory + '/')))
    seed.set(absolute(file), bytes);

  const corePackages = input.corePackages ?? pack.readFixedCorePackages(input.installedDirectory ?? root, input.previous);
  for (const { workspace, files: coreFiles } of corePackages) if (!standardRental || workspace !== rentalWorkspace)
    for (const [file, bytes] of coreFiles) {
    files.set(`${workspace}/${file}`, bytes);
    seed.set(absolute(`${workspace}/${file}`), bytes);
  }
  seedOptionalCoreDeclarations(seed, npmLock, input.profile, input.previous.cores);
  const collaboration = selectActivationWorkspaces(npmLock, directory => JSON.parse(get(seed, absolute(`${directory}/package.json`))),
    input.previous.cores, publicDirectories, publicAiMode);
  const priorRuntime = input.installedDirectory ?? root;
  const platformFile = path.join(priorRuntime, clientDirectories[0], 'index.d.ts');
  const platformClient = readClient(platformFile, clientDirectories[0], input.installedDirectory);
  const rentalClient = readClient(options.rentalClient ?? path.join(priorRuntime, clientDirectories[1], 'index.d.ts'),
    clientDirectories[1], input.installedDirectory);
  const publicSchema = get(input.platformFiles, 'apps/platform-api/prisma/schema.prisma').toString('utf8');
  if (!samePrismaSchema(platformClient.schema, publicSchema)) throw Error('原公共 Client 与固定底座 schema 不一致');
  const expectedSchema = publicAiMode ? require('./prepare-selected-prisma-schema.cjs').composeFixedActivationSchema({
    platformFiles: input.platformFiles, corePackages, sourceFiles }) : undefined;
  if (publicAiMode && !samePrismaSchema(rentalClient.schema, expectedSchema))
    throw Error('所选 Rental Client 与原 v1 锁和固定源码组合出的 schema 不一致；先用同一输入准备隔离 Client');
  const build = createBuild(path.join(root, 'node_modules'), { snapshot: snapshotFromFiles(source.commit, seed), quiet: true });
  if (build.ts.version !== npmLock.packages['node_modules/typescript']?.version || npmLock.packages['node_modules/prisma']?.version !== '5.22.0'
    || npmLock.packages['node_modules/@prisma/client']?.version !== '5.22.0') throw Error('协作构建与原 npm 锁的编译器或 Prisma 版本不同');
  for (const [alias, directory] of collaboration.aliases) {
    const metadata = collaboration.workspaces.get(directory);
    build.packages.set(alias, build.packages.get(metadata.name));
  }
  seedBuiltModules(build, seed);
  for (const selected of [platformClient, rentalClient]) for (const [file, bytes] of selected.files) {
    files.set(`${selected.directory}/${file}`, bytes);
  }
  selectBuildClient(build, platformClient, 'platform', []);
  selectBuildClient(build, rentalClient, rentalMode,
    [rentalWorkspace, 'apps/rental-api', 'apps/crm-api', 'packages/ai-native-server', 'packages/rental-ai-adapters', 'packages/rental-legacy-ai-server']);

  const platformBuild = compileRentalPlatformSource({ platformFiles: input.platformFiles, release: runtimePlatform,
    selection: platformClient, dependencyDirectory: build.deps, ts: build.ts, api: { ...platformApi, ...archiveApi } });
  if (platformBuild.evidence.client.files.some(item => !files.has(item.file) || hash(files.get(item.file)) !== item.sha256))
    throw Error('底座编译时读取的 Client 附属声明与实际所选 Client 不同');
  for (const [file, bytes] of platformBuild.generated) if (!file.endsWith('/package.json'))
    build.outputs.set(absolute(file), bytes.toString('utf8'));
  for (const project of projects) {
    console.log('[固定宿主源码构建] ' + project);
    if (standardRental && project === 'packages/shared/tsconfig.json') build.compile(`${rentalWorkspace}/tsconfig.contracts.json`);
    build.compile(project);
  }
  if (standardRental) require('./verify-rental-distribution.cjs').verifyNative(build);
  const memory = createMemoryBuild(build);
  const load = name => memory.load(build.exported(name, true));
  const api = apiFor(load);
  if (typeof load('@rental-os/platform-core-host/core-package-deployment').readActivatedPlatformRuntimeEvidence !== 'function')
    throw Error('固定底座缺少存量 v3 运行观察出口');
  const { createPublicPlatformDataPlan } = load('@rental-os/platform-api/data-plan');
  const plan = createPublicPlatformDataPlan();
  if (!isDeepStrictEqual(plan.data, runtimePlatform.data) || api.CORE_CONTRACT_VERSION !== runtimePlatform.versions.contract)
    throw Error('底座原数据计划或实际合同与固定运行 pin 不同');
  let rental = corePackages.find(({ pin }) => pin.manifest.id === 'rental');
  const additionalCores = corePackages.filter(item => item !== rental).map(({ pin, files }) => ({ pin, files }));
  if (standardRental) {
    const { createRentalHostPackage } = load('@rental-os/rental-api/package');
    const { rentalPackageInputs } = require('./verify-rental-distribution.cjs');
    const packed = createRentalHostPackage({ files: rentalPackageInputs(build), source,
      sourceDirectory: rentalWorkspace, platformSource: runtimePlatform.source, host: runtimePlatform.versions,
      platformGuide: get(input.platformFiles, 'packages/core-contracts/README.md').toString('utf8'), standardAi: true }, 'portable');
    const { RENTAL_STANDARD_AI_ENTRY } = load('@rental-os/rental-core/ai');
    if (packed.manifest.entries.ai !== RENTAL_STANDARD_AI_ENTRY) throw Error('实际 Rental 归档缺少已编译的标准 AI 出口');
    rental = { pin: { manifest: packed.manifest, sha256: packed.sha256 }, files: api.readCoreArchive(packed.bytes, packed.sha256).files };
    for (const [file, bytes] of rental.files) files.set(`${rentalWorkspace}/${file}`, bytes);
  }
  const deploymentInput = { release: runtimePlatform, pin: rental.pin, coreFiles: rental.files, additionalCores,
    publicSchema, publicMigrations: plan.migrationNames.map((name, index) => ({ name,
      sql: get(input.platformFiles, 'apps/platform-api/' + plan.data.migrations[index].file) })) };
  let prepared, publicAi, baselineProvenance;
  if (prepareOrdinary) {
    const { createRentalDeploymentFiles } = memory.load(absolute('apps/rental-api/dist/prepare-deployment.js'));
    ({ prepared, provenance: baselineProvenance } = prepareOrdinary(api, createRentalDeploymentFiles(deploymentInput), rental.pin));
  } else {
    const { createRentalAiActivationDeployment } = load('@rental-os/rental-api/ai-activation-deployment');
    const { RENTAL_AI_EXTENSION_FILES } = memory.load(absolute('apps/rental-api/dist-ai/ai-data-schema.js'));
    publicAi = packageData(build, memory, api.CoreSourceSchema.parse(source));
    const extension = { source, files: new Map(RENTAL_AI_EXTENSION_FILES.map(({ file }) =>
      [file, get(seed, absolute('apps/rental-api/' + file))])) };
    prepared = createRentalAiActivationDeployment({ ...input.observed, previous: input.previous, ...deploymentInput, publicAi, extension });
    for (const [file, bytes] of publicAi.files) files.set(`${publicDataDirectory}/${file}`, bytes);
    for (const [file, bytes] of extension.files) files.set(`apps/rental-api/${file}`, bytes);
    files.set(runtimeSource, json(prepared.runtimeSource));
  }
  const rentalSchema = get(prepared.files, 'schema.prisma');
  if (publicAiMode && !rentalSchema.equals(Buffer.from(expectedSchema)))
    throw Error('原启用准备器与所选 Client 的固定输入未生成相同的完整 schema');
  const clients = [clientRecord(build.ts, platformClient, 'platform', publicSchema),
    clientRecord(build.ts, rentalClient, rentalMode, rentalSchema.toString('utf8'))];

  for (const directory of collaboration.workspaces.keys()) files.set(`${directory}/package.json`, get(seed, absolute(`${directory}/package.json`)));
  for (const [file, content] of build.outputs) {
    const relative = slash(path.relative(root, file));
    const workspace = relative.split('/').slice(0, 2).join('/');
    if (workspace !== rentalWorkspace && directories.has(workspace) && /\/dist(?:-ai|-agent-desktop|-collaboration(?:-ai)?)?\/.*\.(?:js|cjs|json|d\.ts)$/u.test(relative))
      files.set(relative, Buffer.from(content));
  }
  for (const [file, bytes] of platformBuild.generated) files.set(file, bytes);
  for (const [file, bytes] of input.platformFiles) if (file.startsWith('apps/platform-api/prisma/')) files.set(file, bytes);
  for (const [file, bytes] of sourceFiles) if (file.startsWith(absolute('packages/rental-legacy-ai-data/prisma') + '/'))
    files.set(slash(path.relative(root, file)), bytes);
  for (const [file, bytes] of prepared.files) files.set(`${deploymentDirectory}/${file}`, bytes);
  const deploymentProvenance = publicAiMode ? prepared.preparation : { ...baselineProvenance,
    candidateLockSha256: hash(prepared.files.get('core.deployment.lock.json')), platform: runtimePlatform };
  files.set(provenanceFile, json(deploymentProvenance));
  files.set(previousFile, input.previousBytes);
  files.set('package-lock.json', npmLockBytes);

  const reference = `platform-${runtimePlatform.sha256}`;
  const archivePath = `${storageDirectory}/archives`;
  const archiveFile = `${reference}.tgz`;
  const preflight = load('@rental-os/platform-core-host/core-package-preflight');
  const artifact = { kind: 'platform', release: runtimePlatform };
  if (!preflight.inspectCorePackageArtifact({ ...artifact, bytes: input.archive }, undefined, {}).ok)
    throw Error('原底座归档未通过正式完整包预检');
  files.set(`${archivePath}/${archiveFile}`, input.archive);
  files.set(`${archivePath}/index.json`, json(preflight.CorePackageArchiveIndexSchema.parse({
    format: 'core-package-archives-1', artifacts: [{ reference, file: archiveFile, artifact }] })));

  const entry = publicAiMode ? input.profile.apiEntry : input.profile.ordinaryEntry;
  const runtime = pack.checkRuntimeClosure(files, collaboration.workspaces, npmLock, entry, build.ts,
    { collaboration, expectedClients: clientDirectories });
  const web = captureWebBuild(input.profile, source, input.platformFiles, api);
  const links = new Map([...collaboration.links, ...selectActivationWebLinks(npmLock,
    directory => JSON.parse(get(web.files, `${directory}/package.json`)), input.profile)]);
  const provenance = json({ format: publicAiMode ? 'rental-host-activation-build-1' : 'rental-host-baseline-build-1',
    source, baselineSha256: input.baselineSha256,
    ...(input.baselineLockSha256 ? { baselineLockSha256: input.baselineLockSha256 } : {}),
    previousLockSha256: hash(input.previousBytes), platformArchiveSha256: hash(input.archive), npmLockSha256: hash(npmLockBytes),
    projects: build.stages, inputs: describe(new Map([...seed].map(([file, bytes]) => [slash(path.relative(root, file)), bytes]))),
    compiler: platformBuild.evidence.compiler, clients, web: web.evidence,
    ...(publicAiMode ? { publicAi: publicAi.release, pending: prepared.pending } : { pending: [] }) });
  files.set(buildFile, provenance);
  const pinnedFiles = new Map([...files].filter(([file]) => !corePackages.some(({ workspace }) => file.startsWith(workspace + '/'))));
  const { context, bytes } = pack.createRentalActivationRuntimeContext({ api, files: pinnedFiles, prepared, profile: input.profile,
    platformBuild: platformBuild.evidence, runtime, clients, buildProvenance: { file: buildFile, sha256: hash(provenance) }, publicAi: publicAiMode });
  for (const [file, content] of web.files) {
    if (files.has(file)) throw Error('Web 与 API 材料重复登记：' + file);
    files.set(file, content);
  }
  return { files, contextBytes: bytes, links, web: web.evidence, profile: input.profile, npmLock, runtime, context, prepared,
    activeLock: publicAiMode ? prepared.lock.base : prepared.lock };
}

function publish(directory, result) {
  const { writeCoreMigrationDeployment } = require('@rental-os/core-contracts/deployment');
  const { readPackageArtifacts } = require('@rental-os/core-contracts/package');
  const { CORE_ARCHIVE_LIMITS } = require('@rental-os/core-contracts/archive');
  for (const parent of [path.dirname(candidateParent), candidateParent]) {
    pack.ordinaryDirectories(path.dirname(parent));
    if (!fs.existsSync(parent)) fs.mkdirSync(parent);
    pack.ordinaryDirectories(parent);
  }
  const created = [];
  let identity;
  const requireOwnedDirectory = () => {
    pack.ordinaryDirectories(directory);
    const actual = fs.lstatSync(directory);
    if (!identity || actual.dev !== identity.dev || actual.ino !== identity.ino || actual.birthtimeMs !== identity.birthtimeMs)
      throw Error('本次候选目录身份已变化');
  };
  const ensure = target => {
    if (target === directory) { requireOwnedDirectory(); return; }
    ensure(path.dirname(target));
    if (!fs.existsSync(target)) { fs.mkdirSync(target); created.push({ target }); }
    pack.ordinaryDirectories(target);
  };
  // 原发布器处理普通文件事务。可加载的模块和实际材料回读通过后才发布上下文。
  writeCoreMigrationDeployment(directory, result.files);
  identity = fs.lstatSync(directory);
  let contextIdentity;
  try {
    for (const [file, workspace] of result.links) {
      const target = path.join(directory, file), owned = path.join(directory, workspace);
      ensure(path.dirname(target));
      pack.ordinaryDirectories(owned);
      fs.symlinkSync(owned, target, process.platform === 'win32' ? 'junction' : 'dir');
      created.push({ target, owned });
    }
    requirePhysicalRuntime(directory, result.runtime, result.npmLock);
    readPackageArtifacts(directory, result.context.files, CORE_ARCHIVE_LIMITS.fileBytes, CORE_ARCHIVE_LIMITS.totalBytes);
    pack.readFixedCorePackages(directory, result.activeLock);
    verifyWebBuild(directory, result.web, result.profile, result.npmLock);
    requireOwnedDirectory();
    const descriptor = fs.openSync(path.join(directory, contextFile), 'wx');
    try {
      contextIdentity = fs.fstatSync(descriptor);
      fs.writeFileSync(descriptor, result.contextBytes);
    } finally { fs.closeSync(descriptor); }
  } catch (error) {
    try {
      requireOwnedDirectory();
      if (contextIdentity) {
        const target = path.join(directory, contextFile), actual = fs.lstatSync(target);
        if (!actual.isFile() || actual.isSymbolicLink() || actual.ino !== contextIdentity.ino || actual.dev !== contextIdentity.dev
          || actual.size > result.contextBytes.length || !pack.readOrdinary(target, actual.size).equals(result.contextBytes.subarray(0, actual.size)))
          throw Error('本次候选上下文已变化');
        fs.unlinkSync(target);
      }
      for (const { target, owned } of created.reverse()) {
        pack.ordinaryDirectories(path.dirname(target));
        if (!owned) fs.rmdirSync(target);
        else if (fs.lstatSync(target).isSymbolicLink() && path.relative(fs.realpathSync(target), owned) === '') fs.unlinkSync(target);
        else throw Error('本次候选链接已变化');
      }
      const parents = new Set([directory]);
      for (const [file, bytes] of result.files) {
        const target = path.join(directory, file);
        if (!pack.readOrdinary(target, bytes.length).equals(bytes)) throw Error('本次候选文件已变化');
        fs.unlinkSync(target);
        for (let parent = path.dirname(target); parent !== directory; parent = path.dirname(parent)) parents.add(parent);
      }
      for (const parent of [...parents].sort((left, right) => right.length - left.length)) fs.rmdirSync(parent);
    } catch (cleanup) { throw new AggregateError([error, cleanup], `协作候选未发布且清理受阻：${directory}`, { cause: error }); }
    throw error;
  }
}

async function prepareActivation(options) {
  const directory = candidateDirectory(options.candidate);
  if (fs.existsSync(directory)) throw Error('公共 AI 候选目录已存在，请选择新名称');
  const input = await readPreparationInputs(options), result = assembleDevelopmentCandidate(options, input);
  if (!pack.readOrdinary(options.previousLock, 8 * 1024 * 1024).equals(input.previousBytes))
    throw Error('准备期间原 v1 锁已变化；候选未发布');
  publish(directory, result);
  return { directory, profile: result.context.profile, installation: result.context.installation, ledgerVersion: result.context.ledgerVersion,
    deployment: result.context.deployment, lockSha256: result.context.deploymentLockSha256,
    contextSha256: hash(result.contextBytes), pending: result.prepared.pending.map(item => item.migrationName) };
}

module.exports = { candidateDirectory, prepareActivation, assembleDevelopmentCandidate, createLegacyBaselineReader,
  selectActivationInputs, readActivationArchives, fixedHostSources, publish, requirePhysicalRuntime, requireSelectedClientRuntime,
  verifyWebBuild, deploymentDirectory,
  lockFile, previousFile, contextFile, provenanceFile, buildFile, runtimeSource, storage, storageDirectory, publicDataDirectory,
  clientDirectories };
