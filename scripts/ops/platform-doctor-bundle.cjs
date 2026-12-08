#!/usr/bin/env node
'use strict';
/** 白名单诊断包：只收正式脱敏观察，不扫描日志/环境/业务目录，不联网或上传。
 * 先预览固定摘要，再显式保存同一内容；只删除本工具能逐字核同的单个包。 */
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const files = require('./platform-doctor-files.cjs');
const { contract } = require('./platform-doctor-observe.cjs');
const LIMIT = 1024 * 1024;
const FORMAT = 'zelo-diagnostic-bundle-1';
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const json = bytes => JSON.parse(bytes.toString('utf8'));
function prepare(input, now = Date.now()) {
  const value = json(files.read(input, LIMIT));
  const snapshot = value.state === 'observed' ? value.snapshot : value;
  return assemble(snapshot, now);
}
function assemble(snapshot, now, allowExpired = false) {
  contract().assertPlatformDiagnosticSnapshot(snapshot);
  if (snapshot.projection.audience !== 'maintainer') throw Error('projection');
  const observed = Date.parse(snapshot.observedAt), expires = observed + 24 * 60 * 60 * 1000;
  if (observed > now + 30000 || !allowExpired && expires <= now) throw Error('snapshot_expired');
  const first = Math.max(Date.parse(snapshot.coverage.retainedFrom), observed - snapshot.policy.retentionMs);
  // 仅收这次原有限窗口；不回读/拼接磁盘历史或其它主体曾经获取的资料。
  const observations = snapshot.observations.filter(item => Date.parse(item.observedAt) >= first
    && Date.parse(item.observedAt) <= observed);
  const bundle = { format: FORMAT, generatedAt: snapshot.observedAt, expiresAt: new Date(expires).toISOString(),
    transport: 'local_only', retention: 'explicit_delete_within_24h',
    included: ['version_and_selection_digest', 'layered_observation', 'bounded_redacted_samples', 'effective_sampling_policy'],
    excluded: ['credentials', 'raw_sql_and_parameters', 'request_and_model_content', 'business_rows', 'raw_logs', 'environment_files'],
    snapshot: { ...snapshot, observations } };
  const bytes = Buffer.from(JSON.stringify(bundle, null, 2) + '\n');
  if (bytes.length > LIMIT) throw Error('bundle_size');
  return { bundle, bytes, sha256: sha256(bytes), length: bytes.length };
}
function location(directory, digest) {
  if (!path.isAbsolute(directory) || !files.HASH.test(digest)) throw Error('bundle_location');
  files.ordinary(directory, true);
  return path.join(directory, `zelo-diagnostics-${digest}.json`);
}
function save(preview, directory, expected) {
  if (preview.sha256 !== expected) throw Error('preview_changed');
  const file = location(directory, expected);
  const fd = fs.openSync(file, 'wx', 0o600);
  const identity = fs.fstatSync(fd);
  let complete = false;
  try {
    try {
      fs.writeFileSync(fd, preview.bytes);
      fs.fsyncSync(fd);
      complete = true;
    } finally { fs.closeSync(fd); }
  } catch (error) {
    if (!complete) {
      const current = fs.lstatSync(file), partial = files.read(file, LIMIT);
      if (current.dev !== identity.dev || current.ino !== identity.ino
        || !partial.equals(preview.bytes.subarray(0, partial.length))) throw Error('partial_bundle_identity_changed');
      fs.unlinkSync(file);
    }
    throw error;
  }
  if (!complete || !files.read(file, LIMIT).equals(preview.bytes)) throw Error('bundle_write_unconfirmed');
  return { file, sha256: expected, bytes: preview.length, expiresAt: preview.bundle.expiresAt, uploaded: false };
}
function inspect(directory, digest, allowExpired = false, now = Date.now()) {
  const file = location(directory, digest), bytes = files.read(file, LIMIT);
  if (sha256(bytes) !== digest) throw Error('bundle_digest');
  const bundle = json(bytes);
  if (bundle.format !== FORMAT || bundle.transport !== 'local_only') throw Error('bundle_format');
  const expected = assemble(bundle.snapshot, now, allowExpired);
  if (!expected.bytes.equals(bytes)) throw Error('bundle_contract');
  return { file, bytes, bundle };
}
function remove(directory, digest) {
  const read = inspect(directory, digest, true);
  const before = fs.lstatSync(read.file);
  // 删除前再核同一普通文件及摘要，绝不递归处理目录或其它包。
  const bytes = files.read(read.file, LIMIT), current = fs.lstatSync(read.file);
  if (before.dev !== current.dev || before.ino !== current.ino || before.mtimeMs !== current.mtimeMs
    || sha256(bytes) !== digest) throw Error('bundle_changed');
  fs.unlinkSync(read.file);
  if (files.exists(read.file)) throw Error('bundle_delete_unconfirmed');
  return { sha256: digest, deleted: true };
}
function argsFor(args) {
  const [command, ...rest] = args, values = {};
  if (!['preview', 'save', 'inspect', 'delete'].includes(command)) throw Error('usage');
  for (let i = 0; i < rest.length; i += 2) {
    if (!['--input', '--directory', '--sha256'].includes(rest[i]) || !rest[i + 1] || rest[i + 1].startsWith('--')
      || Object.hasOwn(values, rest[i])) throw Error('usage');
    values[rest[i]] = rest[i + 1];
  }
  const expected = command === 'preview' ? ['--input'] : command === 'save' ? ['--input', '--directory', '--sha256'] : ['--directory', '--sha256'];
  if (Object.keys(values).length !== expected.length || expected.some(key => !values[key])
    || values['--input'] && !path.isAbsolute(values['--input'])) throw Error('usage');
  return { command, values };
}
function main(args = process.argv.slice(2)) {
  if (args.length === 1 && args[0] === '--help') {
    console.log(`node scripts/ops/platform-doctor-bundle.cjs preview --input <绝对观察JSON>
node scripts/ops/platform-doctor-bundle.cjs save --input <同一JSON> --directory <已有独占目录> --sha256 <预览摘要>
node scripts/ops/platform-doctor-bundle.cjs inspect|delete --directory <同一目录> --sha256 <同一摘要>
preview 输出完整脱敏内容供审阅；上限1MiB，最多200条原有限采样，24小时有效。
save 只写本地新文件；不自动外传。过期须显式delete；原观察JSON由创建者另行清理。`);
    return 0;
  }
  try {
    const { command, values } = argsFor(args), input = values['--input'], directory = values['--directory'], digest = values['--sha256'];
    if (command === 'preview') {
      const preview = prepare(input);
      console.log(JSON.stringify({ sha256: preview.sha256, bytes: preview.length, bundle: preview.bundle }, null, 2));
    } else if (command === 'save') console.log(JSON.stringify(save(prepare(input), directory, digest)));
    else if (command === 'inspect') console.log(JSON.stringify(inspect(directory, digest).bundle, null, 2));
    else console.log(JSON.stringify(remove(directory, digest)));
    return 0;
  } catch { console.error('诊断包未完成：核参数、同版脱敏合同、预览摘要、保留期及独占普通目录；没有上传。'); return 2; }
}
if (require.main === module) process.exitCode = main();
module.exports = { prepare, save, inspect, remove, argsFor, main };
