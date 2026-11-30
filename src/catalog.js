// catalog.js - the add-on list (docs/DESIGN.md §2): apps.json's shape - the signed list the feeds repo already
// publishes for the overlays' updaters - with what a host needs on top: the entry point, the permissions, the
// lowest host it runs on. Only public add-ons are listed (user 2026-11-30: an app not yet public stays a standalone
// app, and joins the list when it goes public - no private channel). The local concept reads feeds/apps.local.json (made by
// scripts/make-local-feed.js from the app folders next to this one); the real one will read the signed feed.
'use strict';

const fs = require('fs');

const PERMISSIONS = {
  'connector.read': '게임 AI 커넥터 조회 (무료)',
  'connector.paid': '게임 AI 커넥터 날개 소모 명령 (동의 · 확인 카드)',
  'net': '네트워크',               // + hosts: ["gall.dcinside.com", ...]
  'overlay': '게임 창 위 오버레이 창',
  'data.runs': '작업 공간 runs/ 기록',
};

// "1.16.0" -> [1, 16, 0]; a beta tail ("1.16.0-beta.2") sorts before its release
function parse(v) {
  const m = /^(\d+)\.(\d+)\.(\d+)(?:-([\w.]+))?$/.exec(String(v || ''));
  return m ? { n: [Number(m[1]), Number(m[2]), Number(m[3])], pre: m[4] || null } : null;
}
function compare(a, b) {
  const x = parse(a);
  const y = parse(b);
  if (!x || !y) return 0;
  for (let i = 0; i < 3; i += 1) if (x.n[i] !== y.n[i]) return x.n[i] < y.n[i] ? -1 : 1;
  if (x.pre === y.pre) return 0;
  return x.pre === null ? 1 : y.pre === null ? -1 : (x.pre < y.pre ? -1 : 1);
}

// One entry -> the list of what is wrong with it ([] = fine)
function problems(e) {
  const out = [];
  if (!e || typeof e !== 'object') return ['not an object'];
  if (!/^[a-z0-9][a-z0-9-]{1,40}$/.test(e.id || '')) out.push('id');
  if (!e.name) out.push('name');
  if (!parse(e.version)) out.push('version');
  if (e.min_host && !parse(e.min_host)) out.push('min_host');
  if (!e.main || /(^|[\\/])\.\.([\\/]|$)/.test(e.main)) out.push('main');
  for (const p of e.permissions || []) if (!PERMISSIONS[p]) out.push(`permission ${p}`);
  if ((e.permissions || []).includes('net') && !(Array.isArray(e.hosts) && e.hosts.length)) out.push('hosts (net without hosts)');
  if (e.package != null && !/^[a-z0-9][a-z0-9._-]{1,60}$/.test(e.package)) out.push('package');
  if (!/^[0-9a-f]{64}$/.test(e.digest || '')) out.push('digest');
  return out;
}

// -> { apps: [entry + {ok, why}], updated } - entries for another host or with a bad shape are kept with
// why (the settings show them greyed), never dropped silently
function load(file, { host } = {}) {
  let raw;
  try { raw = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return { apps: [], error: `목록을 못 읽음: ${e.message}` }; }
  const apps = [];
  for (const e of Array.isArray(raw.apps) ? raw.apps : []) {
    const bad = problems(e);
    const a = { ...e, ok: true, why: null };
    if (bad.length) Object.assign(a, { ok: false, why: `목록 항목이 잘못됨 (${bad.join(', ')})` });
    else if (e.min_host && host && compare(host, e.min_host) < 0) Object.assign(a, { ok: false, why: `호스트 ${e.min_host} 이상이 필요함 (지금 ${host})` });
    apps.push(a);
  }
  return { apps, updated: raw.updated || null, format: raw.format || 1 };
}

// 얼리 액세스 (user 2026-12-01): an entry on the list? - not early; or 얼리 액세스 앱 체험하기 on; or installed (an
// installed early app stays, badge and all - switched on / off, updated, removed as any other)
const shown = (e, installed, earlyOn) => !e.early || earlyOn === true || !!(installed && installed[e.id]);

module.exports = { load, problems, compare, parse, shown, PERMISSIONS };
