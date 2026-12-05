// installer (real) - an add-on's signed release, installed (user 2026-12-01). The entry comes from source-feed.js; the
// code zip is the one the overlays' own updates swap in (<id>-<v>-app.zip, resources\app of the built app).
//   download  the zip, its size cap the feed's size
//   verify    size and sha256 as the signed feed says, then the zip's own minisign signature (its file name) - the
//             overlays' updater's checks (minisig.js)
//   unpack    into addons/<id>/.<v>.new with Windows' tar.exe; package.json must be this add-on (its id, or the
//             manifest's "package") at this version
//   register  .<v>.new -> addons/<id>/<v>; installed.json points at it; the version before is kept (one: rollback),
//             older ones go
// Anything failing on the way: the temp folder goes and nothing else changed - the version that ran before stays.
// Refused before downloading: an entry not ok (the list said why - another Electron, a newer host needed).
// remove(): the add-on's folder; its data (addon-data/<id>) only with purge (the confirm card's choice, kept by default).
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const minisig = require('./minisig');

const MAX_APP = 64 << 20;

// a name in the zip that could land outside the folder: a .. part, a rooted path, a drive letter
const unsafeName = (n) => n.split(/[\\/]/).includes('..') || /^[\\/]/.test(n) || /^[A-Za-z]:/.test(n);

// create({ dataDir, net, publicKey? })
function create({ dataDir, net, publicKey }) {
  const addonsDir = path.join(dataDir, 'addons');
  const regFile = path.join(dataDir, 'installed.json');
  const read = () => { try { return JSON.parse(fs.readFileSync(regFile, 'utf8')); } catch { return {}; } };
  const write = (r) => {
    fs.mkdirSync(dataDir, { recursive: true });
    const tmp = `${regFile}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(r, null, 1));
    fs.renameSync(tmp, regFile);
  };
  const versionDir = (id, v) => path.join(addonsDir, id, v);

  function installed() { return read(); }
  // the folder the runtime loads: the installed version's
  function dirOf(id) { const r = read()[id]; return r ? versionDir(id, r.version) : path.join(addonsDir, id, '-'); }

  const step = (onStep, n, name, text) => { if (onStep) onStep({ step: name, n, of: 4, text }); };

  // 업데이트 대기열 (user 2026-12-05): two steps - prepare (download, verify, unpack into .<v>.new: the add-on keeps
  // running, nothing installed changes) then commit (register it: the runtime stops and starts the add-on around
  // this only). cancelled() true while downloading -> stopped, the temp folder gone, { ok: false, cancelled: true }.
  // install = both, as before.
  async function install(entry, opts = {}) {
    const p = await prepare(entry, opts);
    return p.ok ? commit(p.staged, opts) : p;
  }

  async function prepare(entry, { onStep, cancelled } = {}) {
    if (!entry || !entry.asset || !entry.version) return { ok: false, why: '목록에 받을 파일이 없음' };
    if (entry.ok === false) return { ok: false, why: entry.why || '설치할 수 없는 항목' };
    const { id, version, asset } = entry;
    const tmp = path.join(addonsDir, id, `.${version}.new`);
    const fail = (why, extra = {}) => { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* left for next time */ } return { ok: false, why, ...extra }; };
    const stopped = () => !!(cancelled && cancelled());
    let zip;
    try {
      step(onStep, 1, 'download', `${asset.name} 받는 중`);
      zip = await net.download(asset.url, Math.min(MAX_APP, asset.size + 1024), (got) => {
        if (stopped()) throw Object.assign(new Error('취소'), { cancelled: true });
        step(onStep, 1, 'download', `${asset.name} 받는 중 ${Math.floor((got / asset.size) * 100)}%`);
      });
      if (stopped()) return fail('대기열에서 뺌', { cancelled: true });
      step(onStep, 2, 'verify', '크기 · sha256 · 서명 확인');
      if (zip.length !== asset.size) return fail('파일 크기가 목록과 다름 — 설치하지 않음');
      if (crypto.createHash('sha256').update(zip).digest('hex') !== asset.sha256) return fail('sha256이 목록과 다름 — 설치하지 않음');
      const sig = await net.download(`${asset.url}.minisig`, 65536);
      minisig.verify(zip, sig.toString('utf8'), asset.name, publicKey);
    } catch (e) {
      if (stopped()) return fail('대기열에서 뺌', { cancelled: true });
      return fail(e.cut ? `받는 중 끊김 — 설치하지 않음 (${e.message})` : e.tampered ? `서명이 맞지 않음 — 설치하지 않음 (${e.message})` : `받지 못함: ${e.message}`);
    }
    step(onStep, 3, 'unpack', '푸는 중');
    try {
      fs.rmSync(tmp, { recursive: true, force: true });
      fs.mkdirSync(tmp, { recursive: true });
      const zipPath = path.join(addonsDir, id, `.${asset.name}`);
      fs.writeFileSync(zipPath, zip);
      const tar = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
      const bin = fs.existsSync(tar) ? tar : 'tar';
      try {
        // the names first, before anything is written: a '..' part, a rooted path or a drive letter -> refused (tar
        // refuses those itself too, and the zip is signed - this is the third line, ASCII checks so any codepage works)
        const names = execFileSync(bin, ['-tf', zipPath], { windowsHide: true, encoding: 'latin1' }).split(/\r?\n/).filter(Boolean);
        if (names.some(unsafeName)) return fail('이상한 경로가 들어 있음 — 설치하지 않음');
        execFileSync(bin, ['-xf', zipPath, '-C', tmp], { windowsHide: true });
      } finally { fs.rmSync(zipPath, { force: true }); }
      const pkg = JSON.parse(fs.readFileSync(path.join(tmp, 'package.json'), 'utf8'));
      if (pkg.name !== (entry.package || id)) return fail(`받은 코드가 이 애드온 것이 아님 (${pkg.name})`);   // (package: the manifest's, when not the id)
      if (pkg.version !== version) return fail(`받은 코드의 판(${pkg.version})이 목록(${version})과 다름`);
    } catch (e) {
      return fail(`풀지 못함: ${e.message}`);
    }
    return { ok: true, staged: { id, version, tmp, sha256: asset.sha256 } };
  }

  // the prepared folder -> the installed version (synchronous: nothing else runs between reading and writing the list)
  function commit(staged, { onStep } = {}) {
    const { id, version, tmp } = staged;
    if (!fs.existsSync(path.join(tmp, 'package.json'))) return { ok: false, why: '받아 둔 파일이 없음 — 다시 업데이트' };
    step(onStep, 4, 'register', '설치 목록에 기록');
    const r = read();
    const before = r[id] || null;
    const dest = versionDir(id, version);
    fs.rmSync(dest, { recursive: true, force: true });
    fs.renameSync(tmp, dest);
    const previous = before && before.version !== version ? before.version : (before && before.previous) || null;
    r[id] = { version, previous, sha256: staged.sha256, at: new Date().toISOString(), enabled: before ? !!before.enabled : false };
    write(r);
    // one version kept aside; the rest go
    for (const n of fs.readdirSync(path.join(addonsDir, id))) {
      if (n !== version && n !== previous) fs.rmSync(path.join(addonsDir, id, n), { recursive: true, force: true });
    }
    return { ok: true, version };
  }

  // back to the version kept aside (the one installed before the last update) -> { ok, version?, why? }
  function rollback(id) {
    const r = read();
    const cur = r[id];
    if (!cur || !cur.previous || !fs.existsSync(path.join(versionDir(id, cur.previous), 'package.json'))) return { ok: false, why: '되돌릴 이전 판이 없음' };
    r[id] = { ...cur, version: cur.previous, previous: cur.version, at: new Date().toISOString() };
    write(r);
    return { ok: true, version: r[id].version };
  }

  async function remove(id, { onStep, purge = false } = {}) {
    const r = read();
    if (!r[id]) return { ok: false, why: '설치되어 있지 않음' };
    if (onStep) onStep({ step: 'files', n: 1, of: 2, text: purge ? '애드온 파일과 데이터 지우는 중' : '애드온 파일 지우는 중 (데이터는 남김)' });
    fs.rmSync(path.join(addonsDir, id), { recursive: true, force: true });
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

  return { installed, install, prepare, commit, remove, setEnabled, rollback, dirOf };
}

module.exports = { create, unsafeName };
