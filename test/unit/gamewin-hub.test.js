// gamewin-hub.test.js - the one game-window tracker (경량화 ①) with a fake spawn: no PowerShell, no windows.
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
const { PassThrough } = require('stream');
const t = require('../lib/check')();
const hub = require('../../src/services/gamewin-hub');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gwhub-'));
const mk = (sub, body) => { fs.mkdirSync(path.join(dir, sub), { recursive: true }); const f = path.join(dir, sub, 'gamewin.ps1'); fs.writeFileSync(f, body); return f; };
const HOST = mk('host', 'param($Owner) # tracker v1');
const SAME = mk('a', 'param($Owner) # tracker v1');
const OTHER = mk('b', 'param($Owner) # tracker v0');
const PS = 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
const argsFor = (f) => ['-NoLogo', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', f, '-Owner', '1'];

const tick = () => new Promise((r) => setImmediate(r));

function fakeSpawn() {
  const procs = [];
  const fn = (file, args) => {
    const p = new EventEmitter();
    p.stdout = new PassThrough();
    p.stderr = new PassThrough();
    p.written = [];
    p.stdin = { writable: true, write: (s) => { p.written.push(String(s).trim()); return true; } };
    p.pid = 1000 + procs.length;
    p.killed = false;
    p.kill = () => { p.killed = true; setImmediate(() => p.emit('exit', 1, null)); return true; };
    p.say = (obj) => p.stdout.write(`${JSON.stringify(obj)}\n`);
    p.args = args;
    procs.push(p);
    return p;
  };
  fn.procs = procs;
  return fn;
}

function reader(c) {
  const got = [];
  c.stdout.setEncoding('utf8');
  let buf = '';
  c.stdout.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { got.push(JSON.parse(buf.slice(0, i))); buf = buf.slice(i + 1); } });
  return got;
}

(async () => {
  try {
    // wants: only powershell -File <gamewin.ps1 with the host's bytes>
    {
      const h = hub.create({ spawn: fakeSpawn(), script: HOST, owner: 1 });
      t.check('wants: same bytes', h.wants(PS, argsFor(SAME)));
      t.check('wants: other bytes -> own tracker', !h.wants(PS, argsFor(OTHER)));
      t.check('wants: not powershell', !h.wants('node.exe', argsFor(SAME)));
      t.check('wants: other script name', !h.wants(PS, ['-File', path.join(dir, 'a', 'x.ps1')]));
      t.check('wants: no args', !h.wants(PS, undefined));
      const off = hub.create({ spawn: fakeSpawn(), script: HOST, owner: 1, enabled: false });
      t.check('wants: disabled', !off.wants(PS, argsFor(SAME)));
    }

    // one tracker for many; state to everyone; newcomer gets the last state
    {
      const sp = fakeSpawn();
      const h = hub.create({ spawn: sp, script: HOST, owner: 42 });
      const host = h.child('host');
      const a = h.child('a');
      const gh = reader(host);
      const ga = reader(a);
      t.check('one tracker for two', sp.procs.length === 1);
      t.check('tracker owner = host pid', sp.procs[0].args.includes('42'));
      const p = sp.procs[0];
      p.say({ found: true, x: 1 });
      await tick(); await tick();
      t.check('state -> host', gh.length === 1 && gh[0].found === true);
      t.check('state -> add-on', ga.length === 1 && ga[0].x === 1);
      const b = h.child('b');
      const gb = reader(b);
      await tick(); await tick();
      t.check('newcomer gets last state', gb.length === 1 && gb[0].x === 1);
      t.check('still one tracker', sp.procs.length === 1);

      // keys: on while anyone asked; answers only to askers
      a.stdin.write('keys on\n');
      t.check('keys on forwarded once', p.written.filter((w) => w === 'keys on').length === 1);
      b.stdin.write('keys on\n');
      t.check('second keys on not repeated', p.written.filter((w) => w === 'keys on').length === 1);
      p.say({ type: 'keys', k: 1 });
      await tick(); await tick();
      t.check('keys -> askers only', ga.some((m) => m.type === 'keys') && gb.some((m) => m.type === 'keys') && !gh.some((m) => m.type === 'keys'));
      a.stdin.write('keys off\n');
      t.check('keys stay on while b asks', !p.written.includes('keys off'));
      b.stdin.write('keys off\n');
      t.check('keys off when none asks', p.written.includes('keys off'));

      // front: FIFO
      host.stdin.write('front\n');
      a.stdin.write('front\n');
      p.say({ type: 'front', n: 1 });
      p.say({ type: 'front', n: 2 });
      await tick(); await tick();
      t.check('front 1 -> first asker', gh.some((m) => m.type === 'front' && m.n === 1) && !gh.some((m) => m.type === 'front' && m.n === 2));
      t.check('front 2 -> second asker', ga.some((m) => m.type === 'front' && m.n === 2));
      t.check('front not to b', !gb.some((m) => m.type === 'front'));

      // zorder: id rewritten and restored
      a.stdin.write('zorder 7 100 200\n');
      b.stdin.write('zorder 7 300\n');
      const zs = p.written.filter((w) => w.startsWith('zorder '));
      t.check('zorder forwarded with hub ids', zs.length === 2 && zs[0] !== zs[1] && zs[0].endsWith(' 100 200') && zs[1].endsWith(' 300'), zs.join(' | '));
      const idB = zs[1].split(' ')[1];
      const idA = zs[0].split(' ')[1];
      p.say({ type: 'zorder', id: Number(idB), order: [3] });
      p.say({ type: 'zorder', id: Number(idA), order: [1, 2] });
      await tick(); await tick();
      const za = ga.find((m) => m.type === 'zorder');
      const zb = gb.find((m) => m.type === 'zorder');
      t.check('zorder answer -> a with its id', za && za.id === 7 && za.order.length === 2);
      t.check('zorder answer -> b with its id', zb && zb.id === 7 && zb.order[0] === 3);

      // kill a stand-in -> exit event, tracker stays
      let aExit = null;
      a.on('exit', (code, sig) => { aExit = [code, sig]; });
      a.kill();
      await tick(); await tick();
      t.check('stand-in kill -> exit', aExit && aExit[1] === 'SIGTERM');
      t.check('tracker stays for others', !p.killed);

      // a tracker that worked dies -> a new one in 1 s, the stand-ins stay (RA / WW never restart theirs)
      const exits = [];
      host.on('exit', (c) => exits.push(['host', c]));
      b.on('exit', (c) => exits.push(['b', c]));
      b.stdin.write('keys on\n');
      p.emit('exit', 3, null);
      await tick(); await tick();
      t.check('worked tracker death: stand-ins stay', exits.length === 0);
      await new Promise((r) => setTimeout(r, 1100));
      t.check('worked tracker death: new tracker in 1 s', sp.procs.length === 2);
      const p2 = sp.procs[1];
      t.check('new tracker: keys on again for b', p2.written.includes('keys on'));
      p2.say({ found: true, x: 9 });
      await tick(); await tick();
      t.check('new tracker: state reaches the old stand-ins', gh.some((m) => m.x === 9) && gb.some((m) => m.x === 9));

      // a tracker that dies before a line -> every stand-in exits with its code; next child starts a new tracker
      sp.procs[1].emit('exit', 0, null);
      await new Promise((r) => setTimeout(r, 1100));
      const p3 = sp.procs[2];
      p3.emit('exit', 3, null);
      await tick(); await tick();
      t.check('early death -> all stand-ins exit with code', exits.length === 2 && exits.every((e) => e[1] === 3), JSON.stringify(exits));
      const c2 = h.child('host');
      t.check('restart -> new tracker', sp.procs.length === 4);
      const g2 = reader(c2);
      await tick();
      t.check('no stale state after restart', g2.length === 0);
      t.check('stats', h.stats().started === 4 && h.stats().running === true && h.stats().subscribers.join() === 'host');
      h.stop();
      await tick(); await tick();
      t.check('stop kills tracker', sp.procs[3].killed);
      await new Promise((r) => setTimeout(r, 1100));
      t.check('no restart after stop', sp.procs.length === 4);
    }

    // two early deaths in a row -> 60 s bypass
    {
      let clock = 1000;
      const sp = fakeSpawn();
      const logs = [];
      const h = hub.create({ spawn: sp, script: HOST, owner: 1, now: () => clock, log: (l, m) => logs.push(m) });
      h.child('a');
      sp.procs[0].emit('exit', 1, null);
      await tick();
      t.check('one early death: still hub', h.wants(PS, argsFor(SAME)));
      h.child('a');
      sp.procs[1].emit('exit', 1, null);
      await tick();
      t.check('two early deaths: bypass', !h.wants(PS, argsFor(SAME)) && h.stats().bypassing && logs.length === 1);
      clock += 60001;
      t.check('bypass ends after 60 s', h.wants(PS, argsFor(SAME)));
      // a line resets the count
      h.child('a');
      sp.procs[2].say({ found: false });
      await tick();
      sp.procs[2].emit('exit', 1, null);
      await tick();
      h.child('a');
      sp.procs[3].emit('exit', 1, null);
      await tick();
      t.check('death after a line does not count', h.wants(PS, argsFor(SAME)));
    }

    // last subscriber gone -> tracker stops after the grace; a newcomer within it keeps it
    {
      const sp = fakeSpawn();
      const h = hub.create({ spawn: sp, script: HOST, owner: 1 });
      const a = h.child('a');
      a.kill();
      await tick();
      t.check('grace: not killed at once', !sp.procs[0].killed);
      const b = h.child('b');
      t.check('newcomer within grace reuses tracker', sp.procs.length === 1);
      b.kill();
      await new Promise((r) => setTimeout(r, 5200));
      t.check('grace over -> tracker killed', sp.procs[0].killed);
    }
  } catch (e) {
    t.fail('suite', e);
  }
  fs.rmSync(dir, { recursive: true, force: true });
  process.exit(t.done() ? 0 : 1);
})();
