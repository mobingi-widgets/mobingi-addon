// confirm-ui.js - a yes/no card for what cannot be undone (from 숙제도우미's: the overlays' dialog card - shared/cardwin.js,
// shared/cardsize.js, shared/update.css). The host's copy can carry one choice (a checkbox): the add-on remove card's
// "데이터도 지우기" (user 2026-12-01: kept unless ticked).
//
// ask({ title, body, yes, danger, check?: { label, checked }, near?: () => rect }) -> Promise<false | { yes: true, check }>: over the game a
// third down, clear of the overlays, above them; it takes the keyboard (Esc = 취소). One at a time: a second ask
// answers the first 취소. Closed any other way = 취소.
'use strict';
const { BrowserWindow, ipcMain, screen } = require('electron');
const path = require('path');
const cardwin = require('./shared/cardwin');
const { clearOf } = require('./shared/dock');

const W = 340;

// create({ zoom: () => number, near: () => game rect | null, avoid: () => rects, title: app name, onClose? })
function create(o) {
  let win = null;
  let through = null;
  let h = 140;
  let pending = null;        // { resolve, model }

  function place() {
    if (!win || win.isDestroyed()) return;
    const z = o.zoom();
    if (Math.abs(win.webContents.getZoomFactor() - z) > 0.001) win.webContents.setZoomFactor(z);
    const g = (pending && pending.near && pending.near()) || o.near() || screen.getPrimaryDisplay().workArea;
    const a = screen.getDisplayMatching(g).workArea;
    const w = Math.min(Math.round(W * z), a.width - 20);
    const hh = Math.min(Math.round(h * z), a.height - 20);
    const want = { x: Math.round(Math.max(a.x + 10, Math.min(g.x + (g.width - w) / 2, a.x + a.width - w - 10))),
      y: Math.round(Math.max(a.y + 10, Math.min(g.y + Math.max(10, (g.height - hh) / 3), a.y + a.height - hh - 10))), width: w, height: hh };
    win.setBounds(cardwin.toWindow(clearOf(want, o.avoid ? o.avoid() : [], a), z));
  }
  function answer(yes) {
    const p = pending;
    pending = null;
    if (win && !win.isDestroyed()) win.destroy();      // gone at once (a close waits for the page)
    if (p) p.resolve(yes && yes.yes ? { yes: true, check: !!yes.check } : false);
  }
  ipcMain.on('confirm-ui', (e, action, arg) => {
    if (!win || win.isDestroyed() || e.sender !== win.webContents) return;
    if (action === 'height') { h = Math.max(80, Math.ceil(Number(arg) || 0)); place(); }
    else if (action === 'hold') { if (through) through.hold(arg); }
    else if (action === 'answer') answer(arg && arg.yes ? arg : false);
  });

  // (near: this card's own place - the ☰ menu's asks go over the game, not the settings window)
  function ask({ near = null, ...model }) {
    if (pending) answer(false);
    return new Promise((resolve) => {
      const mineAsk = { resolve, model, near };      // this ask (a later one may reuse the same model)
      pending = mineAsk;
      const first = cardwin.toWindow({ x: 0, y: 0, width: W, height: h }, 1);
      win = new BrowserWindow({
        width: first.width, height: first.height, show: false, frame: false, transparent: true, backgroundColor: '#00000000', hasShadow: false,
        resizable: false, minimizable: false, maximizable: false, skipTaskbar: true, alwaysOnTop: true, title: `${o.title} 확인`,
        webPreferences: { preload: path.join(__dirname, 'confirm-preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
      });
      const mine = win;
      win.setAlwaysOnTop(true, 'screen-saver');
      through = cardwin.clickThrough(win, { zoom: o.zoom });
      win.webContents.on('will-navigate', (e) => e.preventDefault());
      win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      win.loadFile(path.join(__dirname, 'confirm.html'));
      win.webContents.on('did-finish-load', () => {
        if (mine.isDestroyed()) return;
        mine.webContents.send('confirm', model);
        place();
        mine.show();
        mine.focus();
      });
      win.on('closed', () => {
        if (win === mine) { win = null; through = null; }
        if (pending === mineAsk) answer(false);
        if (o.onClose) o.onClose();
      });
    });
  }

  return { ask, window: () => win, isOpen: () => !!(win && !win.isDestroyed()), place,
    keepTop: () => { if (win && !win.isDestroyed()) { win.setAlwaysOnTop(true, 'screen-saver'); win.moveTop(); return true; } return false; } };
}

module.exports = { create, W };
