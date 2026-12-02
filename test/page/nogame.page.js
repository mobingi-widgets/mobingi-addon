// No game -> the host's ☰ hidden, always (user 2026-12-03: no setting for the host; nogame.js's 'hide' and its rule - only
// at the moments the game window goes or comes). Offscreen, a made-up game window, the stand-in services:
// - an old host.json with widget.noGame 'window' (a setting that no longer exists): ignored - still hidden
// - the game gone for longer than nogame.js's wait: hidden; the ☰ menu has no 게임 없을 때 item
// - while hidden the agent window answers (host info through the real CLI)
// - the game back: shown again
'use strict';
const { app } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const t = require('../lib/check')();

const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'mobingi-addon-nogame-'));
Object.assign(process.env, {
  MOBINGI_ADDON_DATA: DATA, MOBINGI_ADDON_IMPL: 'stub', MOBINGI_ADDON_DELAY: '50', MOBINGI_ADDON_FAKE_GAME: '100,100,1280,720',
  MOBINGI_ADDON_APPDATA: path.join(DATA, 'appdata-electron'), MOBINGI_ADDON_LOGIN_FILE: path.join(DATA, 'login.json'),
});
fs.writeFileSync(path.join(DATA, 'host.json'), JSON.stringify({ notice: 3, noticeAt: '2026-12-03T00:00:00.000Z', widget: { noGame: 'window' } }));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const CLI = path.join(__dirname, '..', '..', 'src', 'shared', 'mobingi-agent.cmd');
function cli(args) {
  return new Promise((resolve) => {
    const line = `""${CLI}" ${[...args, '--dev'].join(' ')}"`;
    const p = spawn('cmd.exe', ['/d', '/s', '/c', line], { env: { ...process.env, MOBINGI_AGENT_DIR: path.join(DATA, 'agent') }, windowsVerbatimArguments: true, windowsHide: true });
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
    await wait(1200);
    const w = host.widget();
    host.noGameTick();
    t.check('the game there: the ☰ shown', !host.hidden() && w && w.isVisible(), String(host.hidden()));
    t.check('the ☰ menu: no 게임 없을 때 item', !host.menuItems().some((i) => /게임 없을|게임 창을 찾지/.test(`${i.label || ''} ${i.title || ''}`) || i.id === 'noGame' || i.id === 'nogame'),
      JSON.stringify(host.menuItems().map((i) => i.id || i.label)));
    host.fakeGame({ found: false });
    host.noGameTick();
    await wait(3300);
    host.noGameTick();
    await wait(300);
    t.check('the game gone (past the wait), an old widget.noGame "window" on disk: hidden', host.hidden() && !w.isVisible(), JSON.stringify({ hidden: host.hidden(), visible: w.isVisible() }));
    const r = await cli(['host', 'info', '--json']);
    t.check('...the agent window still answers', r.code === 0 && r.j && r.j.result.app === 'mobingi-addon', r.out);
    host.fakeGame({ found: true });
    host.noGameTick();
    await wait(400);
    t.check('the game back: shown again', !host.hidden() && w.isVisible(), JSON.stringify({ hidden: host.hidden(), visible: w.isVisible() }));
  } catch (e) { t.fail('host without the game', e); }
  app.exit(t.done() ? 0 : 1);
});
