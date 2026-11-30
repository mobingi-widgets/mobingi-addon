// node test/run.js [words] - every suite (unit: node; page: Electron through test/lib/page-app - offscreen, never on
// the screen), or those whose name has one of the words. MOBINGI_DEVMARK: a script preloaded into every Electron run
// (the workspace's devmark.js marks any window a dev run opens).
'use strict';

const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const ELECTRON = require(path.join(ROOT, 'node_modules', 'electron'));
const words = process.argv.slice(2);
const suites = [];
for (const [dir, ext, cmd, pre] of [['unit', '.test.js', process.execPath, []], ['page', '.page.js', ELECTRON, [path.join(__dirname, 'lib', 'page-app')]]]) {
  const d = path.join(__dirname, dir);
  if (!fs.existsSync(d)) continue;
  for (const f of fs.readdirSync(d).sort()) {
    if (!f.endsWith(ext)) continue;
    if (words.length && !words.some((w) => `${dir}/${f}`.includes(w))) continue;
    suites.push({ name: `${dir}/${f}`, cmd, args: [...pre, path.join(d, f)] });
  }
}
const env = { ...process.env, ELECTRON_ENABLE_LOGGING: '' };
if (process.env.MOBINGI_DEVMARK) {
  env.NODE_OPTIONS = `${env.NODE_OPTIONS || ''} --require "${process.env.MOBINGI_DEVMARK.replace(/\\/g, '/')}"`.trim();
  env.DEV_MARK = process.env.MOBINGI_DEVMARK_TEXT || 'npm test · mobingi-addon (화면 밖)';
}
let passed = 0;
const t0 = Date.now();
for (const s of suites) {
  const t = Date.now();
  const r = spawnSync(s.cmd, s.args, { cwd: ROOT, env, encoding: 'utf8', timeout: 300000, windowsHide: true });
  const out = `${r.stdout || ''}`;
  const checks = Number((out.match(/^(\d+) checks$/m) || [0, 0])[1]);
  const ok = r.status === 0;
  passed += ok;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${s.name.padEnd(34)} ${String(checks).padStart(3)} checks ${((Date.now() - t) / 1000).toFixed(1).padStart(5)} s`);
  if (!ok) {
    for (const line of out.split('\n')) if (/^FAIL |SOME FAILED/.test(line)) console.log(`       ${line}`);
    if (r.status !== 0) console.log(`       (exit ${r.status})`);
    const err = `${r.stderr || ''}`.trim().split('\n').slice(-8);
    if (err.join('')) for (const l of err) console.log(`       ! ${l}`);
  }
}
console.log(`\n${passed} / ${suites.length} suites passed · ${Math.round((Date.now() - t0) / 1000)} s`);
process.exit(passed === suites.length ? 0 : 1);
