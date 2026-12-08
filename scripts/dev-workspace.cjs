'use strict';
/** 同仓 Rental＋CRM 及显式选入的多式联运开发入口。
 * 普通启动沿原本地准备；公共 AI 准备和启动使用独立的存量启用候选。prepare 不连接数据库。
 * 生成物只归本树，启动不迁移、不播种、不重置账号。
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { createRequire } = require('node:module');
const { spawn, execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const target = path.join(root, 'apps/rental-api/prisma-development');
const receiptFile = path.join(root, 'output/development/workspace.json');
const json = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const slash = file => file.split(path.sep).join('/');
const children = new Set();
const watchers = [];
let closing = false;
const stopping = new WeakSet();

function run(args, extra = {}) {
  if (closing) return Promise.reject(Error('开发进程正在退出。'));
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { cwd: root, windowsHide: true,
      stdio: 'inherit', env: { ...process.env, ...extra } });
    children.add(child);
    child.once('error', error => { children.delete(child); reject(error); });
    child.once('exit', code => { children.delete(child); code === 0 ? resolve() : reject(Error(`${args[0]} 退出 ${code}`)); });
  });
}
function ordinary(file) {
  const actual = fs.realpathSync(file);
  const relative = path.relative(root, actual);
  if (relative.startsWith('..') || path.isAbsolute(relative)) throw Error('开发依赖或源码越出当前工作区：' + file);
  return actual;
}
function dependencies(publicAi = false) {
  const metadata = json(path.join(root, 'package.json')), lock = json(path.join(root, 'package-lock.json'));
  for (const relative of metadata.workspaces) {
    const p = json(path.join(root, relative, 'package.json'));
    if (lock.packages[relative]?.version !== p.version) throw Error('workspace 与根锁不一致：' + relative);
    const link = ordinary(path.join(root, 'node_modules', p.name));
    if (link.toLowerCase() !== path.join(root, relative).toLowerCase()) throw Error('workspace 链接未指向当前源码：' + p.name);
    // npm 的本地别名须复用同一工作区；不能从别树、旧 vendor 或残留安装读到第二份模块。
    const fromWorkspace = createRequire(path.join(root, relative, 'package.json'));
    for (const [name, specification] of Object.entries(p.devDependencies ?? {})) {
      if (!specification.startsWith('file:')) continue;
      if (!publicAi && relative === 'apps/rental-api' && name === '@rental-os/public-ai-data') continue;
      const destination = path.resolve(root, relative, specification.slice(5));
      const destinationWorkspace = slash(path.relative(root, destination));
      if (!metadata.workspaces.includes(destinationWorkspace)
        || lock.packages[relative]?.devDependencies?.[name] !== specification)
        throw Error('同仓开发别名必须指向根锁中的工作区：' + relative + ' -> ' + name);
      const installed = fromWorkspace.resolve.paths(name).map(directory => path.join(directory, name))
        .find(directory => fs.existsSync(directory));
      if (!installed) throw Error('同仓开发别名尚未按根锁安装：' + relative + ' -> ' + name);
      const installedRelative = slash(path.relative(root, installed));
      const lockedAlias = lock.packages[installedRelative];
      if (lockedAlias?.link !== true || lockedAlias.resolved !== destinationWorkspace
        || ordinary(installed).toLowerCase() !== ordinary(destination).toLowerCase())
        throw Error('同仓开发别名与根锁或当前源码不一致：' + relative + ' -> ' + name);
    }
  }
  for (const name of ['typescript', 'prisma', 'vite']) ordinary(require.resolve(name + '/package.json', { paths: [root] }));
}
function walk(directory, filter = () => true, prefix = '') {
  const files = new Map();
  for (const item of fs.readdirSync(directory, { withFileTypes: true })) {
    const relative = prefix + item.name, absolute = path.join(directory, item.name);
    if (item.isSymbolicLink()) throw Error('开发材料不能经过链接：' + absolute);
    if (!filter(relative, item.isDirectory())) continue;
    if (item.isDirectory()) for (const [name, bytes] of walk(absolute, filter, relative + '/')) files.set(name, bytes);
    else if (item.isFile()) files.set(relative, fs.readFileSync(absolute));
  }
  return files;
}
function write(file, bytes) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (!fs.existsSync(file) || !fs.readFileSync(file).equals(Buffer.from(bytes))) fs.writeFileSync(file, bytes);
}
const encode = value => JSON.stringify(value, null, 2) + '\n';
function generated(file, value) { write(file, encode(value)); }
const offline = { DATABASE_URL: 'mysql://offline:offline@127.0.0.1:1/zelo_build', PRISMA_SKIP_POSTINSTALL_GENERATE: 'true' };

async function ensureClient(mode) {
  const host = mode === 'platform' ? 'platform-api' : 'rental-api';
  const input = path.join(root, 'apps', host, 'prisma-development-schema/schema.prisma');
  const { compose } = require('./prepare-selected-prisma-schema.cjs');
  const expected = compose(mode, path.join(root, 'node_modules'));
  const client = path.join(root, 'apps', host, 'generated/client');
  const { samePrismaSchema } = require('./build-selected-prisma.cjs');
  const schema = path.join(client, 'schema.prisma');
  write(input, expected);
  if (!fs.existsSync(path.join(client, 'index.js')) || !samePrismaSchema(fs.readFileSync(schema, 'utf8'), expected))
    await run(['node_modules/prisma/build/index.js', 'generate', '--schema', input], offline);
  return path.join(client, 'index.d.ts');
}
const multimodalSelected = json(path.join(root, 'package.json')).workspaces.includes('packages/multimodal-core');
function buildStages(publicAi) {
  const rentalMode = publicAi ? 'rental-ai' : 'rental';
  return [
    ['packages/platform-contracts'], ['packages/core-contracts'], ['packages/core-host'],
    ['packages/platform-server', 'tsconfig.json', 'platform'], ['packages/platform-core-host', 'tsconfig.json', 'platform'],
    ['apps/platform-api', 'tsconfig.json', 'platform'],
    ['packages/rental-core', 'tsconfig.contracts.json'], ['packages/shared'],
    ['packages/shared', 'tsconfig.agent-desktop.json'], ['packages/rental-legacy-ai-data'],
    ['packages/rental-core', 'tsconfig.json', rentalMode], ['packages/rental-core', 'tsconfig.native-clients.json'],
    ['apps/rental-api', 'tsconfig.json', rentalMode], ['packages/crm-core'],
    ...(multimodalSelected ? [['packages/platform-client-contracts'], ['packages/multimodal-core']] : []),
    ...(publicAi ? [
      ['packages/ai-native-data'], ['packages/ai-native-server', 'tsconfig.json', rentalMode],
      ['packages/rental-ai-adapters', 'tsconfig.json', rentalMode], ['packages/rental-legacy-ai-server', 'tsconfig.json', rentalMode],
      ['apps/rental-api', 'tsconfig.ai.json', rentalMode], ['apps/crm-api', 'tsconfig.rental-collaboration-ai.json', rentalMode],
    ] : [['apps/crm-api', 'tsconfig.rental-collaboration.json', rentalMode]]),
  ];
}
async function build() {
  dependencies();
  const publicClient = await ensureClient('platform');
  const rentalClient = await ensureClient('rental');
  for (const [directory, config = 'tsconfig.json', mode] of buildStages(false)) {
    console.log('[源码构建] ' + directory + '/' + config);
    const project = path.join(directory, config);
    if (mode) {
      const client = mode === 'platform' ? publicClient : rentalClient;
      await run(['scripts/build-selected-prisma.cjs', '--project', project, '--mode', mode, '--client', client], offline);
    } else await run(['node_modules/typescript/bin/tsc', '-p', project], offline);
  }
  // 每次用新进程读取刚编译的正式工厂，避免 Node 模块缓存保留上一版清单。
  await run(['scripts/dev-workspace.cjs', 'materialize'], offline);
  return json(receiptFile);
}
function preparePackages() {
  // 此记录明确是工作目录材料：HEAD 只标基础提交，实际可变源码另记摘要，不冒充固定发行。
  const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8', windowsHide: true }).trim();
  const source = { repository: 'https://github.com/JinPen-G/Zelo', commit };
  const api = require('../packages/core-contracts/dist/index.js');
  const { renderCoreGuide } = api;
  const { corePackageFiles, readCorePackageFiles } = require('../packages/core-contracts/dist/package.js');
  const { packCoreDirectory } = require('../packages/core-contracts/dist/install.js');
  const { CORE_ARCHIVE_LIMITS } = require('../packages/core-contracts/dist/archive.js');
  const { createPublicPlatformDataPlan } = require('../apps/platform-api/dist/platform-data.js');
  const { createRentalManifest } = require('../packages/rental-core/dist/manifest.js');
  const { createCrmManifest } = require('../packages/crm-core/dist/manifest.js');
  const { createCrmOpenApi } = require('../packages/crm-core/dist/openapi.js');
  const { rentalHostReleaseOpenApi, rentalHostLegacyApiRoutes } = require('../apps/rental-api/dist/openapi.js');
  const { createRentalDeploymentFiles } = require('../apps/rental-api/dist/prepare-deployment.js');
  const guide = fs.readFileSync(path.join(root, 'packages/core-contracts/README.md'), 'utf8');
  const rentalRoot = path.join(root, 'packages/rental-core'), crmRoot = path.join(root, 'packages/crm-core');
  for (const file of ['dist/http-openapi.json', 'dist/http-openapi-portable.json'])
    generated(path.join(rentalRoot, file), rentalHostReleaseOpenApi(file));
  const files = walk(rentalRoot, relative => /^(?:dist\/|dist-clients\/|src\/|admin\/|clients\/|prisma\/|(?:dist|dist-clients|src|admin|clients|prisma)$|package\.json$|README\.md$|LICENSE$)/u.test(relative));
  const rental = createRentalManifest({ source, assets: [...files.keys()].filter(name => !['README.md', 'LICENSE'].includes(name)),
    contributions: { openapi: 'dist/http-openapi-portable.json' } });
  const crm = createCrmManifest(source);
  const multimodalRoot = path.join(root, 'packages/multimodal-core');
  const multimodal = multimodalSelected ? require('../packages/multimodal-core/dist/manifest.js').createMultimodalManifest(source) : undefined;
  const additional = [{ directory: crmRoot, manifest: crm, openapi: createCrmOpenApi() },
    ...multimodal ? [{ directory: multimodalRoot, manifest: multimodal,
      openapi: require('../packages/multimodal-core/dist/openapi.js').createMultimodalOpenApi() }] : []];
  for (const item of additional) generated(path.join(item.directory, 'openapi.json'), item.openapi);
  for (const [directory, manifest] of [[rentalRoot, rental], ...additional.map(item => [item.directory, item.manifest])]) {
    generated(path.join(directory, 'core.manifest.json'), manifest);
    write(path.join(directory, 'CORE_GUIDE.md'), renderCoreGuide(manifest, guide, source));
    // Every declared file is still required by the normal package reader.
    for (const file of corePackageFiles(manifest)) if (!fs.existsSync(path.join(directory, file)) && file !== 'openapi.json')
      throw Error('同仓构建缺少正式包文件：' + file);
  }
  const publicPlan = createPublicPlatformDataPlan();
  const versions = { platform: json(path.join(root, 'package.json')).version, contract: api.CORE_CONTRACT_VERSION,
    node: process.versions.node, capabilities: {} };
  const packedRental = packCoreDirectory(rentalRoot, versions, rentalHostLegacyApiRoutes());
  const packedAdditional = additional.map(item => ({ ...item, packed: packCoreDirectory(item.directory, versions) }));
  const read = directory => readCorePackageFiles(directory, CORE_ARCHIVE_LIMITS.fileBytes, CORE_ARCHIVE_LIMITS.totalBytes);
  const platformInputs = walk(path.join(root, 'apps/platform-api/prisma'));
  const platformDigest = hash([...platformInputs].sort(([a], [b]) => a.localeCompare(b)).map(([name, bytes]) => name + '\0' + hash(bytes)).join('\n'));
  const release = { versions, source, sha256: platformDigest, data: publicPlan.data };
  const prepared = createRentalDeploymentFiles({ release, pin: { manifest: rental, sha256: packedRental.sha256 },
    coreFiles: read(rentalRoot), publicSchema: fs.readFileSync(path.join(root, 'apps/platform-api/prisma/schema.prisma'), 'utf8'),
    publicMigrations: publicPlan.migrationNames.map((name, index) => ({ name,
      sql: fs.readFileSync(path.join(root, 'apps/platform-api', publicPlan.data.migrations[index].file)) })),
    additionalCores: packedAdditional.map(item => ({ pin: { manifest: item.manifest, sha256: item.packed.sha256 }, files: read(item.directory) })) });
  if (fs.existsSync(path.join(target, 'migrations'))) {
    for (const name of walk(path.join(target, 'migrations')).keys())
      if (!prepared.files.has('migrations/' + name)) throw Error('开发迁移目录含当前计划以外材料，拒绝继续：' + name);
  }
  for (const [name, bytes] of prepared.files) {
    const file = path.join(target, name);
    if (name.endsWith('/migration.sql') && fs.existsSync(file) && !fs.readFileSync(file).equals(Buffer.from(bytes)))
      throw Error('已准备的迁移原文变化，拒绝覆盖：' + name);
    write(file, bytes);
  }
  const sourceFiles = new Map();
  for (const directory of json(path.join(root, 'package.json')).workspaces) {
    for (const [name, bytes] of walk(path.join(root, directory), name =>
      !/(^|\/)(?:node_modules|dist[^/]*|generated|output|prisma-development[^/]*|\.git)(\/|$)/.test(name)
      && !/(^|\/)(?:core\.manifest\.json|CORE_GUIDE\.md|openapi\.json|\.env[^/]*|tsconfig\.tsbuildinfo)$/.test(name)))
      sourceFiles.set(directory + '/' + name, hash(bytes));
  }
  for (const file of ['package.json', 'package-lock.json', 'tsconfig.base.json', 'config/workspace-source.cjs', 'scripts/dev-workspace.cjs'])
    sourceFiles.set(file, hash(fs.readFileSync(path.join(root, file))));
  const sourceSha256 = hash([...sourceFiles].sort(([a], [b]) => a.localeCompare(b)).map(([file, sha]) => file + '\0' + sha).join('\n'));
  const receipt = { format: 'zelo-source-development-1', sourceRoot: root, baseCommit: commit, release: false, sourceSha256,
    lock: path.join(target, 'core.deployment.lock.json'), cores: [rental, ...additional.map(item => item.manifest)].map(m => ({ id: m.id, version: m.version,
      dataVersion: m.data.version, migrations: m.data.migrations.length })),
    platform: versions.platform, generatedAt: new Date().toISOString(),
    packageSha256: { rental: packedRental.sha256, ...Object.fromEntries(packedAdditional.map(item => [item.manifest.id, item.packed.sha256])) } };
  generated(receiptFile, receipt);
  console.log(JSON.stringify(receipt));
  return receipt;
}
function settings(candidateVerifier, web, directory, publicAi) {
  const { loadProjectEnvironment } = require('../config/environment.cjs');
  const env = loadProjectEnvironment({ appDirectory: root, mode: 'development' });
  let database;
  try { database = new URL(env.DATABASE_URL ?? ''); } catch { throw Error('请在根 .env.development.local 配置本机 DATABASE_URL。'); }
  if (database.protocol !== 'mysql:' || !['localhost', '127.0.0.1', '[::1]'].includes(database.hostname) || database.pathname.length < 2)
    throw Error('同仓开发须指定本机 MySQL 及数据库名。');
  const port = (value, fallback) => { const n = Number(value ?? fallback); if (!Number.isInteger(n) || n < 1 || n > 65535) throw Error('开发端口无效'); return n; };
  const apiPort = port(env.API_PORT, 3000), adminPort = port(env.REACT_ADMIN_PORT, 5175);
  if (candidateVerifier && web && apiPort === adminPort) throw Error('固定候选的 API 与后台须使用不同端口。');
  const lock = path.join(target, 'core.deployment.lock.json');
  const selection = candidateVerifier ? candidateVerifier.launchEnvironment(env, web, directory, publicAi) : {
    CORE_DEPLOYMENT_LOCK: lock, RENTAL_DEPLOYMENT_LOCK: lock, RENTAL_AI_MODE: 'disabled'
  };
  return { ...env, ...selection, NODE_ENV: 'development',
    API_HOST: '127.0.0.1', API_PORT: String(apiPort), REACT_ADMIN_PORT: String(adminPort), PORT: String(apiPort),
    API_PROXY_TARGET: `http://127.0.0.1:${apiPort}`, CORS_ALLOWED_ORIGINS: `http://127.0.0.1:${adminPort},http://localhost:${adminPort}`,
    FEDERATION_PUBLIC_ORIGIN: env.FEDERATION_PUBLIC_ORIGIN || `http://127.0.0.1:${adminPort}`,
    CRM_PROCESS_ENV: '1', ZELO_SOURCE_DEVELOPMENT: '1' };
}
async function stop(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  stopping.add(child);
  const exited = new Promise(resolve => child.once('exit', resolve));
  child.kill('SIGTERM');
  const timer = setTimeout(() => child.kill('SIGKILL'), 5000);
  try { await exited; } finally { clearTimeout(timer); }
}
async function shutdown(code) {
  if (closing) return;
  closing = true;
  watchers.forEach(w => w.watcher.close());
  await Promise.all([...children].map(stop));
  process.exit(code);
}
function launch(args, env, cwd = root, ipc = false) {
  const child = spawn(process.execPath, args, { cwd, env: { ...process.env, ...env }, windowsHide: true,
    stdio: ipc ? ['inherit', 'inherit', 'inherit', 'ipc'] : 'inherit' });
  children.add(child);
  child.once('error', () => { children.delete(child); console.error('开发子进程无法启动：' + args[0]); void shutdown(1); });
  child.once('exit', code => {
    children.delete(child);
    if (!closing && !stopping.has(child)) { console.error('开发子进程已退出：' + args[0] + ' (' + code + ')'); void shutdown(1); }
  });
  return child;
}

function waitForCandidateApi(child, lockSha256, port) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => finish(Error('45 秒内未收到本次候选 API 的监听回执。')), 45000);
    function finish(error) {
      clearTimeout(timer);
      child.off('message', listening);
      child.off('disconnect', disconnected);
      child.off('exit', disconnected);
      child.off('error', disconnected);
      if (error) reject(error); else resolve();
    }
    function disconnected() { finish(Error('本次候选 API 在确认监听前结束。')); }
    function listening(message) {
      if (message?.type !== 'zelo-candidate-api-listening') return;
      finish(message.lockSha256 === lockSha256 && message.port === port ? undefined : Error('候选 API 监听回执与所选锁或端口不一致。'));
    }
    child.on('message', listening);
    child.once('disconnect', disconnected);
    child.once('exit', disconnected);
    child.once('error', disconnected);
  });
}

function developmentCandidate(selected) {
  const publicAi = !selected.baseline, verifier = require('./dev-workspace-ai.cjs');
  const directory = publicAi ? require('./rental-host-activation.cjs').candidateDirectory(selected.candidate)
    : require('./rental-platform-baseline.cjs').platformBaselineDirectory(selected.candidate);
  return { verifier, publicAi, directory };
}

/** 每次在新进程使用实际启动选项核固定产物。数据库地址先由 settings 检查，再替换为离线地址。 */
function verifyCandidateLaunch(selected, env, web, apiConfiguration) {
  return run(['scripts/dev-workspace-ai.cjs', selected.candidate, ...(web ? ['--web'] : []),
    ...(selected.baseline ? ['--baseline'] : []), ...(apiConfiguration ? ['--startup-configuration'] : []),
    ...(selected.standardConversations === 'required' ? ['--require-standard-conversations'] : [])], { ...env, ...offline });
}

async function develop(command, selected) {
  const web = command !== 'api';
  const { publicAi, verifier, directory } = selected ? developmentCandidate(selected) : {};
  const profile = verifier?.candidateProfile(directory);
  const env = settings(verifier, web, directory, publicAi);
  const apiEntry = profile ? path.join(directory, publicAi ? profile.apiEntry : profile.ordinaryEntry)
    : 'apps/crm-api/dist-collaboration/rental-collaboration-main.js';
  const startApi = () => launch([apiEntry], env);
  let apiProcess, webProcess;
  const webDirectory = profile ? path.join(directory, profile.web) : 'apps/crm-admin';
  const startWeb = () => launch([path.join(root, 'node_modules/vite/bin/vite.js'), webDirectory, '--config', path.join(webDirectory, 'vite.config.ts'),
    '--configLoader', 'runner', '--mode', profile?.webMode ?? 'monorepo',
    '--host', '127.0.0.1', '--port', env.REACT_ADMIN_PORT, '--strictPort'], env, directory);
  if (selected) {
    const { readOrdinary } = require('./package-rental-host.cjs');
    const readLockDigest = file => hash(readOrdinary(file, 8 * 1024 * 1024));
    const lockDigests = new Map([...new Set([env.RENTAL_DEPLOYMENT_LOCK, env.CORE_DEPLOYMENT_LOCK])]
      .map(file => [file, readLockDigest(file)]));
    const requireStartupLocks = () => {
      for (const [file, digest] of lockDigests) if (readLockDigest(file) !== digest)
        throw Error('启动期间固定候选的部署锁已变化。');
    };
    await verifyCandidateLaunch(selected, env, web, command !== 'admin');
    if (closing) return;
    requireStartupLocks();
    if (command !== 'admin') {
      const lockSha256 = lockDigests.get(env.RENTAL_DEPLOYMENT_LOCK);
      apiProcess = launch([apiEntry], { ...env, CORE_DEPLOYMENT_LOCK: env.RENTAL_DEPLOYMENT_LOCK,
        ZELO_DEV_API_LOCK_SHA256: lockSha256 }, root, true);
      await waitForCandidateApi(apiProcess, lockSha256, Number(env.API_PORT));
      if (closing) return;
      requireStartupLocks();
      if (apiProcess.connected) apiProcess.disconnect();
      console.log(`本次候选 API 已监听：${env.API_PROXY_TARGET}`);
    }
    if (web) webProcess = startWeb();
    console.log(`已核对固定候选：${directory}`);
    return;
  }
  if (command !== 'admin') await build(); else dependencies();
  if (!fs.existsSync(receiptFile)) throw Error('先执行 npm run dev:prepare，准备同仓 Client 和完整包。');
  if (command !== 'admin') {
    const inputs = [...new Set(buildStages(false).map(([directory]) => directory))].flatMap(directory => [
      path.join(directory, 'src'), path.join(directory, 'package.json'),
      ...fs.readdirSync(path.join(root, directory)).filter(name => /^tsconfig.*\.json$/.test(name)).map(name => path.join(directory, name))]);
    inputs.push('packages/crm-core/migrations', 'packages/rental-core/prisma', 'apps/platform-api/prisma',
      ...multimodalSelected ? ['packages/multimodal-core/migrations'] : []);
    const signature = () => hash(inputs.map(input => {
      const source = path.join(root, input);
      if (!fs.existsSync(source)) return input + '\0missing';
      const files = fs.statSync(source).isDirectory() ? walk(source) : new Map([['', fs.readFileSync(source)]]);
      return input + '\0' + hash([...files].sort(([a], [b]) => a.localeCompare(b))
        .map(([name, bytes]) => name + '\0' + hash(bytes)).join('\n'));
    }).join('\n'));
    let attemptedInput = signature();
    let timer, pending = false, busy = false;
    async function rebuild() {
      if (closing) return;
      if (busy) { pending = true; return; }
      let input;
      try { input = signature(); }
      catch (error) { console.error('无法核定开发源码：' + error.message); return; }
      // 同一次保存可收到多批文件事件；只有输入字节变动才停服重建。
      // 失败输入也只构建一次；重复文件事件不能形成失败重建循环。
      if (input === attemptedInput) return;
      attemptedInput = input;
      busy = true;
      await stop(apiProcess);
      await stop(webProcess);
      try {
        if (closing) return;
        await build();
        // 编译过程中确有后继修改，继续构建后继，不启动混合产物。
        if (signature() !== input) { pending = true; return; }
        if (!closing) {
          apiProcess = startApi();
          if (web) webProcess = startWeb();
        }
      }
      catch (error) { console.error('API 保持停止，修正源码后自动重试：' + error.message); }
      finally { busy = false; if (pending) { pending = false; void rebuild(); } }
    }
    for (const input of inputs) {
      const source = path.join(root, input);
      if (!fs.existsSync(source) || watchers.some(w => w.source === source)) continue;
      const watcher = fs.watch(source, { recursive: fs.statSync(source).isDirectory() }, () => { clearTimeout(timer); timer = setTimeout(() => void rebuild(), 500); });
      watcher.on('error', error => { console.error('开发源码监听失败：' + error.message); void shutdown(1); });
      watchers.push({ source, watcher });
    }
    apiProcess = startApi();
  }
  if (web) webProcess = startWeb();
  console.log(`当前源码：${root}\n后台：http://127.0.0.1:${env.REACT_ADMIN_PORT}（Vite 源码 HMR）\nAPI：http://127.0.0.1:${env.API_PORT}（源码构建/监听）`);
}
const previousCoreArchiveUsage = ' [--previous-core-archive <Core-ID=绝对 TGZ> ...]';
const usage = '用法：dev-workspace.cjs prepare|start|admin|api|check|migration-status|migrate\n'
  + `旧底座：dev-workspace.cjs check-platform-baseline [--observer-tree <本地观察器源码树 SHA>] [--previous-rental-package <原 Rental TGZ>]${previousCoreArchiveUsage}\n`
  + '只读采集：dev-workspace.cjs capture-platform-baseline --name <名称> --lock-sha256 <实际 v1 锁 SHA256> '
  + `[(--source-commit <固定提交 SHA> | --observer-tree <本地观察器源码树 SHA>) [--previous-rental-package <原 Rental TGZ>]${previousCoreArchiveUsage} | `
  + `--platform-baseline <已采用候选> | --previous-lock <标准 v1 锁绝对 JSON> [--platform-archive <绝对 TGZ>]${previousCoreArchiveUsage}]\n`
  + '普通 v1 候选：dev-workspace.cjs prepare-platform-baseline --candidate <名称> --baseline <绝对 JSON> --source-commit <完整 SHA> '
  + `[--previous-rental-package <原 Rental TGZ>]${previousCoreArchiveUsage}\n`
  + '普通 v1 前进 Rental：dev-workspace.cjs prepare-rental-baseline --candidate <名称> --platform-baseline <已采用普通候选> --baseline <绝对 JSON> --source-commit <完整 SHA>\n'
  + '普通 v1 候选：dev-workspace.cjs check|start|admin|api --platform-baseline <名称>\n'
  + '公共 AI：dev-workspace.cjs prepare --ai public --candidate <名称> --previous-lock <绝对 JSON> --baseline <绝对 JSON> '
  + `[--platform-archive <绝对 TGZ>]${previousCoreArchiveUsage} --rental-client <绝对 index.d.ts> --source-commit <完整 SHA>\n`
  + '公共 AI：dev-workspace.cjs check|admin --ai public --candidate <名称>\n'
  + '公共 AI 启动：dev-workspace.cjs start|api --ai public --candidate <名称> [--standard-conversations required]\n'
  + '启动前配置：dev-workspace.cjs check-startup --ai public --candidate <名称> [--standard-conversations required]，或 check-startup --platform-baseline <名称>\n'
  + '增量材料：dev-workspace.cjs migration-plan --ai public --candidate <名称> [--baseline <重采基线绝对 JSON>]\n'
  + '只读数据库观察：dev-workspace.cjs activation-db-status --ai public --candidate <名称> --lock-sha256 <实际 v3 锁 SHA256>';

function namedArguments(args, names, optional = [], allowCoreArchives = false) {
  const parsed = {};
  for (let index = 0; index < args.length; index += 2) {
    const flag = args[index], value = args[index + 1];
    if (!value || value.startsWith('--')) throw Error(usage);
    if (allowCoreArchives && flag === '--previous-core-archive') {
      (parsed.previousCoreArchives ??= []).push(value);
      continue;
    }
    if (!Object.hasOwn(names, flag) || Object.hasOwn(parsed, names[flag])) throw Error(usage);
    parsed[names[flag]] = value;
  }
  if (Object.values(names).some(name => !parsed[name] && !optional.includes(name))) throw Error(usage);
  return parsed;
}

const baselineOptions = { '--candidate': 'candidate', '--baseline': 'baseline', '--source-commit': 'sourceCommit' };
function baselineArguments(args, rentalUpgrade = false) {
  const parsed = namedArguments(args, rentalUpgrade ? { ...baselineOptions, '--platform-baseline': 'installed' }
    : { ...baselineOptions, '--previous-rental-package': 'previousRentalPackage' }, ['previousRentalPackage'], !rentalUpgrade);
  if (!path.isAbsolute(parsed.baseline) || !/\.json$/iu.test(parsed.baseline) || !/^[0-9a-f]{40}$/u.test(parsed.sourceCommit)) throw Error(usage);
  return parsed;
}

function activationArguments(command, args) {
  if (!args.length) return undefined;
  if (args[0] === '--platform-baseline' && ['check', 'check-startup', 'start', 'admin', 'api'].includes(command))
    return { ...namedArguments(args, { '--platform-baseline': 'candidate' }), baseline: true };
  if (args[0] !== '--ai' || args[1] !== 'public'
    || !['prepare', 'check', 'check-startup', 'start', 'admin', 'api', 'migration-plan', 'activation-db-status'].includes(command)) throw Error(usage);
  const parsed = namedArguments(args.slice(2), command === 'prepare' ? { ...baselineOptions,
    '--previous-lock': 'previousLock', '--platform-archive': 'platformArchive', '--rental-client': 'rentalClient' }
    : { '--candidate': 'candidate', ...(command === 'migration-plan' ? { '--baseline': 'baselineProof' } : {}),
      ...(command === 'activation-db-status' ? { '--lock-sha256': 'databaseLockSha256' } : {}),
      ...(['check-startup', 'start', 'api'].includes(command) ? { '--standard-conversations': 'standardConversations' } : {}) },
    ['platformArchive', 'baselineProof', 'standardConversations'], command === 'prepare');
  if (command === 'prepare' && (!/^[0-9a-f]{40}$/u.test(parsed.sourceCommit)
    || !['previousLock', 'baseline', 'rentalClient'].every(name => path.isAbsolute(parsed[name]))
    || !/\.json$/iu.test(parsed.previousLock) || !/\.json$/iu.test(parsed.baseline)
    || parsed.platformArchive && (!path.isAbsolute(parsed.platformArchive) || !/\.tgz$/iu.test(parsed.platformArchive)))) throw Error(usage);
  if (parsed.baselineProof && (!path.isAbsolute(parsed.baselineProof) || !/\.json$/iu.test(parsed.baselineProof))) throw Error(usage);
  if (command === 'activation-db-status' && !/^[a-f0-9]{64}$/u.test(parsed.databaseLockSha256)) throw Error(usage);
  if (parsed.standardConversations !== undefined && parsed.standardConversations !== 'required') throw Error(usage);
  return parsed;
}

async function main() {
  const command = process.argv[2] ?? 'start';
  const args = process.argv.slice(3);
  if (command === '--help' && !args.length) { console.log(usage); return; }
  if (command === 'check-platform-baseline') {
    const options = namedArguments(args, { '--previous-rental-package': 'previousRentalPackage', '--observer-tree': 'observerTree' },
      ['previousRentalPackage', 'observerTree'], true);
    if (options.observerTree !== undefined && !/^[a-f0-9]{40}$/u.test(options.observerTree)) throw Error(usage);
    const result = require('./rental-platform-baseline.cjs').inspectLegacyPlatformBaseline(options);
    console.log(JSON.stringify(result));
    if (!result.next) process.exitCode = 1;
    return;
  }
  if (command === 'prepare-platform-baseline') {
    console.log(JSON.stringify(await require('./rental-platform-baseline.cjs').preparePlatformBaseline(baselineArguments(args))));
    return;
  }
  if (command === 'prepare-rental-baseline') {
    console.log(JSON.stringify(await require('./rental-platform-baseline.cjs').prepareRentalBaseline(baselineArguments(args, true))));
    return;
  }
  if (command === 'capture-platform-baseline') {
    const options = namedArguments(args, { '--name': 'name', '--lock-sha256': 'lockSha256', '--platform-baseline': 'installed',
      '--previous-lock': 'previousLock', '--platform-archive': 'platformArchive', '--source-commit': 'sourceCommit',
      '--observer-tree': 'observerTree', '--previous-rental-package': 'previousRentalPackage' },
      ['installed', 'previousLock', 'platformArchive', 'sourceCommit', 'observerTree', 'previousRentalPackage'], true);
    console.log(JSON.stringify(await require('./rental-platform-baseline.cjs').capturePlatformBaseline(options)));
    return;
  }
  const activation = activationArguments(command, args);
  if (command === 'prepare' && activation) {
    const { prepareActivation } = require('./rental-host-activation.cjs');
    console.log(JSON.stringify(await prepareActivation(activation)));
  }
  else if (command === 'prepare') await build();
  else if (command === 'materialize') preparePackages();
  else if (activation && ['check', 'migration-plan'].includes(command)) await run(['scripts/dev-workspace-ai.cjs', activation.candidate,
    ...(activation.baseline ? ['--baseline'] : []), command === 'migration-plan' ? '--migration-plan' : '--web',
    ...(activation.baselineProof ? ['--baseline-proof', activation.baselineProof] : [])], offline);
  else if (activation && command === 'activation-db-status') await run(['scripts/dev-workspace-ai.cjs', activation.candidate,
    '--database-lock-sha256', activation.databaseLockSha256], offline);
  else if (activation && command === 'check-startup') {
    const { verifier, publicAi, directory } = developmentCandidate(activation);
    await verifyCandidateLaunch(activation, settings(verifier, true, directory, publicAi), true, true);
  }
  else if (command === 'check') { dependencies(); console.log('同仓 workspace 与实际依赖链接通过'); }
  else if (['start', 'admin', 'api'].includes(command)) await develop(command, activation);
  else if (['migration-status', 'migrate'].includes(command)) {
    const env = settings();
    if (!fs.existsSync(receiptFile)) throw Error('先执行 dev:prepare，迁移不会自动准备或重置数据库。');
    await run(['node_modules/prisma/build/index.js', 'migrate', command === 'migrate' ? 'deploy' : 'status',
      '--schema', path.join(target, 'schema.prisma')], env);
  } else throw Error(usage);
}
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => void shutdown(0));
if (require.main === module) main().catch(error => { console.error(error.message); void shutdown(1); });
module.exports = { dependencies, preparePackages };
