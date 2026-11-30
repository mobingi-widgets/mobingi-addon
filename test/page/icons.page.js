// The add-ons' icons in 확장 프로그램 (user 2026-12-01) as the window draws them - the host (src/main.js, the real services
// against a local signed feed, test key), every window offscreen:
//   - installed: its own assets/icon.png from its folder (here its release has no feed icon - so it can only be that one;
//     nothing more is fetched for it)
//   - not installed: the icon in its signed latest.json
//   - no icon / a broken one (not a PNG): the name's first letter on the blue tile
// A picture: %TEMP%\mobingi-addon-test\icons\icons.png.
'use strict';

const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const t = require('../lib/check')();
const { keypair } = require('../lib/testsign');
const feedserver = require('../lib/feedserver');
const fakerelease = require('../lib/fakerelease');

const OUT = path.join(os.tmpdir(), 'mobingi-addon-test', 'icons');
fs.mkdirSync(OUT, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// two made-up 2 x 2 PNGs (red, green) - told apart by their bytes
const RED = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGP4z8AARAwQCgAf7gP9i18U1AAAAABJRU5ErkJggg==', 'base64');
const GREEN = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAD0lEQVR4nGNgOMEAQhAKABXuAyGoshfcAAAAAElFTkSuQmCC', 'base64');
const uri = (b) => `data:image/png;base64,${b.toString('base64')}`;

app.on('window-all-closed', () => {});

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'addon-iconpage-'));
  const server = await feedserver.start();
  const key = keypair();
  const rel = fakerelease.create({ server, key, tmp });
  const M = { main: 'src/main.js', min_host: '0.1.0', permissions: ['overlay'] };
  rel.directory({ 'mine-icon': { name: '설치된 것', ...M }, 'feed-icon': { name: '피드 것', ...M }, 'no-icon': { name: '없는 것', ...M }, 'bad-icon': { name: '깨진 것', ...M } });
  rel.publish('mine-icon', '1.0.0', { iconFile: RED, electron: process.versions.electron });
  rel.publish('feed-icon', '1.0.0', { icon: uri(GREEN), electron: process.versions.electron });
  rel.publish('no-icon', '1.0.0', { electron: process.versions.electron });
  rel.publish('bad-icon', '1.0.0', { icon: `data:image/png;base64,${Buffer.from('not a png').toString('base64')}`, electron: process.versions.electron });
  const DATA = path.join(tmp, 'data');
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(path.join(DATA, 'host.json'), JSON.stringify({ notice: 2 }));     // (the 이용 안내: page/notice.page.js)
  Object.assign(process.env, {
    MOBINGI_ADDON_DATA: DATA, MOBINGI_ADDON_IMPL: 'feed', MOBINGI_ADDON_FEED_BASE: server.base, MOBINGI_ADDON_PUBKEY: key.publicKey,
    MOBINGI_ADDON_FAKE_GAME: '100,100,1280,720', MOBINGI_ADDON_APPDATA: path.join(tmp, 'appdata-electron'), MOBINGI_ADDON_DELAY: '0',
  });
  const host = require('../../src/main.js');
  await app.whenReady();
  try {
    await wait(1200);
    t.check('installed from the signed feed', (await host.act('install', 'mine-icon')).ok);
    const hitsAfterInstall = server.hits.length;
    host.openSettings();
    await wait(1000);
    const settings = BrowserWindow.getAllWindows().find((w) => /settings\.html$/.test(w.webContents.getURL()));
    await settings.webContents.executeJavaScript('draw()');
    await wait(400);
    const rows = await settings.webContents.executeJavaScript(`[...document.querySelectorAll('.app')].map((c) => { const i = c.querySelector('.icon');
      return { id: c.dataset.id, tag: i && i.tagName, src: i && i.tagName === 'IMG' ? i.src : null, letter: i && i.tagName !== 'IMG' ? i.textContent : null,
        w: i && Math.round(i.getBoundingClientRect().width), loaded: i && i.tagName === 'IMG' ? i.complete && i.naturalWidth === 2 : null,
        bg: i && getComputedStyle(i).backgroundColor }; })`);
    const by = Object.fromEntries(rows.map((r) => [r.id, r]));
    t.check('installed: its own assets/icon.png (the red one from its folder), drawn', by['mine-icon'].tag === 'IMG' && by['mine-icon'].src === uri(RED) && by['mine-icon'].loaded, JSON.stringify(by['mine-icon']));
    t.check('...nothing more fetched for the icons (the list read again only - no icon file asked for)',
      !server.hits.slice(hitsAfterInstall).some((h) => /icon/i.test(h)), JSON.stringify(server.hits.slice(hitsAfterInstall)));
    t.check('not installed: the icon in its signed latest.json (the green one), drawn', by['feed-icon'].tag === 'IMG' && by['feed-icon'].src === uri(GREEN) && by['feed-icon'].loaded, JSON.stringify(by['feed-icon']));
    t.check('no icon: "없" on the blue tile; a broken one (not a PNG): "깨" on the same tile',
      by['no-icon'].tag === 'SPAN' && by['no-icon'].letter === '없' && by['bad-icon'].tag === 'SPAN' && by['bad-icon'].letter === '깨' && by['no-icon'].bg === 'rgb(47, 120, 196)',
      JSON.stringify([by['no-icon'], by['bad-icon']]));
    t.check('...every icon the same 32 px square (the cards, user 2026-12-01)', rows.every((r) => r.w === 32), JSON.stringify(rows.map((r) => r.w)));
    fs.writeFileSync(path.join(OUT, 'icons.png'), (await settings.webContents.capturePage()).toPNG());
  } catch (e) {
    t.fail('exception', e);
  }
  await server.close();
  for (const w of BrowserWindow.getAllWindows()) { try { w.destroy(); } catch { /* gone */ } }
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* in use */ }
  app.exit(t.done() ? 0 : 1);
})();
