// 설치 ▾ (user 2026-12-01: "설치 및 실행이 기본, ▾로 꺼 둔 채 설치"): the host (src/main.js, the real services against a local
// signed feed, the add-ons in this process), its settings window, offscreen (page-app):
// - a card not installed: 설치 and ▾ side by side (one button in two parts); ▾ -> the card menu (the ⚙'s - the top layer
//   while open): 설치 후 켜기 ✓ | 꺼 둔 채 설치
// - ▾ 꺼 둔 채 설치: installed, off; nothing remembered - the next card's 설치 switches it on
// - 설치: installed and on (installed.json enabled), no warning
// - an add-on that quits at once (its own notice declined): installed, off, not marked on - the row says why (tag)
// - its standalone app running (MOBINGI_ADDON_FAKE_STANDALONE): installed and off, the row's ⚠ as a 켜기's
// - an early-access app (☰ 얼리 액세스 앱 체험하기 on): the same 설치 ▾, on after it
// - an update keeps on / off as it was
// Pictures in <tmp>/mobingi-addon-test/install-run/.
'use strict';

const { app } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const t = require('../lib/check')();
const { keypair } = require('../lib/testsign');
const feedserver = require('../lib/feedserver');
const fakerelease = require('../lib/fakerelease');

const OUT = path.join(os.tmpdir(), 'mobingi-addon-test', 'install-run');
fs.mkdirSync(OUT, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const OVERLAY = (title) => `'use strict';
const { app, BrowserWindow } = require('electron');
app.whenReady().then(() => {
  const ov = new BrowserWindow({ show: false, width: 200, height: 100, frame: false, transparent: true, focusable: false, alwaysOnTop: true, title: '${title}' });
  ov.loadURL('data:text/html,<p>${title}</p>');
  ov.showInactive();
});
`;
// its own notice declined: it quits as soon as it starts
const QUITS = `'use strict';
const { app } = require('electron');
app.whenReady().then(() => app.quit());
`;

app.on('window-all-closed', () => {});

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'addon-install-run-'));
  const server = await feedserver.start();
  const key = keypair();
  const rel = fakerelease.create({ server, key, tmp });
  const M = (name, o = {}) => ({ name, main: 'src/main.js', min_host: '0.1.0', permissions: ['overlay'], ...o });
  rel.directory({ 'demo-run': M('시험 켜기'), 'demo-off': M('시험 끔'), 'demo-quit': M('시험 거절'), 'demo-solo': M('시험 혼자'), 'demo-early': M('시험 얼리', { early: true }) });
  for (const id of ['demo-run', 'demo-off', 'demo-solo', 'demo-early']) rel.publish(id, '1.0.0', { main: OVERLAY(id), electron: process.versions.electron });
  rel.publish('demo-quit', '1.0.0', { main: QUITS, electron: process.versions.electron });
  const DATA = path.join(tmp, 'data');
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(path.join(DATA, 'host.json'), JSON.stringify({ notice: 3, early: true }));
  Object.assign(process.env, {
    MOBINGI_ADDON_DATA: DATA, MOBINGI_ADDON_IMPL: 'feed', MOBINGI_ADDON_FEED_BASE: server.base, MOBINGI_ADDON_PUBKEY: key.publicKey,
    MOBINGI_ADDON_FAKE_GAME: '100,100,1280,720', MOBINGI_ADDON_APPDATA: path.join(tmp, 'appdata-electron'), MOBINGI_ADDON_DELAY: '0',
    MOBINGI_ADDON_LOGIN_FILE: path.join(tmp, 'login.json'), MOBINGI_ADDON_FAKE_STANDALONE: 'demo-solo',
  });
  const host = require('../../src/main.js');
  await app.whenReady();
  try {
    await wait(1200);
    host.openSettings();
    await wait(1000);
    const sw = host.settingsWin();
    const js = (c) => sw.webContents.executeJavaScript(c);
    const shot = async (name) => { await wait(200); fs.writeFileSync(path.join(OUT, `${name}.png`), (await sw.webContents.capturePage()).toPNG()); };
    const card = (id) => js(`(() => { const c = document.querySelector('.app[data-id="${id}"]'); if (!c) return null; const q = (x) => c.querySelector(x);
      const b = q('.split .btn:not(.more)'), m = q('.split .btn.more');
      return { state: c.dataset.state, tag: q('.tag') ? [q('.tag').textContent, q('.tag').title] : null, warn: q('.warn') ? q('.warn').title : null,
        btn: b ? [b.textContent, b.title, b.disabled] : null, more: m ? [m.textContent, m.title, m.disabled] : null,
        joined: b && m ? Math.abs(b.getBoundingClientRect().right + 1 - m.getBoundingClientRect().left) < 1.5 : null }; })()`);
    const reg = () => JSON.parse(fs.readFileSync(path.join(DATA, 'installed.json'), 'utf8'));
    const running = (id) => host.services.runtime.state(id).running;
    const done = async (id) => {
      for (let i = 0; i < 150; i += 1) {
        await wait(100);
        const a = host.list().apps.find((x) => x.id === id);
        if (a && a.installed && !a.job) { await wait(400); return; }
      }
    };
    const press = (id) => js(`document.querySelector('.app[data-id="${id}"] .split .btn:not(.more)').click()`);

    let c = await card('demo-run');
    t.check('a card not installed: 설치 (설치 후 켜기) and ▾ (꺼 둔 채 설치), joined as one button',
      c && c.state === 'available' && c.btn[0] === '설치' && c.btn[1] === '설치 후 켜기' && !c.btn[2] && c.more[0] === '▾' && c.more[1] === '꺼 둔 채 설치' && c.joined, JSON.stringify(c));
    await shot('cards');

    // ▾ -> the card menu
    await js(`document.querySelector('.app[data-id="demo-off"] .btn.more').click()`);
    await wait(500);
    host.raise();                                                    // (the 2 s raise, sooner)
    await wait(600);
    const I = host.installItems();
    const L = host.layers();
    t.check('▾ -> the card menu: 설치 후 켜기 ✓ | 꺼 둔 채 설치, the top layer while open',
      host.gearMenu() && host.gearMenu().isOpen() && I.map((x) => `${x.id}:${x.label}:${x.value || ''}`).join('|') === 'run:설치 후 켜기:✓|norun:꺼 둔 채 설치:'
      && L[L.length - 1] === 'hostmenu:⚙', JSON.stringify([I, L]));
    const before = JSON.parse(fs.readFileSync(path.join(DATA, 'host.json'), 'utf8'));
    host.installAct('demo-off', 'norun');
    host.gearMenu().close();
    await done('demo-off');
    c = await card('demo-off');
    t.check('...꺼 둔 채 설치: installed, off (꺼짐), not marked on, no ⚠', c.state === 'off' && c.tag && c.tag[0] === '꺼짐' && !c.warn && !running('demo-off') && !reg()['demo-off'].enabled,
      JSON.stringify([c, reg()['demo-off']]));
    const after = JSON.parse(fs.readFileSync(path.join(DATA, 'host.json'), 'utf8'));
    t.check('...nothing remembered (host.json the same keys)', JSON.stringify(Object.keys(after).sort()) === JSON.stringify(Object.keys(before).sort()), JSON.stringify([Object.keys(before), Object.keys(after)]));

    // 설치 (the button): installed and on
    await press('demo-run');
    await done('demo-run');
    c = await card('demo-run');
    t.check('설치: installed and on (installed.json enabled), no ⚠', c.state === 'on' && !c.warn && running('demo-run') && reg()['demo-run'].enabled === true,
      JSON.stringify([c, reg()['demo-run']]));

    // its own notice declined (it quits at once): installed, off, not on
    await press('demo-quit');
    await done('demo-quit');
    await wait(500);
    c = await card('demo-quit');
    t.check('an add-on that quits at once (its notice declined): installed, off, not marked on, why on its 꺼짐',
      c.state === 'off' && !running('demo-quit') && reg()['demo-quit'] && !reg()['demo-quit'].enabled && c.tag && /애드온의 종료로 꺼짐/.test(c.tag[1]) && !c.warn,
      JSON.stringify([c, reg()['demo-quit']]));

    // its standalone app running: installed, off, ⚠ as a 켜기's
    await press('demo-solo');
    await done('demo-solo');
    c = await card('demo-solo');
    t.check('its standalone app running: installed and off, the ⚠ says 켜기 안 됨 — why', c.state === 'off' && !running('demo-solo') && !reg()['demo-solo'].enabled
      && c.warn === '켜기 안 됨 — 따로 설치된 시험 혼자이(가) 실행 중 — 그쪽을 끄고 켜세요', JSON.stringify([c, reg()['demo-solo']]));
    t.check('...the app log: 설치 끝, then 켜기 안 됨', host.logRecent().filter((e) => e.src === 'demo-solo').map((e) => e.msg).slice(0, 2).reverse().join('|') === '설치 끝|켜기 안 됨',
      JSON.stringify(host.logRecent().filter((e) => e.src === 'demo-solo')));

    // an early-access app: the same button
    c = await card('demo-early');
    t.check('an early-access app: the same 설치 ▾', c && c.btn[0] === '설치' && c.more[0] === '▾', JSON.stringify(c));
    await press('demo-early');
    await done('demo-early');
    t.check('...설치: on', (await card('demo-early')).state === 'on' && running('demo-early'));
    await shot('after');

    // updates keep on / off
    rel.publish('demo-run', '1.1.0', { main: OVERLAY('demo-run'), electron: process.versions.electron });
    rel.publish('demo-off', '1.1.0', { main: OVERLAY('demo-off'), electron: process.versions.electron });
    await host.refreshList();
    const u1 = await host.act('update', 'demo-run');
    const u2 = await host.act('update', 'demo-off');
    await wait(300);
    t.check('업데이트: the one on is on again, the one off stays off', u1.ok && u2.ok && running('demo-run') && !running('demo-off')
      && reg()['demo-run'].enabled === true && !reg()['demo-off'].enabled && reg()['demo-run'].version === '1.1.0' && reg()['demo-off'].version === '1.1.0',
      JSON.stringify([u1, u2, reg()]));
  } catch (e) {
    t.fail('exception', e);
  }
  try { host.services.runtime.stopAll(); } catch { /* gone */ }
  server.close();
  process.exitCode = t.done() ? 0 : 1;
  app.exit(process.exitCode);
})();
