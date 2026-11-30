// The widgets' order and an add-on's own 종료 (user 2026-12-01), in src/services/runtime-inprocess.js - without Electron
// (a stand-in BrowserWindow that records what reaches the "native" window). A made-up add-on started from a temp
// folder: while the host orders the widgets, its own raise of a topmost overlay never reaches the window (the try is
// remembered - its order among its own windows), its dialogs still raise; a press on one of its windows is reported
// (passing over is not); a menu shown too; its app.quit() stops it and tells the host (which saves it off).
'use strict';

const Module = require('module');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
const t = require('../lib/check')();

const native = [];                                   // what reached the windows: [what, title]
class FakeWindow extends EventEmitter {
  constructor(opts = {}) {
    super();
    this.opts = opts;
    this.top = !!opts.alwaysOnTop;
    this.shown = false;
    this.url = '';
    this.webContents = Object.assign(new EventEmitter(), { getURL: () => this.url });
  }
  moveTop() { native.push(['moveTop', this.opts.title]); }
  setAlwaysOnTop(on) { this.top = !!on; native.push([`top:${!!on}`, this.opts.title]); }
  isAlwaysOnTop() { return this.top; }
  isVisible() { return this.shown; }
  isDestroyed() { return false; }
  showInactive() { this.shown = true; this.emit('show'); }
  getTitle() { return this.opts.title; }
  destroy() { this.emit('closed'); }
  static getAllWindows() { return []; }
  static getFocusedWindow() { return null; }
}
const fakeApp = Object.assign(new EventEmitter(), { getPath: () => os.tmpdir(), getName: () => 'host', getVersion: () => '0' });
const realLoad = Module._load;
Module._load = function (req, ...rest) {
  if (req === 'electron') return { app: fakeApp, BrowserWindow: FakeWindow, ipcMain: new EventEmitter(), screen: new EventEmitter() };
  return realLoad.call(this, req, ...rest);
};
const rt = require('../../src/services/runtime-inprocess');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'addon-widgets-'));
const dir = path.join(tmp, 'demo-w');
fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'demo-w', version: '1.0.0', main: 'src/main.js' }));
fs.writeFileSync(path.join(dir, 'src', 'main.js'), `'use strict';
const { BrowserWindow, app } = require('electron');
const ov = new BrowserWindow({ focusable: false, alwaysOnTop: true, title: 'overlay' });
ov.showInactive();
const tip = new BrowserWindow({ focusable: false, alwaysOnTop: true, title: 'tooltip' });
tip.showInactive();
const card = new BrowserWindow({ alwaysOnTop: true, title: 'card' });
card.showInactive();
const menu = new BrowserWindow({ focusable: false, alwaysOnTop: true, title: 'menu' });
menu.url = 'file:///x/src/shared/menu.html';
global.__w = { ov, tip, card, menu, quit: () => app.quit(), probe: (fn) => fn() };
`);

const told = { layers: 0, used: [], quit: [] };
rt.setLayers(() => { told.layers += 1; });
rt.orderWidgets(true, (id) => told.used.push(id));
rt.setOnQuit((id) => told.quit.push(id));
const r = rt.start({ id: 'demo-w', dir, data: path.join(tmp, 'data') });
const w = global.__w;
t.check('started: its overlay and tooltip are widgets, its card a dialog', r.ok && rt.kindOf(w.ov) === 'overlay' && rt.kindOf(w.tip) === 'overlay' && rt.kindOf(w.card) === 'dialog', JSON.stringify(r));

native.length = 0;
told.layers = 0;
w.ov.setAlwaysOnTop(true, 'screen-saver');
w.ov.moveTop();
w.tip.moveTop();
t.check('its own 2 s raise of its widgets (topmost): nothing reaches the windows - the host orders them', native.length === 0, JSON.stringify(native));
t.check('...the host is told (it stacks them)', told.layers >= 2, String(told.layers));
t.check('...its order among its own kept: what it raised last goes last (overlay, then tooltip)', rt.widgetsOf('demo-w').map((x) => x.opts.title).join(',') === 'overlay,tooltip');
w.tip.moveTop();
w.ov.moveTop();
t.check('...raised the other way: overlay over its tooltip now', rt.widgetsOf('demo-w').map((x) => x.opts.title).join(',') === 'tooltip,overlay');
native.length = 0;
w.card.moveTop();
t.check('its dialog (a card) still raises itself (the host puts the layers above in order after)', JSON.stringify(native) === '[["moveTop","card"]]', JSON.stringify(native));
native.length = 0;
rt.quietly(() => { w.ov.moveTop(); w.tip.moveTop(); });
t.check('the host itself (quietly) moves its widgets', JSON.stringify(native) === '[["moveTop","overlay"],["moveTop","tooltip"]]', JSON.stringify(native));
native.length = 0;
w.ov.setAlwaysOnTop(false);
w.ov.moveTop();
t.check('not topmost (its plain-window mode): set and raised as it asks', JSON.stringify(native) === '[["top:false","overlay"],["moveTop","overlay"]]', JSON.stringify(native));
w.ov.setAlwaysOnTop(true);
t.check('...and topmost again when it asks (it was not)', w.ov.isAlwaysOnTop());

told.used.length = 0;
w.ov.webContents.emit('input-event', {}, { type: 'mouseMove' });
w.ov.webContents.emit('input-event', {}, { type: 'mouseEnter' });
t.check('the mouse passing over its overlay: not a use', told.used.length === 0);
w.ov.webContents.emit('input-event', {}, { type: 'mouseDown' });
t.check('a press on it (a click, a drag\'s start): used -> the host brings it to the front', JSON.stringify(told.used) === '["demo-w"]');
w.menu.showInactive();
t.check('its menu shown: used too', JSON.stringify(told.used) === '["demo-w","demo-w"]', JSON.stringify(told.used));

rt.orderWidgets(false, null);
native.length = 0;
w.ov.moveTop();
t.check('the host not ordering the widgets: its raise goes through as before', JSON.stringify(native) === '[["moveTop","overlay"]]', JSON.stringify(native));
rt.orderWidgets(true, (id) => told.used.push(id));

// the host's fetch answers GitHub "nothing" only to an add-on's own code (its updater) - this host's updater reaches it
t.check('fromAddon: true from its code (its own updater asking GitHub), false from the host\'s (the host\'s updater, its downloads)',
  w.probe(() => rt.fromAddon()) === true && rt.fromAddon() === false);

w.quit();
setTimeout(() => {
  t.check('its own 종료 (app.quit): stopped, and the host told (it saves it off)', !rt.state('demo-w').running && JSON.stringify(told.quit) === '["demo-w"]', JSON.stringify([rt.state('demo-w'), told.quit]));
  t.check('...no widgets of it left in the host\'s stack', rt.widgetsOf('demo-w').length === 0);
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* temp */ }
  process.exit(t.done() ? 0 : 1);
}, 50);
