// The game broker in the host (docs/game-broker-design.md): the host started with another host's broker in its env (as
// an updater-restarted host inherits it) - scrubbed, never in this process's env; a made-up add-on started by the real
// in-process runtime: its execFile of MabinogiMobile_CLI.exe answered by the broker (shared, merged, fresh, an action
// for real + the cache cleared, Node's callback shape), a child process it spawns gets the door in ITS env and reads
// through it over HTTP; this process's env never gets it; the agent window's host game.cache. A Node app outside the
// host: execFile ignores mobingiFresh (standalone apps unchanged). Offscreen; the CLI is a stand-in (MOBINGI_GAME_FAKE_CLI).
'use strict';
const { app } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const cpReal = require('child_process');
const t = require('../lib/check')();

const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'mobingi-addon-gamebroker-'));
const ANSWERS = path.join(DATA, 'cli.json');
const me = { Vitals: { InventoryWeightMax: 1030, InventoryWeightCurrent: 591.6 }, EnabledCombatJobDisplayName: '석궁사수' };
fs.writeFileSync(ANSWERS, JSON.stringify({ get_my_info: { stdout: me, ms: 60 }, get_inventory: { stdout: { CurrentInventoryWeight: 591.6, MaxInventoryWeight: 1030 } },
  get_currencies: { stdout: { Currencies: [{ DisplayName: '정령의 날개', Amount: 1234 }] } } }));
const INHERITED = { MOBINGI_GAME_BROKER: 'http://127.0.0.1:9', MOBINGI_GAME_TOKEN: 'old-host-token', MOBINGI_GAME_APP: 'old' };
Object.assign(process.env, INHERITED, {
  MOBINGI_ADDON_DATA: DATA, MOBINGI_ADDON_IMPL: 'stub', MOBINGI_ADDON_DELAY: '50', MOBINGI_ADDON_FAKE_GAME: '100,100,1280,720',
  MOBINGI_ADDON_APPDATA: path.join(DATA, 'appdata-electron'), MOBINGI_ADDON_LOGIN_FILE: path.join(DATA, 'login.json'),
  MOBINGI_GAME_FAKE_CLI: ANSWERS,
});
fs.writeFileSync(path.join(DATA, 'host.json'), JSON.stringify({ notice: 3, noticeAt: '2026-12-05T00:00:00.000Z' }));

// the made-up add-on
const ADDON = path.join(DATA, 'addon-demo');
fs.mkdirSync(path.join(ADDON, 'src'), { recursive: true });
fs.writeFileSync(path.join(ADDON, 'package.json'), JSON.stringify({ name: 'demo-game', version: '1.0.0', main: 'src/main.js', mobingi: { gameCache: 1 } }));
fs.writeFileSync(path.join(ADDON, 'src', 'main.js'), `'use strict';
const { execFile, spawn } = require('child_process');
const path = require('path');
const EXE = 'C:\\\\nowhere\\\\MabinogiMobile_CLI.exe';
global.__g = {
  run: (argv, opts = {}) => new Promise((r) => { const cp = execFile(EXE, argv, { encoding: 'buffer', timeout: 5000, windowsHide: true, ...opts },
    (err, out) => r({ err: err ? { code: err.code, killed: err.killed } : null, out: out ? out.toString() : null, cp })); }),
  child: () => new Promise((r) => {
    const p = spawn(process.execPath, [path.join(__dirname, 'child.js')], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, windowsHide: true });
    let o = ''; p.stdout.on('data', (c) => { o += c; }); p.on('close', () => { try { r(JSON.parse(o)); } catch { r({ raw: o }); } });
  }),
};
`);
fs.writeFileSync(path.join(ADDON, 'src', 'child.js'), `'use strict';
const http = require('http');
const e = process.env;
const out = { broker: e.MOBINGI_GAME_BROKER || null, token: e.MOBINGI_GAME_TOKEN || null, app: e.MOBINGI_GAME_APP || null };
if (!out.broker) { console.log(JSON.stringify(out)); process.exit(0); }
const u = new URL(out.broker);
const body = JSON.stringify({ op: 'call', app: out.app, exe: 'C:\\\\nowhere\\\\MabinogiMobile_CLI.exe', argv: ['get_currencies'] });
const req = http.request({ host: u.hostname, port: u.port, method: 'POST', path: '/v1/game', headers: { 'content-type': 'application/json', 'x-mobingi-game-token': out.token } }, (res) => {
  let s = ''; res.setEncoding('utf8'); res.on('data', (c) => { s += c; }); res.on('end', () => { out.answer = JSON.parse(s); console.log(JSON.stringify(out)); });
});
req.on('error', (err) => { out.error = err.message; console.log(JSON.stringify(out)); });
req.end(body);
`);

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const runsOf = () => { try { return fs.readFileSync(`${ANSWERS}.runs`, 'utf8').split('\n').filter(Boolean); } catch { return []; } };
const CLI = path.join(__dirname, '..', '..', 'src', 'shared', 'mobingi-agent.cmd');
function cli(args) {
  return new Promise((resolve) => {
    const line = `""${CLI}" ${[...args, '--dev'].join(' ')}"`;
    const p = cpReal.spawn('cmd.exe', ['/d', '/s', '/c', line], { env: { ...process.env, MOBINGI_AGENT_DIR: path.join(DATA, 'agent') }, windowsVerbatimArguments: true, windowsHide: true });
    let out = '';
    p.stdout.setEncoding('utf8');
    p.stdout.on('data', (c) => { out += c; });
    p.on('close', (code) => { let j = null; try { j = JSON.parse(out.trim()); } catch { /* text */ } resolve({ code, out, j }); });
    p.stdin.end('');
  });
}

const host = require('../../src/main.js');
app.whenReady().then(async () => {
  try {
    t.check('an inherited broker env: scrubbed from this process', !Object.keys(INHERITED).some((k) => k in process.env), JSON.stringify(Object.keys(INHERITED).filter((k) => k in process.env)));
    await wait(1200);
    const b = host.gameBroker();
    const env = b.env('demo-game');
    t.check('the broker open, its own token (not the inherited one)', env && env.MOBINGI_GAME_TOKEN !== INHERITED.MOBINGI_GAME_TOKEN && env.MOBINGI_GAME_BROKER !== INHERITED.MOBINGI_GAME_BROKER, JSON.stringify(env));

    const rt = require('../../src/services/runtime-inprocess');
    rt.setGameBroker(b);                                   // (this run's runtime is the stub; the real one's hook here)
    const started = rt.start({ id: 'demo-game', dir: ADDON, data: path.join(DATA, 'addon-data', 'demo-game'), main: 'src/main.js' });
    t.check('the made-up add-on started by the real runtime', started.ok, JSON.stringify(started));
    const g = global.__g;

    const [a, b2, c] = await Promise.all([g.run(['get_my_info']), g.run(['get_my_info']), g.run(['get_my_info'])]);
    t.check('three execFile of the CLI at once: one real run, all three answered (Buffer -> the body)',
      runsOf().filter((x) => x === 'get_my_info').length === 1 && [a, b2, c].every((x) => !x.err && JSON.parse(x.out).EnabledCombatJobDisplayName === '석궁사수'), JSON.stringify(runsOf()));
    const again = await g.run(['get_my_info']);
    t.check('...again at once: the cache (declared add-on)', runsOf().filter((x) => x === 'get_my_info').length === 1 && !again.err);
    await g.run(['get_my_info'], { mobingiFresh: true });
    t.check('mobingiFresh: true -> a real run', runsOf().filter((x) => x === 'get_my_info').length === 2);
    t.check('the stand-in left the runtime\'s list once done', rt.state('demo-game').processes === 0, JSON.stringify(rt.state('demo-game')));
    await g.run(['get_inventory']);
    const act = await g.run(['execute_crafting', 'base64:eA==']);
    t.check('an action: the real execFile (here no such exe - ENOENT as Node says it)', act.err && act.err.code === 'ENOENT', JSON.stringify(act.err));
    await g.run(['get_inventory']);
    t.check('...and the cache cleared: get_inventory run again', runsOf().filter((x) => x === 'get_inventory').length === 2 && b.stats().actions === 1, JSON.stringify(runsOf()));

    const ch = await g.child();
    t.check('a child process of the add-on: the door in its env (this broker, this add-on)', ch.broker === env.MOBINGI_GAME_BROKER && ch.app === 'demo-game' && ch.token === env.MOBINGI_GAME_TOKEN, JSON.stringify(ch));
    t.check('...and it reads through it (HTTP)', ch.answer && ch.answer.code === 0 && JSON.parse(ch.answer.stdout).Currencies[0].Amount === 1234, JSON.stringify(ch.answer));
    t.check('this process\'s own env never gets it', !('MOBINGI_GAME_BROKER' in process.env) && !('MOBINGI_GAME_TOKEN' in process.env));

    const st = await cli(['host', 'game.cache', '--json']);
    t.check('host game.cache (agent window): the counts', st.code === 0 && st.j && st.j.result.reads.total >= 7 && st.j.result.byApp['demo-game'].declared === true
      && st.j.result.byApp['demo-game'].merged >= 2 && st.j.result.actions === 1, st.out.slice(0, 400));

    // a Node app outside the host: execFile with mobingiFresh works as ever (Node ignores options it does not know)
    const plain = await new Promise((r) => cpReal.execFile(process.execPath, ['-e', 'process.stdout.write("ok")'], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, mobingiFresh: true, windowsHide: true },
      (err, out) => r({ err, out })));
    t.check('outside the host: execFile with mobingiFresh unchanged', !plain.err && plain.out === 'ok');
    rt.stop('demo-game');
  } catch (e) { t.fail('game broker in the host', e); }
  app.exit(t.done() ? 0 : 1);
});
