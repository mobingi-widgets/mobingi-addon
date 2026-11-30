// The add-ons' icons in 확장 프로그램 (user 2026-12-01): each app's own build puts a 64 x 64 PNG in its signed latest.json
// ("icon": "data:image/png;base64,…" - build_dist.py feed_icon, 8 KB at most). Here:
//   - source-feed.js keeps an icon only if it is a PNG within the cap: one with an icon, none, a broken one (not a PNG),
//     one too big, one of another type -> kept / null, and the list's cache (feed-cache.json) has it
//   - the overlays' own updater (shared/updater.js, as shipped - only its pinned key swapped for the test key) reads a
//     signed latest.json with the extra "icon" key as before: an update is found, nothing refused
// Local only: a 127.0.0.1 feed server and a throwaway key (test/lib/testsign.js).
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const t = require('../lib/check')();
const { keypair } = require('../lib/testsign');
const feedserver = require('../lib/feedserver');
const fakerelease = require('../lib/fakerelease');
const SF = require('../../src/services/source-feed');

const PNG1 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';    // a 1 x 1 PNG
const ok = `data:image/png;base64,${PNG1}`;
const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const big = `data:image/png;base64,${Buffer.concat([sig, Buffer.alloc(9000, 1)]).toString('base64')}`;
const broken = `data:image/png;base64,${Buffer.from('GIF89a this is not a png at all').toString('base64')}`;
const svg = `data:image/svg+xml;base64,${Buffer.from('<svg/>').toString('base64')}`;

t.check('iconOf: a PNG within 8 KB -> kept as it is', SF.iconOf(ok) === ok);
t.check('...none / not a string -> null', SF.iconOf(undefined) === null && SF.iconOf(42) === null);
t.check('...not a PNG inside (its signature) -> null', SF.iconOf(broken) === null);
t.check('...over 8 KB -> null', SF.iconOf(big) === null);
t.check('...another type (svg - could carry script) -> null', SF.iconOf(svg) === null);
t.check('pngData (an installed one\'s assets/icon.png): a PNG -> its data URI; anything else -> null',
  SF.pngData(Buffer.from(PNG1, 'base64')) === ok && SF.pngData(Buffer.from('not a png')) === null);

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'addon-icons-'));
  const server = await feedserver.start();
  try {
    const key = keypair();
    const rel = fakerelease.create({ server, key, tmp });
    const M = { main: 'src/main.js', min_host: '0.1.0', permissions: ['overlay'] };
    rel.directory({ 'a-icon': { name: '아이콘', ...M }, 'b-none': { name: '없음', ...M }, 'c-broken': { name: '깨짐', ...M }, 'd-big': { name: '큼', ...M } });
    rel.publish('a-icon', '1.0.0', { icon: ok });
    rel.publish('b-none', '1.0.0');
    rel.publish('c-broken', '1.0.0', { icon: broken });
    rel.publish('d-big', '1.0.0', { icon: big });
    const net = require('../../src/services/net').create({ test: server.base });
    const cacheFile = path.join(tmp, 'feed-cache.json');
    const src = SF.create({ cacheFile, net, publicKey: key.publicKey, test: server.base, electron: '45.3.1' });      // (plain node: the releases name 45.3.1)
    const r = await src.refresh();
    const by = Object.fromEntries(src.list({ host: '1.0.0' }).apps.map((a) => [a.id, a]));
    t.check('the list: all four listed and ok (an icon problem never greys an add-on)', r.ok && ['a-icon', 'b-none', 'c-broken', 'd-big'].every((id) => by[id] && by[id].ok), JSON.stringify(r));
    t.check('...the icon kept for the good one, none for no icon / broken / too big', by['a-icon'].icon === ok && by['b-none'].icon === null && by['c-broken'].icon === null && by['d-big'].icon === null,
      JSON.stringify(Object.values(by).map((a) => [a.id, a.icon && a.icon.length])));
    const cache = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
    t.check('...kept in feed-cache.json too (a host started offline shows it)', cache.apps.find((a) => a.id === 'a-icon').icon === ok);

    // the shipped updater with an icon in the signed latest.json (only its pinned key swapped: the real one never signs here)
    const upDir = fs.mkdtempSync(path.join(tmp, 'updater-'));
    const shared = path.join(__dirname, '..', '..', 'src', 'shared');
    const code = fs.readFileSync(path.join(shared, 'updater.js'), 'utf8');
    const swapped = code.replace(/const PUBLIC_KEY = '[^']+';/, `const PUBLIC_KEY = '${key.publicKey}';`);
    t.check('(the updater copy differs from the shipped one only in its key)', swapped !== code && swapped.split('\n').length === code.split('\n').length);
    fs.writeFileSync(path.join(upDir, 'updater.js'), swapped);
    fs.copyFileSync(path.join(shared, 'blake2b.js'), path.join(upDir, 'blake2b.js'));
    const U = require(path.join(upDir, 'updater.js'));
    const feed = { schema: 1, app: 'demo-up', version: '1.1.0', pub_date: '2026-12-01T00:00:00Z', notes: '- 새 판', runtime: { electron: process.versions.electron },
      assets: { app: { name: 'demo-up-1.1.0-app.zip', size: 10, sha256: 'a'.repeat(64) } }, icon: ok };
    const data = Buffer.from(JSON.stringify(feed));
    const files = { '/mobingi-widgets/demo-up/releases/latest/download/latest.json': data,
      '/mobingi-widgets/demo-up/releases/latest/download/latest.json.minisig': Buffer.from(key.sign(data, 'latest.json')) };
    const realFetch = globalThis.fetch;
    globalThis.fetch = async (u) => {
      const b = files[new URL(String(u)).pathname];
      return b ? new Response(b, { status: 200, headers: { 'content-length': String(b.length) } }) : new Response('', { status: 404 });
    };
    let res;
    try { res = await U.check({ repo: 'demo-up', app: 'demo-up', version: '1.0.0' }); } catch (e) { res = { error: e.message }; }
    globalThis.fetch = realFetch;
    t.check('the shipped updater, a signed latest.json with "icon": the update found as before (the extra key left alone)',
      res && res.available === true && res.version === '1.1.0' && res.asset.name === 'demo-up-1.1.0-app.zip', JSON.stringify(res));
  } catch (e) {
    t.fail('exception', e);
  }
  await server.close();
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* temp */ }
  process.exitCode = t.done() ? 0 : 1;          // (no process.exit: open sockets still closing trip a libuv assertion)
})();
