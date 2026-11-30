// The README's pictures (docs/img/settings.png, widget.png, menu.png) - made-up releases of the public add-ons on a local signed
// feed (test keys), every window offscreen (run through the test harness, which never shows a window):
//   node_modules/electron/dist/electron.exe test/lib/page-app scripts/readme-shots.page.js  (a page run: ask for the turn)
// The host is the real src/main.js on a temp data folder. This copy is a developer's (a .git here): its update line and
// 부팅 시 자동 실행 say so - the pictures show them as an installed copy does (an example line drawn by settings.js).
'use strict';
const { app, BrowserWindow, nativeImage } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const { keypair } = require(path.join(ROOT, 'test', 'lib', 'testsign'));
const feedserver = require(path.join(ROOT, 'test', 'lib', 'feedserver'));
const fakerelease = require(path.join(ROOT, 'test', 'lib', 'fakerelease'));
const IMG = path.join(ROOT, 'docs', 'img');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const QUIET = "'use strict';\n// (a made-up release for the README pictures: opens nothing)\n";

app.on('window-all-closed', () => {});

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'addon-readme-'));
  const server = await feedserver.start();
  let code = 1;
  try {
    const key = keypair();
    const rel = fakerelease.create({ server, key, tmp });
    rel.directory({
      'mangho-scanner': { name: '망호 스캐너', summary: '에반 갤러리 망호 말머리 최근 글을 게임 창 옆에 — 출항한 글은 흐리게.', main: 'src/main.js', min_host: '1.0.0', permissions: ['net', 'overlay'], hosts: ['gall.dcinside.com'] },
      'homework-helper': { name: '숙제도우미', summary: '캐릭터별 일일 · 주간 숙제 체크리스트 (게임은 건드리지 않음).', main: 'src/main.js', min_host: '1.0.0', permissions: ['overlay'] },
    });
    // their real icons, from their own repositories beside this one (as their builds ship them: assets/icon.png in the
    // code, 64 x 64 in latest.json); none there -> the letter tile
    const icon = (app2) => { const f = path.join(ROOT, '..', app2, 'assets', 'icon.png'); return fs.existsSync(f) ? f : null; };
    const small = (f) => (f ? `data:image/png;base64,${nativeImage.createFromPath(f).resize({ width: 64, height: 64, quality: 'best' }).toPNG().toString('base64')}` : undefined);
    const scannerIcon = icon('mangho-scanner');
    rel.publish('mangho-scanner', '1.18.0', { main: QUIET, electron: process.versions.electron, iconFile: scannerIcon && fs.readFileSync(scannerIcon), icon: small(scannerIcon) });
    rel.publish('homework-helper', '1.1.0', { main: QUIET, electron: process.versions.electron, icon: small(icon('homework-helper')) });
    const DATA = path.join(tmp, 'data');
    fs.mkdirSync(DATA, { recursive: true });
    fs.writeFileSync(path.join(DATA, 'host.json'), JSON.stringify({ notice: 2 }));
    Object.assign(process.env, {
      MOBINGI_ADDON_DATA: DATA, MOBINGI_ADDON_IMPL: 'feed', MOBINGI_ADDON_FEED_BASE: server.base, MOBINGI_ADDON_PUBKEY: key.publicKey,
      MOBINGI_ADDON_FAKE_GAME: '100,100,1280,720', MOBINGI_ADDON_APPDATA: path.join(tmp, 'appdata-electron'), MOBINGI_ADDON_DELAY: '0',
    });
    const host = require(path.join(ROOT, 'src', 'main.js'));
    await app.whenReady();
    await wait(1500);
    if (!(await host.act('install', 'mangho-scanner')).ok || !(await host.act('on', 'mangho-scanner')).ok) throw new Error('example install / on failed');
    const widget = BrowserWindow.getAllWindows().find((w) => /widget\.html$/.test(w.webContents.getURL()));
    host.openSettings();                                           // (the ☰ menu's 확장 프로그램)
    await wait(1200);
    const settings = BrowserWindow.getAllWindows().find((w) => /settings\.html$/.test(w.webContents.getURL()));
    await wait(400);
    fs.mkdirSync(IMG, { recursive: true });
    fs.writeFileSync(path.join(IMG, 'settings.png'), (await settings.webContents.capturePage()).toPNG());
    fs.writeFileSync(path.join(IMG, 'widget.png'), (await widget.webContents.capturePage()).toPNG());
    // the ☰ menu (the shared ctxmenu.js, drawn offscreen) as an installed copy shows it: an example update line, 부팅 시
    // 자동 실행 available (this copy is a developer's: "개발 버전입니다", greyed)
    const items = host.menuItems().map((it) => {
      if (it.type === 'line') {
        return { type: 'line', label: '업데이트', value: `v${require(path.join(ROOT, 'package.json')).version} 최신`, tip: '1분 전 확인', actions: [{ id: 'upd-check', text: '↻', label: '업데이트 확인' }],
          toggle: { id: 'upd-auto', label: '자동', long: '자동 업데이트 확인', on: true }, toggles: [{ id: 'upd-beta', label: '베타', long: '베타 받기', on: false }] };
      }
      if (it.type === 'bar') return { ...it, buttons: it.buttons.map((b) => (b.id === 'autostart' ? { ...b, disabled: false, on: false, tip: '부팅 시 자동 실행: 아니오 · 누르면 네' } : b)) };
      return it;
    });
    const ctxLib = require(path.join(ROOT, 'src', 'shared', 'ctxmenu'));
    fs.writeFileSync(path.join(IMG, 'menu.png'), await ctxLib.shot({ items, zoom: 1 }));
    console.log('ok', IMG);
    code = 0;
  } catch (e) {
    console.error(e.stack || String(e));
  }
  await server.close();
  for (const w of BrowserWindow.getAllWindows()) { try { w.destroy(); } catch { /* gone */ } }
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* in use */ }
  app.exit(code);
})();
