// The agent window in the host (user 2026-12-02): src/main.js with the real services against a local signed feed, the
// add-ons in this process; the real CLI (shared/mobingi-agent.cmd, PowerShell) against the host's endpoint in a
// temporary folder (MOBINGI_ADDON_DATA/agent - never the real %APPDATA%):
// - host addons / addon.install (on after it) / an add-on's own command through the host (it registered, no port of its own)
// - the add-on's update.* answered by the host; addon.check sees a new version, addon.update all installs it, still on
// - addon.disable -> its commands: not_running with the hint; addon.enable -> back
// - addon.remove without --yes: needs_yes and nothing removed; with --yes --purge on: gone with its data
// - the host's own info / log; every call in the host's (or the add-on's) app log as 에이전트
'use strict';

const { app } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const t = require('../lib/check')();
const { keypair } = require('../lib/testsign');
const feedserver = require('../lib/feedserver');
const fakerelease = require('../lib/fakerelease');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const SHARED = path.join(__dirname, '..', '..', 'src', 'shared');
const CLI = path.join(SHARED, 'mobingi-agent.cmd');
// an add-on with an agent window of its own: the host's agent.js (same file in every app), one command
const ADDON = (v) => `'use strict';
const { app } = require('electron');
const agent = require(${JSON.stringify(path.join(SHARED, 'agent.js'))});
app.whenReady().then(() => {
  agent.create({ app: 'demo-agent', name: '시험 창구', version: '${v}', log: () => {},
    commands: [{ name: 'ping', kind: 'read', summary: '응답', handler: async () => ({ pong: '${v}' }) }] }).start();
});
`;

app.on('window-all-closed', () => {});

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'addon-agent-'));
  const server = await feedserver.start();
  const key = keypair();
  const rel = fakerelease.create({ server, key, tmp });
  rel.directory({ 'demo-agent': { name: '시험 창구', main: 'src/main.js', min_host: '0.1.0', permissions: ['overlay'] } });
  rel.publish('demo-agent', '1.0.0', { main: ADDON('1.0.0'), electron: process.versions.electron });
  const DATA = path.join(tmp, 'data');
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(path.join(DATA, 'host.json'), JSON.stringify({ notice: 99 }));
  Object.assign(process.env, {
    MOBINGI_ADDON_DATA: DATA, MOBINGI_ADDON_IMPL: 'feed', MOBINGI_ADDON_FEED_BASE: server.base, MOBINGI_ADDON_PUBKEY: key.publicKey,
    MOBINGI_ADDON_FAKE_GAME: '100,100,1280,720', MOBINGI_ADDON_APPDATA: path.join(tmp, 'appdata-electron'), MOBINGI_ADDON_DELAY: '0',
    MOBINGI_ADDON_LOGIN_FILE: path.join(tmp, 'login.json'),
  });
  const AGENT_DIR = path.join(DATA, 'agent');
  // the host is a source copy (a .git above): its endpoint is a developer copy's - the CLI picks it with --dev
  function cli(args) {
    return new Promise((resolve) => {
      const line = `""${CLI}" ${[...args, '--dev', '--by', '시험'].map((a) => (/[\s"]/.test(a) ? `"${a}"` : a)).join(' ')}"`;
      const p = spawn('cmd.exe', ['/d', '/s', '/c', line], { env: { ...process.env, MOBINGI_AGENT_DIR: AGENT_DIR }, windowsVerbatimArguments: true, windowsHide: true });
      let out = ''; let err = '';
      p.stdout.setEncoding('utf8'); p.stderr.setEncoding('utf8');
      p.stdout.on('data', (c) => { out += c; }); p.stderr.on('data', (c) => { err += c; });
      const timer = setTimeout(() => p.kill(), 120000);
      p.on('close', (code) => { clearTimeout(timer); let j = null; try { j = JSON.parse(out.trim()); } catch { /* text */ } resolve({ code, out, err, j }); });
      p.stdin.end('');
    });
  }
  const host = require('../../src/main.js');
  await app.whenReady();
  try {
    for (let i = 0; i < 100 && !(host.agent() && host.agent().file() && fs.existsSync(host.agent().file())); i++) await wait(100);
    t.check('the host opened its endpoint under the given folder (not the real %APPDATA%)', !!host.agent() && host.agent().file().startsWith(AGENT_DIR), host.agent() && host.agent().file());
    const ep = JSON.parse(fs.readFileSync(host.agent().file(), 'utf8'));
    t.check('...a host, a developer copy (this checkout)', ep.kind === 'host' && ep.install === 'dev' && ep.program === 'mobingi-addon');

    let r = await cli(['host', 'addons', '--json']);
    const a0 = r.j && r.j.result.find((a) => a.id === 'demo-agent');
    t.check('host addons: the add-on, not installed, its latest version', r.code === 0 && a0 && a0.installed === null && a0.latest === '1.0.0' && !a0.running, r.out + r.err);
    r = await cli(['demo-agent', 'ping', '--json']);
    t.check('its commands before it is installed: not_running, the install hint', r.code === 5 && r.j.error === 'not_running' && /addon\.install demo-agent/.test(r.j.hint), r.out);

    r = await cli(['host', 'addon.install', 'demo-agent', '--json']);
    t.check('addon.install: installed and on', r.code === 0 && r.j.result.addon.installed === '1.0.0' && r.j.result.addon.running === true, r.out + r.err);
    await wait(800);
    r = await cli(['demo-agent', 'ping', '--json']);
    t.check('...its own command through the host (registered, no port of its own)', r.code === 0 && r.j.result.pong === '1.0.0', r.out + r.err);
    const eps = fs.readdirSync(path.join(AGENT_DIR, 'endpoints'));
    t.check('...one endpoint file only (the host\'s)', eps.length === 1, eps.join(','));
    r = await cli(['apps']);
    t.check('apps: the host and its add-on, on', r.code === 0 && r.out.includes('mobingi-addon') && /demo-agent .*켜짐/.test(r.out), r.out);

    rel.publish('demo-agent', '1.1.0', { main: ADDON('1.1.0'), electron: process.versions.electron });
    r = await cli(['demo-agent', 'update.check', '--json']);
    t.check('the add-on\'s update.check: the host\'s addon.check, the new version seen', r.code === 0 && r.j.command === 'addon.check' && r.j.result[0].update === true && r.j.result[0].latest === '1.1.0', r.out);
    r = await cli(['host', 'addon.update', 'all', '--json']);
    t.check('addon.update all: 1 of 1, now 1.1.0', r.code === 0 && r.j.result.updated === 1 && r.j.result.of === 1 && r.j.result.addons.find((a) => a.id === 'demo-agent').installed === '1.1.0', r.out);
    await wait(800);
    r = await cli(['demo-agent', 'ping', '--json']);
    t.check('...still on, the new version answers', r.code === 0 && r.j.result.pong === '1.1.0', r.out);

    r = await cli(['host', 'addon.disable', 'demo-agent', '--json']);
    t.check('addon.disable: off', r.code === 0 && r.j.result.addon.running === false && r.j.result.addon.enabled === false, r.out);
    r = await cli(['demo-agent', 'ping', '--json']);
    t.check('...its commands: not_running, the enable hint', r.code === 5 && /addon\.enable demo-agent/.test(r.j.hint), r.out);
    r = await cli(['host', 'addon.enable', 'demo-agent', '--json']);
    await wait(800);
    t.check('addon.enable: back on, answering', r.code === 0 && (await cli(['demo-agent', 'ping', '--json'])).code === 0, r.out);

    const dataDir = path.join(DATA, 'addon-data', 'demo-agent');
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(path.join(dataDir, 'x.json'), '{}');
    r = await cli(['host', 'addon.remove', 'demo-agent', '--purge', 'on', '--json']);
    t.check('addon.remove without --yes: needs_yes, says the data goes too, nothing removed', r.code === 2 && r.j.error === 'needs_yes' && /데이터/.test(r.j.would) && host.services.installer.installed()['demo-agent'], r.out);
    t.check('...no confirm card opened for the agent', !host.confirmUi.isOpen || !host.confirmUi.isOpen());
    r = await cli(['host', 'addon.remove', 'demo-agent', '--purge', 'on', '--yes', '--json']);
    t.check('...with --yes: removed, its data too', r.code === 0 && !host.services.installer.installed()['demo-agent'] && !fs.existsSync(dataDir), r.out);
    r = await cli(['host', 'addon.purge', 'nope', '--yes', '--json']);
    t.check('an id not in the list: bad_args', r.code === 2 && r.j.error === 'bad_args', r.out);

    r = await cli(['host', 'info', '--json']);
    t.check('host info: name, version, consent', r.code === 0 && r.j.result.name === '모빙기 애드온' && r.j.result.consent === true, r.out);
    r = await cli(['host', 'update.apply', '--json']);
    t.check('host update.apply without --yes: needs_yes (it restarts the host)', r.code === 2 && r.j.error === 'needs_yes', r.out);
    const L = host.logRecent().filter((e) => e.src === '에이전트');
    t.check('the host\'s app log: the agent\'s calls (who, what, how)', L.some((e) => /시험 · addon\.install/.test(e.msg)) && L.some((e) => /addon\.remove/.test(e.msg) && /needs_yes/.test(e.detail || '')), JSON.stringify(L.slice(0, 4)));
  } catch (e) { t.fail('agent window in the host', e); }
  server.close && server.close();
  try { host.agent() && host.agent().stop(); } catch { /* */ }
  app.exit(t.done() ? 0 : 1);
})();
