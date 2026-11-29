'use strict';
/** Linux MySQL 8.4 原客户端适配。凭据仅来自显式进程配置并经子进程环境传入；不加载默认配置。
 * 只操作调用方已选择的数据库；本模块不打印 SQL、连接资料、dump 或底层错误。 */
const { spawn, execFile } = require('node:child_process');
const { createHash } = require('node:crypto');
const { parseDatabaseUrl } = require('./dedicated-env.cjs');
const MAX_BYTES = 64 * 1024 * 1024;
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
function configuration(raw) {
  parseDatabaseUrl(raw);
  const url = new URL(raw);
  const database = decodeURIComponent(url.pathname.slice(1));
  if (!/^[A-Za-z][A-Za-z0-9_]{0,63}$/u.test(database) || url.hash || [...url.searchParams.keys()].some(key => !['connection_limit', 'pool_timeout'].includes(key)))
    throw Error('mysql_configuration_invalid');
  return { host: url.hostname, port: url.port || '3306', user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password), database,
    identity: hash(JSON.stringify([url.hostname, url.port || '3306', database])) };
}
function options(config, command) {
  const common = ['--no-defaults', '--protocol=TCP', '--host=' + config.host, '--port=' + config.port, '--user=' + config.user,
    '--default-character-set=utf8mb4'];
  const env = { PATH: process.env.PATH, HOME: '/nonexistent', LANG: 'C.UTF-8', MYSQL_PWD: config.password };
  return { args: command === 'mysql' ? [...common, '--connect-timeout=5', '--batch', '--raw', '--skip-column-names', '--unbuffered', '--database=' + config.database] : common, env };
}
function run(config, command, args, input, timeout = 120000) {
  const selection = options(config, command);
  return new Promise((resolve, reject) => {
    const child = execFile(command, [...selection.args, ...args], { env: selection.env, encoding: 'buffer',
      timeout, maxBuffer: MAX_BYTES, windowsHide: true }, (error, stdout) => error ? reject(Error('mysql_command_unconfirmed')) : resolve(stdout));
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  });
}
const query = async (config, sql) => (await run(config, 'mysql', [], sql, 15000)).toString('utf8').trim();
const name = value => {
  if (!/^[A-Za-z_][A-Za-z0-9_]{0,127}$/u.test(value)) throw Error('mysql_object_name_invalid');
  return '`' + value + '`';
};
async function inventory(config) {
  const version = await query(config, 'SELECT VERSION();');
  if (!/^8\.4\.\d+(?:[-.][A-Za-z0-9_.-]+)?$/u.test(version)) throw Error('mysql_version_unsupported');
  const rows = await query(config, "SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_TYPE='BASE TABLE' ORDER BY TABLE_NAME;");
  const tables = rows ? rows.split('\n') : [];
  tables.forEach(name);
  if (tables.length > 1024) throw Error('mysql_table_limit');
  const extra = await query(config, "SELECT (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_TYPE<>'BASE TABLE')+(SELECT COUNT(*) FROM information_schema.ROUTINES WHERE ROUTINE_SCHEMA=DATABASE())+(SELECT COUNT(*) FROM information_schema.EVENTS WHERE EVENT_SCHEMA=DATABASE())+(SELECT COUNT(*) FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA=DATABASE());");
  if (extra !== '0') throw Error('mysql_non_table_objects_require_owner');
  return tables;
}
async function migrationFingerprint(config) {
  const bytes = await query(config, "SELECT JSON_OBJECT('id',id,'name',migration_name,'checksum',checksum,'finished',finished_at,'rolledBack',rolled_back_at,'steps',applied_steps_count,'logs',logs) FROM _prisma_migrations ORDER BY started_at,id;");
  return hash(bytes);
}
async function dataFingerprint(config) {
  const bytes = await run(config, 'mysqldump', ['--skip-lock-tables', '--single-transaction', '--no-tablespaces', '--set-gtid-purged=OFF',
    '--column-statistics=0', '--skip-triggers', '--no-create-info', '--skip-comments', '--skip-add-locks', '--skip-disable-keys',
    '--skip-extended-insert', '--complete-insert', '--hex-blob', '--order-by-primary', config.database]);
  return hash(bytes);
}
async function dump(config) {
  const bytes = await run(config, 'mysqldump', ['--skip-lock-tables', '--single-transaction', '--no-tablespaces', '--set-gtid-purged=OFF',
    '--column-statistics=0', '--skip-triggers', '--hex-blob', '--order-by-primary', '--databases', config.database]);
  if (!bytes.length || !bytes.includes('-- Dump completed on')) throw Error('mysql_dump_incomplete');
  return bytes;
}

/** 持有源库已有普通表读锁时取数据库/文件一致点；不锁其它数据库或写任何原账。
 * 表清单前后另核，读锁连接关闭即释放。整个备份超时/失败由finally结束该连接。 */
async function withReadLock(config, tables, work) {
  if (!tables.length) throw Error('mysql_source_empty');
  const selection = options(config, 'mysql');
  const child = spawn('mysql', selection.args, { env: selection.env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  child.stdin.on('error', () => {});
  child.stderr.resume();
  let closed = false;
  const exit = new Promise(resolve => child.once('close', code => { closed = true; resolve(code); }));
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('mysql_read_lock_timeout')), 10000);
      const fail = () => { clearTimeout(timer); reject(Error('mysql_read_lock_unavailable')); };
      child.once('error', fail); child.once('close', fail);
      let output = '';
      const read = bytes => {
        output += bytes.toString('utf8');
        if (output.length > 4096) return fail();
        if (output.includes('ZELO_BACKUP_READ_LOCK\n')) {
          clearTimeout(timer); child.off('error', fail); child.off('close', fail); child.stdout.off('data', read); child.stdout.resume(); resolve();
        }
      };
      child.stdout.on('data', read);
      child.stdin.write('SET SESSION lock_wait_timeout=5; LOCK TABLES ' + tables.map(table => name(table) + ' READ').join(',')
        + "; SELECT 'ZELO_BACKUP_READ_LOCK';\n");
    });
    const result = await work();
    if (closed) throw Error('mysql_read_lock_lost');
    return result;
  } finally {
    if (!closed) child.stdin.end('UNLOCK TABLES;\nquit\n');
    const timer = setTimeout(() => child.kill(), 3000);
    await exit;
    clearTimeout(timer);
  }
}
module.exports = { MAX_BYTES, configuration, query, inventory, migrationFingerprint, dataFingerprint, dump, withReadLock, run };
