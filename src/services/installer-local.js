// installer (local-build flavour - a real implementation of services/index.js's installer, there to show one slots in
// and to hold the contract test to more than the stand-in; the host runs it only with MOBINGI_ADDON_IMPL=local). The real host downloads the add-on's signed
// release zip (the overlays' updater: minisign over the file, blake2b) and unpacks it; the local concept copies the
// app's own folder (feeds/apps.local.json "source") - and checks the same kind of thing: a digest over every file it
// takes must be the list's, or nothing is installed. Each add-on lives in <data>/addons/<id>/ (replaced whole, so an
// update never leaves a mix); what is installed is <data>/installed.json.
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const TAKE = ['package.json', 'src', 'assets', 'icons', 'notice.html'];   // what a build ships (no test/, docs/, node_modules/)
const SKIP = /(^|[\\/])(node_modules|\.git|__pycache__|test|docs)([\\/]|$)/;

function files(root) {
  const out = [];
  const walk = (rel) => {
    const abs = path.join(root, rel);
    let st;
    try { st = fs.statSync(abs); } catch { return; }
    if (SKIP.test(rel)) return;
    if (st.isDirectory()) for (const n of fs.readdirSync(abs).sort()) walk(rel ? path.join(rel, n) : n);
    else if (st.isFile()) out.push(rel.split(path.sep).join('/'));
  };
  for (const t of TAKE) walk(t);
  return out.sort();
}

// sha256 over every file's path and bytes, in order - the same on both ends (make-local-feed and here)
function digest(root) {
  const h = crypto.createHash('sha256');
  for (const f of files(root)) {
    h.update(f);
    h.update('\0');
    h.update(fs.readFileSync(path.join(root, f)));
    h.update('\0');
  }
  return h.digest('hex');
}

function create({ dataDir, feedDir = path.join(__dirname, '..', '..', 'feeds') }) {
  const addonsDir = path.join(dataDir, 'addons');
  const regFile = path.join(dataDir, 'installed.json');
  const read = () => { try { return JSON.parse(fs.readFileSync(regFile, 'utf8')); } catch { return {}; } };
  const write = (r) => { fs.mkdirSync(dataDir, { recursive: true }); fs.writeFileSync(regFile, JSON.stringify(r, null, 1)); };

  function installed() { return read(); }
  function dirOf(id) { return path.join(addonsDir, id); }

  const step = (onStep, n, name, text) => { if (onStep) onStep({ step: name, n, of: 4, text }); };

  // entry: a catalog entry ("source" relative to feedDir). -> { ok, why?, version }
  async function install(entry, { onStep } = {}) {
    const src = path.resolve(feedDir, entry.source || '');
    step(onStep, 1, 'download', `${entry.id}-${entry.version} 가져오는 중 (로컬 빌드)`);
    if (!entry.source || !fs.existsSync(path.join(src, 'package.json'))) return { ok: false, why: '설치원(로컬 빌드)을 찾지 못함' };
    const tmp = path.join(addonsDir, `.${entry.id}.new`);
    fs.rmSync(tmp, { recursive: true, force: true });
    fs.mkdirSync(tmp, { recursive: true });
    for (const f of files(src)) {
      fs.mkdirSync(path.dirname(path.join(tmp, f)), { recursive: true });
      fs.copyFileSync(path.join(src, f), path.join(tmp, f));
    }
    step(onStep, 2, 'verify', '다이제스트 확인');
    const got = digest(tmp);
    if (!/^[0-9a-f]{64}$/.test(entry.digest || '') || got !== entry.digest) {
      fs.rmSync(tmp, { recursive: true, force: true });
      return { ok: false, why: '서명(다이제스트)이 없거나 모양이 틀림 — 설치하지 않음' };
    }
    const version = JSON.parse(fs.readFileSync(path.join(tmp, 'package.json'), 'utf8')).version;
    if (version !== entry.version) {
      fs.rmSync(tmp, { recursive: true, force: true });
      return { ok: false, why: `받은 판(${version})이 목록(${entry.version})과 다름` };
    }
    step(onStep, 3, 'unpack', '자리에 놓는 중');
    const dest = dirOf(entry.id);
    const old = path.join(addonsDir, `.${entry.id}.old`);
    fs.rmSync(old, { recursive: true, force: true });
    if (fs.existsSync(dest)) fs.renameSync(dest, old);
    fs.renameSync(tmp, dest);
    fs.rmSync(old, { recursive: true, force: true });
    step(onStep, 4, 'register', '설치 목록에 기록');
    const r = read();
    r[entry.id] = { version, digest: got, at: new Date().toISOString(), enabled: r[entry.id] ? !!r[entry.id].enabled : false };
    write(r);
    return { ok: true, version };
  }

  // the add-on's files and its entry; its own settings / data (addon-data/<id>) stay unless purge
  async function remove(id, { onStep, purge = false } = {}) {
    const r = read();
    if (!r[id]) return { ok: false, why: '설치되어 있지 않음' };
    if (onStep) onStep({ step: 'files', n: 1, of: 2, text: '애드온 파일 지우는 중' });
    fs.rmSync(dirOf(id), { recursive: true, force: true });
    if (purge) fs.rmSync(path.join(dataDir, 'addon-data', id), { recursive: true, force: true });
    if (onStep) onStep({ step: 'register', n: 2, of: 2, text: '설치 목록에서 지움' });
    delete r[id];
    write(r);
    return { ok: true };
  }

  function setEnabled(id, on) {
    const r = read();
    if (!r[id]) return false;
    r[id].enabled = !!on;
    write(r);
    return true;
  }

  return { installed, install, remove, setEnabled, dirOf };
}

module.exports = { create, digest, files };
