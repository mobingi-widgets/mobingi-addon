// make-local-feed.js - feeds/apps.local.json from the app folders next to this one (the local concept's stand-in for
// the feeds repo's signed apps.json). The version and the digest are read from each folder as it is now; the rest is
// what an add-on would declare in its release (docs/DESIGN.md §2). Run again after an app changes.
//   node scripts/make-local-feed.js
'use strict';

const fs = require('fs');
const path = require('path');
const { digest } = require('../src/services/installer-local');

const HERE = path.join(__dirname, '..');
const OUT = path.join(HERE, 'feeds', 'apps.local.json');

const APPS = [
  {
    id: 'mangho-scanner', name: '망호 스캐너', source: '../../mangho-scanner',
    summary: '에반 갤러리 망호 말머리 최근 글을 게임 창 옆에 — 출항한 글은 흐리게.',
    permissions: ['net', 'overlay'], hosts: ['gall.dcinside.com', 'dcimg5.dcinside.com'],
  },
  {
    id: 'homework-helper', name: '숙제도우미', source: '../../homework-helper',
    summary: '캐릭터별 일일 · 주간 숙제 체크리스트 (게임은 건드리지 않음).',
    permissions: ['overlay'],
  },
];

const apps = [];
for (const a of APPS) {
  const dir = path.resolve(path.dirname(OUT), a.source);
  let pkg;
  try { pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')); } catch { console.log(`skip ${a.id}: no package.json`); continue; }
  apps.push({
    ...a, version: pkg.version, main: pkg.main || 'src/main.js', min_host: '0.1.0',
    digest: digest(dir),
  });
  console.log(`${a.id} ${pkg.version}`);
}
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, `${JSON.stringify({ format: 1, updated: new Date().toISOString().slice(0, 10), note: '로컬 컨셉 — 실제 피드가 아님 (scripts/make-local-feed.js)', apps }, null, 1)}\n`);
console.log(`-> ${path.relative(HERE, OUT)}`);
