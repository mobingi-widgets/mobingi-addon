// Where the host's dialogs open (user 2026-12-01 - shared/place.js), the real host (src/main.js, the stand-ins), a
// made-up game window, offscreen (page-app):
// - P1 from the ☰ (its menu, the tray): the middle of the game window - 확장 프로그램, the 얼리 액세스 card, 앱 로그
// - P3 from the 확장 프로그램 window: the middle of that window (moved off the game's middle first, so the two differ) -
//   삭제 / 데이터 지우기 confirm, 앱 로그 asked there, 이용 안내 asked there
// - the same dialog asked from the ☰ again: the game's middle (where it was asked from, not "the settings is open")
// - P2 the game minimized: the middle of the primary monitor (never the game's last place) - 이용 안내 from the ☰
// Each checked against shared/place.js's own answer for the anchor it should have, and that the other anchor's differs.
'use strict';

const { app, BrowserWindow, screen } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const t = require('../lib/check')();

const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'mobingi-addon-data-'));
process.env.MOBINGI_ADDON_DATA = DATA;
process.env.MOBINGI_ADDON_IMPL = 'stub';
process.env.MOBINGI_ADDON_DELAY = '20';
process.env.MOBINGI_ADDON_FAKE_GAME = '200,150,1400,800';
process.env.MOBINGI_ADDON_APPDATA = path.join(DATA, 'appdata-electron');
process.env.MOBINGI_ADDON_LOGIN_FILE = path.join(DATA, 'login.json');
fs.writeFileSync(path.join(DATA, 'host.json'), JSON.stringify({ notice: 3, noticeAt: '2026-11-30T00:00:00.000Z' }));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const host = require('../../src/main.js');
const place = require('../../src/shared/place.js');
const cardwin = require('../../src/shared/cardwin.js');

app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  try {
    await wait(900);
    const S = JSON.stringify;
    const gameDip = screen.screenToDipRect(null, { x: 200, y: 150, width: 1400, height: 800 });
    const mid = (r) => ({ x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) });
    const near = (a, b) => Math.abs(a.x - b.x) <= 1 && Math.abs(a.y - b.y) <= 1;
    // a framed window: Windows rounds its size (560 x 700 asked, 562 x 703 given at 125 %) - its middle within 2 px
    const same = (a, b) => Math.abs(mid(a).x - mid(b).x) <= 2 && Math.abs(mid(a).y - mid(b).y) <= 2;
    // a card window's card (cardwin: the window = the card + its shadow's room)
    const cardOf = (w) => cardwin.toCard(w.getBounds(), w.webContents.getZoomFactor());
    // where place.js puts a box of this size on that anchor (the expected spot - and the other anchor's, to tell apart)
    const expect = (box, anchor, pad = 10) => place.center(box.width, box.height, anchor, { pad });

    // P1: 확장 프로그램 from the ☰ menu -> the game's middle
    host.menuAct('extensions');
    await wait(1200);
    const sw = host.settingsWin();
    let b = sw.getBounds();
    t.check('P1 확장 프로그램 (from the ☰): opens where place.js puts it on the game', same(b, expect({ width: 560, height: 700 }, gameDip, 20)), S([b, expect(b, gameDip, 20), gameDip]));

    // P1: the 얼리 액세스 card (☰) -> the game's middle, even with the settings window open
    sw.setBounds({ x: 40, y: 30, width: b.width, height: b.height });           // off the game's middle: the anchors differ
    await wait(200);
    const swRect = sw.getBounds();
    host.menuAct('early');
    await wait(900);
    let cw = host.confirmUi.window();
    let c = cardOf(cw);
    t.check('P1 the 얼리 액세스 card (from the ☰, the settings open): the game\'s middle, not the settings\'',
      near(c, expect(c, gameDip)) && !near(c, expect(c, swRect)), S([c, expect(c, gameDip), expect(c, swRect)]));
    cw.close();
    await wait(300);

    // P3: 삭제 from the settings window's ⚙ -> the settings window's middle
    await host.act('install', 'mangho-scanner');
    const removing = host.act('remove', 'mangho-scanner');
    await wait(900);
    cw = host.confirmUi.window();
    c = cardOf(cw);
    t.check('P3 삭제 confirm (from the 확장 프로그램 window): that window\'s middle', near(c, expect(c, swRect)) && !near(c, expect(c, gameDip)),
      S([c, expect(c, swRect), expect(c, gameDip)]));
    cw.close();
    await removing;
    await wait(300);

    // P3: 앱 로그 asked in the settings window -> its middle; closed, then from the ☰ -> the game's
    await sw.webContents.executeJavaScript("window.host.do('applog')");
    await wait(1200);
    let lw = host.logUi().window();
    c = cardOf(lw);
    t.check('P3 앱 로그 (from the 확장 프로그램 window): that window\'s middle', near(c, expect(c, swRect)) && !near(c, expect(c, gameDip)), S([c, expect(c, swRect)]));
    lw.close();
    await wait(400);
    host.menuAct('applog');
    await wait(1200);
    lw = host.logUi().window();
    c = cardOf(lw);
    t.check('...the same 앱 로그 from the ☰ (the settings still open): the game\'s middle', near(c, expect(c, gameDip)) && !near(c, expect(c, swRect)), S([c, expect(c, gameDip)]));
    lw.close();
    await wait(400);

    // P3: 이용 안내 asked in the settings window -> its middle (a framed window: its own bounds)
    const notices = () => BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed() && /notice\.html/.test(w.webContents.getURL()));
    await sw.webContents.executeJavaScript("window.host.do('notice')");
    await wait(1200);
    let nw = notices()[0];
    b = nw && nw.getBounds();
    t.check('P3 이용 안내 (from the 확장 프로그램 window): that window\'s middle', !!nw && same(b, expect({ width: 560, height: 700 }, swRect, 20)) && !same(b, expect({ width: 560, height: 700 }, gameDip, 20)), S([b, expect(b, swRect, 20)]));
    if (nw) nw.close();
    await wait(400);

    // P2: the game minimized -> 이용 안내 from the ☰ in the middle of the primary monitor (not the game's last place)
    host.fakeGame({ minimized: true });
    host.menuAct('notice');
    await wait(1200);
    nw = notices()[0];
    b = nw && nw.getBounds();
    const primary = screen.getPrimaryDisplay().workArea;
    t.check('P2 the game minimized: 이용 안내 (☰) in the middle of the primary monitor', !!nw && same(b, expect({ width: 560, height: 700 }, null, 20)), S([b, expect({ width: 560, height: 700 }, null, 20), primary]));
    t.check('...not over the game\'s last place', !!nw && !same(b, expect({ width: 560, height: 700 }, gameDip, 20)), S([b, expect({ width: 560, height: 700 }, gameDip, 20)]));
    if (nw) nw.close();
    host.fakeGame({ minimized: false });
    // P2 too: the game gone
    host.fakeGame({ found: false });
    host.menuAct('applog');
    await wait(1200);
    lw = host.logUi().window();
    c = cardOf(lw);
    t.check('P2 no game: 앱 로그 (☰) in the middle of the primary monitor', near(c, expect(c, null)), S([c, expect(c, null)]));
    lw.close();
  } catch (e) {
    t.fail('exception', e);
  }
  try { fs.rmSync(DATA, { recursive: true, force: true }); } catch { /* temp */ }
  process.exitCode = t.done() ? 0 : 1;
  app.exit(process.exitCode);
});
