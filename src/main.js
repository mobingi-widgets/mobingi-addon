// mobingi-addon - the hub (docs/DESIGN.md). On screen it is one very small widget, a settings button
// (user 2026-11-30); everything else is in its settings window: the add-on list, install · update · remove, on / off.
// An add-on's own screens are its own overlay windows; its notice and consent its own (it shows them as it always did).
// The work behind the buttons goes through three services (services/index.js) - the real ones by default (user
// 2026-12-01): the signed feed, signed release zips, the add-on's main.js in this process. The stand-ins (nothing
// downloaded, started or removed - "시연") only with MOBINGI_ADDON_IMPL=stub.
// Kept apart from the separately installed overlays: its own app name, so its own settings folder and
// single-instance lock; for the add-ons APPDATA points into its own data (their settings - an add-on starts with data of
// its own, not the standalone app's: user 2026-12-01, move it with the app's 내보내기 / 가져오기); an add-on is not switched
// on while its standalone app runs; no runs/, no paid connector calls; no login item.
'use strict';

const { app, BrowserWindow, ipcMain, screen, dialog } = require('electron');
const fs = require('fs');
const path = require('path');
const os = require('os');

const catalog = require('./catalog');
const servicesLib = require('./services');
const updater = require('./shared/updater');
const consent = require('./shared/consent');
const applogLib = require('./shared/applog');
const applogUiLib = require('./shared/applog-ui');
const placeLib = require('./shared/place');

const ROOT = path.join(__dirname, '..');
const HOST_VERSION = require(path.join(ROOT, 'package.json')).version;
// 개발 모드 (user 2026-12-01: the workspace's apps tried at once, without a beta release): MOBINGI_ADDON_DEV=1 on an
// unpackaged run (the workspace's "모빙기 애드온 개발.bat") - never in an installed build. Its own name, data folder
// (%APPDATA%\mobingi-addon-dev), single-instance lock and docking name: nothing shared with the installed host; the
// workspace's app folders linked as add-ons (services/dev-link.js); "개발" on the ☰ menu's title line.
const DEV_MODE = process.env.MOBINGI_ADDON_DEV === '1' && !app.isPackaged;
app.setName(DEV_MODE ? 'mobingi-addon-dev' : 'mobingi-addon');
// Chromium's native window occlusion: a window it takes for covered stops drawing - under a full-screen window that
// takes the mouse (a menu's click catcher, the drag catcher of a 폭 · 높이 bar or a ☰ drag) the add-ons' overlays
// "vanished" (user 2026-12-01, every add-on: "사이즈 그립을 선택하여 크기가 조절될 때 갑자기 사라지는 현상"). The
// overlays turn it off themselves (their main.js) - but inside this host theirs comes after the start, too late: the
// switch is read once, here, before the app is ready. Off, always, as in each overlay.
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
if (process.env.MOBINGI_ADDON_APPDATA) app.setPath('appData', process.env.MOBINGI_ADDON_APPDATA);
const DATA = process.env.MOBINGI_ADDON_DATA || path.join(app.getPath('appData'), DEV_MODE ? 'mobingi-addon-dev' : 'mobingi-addon');
app.setPath('userData', path.join(DATA, 'host'));
const FEED = process.env.MOBINGI_ADDON_FEED || path.join(ROOT, 'feeds', 'apps.local.json');
const CFG = path.join(DATA, 'host.json');
const ASSETS = path.join(ROOT, 'assets');
const NAME = '모빙기 애드온';
const NOTICE_TITLE = `${NAME} — 이용 안내`;
// A developer's copy (a git checkout or worktree - a .git here): no updates at all, nothing written to the settings
// it shares with an installed copy (update-ui.js) - the update line says "개발 버전입니다" (user 2026-12-01).
const DEV = fs.existsSync(path.join(ROOT, '.git'));

// the add-ons' APPDATA: theirs, not the installed overlays' (settings, the docking registry, locks)
const ADDON_APPDATA = path.join(DATA, 'appdata');
fs.mkdirSync(ADDON_APPDATA, { recursive: true });
// (the standalone apps' settings folders and the agent endpoints are under the real one) - not the add-ons' folder a host
// restarted by its own updater inherits (services/appdata.js)
const REAL_APPDATA = require('./services/appdata').realAppData({
  env: process.env.APPDATA, addonAppData: ADDON_APPDATA, dataDir: DATA, known: app.getPath('appData'),
});
process.env.APPDATA = ADDON_APPDATA;
// another host's game broker door (an updater-restarted host inherits the old one's env): never ours, never passed on
require('./services/gamebroker').scrubEnv();

// an add-on's own updater stays quiet: for the add-ons the release hosts answer "nothing there" (the host updates them
// from the list - DESIGN §6-6). Only a call from an add-on's code (runtime: by the stack, as for its timers): this
// host's own updater (1.0.0) and its list / zip downloads (services: net.js) reach GitHub.
const UPDATE_HOSTS = /(^|\.)(github\.com|githubusercontent\.com)$/i;
const realFetch = globalThis.fetch;
globalThis.fetch = (url, opts) => {
  let host = '';
  try { host = new URL(String(url && url.url ? url.url : url)).hostname; } catch { /* not a URL */ }
  if (UPDATE_HOSTS.test(host) && services.runtime.fromAddon && services.runtime.fromAddon()) {
    return Promise.resolve(new Response('', { status: 404, statusText: 'an add-on is updated by the host' }));
  }
  return realFetch(url, opts);
};

// (beta: the host's 베타 받기 - the add-ons' pre-releases too, user 2026-12-01)
const services = servicesLib.create({ dataDir: DATA, feedFile: FEED, ...(DEV_MODE ? { impl: 'dev' } : {}), delay: Number(process.env.MOBINGI_ADDON_DELAY || 350), fetch: realFetch,
  beta: () => cfg.beta === true });
const standalone = require('./services/standalone').create({ appData: REAL_APPDATA });
const confirmUi = require('./confirm-ui').create({
  zoom: () => uiZoom(), near: () => settingsAnchor() || gameAnchor(), title: 'mobingi-addon',      // (an ask without its own: from the settings window)
  onClose: () => { if (settings && !settings.isDestroyed()) settings.focus(); },
});
// the list read again (the real feed; the stand-in reads its file every time); refreshing: the settings window's ↻ turns
let listBeta = null;              // 베타 받기 as the add-on list was last read with (null: not read yet)
let refreshing = false;
async function refreshList() {
  if (!services.source.refresh || refreshing) return;
  listBeta = cfg.beta === true;
  refreshing = true;
  tell();
  try {
    const r = await services.source.refresh();
    if (r && r.ok === false) logLine('warn', '애드온 목록', '목록을 읽지 못했습니다', r.why || '');
  } finally {
    refreshing = false;
    tell();
  }
}
let cfg = {};
try { cfg = JSON.parse(fs.readFileSync(CFG, 'utf8')); } catch { /* first run */ }
const saveCfg = (p) => { cfg = { ...cfg, ...p }; fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(CFG, JSON.stringify(cfg, null, 1)); };

// 커넥터 위치 (user 2026-12-06, services/clipath.js): the host keeps one MabinogiMobile_CLI.exe path for every add-on
// (cfg.cliPath) and hands it on - globalThis.__mobingiHost.cli + env MOBINGI_HOST_CLI; never runs it itself
const cliPathLib = require('./services/clipath');
const cliPath = cliPathLib.create({
  get: () => cfg.cliPath, save: (file) => saveCfg({ cliPath: file }), open: () => cliCard.open(),
  log: (level, msg, detail) => logLine(level, '커넥터', msg, detail),
});
cliPath.install();
// the 커넥터 위치 card (user 2026-12-07, shared/clicard.js): the host ☰'s 커넥터 위치 지정… and every add-on's (cli.pick())
// open this one card - the host's path is the one setting; 자동 감지 looks with shared/findcli.js (finds, never runs)
const cliCard = require('./shared/clicard').create({
  get: () => cfg.cliPath || null, set: (file) => cliPath.set(file, '화면'),
  near: () => gameAnchor(), zoom: () => uiZoom(), title: NAME,
});

// 애드온 부팅 (user 2026-12-05, services/startqueue.js): every add-on start goes through one queue - at most
// cfg.bootParallel at a time ('auto' = 최적), the next when one before it is ready or BOOT_READY_MS is up. All starts
// (the host's own start, a restart after an update, 켜기, addon.update all) call services.runtime.start: wrapped once
// here. MOBINGI_ADDON_BOOT_THREADS: a test's thread count.
const startQueueLib = require('./services/startqueue');
const BOOT_READY_MS = Number(process.env.MOBINGI_ADDON_BOOT_READY_MS || 8000);
const bootThreads = () => Number(process.env.MOBINGI_ADDON_BOOT_THREADS) || os.cpus().length;
const bootQueue = startQueueLib.create({
  parallel: () => cfg.bootParallel,
  threads: bootThreads(),
  ready: (id, ms) => (services.runtime.whenReady ? services.runtime.whenReady(id, ms) : null),
  timeoutMs: BOOT_READY_MS,
  log: (level, id, msg) => logLine(level, id, msg),
});
const setBootParallel = (v) => saveCfg({ bootParallel: v === 'auto' ? 'auto' : Math.min(startQueueLib.maxOf(bootThreads()), Math.max(1, Math.floor(Number(v)) || 1)) });
const bootInfo = () => ({ parallel: cfg.bootParallel === undefined ? 'auto' : cfg.bootParallel, limit: bootQueue.limit(), optimal: startQueueLib.optimal(bootThreads()),
  max: startQueueLib.maxOf(bootThreads()), threads: bootThreads(), readyMs: BOOT_READY_MS, queue: bootQueue.stats() });
{
  const rawStart = services.runtime.start.bind(services.runtime);
  services.runtime.start = (entry, o) => bootQueue.run(entry.id, () => rawStart(entry, o));
}

// 부팅 시 자동 실행 (user 2026-12-01; shared/autostart.js, the overlays' rules): only an installed (built) host writes the
// login item - a source copy (this repository, the live worktree) never does: the switch is greyed, "개발 버전이라 등록 안
// 함". At login the host starts and the add-ons that were on come on with it. Tests: MOBINGI_ADDON_LOGIN_FILE = a stand-in
// login store (a JSON file - never the registry); only with it, MOBINGI_ADDON_PRETEND_INSTALLED=1 lets a test be "installed".
const autostartLib = require('./shared/autostart');
const LOGIN_FILE = process.env.MOBINGI_ADDON_LOGIN_FILE || null;
function loginStore() {
  if (!LOGIN_FILE) return { get: (o) => app.getLoginItemSettings(o), set: (o) => app.setLoginItemSettings(o) };
  const read = () => { try { return JSON.parse(fs.readFileSync(LOGIN_FILE, 'utf8')); } catch { return { launchItems: [] }; } };
  return {
    get: () => read(),
    set: (o) => {
      const s = read();
      s.launchItems = (s.launchItems || []).filter((x) => x.name !== o.name);
      if (o.openAtLogin) s.launchItems.push({ name: o.name, path: o.path, args: autostartLib.plainArgs(o.args), enabled: o.enabled !== false });
      fs.writeFileSync(LOGIN_FILE, JSON.stringify(s));
    },
  };
}
let autostartFail = null;

// ------------------------------------------------------------------- updates (1.0.0, user 2026-12-01)
// From the GitHub releases of mobingi-widgets/mobingi-addon (the repository's name is fixed): the overlays' own
// update-ui.js on updater.js (signed, strictly newer only) - the bubble under the ☰, the update window, 베타 받기, a
// changed notice asked before installing. Nothing is installed or restarted unless the user presses 업데이트; the new
// version starts again with the add-ons that were on (installed.json - nothing is switched off for an update).
// ------------------------------------------------------------------- 앱 로그 (1.0.0, user 2026-12-01)
// The overlays' shared app log: <userData>/logs (%APPDATA%\mobingi-addon\host\logs), a file a day, 30 days, the Windows
// user name hidden. What went wrong (and what happened): add-on install / on / update / remove failures, the list not
// read, the updates' results. 설정 창 → 앱 로그 보기.
let applog = null;
let logUi = null;
function appLog() {
  if (!applog) applog = applogLib.create({ dir: path.join(app.getPath('userData'), 'logs'), app: 'mobingi-addon', version: app.getVersion(), dev: DEV });
  return applog;
}
function logLine(level, src, msg, detail) {
  try { return appLog().log(level, src, msg, detail); } catch { return null; }
}
function logCard(id) {
  if (!logUi) logUi = applogUiLib.create({ log: appLog(), title: NAME, zoom: () => uiZoom(), near: () => fromAnchor(logFrom) });
  logUi.open(id);
}

let uui = null;
function makeUpdateUi() {
  return require('./shared/update-ui').create({
    dir: ASSETS, repo: 'mobingi-addon', app: 'mobingi-addon', version: app.getVersion(), title: NAME,
    userData: app.getPath('userData'), dev: () => DEV,
    canInstall: () => app.isPackaged && !DEV,
    stageRoot: () => path.join(process.resourcesPath, '.update'),
    previousDir: () => path.join(process.resourcesPath, '.update', 'previous'),
    installOpts: () => ({ appDir: path.join(process.resourcesPath, 'app'), keep: [], launch: process.execPath, launchCwd: path.dirname(process.execPath), launchArgs: '' }),
    cfg: () => cfg, saveCfg, near: () => fromAnchor(updFrom),
    page: (m) => {
      if (m.type === 'update-toast') logLine(m.level === 'warn' ? 'warn' : 'info', '업데이트', m.text);
      toWidget(m);
      // 베타 받기 switched: the add-on list read again with or without the pre-releases
      if (listBeta !== null && (cfg.beta === true) !== listBeta) refreshList();
      tell();
    },
    quit: () => { services.runtime.stopAll(); app.quit(); },
    zoom: () => uiZoom(),
  });
}
const autostart = autostartLib.create({
  name: 'mobingi-addon',
  installed: () => app.isPackaged || (!!LOGIN_FILE && process.env.MOBINGI_ADDON_PRETEND_INSTALLED === '1'),
  exe: () => process.execPath, want: () => cfg.autostart === true, save: (on) => saveCfg({ autostart: on }),
  onFail: (_kind, text) => { autostartFail = text; },
  login: loginStore(),
});

let widget = null;
let settings = null;
const jobs = new Map();         // id -> { cmd, step, n, of, text } while something runs on that add-on
const results = new Map();      // id -> { cmd, ok, why, at } - the last one, shown on its row

function entries() { return services.source.list({ host: HOST_VERSION }); }

// 얼리 액세스 (user 2026-12-01: "이미 설치한 경우 목록에 남깁니다. 설치하지 않은 얼리 액세스 앱들은 목록에서 숨겨집니다"):
// with ☰ 얼리 액세스 앱 체험하기 off, an early app not installed is left out; an installed one stays with its badge
function list() {
  const c = entries();
  const inst = services.installer.installed();
  return {
    early: cfg.early === true,
    host: HOST_VERSION, impl: services.impl, error: c.error || null, updated: c.updated, refreshing,
    autostart: autostart.button(), autostartFail,
    update: uui ? uui.menuItems()[0] : null,
    queue: updQueue.items().map((x) => ({ id: x.id, state: x.state, position: x.position })),      // 업데이트 대기열
    apps: c.apps.filter((a) => catalog.shown(a, inst, cfg.early === true)).map((a) => {
      const i = inst[a.id] || null;
      const st = services.runtime.state(a.id);
      return {
        id: a.id, name: a.name, summary: a.summary, version: a.version, beta: !!a.beta,      // (beta: a pre-release, 베타 받기)
        early: !!a.early,                                                                    // (early: 얼리 액세스 badge)
        link: !!(i && i.link), dev: !!a.dev,                                                 // (개발 모드: linked to its working tree)
        minHost: a.min_host, main: a.main,
        permissions: (a.permissions || []).map((p) => ({ id: p, label: catalog.PERMISSIONS[p] })), hosts: a.hosts || [],
        ok: a.ok, why: a.why, installed: i ? i.version : null, enabled: !!(i && i.enabled),
        update: !!(i && catalog.compare(a.version, i.version) > 0), running: st.running,
        job: jobs.get(a.id) || null, result: results.get(a.id) || null,
        // data left by a removed add-on (removed without ticking "데이터도 지우기"): its size, for 데이터 지우기
        leftover: !i ? leftoverOf(a.id) : null,
        icon: iconFor(a, i),
      };
    }),
  };
}

const tell = () => {
  if (settings && !settings.isDestroyed()) settings.webContents.send('host-changed');
  toWidget(widgetState());
};

// tell() at most every 200 ms while one step reports progress (a download's percent came hundreds of times a second -
// each one redrew the whole settings window, and a click on another add-on's ⚙ could fall between two redraws: user
// 2026-12-05 "A 업데이트 중에 B 업데이트를 누를 수 없었음"); a new step is told at once
let tellTimer = null;
let lastTell = 0;
function tellSoon() {
  const wait = 200 - (Date.now() - lastTell);
  if (wait <= 0) { lastTell = Date.now(); tell(); return; }
  if (!tellTimer) tellTimer = setTimeout(() => { tellTimer = null; lastTell = Date.now(); tell(); }, wait);
}
const stepTeller = () => {
  let last = null;
  return (s) => { if (s && s.step === last) tellSoon(); else { last = s && s.step; lastTell = Date.now(); tell(); } };
};

const CMD_WORDS = { install: '설치', update: '업데이트', remove: '삭제', on: '켜기', off: '끄기', purge: '데이터 지우기' };
// a job's end: the app log, its row's result. A cancelled one (a confirm card closed, taken out of the update queue)
// leaves the row's last result as it was; the queue's says so in the log.
function finish(id, cmd, r) {
  const at = new Date().toISOString();
  if (r.cancelled) {
    if (cmd === 'update') logLine('info', id, '업데이트 취소', r.why || '');
    tell();
    return;
  }
  const done = { cmd, ok: !!r.ok, why: r.why || null, note: r.note || null, at };
  logLine(r.ok ? 'info' : 'warn', id, `${CMD_WORDS[cmd] || cmd} ${r.ok ? '끝' : '안 됨'}`, r.ok ? (r.note || '') : (r.why || ''));
  // then: what came after it and failed (설치 후 켜기 not switched on) - its row says that one, as if pressed on its own
  if (r.then) logLine('warn', id, '켜기 안 됨', r.then.why || '');
  results.set(id, r.then ? { ...r.then, note: null, at } : done);
  tell();
}

// one job per add-on at a time; its steps go to the settings window as they come, then its result
async function job(id, cmd, fn) {
  if (jobs.has(id)) return { ok: false, why: jobs.get(id).queued ? '업데이트 대기 중 — 대기열에서 뺀 뒤에' : '이 애드온은 다른 작업 중' };
  jobs.set(id, { cmd, step: null, n: 0, of: 0, text: '시작' });
  tell();
  const told = stepTeller();
  const onStep = (s) => { jobs.set(id, { cmd, ...s }); told(s); };
  let r;
  try { r = await fn(onStep); } catch (e) { r = { ok: false, why: e.message }; }
  jobs.delete(id);
  finish(id, cmd, r);
  return r;
}

// 업데이트 대기열 (user 2026-12-05, services/updatequeue.js): every add-on update - ⚙ → 업데이트, 모두 업데이트, the
// agent's addon.update - goes into one queue, done one at a time in 5 steps: 받기 · 확인 · 풀기 with the add-on still
// running (anything failing there changes nothing - it stays on: B1), then 바꿔 끼우기 (off, the new version registered)
// and 시작 차례 기다림 (on again through the start queue: B3). An add-on waiting shows "대기 n" on its row; its ⚙ has
// 업데이트 대기열에서 빼기. The host's own update waits until the queue is empty (updater.handOver, below).
const UPD_OF = 5;
const UPD_STEPS = ['download', 'verify', 'unpack', 'swap', 'start'];
const updSteps = [];
let queueJobs = new Set();          // ids whose jobs entry the queue keeps
const updQueue = require('./services/updatequeue').create({
  run: (id, o) => performUpdate(id, o),
  onChange: () => {
    const now = new Set();
    for (const it of updQueue.items()) {
      now.add(it.id);
      if (it.state === 'running') jobs.set(it.id, { cmd: 'update', ...(it.step || { step: 'download', n: 1, of: UPD_OF, text: '받는 중' }) });
      else jobs.set(it.id, { cmd: 'update', step: 'queued', n: 0, of: UPD_OF, text: `대기 ${it.position}번째`, queued: it.position });
    }
    for (const id of queueJobs) if (!now.has(id) && jobs.get(id) && jobs.get(id).cmd === 'update') jobs.delete(id);
    queueJobs = now;
    tellSoon();
  },
  log: (level, id, msg) => logLine(level, id, msg),
});

// the new version's 이용 안내 newer than the one agreed in that add-on's settings: a person has to agree before it runs
function noticeNeedsUser(id) {
  try {
    const html = fs.readFileSync(path.join(services.installer.dirOf(id), 'src', 'notice.html'), 'utf8');
    const v = Number((html.match(/<meta\s+name="notice-version"\s+content="(\d+)"/) || [0, 0])[1]);
    let agreed = 0;
    try { agreed = Number(JSON.parse(fs.readFileSync(path.join(dataOf(id), 'overlay.json'), 'utf8')).notice) || 0; } catch { /* none yet */ }
    return v > agreed;
  } catch { return false; }
}

async function performUpdate(id, { onStep, cancelled }) {
  const entry = entries().apps.find((a) => a.id === id);
  if (!entry) return { ok: false, why: '목록에 없는 애드온' };
  if (!entry.ok) return { ok: false, why: entry.why };
  const { installer, runtime } = services;
  if (!installer.installed()[id]) return { ok: false, why: '설치되어 있지 않음' };
  const step = (n, text) => {
    onStep({ step: UPD_STEPS[n - 1], n, of: UPD_OF, text });
    const line = `${id} ${n}/${UPD_OF} ${text}`;                                          // (a short history - tests)
    if (!/%/.test(text) && updSteps[updSteps.length - 1] !== line) updSteps.push(line);
    if (updSteps.length > 100) updSteps.shift();
  };
  const was = runtime.state(id).running;
  let r;
  if (!installer.prepare) {
    // (an installer without the two steps - the stub, a local copy, 개발 모드's link: off around the whole install)
    step(4, '바꿔 끼우는 중');
    if (was) await runtime.stop(id);
    r = await installer.install(entry, {});
  } else {
    step(1, '받는 중');
    const p = await installer.prepare(entry, {
      cancelled,
      onStep: (s) => {
        if (s.step === 'download') {
          const m = /(\d+)%/.exec(s.text || '');
          step(1, m ? `받는 중 ${m[1]}%` : '받는 중');
        } else if (s.step === 'verify') step(2, '크기 · sha256 · 서명 확인');
        else if (s.step === 'unpack') step(3, '푸는 중');
      },
    });
    if (!p.ok) return p;                               // nothing changed: the add-on runs on as it was (B1)
    if (cancelled()) {
      try { fs.rmSync(p.staged.tmp, { recursive: true, force: true }); } catch { /* next time */ }
      return { ok: false, cancelled: true, why: '대기열에서 뺌' };
    }
    step(4, '바꿔 끼우는 중');
    if (was) await runtime.stop(id);
    r = installer.commit(p.staged, {});
  }
  if (was) {
    // on again - the new version, or (the swap failed) the one before (B1)
    step(5, '시작 차례 기다림');
    const s = await runtime.start(entry, {});
    if (r.ok && s && s.ok === false) r = { ...r, ok: false, why: `새 판을 켜지 못함 — ${s.why || ''}` };
  }
  if (r.ok && noticeNeedsUser(id)) r = { ...r, needsUser: true, note: '새 이용 안내 — 사람이 동의해야 켜짐' };
  return r;
}

// -> { added, position, done } - into the queue (by: who asked - 화면, 모두 업데이트, an agent's name)
function queueUpdate(id, by) {
  const q = updQueue.add(id, by);
  if (q.added) q.done.then((r) => finish(id, 'update', r));
  return q;
}
// The host's own update waits for the add-ons' (user 2026-12-05 B4): its download and checks run as they do, then
// right before handing over to the swap script (which ends this app within 30 s of starting) it waits until the update
// queue is empty - "애드온 업데이트 뒤 다시 시작". Wrapped here, in the host only: update-ui.js and updater.js are the
// overlays' byte-identical shared copies (update-ui calls updater.handOver on this same module object).
{
  const realHandOver = updater.handOver;
  updater.handOver = async (...args) => {
    if (updQueue.busy()) {
      logLine('info', '업데이트', '애드온 업데이트 뒤 다시 시작');
      toWidget({ type: 'update-toast', level: 'info', sec: 8, text: '애드온 업데이트 뒤 다시 시작' });
      await updQueue.idle();
    }
    return realHandOver(...args);
  };
}
// 모두 업데이트 (B2: the list read again first) -> the ids queued
async function updateAll(by) {
  await refreshList();
  const ids = list().apps.filter((a) => a.installed && a.update && a.ok && updQueue.position(a.id) === null).map((a) => a.id);
  for (const id of ids) queueUpdate(id, by);
  return ids;
}

// an add-on's own data (its settings, records): <data>/addon-data/<id> - kept when it is removed unless asked
const dataOf = (id) => path.join(DATA, 'addon-data', id);
function sizeOf(p) {
  let n = 0;
  try {
    for (const e of fs.readdirSync(p, { withFileTypes: true })) n += e.isDirectory() ? sizeOf(path.join(p, e.name)) : fs.statSync(path.join(p, e.name)).size;
  } catch { /* gone */ }
  return n;
}
// -> bytes left by a removed add-on, or null (none)
function leftoverOf(id) { return fs.existsSync(dataOf(id)) ? sizeOf(dataOf(id)) : null; }

// a row's icon (user 2026-12-01 - the icons live in each add-on's own repository): installed -> its own assets/icon.png
// in its folder (nothing fetched); else the one in its signed latest.json (the list, source-feed.js); none -> null
// (settings.js draws the name's first letter on the same tile). The installed file is read once per change of it.
const iconCache = new Map();          // file -> { mtime, data }
function iconFor(a, inst) {
  if (inst) {
    const f = path.join(services.installer.dirOf(a.id), 'assets', 'icon.png');
    try {
      const st = fs.statSync(f);
      const c = iconCache.get(f);
      if (c && c.mtime === st.mtimeMs) return c.data || a.icon || null;
      const data = require('./services/source-feed').pngData(fs.readFileSync(f));
      iconCache.set(f, { mtime: st.mtimeMs, data });
      if (data) return data;
    } catch { /* no icon in it */ }
  }
  return a.icon || null;
}

// its separately installed app running: not both (user 2026-12-01). Tests (a made-up game window only):
// MOBINGI_ADDON_FAKE_STANDALONE = the ids taken as running
const FAKE_STANDALONE = process.env.MOBINGI_ADDON_FAKE_GAME ? process.env.MOBINGI_ADDON_FAKE_STANDALONE : undefined;
async function soloRunning(id) {
  if (FAKE_STANDALONE !== undefined) return String(FAKE_STANDALONE).split(',').includes(id);
  return services.impl !== 'stub' && await standalone.running(id) === true;
}
const soloWhy = (entry) => `따로 설치된 ${entry.name}이(가) 실행 중 — 그쪽을 끄고 켜세요`;
// -> { ok, why?, note? } - switched on (켜기, 설치 후 켜기). Gone again at once (its own notice declined - it quits; the
// runtime's onQuit has switched it off): not marked on here
async function switchOn(entry, onStep) {
  if (await soloRunning(entry.id)) return { ok: false, why: soloWhy(entry) };
  const r = await services.runtime.start(entry, { onStep });
  if (!r.ok) return r;
  if (!services.runtime.state(entry.id).running) return { ...r, note: '애드온의 종료로 꺼짐 — 다시 쓰려면 켜기' };
  services.installer.setEnabled(entry.id, true);
  toFront(entry.id);
  return r;
}

// opts.run (설치 only): switched on after it (user 2026-12-01: the settings window's 설치 = 설치 후 켜기, ▾ 꺼 둔 채 설치 -
// for that one press, nothing remembered). Not on after all (its standalone app running, a failed start): it stays
// installed and off, why on its row as a 켜기's. An update keeps it as it was (on: back on, off: off).
async function act(cmd, id, opts = {}) {
  const entry = entries().apps.find((a) => a.id === id);
  if (!entry) return { ok: false, why: '목록에 없는 애드온' };
  const { installer, runtime } = services;
  // 업데이트: into the queue - the answer when it is done (opts.wait false: at once, its place in the queue)
  if (cmd === 'update') {
    if (!entry.ok) return { ok: false, why: entry.why };
    if (jobs.has(id) && updQueue.position(id) === null) return { ok: false, why: '이 애드온은 다른 작업 중' };
    const q = queueUpdate(id, opts.by || null);
    if (opts.wait === false) return { ok: true, queued: true, position: q.position, added: q.added };
    return q.done;
  }
  if (cmd === 'dequeue') {
    const r = updQueue.remove(id);
    return r ? { ok: true, [r]: true } : { ok: false, why: '업데이트 대기열에 없음' };
  }
  if (cmd === 'install') {
    if (!entry.ok) return { ok: false, why: entry.why };
    if (jobs.has(id) && jobs.get(id).queued) return { ok: false, why: '업데이트 대기 중 — 대기열에서 뺀 뒤에' };
    return job(id, cmd, async (onStep) => {
      const was = runtime.state(id).running;
      if (was) await runtime.stop(id);
      const r = await installer.install(entry, { onStep });
      if (r.ok && was) await runtime.start(entry, { onStep });
      if (r.ok && !was && cmd === 'install' && opts.run) {
        const s = await switchOn(entry, onStep);
        if (!s.ok) return { ...r, then: { cmd: 'on', ok: false, why: s.why || null } };
        if (s.note) return { ...r, note: s.note };
      }
      return r;
    });
  }
  // 데이터 지우기 (user 2026-12-01): a removed add-on's data left behind - asked first (the same card, 지우기 red);
  // an installed one's data goes with 삭제's tick instead
  if (cmd === 'purge') {
    if (services.installer.installed()[id]) return { ok: false, why: '설치된 애드온 — 삭제 카드의 체크로 지웁니다' };
    if (leftoverOf(id) === null) return { ok: false, why: '남은 데이터 없음' };
    // (opts.agent: the agent window's addon.purge - asked there with --yes, user 2026-12-02 D3)
    const a = opts.agent ? {} : await confirmUi.ask({ title: `${entry.name} 데이터 지우기`, body: '삭제한 뒤 남아 있던 이 애드온의 데이터(설정 · 기록)를 지웁니다. 되돌릴 수 없습니다.', yes: '지우기', danger: true });
    if (!a) return { ok: false, cancelled: true };
    return job(id, cmd, async () => {
      fs.rmSync(dataOf(id), { recursive: true, force: true });
      try { fs.rmdirSync(path.dirname(dataOf(id))); } catch { /* another add-on's data is still there */ }
      return { ok: !fs.existsSync(dataOf(id)) };
    });
  }
  if (cmd === 'remove') {
    // asked first (user 2026-12-01: the confirm card; the add-on's own data kept unless ticked)
    const a = opts.agent ? { check: !!opts.purge } : await confirmUi.ask({ title: `${entry.name} 삭제`, body: '애드온 파일을 지웁니다. 다시 쓰려면 다시 설치합니다.', yes: '삭제', danger: true,
      check: { label: '이 애드온의 데이터(설정 · 기록)도 지우기', checked: false } });
    if (!a) return { ok: false, cancelled: true };
    return job(id, cmd, async (onStep) => { await runtime.stop(id); return installer.remove(id, { onStep, purge: a.check }); });
  }
  if (cmd === 'on') {
    return job(id, cmd, (onStep) => switchOn(entry, onStep));
  }
  if (cmd === 'reload') {
    // 개발 모드: a linked add-on's code read again from its working tree
    if (!(installer.installed()[id] || {}).link) return { ok: false, why: '연결 설치된 애드온만' };
    return job(id, cmd, async (onStep) => {
      const was = runtime.state(id).running;
      if (was) await runtime.stop(id);
      if (!was) return { ok: true, note: '꺼져 있음 — 켤 때 새 코드' };
      return runtime.start(entry, { onStep });
    });
  }
  if (cmd === 'off') {
    return job(id, cmd, async () => {
      installer.setEnabled(id, false);
      const r = await runtime.stop(id);
      const l = r.left;
      return { ...r, note: l ? `거둠: 창 ${l.windows} · 타이머 ${l.timers} · 프로세스 ${l.processes} · 리스너 ${l.listeners}` : null };
    });
  }
  return { ok: false, why: '모르는 명령' };
}

// ---------------------------------------------------------------- the agent window (user 2026-12-02)
// shared/agent.js: always on, 127.0.0.1 + a token; this host answers for itself and brokers its add-ons (each add-on's
// own commands registered from inside it; their update.* are the host's addon.check / addon.update). Everything the
// settings window does, an agent can (D3: install, remove, data too - what cannot be undone asks for --yes); the
// notices' consent stays with a person (a new add-on shows its own when it starts).
const agentLib = require('./shared/agent');
let agentCh = null;
let noticeNow = 0;
const AGENT_DIR = process.env.MOBINGI_AGENT_DIR
  || (process.env.MOBINGI_ADDON_DATA ? path.join(DATA, 'agent') : path.join(REAL_APPDATA || app.getPath('appData'), 'mobingi-agent'));
function agentAddon(a, inst) {
  const i = inst[a.id] || null;
  const st = services.runtime.state(a.id);
  const r = results.get(a.id);
  return {
    id: a.id, name: a.name, latest: a.version || null, installed: i ? i.version : null, enabled: !!(i && i.enabled), running: !!st.running,
    update: !!(i && a.version && catalog.compare(a.version, i.version) > 0), early: !!a.early, beta: !!a.beta,
    ...(a.ok === false ? { blocked: a.why || true } : {}), ...(jobs.get(a.id) ? { job: jobs.get(a.id).cmd } : {}),
    ...(r && !r.ok ? { last: `${r.cmd} 안 됨: ${r.why || ''}` } : {}),
  };
}
function agentAddons() {
  const inst = services.installer.installed();
  return entries().apps.map((a) => agentAddon(a, inst));
}
const knownId = (id) => {
  if (!entries().apps.some((a) => a.id === id)) throw agentLib.fail('bad_args', `목록에 없는 애드온: ${id} (addons로 확인)`);
  return id;
};
async function agentAct(cmd, id, opts = {}) {
  const r = await act(cmd, id, { ...opts, agent: true });
  if (!r || !r.ok) throw agentLib.fail(r && r.cancelled ? 'cancelled' : 'not_now', (r && r.why) || '안 됨');
  const now = agentAddons().find((a) => a.id === id);
  return { ok: true, ...(r.note ? { note: r.note } : {}), ...(r.then ? { then: `${r.then.cmd} 안 됨: ${r.then.why || ''}` } : {}), addon: now || { id, removed: true } };
}
const ID = { name: 'id', required: true, doc: '애드온 id (addons의 id)' };
const hostCommands = () => [
  { name: 'game.cache', kind: 'read', summary: '게임 조회 중개: 실제 실행 · 캐시 답 · 합침 · 새로 읽기 수, 명령별 · 애드온별, 아낀 비율',
    returns: 'enabled · since · entries · reads{total,run,cache,merged,fresh} · saved · actions · flushes · last · byCommand · byApp',
    handler: async () => gameBroker.stats() },
  { name: 'game.window', kind: 'read', summary: '게임 창 추적 하나로 모으기: 돌고 있나 · 받는 쪽(host · 애드온 id) · 시작 · 각자 추적으로 비킨 수',
    returns: 'running · pid · subscribers · started · subscribed · bypassed · bypassing · routed',
    handler: async () => gameWin.stats() },
  { name: 'addons', kind: 'read', summary: '애드온 목록: 설치 판 · 최신 판 · 켬/끔 · 실행 중 · 새 판 · 얼리 액세스',
    returns: 'id · name · latest · installed · enabled · running · update · early …', handler: async () => agentAddons() },
  { name: 'addon.check', kind: 'free', summary: '애드온 목록 · 새 판을 GitHub에서 다시 읽기(서명 확인)', args: [{ name: 'id', doc: '이 애드온만 보기(없으면 전부)' }],
    handler: async (a) => {
      await refreshList();
      const all = agentAddons();
      if (a.id && a.id !== 'all') { knownId(a.id); return all.filter((x) => x.id === a.id); }
      return all;
    } },
  { name: 'addon.update', kind: 'free', summary: '애드온 업데이트를 대기열에 넣기(차례로 받음 — 받는 동안 켜진 채, 바꿔 끼우는 몇 초만 꺼짐)',
    args: [{ name: 'id', required: true, doc: '애드온 id 또는 all(목록을 다시 읽고 새 판이 있는 것 전부)' },
      { name: 'wait', type: 'bool', doc: 'off면 넣기만 하고 자리 번호(기본 on: 끝날 때까지 기다려 결과)' }],
    notes: ['새 판의 이용 안내가 바뀌었으면 결과에 needs_user — 애드온이 켜질 때 화면의 동의 창에 사람이 동의해야 그 애드온의 창구가 열림',
      '이미 대기열에 있으면 그 자리 그대로(두 번 넣지 않음)', '호스트 자신의 업데이트는 대기열이 빈 뒤 다시 시작'],
    handler: async (a, ctx) => {
      const by = (ctx && ctx.by) || '에이전트';
      const wait = a.wait !== false;
      const needs = (r) => (r && r.needsUser ? { needs_user: true } : {});
      if (a.id !== 'all') {
        knownId(a.id);
        if (!wait) {
          const r = await act('update', a.id, { by, wait: false, agent: true });
          if (!r.ok) throw agentLib.fail('not_now', r.why || '안 됨');
          return { queued: true, position: r.position, already: !r.added, queue: updQueue.items() };
        }
        const r = await act('update', a.id, { by, agent: true });
        if (!r || !r.ok) throw agentLib.fail(r && r.cancelled ? 'cancelled' : 'not_now', (r && r.why) || '안 됨');
        return { ok: true, ...needs(r), ...(r.note ? { note: r.note } : {}), addon: agentAddons().find((x) => x.id === a.id) };
      }
      const ids = await updateAll(by);
      if (!wait) return { queued: ids, queue: updQueue.items() };
      // (each is in the queue now: add() of one already there gives its own done - nothing added twice)
      const dones = ids.map((id) => updQueue.add(id, by).done);
      const out = [];
      for (const [k, id] of ids.entries()) {
        const r = await dones[k];
        out.push({ id, ok: !!(r && r.ok), ...needs(r), ...(r && !r.ok ? { why: r.why || null, ...(r.cancelled ? { cancelled: true } : {}) } : {}) });
      }
      return { updated: out.filter((x) => x.ok).length, of: ids.length, results: out, addons: agentAddons() };
    } },
  { name: 'addon.queue', kind: 'read', summary: '업데이트 대기열: 지금 받는 것(단계 · %) · 기다리는 것 · 최근 결과',
    returns: 'items[{ id, state running|waiting, position, by, step }] · recent[{ id, ok, why, cancelled, at }]',
    handler: async () => ({ items: updQueue.items(), recent: updQueue.recent() }) },
  { name: 'addon.dequeue', kind: 'free', summary: '업데이트 대기열에서 빼기(받는 중이면 멈춤, 바꿔 끼우는 중이면 끝까지)', args: [ID],
    handler: async (a) => {
      knownId(a.id);
      const r = updQueue.remove(a.id);
      if (!r) throw agentLib.fail('not_now', '업데이트 대기열에 없음');
      return { [r]: true, queue: updQueue.items() };
    } },
  { name: 'addon.install', kind: 'free', summary: '애드온 설치(서명 · sha256 확인), 기본은 설치 후 켜기',
    args: [ID, { name: 'run', type: 'bool', doc: 'off면 꺼 둔 채 설치(기본 on)' }],
    notes: ['켜면 애드온이 처음 이용 안내를 띄움 — 동의는 사람만'],
    handler: async (a) => { knownId(a.id); return agentAct('install', a.id, { run: a.run !== false }); } },
  { name: 'addon.enable', kind: 'free', summary: '애드온 켜기', args: [ID], handler: async (a) => { knownId(a.id); return agentAct('on', a.id); } },
  { name: 'addon.disable', kind: 'free', summary: '애드온 끄기', args: [ID], handler: async (a) => { knownId(a.id); return agentAct('off', a.id); } },
  { name: 'addon.remove', kind: 'free', requiresConfirm: true, summary: '애드온 삭제(데이터는 남김, --purge on이면 데이터도)',
    args: [ID, { name: 'purge', type: 'bool', doc: 'on이면 그 애드온의 설정 · 기록도 지움' }],
    preview: async (a) => `${a.id} 애드온 파일 삭제${a.purge ? ' + 데이터(설정 · 기록)도 삭제 — 되돌릴 수 없음' : ' (데이터는 남김)'}`,
    handler: async (a) => { knownId(a.id); return agentAct('remove', a.id, { purge: !!a.purge }); } },
  { name: 'addon.purge', kind: 'free', requiresConfirm: true, summary: '삭제한 애드온의 남은 데이터 지우기', args: [ID],
    preview: async (a) => `${a.id}의 남은 데이터(${leftoverOf(a.id) === null ? '없음' : sizeText(leftoverOf(a.id))}) 삭제 — 되돌릴 수 없음`,
    handler: async (a) => { knownId(a.id); return agentAct('purge', a.id); } },
  { name: 'cli.path', kind: 'read', summary: '커넥터 위치: 호스트에 지정한 MabinogiMobile_CLI.exe 경로(애드온이 MOBINGI_CLI 다음으로 씀)',
    returns: 'path(없으면 null) · exists', handler: async () => ({ path: cliPath.path(), exists: !!(cliPath.path() && fs.existsSync(cliPath.path())) }) },
  { name: 'cli.set', kind: 'free', requiresConfirm: true, summary: '커넥터 위치 지정(켜진 애드온에 바로 반영) — none이면 지정 해제',
    args: [{ name: 'path', required: true, doc: 'MabinogiMobile_CLI.exe의 전체 경로, 또는 none' }],
    preview: async (a) => ({ from: cliPath.path(), to: String(a.path).trim().toLowerCase() === 'none' ? null : String(a.path) }),
    handler: async (a, ctx) => {
      const v = String(a.path).trim();
      if (v.toLowerCase() === 'none') { cliPath.set(null, ctx && ctx.by); return { path: null }; }
      if (!cliPathLib.isCliFile(v)) throw agentLib.fail('bad_args', `${cliPathLib.CLI_FILE} 경로가 아닙니다`);
      if (!fs.existsSync(v)) throw agentLib.fail('bad_args', '그 파일이 없습니다');
      cliPath.set(v, ctx && ctx.by);
      return { path: v, exists: true };
    } },
  { name: 'boot', kind: 'read', summary: '애드온 부팅: 동시에 시작하는 애드온 수(설정 · 실제 값 · 최적 · 고를 수 있는 범위), 큐 상태',
    returns: 'parallel(auto|n) · limit · optimal · max · threads · readyMs · queue', handler: async () => bootInfo() },
  { name: 'boot.set', kind: 'free', summary: '애드온 부팅: 동시에 시작하는 애드온 수 바꾸기(다음 시작부터)',
    args: [{ name: 'parallel', required: true, doc: 'auto(최적) 또는 1 ~ max(boot로 확인)' }],
    handler: async (a) => {
      const v = String(a.parallel).trim().toLowerCase();
      const max = startQueueLib.maxOf(bootThreads());
      if (v !== 'auto' && !(/^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= max)) throw agentLib.fail('bad_args', `auto 또는 1 ~ ${max}`);
      setBootParallel(v === 'auto' ? 'auto' : Number(v));
      return bootInfo();
    } },
];
function startAgent() {
  if (agentCh) return;
  agentCh = agentLib.create({
    app: 'mobingi-addon', name: NAME, version: app.getVersion(), dev: DEV || DEV_MODE, program: DEV_MODE ? 'mobingi-addon-dev' : 'mobingi-addon', dir: AGENT_DIR,
    log: (level, src, msg, detail) => logLine(level, src, msg, detail), applog: appLog(),
    consent: () => (cfg.notice || 0) >= noticeNow, updates: uui,
    show: () => { saveW({ show: 'always' }); updateVisibility(); }, hide: () => { saveW({ show: 'hidden' }); updateVisibility(); },
    broker: {
      addons: () => agentAddons().map((a) => ({ id: a.id, name: a.name, installed: a.installed, enabled: a.enabled, update: a.update })),
      running: (id) => services.runtime.state(id).running,
      canRegister: (id) => !!services.installer.installed()[id],
    },
    commands: hostCommands(),
  });
  agentCh.start();
}

function metrics() {
  const m = app.getAppMetrics();
  return { processes: m.length, mb: Math.round(m.reduce((s, p) => s + (p.memory ? p.memory.workingSetSize : 0), 0) / 1024),
    byType: m.reduce((o, p) => { o[p.type] = (o[p.type] || 0) + 1; return o; }, {}),
    mbByType: m.reduce((o, p) => { o[p.type] = (o[p.type] || 0) + Math.round((p.memory ? p.memory.workingSetSize : 0) / 1024); return o; }, {}),
    privateMb: Math.round(m.reduce((s, p) => s + (p.memory && p.memory.privateBytes ? p.memory.privateBytes : 0), 0) / 1024) };
}

// ---------------------------------------------------------------- the windows
function openSettings() {
  if (settings && !settings.isDestroyed()) { settings.show(); settings.focus(); return; }
  const z = uiZoom();
  // (the dialogs' rule: the middle of the game window, else of the primary monitor - place.js)
  const at = placeLib.center(560 * z, 700 * z, gameAnchor(), { pad: 20 });
  settings = new BrowserWindow({
    ...at,
    minWidth: Math.round(420 * z), minHeight: Math.round(420 * z), show: false, title: '확장 프로그램 — 모빙기 애드온', autoHideMenuBar: true,
    backgroundColor: '#16191f', webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true },
  });
  // the layers (user 2026-11-30, docs/DESIGN.md §1-1): the host's dialogs above the widgets - raise() puts it back up
  settings.setAlwaysOnTop(true, 'screen-saver');
  settings.loadFile(path.join(__dirname, 'settings.html'));
  settings.webContents.on('did-finish-load', () => settings.webContents.setZoomFactor(uiZoom()));
  settings.once('ready-to-show', () => { settings.show(); restack(); });
  settings.on('closed', () => { settings = null; });
}

// ---------------------------------------------------------------- the widget (user 2026-11-30: it is a widget like the
// overlays, so their rules - the shared copies as they are): the game window tracked (gamewin.ps1), hidden while there
// is no game (nogame.js - the tray brings it and the settings back), the ☰ on a round shadow, ☰ press-drag to move it
// (dock.js - snapped to the game window's edges, else where it is dropped; it does not push other overlays aside,
// user 2026-11-30) (no lock: user 2026-12-01 - it is the ☰ alone), click-through from the cursor (hitpoll.js).
const dockLib = require('./shared/dock');
const ctxLib = require('./shared/ctxmenu');
// the layers put right only where they are wrong (user 2026-12-01: the flicker - "diff 만 위계를 조절"): restackNow's
// moves are recorded, gamewin.ps1 "zorder" says the real order, only what is out of place moves (shared/zorder.js);
// every real move inside the runtime's quietly (an add-on window moved must not start another restack)
const zorder = require('./shared/zorder').create({
  ask: (id, hwnds) => { if (!tracker.proc || !tracker.proc.stdin || !tracker.proc.stdin.writable) return false; tracker.proc.stdin.write(`zorder ${id} ${hwnds.join(',')}\n`); return true; },
  wrap: (fn) => { const rt = services.runtime; if (rt.quietly) rt.quietly(fn); else fn(); },
});
const hitpoll = require('./shared/hitpoll');
const nogameLib = require('./shared/nogame');
const { spawn } = require('child_process');
const { Tray, nativeImage } = require('electron');

const REF_GAME_HEIGHT = 1080;
const FAKE_GAME = process.env.MOBINGI_ADDON_FAKE_GAME || '';   // tests: "x,y,w,h" - no tracker, no tray
const WDEFAULTS = { width: 132, align: 'right', dx: dockLib.GAP, fy: 0.12, valign: 'top', fyb: 0.9, scale: 100, show: 'always', opacity: 1 };
// 배율 % (user 2026-12-01: "모니터 해상도에 따라 … 확대하거나 축소해서 쓰시는 유저") - the scanner's 배율 (same range,
// steps, ☰ menu stepper): times the zoom that follows the game window's size for the ☰ and its menu; the host's other
// windows (확장 프로그램, the cards: confirm, update, notice, app log) take it alone. Docked, the ☰ keeps its edge (dock.js:
// m is DIP from the edge, the width grows away from it). No 글자 %: the ☰ has no reading text. Add-ons have their own.
const SCALE = { min: 70, max: 150, step: 10 };
const stepped = (v, r, def) => {
  const n = v == null || v === '' ? NaN : Math.round(Number(v) / r.step) * r.step;
  return Number.isFinite(n) ? Math.max(r.min, Math.min(r.max, n)) : def;
};
const W = () => { const c = { ...WDEFAULTS, ...(cfg.widget || {}) }; c.scale = stepped(c.scale, SCALE, 100); return c; };
const uiZoom = () => W().scale / 100;
const saveW = (p) => saveCfg({ widget: { ...(cfg.widget || {}), ...p } });

let game = { found: false };
let lastRect = null;
let zoom = 1;
let height = 40;                 // the ☰'s own (CSS px) - the window is placed by it
let extra = 0;                   // the bubbles' (CSS px): added away from the edge it hangs from, never moving the ☰
let appMode = false;            // no game and "창" chosen: a plain window where the user put it
let interactive = false;
let dock = null;
let ctx = null;                  // the ☰ menu (shared/ctxmenu.js)
let hits = null;
let noGame = null;
let tray = null;
const tracker = { proc: null };
// the left button and Esc during a drag of the ☰ (user 2026-12-01: a release over the game never reached it) - the
// host's own gamewin.ps1 reads them while asked; an add-on's own drags use its own tracker (its main.js, in this process)
// the game back in front after a drag (the catcher took the focus) - gamewin.ps1 "front"
const refocus = require('./shared/dragkeys').refocus({
  front: () => game && game.front === 'game',
  ask: () => { if (!tracker.proc || !tracker.proc.stdin || !tracker.proc.stdin.writable) return false; tracker.proc.stdin.write('front\n'); return true; },
});
const dragKeys = require('./shared/dragkeys').create({
  send: (on) => { if (tracker.proc && tracker.proc.stdin && tracker.proc.stdin.writable) tracker.proc.stdin.write(on ? 'keys on\n' : 'keys off\n'); },
});
let quitting = false;

const toWidget = (obj) => { if (widget && !widget.isDestroyed()) widget.webContents.send('feed', obj); };
function gameRectDip() {
  if (!game.found) return null;
  if (!game.minimized && game.rect && game.rect[2] > 0 && game.rect[3] > 0) lastRect = game.rect;
  if (!lastRect) return null;
  const [x, y, w, h] = lastRect;
  return screen.screenToDipRect(null, { x, y, width: w, height: h });
}
// Where the host's dialogs open (user 2026-12-01 - shared/place.js): the middle of the game window while it is there and
// not minimized (P1), else of the primary monitor (P2, never the game's last place); opened from the settings window: the
// middle of that window (P3). updFrom / logFrom: where the update window / app log was last asked from ('game' - the ☰,
// its menu, the tray - or 'settings'), kept while it is open (a height change does not move it to the other anchor).
const gameAnchor = () => placeLib.gameAnchor(game, (r) => screen.screenToDipRect(null, r));
const settingsAnchor = () => (settings && !settings.isDestroyed() && settings.isVisible() && !settings.isMinimized() ? settings.getBounds() : null);
let updFrom = 'game';
let logFrom = 'game';
const fromAnchor = (from) => (from === 'settings' && settingsAnchor()) || gameAnchor();
const isDragging = () => !!(dock && dock.active());
const hiddenNow = () => W().show === 'hidden' || !!(noGame && noGame.hidden());

function place() {
  if (!widget || widget.isDestroyed() || isDragging()) return;
  const c = W();
  const g = gameRectDip();
  const z = (g ? Math.max(0.75, Math.min(1.6, g.height / REF_GAME_HEIGHT)) : 1) * (c.scale / 100);
  if (Math.abs(z - zoom) > 0.01) { zoom = z; widget.webContents.setZoomFactor(zoom); }
  const w = Math.round(c.width * zoom);
  let { x, y } = { x: 0, y: 0 };
  let h = Math.max(24, Math.round(height * zoom));
  if (appMode) {
    const b = widget.getBounds();
    const a = screen.getDisplayMatching(b).workArea;
    const p = c.appPos || { x: a.x + a.width - w - 16, y: a.y + 80 };
    x = Math.max(a.x, Math.min(p.x, a.x + a.width - w));
    y = Math.max(a.y, Math.min(p.y, a.y + a.height - h));
  } else if (g) {
    // the position (user 2026-12-01, dock.js): an old setting (align + dx) becomes dock + m / cx once - the same spot
    if (c.dock === undefined) saveW(dockLib.migrate(c, g, zoom));
    const r = dockLib.areaRect(g, { ...W(), maxH: height }, zoom);
    ({ x, y, h } = r);
    if (extra > 0) {
      // the bubble's room (user 2026-12-01): on the far side of the ☰ - the ☰ keeps its place to the pixel; kept on
      // the display (not the game window: a bubble may hang past the game's edge)
      const a = screen.getDisplayMatching({ x, y, width: w, height: h }).workArea;
      const e = Math.round(extra * zoom);
      if (hangsUp(c)) { const ny = Math.max(a.y, y - e); h += y - ny; y = ny; } else h = Math.min(h + e, a.y + a.height - y);
    }
  } else {
    const a = screen.getPrimaryDisplay().workArea;
    x = a.x + a.width - w - 16;
    y = a.y + 80;
  }
  widget.setBounds({ x, y, width: w, height: h });
  // hanging from the bottom, its bottom edge is where the ☰ sits: Windows may give another height than asked (a
  // smallest window height - 36 asked, 38 given at 125 % - and DIP rounding), which would move the ☰ when a bubble
  // grows the window past it - so the bottom edge is put back where it was asked
  if (g && !appMode && hangsUp(c)) {
    const got = widget.getBounds();
    if (got.y + got.height !== y + h) widget.setBounds({ x, y: y + h - got.height, width: w, height: got.height });
  }
  toWidget(sideState());
  updateVisibility();
}
function updateVisibility() {
  if (!widget || widget.isDestroyed()) return;
  let visible;
  if (hiddenNow()) visible = false;
  else if (appMode || W().show === 'always') visible = true;
  else visible = !game.found ? true : (!game.minimized && (game.front === 'game' || game.front === 'self'));
  if (visible && !widget.isVisible()) widget.showInactive();
  if (!visible && widget.isVisible()) widget.hide();
  if (visible) raise();
}
function raise() {
  if (!widget || widget.isDestroyed()) return;
  restackNow();
}
// The layers, in one place (user 2026-11-30; the bug 2026-12-01: 망호 스캐너's notice under this settings window):
// the widgets (this ☰ and the add-ons' overlays - they raise themselves) < every add-on's toasts < this settings window
// < every add-on's dialogs (notice, update, 앱 로그, cards - one opened by a button here comes up over it) < menus.
// Run on this host's 2 s raise, when the settings open, and whenever an add-on shows or raises a window (runtime:
// setLayers) - once per burst (a microtask: not an add-on's timer).
let stackQueued = false;
let lastStack = [];
function restack() {
  if (stackQueued) return;
  stackQueued = true;
  queueMicrotask(() => { stackQueued = false; restackNow(); });
}
// The widgets' own order (user 2026-12-01: "상호작용 시 맨 위로 올라옴, 평소에는 각 위젯 간 depth 관계 유지"): one stack,
// bottom first - 'host' (this ☰) and the running add-ons by id. An add-on does not raise its own widgets (runtime: the
// host orders them); this host raises them in the stack's order, each add-on's in its own order. A click, a drag or a
// menu on one (runtime onInteract, the ☰'s own mouseDown) puts it on top; passing the mouse over does not. Switched
// on = on top.
let wstack = ['host'];
let lastWidgets = [];
function toFront(id) { wstack = [...wstack.filter((x) => x !== id), id]; }
function widgetOrder() { return wstack.filter((id) => id === 'host' || services.runtime.state(id).running); }
function interacted(id) { toFront(id); restack(); }
function restackNow() {
  // a menu of this host open - the ☰ one, or a card's ⚙ in the settings window (user 2026-12-01, 1.1.0: the ⚙ menu went
  // under the settings window - this 2 s raise put the window back over it): nothing moves over it; it is the top layer
  const openMenus = [['☰', ctx], ['⚙', gearMenu]].filter(([, m]) => m && m.isOpen && m.isOpen());
  if (openMenus.length) {
    lastStack = [...lastStack.filter((n) => !n.startsWith('hostmenu:')), ...openMenus.map(([n]) => `hostmenu:${n}`)];
    return;
  }
  const rt = services.runtime;
  const wins = [];
  const names = [];
  for (const id of widgetOrder()) {
    if (id === 'host') {
      if (widget && !widget.isDestroyed() && widget.isVisible() && !appMode) { wins.push(widget); names.push('host'); }
    } else if (rt.widgetsOf) {
      for (const w of rt.widgetsOf(id)) { wins.push(w); names.push(`${id}:${w.getTitle()}`); }
    }
  }
  const L = rt.layers ? rt.layers() : { toast: [], dialog: [], menu: [], catcher: [] };
  const card = confirmUi.window();                         // (the 삭제 card: over the settings it was asked from)
  const cc = cliCard.window();                             // (the 커넥터 위치 card: an add-on may have asked for it)
  const mine = [settings, card, cc].filter((w) => w && !w.isDestroyed() && w.isVisible());
  const order = [...L.toast, ...mine, ...L.dialog, ...L.menu];
  const hostDialogs = () => { for (const d of [uui, consent, logUi]) if (d && d.keepTop) d.keepTop(); };
  const move = () => {
    // (a drag catcher - an add-on's ☰ / 폭 · 높이 drag - first: every widget above it, as dock.js has it standalone)
    for (const w of [...(L.catcher || []), ...wins]) { try { if (!w.isDestroyed()) { if (w === widget) w.setAlwaysOnTop(true, 'screen-saver'); w.moveTop(); } } catch { /* gone */ } }
    for (const w of [...L.toast, ...mine]) { try { if (!w.isDestroyed()) { w.setAlwaysOnTop(true, 'screen-saver'); w.moveTop(); } } catch { /* gone */ } }
    hostDialogs();                       // the update window, the notice (with the settings: under the add-ons' dialogs)
    for (const w of [...L.dialog, ...L.menu]) { try { if (!w.isDestroyed()) { w.setAlwaysOnTop(true, 'screen-saver'); w.moveTop(); } } catch { /* gone */ } }
  };
  zorder.arrange(move);                  // (recorded; only what is out of place really moves - in quietly)
  lastStack = order.map((w) => (w === settings ? 'settings' : w === card ? 'confirm' : w === cc ? 'clicard' : `${rt.kindOf ? rt.kindOf(w) : '?'}:${w.getTitle()}`));
  lastWidgets = names;
}
if (services.runtime.setLayers) services.runtime.setLayers(restack);
if (services.runtime.orderWidgets) services.runtime.orderWidgets(true, interacted);
// an add-on's own 종료 (its ☰ / tray): it is off and stays off - the next host start does not bring it back (user
// 2026-12-01: "종료 버튼을 누르면 각 모듈이 꺼지고 disable 상태"); its row says so
// the add-ons' 부팅 시 자동 실행 follows this host's (user 2026-12-01): what they read is whether this host really
// starts with Windows (registered and not turned off in Windows; a source copy: no) - their button greyed, dim green if so
if (services.runtime.setHostLogin) services.runtime.setHostLogin(() => autostart.state() === 'on');
// the game connector's broker (docs/game-broker-design.md, user 2026-12-05): the add-ons in this host share their free
// reads of MabinogiMobile_CLI.exe - a minimum of 5 s; standalone apps are not touched. MOBINGI_GAME_CACHE=0 = off
// (development). Tests: MOBINGI_GAME_FAKE_CLI = a JSON file {"<command> [body]": {code, stdout, ms}} answered
// in-process (an unpackaged copy only), each run appended to <file>.runs.
function fakeCliExecFile(file) {
  return (exe, argv, opts, cb) => {
    const answers = JSON.parse(fs.readFileSync(file, 'utf8'));
    fs.appendFileSync(`${file}.runs`, `${argv.join(' ')}\n`);
    const a = answers[argv.join(' ')] || answers[argv[0]] || { code: 0, stdout: '{}' };
    setTimeout(() => {
      const out = Buffer.from(typeof a.stdout === 'string' ? a.stdout : JSON.stringify(a.stdout));
      if (a.code) { const e = new Error('fake'); e.code = a.code; cb(e, out, Buffer.alloc(0)); } else cb(null, out, Buffer.alloc(0));
    }, a.ms ?? 30);
  };
}
const gameBroker = require('./services/gamebroker').create({
  enabled: process.env.MOBINGI_GAME_CACHE !== '0',
  execFile: !app.isPackaged && process.env.MOBINGI_GAME_FAKE_CLI ? fakeCliExecFile(process.env.MOBINGI_GAME_FAKE_CLI) : undefined,
  log: (level, msg, detail) => logLine(level, '게임 중개', msg, detail),
});
// one game-window tracker (services/gamewin-hub.js, user 2026-12-05 경량화 ①): the host's own and every add-on's
// gamewin.ps1 (when byte for byte the host's) become stand-ins on one PowerShell. MOBINGI_GAMEWIN_HUB=0: each its own.
const gameWin = require('./services/gamewin-hub').create({
  spawn, script: path.join(__dirname, 'gamewin.ps1'), owner: process.pid,
  enabled: process.env.MOBINGI_GAMEWIN_HUB !== '0',
  log: (level, msg) => logLine(level, '게임 창 추적', msg),
});
if (services.runtime.setGameWinHub) services.runtime.setGameWinHub(gameWin);
if (gameBroker.enabled) {
  if (services.runtime.setGameBroker) services.runtime.setGameBroker(gameBroker);
  gameBroker.start().catch(() => { /* logged; the add-ons' children then call the CLI themselves */ });
}
if (services.runtime.setOnQuit) {
  services.runtime.setOnQuit((id) => {
    services.installer.setEnabled(id, false);
    const done = { cmd: 'off', ok: true, why: null, note: '애드온의 종료로 꺼짐 — 다시 쓰려면 켜기', at: new Date().toISOString() };
    logLine('info', id, '애드온의 종료로 꺼짐');
    results.set(id, done);
    tell();
    restack();
  });
}
function setMode(on) {
  if (on === appMode || !widget || widget.isDestroyed()) return;
  appMode = on;
  widget.setAlwaysOnTop(!on, 'screen-saver');
  widget.setIgnoreMouseEvents(!on);
  interactive = on;
  place();
}
// Esc during a drag (dock.js put it back where it was): as after a drop, nothing saved
function afterCancel() {
  if (!appMode && widget && !widget.isDestroyed()) { widget.setIgnoreMouseEvents(true); interactive = false; }
  place();
}
function onDrop(r) {
  if (r.appPos) saveW({ appPos: r.appPos });
  else saveW({ dock: r.dock, m: r.m, cx: r.cx, align: r.align, dx: r.dx, fy: r.fy, valign: r.valign, fyb: r.fyb });
  toWidget({ type: 'window', align: W().align });
  if (!appMode && widget && !widget.isDestroyed()) { widget.setIgnoreMouseEvents(true); interactive = false; }
  place();
}
// the widget is the ☰ alone (user 2026-12-01: "작게 보여지는 상태를 기본 상태로 하고 잠금 기능을 없애주세요"), on the side
// it hangs on (dock.js hpos: docked left / right -> that side, else the middle)
// across: the side it hangs on; up: it hangs from the bottom (dock.js areaRect's rule) - the page puts the ☰ at the
// window's bottom then, the bubbles above
const hangsUp = (c) => !appMode && (c.dock === 'top' || c.dock === 'bottom' ? c.dock === 'bottom' : c.valign === 'bottom');
function sideState() { return { type: 'side', across: gameRectDip() ? dockLib.hpos(W()) : 'right', up: !!gameRectDip() && hangsUp(W()) }; }
function widgetState() {
  const inst = services.installer.installed();
  // add-on updates are the host's (user 2026-11-30, DESIGN §6-6): an installed one with a newer version in the list
  // is counted on the band; 설정 → 업데이트 installs it
  let updates = 0;
  try {
    for (const a of entries().apps) if (a.ok && inst[a.id] && catalog.compare(a.version, inst[a.id].version) > 0) updates += 1;
  } catch { /* no list: none to show */ }
  return { type: 'state', installed: Object.keys(inst).length, running: Object.keys(inst).filter((id) => services.runtime.state(id).running).length, updates };
}

function openWidget() {
  const c = W();
  widget = new BrowserWindow({
    width: c.width, height, show: false, frame: false, transparent: true, backgroundColor: '#00000000', hasShadow: false, resizable: false,
    focusable: false, skipTaskbar: true, alwaysOnTop: true, title: 'mobingi-addon',
    webPreferences: { preload: path.join(__dirname, 'widget-preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  widget.setAlwaysOnTop(true, 'screen-saver');
  widget.setIgnoreMouseEvents(true);
  widget.setOpacity(c.opacity || 1);
  widget.loadFile(path.join(__dirname, 'widget.html'));
  // a press on the ☰ (a click, the start of a drag): the host's widget to the front of the widgets
  widget.webContents.on('input-event', (_e, i) => { if (i && i.type === 'mouseDown') interacted('host'); });
  widget.webContents.on('did-finish-load', () => {
    if (uui) uui.pageState();
    // an update waits for this, else it rolls back (a developer's copy takes none: it leaves the file alone)
    if (!DEV) updater.markHealthy(path.join(app.getPath('userData'), 'update-ok.json'), app.getVersion());
    widget.webContents.setZoomFactor(zoom);
    toWidget({ type: 'window', align: W().align });
    toWidget(widgetState());
    place();
  });
  widget.on('closed', () => { widget = null; });

  hits = hitpoll.create({
    win: widget, zoom: () => zoom,
    hold: () => isDragging() || appMode, onNear: () => {},
    get: () => interactive,
    set: (on) => { interactive = on; widget.setIgnoreMouseEvents(!on); },
  });
  dock = dockLib.create({
    win: widget, name: FAKE_GAME ? 'mobingi-addon-test' : DEV_MODE ? 'mobingi-addon-dev' : 'mobingi-addon', title: 'mobingi-addon',
    gameRect: gameRectDip, appMode: () => appMode, valign: () => W().valign, dock: () => W().dock,
    cursor: () => screen.getCursorScreenPoint(),
    onState: (s) => toWidget({ type: 'movemode', ...s }),
    onDrop, keys: dragKeys, onCancel: afterCancel, refocus,     // (a release over the game; Esc - user 2026-12-01)
  });
  // no game -> hidden, always (user 2026-12-03: no setting for the host - nogame.js's 'hide', its rule as it is: only at
  // the moments the game window goes or comes; a start by hand with no game still shows it once). Started at login
  // (autostart.js's flag): hidden from the first moment. The tray (click: 확장 프로그램, right-click: the ☰ menu) and
  // a second start (확장 프로그램) reach it while hidden; the agent window stays open whatever is shown.
  noGame = nogameLib.create({
    setting: () => 'hide', quiet: !FAKE_GAME && autostartLib.quiet(process.argv), setMode,
    onHide: () => { updateVisibility(); updateTray(); }, onShow: () => { updateVisibility(); updateTray(); },
  });
}

ipcMain.on('ui', (e, action, arg) => {
  if (!widget || widget.isDestroyed() || e.sender !== widget.webContents) return;
  if (action === 'hits') { if (hits) hits.setRects(arg); } else if (action === 'near') { if (hits) hits.setNear(arg); } else if (action === 'keep') { if (hits) hits.setKeep(arg); } else if (action === 'menu') popupMenu();
  else if (action === 'update-show') { updFrom = 'game'; if (uui) uui.menuAct('upd-show'); }
  else if (action === 'drag-start') { if (dock) dock.start(); } else if (action === 'drag-end' || action === 'drop') { if (dock) dock.end(); } else if (action === 'height') {
    // { base: the ☰'s height, extra: the bubbles' } (a plain number: base, no bubble)
    const o = arg && typeof arg === 'object' ? arg : { base: arg, extra: 0 };
    const h = Math.max(20, Math.ceil(Number(o.base) || 0));
    const e = Math.max(0, Math.ceil(Number(o.extra) || 0));
    if (h !== height || e !== extra) { height = h; extra = e; place(); }
  }
});

function startTracker() {
  const ps = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const args = ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'gamewin.ps1'), '-Owner', String(process.pid)];
  // the host is the hub's first subscriber (its add-ons join the same tracker)
  const proc = gameWin.wants(ps, args) ? gameWin.child('host') : spawn(fs.existsSync(ps) ? ps : 'powershell.exe', args, { windowsHide: true });
  tracker.proc = proc;
  let buf = '';
  let lines = 0;
  proc.stdout.setEncoding('utf8');
  proc.stdout.on('data', (chunk) => {
    buf += chunk;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line) continue;
      let obj;
      try { obj = JSON.parse(line); } catch { continue; }
      if (obj.type === 'keys') { dragKeys.feed(obj); continue; }      // (during a drag: the button and Esc)
      if (obj.type === 'front') { refocus.done(); continue; }          // (the game put in front after a drag)
      if (obj.type === 'zorder') { zorder.reply(obj); continue; }       // (the windows' real order: shared/zorder.js)
      game = obj;
      lines += 1;
      if (noGame) noGame.tick(game.found);
      place();
    }
  });
  proc.on('exit', () => {
    tracker.proc = null;
    if (quitting) return;
    if (!lines) game = { found: false };
    setTimeout(startTracker, lines ? 2000 : 30000);
  });
}

function updateTray() {
  if (!tray) return;
  tray.setToolTip(`mobingi-addon${hiddenNow() ? ' (숨김)' : ''}`);
}
function createTray() {
  tray = new Tray(nativeImage.createFromPath(path.join(ROOT, 'assets', 'tray.png')));
  // the ☰ menu's own items (ctxmenu.toNative - user 2026-12-01: the tray's menu the same); a click: 확장 프로그램
  tray.on('click', () => openSettings());
  tray.on('right-click', () => tray.popUpContextMenu(ctxLib.toNative(menuItems(), menuAct)));
  updateTray();
}

// ---------------------------------------------------------------- the ☰ menu (user 2026-12-01: "클릭 시 모달 설정 창이
// 바로 뜨는 게 아니라, 타 위젯처럼 컨텍스트 메뉴") - the overlays' shared menu (ctxmenu.js): 확장 프로그램 (the add-on
// manager) first; the host's own settings here, not in that window - the update line, 이용 안내, 부팅 시 자동 실행,
// 앱 로그, and 호스트 끄기 at the end of the icon bar (the overlays' 종료 place). The tray shows the same items.
function menuItems() {
  const st = widgetState();
  const items = [];
  items.push({ type: 'title', label: DEV_MODE ? `${NAME} · 개발` : NAME, dot: st.running ? 'ok' : 'idle',
    value: st.running ? `애드온 ${st.running}개 켜짐` : st.installed ? `애드온 ${st.installed}개 · 꺼짐` : '애드온 없음' });
  items.push({ type: 'item', id: 'extensions', label: st.updates ? `확장 프로그램 · 업데이트 ${st.updates}` : '확장 프로그램',
    tip: '애드온 설치 · 업데이트 · 켜기 · 끄기 · 삭제' });
  items.push({ type: 'item', id: 'cli-pick', label: '커넥터 위치 지정…', tip: cfg.cliPath ? `지정: ${cfg.cliPath}` : '' });
  items.push({ type: 'sep' });
  items.push(...(uui ? uui.menuItems() : []));
  items.push({ type: 'toggle', id: 'early', label: '얼리 액세스 앱 체험하기', on: cfg.early === true,
    tip: '다듬는 중인 앱도 확장 프로그램 목록에 보임\n끄면 설치하지 않은 것만 숨김' });
  items.push({ type: 'stepper', id: 'scale', label: '배율', value: W().scale, unit: '%', ...SCALE, tip: '☰·메뉴·확장 프로그램 창 전체 크기' });
  // 애드온 부팅 (user 2026-12-05): 0 = 최적 (cfg 'auto')
  items.push({ type: 'stepper', id: 'boot', label: '애드온 동시 시작', value: cfg.bootParallel === undefined || cfg.bootParallel === 'auto' ? 0 : cfg.bootParallel,
    min: 0, max: startQueueLib.maxOf(bootThreads()), step: 1, unit: '개', names: { 0: `최적 · ${startQueueLib.optimal(bootThreads())}개` },
    tip: '호스트를 켤 때 · 업데이트 뒤 한꺼번에 시작하는 애드온 수\n앞 애드온 창이 다 뜨면 다음 것\n적을수록 게임 끊김이 적음' });
  // 개발 모드: the host's own code changed - restarted (the add-ons switched on come back on)
  if (DEV_MODE) items.push({ type: 'item', id: 'host-restart', label: '호스트 다시 시작', tip: '호스트 코드를 고쳤을 때 · 켜 둔 애드온도 다시 켜짐' });
  items.push({ type: 'sep' });
  items.push({
    type: 'bar', end: { id: 'quit', icon: 'power', text: '종료', label: '호스트 끄기', tip: '켜 둔 애드온까지 모두 끕니다' },
    buttons: [
      { id: 'notice', icon: 'info', label: '이용 안내 보기' },
      autostart.button(),                    // 부팅 시 자동 실행 (a source copy: greyed)
      { id: 'applog', icon: 'log', label: '앱 로그 보기' },
    ],
  });
  return items;
}
// -> keep the menu open (the line changed in place)?
function menuAct(id, opt) {
  if (id.startsWith('upd-')) { updFrom = 'game'; return uui ? uui.menuAct(id) : false; }
  switch (id) {
    case 'extensions': openSettings(); return false;
    case 'cli-pick': cliPath.pick(); return false;
    case 'notice': consent.ask({ dir: __dirname, iconDir: ASSETS, title: NOTICE_TITLE, mode: 'view', zoom: uiZoom(), near: gameAnchor }); return false;
    case 'autostart': autostartFail = null; return autostart.set(opt === 'on');
    case 'applog': logFrom = 'game'; logCard(); return false;
    case 'scale': setScale(opt); return true;
    case 'boot': setBootParallel(Number(opt) >= 1 ? Number(opt) : 'auto'); return true;
    case 'early': { const on = cfg.early !== true; setEarly(on); return !on; }   // (on: the card first - the menu closes; off: at once, stays)
    case 'quit': services.runtime.stopAll(); app.quit(); return false;
    case 'host-restart': if (DEV_MODE) { services.runtime.stopAll(); app.relaunch(); app.exit(0); } return false;
    default: return false;
  }
}
// ⚙ on a card (the settings window, user 2026-12-01 - VS Code's extensions view): the overlays' shared menu for that
// add-on - its name and version (a dot: on), 켜기 끔|켬, 업데이트 → v… (when newer), its permissions as lines, 삭제… (the
// confirm card, in act). Removed with its data kept: 데이터 지우기 (size). Each pick runs act() as the old buttons did.
const sizeText = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)}MB` : n >= 1024 ? `${Math.round(n / 1024)}KB` : `${n}B`);
function gearItems(id) {
  const a = list().apps.find((x) => x.id === id);
  if (!a) return [{ type: 'info', label: '목록에 없는 애드온' }];
  const busy = !!a.job;
  if (!a.installed) {
    return [{ type: 'title', label: a.name, value: `v${a.version}` },
      { type: 'item', id: 'purge', label: `데이터 지우기 (${sizeText(a.leftover || 0)})`, disabled: busy || a.leftover == null, tip: '삭제한 뒤 남은 이 애드온의 설정 · 기록' }];
  }
  const items = [{ type: 'title', label: a.name, value: `v${a.installed}`, dot: a.running ? 'ok' : 'idle' }];
  // in the update queue (user 2026-12-05 - 켜기 and 삭제 were blocked with no reason shown): in 켜기's place a label
  // that says why - "업데이트 대기 중 · n번째" | "업데이트 받는 중 · 40%" | "업데이트 중" (the steps after it, one word for all - user 2026-12-05) -,
  // right under it 대기열에서 빼기 (not while it swaps: 바꿔 끼우는 중 · 시작 차례), and 삭제… dimmed with the reason
  const inQueue = updQueue.position(id);
  const swapping = !!(a.job && a.job.step && ['swap', 'start'].includes(a.job.step));
  if (inQueue !== null) {
    let label = `업데이트 대기 중 · ${inQueue}번째`;
    if (inQueue === 0) {
      const pct = a.job && a.job.step === 'download' && /(\d+)%/.exec(a.job.text || '');
      label = !a.job || a.job.step === 'download' ? `업데이트 받는 중${pct ? ` · ${pct[1]}%` : ''}`
        : '업데이트 중';
    }
    items.push({ type: 'info', id: 'queued', label });
    items.push({ type: 'item', id: 'dequeue', label: '대기열에서 빼기', disabled: swapping });
  } else {
    items.push({ type: 'segment', id: 'onoff', label: '켜기', disabled: busy,
      options: [['off', '끔'], ['on', '켬']].map(([o, label]) => ({ id: o, label, on: !!a.running === (o === 'on') })) });
  }
  if (inQueue === null && a.update) items.push({ type: 'item', id: 'update', label: `업데이트 → v${a.version}`, disabled: busy || !a.ok, tip: a.ok ? '' : a.why });
  if (a.permissions.length) {
    items.push({ type: 'sep' });
    for (const p of a.permissions) items.push({ type: 'info', label: `권한 · ${p.label}`, tip: p.id === 'net' && a.hosts.length ? `접속하는 곳: ${a.hosts.join(', ')}` : '' });
  }
  items.push({ type: 'sep' });
  // 개발 모드, a linked one: its working tree loaded again (off, its modules dropped, on - if it was on)
  if (a.link) items.push({ type: 'item', id: 'reload', label: '다시 불러오기', disabled: busy, tip: '작업 트리의 코드를 다시 읽음 (켜져 있으면 껐다 켬)' });
  items.push({ type: 'item', id: 'remove', label: a.link ? '연결 끊기…' : '삭제…', disabled: busy, tip: inQueue !== null ? '대기열에서 뺀 뒤에' : '' });
  return items;
}
// -> keep the menu open? (a pick starts the job - its progress shows on the card)
function gearAct(id, pick, opt) {
  if (pick === 'onoff') act(opt === 'on' ? 'on' : 'off', id);
  else if (pick === 'update') act('update', id, { by: '화면', wait: false });
  else if (['dequeue', 'remove', 'purge', 'reload'].includes(pick)) act(pick, id);
  return false;
}
// a card's ▾ by 설치 (user 2026-12-01): 설치 후 켜기 ✓ (what the button does) | 꺼 둔 채 설치 - for this press only
function installItems() {
  return [{ type: 'item', id: 'run', label: '설치 후 켜기', value: '✓' }, { type: 'item', id: 'norun', label: '꺼 둔 채 설치' }];
}
function installAct(id, pick) {
  if (pick === 'run' || pick === 'norun') act('install', id, { run: pick === 'run' });
  return false;
}
// the card menus - ⚙ and ▾ - are one menu (one open at a time; restackNow's open-menu check knows it as ⚙)
let gearMenu = null;
// r: the ⚙'s (▾'s) rect in the settings window's page (CSS px - DIP times the window's zoom, 배율); left: its left edge
// at r.x (a right-click on a card - user 2026-12-07: the ⚙ menu at the pointer), else right edges together
function openCardMenu(r, build, pick, { left = false, onClose } = {}) {
  if (!settings || settings.isDestroyed() || !r) return false;
  if (!gearMenu) gearMenu = ctxLib.create();
  const z = settings.webContents.getZoomFactor();
  const b = settings.getContentBounds();
  const x = b.x + Number(r.x || 0) * z;
  const y = b.y + Number(r.y || 0) * z;
  gearMenu.open({ anchor: { x: left ? x : x + Number(r.w || 0) * z, y: y + (Number(r.h || 0) + 2) * z, right: !left, top: y - 2 * z }, zoom: z, build, act: pick, onClose });
  return true;
}
const openGear = (id, r) => openCardMenu(r, () => gearItems(id), (pick, opt) => gearAct(id, pick, opt));
const openInstallMenu = (id, r) => openCardMenu(r, installItems, (pick) => installAct(id, pick));

// ☰ 배율: the ☰ at once (place); an open 확장 프로그램 window too (its size stays - the user's); the cards at their next
// placing; an open ☰ menu stays as it is until it closes (it does not jump away from the pointer between steps)
function setScale(v) {
  const s = stepped(v, SCALE, W().scale);
  if (s === W().scale) return;
  saveW({ scale: s });
  place();
  if (settings && !settings.isDestroyed()) settings.webContents.setZoomFactor(s / 100);
}

// 얼리 액세스 앱 체험하기: on only through the card (what it means, then 켜기); off at once
async function setEarly(on) {
  if (on) {
    const a = await confirmUi.ask({ title: '얼리 액세스 앱 체험하기', yes: '켜기', near: gameAnchor, body: EARLY_BODY });
    if (!a) return;
  }
  saveCfg({ early: on, earlyAt: new Date().toISOString() });
  logLine('info', NAME, on ? '얼리 액세스 앱 체험하기 켬' : '얼리 액세스 앱 체험하기 끔', '');
  tell();
}
const EARLY_BODY = [
  '얼리 액세스 앱은 아직 다듬는 중인 앱입니다.',
  '· 확장 프로그램 목록에 보이고 설치할 수 있음 — 판 옆에 "얼리 액세스"',
  '· 기능 · 화면이 자주 바뀌고, 문제가 있을 수 있음',
  '· 끄면 설치하지 않은 얼리 액세스 앱만 목록에서 숨김 — 설치한 것은 그대로',
].join('\n');
function popupMenu() {
  if (!widget || widget.isDestroyed()) return;
  if (!ctx) ctx = ctxLib.create();
  const p = screen.getCursorScreenPoint();
  ctx.open({
    anchor: { x: p.x, y: p.y + 6, right: W().align !== 'left', top: p.y - 6, up: !appMode && W().valign === 'bottom', beside: widget.getBounds() },
    zoom, build: menuItems, act: menuAct,
  });
}

function startWidget() {
  openWidget();
  if (FAKE_GAME) {
    game = { found: true, rect: FAKE_GAME.split(',').map(Number), minimized: false, front: 'game' };
    place();
    return;
  }
  createTray();
  startTracker();
  setInterval(raise, 2000);
  setInterval(() => { if (noGame) noGame.tick(game.found); }, 1000);
  setInterval(() => { refreshList().then(() => toWidget(widgetState())); }, 30 * 60 * 1000);   // the list read again: new add-on versions on the band
  app.on('before-quit', () => {
    quitting = true;
    if (applog) applog.close();
    try { if (tracker.proc) tracker.proc.kill(); } catch { /* gone */ }
    try { gameWin.stop(); } catch { /* gone */ }
  });
}

ipcMain.handle('host', (e, cmd, arg) => {
  if (![widget, settings].some((w) => w && !w.isDestroyed() && w.webContents === e.sender)) return null;
  if (cmd === 'list') return list();
  if (cmd === 'metrics') return metrics();
  if (cmd === 'open-settings') { openSettings(); return true; }
  if (cmd === 'refresh') { refreshList(); return true; }
  // the settings window's filter chips (user 2026-12-01: kept in host.json; the search is not kept) - known values only
  if (cmd === 'filters') return cfg.filters || null;
  if (cmd === 'filters-set') {
    const ok = { kind: ['stable', 'beta', 'early'], state: ['installed', 'available'] };
    const f = {};
    for (const [g, vs] of Object.entries(ok)) f[g] = Array.isArray(arg && arg[g]) ? [...new Set(arg[g].filter((v) => vs.includes(v)))] : vs;
    saveCfg({ filters: f });
    return true;
  }
  if (cmd === 'gear') return openGear(String(arg && arg.id), arg);
  // a right-click on a card (user 2026-12-07): the ⚙ menu - the same one, the same items - at the pointer
  // (answers when it closes - the card is marked until then)
  if (cmd === 'ctx') {
    const id = String(arg && arg.id);
    return new Promise((resolve) => { if (!openCardMenu(arg, () => gearItems(id), (pick, opt) => gearAct(id, pick, opt), { left: true, onClose: () => resolve(true) })) resolve(false); });
  }
  // the card's own 끔|켬 and 업데이트 (user 2026-12-07): what the ⚙ menu's lines do
  if (cmd === 'card') { const p = String(arg && arg.pick); if (['onoff', 'update'].includes(p)) gearAct(String(arg.id), p, arg.opt); return true; }
  if (cmd === 'install-menu') return openInstallMenu(String(arg && arg.id), arg);
  // 모두 업데이트 (the header button): the list read again, every add-on with a new version into the update queue
  if (cmd === 'update-all') return updateAll('모두 업데이트').then((ids) => ids.length);
  // the card's 설치: { id, run } (the button: run - 설치 후 켜기)
  if (cmd === 'install' && arg && typeof arg === 'object') return act('install', String(arg.id), { run: arg.run === true });
  if (cmd === 'quit') { services.runtime.stopAll(); app.quit(); return true; }
  if (cmd === 'upd') { updFrom = 'settings'; const keep = uui ? uui.menuAct(String(arg || '')) : false; tell(); return keep; }
  if (cmd === 'applog') { logFrom = 'settings'; logCard(); return true; }
  if (cmd === 'notice') { consent.ask({ dir: __dirname, iconDir: ASSETS, title: NOTICE_TITLE, mode: 'view', zoom: uiZoom(), near: () => settingsAnchor() || gameAnchor() }); return true; }
  if (cmd === 'autostart') { autostartFail = null; const ok = autostart.set(!!arg); tell(); return ok; }
  return act(cmd, arg);
});

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => openSettings());
  app.on('window-all-closed', () => {});          // the add-ons' windows come and go; the widget keeps the host
  app.whenReady().then(async () => {
    uui = makeUpdateUi();
    logLine('info', NAME, `시작 · ${app.getVersion()}`);
    if (process.env.UPDATE_DEMO) { await uui.demo(process.env.UPDATE_DEMO); app.quit(); return; }
    if (process.env.MOBINGI_UPDATE_SELFTEST) { await uui.selfTest(process.env.MOBINGI_UPDATE_SELFTEST); return; }
    // 이용 안내 (user 2026-12-01: 1판): first run, or this version's notice newer than the agreed one - asked before
    // anything starts; with the old version kept aside (an update), going back is offered instead of quitting
    const noticeV = consent.noticeVersion(__dirname);
    noticeNow = noticeV;
    if ((cfg.notice || 0) < noticeV) {
      const guard = app.isPackaged && !DEV && uui.hasPrevious();
      const onShown = () => { if (!DEV) updater.markHealthy(path.join(app.getPath('userData'), 'update-ok.json'), app.getVersion()); };
      const answer = await consent.ask({ dir: __dirname, iconDir: ASSETS, title: NOTICE_TITLE, mode: guard ? 'guard' : 'ask', onShown, zoom: uiZoom(), near: gameAnchor, seen: cfg.notice || 0 });
      if (answer === 'rollback') { uui.rollback(); return; }
      if (answer !== true) { app.quit(); return; }
      saveCfg({ notice: noticeV, noticeAt: new Date().toISOString() });
    }
    autostart.sync();                 // the login item as the setting says (a source copy: nothing - 'source')
    startAgent();                     // before the add-ons come on: each registers its commands as it starts
    startWidget();
    await refreshList();
    // what was on when the host last ran comes back on - unless its standalone app runs now (said on its row)
    for (const [id, i] of Object.entries(services.installer.installed())) {
      const entry = entries().apps.find((a) => a.id === id);
      if (!i.enabled || !entry) continue;
      if (await soloRunning(id)) {
        const why = soloWhy(entry);
        results.set(id, { cmd: 'on', ok: false, why, at: new Date().toISOString() });
        logLine('warn', id, '시작 때 켜기 안 됨', why);
        continue;
      }
      const r = await services.runtime.start(entry, {});
      if (r.ok) toFront(id);
      logLine(r.ok ? 'info' : 'warn', id, `시작 때 켜기 ${r.ok ? '끝' : '안 됨'}`, r.ok ? '' : (r.why || ''));
    }
    tell();
    if (process.env.MOBINGI_ADDON_SETTINGS) openSettings();
    uui.start();
    setTimeout(() => uui.afterStart(), 4000);      // "x.y.z로 업데이트됨" / "되돌렸습니다"
    if (app.isPackaged) setTimeout(() => updater.cleanup(path.join(process.resourcesPath, '.update'), app.getVersion()), 90 * 1000);
  });
}

module.exports = { updSteps: () => updSteps.slice(), updQueue: () => updQueue, list, act, metrics, services, DATA, raise, logRecent: () => appLog().recent(), layers: () => lastStack, widgets: () => lastWidgets, menuItems, menuAct, openSettings, menu: () => ctx,
  gearItems, gearAct, cliPath, cliCard, gearMenu: () => gearMenu, refreshList, updateAll, installItems, installAct,
  // (tests: the ☰'s position setting, and a message to its page as main would send it)
  setWidget: (p) => { saveW(p); place(); }, toWidget: (o) => toWidget(o), widget: () => widget, settingsWin: () => settings,
  // (tests with a made-up game window only: its report - found, minimized, rect)
  fakeGame: (g) => { if (FAKE_GAME) { game = { ...game, ...g }; place(); } }, confirmUi, logUi: () => logUi, uui: () => uui, agent: () => agentCh,
  // (tests with a made-up game: nogame.js's tick - the real run ticks it every second - and what is hidden now)
  noGameTick: () => { if (FAKE_GAME && noGame) noGame.tick(game.found); }, hidden: () => hiddenNow(), realAppData: () => REAL_APPDATA, agentDir: () => AGENT_DIR, gameBroker: () => gameBroker };
