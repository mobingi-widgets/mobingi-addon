// 커넥터 위치 (user 2026-12-06): the real host (services against a local signed feed, offscreen) keeps one
// MabinogiMobile_CLI.exe path and the add-ons use it. A made-up add-on, running in the real in-process runtime, sees
// globalThis.__mobingiHost (contract 1) and env MOBINGI_HOST_CLI (also in a child process it starts); the other apps'
// own lookup (src/findcli.js of 극악무도한 자동화 · 숙제도우미 · 무게추, when their folders are beside this one) answers the
// host's path, and a new pick reaches them at once (no restart). The pick from an add-on opens the host's picker (a
// stand-in dialog - nothing on the screen). The host ☰: 커넥터 위치 지정…
// with "지정: <path>", drawn offscreen (a picture). The pick opens the host's 커넥터 위치 card (user 2026-12-07), driven
// here: 저장 · 닫기 · Esc · 🔍 찾기 · 자동 감지. The "CLI" files are empty stand-ins - never run; no game calls.
'use strict';

const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const t = require('../lib/check')();
const { keypair } = require('../lib/testsign');
const feedserver = require('../lib/feedserver');
const fakerelease = require('../lib/fakerelease');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const OUT = process.env.MOBINGI_TEST_OUT ? path.join(process.env.MOBINGI_TEST_OUT, 'clipath') : null;

const DEMO = `'use strict';
const { app } = require('electron');
const cp = require('node:child_process');
const h = () => globalThis.__mobingiHost;
const locators = (global.__findcli || []).map((f) => ({ f, l: require(f).createLocator({ read: async () => ({ named: [], listed: [], processes: [] }) }) }));
global.__cli = {
  hook: () => { const x = h(); return x ? { contract: x.contract, path: x.cli.path() } : null; },
  env: () => process.env.MOBINGI_HOST_CLI || null,
  child: () => new Promise((res) => cp.execFile('cmd.exe', ['/d', '/c', 'echo %MOBINGI_HOST_CLI%'], { windowsHide: true }, (e, out) => res(e ? 'ERR ' + e.message : String(out).trim()))),
  findcli: () => Promise.all(locators.map(async ({ f, l }) => ({ f, path: await l.locate() }))),
  pick: () => h().cli.pick(),
};
app.whenReady().then(() => {});
`;

app.on('window-all-closed', () => {});

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'addon-clipath-'));
  const server = await feedserver.start();
  const key = keypair();
  const rel = fakerelease.create({ server, key, tmp });
  rel.directory({ 'demo-cli': { name: '시험 커넥터', main: 'src/main.js', min_host: '0.1.0', permissions: ['overlay'] } });
  rel.publish('demo-cli', '1.0.0', { main: DEMO, electron: process.versions.electron });
  const cli = (name) => { const f = path.join(tmp, name, 'MabinogiMobile_CLI.exe'); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, ''); return f; };
  const A = cli('games-a');
  const B = cli('nexon-b');
  const WRONG = path.join(tmp, 'games-a', 'MabinogiMobile.exe');
  fs.writeFileSync(WRONG, '');
  // the other apps' lookup, when their folders sit beside this app (the workspace); else that part is skipped
  const ws = path.resolve(__dirname, '..', '..', '..', '..', 'mobingi');
  const others = ['relentless-automation', 'homework-helper', 'weight-widget'].map((a) => [path.join(ws, a, 'src', 'shared', 'findcli.js'), path.join(ws, a, 'src', 'findcli.js')].find((f) => fs.existsSync(f))).filter(Boolean);
  global.__findcli = others;

  const DATA = path.join(tmp, 'data');
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(path.join(DATA, 'host.json'), JSON.stringify({ notice: 3, bootParallel: 1, cliPath: A }));
  delete process.env.MOBINGI_CLI;
  Object.assign(process.env, {
    MOBINGI_ADDON_DATA: DATA, MOBINGI_ADDON_IMPL: 'feed', MOBINGI_ADDON_FEED_BASE: server.base, MOBINGI_ADDON_PUBKEY: key.publicKey,
    MOBINGI_ADDON_FAKE_GAME: '100,100,1280,720', MOBINGI_ADDON_APPDATA: path.join(tmp, 'appdata-electron'), MOBINGI_ADDON_DELAY: '0',
    MOBINGI_ADDON_BOOT_THREADS: '16',
  });
  // the picker: a stand-in (nothing on the screen) answering what the test queues
  const answers = [];
  const asked = [];
  dialog.showOpenDialog = async (...a) => { asked.push(a[a.length - 1]); return answers.shift() || { canceled: true, filePaths: [] }; };
  const host = require('../../src/main.js');
  await app.whenReady();
  try {
    await wait(1200);
    t.check('the host starting with a kept path: env MOBINGI_HOST_CLI and the hook (contract 1) say it',
      process.env.MOBINGI_HOST_CLI === A && globalThis.__mobingiHost && globalThis.__mobingiHost.contract === 1 && globalThis.__mobingiHost.cli.path() === A);
    const r = await host.act('install', 'demo-cli', { run: true });
    await wait(500);
    t.check('a made-up add-on installed and on in the real runtime', r.ok && host.services.runtime.state('demo-cli').running, JSON.stringify(r));
    const c = global.__cli;
    t.check('in the add-on: the hook (contract 1) with the host\'s path', JSON.stringify(c.hook()) === JSON.stringify({ contract: 1, path: A }), JSON.stringify(c.hook()));
    t.check('...env MOBINGI_HOST_CLI', c.env() === A);
    t.check('...a child process it starts inherits it', (await c.child()) === A, await c.child());
    let f = await c.findcli();
    t.check(`the other apps' findcli.js (${others.length}: ${others.map((x) => path.relative(ws, x).split(path.sep)[0]).join(' · ')}) answer the host's path`,
      others.length === 3 && f.every((x) => x.path === A), JSON.stringify(f));

    // a pick from inside the add-on: the host's 커넥터 위치 card (user 2026-12-07) - driven here as a user would
    const cardWin = () => BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && /clicard\.html$/.test(w.webContents.getURL()));
    const until = async (fn, ms = 4000) => { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) return v; await wait(50); } };
    const page = (code) => cardWin().webContents.executeJavaScript(code);
    const look = () => page("({ k: document.querySelector('#state .k').textContent, v: document.querySelector('#state .v').textContent, cls: document.getElementById('state').className, box: document.getElementById('in').value, msg: document.getElementById('msg').textContent, save: !document.getElementById('save').disabled })");
    const type = async (text) => { await page(`(() => { const i = document.getElementById('in'); i.value = ${JSON.stringify(text)}; i.dispatchEvent(new Event('input')); })()`); await wait(400); return look(); };
    const press = (id) => page(`document.getElementById('${id}').click()`);
    const opened = async () => { await until(() => cardWin()); await until(async () => cardWin() && !/searching/.test((await look()).cls)); return look(); };

    let p = c.pick();
    let L = await opened();
    t.check('the add-on\'s pick opens the host\'s card - state line "지정 <path>" (the kept one)', L.k === '지정' && L.v === A && /picked/.test(L.cls), JSON.stringify(L));
    t.check('...one card: a second pick while it is open opens no other', (c.pick(), await wait(200), BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed() && /clicard\.html$/.test(w.webContents.getURL())).length === 1));
    L = await type(B);
    t.check('the exe typed in the box: 저장 on, nothing to say', L.save && !L.msg, JSON.stringify(L));
    await press('save');
    let rr = await p;
    t.check('저장: the card closes, { picked: true, path }', rr.picked === true && rr.path === B && !cardWin(), JSON.stringify(rr));
    t.check('...kept by the host (its settings file)', JSON.parse(fs.readFileSync(path.join(DATA, 'host.json'), 'utf8')).cliPath === B);
    f = await c.findcli();
    t.check('...reaches the running add-on at once - hook, env, the apps\' findcli (no restart)',
      c.hook().path === B && c.env() === B && f.every((x) => x.path === B) && host.services.runtime.state('demo-cli').running, JSON.stringify(f));
    t.check('...and a child process started after it', (await c.child()) === B);

    p = c.pick();
    await opened();
    L = await type(WRONG);
    t.check('another file: "MabinogiMobile_CLI.exe 파일이 아닙니다", red box, no 저장', L.msg === 'MabinogiMobile_CLI.exe 파일이 아닙니다' && !L.save, JSON.stringify(L));
    L = await type(path.dirname(A));
    t.check('its folder: taken (the name added) - 저장 on', L.save && !L.msg, JSON.stringify(L));
    await press('close');
    rr = await p;
    t.check('닫기: nothing kept - { picked: false }, still B', rr.picked === false && rr.path === B && c.hook().path === B, JSON.stringify(rr));

    // 🔍 찾기: the OS's picker (a stand-in), from the kept path's folder; its answer goes into the box
    p = c.pick();
    await opened();
    answers.push({ canceled: false, filePaths: [A] });
    await press('find');
    await until(async () => (await look()).box === A);
    L = await look();
    t.check('🔍 찾기: "MabinogiMobile_CLI.exe 선택", from the kept path\'s folder; the file in the box, 저장 on',
      asked.length === 1 && asked[0].title === 'MabinogiMobile_CLI.exe 선택' && asked[0].defaultPath === path.dirname(B) && L.box === A && L.save,
      JSON.stringify([asked[0], L]));
    cardWin().webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
    rr = await p;
    t.check('Esc: closed, nothing kept', rr.picked === false && c.hook().path === B, JSON.stringify(rr));

    // 자동 감지 (the search without the pick - MOBINGI_CLI here, so it finds A on any PC): found -> the pick dropped
    process.env.MOBINGI_CLI = A;
    p = c.pick();
    await opened();
    await press('auto');
    await until(async () => (await look()).k === '자동');
    L = await look();
    t.check('자동 감지 found it: "자동 <path>", the host\'s pick dropped at once (hook, env)', L.k === '자동' && L.v === A && c.hook().path === null && c.env() === null, JSON.stringify(L));
    await press('close');
    rr = await p;
    delete process.env.MOBINGI_CLI;
    t.check('...closed: { picked: true, path: null }', rr.picked === true && rr.path === null, JSON.stringify(rr));
    host.cliPath.set(B);

    // the host ☰
    const items = host.menuItems();
    const it = items.find((x) => x.id === 'cli-pick');
    t.check('host ☰: 커넥터 위치 지정… right under 확장 프로그램, hint "지정: <path>"',
      it && it.label === '커넥터 위치 지정…' && it.tip === `지정: ${B}` && items[items.indexOf(it) - 1].id === 'extensions', JSON.stringify(it));
    if (OUT) {
      fs.mkdirSync(OUT, { recursive: true });
      const pre = path.join(tmp, 'menu-preload.js');
      fs.writeFileSync(pre, "const { contextBridge, ipcRenderer } = require('electron');\ncontextBridge.exposeInMainWorld('ctx', { onItems: (cb) => ipcRenderer.on('items', (_e, d) => cb(d)), height: (v) => ipcRenderer.send('h', v), pick: (id, opt) => ipcRenderer.send('pick', id, opt) });\n");
      ipcMain.on('h', () => {});
      ipcMain.on('pick', () => {});
      const W = 380;
      const w = new BrowserWindow({ width: W, height: 520, show: false, frame: false, transparent: true,
        webPreferences: { offscreen: true, preload: pre, contextIsolation: true } });
      await w.loadFile(path.join(__dirname, '..', '..', 'src', 'shared', 'menu.html'));
      const shown = items.map((x) => (x.id === 'cli-pick' ? { ...x, tip: 'X:\\Games\\MabinogiMobile\\MabinogiMobile_CLI.exe'.replace(/^/, '지정: ') } : x));
      w.webContents.send('items', shown);
      await wait(400);
      const js = (code) => w.webContents.executeJavaScript(code);
      const k = W / await js('innerWidth');
      const pt = await js("(() => { const e = [...document.querySelectorAll('.row')].find((r) => r.textContent.trim() === '커넥터 위치 지정…'); const b = e.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; })()");
      w.webContents.sendInputEvent({ type: 'mouseMove', x: Math.round(pt.x * k), y: Math.round(pt.y * k) });
      await wait(250);
      const hint = await js("document.getElementById('hint').textContent");
      t.check('drawn: hovering it shows the hint', hint === '지정: X:\\Games\\MabinogiMobile\\MabinogiMobile_CLI.exe', hint);
      fs.writeFileSync(path.join(OUT, 'host-menu-picked-hint.png'), (await w.webContents.capturePage()).toPNG());
      w.destroy();
    }
    await host.services.runtime.stop('demo-cli');
  } catch (e) {
    t.fail('exception', e);
  }
  try { host.services.runtime.stopAll(); } catch { /* going */ }
  await server.close();
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* in use */ }
  app.exit(t.done() ? 0 : 1);
})();
