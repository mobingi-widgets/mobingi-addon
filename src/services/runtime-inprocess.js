// runtime (real) - add-ons run inside the host's own Electron process (docs/DESIGN.md §4, "한 프로세스" - the memory the
// overlays share: one main process, one GPU process, one network process). An add-on is an overlay app as it is
// (its src/main.js); what it gets for `require('electron')` is a view of its own, chosen by which file asks:
// - app: its own userData / logs (<data>/addon-data/<id>), its own name and version; the single-instance lock is
//   always its own (the host holds the real one); quit / exit stop this add-on, not the host; no login item
// - BrowserWindow: its windows are its own - getAllWindows() lists only them; stopping the add-on closes them
// - ipcMain: a message reaches the add-on whose page sent it (two add-ons may both listen on 'ui'); handle() too
// - Tray: a stand-in - the host's settings list the add-on instead of a tray icon each
// Stopping takes down what it started (user 2026-12-01: off must really be off): its windows; its ipc listeners and
// handlers; every timer it set (setTimeout / setInterval / setImmediate - charged to the add-on whose file the call came
// from, by the stack when it was set); every child process it started (its own child_process: spawn, execFile, exec,
// fork - killed); the listeners it put on the real app and on screen. What is left (docs/DESIGN.md §4): a fetch already
// on its way finishes; a native handle opened some other way (a raw socket, fs.watch) stays until the host restarts -
// the overlays open none (state(id).left counts what was reclaimed, for the settings window to say so).
// fetch is the process's - the hosts an add-on declared are checked for the process as a whole.
'use strict';

const Module = require('module');
const path = require('path');
const fs = require('fs');
const { EventEmitter } = require('events');
const electron = require('electron');

const addons = new Map();          // id -> { id, dir, data, version, windows:Set, listeners:[], running, timers:Set, procs:Set, appOn:[], screenOn:[] }
let hooked = false;

function owner(filename) {
  if (!filename) return null;
  const f = path.resolve(filename).toLowerCase();
  for (const a of addons.values()) if (f.startsWith(`${a.dir.toLowerCase()}${path.sep}`)) return a;
  return null;
}

// one real ipcMain listener / handler per channel; each add-on's under it, by the sender's window
const ipcOn = new Map();           // channel -> Map(id -> Set(fn))
const ipcHandle = new Map();       // channel -> Map(id -> fn)
function senderAddon(e) {
  const wc = e && e.sender;
  for (const a of addons.values()) for (const w of a.windows) if (!w.isDestroyed() && w.webContents === wc) return a;
  return null;
}
function scopedIpc(a) {
  const on = (once) => (ch, fn) => {
    if (!ipcOn.has(ch)) {
      ipcOn.set(ch, new Map());
      electron.ipcMain.on(ch, (e, ...args) => {
        const who = senderAddon(e);
        const fns = who && ipcOn.get(ch).get(who.id);
        if (fns) for (const f of [...fns]) f(e, ...args);
      });
    }
    const m = ipcOn.get(ch);
    if (!m.has(a.id)) m.set(a.id, new Set());
    const wrap = once ? (e, ...args) => { m.get(a.id).delete(wrap); fn(e, ...args); } : fn;
    m.get(a.id).add(wrap);
  };
  const ipc = Object.create(EventEmitter.prototype);
  return Object.assign(ipc, {
    on: on(false), addListener: on(false), once: on(true),
    removeListener: (ch, fn) => { const s = ipcOn.get(ch) && ipcOn.get(ch).get(a.id); if (s) s.delete(fn); },
    off: (ch, fn) => { const s = ipcOn.get(ch) && ipcOn.get(ch).get(a.id); if (s) s.delete(fn); },
    removeAllListeners: (ch) => { if (ch) { const m = ipcOn.get(ch); if (m) m.delete(a.id); } else for (const m of ipcOn.values()) m.delete(a.id); },
    handle: (ch, fn) => {
      if (!ipcHandle.has(ch)) {
        ipcHandle.set(ch, new Map());
        electron.ipcMain.handle(ch, (e, ...args) => {
          const who = senderAddon(e);
          const f = who && ipcHandle.get(ch).get(who.id);
          if (!f) throw new Error(`no handler for ${ch}`);
          return f(e, ...args);
        });
      }
      ipcHandle.get(ch).set(a.id, fn);
    },
    handleOnce: (ch, fn) => ipc.handle(ch, (...x) => { ipcHandle.get(ch).delete(a.id); return fn(...x); }),
    removeHandler: (ch) => { const m = ipcHandle.get(ch); if (m) m.delete(a.id); },
  });
}

function scopedApp(a) {
  const real = electron.app;
  // appData: the host's sandbox (process.env.APPDATA, set by main.js) - nothing an add-on keeps under appData lands
  // next to the installed copy's (same app name: it would clash)
  const paths = { userData: a.data, logs: path.join(a.data, 'logs'), sessionData: a.data, crashDumps: path.join(a.data, 'crash'), appData: process.env.APPDATA };
  const own = {
    getPath: (n) => paths[n] || real.getPath(n),
    setPath: (n, p) => { paths[n] = p; },
    getName: () => `mobingi-addon:${a.id}`, setName: () => {}, name: `mobingi-addon:${a.id}`,
    getVersion: () => a.version,
    requestSingleInstanceLock: () => true, hasSingleInstanceLock: () => true, releaseSingleInstanceLock: () => {},
    // its own 종료 (☰ / tray) = this add-on switched off and kept off (user 2026-12-01) - the host saves it (onQuit);
    // the host itself quits only from its own ☰ / settings (호스트 끄기)
    quit: () => setImmediate(() => quitAddon(a)), exit: () => setImmediate(() => quitAddon(a)), relaunch: () => {},
    // no login item of its own (the host starts with Windows, the add-ons with it - user 2026-12-01): what it reads is
    // the host's setting, marked viaHost (shared/autostart.js greys its 부팅 시 자동 실행 and says so)
    setLoginItemSettings: () => {},
    getLoginItemSettings: () => { const on = !!(hostLogin && hostLogin()); return { openAtLogin: on, executableWillLaunchAtLogin: on, launchItems: [], viaHost: 'mobingi-addon' }; },
    setAppUserModelId: () => {}, focus: () => {},
    // its quit-time listeners run when it stops (cleanup); 'window-all-closed' is its own windows' business only
    on: (ev, fn) => { a.listeners.push([ev, fn]); if (!/^(before-quit|will-quit|quit|window-all-closed|second-instance|activate)$/.test(ev)) { real.on(ev, fn); a.appOn.push([ev, fn]); } return proxy; },
    // (once: off the list when it has run - a stop counts only what is still on the real app)
    once: (ev, fn) => {
      a.listeners.push([ev, fn]);
      if (!/^(before-quit|will-quit|quit|window-all-closed|second-instance|activate)$/.test(ev)) {
        // (on + its own removal, not real.once: .listener = fn lets the add-on's removeListener(ev, fn) find it, as
        // Node does for once)
        const rec = [ev, null];
        rec[1] = function (...args) { real.removeListener(ev, rec[1]); a.appOn = a.appOn.filter((x) => x !== rec); return fn.apply(this, args); };
        rec[1].listener = fn;
        real.on(ev, rec[1]);
        a.appOn.push(rec);
      }
      return proxy;
    },
    removeListener: (ev, fn) => {
      a.listeners = a.listeners.filter(([e, f]) => !(e === ev && f === fn));
      real.removeListener(ev, fn);              // (finds a wrapped once by its .listener)
      a.appOn = a.appOn.filter(([e, f]) => !(e === ev && (f === fn || f.listener === fn)));
      return proxy;
    },
  };
  const proxy = new Proxy(real, {
    get: (t, k) => (k in own ? own[k] : (typeof t[k] === 'function' ? t[k].bind(t) : t[k])),
  });
  return proxy;
}

function scopedElectron(a) {
  const Base = electron.BrowserWindow;
  const AddonWindow = { BrowserWindow: class extends Base {
    constructor(opts) {
      super(opts);
      this.__addonOpts = opts || {};
      a.windows.add(this);
      a.lastWindowAt = Date.now();
      this.once('closed', () => a.windows.delete(this));
      if (a.windows.size === 1) this.once('closed', () => { if (!a.windows.size) emit(a, 'window-all-closed'); });
      // the layers (user 2026-12-01): one shown puts the layers above it back in order (the host's restack); a menu
      // opened is the user's doing - this add-on's widgets to the front
      this.on('show', () => { if (kindOf(this) === 'menu') interact(a); tellLayers(); });
      // a click (or the press of a drag) on any of its windows: the user's doing too - passing the mouse over is not
      try { this.webContents.on('input-event', (_e, i) => { if (i && i.type === 'mouseDown') interact(a); }); } catch { /* no input events here */ }
    }
    // the add-on raising one of its windows (its own 2 s raise): the layers above it are put back on top. Its widgets
    // (topmost overlays) are not raised by it at all while the host orders the widgets (user 2026-12-01: overlapping
    // add-ons flipped back and forth, each raising its own every 2 s) - the try is remembered (its order among its own
    // windows: what it raised last goes last) and the host stacks them.
    moveTop() {
      this.__raisedSeq = ++raiseSeq;
      if (!stacking && hostOrdersWidgets && kindOf(this) === 'overlay' && this.isAlwaysOnTop()) { tellLayers(); return; }
      super.moveTop();
      if (!stacking) tellLayers();
    }
    // (on Windows putting a window topmost raises it too: an overlay already topmost is not set again)
    setAlwaysOnTop(flag, ...rest) {
      if (flag && !stacking && hostOrdersWidgets && kindOf(this) === 'overlay' && this.isAlwaysOnTop()) return;
      super.setAlwaysOnTop(flag, ...rest);
    }
    static getAllWindows() { return [...a.windows].filter((w) => !w.isDestroyed()); }
    static getFocusedWindow() { const f = Base.getFocusedWindow(); return f && a.windows.has(f) ? f : null; }
  } }.BrowserWindow;
  class Tray extends EventEmitter {
    constructor() { super(); a.tray = this; }
    setToolTip(t) { this.tip = t; } setImage() {} setContextMenu(m) { this.menu = m; } displayBalloon() {} isDestroyed() { return false; } destroy() {} setTitle() {} getBounds() { return { x: 0, y: 0, width: 0, height: 0 }; }
  }
  const app = scopedApp(a);
  const ipcMain = scopedIpc(a);
  const realScreen = electron.screen;
  const screen = new Proxy(realScreen, {
    get: (t, k) => {
      if (k === 'on' || k === 'addListener' || k === 'once') return (ev, fn) => { realScreen[k](ev, fn); a.screenOn.push([ev, fn]); return screen; };
      const v = t[k];
      return typeof v === 'function' ? v.bind(t) : v;
    },
  });
  const own = { app, BrowserWindow: AddonWindow, Tray, ipcMain, screen };
  return new Proxy(electron, { get: (t, k) => (k in own ? own[k] : t[k]) });
}

function emit(a, ev, ...args) {
  for (const [e, f] of a.listeners) if (e === ev) { try { f({ preventDefault() {} }, ...args); } catch { /* an add-on's own */ } }
}

// the running add-on whose code is on the current stack (a timer set, a process started) - null for the host's own
function caller() {
  let any = false;
  for (const a of addons.values()) if (a.running) { any = true; break; }
  if (!any) return null;
  const holder = {};
  const limit = Error.stackTraceLimit;
  Error.stackTraceLimit = 60;          // (an add-on's own library a few calls deep still counts)
  Error.captureStackTrace(holder, caller);
  Error.stackTraceLimit = limit;
  const st = String(holder.stack).toLowerCase();
  for (const a of addons.values()) if (a.running && st.includes(`${a.dir.toLowerCase()}${path.sep}`)) return a;
  return null;
}

// timers: each one an add-on sets is kept with it and cleared when it stops
function hookTimers() {
  const kinds = [['setTimeout', 'clearTimeout', false], ['setInterval', 'clearInterval', true], ['setImmediate', 'clearImmediate', false]];
  for (const [set, clear, repeats] of kinds) {
    const realSet = globalThis[set];
    const realClear = globalThis[clear];
    globalThis[set] = function (fn, ...rest) {
      const a = typeof fn === 'function' ? caller() : null;
      if (!a) return realSet(fn, ...rest);
      let h;
      const run = function (...args) { if (!repeats) a.timers.delete(h); return fn.apply(this, args); };
      h = realSet(run, ...rest);
      a.timers.add(h);
      h.__clear = realClear;
      return h;
    };
    globalThis[clear] = function (h) {
      for (const a of addons.values()) a.timers.delete(h);
      return realClear(h);
    };
  }
}

// the game connector's broker (services/gamebroker.js, main.js setGameBroker): an add-on's execFile of the CLI goes to
// it; every other child process an add-on starts gets the broker's door in ITS env (never this process's own - a host
// restarted by its updater inherits that: restart-env, 2026-12-03)
let broker = null;
// one game-window tracker for all (services/gamewin-hub.js, main.js setGameWinHub - user 2026-12-05, 경량화 ①)
let winHub = null;
function setGameWinHub(h) { winHub = h; }
function setGameBroker(b) {
  broker = b;
  if (b) for (const a of addons.values()) b.declare(a.id, a.gameCache === true);
}

// args of spawn / execFile / fork (file, [args], [options], [callback]) or exec (command, [options], [callback]) with
// the broker's env added to the options (made if missing)
function withBrokerEnv(a, args, hasArgs) {
  const e = broker && broker.env(a.id);
  if (!e) return args;
  const out = [...args];
  const i = hasArgs && Array.isArray(out[1]) ? 2 : 1;
  const o = out[i];
  if (o && typeof o === 'object' && !Array.isArray(o)) out[i] = { ...o, env: { ...(o.env || process.env), ...e } };
  else if (typeof o === 'function') out.splice(i, 0, { env: { ...process.env, ...e } });
  else if (o === undefined || o === null) out[i] = { env: { ...process.env, ...e } };
  return out;
}

// its own child_process: what it starts is kept with it and killed when it stops
function scopedChildProcess(a, real) {
  const keep = (cp) => {
    if (cp && typeof cp.kill === 'function') {
      a.procs.add(cp);
      cp.once('exit', () => a.procs.delete(cp));
    }
    return cp;
  };
  const wrap = (fn, hasArgs) => function (...args) { return keep(fn.apply(real, withBrokerEnv(a, args, hasArgs))); };
  // its game-window tracker (gamewin.ps1, the same bytes as the host's): a stand-in on the host's one (gamewin-hub.js)
  const spawn = function (...args) {
    if (winHub && winHub.wants(args[0], args[1])) return keep(winHub.child(a.id));
    return keep(real.spawn.apply(real, withBrokerEnv(a, args, true)));
  };
  const execFile = function (...args) {
    const viaBroker = broker && broker.intercept(a.id, (...r) => real.execFile(...r), args);
    if (viaBroker) return keep(viaBroker);
    return keep(real.execFile(...withBrokerEnv(a, args, true)));
  };
  return { ...real, spawn, execFile, exec: wrap(real.exec, false), fork: wrap(real.fork, true) };
}

function hook() {
  if (hooked) return;
  hooked = true;
  hookTimers();
  const load = Module._load;
  Module._load = function (request, parent, ...rest) {
    const req = request === 'node:child_process' ? 'child_process' : request === 'electron/main' ? 'electron' : request;
    const a = (req === 'electron' || req === 'child_process') ? owner(parent && parent.filename) : null;
    if (a && req === 'electron') return a.electron || (a.electron = scopedElectron(a));
    if (a && req === 'child_process') return a.childProcess || (a.childProcess = scopedChildProcess(a, load.call(this, request, parent, ...rest)));
    return load.call(this, request, parent, ...rest);
  };
}

// start an installed add-on: dir = its folder, data = its own data folder. -> { ok, why? }
function start({ id, dir, data, main }) {
  hook();
  if (addons.has(id) && addons.get(id).running) return { ok: false, why: '이미 켜져 있음' };
  const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  fs.mkdirSync(data, { recursive: true });
  const a = { id, dir: path.resolve(dir), data, version: pkg.version, windows: new Set(), listeners: [], running: true, electron: null, childProcess: null,
    timers: new Set(), procs: new Set(), appOn: [], screenOn: [], left: null, started: Date.now(),
    gameCache: !!(pkg.mobingi && pkg.mobingi.gameCache === 1) };     // it marks its must-be-fresh reads (gamebroker.js)
  addons.set(id, a);
  if (broker) broker.declare(id, a.gameCache);
  const entry = path.join(a.dir, main || pkg.main || 'src/main.js');
  try {
    // a fresh load each time (a stopped add-on's modules are dropped from the cache - its timers are not: §4)
    for (const k of Object.keys(require.cache)) if (k.toLowerCase().startsWith(`${a.dir.toLowerCase()}${path.sep}`)) delete require.cache[k];
    require(entry);
  } catch (e) {
    stop(id);                          // what it opened before failing goes too
    return { ok: false, why: `시작 실패: ${e.message}` };
  }
  return { ok: true };
}

function stop(id) {
  const a = addons.get(id);
  if (!a || !a.running) return false;
  a.running = false;
  emit(a, 'before-quit');
  emit(a, 'will-quit');
  const left = { windows: 0, timers: 0, processes: 0, listeners: 0 };
  for (const w of [...a.windows]) { try { if (!w.isDestroyed()) { w.destroy(); left.windows += 1; } } catch { /* gone */ } }
  a.windows.clear();
  for (const m of ipcOn.values()) m.delete(id);
  for (const m of ipcHandle.values()) m.delete(id);
  for (const h of [...a.timers]) { try { (h.__clear || clearTimeout)(h); left.timers += 1; } catch { /* gone */ } }
  a.timers.clear();
  for (const cp of [...a.procs]) { try { if (cp.exitCode === null && !cp.killed) { cp.kill(); left.processes += 1; } } catch { /* gone */ } }
  a.procs.clear();
  for (const [ev, fn] of a.appOn) { electron.app.removeListener(ev, fn); left.listeners += 1; }
  a.appOn = [];
  for (const [ev, fn] of a.screenOn) { try { electron.screen.removeListener(ev, fn); left.listeners += 1; } catch { /* gone */ } }
  a.screenOn = [];
  a.left = left;
  return true;
}

function state(id) {
  const a = addons.get(id);
  return a ? { running: a.running, windows: [...a.windows].filter((w) => !w.isDestroyed()).length, version: a.version, tray: a.tray ? a.tray.tip || null : null,
    timers: a.timers.size, processes: a.procs.size, left: a.left } : { running: false, windows: 0, timers: 0, processes: 0, left: null };
}

function stopAll() { for (const id of addons.keys()) stop(id); }

// ---- the layers (user 2026-11-30, a bug the user saw 2026-12-01: 망호 스캐너's notice under the host's settings):
// every add-on's dialogs > every add-on's toasts > the widgets, ordered by the host in one place (main.js restack) - not
// by each add-on's own 2 s raise against the host's. What a window is, from how the add-on made it (the overlays' own
// rules: the overlay, its tooltip, the drag guide and the menus are focusable: false; the dialogs - notice, update,
// 앱 로그, the cards - are not): toast = shared/toast.html; menu = shared/menu.html or the menu's click catcher; any
// other focusable: false = overlay; the rest = dialog.
let onLayers = null;               // the host's restack, (set by setLayers)
let hostLogin = null;              // () -> the host starts with Windows? (set by setHostLogin)
function setHostLogin(fn) { hostLogin = fn; }
let stacking = false;              // the host is moving windows itself: not a new trigger
function tellLayers() { if (onLayers) onLayers(); }
function kindOf(w) {
  const o = w.__addonOpts || {};
  let url = '';
  try { url = w.webContents.getURL(); } catch { /* not loaded */ }
  if (/[\\/]toast\.html([?#]|$)/i.test(url)) return 'toast';
  if (/[\\/]menu\.html([?#]|$)/i.test(url) || o.title === 'menu catcher') return 'menu';
  // the drag catcher (shared/dock.js, a ☰ / 폭 · 높이 drag): just under the widgets - its overlay stays above it (user
  // 2026-12-01: taken for a dialog, it went over every add-on's overlay while a bar was dragged)
  if (o.title === 'drag catcher') return 'catcher';
  if (o.focusable === false) return 'overlay';
  return 'dialog';
}
// -> { overlay, toast, dialog, menu }: each running add-on's shown windows, oldest first (a catcher before its menu)
function layers() {
  const out = { overlay: [], toast: [], dialog: [], menu: [], catcher: [] };
  for (const a of addons.values()) {
    if (!a.running) continue;
    for (const w of a.windows) if (!w.isDestroyed() && w.isVisible()) out[kindOf(w)].push(w);
  }
  return out;
}
// the host's: fn() called when an add-on shows or raises a window; quietly(fn) moves windows without calling it again
function setLayers(fn) { onLayers = fn; }
function quietly(fn) { stacking = true; try { fn(); } finally { stacking = false; } }

// ---- the widgets' own order (user 2026-12-01: "상호작용 시 맨 위로 올라옴, 평소에는 각 위젯 간 depth 관계 유지"): the
// host keeps one stack of the widgets (its ☰, each add-on's overlays); an add-on does not raise its own widgets any
// more (moveTop above), the host raises them in its order; a click, a drag or a menu on an add-on's window brings
// that add-on's widgets to the front (onInteract).
let hostOrdersWidgets = false;
let raiseSeq = 0;
let onInteract = null;
function interact(a) { if (a.running && onInteract) onInteract(a.id); }
// the host's: true = it orders the widgets; fn(id) = an add-on's window was used
function orderWidgets(on, fn) { hostOrdersWidgets = !!on; onInteract = fn || null; }
// -> an add-on's shown topmost widgets in its own order (what it last raised goes last; never raised = first)
function widgetsOf(id) {
  const a = addons.get(id);
  if (!a || !a.running) return [];
  return [...a.windows].filter((w) => !w.isDestroyed() && w.isVisible() && kindOf(w) === 'overlay' && w.isAlwaysOnTop())
    .sort((p, q) => (p.__raisedSeq || 0) - (q.__raisedSeq || 0));
}

// ---- its own 종료: off, and the host told (it saves enabled: false - not back on at the next host start)
let onQuit = null;
function setOnQuit(fn) { onQuit = fn; }
function quitAddon(a) {
  if (!a.running) return;
  stop(a.id);
  if (onQuit) onQuit(a.id);
}

// 애드온 부팅 (user 2026-12-05, services/startqueue.js): -> resolves when the add-on is ready - it has a window and none
// of its windows is still loading its page, and no new window came for QUIET ms - or it stopped, or ms is up
const QUIET = 400;
function whenReady(id, ms = 8000) {
  const t0 = Date.now();
  return new Promise((resolve) => {
    const tick = () => {
      const a = addons.get(id);
      if (!a || !a.running) return resolve({ ready: false, why: 'stopped' });
      const wins = [...a.windows].filter((w) => !w.isDestroyed());
      const loading = wins.some((w) => { try { return w.webContents.isLoading(); } catch { return false; } });
      if (wins.length && !loading && Date.now() - (a.lastWindowAt || 0) >= QUIET) return resolve({ ready: true, ms: Date.now() - t0 });
      if (Date.now() - t0 >= ms) return resolve({ ready: false, why: 'timeout' });
      setTimeout(tick, 100);
    };
    tick();
  });
}

// the services/index.js runtime interface
function create({ dirOf, dataOf }) {
  return {
    async start(entry, { onStep } = {}) {
      if (onStep) onStep({ step: 'load', n: 1, of: 2, text: `${entry.main} 불러오는 중` });
      const r = start({ id: entry.id, dir: dirOf(entry.id), data: dataOf(entry.id), main: entry.main });
      if (onStep && r.ok) onStep({ step: 'windows', n: 2, of: 2, text: '오버레이 창' });
      return r;
    },
    async stop(id) { const ok = stop(id); return { ok, left: ok ? state(id).left : null }; },
    state, stopAll, layers, setLayers, quietly, kindOf, orderWidgets, widgetsOf, setOnQuit, fromAddon, setHostLogin, setGameBroker, setGameWinHub, whenReady,
  };
}

// -> is a running add-on's code on the current stack? (the host's fetch: an add-on's own updater answered "nothing")
function fromAddon() { return !!caller(); }

module.exports = { create, start, stop, state, stopAll, layers, setLayers, quietly, kindOf, orderWidgets, widgetsOf, setOnQuit, fromAddon, setHostLogin, setGameBroker, setGameWinHub, whenReady, _addons: addons };
