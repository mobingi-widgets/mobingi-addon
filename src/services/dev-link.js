// 개발 모드 (user 2026-12-01: "개발 환경에서 각 ... 앱을 빠르게 띄워 볼 수 있는 해결책" - without a beta release each
// time): the workspace's own app folders as add-ons, linked - nothing copied, downloaded or signature-checked; the
// host loads each straight from its working tree, so an edit is in after 다시 불러오기 (off, its modules dropped, on).
// Only for a developer's host: refused in a packaged build (app.isPackaged) and for any folder outside the workspace -
// the installed host never has this code path (services/index.js gives impl 'dev' only to an unpackaged run).
//
// source  the list: every app folder of the workspace this host's tree sits in (APPS below) whose package.json is
//         there - its version and main from it, the add-on manifest from APPS (what the feeds repo's apps.json says
//         for a released one)
// linker  installer-shaped: install = record the folder (installed.json { version, link, enabled }); dirOf = that
//         folder; remove = the record only (the working tree is never touched; addon-data with purge); installed()
//         reads each version from its package.json now (a linked one is never "behind")
'use strict';

const fs = require('fs');
const path = require('path');
const catalog = require('../catalog');

// the workspace: the folder above this host's tree (mobingi-addon/)
const WORKSPACE = path.resolve(__dirname, '..', '..', '..');
const APPS = {
  'mangho-scanner': { name: '망호 스캐너', summary: '에반 갤러리 망호 말머리 최근 글을 게임 창 옆에 — 출항한 글은 흐리게.', permissions: ['net', 'overlay'], hosts: ['gall.dcinside.com', 'dcimg5.dcinside.com'] },
  'homework-helper': { name: '숙제도우미', summary: '캐릭터별 일일 · 주간 숙제 체크리스트 (게임은 건드리지 않음).', permissions: ['overlay'] },
  'scroll-widget': { name: '주간 납품 위젯', summary: '주간 납품 스크롤 진행 — 캐릭터별 생활 스킬 · 재료 · 창고', permissions: ['connector.read', 'connector.paid', 'overlay'], early: true, package: 'mobingi-scroll-widget' },
  'weight-widget': { name: '무게추', summary: '보관처별 무게·수량을 트리맵으로', permissions: ['connector.read', 'overlay'], early: true, package: 'weight-widget' },
  'relentless-automation': { name: '극악무도한 자동화', summary: '아이템 비축 시나리오 — 정한 날개 한도 안에서 채집 · 가공 · 제작', permissions: ['net', 'connector.read', 'connector.paid', 'overlay'], hosts: ['discord.com'], package: 'relentless-automation' },
};
const DIGEST = '0'.repeat(64);       // (catalog's shape; nothing is checked for a linked folder)

const inside = (dir) => { const r = path.relative(WORKSPACE, path.resolve(dir)); return !!r && !r.startsWith('..') && !path.isAbsolute(r); };
const pkgOf = (dir) => { try { return JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')); } catch { return null; } };

function guard(packaged) {
  if (packaged) throw new Error('개발 모드(연결 설치)는 설치본에서 쓸 수 없음');
}

function source({ packaged, workspace = WORKSPACE } = {}) {
  guard(packaged);
  function list({ host } = {}) {
    const apps = [];
    for (const [id, m] of Object.entries(APPS)) {
      const dir = path.join(workspace, id);
      const pkg = pkgOf(dir);
      if (!pkg) continue;
      const e = { id, ...m, version: pkg.version, main: pkg.main || 'src/main.js', min_host: '0.1.0', digest: DIGEST, link: dir, dev: true };
      const bad = catalog.problems(e);
      apps.push({ ...e, ok: !bad.length, why: bad.length ? `목록 항목이 잘못됨 (${bad.join(', ')})` : null });
    }
    return { apps, updated: new Date().toISOString(), error: null, host };
  }
  return { list, refresh: async () => ({ ok: true }) };
}

function linker({ dataDir, packaged }) {
  guard(packaged);
  const regFile = path.join(dataDir, 'installed.json');
  const read = () => { try { return JSON.parse(fs.readFileSync(regFile, 'utf8')); } catch { return {}; } };
  const write = (r) => { fs.mkdirSync(dataDir, { recursive: true }); fs.writeFileSync(regFile, JSON.stringify(r, null, 1)); };

  function installed() {
    const r = read();
    for (const v of Object.values(r)) { const p = v.link && pkgOf(v.link); if (p) v.version = p.version; }
    return r;
  }
  function dirOf(id) { const r = read()[id]; return r && r.link ? r.link : path.join(dataDir, 'addons', id, '-'); }

  async function install(entry, { onStep } = {}) {
    const dir = entry && entry.link;
    if (onStep) onStep({ step: 'register', n: 1, of: 1, text: `${entry.id} 작업 트리 연결` });
    if (!dir || !inside(dir)) return { ok: false, why: '작업 공간 밖의 폴더는 연결하지 않음' };
    const pkg = pkgOf(dir);
    if (!pkg) return { ok: false, why: 'package.json이 없음' };
    if (pkg.name !== (entry.package || entry.id)) return { ok: false, why: `이 애드온의 폴더가 아님 (${pkg.name})` };
    const r = read();
    r[entry.id] = { version: pkg.version, link: path.resolve(dir), at: new Date().toISOString(), enabled: r[entry.id] ? !!r[entry.id].enabled : false };
    write(r);
    return { ok: true, version: pkg.version, note: '연결됨 — 작업 트리를 그대로 씀' };
  }
  async function remove(id, { onStep, purge = false } = {}) {
    const r = read();
    if (!r[id]) return { ok: false, why: '설치되어 있지 않음' };
    if (onStep) onStep({ step: 'register', n: 1, of: 1, text: '연결 끊는 중 (작업 트리는 그대로)' });
    if (purge) fs.rmSync(path.join(dataDir, 'addon-data', id), { recursive: true, force: true });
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

module.exports = { source, linker, APPS, WORKSPACE, inside };
