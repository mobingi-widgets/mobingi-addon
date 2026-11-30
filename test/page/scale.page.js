// ☰ 배율 (user 2026-12-01: "모니터 해상도에 따라 … 확대하거나 축소해서 쓰시는 유저"), offscreen (test/lib/page-app), the
// stand-ins, a made-up game window:
// - the ☰ menu has the 배율 stepper (the scanner's range: 70-150 %, steps of 10, %), at the saved value
// - a step: the ☰'s page zoom and its window grow by the step's ratio, the menu stays open; docked, the ☰ keeps the
//   edge it is docked on (left / right / top / bottom); free, its middle across stays
// - kept in host.json (widget.scale); out of range / not a step / junk -> clamped / rounded / 100
// - 확장 프로그램 opens at the scale (page zoom and size) and follows a step while open
// Pictures (70 / 100 / 150 %) in <tmp>/mobingi-addon-test/scale/.
'use strict';

const { app } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const t = require('../lib/check')();

const OUT = path.join(os.tmpdir(), 'mobingi-addon-test', 'scale');
fs.mkdirSync(OUT, { recursive: true });
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'mobingi-addon-data-'));
process.env.MOBINGI_ADDON_DATA = DATA;
process.env.MOBINGI_ADDON_IMPL = 'stub';
process.env.MOBINGI_ADDON_DELAY = '50';
process.env.MOBINGI_ADDON_FAKE_GAME = '100,100,1920,1080';
process.env.MOBINGI_ADDON_APPDATA = path.join(DATA, 'appdata-electron');
process.env.MOBINGI_ADDON_LOGIN_FILE = path.join(DATA, 'login.json');
fs.writeFileSync(path.join(DATA, 'host.json'), JSON.stringify({ notice: 2, noticeAt: '2026-11-30T00:00:00.000Z', widget: { scale: 'abc' } }));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const saved = () => JSON.parse(fs.readFileSync(path.join(DATA, 'host.json'), 'utf8')).widget.scale;

const host = require('../../src/main.js');

const CASES = [
  ['docked right', { dock: 'right', m: 8, valign: 'top', fy: 0.2 }, (b) => b.x + b.width],
  ['docked left', { dock: 'left', m: 8, valign: 'top', fy: 0.2 }, (b) => b.x],
  ['docked top', { dock: 'top', m: 8, cx: 0.5 }, (b) => b.y],
  ['docked bottom', { dock: 'bottom', m: 8, cx: 0.5 }, (b) => b.y + b.height],
  ['free', { dock: null, m: null, cx: 0.4, valign: 'top', fy: 0.5 }, (b) => b.x + b.width / 2],
];

app.whenReady().then(async () => {
  try {
    await wait(900);
    const w = host.widget();
    const step = (v) => host.menuAct('scale', String(v));
    const stepper = () => host.menuItems().find((i) => i.type === 'stepper' && i.id === 'scale');
    const s = stepper();
    t.check('the ☰ menu has 배율: 70-150 %, steps of 10, junk on disk read as 100',
      s && s.min === 70 && s.max === 150 && s.step === 10 && s.unit === '%' && s.value === 100, JSON.stringify(s));
    for (const [name, pos, edge] of CASES) {
      host.setWidget({ ...pos, scale: 100 });
      await wait(300);
      const a = { b: w.getBounds(), z: w.webContents.getZoomFactor() };
      const keep = step(130);
      await wait(300);
      const b = { b: w.getBounds(), z: w.webContents.getZoomFactor() };
      t.check(`${name}: 130 % - the ☰'s zoom x1.3, the menu stays open`, keep === true && Math.abs(b.z / a.z - 1.3) < 0.01, JSON.stringify([a.z, b.z, keep]));
      t.check('...its window x1.3 wide', Math.abs(b.b.width / a.b.width - 1.3) < 0.03, JSON.stringify([a.b, b.b]));
      t.check(`...${pos.dock ? 'the docked edge' : 'its middle across'} stays`, Math.abs(edge(a.b) - edge(b.b)) <= 1, JSON.stringify([a.b, b.b]));
    }
    host.setWidget({ dock: 'right', m: 8, valign: 'top', fy: 0.2 });
    for (const v of [70, 100, 150]) {
      step(v);
      await wait(400);
      fs.writeFileSync(path.join(OUT, `scale-${v}.png`), (await w.webContents.capturePage()).toPNG());
    }
    step(200);
    t.check('past the top: 150 (kept in host.json)', stepper().value === 150 && saved() === 150, String(saved()));
    step(84);
    t.check('not a step: the nearest (80)', stepper().value === 80 && saved() === 80, String(saved()));
    step(130);
    host.openSettings();
    await wait(1500);
    const sw = host.settingsWin();
    const z1 = sw.webContents.getZoomFactor();
    const sb = sw.getContentBounds();
    t.check('확장 프로그램 opens at 130 %: its page zoom and its size', Math.abs(z1 - 1.3) < 0.01 && sw.getBounds().width >= Math.round(560 * 1.3) - 2,
      JSON.stringify([z1, sw.getBounds(), sb]));
    fs.writeFileSync(path.join(OUT, 'settings-130.png'), (await sw.webContents.capturePage()).toPNG());
    const before = sw.getBounds();
    step(90);
    await wait(400);
    const after = sw.getBounds();
    t.check('...a step while open: its zoom follows, its size stays (the user\'s)', Math.abs(sw.webContents.getZoomFactor() - 0.9) < 0.01 &&
      before.width === after.width && before.height === after.height, JSON.stringify([sw.webContents.getZoomFactor(), before, after]));
    sw.destroy();
  } catch (e) {
    t.fail('exception', e);
  }
  try { fs.rmSync(DATA, { recursive: true, force: true }); } catch { /* temp */ }
  process.exitCode = t.done() ? 0 : 1;
  app.exit(process.exitCode);
});
