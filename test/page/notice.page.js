// 이용 안내 2판 (2026-11-30; 1판: the first public release) - the host (src/main.js, the stand-ins) on a fresh data
// folder: the notice comes first, alone (no widget, nothing started), drawn inside its window (no sideways scroll,
// no console error - a CSP refusal of its inline style is one), edition 3 of 2026-12-02 (+ 에이전트 창구), the sections the user approved
// (2판: 베타 받기 · 얼리 액세스 lines, api.github.com, no "데이터를 나누지 않음", 데이터 지우기 under ⚙);
// 동의하고 시작 -> the widget, and the agreement kept (host.json notice: 3). The data folder: %APPDATA%\mobingi-addon
// (here a temp appData) - the place the live copy's add-ons and settings already are. Offscreen (page-app).
'use strict';

const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const t = require('../lib/check')();

const OUT = path.join(os.tmpdir(), 'mobingi-addon-test', 'notice');
fs.mkdirSync(OUT, { recursive: true });
const APPD = fs.mkdtempSync(path.join(os.tmpdir(), 'mobingi-addon-appdata-'));
process.env.MOBINGI_ADDON_APPDATA = APPD;              // (no MOBINGI_ADDON_DATA: the host's own rule picks the folder)
delete process.env.MOBINGI_ADDON_DATA;                 // (one set outside - npm test run by hand - would pick it instead)
process.env.MOBINGI_ADDON_IMPL = 'stub';
process.env.MOBINGI_ADDON_FAKE_GAME = '100,100,1280,720';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [];

const host = require('../../src/main.js');

app.whenReady().then(async () => {
  try {
    t.check('the data folder: <appData>\\mobingi-addon - %APPDATA%\\mobingi-addon in use (where the live copy keeps its add-ons)',
      path.resolve(host.DATA) === path.resolve(path.join(APPD, 'mobingi-addon')), host.DATA);
    let notice = null;
    for (let i = 0; i < 60 && !notice; i += 1) {
      await wait(100);
      notice = BrowserWindow.getAllWindows().find((w) => /notice\.html/.test(w.webContents.getURL()));
    }
    t.check('first start: the notice first', !!notice);
    notice.webContents.on('console-message', (_e, level, msg) => { if (level >= 2) errors.push(msg); });
    await wait(600);
    const wins = () => BrowserWindow.getAllWindows().filter((w) => !/guide\.html$/.test(w.webContents.getURL()) && !w.isDestroyed());
    t.check('...alone: no widget yet, nothing started', !wins().some((w) => /widget\.html$/.test(w.webContents.getURL())), JSON.stringify(wins().map((w) => w.webContents.getURL().split('/').pop())));
    const page = await notice.webContents.executeJavaScript(`({ h1: document.querySelector('h1').textContent, ver: document.querySelector('footer .ver').textContent,
      h2: [...document.querySelectorAll('h2')].map((e) => e.textContent), dt: [...document.querySelectorAll('.summary dt')].map((e) => e.textContent),
      text: document.body.innerText, sideways: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
      buttons: [...document.querySelectorAll('#buttons button')].map((b) => b.textContent),
      styled: getComputedStyle(document.querySelector('.summary')).borderRadius })`);
    t.check('edition 3 of 2026-12-02: "모빙기 애드온을 켜면", the summary (게임 · 애드온 · 이 PC · 외부 연결)', page.h1 === '모빙기 애드온을 켜면' && page.ver === '이용 안내 3판 · 2026-12-02'
      && page.dt.join(',') === '게임,애드온,이 PC,외부 연결', JSON.stringify([page.h1, page.ver, page.dt]));
    t.check('...the sections approved: 비공식 팬 도구 · 애드온 · 게임 창 · 이 PC에 저장하는 정보 · 접속과 업데이트 · 에이전트 창구 · 다시 보기와 삭제',
      page.h2.join('|') === '비공식 팬 도구|애드온|게임 창|이 PC에 저장하는 정보|접속과 업데이트|에이전트 창구|다시 보기와 삭제', page.h2.join('|'));
    t.check('...what it keeps, named: host.json · installed.json · feed-cache.json · addons · addon-data · update.log · 앱 로그 (logs, 30일, 사용자 이름은 가림) · the login item',
      ['host.json', 'installed.json', 'feed-cache.json', 'addons\\', 'addon-data\\', 'update.log', 'logs\\', '30일', 'Windows 사용자 이름은 가림', 'mobingi-addon'].every((s) => page.text.includes(s)), page.text.slice(0, 200));
    t.check('...2판: 베타 받기 and 얼리 액세스 앱 체험하기 for the add-ons, api.github.com, ⚙ → 데이터 지우기; no "데이터를 나누지 않습니다"',
      /애드온도 정식 전 시험판/.test(page.text) && /얼리 액세스 앱 체험하기/.test(page.text) && page.text.includes('api.github.com')
      && /⚙ → 데이터 지우기/.test(page.text) && !/데이터를 나누지 않/.test(page.text), page.text.slice(0, 200));
    t.check('...drawn in its window (styled - its inline style allowed, no sideways scroll), no console error',
      page.styled === '10px' && !page.sideways && errors.length === 0, JSON.stringify([page.styled, page.sideways, errors]));
    t.check('...동의하지 않음 (종료) · 동의하고 시작', page.buttons.join('|') === '동의하지 않음 (종료)|동의하고 시작', page.buttons.join('|'));
    fs.writeFileSync(path.join(OUT, 'notice.png'), (await notice.webContents.capturePage()).toPNG());
    await notice.webContents.executeJavaScript("[...document.querySelectorAll('#buttons button')].pop().click()");
    let widget = null;
    for (let i = 0; i < 40 && !widget; i += 1) {
      await wait(100);
      widget = BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && /widget\.html$/.test(w.webContents.getURL()));
    }
    const cfg = JSON.parse(fs.readFileSync(path.join(host.DATA, 'host.json'), 'utf8'));
    t.check('동의하고 시작 -> the widget, the agreement kept (host.json: notice 3, its time)', !!widget && cfg.notice === 3 && !!cfg.noticeAt, JSON.stringify(cfg));
    await wait(500);
    const L = host.list();
    t.check('this source copy: the update line "개발 버전입니다" (no checks, nothing to press)', L.update && L.update.disabled === true && L.update.value === '개발 버전입니다', JSON.stringify(L.update));
  } catch (e) {
    t.fail('exception', e);
  }
  for (const w of BrowserWindow.getAllWindows()) { try { w.destroy(); } catch { /* gone */ } }
  try { fs.rmSync(APPD, { recursive: true, force: true }); } catch { /* in use */ }
  app.exit(t.done() ? 0 : 1);
});
