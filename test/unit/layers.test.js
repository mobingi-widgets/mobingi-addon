// The layers (user 2026-11-30 / 12-01): what the runtime takes an add-on's window for, from how the overlays make their
// windows (src/services/runtime-inprocess.js kindOf) - without Electron. The host stacks by it: toasts < its settings <
// dialogs < menus, the overlays (widgets) left under (test/page/layers.page.js).
'use strict';

const Module = require('module');
const t = require('../lib/check')();

const realLoad = Module._load;
Module._load = function (req, ...rest) {
  if (req === 'electron') return { app: {}, BrowserWindow: class {}, ipcMain: {}, screen: {} };
  return realLoad.call(this, req, ...rest);
};
const rt = require('../../src/services/runtime-inprocess');

const win = (opts, url = 'data:text/html,x') => ({ __addonOpts: opts, webContents: { getURL: () => url } });
const base = 'file:///D:/addons/mangho-scanner/1.17.0/src/shared/';
t.check('the overlay (frameless, focusable: false) -> overlay', rt.kindOf(win({ frame: false, transparent: true, focusable: false, title: '망호 스캐너' }, `${base}../index.html`)) === 'overlay');
t.check('its tooltip, the drag guide (focusable: false) -> overlay', rt.kindOf(win({ focusable: false, title: '망호 스캐너 툴팁' })) === 'overlay'
  && rt.kindOf(win({ focusable: false, title: '망호 스캐너 위치 안내' }, `${base}guide.html`)) === 'overlay');
t.check('a toast (shared/toast.html, focusable: false) -> toast', rt.kindOf(win({ focusable: false, title: '망호 스캐너' }, `${base}toast.html`)) === 'toast');
t.check('the ☰ menu (shared/menu.html) and its click catcher -> menu', rt.kindOf(win({ focusable: false, title: 'menu' }, `${base}menu.html`)) === 'menu'
  && rt.kindOf(win({ focusable: false, title: 'menu catcher' })) === 'menu');
t.check('the drag catcher (dock.js, a ☰ / 폭 · 높이 drag; focusable, so not an overlay) -> catcher, not a dialog (user 2026-12-01: '
  + 'it went over every add-on\'s overlay)', rt.kindOf(win({ title: 'drag catcher', alwaysOnTop: true })) === 'catcher');
t.check('the notice (a framed window), the update window, 앱 로그, a card (focusable) -> dialog',
  rt.kindOf(win({ title: '망호 스캐너 이용 안내' }, 'file:///C:/Temp/notice/notice.html')) === 'dialog'
  && rt.kindOf(win({ frame: false, transparent: true, title: '망호 스캐너 업데이트' }, `${base}update.html`)) === 'dialog'
  && rt.kindOf(win({ frame: false, transparent: true, title: '망호 스캐너 앱 로그' }, `${base}applog.html`)) === 'dialog');
t.check('nothing loaded yet / no options -> dialog (above the settings rather than under)', rt.kindOf({ webContents: { getURL: () => '' } }) === 'dialog');
process.exit(t.done() ? 0 : 1);
