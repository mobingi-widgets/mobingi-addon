// 업데이트 대기열 (user 2026-12-05): the host (the real services against a local signed feed, its settings window
// offscreen) with two made-up add-ons on. demo-a's new version downloads slowly (16 KB every 20 ms).
// - the block the user hit: while A downloads, a press on B's ⚙ (input sent to the offscreen settings window -
//   never the real mouse) opens B's menu; its 업데이트 goes into the queue ("↑ 대기 1"), done after A's
// - progress told at most every 200 ms; only the changed card redrawn (B's ⚙ is the same element all the while)
// - A keeps running while it downloads; off only to swap; steps 1/5 받는 중 % ... 5/5 시작 차례 기다림
// - a download broken off: nothing changed, A still on, never stopped (B1)
// - 업데이트 대기열에서 빼기: a waiting one gone; the running one stops (still the old version, on)
// - 모두 업데이트 (n): the header button; both into the queue
// - the host's own update hands over only once the queue is empty
'use strict';

const { app, BrowserWindow } = require('electron');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const t = require('../lib/check')();
const { keypair } = require('../lib/testsign');
const feedserver = require('../lib/feedserver');
const fakerelease = require('../lib/fakerelease');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const demo = (id, pad = '') => `'use strict';
const { app, BrowserWindow } = require('electron');
global.__starts = global.__starts || {};
global.__starts['${id}'] = (global.__starts['${id}'] || 0) + 1;
app.whenReady().then(() => {
  const w = new BrowserWindow({ show: false, width: 200, height: 100, frame: false, transparent: true, focusable: false, alwaysOnTop: true, title: '${id}' });
  w.loadURL('data:text/html,<p>${id}</p>');
  w.showInactive();
});
${pad ? `// ${pad}` : ''}
`;
// random text does not compress: ~1.6 MB -> ~2 s at 16 KB / 20 ms
const PAD = crypto.randomBytes(1200 * 1024).toString('base64');

app.on('window-all-closed', () => {});

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'addon-updq-'));
  const server = await feedserver.start();
  const key = keypair();
  const rel = fakerelease.create({ server, key, tmp });
  rel.directory({ 'demo-a': { name: '시험 A', main: 'src/main.js', min_host: '0.1.0', permissions: ['overlay'] },
    'demo-b': { name: '시험 B', main: 'src/main.js', min_host: '0.1.0', permissions: ['overlay'] } });
  const E = process.versions.electron;
  rel.publish('demo-a', '1.0.0', { main: demo('demo-a'), electron: E });
  rel.publish('demo-b', '1.0.0', { main: demo('demo-b'), electron: E });
  const DATA = path.join(tmp, 'data');
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(path.join(DATA, 'host.json'), JSON.stringify({ notice: 3, bootParallel: 1 }));
  Object.assign(process.env, {
    MOBINGI_ADDON_DATA: DATA, MOBINGI_ADDON_IMPL: 'feed', MOBINGI_ADDON_FEED_BASE: server.base, MOBINGI_ADDON_PUBKEY: key.publicKey,
    MOBINGI_ADDON_FAKE_GAME: '100,100,1280,720', MOBINGI_ADDON_APPDATA: path.join(tmp, 'appdata-electron'), MOBINGI_ADDON_DELAY: '0',
    MOBINGI_ADDON_BOOT_THREADS: '16',
  });
  // the host's own update: a stand-in hand-over (main.js wraps whatever is there when it loads)
  const updater = require('../../src/shared/updater');
  const handed = [];
  updater.handOver = async () => { handed.push(Date.now()); };
  const host = require('../../src/main.js');
  await app.whenReady();
  const ver = (id) => host.services.runtime.state(id).version;
  const on = (id) => host.services.runtime.state(id).running;
  const row = (id) => host.list().apps.find((a) => a.id === id);
  try {
    await wait(1200);
    for (const id of ['demo-a', 'demo-b']) {
      const r = await host.act('install', id, { run: true });
      if (!r.ok) throw new Error(`install ${id}: ${JSON.stringify(r)}`);
    }
    await wait(600);
    t.check('two add-ons installed and on (1.0.0)', on('demo-a') && on('demo-b') && ver('demo-a') === '1.0.0', JSON.stringify([ver('demo-a'), ver('demo-b')]));

    // ---- new versions; A's slow
    rel.publish('demo-a', '1.1.0', { main: demo('demo-a', PAD), electron: E });
    rel.publish('demo-b', '1.1.0', { main: demo('demo-b'), electron: E });
    server.faults.set('/demo-a/download/v1.1.0/demo-a-1.1.0-app.zip', 'slow');
    await host.refreshList();
    host.openSettings();
    await wait(900);
    const sw = BrowserWindow.getAllWindows().find((w) => /settings\.html$/.test(w.webContents.getURL()));
    const tells = [];
    const send = sw.webContents.send.bind(sw.webContents);
    sw.webContents.send = (ch, ...rest) => { if (ch === 'host-changed') tells.push(Date.now()); return send(ch, ...rest); };
    const js = (code) => sw.webContents.executeJavaScript(code);
    t.check('the header: 모두 업데이트 (2)', await js("!document.getElementById('updall').hidden && document.getElementById('updall').textContent") === '모두 업데이트 (2)');

    const startsA = global.__starts['demo-a'];
    host.gearAct('demo-a', 'update');                              // ⚙ → 업데이트 on A
    for (let i = 0; i < 40 && !(row('demo-a').job && row('demo-a').job.step === 'download' && /%/.test(row('demo-a').job.text)); i += 1) await wait(25);
    await wait(450);
    t.check('A downloading: still running (1.0.0) - off only to swap', on('demo-a') && ver('demo-a') === '1.0.0' && row('demo-a').job.step === 'download', JSON.stringify(row('demo-a').job));
    const barTitle = await js("(document.querySelector('[data-id=\"demo-a\"] .bar') || {}).title || ''");
    t.check('...its bar: 업데이트 1/5 · 받는 중 n%', /^업데이트 1\/5 · 받는 중 \d+%$/.test(barTitle), barTitle);

    // ---- the block the user hit: a press on B's ⚙ while A's progress comes
    const gearB = await js("document.querySelector('[data-gear=\"demo-b\"]')");
    const r = await js("(() => { const b = document.querySelector('[data-gear=\"demo-b\"]'); window.__gearB = b; const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, disabled: b.disabled }; })()");
    t.check('B\'s ⚙ enabled while A updates', gearB !== null && r.disabled === false, JSON.stringify(r));
    const z = sw.webContents.getZoomFactor();
    const pt = { x: Math.round(r.x * z), y: Math.round(r.y * z) };
    const t0 = tells.length;
    sw.webContents.sendInputEvent({ type: 'mouseMove', ...pt });
    sw.webContents.sendInputEvent({ type: 'mouseDown', ...pt, button: 'left', clickCount: 1 });
    await wait(450);                                                 // a slow press - A's progress told meanwhile
    sw.webContents.sendInputEvent({ type: 'mouseUp', ...pt, button: 'left', clickCount: 1 });
    await wait(300);
    const during = tells.length - t0;
    t.check('...A\'s progress told while B\'s ⚙ was held (the window redrew)', during >= 1, `${during} tells`);
    t.check('...but at most every 200 ms (not hundreds a second)', during <= 5, `${during} tells in 0.75 s`);
    t.check('...B\'s ⚙ the same element all the while (only A\'s card redrawn)', await js("window.__gearB === document.querySelector('[data-gear=\"demo-b\"]') && window.__gearB.isConnected"));
    t.check('...and the press opened B\'s ⚙ menu', !!(host.gearMenu() && host.gearMenu().isOpen()));
    t.check('...with 업데이트 → v1.1.0 in it', host.gearItems('demo-b').some((x) => x.id === 'update' && !x.disabled));
    host.gearAct('demo-b', 'update');                              // B's 업데이트, picked in that menu
    await wait(250);
    t.check('B into the queue: 대기 1 (A running)', row('demo-b').job && row('demo-b').job.queued === 1 && row('demo-a').job && !row('demo-a').job.queued, JSON.stringify([row('demo-a').job, row('demo-b').job]));
    const upd = await js("(document.querySelector('[data-id=\"demo-b\"] .upd') || {}).textContent + ' | ' + (document.querySelector('[data-id=\"demo-b\"] .upd') || {}).title");
    t.check('...its card: ↑ 대기 1 · "업데이트 대기 · 1번째"', upd === '↑ 대기 1 | 업데이트 대기 · 1번째', upd);
    const gb = host.gearItems('demo-b');
    t.check('...its ⚙: "업데이트 대기 중 · 1번째" in 켜기\'s place (a label), 대기열에서 빼기 under it', gb[1].type === 'info' && gb[1].label === '업데이트 대기 중 · 1번째'
      && gb[2].id === 'dequeue' && gb[2].label === '대기열에서 빼기' && !gb[2].disabled && !gb.some((x) => x.id === 'onoff'), JSON.stringify(gb.slice(0, 3)));
    t.check('...삭제… dimmed: 대기열에서 뺀 뒤에', gb.some((x) => x.id === 'remove' && x.disabled && x.tip === '대기열에서 뺀 뒤에'));
    const ga = host.gearItems('demo-a');
    t.check('...A\'s ⚙ (downloading): "업데이트 받는 중 · n%"', /^업데이트 받는 중( · \d+%)?$/.test(ga[1].label) && ga[1].type === 'info', ga[1].label);
    t.check('...its card: ✕ by ↑ 대기 1 ("대기열에서 빼기")', await js("(() => { const x = document.querySelector('[data-deq=\"demo-b\"]'); return !!x && x.title === '대기열에서 빼기' && !x.disabled; })()"));
    t.check('...A (running) has no ✕', await js("!document.querySelector('[data-deq=\"demo-a\"]')"));
    t.check('...the header: nothing left to add (button hidden)', await js("document.getElementById('updall').hidden"));
    // (the steps after 받기 take milliseconds here: the label read at the moment the update starts A again)
    const later = new Set();
    const realStart = host.services.runtime.start;
    host.services.runtime.start = (entry, o) => {
      if (entry.id === 'demo-a' && host.updQueue().position('demo-a') === 0) later.add(host.gearItems('demo-a')[1].label);
      return realStart(entry, o);
    };
    for (let i = 0; i < 160 && (row('demo-a').job || row('demo-b').job); i += 1) await wait(50);
    host.services.runtime.start = realStart;
    t.check('...the steps after 받기: ⚙ says just "업데이트 중"', later.size > 0 && [...later].every((l) => l === '업데이트 중'), JSON.stringify([...later]));
    const seen = host.updSteps().filter((x) => x.startsWith('demo-a ')).map((x) => x.slice(7));
    t.check('both done in turn: A then B, both 1.1.0, both on', ver('demo-a') === '1.1.0' && ver('demo-b') === '1.1.0' && on('demo-a') && on('demo-b')
      && row('demo-a').result.ok && row('demo-b').result.ok, JSON.stringify([ver('demo-a'), ver('demo-b'), row('demo-a').result, row('demo-b').result]));
    const order = host.logRecent().filter((x) => x.msg === '업데이트 끝').map((x) => x.src).reverse().join();
    t.check('...A finished before B', order === 'demo-a,demo-b', order);
    t.check('...A was off only for the swap: started once more', global.__starts['demo-a'] === startsA + 1, String(global.__starts['demo-a'] - startsA));
    t.check('...A\'s steps: 받는 중 · 확인 · 풀기 · 바꿔 끼우는 중 · 시작 차례 기다림 (1/5 ... 5/5)',
      seen.join(' | ') === '1/5 받는 중 | 2/5 크기 · sha256 · 서명 확인 | 3/5 푸는 중 | 4/5 바꿔 끼우는 중 | 5/5 시작 차례 기다림', seen.join(' | '));

    // ---- B1: a download broken off - nothing changed, A still on, never stopped
    rel.publish('demo-a', '1.2.0', { main: demo('demo-a'), electron: E });
    server.faults.set('/demo-a/download/v1.2.0/demo-a-1.2.0-app.zip', 'cut');
    await host.refreshList();
    const s2 = global.__starts['demo-a'];
    const rc = await host.act('update', 'demo-a');
    t.check('a download broken off: not updated, A still on 1.1.0, never stopped (B1)', !rc.ok && /끊김/.test(rc.why || '') && on('demo-a') && ver('demo-a') === '1.1.0' && global.__starts['demo-a'] === s2, JSON.stringify(rc));
    t.check('...its row says why', row('demo-a').result && !row('demo-a').result.ok && /끊김/.test(row('demo-a').result.why));
    t.check('...no temp folder left', !fs.readdirSync(path.join(DATA, 'addons', 'demo-a')).some((n) => n.startsWith('.')));

    // ---- 빼기: A slow (running) and B waiting
    server.faults.set('/demo-a/download/v1.2.0/demo-a-1.2.0-app.zip', 'slow');
    rel.publish('demo-a', '1.2.0', { main: demo('demo-a', PAD), electron: E });
    rel.publish('demo-b', '1.2.0', { main: demo('demo-b'), electron: E });
    await host.refreshList();
    const qa = host.act('update', 'demo-a');
    const qb = host.act('update', 'demo-b');
    await wait(300);
    // B out by its card's ✕ (input sent to the offscreen window - never the real mouse)
    const xb = await js("(() => { const r = document.querySelector('[data-deq=\"demo-b\"]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()");
    const px = { x: Math.round(xb.x * z), y: Math.round(xb.y * z) };
    sw.webContents.sendInputEvent({ type: 'mouseMove', ...px });
    sw.webContents.sendInputEvent({ type: 'mouseDown', ...px, button: 'left', clickCount: 1 });
    sw.webContents.sendInputEvent({ type: 'mouseUp', ...px, button: 'left', clickCount: 1 });
    const rb = await qb;
    t.check('빼기 a waiting one (its card\'s ✕): gone, B still 1.1.0, its row\'s result unchanged', rb.cancelled && ver('demo-b') === '1.1.0' && row('demo-b').result.ok && !row('demo-b').job, JSON.stringify(rb));
    host.gearAct('demo-a', 'dequeue');
    const ra = await qa;
    t.check('빼기 the running one (downloading): stopped, A still 1.1.0 and on, no temp folder', ra.cancelled && ver('demo-a') === '1.1.0' && on('demo-a')
      && !fs.readdirSync(path.join(DATA, 'addons', 'demo-a')).some((n) => n.startsWith('.')), JSON.stringify(ra));

    // ---- 모두 업데이트 (the header button) + the host's own update waits for the queue
    await wait(300);
    t.check('the header again: 모두 업데이트 (2)', await js("document.getElementById('updall').textContent") === '모두 업데이트 (2)');
    const b2 = await js("(() => { const r = document.getElementById('updall').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()");
    const p2 = { x: Math.round(b2.x * z), y: Math.round(b2.y * z) };
    sw.webContents.sendInputEvent({ type: 'mouseDown', ...p2, button: 'left', clickCount: 1 });
    sw.webContents.sendInputEvent({ type: 'mouseUp', ...p2, button: 'left', clickCount: 1 });
    for (let i = 0; i < 40 && !host.list().queue.length; i += 1) await wait(50);
    t.check('모두 업데이트: both into the queue', host.list().queue.map((x) => x.id).sort().join() === 'demo-a,demo-b', JSON.stringify(host.list().queue));
    const tHand = Date.now();
    const hp = updater.handOver({}, {}, {});
    await wait(100);
    t.check('the host\'s own update while the queue runs: not handed over yet', handed.length === 0);
    await hp;
    t.check('...handed over once the queue was empty (both done, 1.2.0)', handed.length === 1 && !host.updQueue().busy() && ver('demo-a') === '1.2.0' && ver('demo-b') === '1.2.0',
      JSON.stringify([handed.length, ver('demo-a'), ver('demo-b'), Date.now() - tHand]));
    t.check('...said: 애드온 업데이트 뒤 다시 시작 (app log)', host.logRecent().some((x) => x.msg === '애드온 업데이트 뒤 다시 시작'));
  } catch (e) {
    t.fail('exception', e);
  }
  await server.close();
  for (const w of BrowserWindow.getAllWindows()) { try { w.destroy(); } catch { /* gone */ } }
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* in use */ }
  app.exit(t.done() ? 0 : 1);
})();
