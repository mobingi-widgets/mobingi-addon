// 애드온 부팅 (user 2026-12-05, services/startqueue.js + runtime whenReady): the host (the real services against a
// local signed feed) switches made-up add-ons on through one queue. Each add-on opens its window 300 ms after it
// started (as the real ones do once their settings are read) and notes when it started and when its page loaded.
// - 1 at a time: each starts only after the one before has its page loaded
// - 2 at a time (the ☰ menu's 애드온 동시 시작): never more than 2 starting before their pages are in
// - an add-on that never opens a window holds the queue only MOBINGI_ADDON_BOOT_READY_MS
// - the menu: 애드온 동시 시작 with 최적 · n개 first; the agent's boot / boot.set
'use strict';

const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const t = require('../lib/check')();
const { keypair } = require('../lib/testsign');
const feedserver = require('../lib/feedserver');
const fakerelease = require('../lib/fakerelease');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const demo = (id, win = true) => `'use strict';
const { app, BrowserWindow } = require('electron');
global.__boot = global.__boot || [];
global.__boot.push({ id: '${id}', ev: 'start', t: Date.now() });
app.whenReady().then(() => {
  ${win ? `setTimeout(() => {
    const w = new BrowserWindow({ show: false, width: 200, height: 100, frame: false, transparent: true, focusable: false, alwaysOnTop: true, title: '${id}' });
    w.webContents.once('did-finish-load', () => global.__boot.push({ id: '${id}', ev: 'loaded', t: Date.now() }));
    w.loadURL('data:text/html,<p>${id}</p>');
    w.showInactive();
  }, 300);` : ''}
});
`;
const IDS = ['demo-a', 'demo-b', 'demo-c', 'demo-d'];

app.on('window-all-closed', () => {});

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'addon-bootqueue-'));
  const server = await feedserver.start();
  const key = keypair();
  const rel = fakerelease.create({ server, key, tmp });
  const dir = {};
  for (const id of [...IDS, 'demo-nowin']) dir[id] = { name: `시험 ${id}`, main: 'src/main.js', min_host: '0.1.0', permissions: ['overlay'] };
  rel.directory(dir);
  for (const id of IDS) rel.publish(id, '1.0.0', { main: demo(id), electron: process.versions.electron });
  rel.publish('demo-nowin', '1.0.0', { main: demo('demo-nowin', false), electron: process.versions.electron });
  const DATA = path.join(tmp, 'data');
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(path.join(DATA, 'host.json'), JSON.stringify({ notice: 3, bootParallel: 1 }));
  Object.assign(process.env, {
    MOBINGI_ADDON_DATA: DATA, MOBINGI_ADDON_IMPL: 'feed', MOBINGI_ADDON_FEED_BASE: server.base, MOBINGI_ADDON_PUBKEY: key.publicKey,
    MOBINGI_ADDON_FAKE_GAME: '100,100,1280,720', MOBINGI_ADDON_APPDATA: path.join(tmp, 'appdata-electron'), MOBINGI_ADDON_DELAY: '0',
    MOBINGI_ADDON_BOOT_THREADS: '16', MOBINGI_ADDON_BOOT_READY_MS: '700',
  });
  const host = require('../../src/main.js');
  await app.whenReady();
  const ev = (id, e) => (global.__boot || []).find((x) => x.id === id && x.ev === e);
  // most add-ons started and not yet loaded at any one moment
  const most = () => {
    const pts = (global.__boot || []).map((x) => [x.t, x.ev === 'start' ? 1 : -1]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    let n = 0; let m = 0;
    for (const [, d] of pts) { n += d; m = Math.max(m, n); }
    return m;
  };
  try {
    await wait(1200);
    for (const id of [...IDS, 'demo-nowin']) {
      const r = await host.act('install', id);
      if (!r.ok) throw new Error(`install ${id}: ${JSON.stringify(r)}`);
    }

    // ---- 1 at a time
    global.__boot = [];
    const rs = await Promise.all(IDS.map((id) => host.act('on', id)));
    for (let i = 0; i < 60 && IDS.some((id) => !ev(id, 'loaded')); i += 1) await wait(100);
    // (켜기 pressed for all four at once: each first checks its standalone app, so they reach the queue in any order)
    const started = (global.__boot || []).filter((x) => x.ev === 'start').map((x) => x.id);
    t.check('1 at a time (host.json bootParallel 1): all four on', rs.every((r) => r.ok) && started.length === 4 && IDS.every((id) => ev(id, 'loaded')), `${started.join()} ${JSON.stringify(rs)}`);
    const seq = started.slice(1).every((id, i) => ev(id, 'start').t >= ev(started[i], 'loaded').t);
    t.check('...each started only after the one before had its page loaded', seq && most() === 1, JSON.stringify(global.__boot.map((x) => `${x.id}:${x.ev}`)));
    for (const id of IDS) await host.act('off', id);

    // ---- the menu, then 2 at a time
    const item = host.menuItems().find((x) => x.id === 'boot');
    t.check('☰ menu: 애드온 동시 시작 · 0 = 최적 · 1개 (16 threads), up to 14', item && item.type === 'stepper' && item.label === '애드온 동시 시작' && item.min === 0 && item.max === 14
      && item.names[0] === '최적 · 1개' && item.value === 1, JSON.stringify(item));
    host.menuAct('boot', '2');
    t.check('...picking 2 is saved (host.json bootParallel 2)', JSON.parse(fs.readFileSync(path.join(DATA, 'host.json'), 'utf8')).bootParallel === 2);
    global.__boot = [];
    await Promise.all(IDS.map((id) => host.act('on', id)));
    for (let i = 0; i < 60 && IDS.some((id) => !ev(id, 'loaded')); i += 1) await wait(100);
    t.check('2 at a time: never more than 2 started and not yet loaded - and 2 did overlap', most() === 2, `most ${most()}`);
    for (const id of IDS) await host.act('off', id);
    host.menuAct('boot', '0');
    t.check('...0 = 최적: saved as auto', JSON.parse(fs.readFileSync(path.join(DATA, 'host.json'), 'utf8')).bootParallel === 'auto');

    // ---- never ready: the next one goes after the time limit
    host.menuAct('boot', '1');
    global.__boot = [];
    const t0 = Date.now();
    const first = host.act('on', 'demo-nowin');
    for (let i = 0; i < 40 && !ev('demo-nowin', 'start'); i += 1) await wait(10);
    await Promise.all([first, host.act('on', 'demo-a')]);
    for (let i = 0; i < 40 && !ev('demo-a', 'start'); i += 1) await wait(50);
    await wait(200);
    const gap = ev('demo-a', 'start') ? ev('demo-a', 'start').t - ev('demo-nowin', 'start').t : -1;
    t.check('an add-on that never opens a window holds the queue only the time limit (700 ms)', gap >= 600 && gap < 1500, `${gap} ms`);
    t.check('...said in the app log', host.logRecent().some((x) => x.src === 'demo-nowin' && /준비 확인 시간 초과/.test(x.msg)), String(Date.now() - t0));
    for (const id of ['demo-nowin', 'demo-a']) await host.act('off', id);
  } catch (e) {
    t.fail('exception', e);
  }
  await server.close();
  for (const w of BrowserWindow.getAllWindows()) { try { w.destroy(); } catch { /* gone */ } }
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* in use */ }
  app.exit(t.done() ? 0 : 1);
})();
