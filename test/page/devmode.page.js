// 개발 모드 (user 2026-12-01): the host with MOBINGI_ADDON_DEV=1, offscreen (test/lib/page-app), a temp data folder (no
// add-on switched on - the workspace's real apps are not run here):
// - its own name (mobingi-addon-dev: its own single-instance lock, never the installed host's)
// - the list: the workspace's app folders, linked (dev), 주간 납품 위젯 among them (early, shown here: listed apps of a
//   developer's host are its own)
// - the ☰ menu: the title line says 개발; 호스트 다시 시작 there
// - 설치 = link: nothing copied, its ⚙: 다시 불러오기 and 연결 끊기… (the working tree is never removed)
'use strict';

const { app } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const t = require('../lib/check')();

const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'mobingi-addon-data-'));
process.env.MOBINGI_ADDON_DEV = '1';
process.env.MOBINGI_ADDON_DATA = DATA;
delete process.env.MOBINGI_ADDON_IMPL;
process.env.MOBINGI_ADDON_FAKE_GAME = '100,100,1280,720';
process.env.MOBINGI_ADDON_APPDATA = path.join(DATA, 'appdata-electron');
process.env.MOBINGI_ADDON_LOGIN_FILE = path.join(DATA, 'login.json');
fs.writeFileSync(path.join(DATA, 'host.json'), JSON.stringify({ notice: 3, noticeAt: '2026-11-30T00:00:00.000Z', early: true }));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const host = require('../../src/main.js');

app.whenReady().then(async () => {
  try {
    await wait(800);
    t.check('its own name: mobingi-addon-dev (its own lock, not the installed host\'s)', app.getName() === 'mobingi-addon-dev', app.getName());
    const L = host.list();
    const ids = L.apps.map((a) => a.id).sort().join();
    t.check('the list: the workspace\'s app folders (dev), 주간 납품 위젯 among them', host.services.impl === 'dev' && /mangho-scanner/.test(ids) && /scroll-widget/.test(ids)
      && L.apps.every((a) => a.dev && a.ok), ids);
    const MI = host.menuItems();
    t.check('☰ menu: the title says 개발, 호스트 다시 시작 there', MI[0].label === '모빙기 애드온 · 개발' && MI.some((x) => x.id === 'host-restart' && x.label === '호스트 다시 시작'), JSON.stringify(MI.slice(0, 1)));
    const r = await host.act('install', 'mangho-scanner');
    for (let i = 0; i < 40 && host.list().apps.find((a) => a.id === 'mangho-scanner').job; i += 1) await wait(50);
    const a = host.list().apps.find((x) => x.id === 'mangho-scanner');
    t.check('설치 = linked: nothing copied (no addons folder), installed, link on its row', r.ok && a.installed && a.link && !fs.existsSync(path.join(DATA, 'addons')), JSON.stringify([r, a.installed, a.link]));
    const GI = host.gearItems('mangho-scanner');
    t.check('...its ⚙: 다시 불러오기 and 연결 끊기…', GI.some((x) => x.id === 'reload' && x.label === '다시 불러오기') && GI.some((x) => x.id === 'remove' && x.label === '연결 끊기…'), JSON.stringify(GI.map((x) => x.label)));
    const rr = await host.act('reload', 'mangho-scanner');
    for (let i = 0; i < 40 && host.list().apps.find((x) => x.id === 'mangho-scanner').job; i += 1) await wait(50);
    t.check('...다시 불러오기 while off: nothing run, says it loads anew when switched on', rr.ok !== false && !host.list().apps.find((x) => x.id === 'mangho-scanner').running, JSON.stringify(rr));
  } catch (e) {
    t.fail('exception', e);
  }
  try { fs.rmSync(DATA, { recursive: true, force: true }); } catch { /* temp */ }
  process.exitCode = t.done() ? 0 : 1;
  app.exit(process.exitCode);
});
