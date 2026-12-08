#!/usr/bin/env node
'use strict';
/** 当前维护会话的正式脱敏观察消费者；复用原 HTTPS/回环、无重定向及有界响应运输。
 * 不读取.env、不登录/刷新、不执行修复或上传诊断；未知绝不推断未初始化或可重发。 */
const path = require('node:path');
const { createRequire } = require('node:module');
const files = require('./platform-doctor-files.cjs');
const { connection, requestJson } = require('./platform-doctor-upgrade.cjs');
const root = path.resolve(__dirname, '../..');
function contract() {
  const resolver = createRequire(path.join(root, 'package.json'));
  return resolver(files.localDependency(root, resolver.resolve('@rental-os/platform-contracts/diagnostics')));
}
async function readDiagnostics(environment = process.env, fetcher = globalThis.fetch) {
  try {
    const api = contract();
    const snapshot = await requestJson(connection(environment), api.PLATFORM_DIAGNOSTICS_PATH.slice(1), undefined, fetcher);
    api.assertPlatformDiagnosticSnapshot(snapshot);
    if (snapshot.projection.audience !== 'maintainer') throw Error('projection');
    const age = Date.now() - Date.parse(snapshot.observedAt);
    if (age < -30000 || age > 60000) throw Error('stale');
    const blocked = snapshot.layers.some(layer => ['unavailable', 'degraded'].includes(layer.state));
    const incomplete = snapshot.layers.some(layer => ['unknown', 'not_checked'].includes(layer.state));
    return { state: 'observed', exitCode: blocked ? 1 : incomplete ? 2 : 0, snapshot };
  } catch (error) {
    const refused = error?.statusCode === 401 || error?.statusCode === 403;
    return { state: refused ? 'denied' : 'unknown', exitCode: refused ? 1 : 2,
      reason: refused ? 'current_maintenance_authority_required' : 'observation_unavailable',
      repair: '核同版 diagnostics 出口、当前 SaaS 会话与 system:params:manage 权限；缺来源保持未检查。' };
  }
}
async function main(args = process.argv.slice(2)) {
  if (args.length === 1 && args[0] === '--help') {
    console.log('node scripts/ops/platform-doctor-observe.cjs\n只读 PLATFORM_DOCTOR_API_URL 和 PLATFORM_DOCTOR_ACCESS_TOKEN；输出脱敏 JSON，不读 .env。\n退出0：各层有据可用；1：已知缺项/失权；2：仍有未检查或读取未确认。');
    return 0;
  }
  if (args.length) { console.error('参数无效；运行 --help。'); return 2; }
  const result = await readDiagnostics();
  console.log(JSON.stringify(result, null, 2));
  return result.exitCode;
}
if (require.main === module) main().then(code => { process.exitCode = code; });
module.exports = { contract, readDiagnostics, main };
