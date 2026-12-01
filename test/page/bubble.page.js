// The update bubble must not move the ☰ (user 2026-12-01, the installed copy: "업데이트됨 안내 말풍선이 공간을 차지하여
// 버튼을 밀어내는 문제 ... 별도 높이의 레이아웃 공간"), offscreen (test/lib/page-app), the stand-ins, a made-up game window:
// for each way it hangs - docked top, bottom, left (from the top), right (from the bottom), free (from the top / bottom):
// - the ☰'s screen rectangle is the same to the pixel before, while and after a bubble (a word: "x.y.z로 업데이트됨";
//   the green one: a new version)
// - the window grows only on the far side of the ☰: down when it hangs from the top, up when from the bottom - the
//   bubble on that side, wholly inside the window; gone -> the window as it was
// - only the green bubble takes the mouse (.hit); the word's does not
// Pictures (before / with the bubble) in <tmp>/mobingi-addon-test/bubble/.
'use strict';

const { app } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const t = require('../lib/check')();

const OUT = path.join(os.tmpdir(), 'mobingi-addon-test', 'bubble');
fs.mkdirSync(OUT, { recursive: true });
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'mobingi-addon-data-'));
process.env.MOBINGI_ADDON_DATA = DATA;
process.env.MOBINGI_ADDON_IMPL = 'stub';
process.env.MOBINGI_ADDON_DELAY = '50';
process.env.MOBINGI_ADDON_FAKE_GAME = '100,100,1280,720';
process.env.MOBINGI_ADDON_APPDATA = path.join(DATA, 'appdata-electron');
process.env.MOBINGI_ADDON_LOGIN_FILE = path.join(DATA, 'login.json');
fs.writeFileSync(path.join(DATA, 'host.json'), JSON.stringify({ notice: 3, noticeAt: '2026-11-30T00:00:00.000Z' }));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const host = require('../../src/main.js');

const CASES = [
  ['docked top', { dock: 'top', m: 8, cx: 0.5 }, false],
  ['docked bottom', { dock: 'bottom', m: 8, cx: 0.5 }, true],
  ['docked left (from the top)', { dock: 'left', m: 8, valign: 'top', fy: 0.3 }, false],
  ['docked right (from the bottom)', { dock: 'right', m: 8, valign: 'bottom', fyb: 0.8 }, true],
  ['free (from the top)', { dock: null, m: null, cx: 0.4, valign: 'top', fy: 0.5 }, false],
  ['free (from the bottom)', { dock: null, m: null, cx: 0.6, valign: 'bottom', fyb: 0.6 }, true],
];

app.whenReady().then(async () => {
  try {
    await wait(900);
    const w = host.widget();
    const look = async () => {
      const b = w.getBounds();
      const p = await w.webContents.executeJavaScript(`(() => { const r = (e) => { const x = e.getBoundingClientRect(); return { x: x.x, y: x.y, w: x.width, h: x.height }; };
        const bub = document.getElementById('updbubble');
        return { menu: r(document.getElementById('menu')), bub: bub.hidden ? null : r(bub), hit: bub.classList.contains('hit'),
          up: document.body.classList.contains('up'), vh: innerHeight, zoom: devicePixelRatio }; })()`);
      const z = w.webContents.getZoomFactor();
      // the ☰ on the screen (DIP): the window's place + the element's (CSS px x the page zoom)
      const menu = { x: Math.round(b.x + p.menu.x * z), y: Math.round(b.y + p.menu.y * z), w: Math.round(p.menu.w * z), h: Math.round(p.menu.h * z) };
      return { b, p, menu };
    };
    for (const [name, pos, up] of CASES) {
      host.setWidget(pos);
      host.toWidget({ type: 'update', version: null, pill: false });
      await wait(500);
      const a = await look();
      const shot = name.replace(/[^a-z]+/gi, '-');
      fs.writeFileSync(path.join(OUT, `${shot}-before.png`), (await w.webContents.capturePage()).toPNG());
      host.toWidget({ type: 'update-toast', text: '1.1.1로 업데이트됨', level: 'info', sec: 30 });
      await wait(500);
      const b = await look();
      fs.writeFileSync(path.join(OUT, `${shot}-word.png`), (await w.webContents.capturePage()).toPNG());
      const same = (m, n) => m.x === n.x && m.y === n.y && m.w === n.w && m.h === n.h;
      t.check(`${name}: a bubble - the ☰ stays put to the pixel`, same(a.menu, b.menu) && b.p.bub, JSON.stringify([a.menu, b.menu]));
      t.check(`...the page knows how it hangs (${up ? 'from the bottom: the ☰ at the window\'s bottom' : 'from the top'})`, b.p.up === up);
      const grewFar = up ? (b.b.y < a.b.y && b.b.y + b.b.height === a.b.y + a.b.height) : (b.b.y === a.b.y && b.b.height > a.b.height);
      const side = up ? b.p.bub.y + b.p.bub.h <= b.p.menu.y : b.p.bub.y >= b.p.menu.y + b.p.menu.h;
      const inside = b.p.bub.y >= 0 && b.p.bub.y + b.p.bub.h <= b.p.vh + 0.5;
      t.check('...the window grew only on the far side, the bubble there and wholly inside', grewFar && side && inside && b.b.x === a.b.x && b.b.width === a.b.width,
        JSON.stringify([a.b, b.b, b.p.bub, b.p.menu, b.p.vh]));
      t.check('...a word\'s bubble does not take the mouse', b.p.hit === false);
      // the green one (a new version) on top of the word's going: the word first ends
      host.toWidget({ type: 'update-toast', text: '', sec: 0.01 });
      host.toWidget({ type: 'update', version: '1.2.0', pill: true });
      await wait(500);
      const c = await look();
      fs.writeFileSync(path.join(OUT, `${shot}-new.png`), (await w.webContents.capturePage()).toPNG());
      t.check('...the green bubble (a new version): the ☰ still put, the bubble takes the mouse', same(a.menu, c.menu) && c.p.bub && c.p.hit === true, JSON.stringify([a.menu, c.menu, c.p.hit]));
      host.toWidget({ type: 'update', version: null, pill: false });
      await wait(500);
      const d = await look();
      t.check('...gone: the window as it was, the ☰ put', same(a.menu, d.menu) && !d.p.bub && d.b.y === a.b.y && d.b.height === a.b.height, JSON.stringify([a.b, d.b]));
    }
  } catch (e) {
    t.fail('exception', e);
  }
  try { fs.rmSync(DATA, { recursive: true, force: true }); } catch { /* temp */ }
  process.exitCode = t.done() ? 0 : 1;
  app.exit(process.exitCode);
});
