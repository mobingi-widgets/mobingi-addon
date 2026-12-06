// shared/clicard.js - the 커넥터 위치 card (user 2026-12-07), alone with stand-ins (its search, the kept path, the files),
// offscreen: the four approved states - 자동 찾음 · 지정됨 · 찾지 못함 · 잘못된 경로 - and 자동 감지 finding nothing with a
// pick kept ("찾지 못함 · 지정 <path> 유지", approved 12-07); found -> the pick dropped. Pictures of each
// (MOBINGI_TEST_OUT/clicard). Nothing is run; no game calls.
'use strict';

const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const t = require('../lib/check')();
const clicard = require('../../src/shared/clicard');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const OUT = process.env.MOBINGI_TEST_OUT ? path.join(process.env.MOBINGI_TEST_OUT, 'clicard') : null;
app.on('window-all-closed', () => {});

(async () => {
  await app.whenReady();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'addon-clicard-'));
  const mk = (rel) => { const f = path.join(tmp, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, ''); return f; };
  const AUTO = mk('Program Files (x86)\\MabinogiMobile\\MabinogiMobile_CLI.exe');
  const PICK = mk('Games\\Nexon\\MabinogiMobile\\MabinogiMobile_CLI.exe');
  const EMPTY = path.join(tmp, 'Games', 'MabinogiMobile');
  fs.mkdirSync(EMPTY, { recursive: true });
  let kept = null;
  let found = AUTO;
  const sets = [];
  const card = clicard.create({ get: () => kept, set: (p) => { sets.push(p); kept = p; }, near: () => null, detect: async () => { await wait(150); return found; }, title: '시험' });
  const win = () => card.window();
  const page = (code) => win().webContents.executeJavaScript(code);
  const look = () => page("({ k: document.querySelector('#state .k').textContent, v: document.querySelector('#state .v').textContent, cls: document.getElementById('state').className, msg: document.getElementById('msg').textContent, save: !document.getElementById('save').disabled, auto: !document.getElementById('auto').disabled })");
  const until = async (fn, ms = 4000) => { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) return v; await wait(50); } };
  const settled = () => until(async () => win() && !/searching/.test((await look()).cls)).then(look);
  const type = async (text) => { await page(`(() => { const i = document.getElementById('in'); i.value = ${JSON.stringify(text)}; i.dispatchEvent(new Event('input')); })()`); await wait(400); return look(); };
  // (the pictures show X: for the temp folder - no user folder's name in them)
  const shot = async (name) => {
    if (!OUT) return;
    fs.mkdirSync(OUT, { recursive: true });
    await page(`(() => { const t = ${JSON.stringify(tmp)}; const v = document.querySelector('#state .v'); v.textContent = v.textContent.split(t).join('X:'); const i = document.getElementById('in'); i.value = i.value.split(t).join('X:'); })()`);
    await wait(250);
    fs.writeFileSync(path.join(OUT, name), (await win().webContents.capturePage()).toPNG()); };
  try {
    // 자동 찾음
    let p = card.open();
    await until(() => win());
    const first = await until(async () => win() && (await look()).k === '찾는 중…', 1500);
    t.check('opening: the search runs - "찾는 중…", 자동 감지 dimmed meanwhile', first, '');
    let L = await settled();
    t.check('자동 찾음: "자동 <path>", 저장 off (the box empty)', L.k === '자동' && L.v === AUTO && !L.save && L.auto, JSON.stringify(L));
    const b = win().getBounds();
    t.check('the card in a window with room for its shadow (cardwin.js) - 480 wide', Math.abs(b.width - (480 + 60)) <= 2, JSON.stringify(b));
    await shot('auto.png');
    card.close();
    let r = await p;
    t.check('closed unchanged: { changed: false }', r.changed === false && r.path === null && !sets.length, JSON.stringify(r));

    // 지정됨
    kept = PICK;
    p = card.open();
    await until(() => win());
    L = await settled();
    t.check('지정됨: "지정 <path>" (no search)', L.k === '지정' && L.v === PICK && /picked/.test(L.cls), JSON.stringify(L));
    await shot('picked.png');

    // 자동 감지 finding nothing: the pick stays
    found = null;
    await page("document.getElementById('auto').click()");
    await wait(50);
    L = await settled();
    t.check('자동 감지, nothing found: "찾지 못함 · 지정 <path> 유지", the pick kept', L.k === '찾지 못함' && L.v === `· 지정 ${PICK} 유지` && kept === PICK && !sets.length, JSON.stringify(L));
    await shot('none-kept.png');
    // ...found: the pick dropped
    found = AUTO;
    await page("document.getElementById('auto').click()");
    await wait(50);
    L = await settled();
    t.check('자동 감지, found: "자동 <path>", the pick dropped (set(null))', L.k === '자동' && L.v === AUTO && kept === null && sets.join() === '', JSON.stringify([L, sets]));
    card.close();
    r = await p;
    t.check('...closed: { changed: true, path: null }', r.changed === true && r.path === null, JSON.stringify(r));

    // 찾지 못함, then 잘못된 경로
    found = null;
    sets.length = 0;
    p = card.open();
    await until(() => win());
    L = await settled();
    t.check('찾지 못함: red, nothing after it', L.k === '찾지 못함' && L.v === '' && /none/.test(L.cls), JSON.stringify(L));
    await shot('none.png');
    L = await type(EMPTY);
    t.check('잘못된 경로 (a folder without it): "그 폴더에 MabinogiMobile_CLI.exe가 없습니다", red box, no 저장',
      L.msg === '그 폴더에 MabinogiMobile_CLI.exe가 없습니다' && !L.save && await page("document.getElementById('in').classList.contains('bad')"), JSON.stringify(L));
    await shot('bad.png');
    L = await type(path.dirname(PICK));
    t.check('its folder with the exe: taken, 저장 on', L.save && !L.msg, JSON.stringify(L));
    await page("document.getElementById('in').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))");
    r = await p;
    t.check('Enter = 저장: set(<the exe>), { changed: true, path }', r.changed === true && r.path === PICK && sets.join() === PICK, JSON.stringify([r, sets]));
    t.check('a second open() while open is the same card', (() => { const a = card.open(); const c2 = card.open(); card.close(); return a === c2; })());
  } catch (e) {
    t.fail('exception', e);
  }
  for (const w of BrowserWindow.getAllWindows()) try { w.destroy(); } catch { /* gone */ }
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* in use */ }
  app.exit(t.done() ? 0 : 1);
})();
