// A host restarted by its own updater (update.apply -> apply-update.ps1 -> Start-Process) inherits the env the old host
// gave its children: APPDATA = the add-ons' folder (<data>\appdata). 2026-12-03 (1.5.0 -> 1.6.0) it took that for the real
// APPDATA and wrote its agent endpoint under it - the CLI in a normal env said not running. Here: no MOBINGI_ADDON_DATA
// (so the endpoint folder comes from the real APPDATA, as in an installed host), Electron's appData a temporary folder,
// the env's APPDATA = <that>\mobingi-addon\appdata:
// - the real APPDATA = Electron's appData, not the inherited one; the endpoint under <real>\mobingi-agent
// - the CLI with the plain APPDATA (no MOBINGI_AGENT_DIR) reaches the host
'use strict';
const { app } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const t = require('../lib/check')();

const ROAM = fs.mkdtempSync(path.join(os.tmpdir(), 'mobingi-addon-restartenv-'));
const DATA = path.join(ROAM, 'mobingi-addon');
const INHERITED = path.join(DATA, 'appdata');
fs.mkdirSync(DATA, { recursive: true });
delete process.env.MOBINGI_ADDON_DATA;
delete process.env.MOBINGI_AGENT_DIR;
Object.assign(process.env, {
  APPDATA: INHERITED, MOBINGI_ADDON_APPDATA: ROAM, MOBINGI_ADDON_IMPL: 'stub', MOBINGI_ADDON_DELAY: '50',
  MOBINGI_ADDON_FAKE_GAME: '100,100,1280,720', MOBINGI_ADDON_LOGIN_FILE: path.join(ROAM, 'login.json'),
});
fs.writeFileSync(path.join(DATA, 'host.json'), JSON.stringify({ notice: 3, noticeAt: '2026-12-03T00:00:00.000Z' }));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const CLI = path.join(__dirname, '..', '..', 'src', 'shared', 'mobingi-agent.cmd');
function cli(args, env) {
  return new Promise((resolve) => {
    const line = `""${CLI}" ${[...args, '--dev'].join(' ')}"`;
    const p = spawn('cmd.exe', ['/d', '/s', '/c', line], { env, windowsVerbatimArguments: true, windowsHide: true });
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
    await wait(1500);
    const norm = (p) => path.resolve(p).toLowerCase();
    t.check('the real APPDATA: Electron\'s, not the inherited add-ons\' folder', norm(host.realAppData()) === norm(ROAM), host.realAppData());
    t.check('the agent endpoints under <real>\\mobingi-agent', norm(host.agentDir()) === norm(path.join(ROAM, 'mobingi-agent')), host.agentDir());
    const eps = path.join(ROAM, 'mobingi-agent', 'endpoints');
    const files = fs.existsSync(eps) ? fs.readdirSync(eps) : [];
    t.check('...an endpoint file there, none under the inherited folder', files.some((f) => /^mobingi-addon-dev-\d+\.json$|^mobingi-addon-\d+\.json$/.test(f))
      && !fs.existsSync(path.join(INHERITED, 'mobingi-agent')), JSON.stringify(files));
    const env = { ...process.env, APPDATA: ROAM };
    delete env.MOBINGI_AGENT_DIR;
    const r = await cli(['host', 'info', '--json'], env);
    t.check('the CLI with the plain APPDATA: host info answers', r.code === 0 && r.j && r.j.result.app === 'mobingi-addon', r.out);
  } catch (e) { t.fail('host restarted with the add-ons\' APPDATA', e); }
  app.exit(t.done() ? 0 : 1);
});
