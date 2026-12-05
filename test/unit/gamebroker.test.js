// The game connector's broker (services/gamebroker.js, docs/game-broker-design.md): a stand-in execFile counts the real
// runs, a clock of our own. TTL (min 5 s) · merging the same read in flight · fresh · an action clears (start and end) ·
// a new character clears · undeclared add-ons: get_my_info / get_currencies merged only · exit 5 kept 5 s · errors,
// refusals and loading answers not kept · the execFile stand-in's callback shape (buffer / utf8, exit code, timeout) ·
// the HTTP door (token, Origin, Host, reads only, acted) · env() only while open, scrubEnv.
'use strict';
const http = require('http');
const t = require('../lib/check')();
const gb = require('../../src/services/gamebroker');

const EXE = 'D:\\Games\\MabinogiMobile_CLI.exe';
let clock = 1_000_000;
const runs = [];
let answers = {};
let delay = 20;
function fakeExecFile(exe, argv, opts, cb) {
  runs.push(argv.join(' '));
  const a = answers[argv.join(' ')] || answers[argv[0]] || { code: 0, stdout: '{"ok":1}' };
  setTimeout(() => {
    const out = Buffer.from(typeof a.stdout === 'string' ? a.stdout : JSON.stringify(a.stdout));
    if (a.code) { const e = new Error('x'); e.code = a.code; cb(e, out, Buffer.from('err')); } else cb(null, out, Buffer.alloc(0));
  }, a.ms ?? delay);
  return { kill() {}, once() {} };
}
const me = (w, job) => ({ Vitals: { InventoryWeightMax: w, InventoryWeightCurrent: 500 }, EnabledCombatJobDisplayName: job });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const count = (cmd) => runs.filter((r) => r === cmd).length;

function viaExecFile(b, app, argv, opts = {}) {
  return new Promise((resolve) => {
    const realCalls = [];
    const cp = b.intercept(app, (...r) => { realCalls.push(r); const cb = r[r.length - 1]; setTimeout(() => cb(null, Buffer.from('{}'), Buffer.alloc(0)), 5); return { kill() {} }; },
      [EXE, argv, opts, (err, stdout, stderr) => resolve({ err, stdout, stderr, cp, realCalls })]);
    if (!cp) resolve({ none: true });
  });
}

(async () => {
  try {
    const b = gb.create({ execFile: fakeExecFile, now: () => clock });
    b.declare('hh', true);
    b.declare('ra', true);
    answers = { get_my_info: { stdout: me(1030, '석궁사수') }, get_inventory: { stdout: { CurrentInventoryWeight: 591.6, MaxInventoryWeight: 1030 } } };

    // TTL
    await b.read({ app: 'hh', exe: EXE, argv: ['get_my_info'] });
    clock += 4900;
    let r = await b.read({ app: 'ww', exe: EXE, argv: ['get_inventory'] });
    await b.read({ app: 'ww', exe: EXE, argv: ['get_inventory'] });
    t.check('a second read within its TTL: from the cache', r.from === 'run' && count('get_inventory') === 1, runs.join(','));
    r = await b.read({ app: 'ra', exe: EXE, argv: ['get_my_info'] });
    t.check('get_my_info 4.9 s later (another add-on): from the cache, shared', r.from === 'cache' && count('get_my_info') === 1);
    clock += 200;
    r = await b.read({ app: 'ra', exe: EXE, argv: ['get_my_info'] });
    t.check('...5.1 s after it was read: run again (minimum 5 s)', r.from === 'run' && count('get_my_info') === 2);
    // body in the key
    await b.read({ app: 'ra', exe: EXE, argv: ['get_items', 'base64:AAA'] });
    r = await b.read({ app: 'ra', exe: EXE, argv: ['get_items', 'base64:BBB'] });
    t.check('another body: another entry', r.from === 'run' && runs.filter((x) => x.startsWith('get_items')).length === 2);
    // longer TTLs
    await b.read({ app: 'sw', exe: EXE, argv: ['get_quests'] });
    clock += 20000;
    r = await b.read({ app: 'sw', exe: EXE, argv: ['get_quests'] });
    t.check('get_quests 20 s later: still the cache (30 s)', r.from === 'cache' && count('get_quests') === 1);

    // merged
    delay = 80;
    const [m1, m2, m3] = await Promise.all([1, 2, 3].map(() => b.read({ app: 'ww', exe: EXE, argv: ['get_activity'] })));
    t.check('three of the same read at once: one run, two merged', count('get_activity') === 1 && [m1, m2, m3].map((x) => x.from).sort().join() === 'merged,merged,run',
      [m1, m2, m3].map((x) => x.from).join());
    delay = 20;

    // fresh
    clock += 1000;
    r = await b.read({ app: 'ra', exe: EXE, argv: ['get_my_info'], fresh: true });
    t.check('fresh: run for real though cached', r.from === 'fresh' && count('get_my_info') === 3);
    r = await b.read({ app: 'hh', exe: EXE, argv: ['get_my_info'] });
    t.check('...its answer goes to the others', r.from === 'cache' && count('get_my_info') === 3);

    // undeclared: get_my_info / get_currencies not from the cache
    r = await b.read({ app: 'undeclared', exe: EXE, argv: ['get_my_info'] });
    t.check('an undeclared add-on: its get_my_info run for real', r.from === 'run' && count('get_my_info') === 4);
    await b.read({ app: 'undeclared', exe: EXE, argv: ['get_currencies'] });
    r = await b.read({ app: 'undeclared', exe: EXE, argv: ['get_currencies'] });
    t.check('...get_currencies too', r.from === 'run' && count('get_currencies') === 2);
    await b.read({ app: 'ww', exe: EXE, argv: ['get_inventory'] });
    r = await b.read({ app: 'undeclared', exe: EXE, argv: ['get_inventory'] });
    t.check('...other reads: the cache as for anyone', r.from === 'cache');
    r = await b.read({ app: 'ra', exe: EXE, argv: ['get_currencies'] });
    t.check('...and its answer serves a declared one', r.from === 'cache' && count('get_currencies') === 2);

    // an action clears
    const inv0 = count('get_inventory');
    b.acted('ra', 'execute_crafting', 'start');
    r = await b.read({ app: 'ww', exe: EXE, argv: ['get_inventory'] });
    t.check('an action began: the cache cleared', r.from === 'run' && count('get_inventory') === inv0 + 1);
    b.acted('ra', 'execute_crafting', 'end');
    r = await b.read({ app: 'ww', exe: EXE, argv: ['get_inventory'] });
    t.check('...and again when it ends', r.from === 'run' && count('get_inventory') === inv0 + 2);
    // an answer begun before a clear is not kept
    delay = 60;
    const pending = b.read({ app: 'ww', exe: EXE, argv: ['get_quests', 'x'] });
    await wait(10);
    b.acted('ra', 'stop_action', 'start');
    await pending;
    delay = 20;
    r = await b.read({ app: 'ww', exe: EXE, argv: ['get_quests', 'x'] });
    t.check('a read in flight when an action began: its answer not kept', r.from === 'run' && count('get_quests x') === 2);

    // a new character clears
    await b.read({ app: 'ww', exe: EXE, argv: ['get_inventory'] });
    answers.get_my_info = { stdout: me(1800, '수도사') };
    await b.read({ app: 'ra', exe: EXE, argv: ['get_my_info'], fresh: true });
    r = await b.read({ app: 'ww', exe: EXE, argv: ['get_inventory'] });
    t.check('another character in a get_my_info: everything cleared', r.from === 'run' && b.stats().flushes.character === 1, JSON.stringify(b.stats().flushes));
    r = await b.read({ app: 'hh', exe: EXE, argv: ['get_my_info'] });
    t.check('...the new character\'s answer kept', r.from === 'cache');

    // not kept: loading, error body, non-zero exit; exit 5 kept 5 s
    answers.get_my_info = { stdout: me(0, '수도사') };
    clock += 6000;
    await b.read({ app: 'ra', exe: EXE, argv: ['get_my_info'] });
    r = await b.read({ app: 'hh', exe: EXE, argv: ['get_my_info'] });
    t.check('a loading screen\'s get_my_info (zeroed weights): not kept', r.from === 'run');
    t.check('...and not taken for another character', b.stats().flushes.character === 1);
    answers.get_activity = { stdout: { error: 'blocked', message: 'x' } };
    clock += 6000;
    await b.read({ app: 'ra', exe: EXE, argv: ['get_activity'] });
    r = await b.read({ app: 'ra', exe: EXE, argv: ['get_activity'] });
    t.check('an error body: not kept', r.from === 'run');
    answers.get_quests = { code: 2, stdout: '' };
    clock += 40000;
    await b.read({ app: 'ra', exe: EXE, argv: ['get_quests'] });
    r = await b.read({ app: 'ra', exe: EXE, argv: ['get_quests'] });
    t.check('a non-zero exit (2): not kept', r.from === 'run' && r.code === 2);
    answers.status = { code: 5, stdout: '' };
    await b.read({ app: 'ra', exe: EXE, argv: ['status'] });
    clock += 4000;
    r = await b.read({ app: 'sw', exe: EXE, argv: ['status'] });
    t.check('exit 5 (the game off): kept 5 s', r.from === 'cache' && r.code === 5);
    clock += 1500;
    r = await b.read({ app: 'sw', exe: EXE, argv: ['status'] });
    t.check('...then run again', r.from === 'run');

    // the execFile stand-in (Node add-ons)
    answers.get_currencies = { stdout: { Currencies: [{ DisplayName: '정령의 날개', Amount: 100 }] } };
    clock += 10000;
    let e = await viaExecFile(b, 'ra', ['get_currencies'], { encoding: 'buffer', timeout: 5000, windowsHide: true });
    t.check('execFile of the CLI: a stand-in answers - encoding buffer -> Buffer, no error',
      !e.none && e.err === null && Buffer.isBuffer(e.stdout) && JSON.parse(e.stdout.toString()).Currencies[0].Amount === 100);
    t.check('...the stand-in emits exit (the runtime keeps it till then)', e.cp && typeof e.cp.kill === 'function' && e.cp.exitCode === 0);
    e = await viaExecFile(b, 'hh', ['get_currencies'], { windowsHide: true });
    t.check('...no encoding -> a string', typeof e.stdout === 'string' && e.stdout.includes('정령의 날개'));
    answers.get_quests = { code: 5, stdout: '' };
    clock += 40000;
    e = await viaExecFile(b, 'ra', ['get_quests'], { encoding: 'buffer' });
    t.check('...a non-zero exit: err.code = the number, err.killed false', e.err && e.err.code === 5 && e.err.killed === false);
    answers.get_altering_works = { ms: 300, stdout: '[]' };
    e = await viaExecFile(b, 'ra', ['get_altering_works'], { encoding: 'buffer', timeout: 50 });
    t.check('...past its timeout: err.killed, code null, SIGTERM (as Node\'s)', e.err && e.err.killed === true && e.err.code === null && e.err.signal === 'SIGTERM');
    e = await viaExecFile(b, 'ra', ['get_my_info'], { encoding: 'buffer', mobingiFresh: true });
    t.check('...mobingiFresh: true -> fresh', b.stats().byApp.ra.fresh >= 3, JSON.stringify(b.stats().byApp.ra));
    const before = b.stats().actions;
    e = await viaExecFile(b, 'ra', ['execute_crafting', 'base64:x'], { encoding: 'buffer', mobingiFresh: true });
    t.check('an action through execFile: the real execFile, without mobingiFresh, the cache cleared',
      e.realCalls.length === 1 && e.realCalls[0][1][0] === 'execute_crafting' && !('mobingiFresh' in e.realCalls[0][2]) && b.stats().actions === before + 1);
    t.check('not the CLI: not intercepted', b.intercept('ra', () => null, ['C:\\x\\python.exe', ['a'], {}, () => {}]) === null);
    t.check('the file name in any case / path', gb.isCli('c:\\GAMES\\mabinogimobile_cli.EXE') && !gb.isCli('MabinogiMobile_CLI.exe.bak'));

    // stats
    const s = b.stats();
    t.check('stats: totals add up, saved = (cache + merged) / total',
      s.reads.total === s.reads.run + s.reads.cache + s.reads.merged + s.reads.fresh && Math.abs(s.saved - (s.reads.cache + s.reads.merged) / s.reads.total) < 1e-9
      && s.byApp.ra.declared === true && s.byApp.undeclared.declared === false && s.byCommand.get_my_info.run >= 1, JSON.stringify(s.reads));

    // the HTTP door
    t.check('env(): nothing before the door is open', b.env('scroll-widget') === null);
    const port = await b.start();
    const env = b.env('scroll-widget');
    t.check('env(): the door, a token, the add-on', env && env.MOBINGI_GAME_BROKER === `http://127.0.0.1:${port}` && env.MOBINGI_GAME_TOKEN.length >= 32 && env.MOBINGI_GAME_APP === 'scroll-widget');
    const post = (body, headers = {}) => new Promise((resolve) => {
      const data = JSON.stringify(body);
      const req = http.request({ host: '127.0.0.1', port, method: 'POST', path: '/v1/game',
        headers: { 'content-type': 'application/json', 'x-mobingi-game-token': env.MOBINGI_GAME_TOKEN, ...headers } }, (res) => {
        let out = ''; res.setEncoding('utf8'); res.on('data', (c) => { out += c; }); res.on('end', () => { let j = null; try { j = JSON.parse(out); } catch { /* text */ } resolve({ status: res.statusCode, j }); });
      });
      req.on('error', (err) => resolve({ status: 0, err }));
      req.end(data);
    });
    answers.get_inventory = { stdout: { CurrentInventoryWeight: 600.5, MaxInventoryWeight: 1800 } };
    clock += 10000;
    let h = await post({ op: 'call', app: 'scroll-widget', exe: EXE, argv: ['get_inventory'] });
    t.check('POST call: the answer as text, from run', h.status === 200 && h.j.code === 0 && JSON.parse(h.j.stdout).CurrentInventoryWeight === 600.5 && h.j.from === 'run', JSON.stringify(h.j));
    h = await post({ op: 'call', app: 'scroll-widget', exe: EXE, argv: ['get_inventory'] });
    t.check('...again: from the cache', h.j.from === 'cache');
    h = await post({ op: 'call', app: 'scroll-widget', exe: EXE, argv: ['get_inventory'], fresh: true });
    t.check('...fresh: run', h.j.from === 'fresh');
    h = await post({ op: 'acted', app: 'scroll-widget', command: 'execute_crafting', phase: 'start' });
    const h2 = await post({ op: 'call', app: 'scroll-widget', exe: EXE, argv: ['get_inventory'] });
    t.check('POST acted: the cache cleared', h.status === 200 && h2.j.from === 'run');
    h = await post({ op: 'call', app: 'scroll-widget', exe: EXE, argv: ['execute_crafting', 'x'] });
    t.check('POST call of an action: refused (actions run in the app)', h.status === 400 && h.j.error === 'not_a_read');
    h = await post({ op: 'call', app: 'scroll-widget', exe: 'C:\\Windows\\notepad.exe', argv: ['get_inventory'] });
    t.check('POST call with another exe: refused', h.status === 400 && h.j.error === 'bad_exe');
    h = await post({ op: 'call', app: 'scroll-widget', exe: EXE, argv: ['get_inventory'] }, { 'x-mobingi-game-token': 'x'.repeat(48) });
    t.check('a wrong token: 403', h.status === 403);
    h = await post({ op: 'call', app: 'scroll-widget', exe: EXE, argv: ['get_inventory'] }, { origin: 'http://evil.example' });
    t.check('an Origin header (a browser): 403', h.status === 403);
    h = await post({ op: 'call', app: 'scroll-widget', exe: EXE, argv: ['get_inventory'] }, { host: 'localhost:1' });
    t.check('another Host: 403', h.status === 403);
    b.stop();
    t.check('env(): nothing once closed', b.env('scroll-widget') === null);

    // off
    const off = gb.create({ execFile: fakeExecFile, enabled: false });
    t.check('MOBINGI_GAME_CACHE=0 (enabled false): nothing intercepted, no env', off.intercept('ra', () => null, [EXE, ['get_my_info'], {}, () => {}]) === null && off.env('x') === null);

    // scrubEnv
    const fakeEnv = { MOBINGI_GAME_BROKER: 'http://127.0.0.1:1', MOBINGI_GAME_TOKEN: 't', MOBINGI_GAME_APP: 'x', PATH: 'p' };
    gb.scrubEnv(fakeEnv);
    t.check('scrubEnv: an inherited door gone, the rest kept', !('MOBINGI_GAME_BROKER' in fakeEnv) && !('MOBINGI_GAME_TOKEN' in fakeEnv) && !('MOBINGI_GAME_APP' in fakeEnv) && fakeEnv.PATH === 'p');
    t.check('fingerprint: as the apps (rounded weight | class), null while loading',
      gb.fingerprint(me(1030.4, '석궁사수')) === '1030|석궁사수' && gb.fingerprint(me(3.4e38, 'x')) === null && gb.fingerprint({ Vitals: { InventoryWeightMax: 1030 }, EnabledCombatJobDisplayName: { Value: '수도사' } }) === '1030|수도사');
  } catch (e) { t.fail('gamebroker', e); }
  process.exit(t.done() ? 0 : 1);
})();
