// The layers (user 2026-11-30; the bug the user saw 2026-12-01: 망호 스캐너's notice under the host's settings window):
// the host (src/main.js, the real services against a local signed feed) with its settings open switches on a made-up
// add-on that opens what the overlays open - its overlay (focusable: false) and its notice (a dialog). The host orders
// them in one place: the add-on's dialog above the settings, the overlay under both (not moved by the host). Offscreen
// (page-app): no window reaches the screen, so what is checked is the order the host stacks them in (host.layers() -
// the windows it raised, bottom to top) and what the runtime takes each window for.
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
const DEMO = `'use strict';
const { app, BrowserWindow } = require('electron');
global.__layers = {};
app.whenReady().then(() => {
  const ov = new BrowserWindow({ show: false, width: 300, height: 200, frame: false, transparent: true, focusable: false, alwaysOnTop: true, title: '시험 오버레이' });
  ov.loadURL('data:text/html,<p>overlay</p>');
  ov.showInactive();
  const notice = new BrowserWindow({ show: false, width: 400, height: 300, title: '시험 이용 안내' });
  notice.loadURL('data:text/html,<p>notice</p>');
  notice.show();
  global.__layers = { ov, notice, quit: () => app.quit() };
});
`;
// a second add-on: one overlay (the widgets' own order - user 2026-12-01)
const OTHER = `'use strict';
const { app, BrowserWindow } = require('electron');
app.whenReady().then(() => {
  const ov = new BrowserWindow({ show: false, width: 300, height: 200, frame: false, transparent: true, focusable: false, alwaysOnTop: true, title: '다른 오버레이' });
  ov.loadURL('data:text/html,<p>other</p>');
  ov.showInactive();
  global.__other = { ov };
});
`;

app.on('window-all-closed', () => {});

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'addon-layers-'));
  const server = await feedserver.start();
  const key = keypair();
  const rel = fakerelease.create({ server, key, tmp });
  rel.directory({ 'demo-layers': { name: '시험 층', main: 'src/main.js', min_host: '0.1.0', permissions: ['overlay'] },
    'demo-other': { name: '시험 다른', main: 'src/main.js', min_host: '0.1.0', permissions: ['overlay'] } });
  rel.publish('demo-layers', '1.0.0', { main: DEMO, electron: process.versions.electron });
  rel.publish('demo-other', '1.0.0', { main: OTHER, electron: process.versions.electron });
  const DATA = path.join(tmp, 'data');
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(path.join(DATA, 'host.json'), JSON.stringify({ notice: 2 }));     // (the 이용 안내: page/notice.page.js)
  Object.assign(process.env, {
    MOBINGI_ADDON_DATA: DATA, MOBINGI_ADDON_IMPL: 'feed', MOBINGI_ADDON_FEED_BASE: server.base, MOBINGI_ADDON_PUBKEY: key.publicKey,
    MOBINGI_ADDON_FAKE_GAME: '100,100,1280,720', MOBINGI_ADDON_APPDATA: path.join(tmp, 'appdata-electron'), MOBINGI_ADDON_DELAY: '0',
  });
  const host = require('../../src/main.js');
  await app.whenReady();
  try {
    await wait(1200);                                                // the widget, the list read from the feed
    const widget = BrowserWindow.getAllWindows().find((w) => /widget\.html$/.test(w.webContents.getURL()));
    host.openSettings();                                           // (the ☰ menu's 확장 프로그램)
    await wait(900);
    t.check('the settings open: the host stacks them (nothing of an add-on yet)', JSON.stringify(host.layers()) === '["settings"]', JSON.stringify(host.layers()));
    let r = await host.act('install', 'demo-layers');
    t.check('the made-up add-on installed from the signed local feed', r.ok, JSON.stringify(r));
    r = await host.act('on', 'demo-layers');                        // pressed in the settings window
    await wait(500);
    const g = global.__layers;
    t.check('켜기 -> on, its overlay and its notice shown', r.ok && g.ov && g.notice && g.ov.isVisible() && g.notice.isVisible(), JSON.stringify(r));
    const rt = host.services.runtime;
    t.check('the runtime takes the overlay (focusable: false) for an overlay, the notice for a dialog', rt.kindOf(g.ov) === 'overlay' && rt.kindOf(g.notice) === 'dialog');
    const L = host.layers();
    t.check('the notice opened by 켜기 comes up over the settings window (settings, then the dialog)', L.indexOf('settings') >= 0 && L.indexOf('dialog:시험 이용 안내') > L.indexOf('settings'), JSON.stringify(L));
    t.check('...the add-on\'s overlay is not raised by the host (the widgets stay under)', !L.some((x) => x.startsWith('overlay:')), JSON.stringify(L));
    host.raise();                                                   // the host's own 2 s raise
    t.check('the host\'s 2 s raise: the same order - its settings never end above an add-on\'s dialog', JSON.stringify(host.layers()) === JSON.stringify(L), JSON.stringify(host.layers()));
    g.notice.close();
    await wait(300);
    host.raise();
    t.check('the notice closed: only the settings left in the stack', JSON.stringify(host.layers()) === '["settings"]', JSON.stringify(host.layers()));

    // ---- the widgets' own order (user 2026-12-01): one stack - the host's ☰, then the add-ons as switched on
    r = (await host.act('install', 'demo-other')).ok && (await host.act('on', 'demo-other')).ok;
    await wait(400);
    host.raise();
    const W0 = ['host', 'demo-layers:시험 오버레이', 'demo-other:다른 오버레이'];
    t.check('two add-ons on: the widgets stacked as switched on (host ☰, the first, the second on top)', r && JSON.stringify(host.widgets()) === JSON.stringify(W0), JSON.stringify(host.widgets()));
    host.raise();
    host.raise();
    t.check('...the 2 s raise again and again: the same order (no flipping)', JSON.stringify(host.widgets()) === JSON.stringify(W0), JSON.stringify(host.widgets()));
    global.__other.ov.webContents.emit('input-event', {}, { type: 'mouseMove' });
    g.ov.webContents.emit('input-event', {}, { type: 'mouseMove' });
    await wait(50);
    t.check('...the mouse passing over: nothing moves', JSON.stringify(host.widgets()) === JSON.stringify(W0), JSON.stringify(host.widgets()));
    g.ov.webContents.emit('input-event', {}, { type: 'mouseDown' });
    await wait(50);
    const W1 = ['host', 'demo-other:다른 오버레이', 'demo-layers:시험 오버레이'];
    t.check('a press on the first add-on\'s overlay: it comes to the front', JSON.stringify(host.widgets()) === JSON.stringify(W1), JSON.stringify(host.widgets()));
    host.raise();
    t.check('...and stays there through the 2 s raise', JSON.stringify(host.widgets()) === JSON.stringify(W1), JSON.stringify(host.widgets()));
    widget.webContents.emit('input-event', {}, { type: 'mouseDown' });
    await wait(50);
    t.check('a press on the host\'s ☰: the host\'s widget to the front', JSON.stringify(host.widgets()) === JSON.stringify(['demo-other:다른 오버레이', 'demo-layers:시험 오버레이', 'host']), JSON.stringify(host.widgets()));

    // ---- an add-on's own 종료 = off, kept off (user 2026-12-01)
    g.quit();
    await wait(300);
    const reg = JSON.parse(fs.readFileSync(path.join(DATA, 'installed.json'), 'utf8'));
    const row = host.list().apps.find((a) => a.id === 'demo-layers');
    t.check('the add-on\'s own 종료: off, saved off (the next host start leaves it off), its row says why',
      reg['demo-layers'].enabled === false && !row.running && /종료로 꺼짐/.test((row.result && row.result.note) || ''), JSON.stringify([reg['demo-layers'], row.running, row.result]));
    t.check('...the other add-on still on, its widget kept; the stopped one out of the stack', reg['demo-other'].enabled === true && JSON.stringify(host.widgets()) === JSON.stringify(['demo-other:다른 오버레이', 'host']), JSON.stringify(host.widgets()));
    await host.act('off', 'demo-other');
  } catch (e) {
    t.fail('exception', e);
  }
  await server.close();
  for (const w of BrowserWindow.getAllWindows()) { try { w.destroy(); } catch { /* gone */ } }
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* in use */ }
  app.exit(t.done() ? 0 : 1);
})();
