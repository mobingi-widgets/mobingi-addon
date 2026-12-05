// The game connector's broker (docs/game-broker-design.md, user 2026-12-05: "minimum 5 s"): the add-ons running in this
// host share their free reads of MabinogiMobile_CLI.exe. A standalone app never comes here - it calls the CLI itself.
//
// - Node add-ons: the runtime (runtime-inprocess.js) gives each add-on its own child_process; its execFile of a file
//   named MabinogiMobile_CLI.exe comes here (intercept()). A free read in READS is answered by the broker; anything else
//   (execute_*, stop_action, complete_altering_work, ...) runs for real as before, and clears the cache at its start and end.
// - Child processes of an add-on (scroll-widget's Python feed.py): env() - MOBINGI_GAME_BROKER (http://127.0.0.1:<port>),
//   MOBINGI_GAME_TOKEN, MOBINGI_GAME_APP - put by the runtime into that child's env only, never into this process's own
//   (a host restarted by its updater inherits this process's env: restart-env, 2026-12-03). POST /v1/game
//   { op: 'call', argv: [command, body?], fresh? } -> { code, stdout, stderr, from } | { op: 'acted', command, phase }.
//
// The cache: key = command + body as sent; READS only; the same read already running is joined (merged); an answer is
// kept for TTL[command] seconds (at least 5); `fresh` skips the cache (the answer still goes in for the others). Not
// kept: a non-zero exit (but 5 - the game or its agent option off - for 5 s), a body with error / rejected, a loading
// screen's answer (bag weight 0 / FLT_MAX). Everything goes when an action starts or ends, and when the character read
// in a passing get_my_info changes (bag max weight | combat class - as the apps' fingerprints). An add-on that has not
// declared `"mobingi": { "gameCache": 1 }` in its package.json (= it marks its must-be-fresh reads) gets its
// get_my_info / get_currencies merged only, never answered from the cache.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { EventEmitter } = require('events');
const { PassThrough } = require('stream');

const EXE_NAME = 'mabinogimobile_cli.exe';
const TTL = {
  get_my_info: 5, get_inventory: 5, get_items: 5, get_currencies: 5, get_activity: 5, status: 5, get_near_npcs: 5, get_near_pcs: 5,
  get_altering_works: 15,
  get_quests: 30, get_current_environment: 30,
  get_daily_missions: 60, get_weekly_missions: 60, get_social_actions: 60, get_music_scores: 60, get_instruments: 60,
  get_craftable_items: 300, get_alterable_items: 300, get_gatherable_items: 300,
};
const READS = new Set(Object.keys(TTL));
const DECLARE = new Set(['get_my_info', 'get_currencies']);    // cached for a declared add-on only (it marks its fresh reads)
const CLOSED_TTL = 5;                                             // exit 5: the game or its agent option off
const READ_TIMEOUT = 60000;
const MAX_ENTRIES = 300;
const MAX_BODY = 64 * 1024;
const ENV_KEYS = ['MOBINGI_GAME_BROKER', 'MOBINGI_GAME_TOKEN', 'MOBINGI_GAME_APP'];

function isCli(file) {
  return typeof file === 'string' && path.basename(file).toLowerCase() === EXE_NAME;
}

// the character in a get_my_info body: "<bag max weight>|<class>", null while loading (as the apps' fingerprints)
function fingerprint(v) {
  if (!v || typeof v !== 'object') return null;
  const weight = (v.Vitals || {}).InventoryWeightMax;
  let job = v.EnabledCombatJobDisplayName;
  if (job && typeof job === 'object') job = job.Value;
  if (!job || typeof weight !== 'number' || !(weight >= 100 && weight <= 100000)) return null;
  return `${Math.round(weight)}|${job}`;
}

// a loading screen's answer: zeroed or FLT_MAX bag weights
function loading(command, v) {
  const odd = (x) => typeof x === 'number' && !(x > 0 && x < 1e7);
  if (command === 'get_my_info') return fingerprint(v) === null;
  if (command === 'get_inventory') return !v || odd(v.MaxInventoryWeight ?? v.MaxInventoryWeightAsDecimal) || odd(v.CurrentInventoryWeight ?? v.CurrentInventoryWeightAsDecimal);
  return false;
}

function parse(buf) {
  try { return JSON.parse(Buffer.from(buf || '').toString('utf8').trim()); } catch { return undefined; }
}

// create({ execFile (the real one), lastPath?, now?, log?(level, msg, detail), enabled? }) -> the broker
function create(o = {}) {
  const execFile = o.execFile || require('child_process').execFile;
  const now = o.now || Date.now;
  const log = o.log || (() => {});
  const lastPath = o.lastPath || path.join(process.env.LOCALAPPDATA || os.homedir(), 'MabinogiMobileCLI', 'last-response.json');
  const enabled = o.enabled !== false;
  const declared = new Map();         // add-on id -> true when its package.json declares gameCache 1
  const cache = new Map();            // key -> { at, code, stdout, stderr, app, ttl }
  const inflight = new Map();         // key -> { promise, gen }
  let gen = 0;                        // bumped by every clear: an answer begun before it is not kept
  let who = null;
  let srv = null;
  let port = 0;
  const token = crypto.randomBytes(24).toString('hex');
  const st = { since: new Date(now()).toISOString(), reads: { total: 0, run: 0, cache: 0, merged: 0, fresh: 0 }, actions: 0,
    flushes: { action: 0, character: 0 }, last: null, byCommand: {}, byApp: {} };

  const bump = (app, command, kind) => {
    st.reads.total += 1; st.reads[kind] += 1;
    const c = st.byCommand[command] || (st.byCommand[command] = { run: 0, cache: 0, merged: 0, fresh: 0 });
    c[kind] += 1;
    const a = appStat(app);
    a[kind] += 1;
  };
  function appStat(app) {
    const id = app || '?';
    return st.byApp[id] || (st.byApp[id] = { run: 0, cache: 0, merged: 0, fresh: 0, actions: 0, declared: declared.get(id) === true });
  }

  function clear(reason) {
    gen += 1;
    cache.clear();
    inflight.clear();
    if (reason) { st.flushes[reason] = (st.flushes[reason] || 0) + 1; st.last = { reason, at: new Date(now()).toISOString() }; }
  }

  function ttlFor(command, app) {
    if (DECLARE.has(command) && declared.get(app) !== true) return 0;
    return TTL[command] || 0;
  }

  // run the CLI for real -> { code, stdout, stderr, killed }
  function run(exe, argv, timeout) {
    const started = now();
    return new Promise((resolve) => {
      execFile(exe, argv, { windowsHide: true, timeout, encoding: 'buffer', maxBuffer: 64 << 20 }, (err, stdout, stderr) => {
        let out = Buffer.from(stdout || '');
        const code = err ? (typeof err.code === 'number' ? err.code : (err.code === 'ENOENT' ? 'ENOENT' : 1)) : 0;
        // a big answer: stdout empty, the body in last-response.json (written for this call - not older than its start)
        if (code === 0 && out.toString('utf8').trim() === '') {
          try {
            if (fs.statSync(lastPath).mtimeMs >= started - 1000) out = fs.readFileSync(lastPath);
          } catch { /* none */ }
        }
        resolve({ code, stdout: out, stderr: Buffer.from(stderr || ''), killed: !!(err && err.killed), error: err && !err.killed && typeof err.code !== 'number' ? err : null });
      });
    });
  }

  function keep(command, key, r, app, g) {
    if (g !== gen || r.killed || r.error) return;
    let ttl = TTL[command] || 0;
    if (r.code === 5) ttl = CLOSED_TTL;
    else if (r.code !== 0) return;
    else {
      const v = parse(r.stdout);
      if (v === undefined || v === null) return;
      if (v && typeof v === 'object' && !Array.isArray(v) && (v.error || v.status === 'rejected')) return;
      if (loading(command, v)) return;
      if (command === 'get_my_info') {
        const fp = fingerprint(v);
        if (who !== null && fp !== who) { clear('character'); who = fp; return keep(command, key, r, app, gen); }
        who = fp;
      }
    }
    if (cache.size >= MAX_ENTRIES) cache.delete(cache.keys().next().value);
    cache.set(key, { at: now(), code: r.code, stdout: r.stdout, stderr: r.stderr, app, ttl });
  }

  // a free read through the broker -> Promise<{ code, stdout, stderr, killed, from: 'run'|'cache'|'merged'|'fresh' }>
  async function read({ app, exe, argv, fresh = false, timeout = READ_TIMEOUT }) {
    const command = argv[0];
    const key = argv.join('\u0000');
    if (!fresh) {
      const hit = cache.get(key);
      const ttl = hit ? (hit.code === 5 ? hit.ttl : ttlFor(command, app)) : 0;
      if (hit && now() - hit.at < ttl * 1000) {
        bump(app, command, 'cache');
        return { code: hit.code, stdout: hit.stdout, stderr: hit.stderr, killed: false, from: 'cache' };
      }
      const f = inflight.get(key);
      if (f) { bump(app, command, 'merged'); return { ...(await f.promise), from: 'merged' }; }
    }
    bump(app, command, fresh ? 'fresh' : 'run');
    const g = gen;
    const promise = run(exe, argv, timeout).then((r) => { keep(command, key, r, app, g); return r; });
    const mine = { promise, gen: g };
    inflight.set(key, mine);
    try {
      return { ...(await promise), from: fresh ? 'fresh' : 'run' };
    } finally {
      if (inflight.get(key) === mine) inflight.delete(key);
    }
  }

  function acted(app, command, phase) {
    if (phase === 'start') { st.actions += 1; appStat(app).actions += 1; }
    clear('action');
  }

  // ---- the Node add-ons: child_process.execFile of the CLI (runtime-inprocess.js) -> a ChildProcess (stand-in or real)
  function intercept(app, realExecFile, args) {
    const [file, ...rest] = args;
    let argv = Array.isArray(rest[0]) ? rest.shift() : [];
    let opts = rest[0] && typeof rest[0] === 'object' ? rest.shift() : {};
    const cb = typeof rest[0] === 'function' ? rest[0] : null;
    argv = argv.map(String);
    opts = opts || {};
    const command = argv[0];
    if (!enabled || !isCli(file) || !command) return null;
    if (!READS.has(command)) {
      // an action (or anything not a known read): for real, the cache cleared at its start and its end
      acted(app, command, 'start');
      const { mobingiFresh, ...real } = opts;
      const cp = realExecFile(file, argv, real, (...r) => { acted(app, command, 'end'); if (cb) cb(...r); });
      return cp;
    }
    return standIn(app, file, argv, opts, cb);
  }

  function standIn(app, file, argv, opts, cb) {
    const cp = new EventEmitter();
    cp.stdout = new PassThrough();
    cp.stderr = new PassThrough();
    cp.stdin = new PassThrough();
    cp.pid = undefined;
    cp.exitCode = null;
    cp.signalCode = null;
    cp.killed = false;
    let done = false;
    const enc = opts.encoding && opts.encoding !== 'buffer' ? opts.encoding : (opts.encoding === 'buffer' ? null : 'utf8');
    const out = (b) => (enc ? Buffer.from(b).toString(enc) : Buffer.from(b));
    const finish = (err, stdout, stderr, code, signal) => {
      if (done) return;
      done = true;
      cp.exitCode = code;
      cp.signalCode = signal;
      setImmediate(() => {
        cp.stdout.end(stdout); cp.stderr.end(stderr);
        cp.emit('exit', code, signal);
        if (cb) cb(err, out(stdout), out(stderr));
        cp.emit('close', code, signal);
      });
    };
    const failed = (code, signal, killed, stderr) => {
      const e = new Error(`Command failed: ${file} ${argv.join(' ')}\n${Buffer.from(stderr || '').toString('utf8')}`);
      e.code = code; e.killed = killed; e.signal = signal; e.cmd = `${file} ${argv.join(' ')}`;
      return e;
    };
    cp.kill = (signal = 'SIGTERM') => {
      if (done) return false;
      cp.killed = true;
      finish(failed(null, signal, true, ''), Buffer.alloc(0), Buffer.alloc(0), null, signal);
      return true;
    };
    const timeout = opts.timeout > 0 ? opts.timeout : 0;
    const timer = timeout ? setTimeout(() => cp.kill('SIGTERM'), timeout) : null;
    read({ app, exe: file, argv, fresh: opts.mobingiFresh === true, timeout: timeout || READ_TIMEOUT }).then((r) => {
      if (timer) clearTimeout(timer);
      if (r.error) { finish(r.error, Buffer.alloc(0), Buffer.alloc(0), null, null); return; }
      if (r.killed) { finish(failed(null, 'SIGTERM', true, r.stderr), r.stdout, r.stderr, null, 'SIGTERM'); return; }
      finish(r.code === 0 ? null : failed(r.code, null, false, r.stderr), r.stdout, r.stderr, r.code, null);
    }, (e) => { if (timer) clearTimeout(timer); finish(e, Buffer.alloc(0), Buffer.alloc(0), 1, null); });
    return cp;
  }

  // ---- the HTTP door for an add-on's child processes (scroll-widget's Python)
  function start() {
    if (!enabled || srv) return Promise.resolve(port);
    srv = http.createServer((req, res) => {
      const answer = (status, body) => { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(body)); };
      if (req.method !== 'POST' || req.url !== '/v1/game') return answer(404, { error: 'not_found' });
      if (req.headers.origin || req.headers.host !== `127.0.0.1:${port}`) return answer(403, { error: 'forbidden' });
      const t = String(req.headers['x-mobingi-game-token'] || '');
      if (t.length !== token.length || !crypto.timingSafeEqual(Buffer.from(t), Buffer.from(token))) return answer(403, { error: 'forbidden' });
      const chunks = [];
      let size = 0;
      req.on('data', (c) => { size += c.length; if (size > MAX_BODY) { req.destroy(); } else chunks.push(c); });
      req.on('end', async () => {
        let m;
        try { m = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return answer(400, { error: 'bad_json' }); }
        const app = String(m.app || req.headers['x-mobingi-game-app'] || '?');
        if (m.op === 'acted') { acted(app, String(m.command || ''), m.phase === 'start' ? 'start' : 'end'); return answer(200, { ok: true }); }
        if (m.op !== 'call' || !Array.isArray(m.argv) || !m.argv.length) return answer(400, { error: 'bad_request' });
        const argv = m.argv.map(String);
        if (!READS.has(argv[0])) return answer(400, { error: 'not_a_read' });       // actions run in the app itself
        const exe = typeof m.exe === 'string' && isCli(m.exe) ? m.exe : null;
        if (!exe) return answer(400, { error: 'bad_exe' });
        const r = await read({ app, exe, argv, fresh: m.fresh === true });
        if (r.error) return answer(200, { code: null, error: String(r.error.code || r.error.message), stdout: '', stderr: '' });
        answer(200, { code: r.killed ? null : r.code, killed: r.killed, stdout: r.stdout.toString('utf8'), stderr: r.stderr.toString('utf8'), from: r.from });
      });
    });
    srv.requestTimeout = 0;
    srv.timeout = 0;
    return new Promise((resolve, reject) => {
      srv.once('error', (e) => { log('warn', `중개 창구를 열지 못함: ${e.message}`); srv = null; reject(e); });
      srv.listen(0, '127.0.0.1', () => { port = srv.address().port; log('info', `게임 조회 중개 켜짐 (127.0.0.1:${port})`); resolve(port); });
    });
  }

  function stop() { if (srv) { try { srv.close(); } catch { /* closed */ } srv = null; port = 0; } }

  // what an add-on's child process gets in its env (only while the door is open)
  function env(app) {
    if (!enabled || !srv || !port) return null;
    return { MOBINGI_GAME_BROKER: `http://127.0.0.1:${port}`, MOBINGI_GAME_TOKEN: token, MOBINGI_GAME_APP: String(app) };
  }

  function declare(app, on) {
    declared.set(app, on === true);
    if (st.byApp[app]) st.byApp[app].declared = on === true;
  }

  function stats() {
    const total = st.reads.total;
    return { enabled, since: st.since, entries: cache.size, reads: { ...st.reads }, saved: total ? (st.reads.cache + st.reads.merged) / total : 0,
      actions: st.actions, flushes: { ...st.flushes }, last: st.last,
      byCommand: JSON.parse(JSON.stringify(st.byCommand)), byApp: JSON.parse(JSON.stringify(st.byApp)) };
  }

  return { intercept, read, acted, start, stop, env, declare, stats, clear: () => clear(null), port: () => port, enabled };
}

// a host's own env must not carry another host's broker (a host restarted by its updater inherits the old one's env)
function scrubEnv(env = process.env) {
  for (const k of ENV_KEYS) delete env[k];
}

module.exports = { create, isCli, fingerprint, scrubEnv, TTL, READS, ENV_KEYS };
