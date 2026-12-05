// gamewin-hub.js - one game-window tracker for the host and every add-on in it (user 2026-12-05, 경량화 ①).
//
// Each overlay runs its own gamewin.ps1 (Windows PowerShell, ~65 MB each); inside the host that was one for the host
// plus one per add-on, all asking Windows the same thing with the same owner (the host's process - add-ons run in it).
// Now the host runs ONE and hands each add-on a stand-in child process (runtime-inprocess.js spawn hook, the same door
// as the game broker): the add-on's code is unchanged - it writes to stdin and reads JSON lines from stdout as before.
//
// Only when the add-on's gamewin.ps1 is byte for byte the host's (same bytes = same protocol); any other copy, a hub
// that keeps failing (two deaths before a line, then 60 s), or MOBINGI_GAMEWIN_HUB=0 -> the add-on starts its own as
// before. Lines are routed:
//   window state ({"found":..})        -> everyone; a newcomer gets the last one at once (the tracker prints on change)
//   "keys on" / "keys off"             -> the tracker watches while anyone asked; {"type":"keys"} goes to those who asked
//   "front"                            -> forwarded; the next {"type":"front"} answer goes to the one who asked (FIFO)
//   "zorder <id> <hwnds>"              -> forwarded under a hub id; the answer goes back with the asker's own id
// The tracker dies after it worked -> a new one in 1 s, the stand-ins stay; dies before a line -> every stand-in
// exits with its code (the add-ons' own retry; two in a row -> the bypass). The last one gone -> the tracker stops after 5 s.
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');
const { PassThrough, Writable } = require('stream');

const GRACE_MS = 5000;
const BYPASS_MS = 60000;
const RESTART_MS = 1000;

function sha(file) {
  try { return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'); } catch { return null; }
}

// create({ spawn: the real child_process.spawn, script: the host's gamewin.ps1, owner: pid, log?(level, msg),
//          enabled?, now? }) -> { wants(file, args), child(subId), stats(), stop() }
function create(o) {
  const log = o.log || (() => {});
  const now = o.now || Date.now;
  const enabled = o.enabled !== false;
  const hostHash = sha(o.script);
  const hashes = new Map();            // script path -> sha256 (an add-on's file read once)
  const subs = new Map();              // stand-in -> { id, keys }
  let proc = null;
  let buf = '';
  let lastState = null;
  let lines = 0;                       // of the current tracker
  let deadEarly = 0;                   // trackers in a row that died before a line
  let bypassUntil = 0;
  let stopTimer = null;
  let restartTimer = null;
  let stopping = false;
  let keysOn = false;
  const fronts = [];                   // stand-ins waiting for a {"type":"front"} answer
  const zmap = new Map();              // hub id -> { sub, id }
  let zn = 0;
  const stats = { started: 0, subscribed: 0, bypassed: 0, routed: 0 };

  function ps() {
    const p = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    return fs.existsSync(p) ? p : 'powershell.exe';
  }

  // spawn(file, args, options) of an add-on: is it our tracker, and may the hub stand in?
  function wants(file, args) {
    if (!enabled || !hostHash || !Array.isArray(args)) return false;
    if (!/powershell(\.exe)?$/i.test(String(file || ''))) return false;
    const i = args.findIndex((a) => String(a).toLowerCase() === '-file');
    const script = i >= 0 ? String(args[i + 1] || '') : '';
    if (path.basename(script).toLowerCase() !== 'gamewin.ps1') return false;
    if (now() < bypassUntil) { stats.bypassed += 1; return false; }
    if (!hashes.has(script)) hashes.set(script, sha(script));
    if (hashes.get(script) !== hostHash) { stats.bypassed += 1; return false; }
    return true;
  }

  function send(cmd) {
    if (proc && proc.stdin && proc.stdin.writable) { try { proc.stdin.write(`${cmd}\n`); return true; } catch { /* gone */ } }
    return false;
  }

  function syncKeys() {
    const want = [...subs.values()].some((s) => s.keys);
    if (want !== keysOn) { keysOn = want; send(want ? 'keys on' : 'keys off'); }
  }

  function deliver(child, line) {
    if (!subs.has(child)) return;
    stats.routed += 1;
    child.stdout.write(`${line}\n`);
  }

  function onLine(line) {
    let obj;
    try { obj = JSON.parse(line); } catch { return; }
    lines += 1;
    deadEarly = 0;
    if (obj.type === 'keys') { for (const [c, s] of subs) if (s.keys) deliver(c, line); return; }
    if (obj.type === 'front') { const c = fronts.shift(); if (c) deliver(c, line); return; }
    if (obj.type === 'zorder') {
      const z = zmap.get(String(obj.id));
      if (!z) return;
      zmap.delete(String(obj.id));
      deliver(z.sub, JSON.stringify({ ...obj, id: z.id }));
      return;
    }
    lastState = line;
    for (const c of subs.keys()) deliver(c, line);
  }

  function startProc() {
    if (proc) return;
    lines = 0;
    buf = '';
    keysOn = false;
    stats.started += 1;
    const p = o.spawn(ps(), ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', o.script,
      '-Owner', String(o.owner || process.pid)], { windowsHide: true });
    proc = p;
    p.stdout.setEncoding('utf8');
    p.stdout.on('data', (chunk) => {
      buf += chunk;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (line) onLine(line);
      }
    });
    if (p.stderr) { p.stderr.setEncoding('utf8'); p.stderr.on('data', (d) => { for (const c of subs.keys()) c.stderr.write(d); }); }
    p.on('error', (e) => { for (const c of subs.keys()) c.emit('error', e); });
    p.on('exit', (code, signal) => {
      if (proc !== p) return;
      proc = null;
      lastState = null;
      fronts.length = 0;
      zmap.clear();
      // a tracker that worked and then died (one for everyone now): a new one in its place, the stand-ins stay -
      // some add-ons never restart theirs (RA, WW), and one death must not end everyone's tracking
      if (lines && subs.size && !stopping) {
        log('warn', `게임 창 추적이 끝남(${code}) — 다시 시작`);
        restartTimer = setTimeout(() => { restartTimer = null; if (subs.size && !proc) { startProc(); syncKeys(); } }, RESTART_MS);
        return;
      }
      if (!lines) {
        deadEarly += 1;
        if (deadEarly >= 2) {
          bypassUntil = now() + BYPASS_MS;
          deadEarly = 0;
          log('warn', '게임 창 추적 하나로 모으기가 두 번 연달아 바로 끝남 — 60초 동안 애드온이 각자 추적');
        }
      }
      // died before a line: every stand-in ends with it (the add-ons' own retry, or the bypass after two)
      for (const c of [...subs.keys()]) end(c, code, signal);
    });
  }

  function end(child, code = null, signal = null) {
    if (!subs.has(child)) return;
    subs.delete(child);
    const i = fronts.indexOf(child);
    if (i >= 0) fronts.splice(i, 1);
    for (const [k, z] of zmap) if (z.sub === child) zmap.delete(k);
    child.exitCode = code;
    child.signalCode = signal;
    setImmediate(() => {
      child.stdout.end();
      child.stderr.end();
      child.emit('exit', code, signal);
      child.emit('close', code, signal);
    });
    syncKeys();
    if (!subs.size && proc && !stopTimer) {
      stopTimer = setTimeout(() => {
        stopTimer = null;
        if (!subs.size && proc) { try { proc.kill(); } catch { /* gone */ } }
      }, GRACE_MS);
    }
  }

  // a stand-in child process for one subscriber (an add-on id, or 'host')
  function child(id) {
    if (stopTimer) { clearTimeout(stopTimer); stopTimer = null; }
    const c = new EventEmitter();
    c.stdout = new PassThrough();
    c.stderr = new PassThrough();
    c.exitCode = null;
    c.signalCode = null;
    c.killed = false;
    c.hub = true;
    let pending = '';
    c.stdin = new Writable({
      write(chunk, enc, done) {
        pending += chunk.toString('utf8');
        let i;
        while ((i = pending.indexOf('\n')) >= 0) {
          const l = pending.slice(0, i).trim();
          pending = pending.slice(i + 1);
          const s = subs.get(c);
          if (!s || !l) continue;
          if (l === 'keys on' || l === 'keys off') { s.keys = l === 'keys on'; syncKeys(); } else if (l === 'front') { fronts.push(c); if (!send('front')) fronts.pop(); } else if (l.startsWith('zorder ')) {
            const rest = l.slice(7).trim();
            const sp = rest.indexOf(' ');
            const theirs = sp >= 0 ? rest.slice(0, sp) : rest;
            const hubId = String(++zn);
            zmap.set(hubId, { sub: c, id: /^\d+$/.test(theirs) ? Number(theirs) : 0 });
            if (zmap.size > 200) zmap.delete(zmap.keys().next().value);
            if (!send(`zorder ${hubId} ${sp >= 0 ? rest.slice(sp + 1) : ''}`)) zmap.delete(hubId);
          }
        }
        done();
      },
    });
    c.kill = () => { if (c.exitCode === null && subs.has(c)) { c.killed = true; end(c, null, 'SIGTERM'); } return true; };
    subs.set(c, { id, keys: false });
    stats.subscribed += 1;
    startProc();
    c.pid = proc ? proc.pid : undefined;
    if (lastState) { const l = lastState; setImmediate(() => deliver(c, l)); }
    return c;
  }

  return {
    wants,
    child,
    stats: () => ({ ...stats, subscribers: [...subs.values()].map((s) => s.id), running: !!proc, pid: proc ? proc.pid : null,
      bypassing: now() < bypassUntil }),
    stop() {
      stopping = true;
      if (restartTimer) clearTimeout(restartTimer);
      if (stopTimer) clearTimeout(stopTimer);
      for (const c of [...subs.keys()]) end(c, null, 'SIGTERM'); if (proc) { try { proc.kill(); } catch { /* gone */ } } },
  };
}

module.exports = { create };
