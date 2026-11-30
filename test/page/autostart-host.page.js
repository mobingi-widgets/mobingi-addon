// 부팅 시 자동 실행 inside 모빙기 애드온 (user 2026-12-01) - the ☰ menu's bottom bar as an add-on shows it, drawn offscreen
// by the shared menu (ctxmenu.shot): the host starting with Windows (the button dim green, greyed) and not (greyed).
// Pictures in <tmp>/mobingi-addon-test/autostart-host/ (on.png, off.png) - the overlays' bar: 이용 안내 · 부팅 시 자동 실행 ·
// 앱 로그, 종료 at its end.
'use strict';

const { app } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const t = require('../lib/check')();
const A = require('../../src/shared/autostart');
const ctxLib = require('../../src/shared/ctxmenu');

const OUT = path.join(os.tmpdir(), 'mobingi-addon-test', 'autostart-host');
fs.mkdirSync(OUT, { recursive: true });
app.on('window-all-closed', () => {});        // (each shot's window closes: not the end of the run)

app.whenReady().then(async () => {
  try {
    for (const on of [true, false]) {
      const a = A.create({ name: 'mangho-scanner', installed: () => true, exe: () => 'C:\\app\\app.exe', want: () => true, save: () => {},
        login: { get: () => ({ openAtLogin: on, launchItems: [], viaHost: 'mobingi-addon' }), set: () => {} } });
      const b = a.button();
      const items = [
        { type: 'title', label: '망호 스캐너', value: '애드온으로 실행 중' },
        { type: 'item', id: 'x', label: '(애드온 메뉴의 다른 항목)' },
        { type: 'sep' },
        { type: 'bar', end: { id: 'quit', icon: 'power', text: '종료', label: '종료' },
          buttons: [{ id: 'notice', icon: 'info', label: '이용 안내 보기' }, b, { id: 'applog', icon: 'log', label: '앱 로그 보기' }] },
      ];
      const png = await ctxLib.shot({ items, zoom: 1 });
      fs.writeFileSync(path.join(OUT, `${on ? 'on' : 'off'}.png`), png);
      t.check(`host ${on ? 'on' : 'off'}: the button greyed${on ? ', on (dim green)' : ''}, the tip the user's words; a picture`,
        b.disabled === true && b.on === on && b.tip === A.HOST_TIP[on ? 'on' : 'off'] && png.length > 1000, JSON.stringify(b));
    }
  } catch (e) {
    t.fail('exception', e);
  }
  process.exitCode = t.done() ? 0 : 1;
  app.exit(process.exitCode);
});
