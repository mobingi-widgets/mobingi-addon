// The in-process runtime with the real installer (user 2026-12-01: off must really be off): a made-up add-on, installed
// from the local feed (signed with a test key), started in this Electron, opens what the overlays open - a window, a
// repeating and a one-shot timer, a child process (node:child_process), an ipc listener, listeners on app and screen.
// Off: every one of them gone (the window destroyed, the timer stopped ticking, the process ended, the app / screen
// listeners counted back), its before-quit ran, state() says what was reclaimed. On again: a fresh load. An add-on that
// throws while starting: refused, and the window it opened first is gone too. Offscreen (page-app), nothing on screen.
'use strict';

const { app, BrowserWindow, screen } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const t = require('../lib/check')();
const { keypair } = require('../lib/testsign');
const feedserver = require('../lib/feedserver');
const fakerelease = require('../lib/fakerelease');
const servicesLib = require('../../src/services');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const alive = (pid) => { try { return execFileSync('tasklist', ['/FI', `PID eq ${pid}`, '/NH', '/FO', 'CSV'], { encoding: 'utf8', windowsHide: true }).includes(`"${pid}"`); } catch { return false; } };

const DEMO = `'use strict';
const { app, BrowserWindow, ipcMain, screen } = require('electron');
const cp = require('node:child_process');
global.__demo = { ticks: 0, later: 0, quit: false, pid: null };
app.whenReady().then(() => {
  const w = new BrowserWindow({ show: false, width: 200, height: 100 });
  w.loadURL('data:text/html,<p>demo</p>');
  setInterval(() => { global.__demo.ticks += 1; }, 40);
  setTimeout(() => { global.__demo.later += 1; }, 60000);
  ipcMain.on('demo-ping', () => {});
  app.on('browser-window-focus', () => {});
  app.once('demo-once', () => { global.__demo.once = true; });     // (fired before off: not counted then)
  const gone = () => {};
  app.once('demo-once2', gone);
  app.removeListener('demo-once2', gone);                         // (a once taken back by the add-on itself)
  screen.on('display-metrics-changed', () => {});
  const p = cp.spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, stdio: 'ignore', windowsHide: true });
  global.__demo.pid = p.pid;
  app.on('before-quit', () => { global.__demo.quit = true; });
});
`;
const BROKEN = `'use strict';
const { BrowserWindow } = require('electron');
new BrowserWindow({ show: false, width: 100, height: 100 });
throw new Error('demo broke');
`;

// (the host always has its widget window; here the add-on's window is the only one - closing it must not quit the run)
app.on('window-all-closed', () => {});

app.whenReady().then(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'addon-runtime-'));
  const server = await feedserver.start();
  try {
    const key = keypair();
    const rel = fakerelease.create({ server, key, tmp });
    const M = { main: 'src/main.js', min_host: '0.1.0', permissions: ['overlay'] };
    rel.directory({ 'demo-run': { name: '시험 실행', ...M }, 'demo-broken': { name: '시험 고장', ...M } });
    rel.publish('demo-run', '1.0.0', { main: DEMO, electron: process.versions.electron });
    rel.publish('demo-broken', '1.0.0', { main: BROKEN, electron: process.versions.electron });
    const s = servicesLib.create({ dataDir: path.join(tmp, 'data'), impl: 'feed', test: server.base, publicKey: key.publicKey });
    await s.source.refresh();
    const entry = (id) => s.source.list().apps.find((a) => a.id === id);
    t.check('the host\'s own Electron is the one the releases name: both ok', entry('demo-run').ok && entry('demo-broken').ok, JSON.stringify(s.source.list().apps.map((a) => a.why)));
    t.check('installed from the feed', (await s.installer.install(entry('demo-run'), {})).ok && (await s.installer.install(entry('demo-broken'), {})).ok);

    const winsBefore = BrowserWindow.getAllWindows().length;
    const focusBefore = app.listenerCount('browser-window-focus');
    const screenBefore = screen.listenerCount('display-metrics-changed');
    let r = await s.runtime.start(entry('demo-run'), {});
    await wait(400);
    const d = global.__demo;
    let st = s.runtime.state('demo-run');
    t.check('on: running, its window, two timers, one process (charged to it)', r.ok && st.running && st.windows === 1 && st.timers === 2 && st.processes === 1, JSON.stringify([r, st]));
    t.check('...the interval ticks, the process is alive, the listeners are on', d.ticks > 3 && alive(d.pid) && app.listenerCount('browser-window-focus') === focusBefore + 1
      && screen.listenerCount('display-metrics-changed') === screenBefore + 1, JSON.stringify(d));
    t.check('...a once it took back itself is off the real app', app.listenerCount('demo-once2') === 0);
    t.check('...the host\'s own timers are not charged to it', (() => { const h = setTimeout(() => {}, 1000); const n = s.runtime.state('demo-run').timers; clearTimeout(h); return n === 2; })());

    app.emit('demo-once');
    r = await s.runtime.stop('demo-run');
    const pid = d.pid;
    const ticks = d.ticks;
    await wait(500);
    st = s.runtime.state('demo-run');
    t.check('off: ok, what was reclaimed: 1 window · 2 timers · 1 process · 2 listeners', r.ok && JSON.stringify(r.left) === JSON.stringify({ windows: 1, timers: 2, processes: 1, listeners: 2 }), JSON.stringify(r));
    t.check('...not running, nothing of it left (windows · timers · processes)', !st.running && st.windows === 0 && st.timers === 0 && st.processes === 0 && BrowserWindow.getAllWindows().length === winsBefore, JSON.stringify(st));
    t.check('...its interval stopped ticking', global.__demo.ticks === ticks, `${ticks} -> ${global.__demo.ticks}`);
    t.check('...its process ended', !alive(pid), String(pid));
    t.check('...the app / screen listeners it added are gone', app.listenerCount('browser-window-focus') === focusBefore && screen.listenerCount('display-metrics-changed') === screenBefore);
    t.check('...its before-quit ran', global.__demo.quit === true);

    r = await s.runtime.start(entry('demo-run'), {});
    await wait(300);
    t.check('on again: a fresh load (its module state new), running', r.ok && global.__demo !== d && global.__demo.ticks > 0 && s.runtime.state('demo-run').running);
    const pid2 = global.__demo.pid;
    await s.runtime.stop('demo-run');
    await wait(400);
    t.check('...off again: its process ended', !alive(pid2));

    r = await s.runtime.start(entry('demo-broken'), {});
    st = s.runtime.state('demo-broken');
    t.check('an add-on that throws while starting: refused (why), the window it opened gone', !r.ok && /demo broke/.test(r.why) && !st.running && st.windows === 0 && BrowserWindow.getAllWindows().length === winsBefore, JSON.stringify([r, st]));
  } catch (e) {
    t.fail('exception', e);
  }
  await server.close();
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* in use */ }
  const ok = t.done();
  app.exit(ok ? 0 : 1);
});
