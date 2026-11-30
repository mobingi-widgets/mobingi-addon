// 얼리 액세스 앱 체험하기 (user 2026-12-01: "추천, 이미 설치한 경우 목록에 남깁니다. 설치하지 않은 얼리 액세스 앱들은
// 목록에서 숨겨집니다"), the host as the user would see it, offscreen (test/lib/page-app), the stand-ins, a list of the
// test's own (three entries: plain, early not installed, early installed) and a temp data folder:
// - the ☰ menu: a switch under the update line, off at first
// - off: the early app not installed is not on the list; the installed one is, marked early, its update offered
// - switching on: the confirm card over the game (what it means), 취소 -> still off; 켜기 -> on, saved, all listed
// - switching off: at once (no card, the menu stays), the not-installed one gone again, the installed one kept
'use strict';

const { app, BrowserWindow, screen } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const t = require('../lib/check')();

const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'mobingi-addon-data-'));
process.env.MOBINGI_ADDON_DATA = DATA;
process.env.MOBINGI_ADDON_IMPL = 'stub';
process.env.MOBINGI_ADDON_DELAY = '50';
process.env.MOBINGI_ADDON_FAKE_GAME = '100,100,1280,720';
process.env.MOBINGI_ADDON_APPDATA = path.join(DATA, 'appdata-electron');
process.env.MOBINGI_ADDON_LOGIN_FILE = path.join(DATA, 'login.json');
fs.writeFileSync(path.join(DATA, 'host.json'), JSON.stringify({ notice: 1, noticeAt: '2026-11-30T00:00:00.000Z' }));
const D = 'a'.repeat(64);
const E = (id, name, version, o = {}) => ({ id, name, version, summary: `${name} 시험`, main: 'src/main.js', min_host: '0.1.0', permissions: ['overlay'], digest: D, ...o });
const FEED = path.join(DATA, 'apps.test.json');
fs.writeFileSync(FEED, JSON.stringify({ format: 1, updated: '2026-12-01', apps: [
  E('plain-app', '보통 앱', '1.0.0'),
  E('early-new', '얼리 새 앱', '0.9.0', { early: true }),
  E('early-mine', '얼리 설치한 앱', '1.2.0', { early: true }),
] }));
process.env.MOBINGI_ADDON_FEED = FEED;
fs.writeFileSync(path.join(DATA, 'installed.json'), JSON.stringify({ 'early-mine': { version: '1.1.0', enabled: false } }));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const host = require('../../src/main.js');

app.whenReady().then(async () => {
  try {
    await wait(800);
    const ids = () => host.list().apps.map((a) => a.id).sort().join();
    const sw = () => host.menuItems().find((x) => x.id === 'early');
    const card = () => BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && /confirm\.html$/.test(w.webContents.getURL()));
    const hostCfg = () => JSON.parse(fs.readFileSync(path.join(DATA, 'host.json'), 'utf8'));

    const s0 = sw();
    const MI = host.menuItems();
    t.check('☰ menu: 얼리 액세스 앱 체험하기, a switch, off at first - under the update line',
      !!s0 && s0.type === 'toggle' && s0.label === '얼리 액세스 앱 체험하기' && s0.on === false
      && MI.findIndex((x) => x.id === 'early') > MI.findIndex((x) => x.type === 'line'), JSON.stringify(s0));
    t.check('off: the early app not installed is hidden, the installed one stays', ids() === 'early-mine,plain-app' && host.list().early === false, ids());
    const mine = host.list().apps.find((a) => a.id === 'early-mine');
    t.check('...the installed early one: marked early, its update offered', mine.early === true && mine.update === true && host.list().apps.find((a) => a.id === 'plain-app').early === false, JSON.stringify(mine));

    // on: the card
    let keep = host.menuAct('early');
    await wait(900);
    let c = card();
    const g = screen.screenToDipRect(null, { x: 100, y: 100, width: 1280, height: 720 });
    const cb = c && c.getBounds();
    const txt = c && await c.webContents.executeJavaScript("[document.getElementById('title').textContent, document.getElementById('body').textContent, document.getElementById('yes').textContent, document.getElementById('no').textContent]");
    t.check('switching on: the menu closes, a confirm card - 얼리 액세스 앱 체험하기, what it means, 취소 / 켜기',
      keep === false && !!c && txt[0] === '얼리 액세스 앱 체험하기' && /다듬는 중/.test(txt[1]) && /설치한 것은 그대로/.test(txt[1]) && txt[2] === '켜기' && txt[3] === '취소', JSON.stringify(txt));
    t.check('...over the game window', !!cb && cb.x + cb.width / 2 > g.x && cb.x + cb.width / 2 < g.x + g.width && cb.y >= g.y - 40 && cb.y < g.y + g.height, JSON.stringify([cb, g]));
    t.check('...not on yet (the card first)', ids() === 'early-mine,plain-app' && sw().on === false);
    await c.webContents.executeJavaScript("document.getElementById('no').click()");
    await wait(300);
    t.check('취소: the card gone, still off, nothing saved', !card() && sw().on === false && hostCfg().early === undefined && ids() === 'early-mine,plain-app');

    host.menuAct('early');
    await wait(900);
    c = card();
    await c.webContents.executeJavaScript("document.getElementById('yes').click()");
    await wait(300);
    t.check('켜기: on and saved (host.json early), every early app listed', !card() && sw().on === true && hostCfg().early === true && ids() === 'early-mine,early-new,plain-app' && host.list().early === true, ids());

    // off: at once
    keep = host.menuAct('early');
    await wait(300);
    t.check('switching off: at once - no card, the menu stays open (the switch flips in place)', keep === true && !card() && sw().on === false && hostCfg().early === false);
    t.check('...the not-installed early app hidden again, the installed one kept', ids() === 'early-mine,plain-app', ids());
  } catch (e) {
    t.fail('exception', e);
  }
  try { fs.rmSync(DATA, { recursive: true, force: true }); } catch { /* temp */ }
  process.exitCode = t.done() ? 0 : 1;
  app.exit(process.exitCode);
});
