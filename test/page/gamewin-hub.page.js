// The one game-window tracker inside the real in-process runtime (경량화 ①, user 2026-12-05): a made-up add-on, installed
// from the local feed, spawns "powershell -File gamewin.ps1" the way the overlays do. With the host's bytes it gets a
// stand-in from the hub (no PowerShell of its own): the tracker's state reaches it, the runtime charges it as its
// process, and off ends the stand-in (the hub's tracker stops after its grace). With other bytes: its own process, as
// before. The hub runs on a fake spawn here - no PowerShell at all. Offscreen (page-app), nothing on screen.
'use strict';

const { app } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
const { PassThrough } = require('stream');
const t = require('../lib/check')();
const { keypair } = require('../lib/testsign');
const feedserver = require('../lib/feedserver');
const fakerelease = require('../lib/fakerelease');
const servicesLib = require('../../src/services');
const gamewinHub = require('../../src/services/gamewin-hub');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const DEMO = `'use strict';
const { app } = require('electron');
const cp = require('node:child_process');
global.__gw = { lines: [], hub: null, exit: null, own: null };
app.whenReady().then(() => {
  const p = cp.spawn('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
    '-File', global.__gwScript, '-Owner', String(process.pid)], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
  global.__gw.hub = p.hub === true;
  global.__gw.own = p;
  p.stdin.on('error', () => {});
  p.on('error', () => {});
  p.stdout.setEncoding('utf8');
  p.stdout.on('data', (d) => { global.__gw.lines.push(d); });
  p.on('exit', (code, sig) => { global.__gw.exit = [code, sig]; });
  p.stdin.write('keys on\\n');
});
`;

app.on('window-all-closed', () => {});

app.whenReady().then(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'addon-gwhub-'));
  const server = await feedserver.start();
  try {
    const hostScript = path.join(tmp, 'host', 'gamewin.ps1');
    const sameScript = path.join(tmp, 'same', 'gamewin.ps1');
    const otherScript = path.join(tmp, 'other', 'gamewin.ps1');
    for (const [f, body] of [[hostScript, '# tracker v1'], [sameScript, '# tracker v1'], [otherScript, 'exit 0']]) {
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fs.writeFileSync(f, body);
    }
    const procs = [];
    const fakeSpawn = () => {
      const p = new EventEmitter();
      p.stdout = new PassThrough();
      p.stderr = new PassThrough();
      p.written = [];
      p.stdin = { writable: true, write: (s) => { p.written.push(String(s).trim()); return true; } };
      p.pid = 4242;
      p.kill = () => { p.killed = true; setImmediate(() => p.emit('exit', 1, null)); return true; };
      procs.push(p);
      return p;
    };
    const hub = gamewinHub.create({ spawn: fakeSpawn, script: hostScript, owner: process.pid });

    const key = keypair();
    const rel = fakerelease.create({ server, key, tmp });
    rel.directory({ 'demo-gw': { name: '시험 추적', main: 'src/main.js', min_host: '0.1.0', permissions: ['overlay'] } });
    rel.publish('demo-gw', '1.0.0', { main: DEMO, electron: process.versions.electron });
    const s = servicesLib.create({ dataDir: path.join(tmp, 'data'), impl: 'feed', test: server.base, publicKey: key.publicKey });
    s.runtime.setGameWinHub(hub);
    await s.source.refresh();
    const entry = () => s.source.list().apps.find((a) => a.id === 'demo-gw');
    t.check('installed from the feed', (await s.installer.install(entry(), {})).ok);

    // the host's bytes -> a stand-in, no process of its own
    global.__gwScript = sameScript;
    let r = await s.runtime.start(entry(), {});
    await wait(200);
    t.check('same bytes: started, a stand-in from the hub', r.ok && global.__gw.hub === true && procs.length === 1, JSON.stringify([r, global.__gw.hub, procs.length]));
    t.check('...charged to it as its process', s.runtime.state('demo-gw').processes === 1, JSON.stringify(s.runtime.state('demo-gw')));
    t.check('...its "keys on" reached the one tracker', procs[0].written.includes('keys on'));
    procs[0].stdout.write('{"found":true,"rect":[0,0,10,10]}\n');
    await wait(100);
    t.check('...the tracker\'s state reaches it', global.__gw.lines.join('').includes('"found":true'));
    t.check('...the hub lists it', hub.stats().subscribers.includes('demo-gw'));

    r = await s.runtime.stop('demo-gw');
    await wait(200);
    t.check('off: the stand-in ended (exit seen), reclaimed', r.ok && global.__gw.exit && r.left.processes === 1, JSON.stringify(r));
    t.check('...off the hub, nothing of it left', hub.stats().subscribers.length === 0 && s.runtime.state('demo-gw').processes === 0);
    await wait(5300);
    t.check('...the tracker stops after its grace (no one left)', procs[0].killed === true);

    // other bytes -> its own process, as before
    global.__gwScript = otherScript;
    r = await s.runtime.start(entry(), {});
    await wait(300);
    t.check('other bytes: its own process (not the hub)', r.ok && global.__gw.hub === false && procs.length === 1 && hub.stats().bypassed >= 1, JSON.stringify([global.__gw.hub, procs.length, hub.stats()]));
    await s.runtime.stop('demo-gw');
    hub.stop();
  } catch (e) {
    t.fail('exception', e);
  }
  await server.close();
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* in use */ }
  app.exit(t.done() ? 0 : 1);
});
