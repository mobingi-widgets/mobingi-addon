// swapload.js - what 모두 업데이트 costs the PC, add-on by add-on (user 2026-12-05: "엄청난 스터터링" at every swap).
// Not a test: a measurement. The host (the real services against a local signed feed, every window offscreen through
// test/lib/page-app) with REAL add-on releases (dist/release app zips, their real manifests from the installed host's
// feed cache): the old versions installed and on, then the new ones published and 모두 업데이트. Every step's moment
// goes to <out>.steps.jsonl (t, id, step, text) - lined up afterwards with tools/dev/startload.ps1's 1 s samples.
//   electron test/lib/page-app test/perf/swapload.page.js (not under test/page: run.js does not pick it up) --out <file> [--apps a:old:new,...] [--settle 20]
// Each add-on's data folder is new (temp) with its notice agreed - nothing of the user's is read or written.
'use strict';

const { app } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { keypair } = require('../lib/testsign');
const feedserver = require('../lib/feedserver');
const fakerelease = require('../lib/fakerelease');

const arg = (name, def) => { const i = process.argv.indexOf(`--${name}`); return i >= 0 ? process.argv[i + 1] : def; };
const OUT = arg('out', path.join(os.tmpdir(), `swapload-${Date.now()}`));
const SETTLE = Number(arg('settle', '20')) * 1000;
const APPS = arg('apps', 'mangho-scanner:1.20.0:1.21.0,homework-helper:1.3.0:1.3.1,weight-widget:1.3.0:1.3.1')
  .split(',').map((s) => { const [id, from, to] = s.split(':'); return { id, from, to }; });
const WS = path.resolve(__dirname, '..', '..', '..', '..', 'mobingi');
const REL = path.join(WS, 'dist', 'release');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const stepsFile = `${OUT}.steps.jsonl`;
const mark = (o) => fs.appendFileSync(stepsFile, `${JSON.stringify({ t: new Date().toISOString(), ...o })}\n`);

app.on('window-all-closed', () => {});

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'swapload-'));
  const server = await feedserver.start();
  const key = keypair();
  const rel = fakerelease.create({ server, key, tmp });
  const cache = JSON.parse(fs.readFileSync(path.join(process.env.APPDATA, 'mobingi-addon', 'feed-cache.json'), 'utf8'));
  const dir = {};
  for (const a of APPS) {
    const m = cache.apps.find((x) => x.id === a.id);
    if (!m) throw new Error(`no manifest: ${a.id}`);
    dir[a.id] = { name: m.name, summary: m.summary, main: m.main, min_host: m.min_host, permissions: m.permissions, hosts: m.hosts, early: m.early };
  }
  rel.directory(dir);
  const E = process.versions.electron;
  const zipOf = (id, v) => fs.readFileSync(path.join(REL, id, v, `${id}-${v}-app.zip`));
  for (const a of APPS) rel.publish(a.id, a.from, { zipBytes: zipOf(a.id, a.from), electron: E });
  const DATA = path.join(tmp, 'data');
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(path.join(DATA, 'host.json'), JSON.stringify({ notice: 99 }));
  for (const a of APPS) {
    const d = path.join(DATA, 'addon-data', a.id);
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, 'overlay.json'), JSON.stringify({ notice: 99, noticeAt: new Date().toISOString() }));
  }
  Object.assign(process.env, {
    MOBINGI_ADDON_DATA: DATA, MOBINGI_ADDON_IMPL: 'feed', MOBINGI_ADDON_FEED_BASE: server.base, MOBINGI_ADDON_PUBKEY: key.publicKey,
    MOBINGI_ADDON_APPDATA: path.join(tmp, 'appdata-electron'), MOBINGI_ADDON_DELAY: '0',
  });
  const updater = require('../../src/shared/updater');
  updater.handOver = async () => {};
  const host = require('../../src/main.js');
  await app.whenReady();
  const row = (id) => host.list().apps.find((a) => a.id === id);
  try {
    await wait(1500);
    mark({ id: '-', step: 'install-start' });
    for (const a of APPS) {
      const r = await host.act('install', a.id, { run: true });
      mark({ id: a.id, step: 'installed', ok: r.ok, why: r.why || null });
    }
    mark({ id: '-', step: 'settle', ms: SETTLE });
    await wait(SETTLE);
    for (const a of APPS) rel.publish(a.id, a.to, { zipBytes: zipOf(a.id, a.to), electron: E });
    await host.refreshList();
    const last = {};
    const poll = setInterval(() => {
      for (const a of APPS) {
        const j = row(a.id).job;
        const k = j ? `${j.step}|${/%/.test(j.text || '') ? '' : j.text}` : 'idle';
        if (last[a.id] !== k) { last[a.id] = k; mark({ id: a.id, step: j ? j.step : 'idle', text: j ? j.text : '' }); }
      }
    }, 50);
    mark({ id: '-', step: 'update-all' });
    const ids = await host.updateAll('swapload');
    mark({ id: '-', step: 'queued', ids });
    for (let i = 0; i < 1200 && APPS.some((a) => row(a.id).job); i += 1) await wait(100);
    clearInterval(poll);
    mark({ id: '-', step: 'all-done', versions: APPS.map((a) => `${a.id}@${host.services.runtime.state(a.id).version}:${host.services.runtime.state(a.id).running}`) });
    await wait(SETTLE);
    mark({ id: '-', step: 'end' });
  } catch (e) {
    mark({ id: '-', step: 'error', why: String((e && e.stack) || e) });
  }
  await server.close();
  app.exit(0);
})();
