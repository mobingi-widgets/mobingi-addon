// confirm-ui.js - a yes/no card for what cannot be undone (from 숙제도우미's: the overlays' dialog card - shared/cardwin.js,
// shared/cardsize.js, shared/update.css). The host's copy can carry one choice (a checkbox): the add-on remove card's
// "데이터도 지우기" (user 2026-12-01: kept unless ticked).
//
// ask({ title, body, yes, danger, check?: { label, checked }, near?: () => rect }) -> Promise<false | { yes: true, check }>: in the middle of where it
// was asked from (place.js: the game window, the settings window; none: the primary monitor), above the overlays; it takes the keyboard (Esc = 취소). One at a time: a second ask
// answers the first 취소. Closed any other way = 취소.
'use strict';
const { BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const cardwin = require('./shared/cardwin');
const placeLib = require('./shared/place');

const W = 340;

// create({ zoom: () => number, near: () => where it is asked from | null (place.js), title: app name, onClose? })
function create(o) {
  let win = null;
  let through = null;
  let h = 140;
  let pending = null;        // { resolve, model }

  function place() {
    if (!win || win.isDestroyed()) return;
    const z = o.zoom();
    if (Math.abs(win.webContents.getZoomFactor() - z) > 0.001) win.webContents.setZoomFactor(z);
    // this ask's own anchor when it has one (null from it: P2 - not o.near's), else o.near (place.js)
    const anchor = pending && pending.near ? pending.near : o.near;
    win.setBounds(cardwin.toWindow(placeLib.center(W * z, h * z, anchor), z));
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

  // (near: this card's own anchor - the ☰ menu's asks go over the game, not the settings window)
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
