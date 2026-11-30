// The real list and installer (source-feed.js · installer-feed.js), against a local stand-in for GitHub (feedserver.js)
// with releases signed by a throwaway key (testsign.js - never the real key):
// - the list: the signed apps.json -> only apps with an "addon" manifest; each one's signed latest.json -> version, zip,
//   Electron; another Electron -> greyed "호환 안 됨"; a bad signature on the list -> an error, the last good list kept
// - install: steps in order, the zip in addons/<id>/<v>/, recorded not enabled
// - refused, nothing changed (the version before stays): a wrong signature, a wrong size, a wrong sha256, a download
//   broken off, another Electron, the zip of another app
// - update keeps the version before (one) for rollback; remove keeps addon-data unless purge
// - the host's verifier agrees with the overlays' shared one on real signatures (the scanner's signed fixtures)
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const t = require('../lib/check')();
const { keypair } = require('../lib/testsign');
const feedserver = require('../lib/feedserver');
const fakerelease = require('../lib/fakerelease');
const servicesLib = require('../../src/services');
const minisig = require('../../src/services/minisig');

const MANIFEST = (name) => ({ name, summary: `${name} 시험`, main: 'src/main.js', min_host: '0.1.0', permissions: ['overlay'] });

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'addon-feed-'));
  const server = await feedserver.start();
  try {
    const key = keypair();
    const rel = fakerelease.create({ server, key, tmp });
    const make = (dataDir, o = {}) => servicesLib.create({ dataDir, impl: 'feed', test: server.base, publicKey: key.publicKey, electron: '45.3.1', ...o });
    rel.directory({ 'demo-a': MANIFEST('시험 A'), 'demo-b': MANIFEST('시험 B'), 'not-addon': null });
    rel.publish('demo-a', '1.0.0');
    rel.publish('demo-b', '2.0.0', { electron: '99.0.0' });
    rel.publish('not-addon', '1.0.0');

    // ---------------------------------------------------------------- the list
    const dataDir = path.join(tmp, 'data');
    let s = make(dataDir);
    t.check('before reading the feed: an empty list and why', s.source.list().apps.length === 0 && /아직/.test(s.source.list().error));
    let r = await s.source.refresh();
    let L = s.source.list({ host: '0.1.0' });
    const A = L.apps.find((a) => a.id === 'demo-a');
    const B = L.apps.find((a) => a.id === 'demo-b');
    t.check('the signed list read: the two add-ons, not the app without an "addon" manifest', r.ok && L.apps.map((a) => a.id).join() === 'demo-a,demo-b' && !L.error, JSON.stringify(r));
    t.check('...demo-a from its signed latest.json: version, zip, ok', A.ok && A.version === '1.0.0' && A.asset.name === 'demo-a-1.0.0-app.zip' && A.asset.url.startsWith(server.base));
    t.check('...demo-b built for another Electron: greyed, why says so', !B.ok && /호환 안 됨/.test(B.why), B.why);

    // ---------------------------------------------------------------- install
    const steps = [];
    r = await s.installer.install(A, { onStep: (x) => steps.push(x.step) });
    const at = path.join(dataDir, 'addons', 'demo-a', '1.0.0');
    t.check('install: ok, steps download · verify · unpack · register', r.ok && r.version === '1.0.0' && [...new Set(steps)].join() === 'download,verify,unpack,register', JSON.stringify([r, steps]));
    t.check('...unpacked in addons/demo-a/1.0.0 (package.json, src/main.js), recorded, not enabled', fs.existsSync(path.join(at, 'package.json')) && fs.existsSync(path.join(at, 'src', 'main.js'))
      && s.installer.installed()['demo-a'].version === '1.0.0' && !s.installer.installed()['demo-a'].enabled && s.installer.dirOf('demo-a') === at);
    r = await s.installer.install(B, {});
    t.check('another Electron: refused before downloading', !r.ok && /호환 안 됨/.test(r.why) && !server.hits.some((h) => h.includes('demo-b-2.0.0-app.zip')), r.why);

    // ---------------------------------------------------------------- refused, the version before stays
    const kept = () => s.installer.installed()['demo-a'].version === '1.0.0' && fs.existsSync(path.join(at, 'src', 'main.js'))
      && !fs.readdirSync(path.join(dataDir, 'addons', 'demo-a')).some((n) => n.startsWith('.'));
    const tryUpdate = async (label, prep, want) => {
      prep();
      await s.source.refresh();
      const e = s.source.list().apps.find((a) => a.id === 'demo-a');
      const res = await s.installer.install(e, {});
      t.check(`${label}: not installed (${want}), 1.0.0 still there, no temp left`, !res.ok && want.test(res.why) && kept(), JSON.stringify(res));
    };
    // a wrong signature on the zip (another key signed it)
    await tryUpdate('a wrong zip signature', () => {
      rel.publish('demo-a', '1.1.0');
      server.put('/demo-a/download/v1.1.0/demo-a-1.1.0-app.zip.minisig', keypair().sign(server.files.get('/demo-a/download/v1.1.0/demo-a-1.1.0-app.zip'), 'demo-a-1.1.0-app.zip'));
    }, /서명/);
    await tryUpdate('a wrong size in the feed', () => rel.publish('demo-a', '1.1.0', { size: 12345 }), /크기/);
    await tryUpdate('a wrong sha256 in the feed', () => rel.publish('demo-a', '1.1.0', { sha256: 'a'.repeat(64) }), /sha256/);
    await tryUpdate('the download broken off', () => { rel.publish('demo-a', '1.1.0'); server.faults.set('/demo-a/download/v1.1.0/demo-a-1.1.0-app.zip', 'cut'); }, /끊김/);
    server.faults.clear();
    await tryUpdate('the zip of another app (signed, right size)', () => {
      const other = rel.zip('someone-else', '1.1.0');
      rel.publish('demo-a', '1.1.0', { zipBytes: other });
    }, /이 애드온 것이 아님/);

    // ---------------------------------------------------------------- the list itself tampered
    const goodList = server.files.get('/feeds/latest/download/apps.json');
    server.put('/feeds/latest/download/apps.json', Buffer.concat([goodList, Buffer.from(' ')]));
    r = await s.source.refresh();
    L = s.source.list();
    t.check('the list changed after signing: not read, the last good list kept and why shown', !r.ok && /서명/.test(r.why) && L.apps.length === 2 && /목록을 못 읽음/.test(L.error), JSON.stringify(r));
    server.put('/feeds/latest/download/apps.json', goodList);
    t.check('...a new host reading the cache (offline start) has the last good list', make(dataDir).source.list().apps.length === 2);

    // ---------------------------------------------------------------- update, rollback, remove
    rel.publish('demo-a', '1.2.0');
    await s.source.refresh();
    r = await s.installer.install(s.source.list().apps.find((a) => a.id === 'demo-a'), {});
    const reg = s.installer.installed()['demo-a'];
    t.check('update to 1.2.0: installed, 1.0.0 kept aside (previous)', r.ok && reg.version === '1.2.0' && reg.previous === '1.0.0' && fs.existsSync(path.join(dataDir, 'addons', 'demo-a', '1.0.0')));
    rel.publish('demo-a', '1.3.0');
    await s.source.refresh();
    await s.installer.install(s.source.list().apps.find((a) => a.id === 'demo-a'), {});
    const dirs = fs.readdirSync(path.join(dataDir, 'addons', 'demo-a')).sort();
    t.check('...one more: only the current and the one before stay', dirs.join() === '1.2.0,1.3.0', dirs.join());
    r = s.installer.rollback('demo-a');
    t.check('rollback: back to 1.2.0 (1.3.0 kept as the one aside)', r.ok && s.installer.installed()['demo-a'].version === '1.2.0' && s.installer.installed()['demo-a'].previous === '1.3.0');
    s.installer.setEnabled('demo-a', true);
    fs.mkdirSync(path.join(dataDir, 'addon-data', 'demo-a'), { recursive: true });
    fs.writeFileSync(path.join(dataDir, 'addon-data', 'demo-a', 'settings.json'), '{}');
    r = await s.installer.remove('demo-a', {});
    t.check('remove (default): files gone, addon-data kept', r.ok && !fs.existsSync(path.join(dataDir, 'addons', 'demo-a')) && fs.existsSync(path.join(dataDir, 'addon-data', 'demo-a', 'settings.json')));
    await s.installer.install(s.source.list().apps.find((a) => a.id === 'demo-a'), {});
    r = await s.installer.remove('demo-a', { purge: true });
    t.check('remove with purge: addon-data gone too', r.ok && !fs.existsSync(path.join(dataDir, 'addon-data', 'demo-a')));

    // ---------------------------------------------------------------- safety
    const { unsafeName } = require('../../src/services/installer-feed');
    t.check('the zip\'s names are read before unpacking: .. parts, rooted paths, drive letters refused; ordinary names pass',
      ['../x', 'src/../../x', 'a\\..\\x', '/etc/x', '\\x', 'C:x', 'c:/x'].every(unsafeName) && !['package.json', 'src/main.js', 'src/a..b.js', 'assets/x.png'].some(unsafeName));
    t.check('a test key is refused without the test server', (() => { try { servicesLib.create({ dataDir: tmp, impl: 'feed', publicKey: key.publicKey, test: null }); return false; } catch { return true; } })());
    t.check('...and the test server must be this PC', (() => { try { require('../../src/services/net').create({ test: 'http://example.com:80/' }); return false; } catch { return true; } })());
    const net = require('../../src/services/net').create({ test: null });
    t.check('without a test server: only https to the GitHub release hosts', await net.download(`${server.base}feeds/latest/download/apps.json`, 1000).then(() => false, (e) => /허용되지 않은/.test(e.message)));

    // ---------------------------------------------------------------- agrees with the shared verifier on real signatures
    const fx = path.join(__dirname, '..', '..', '..', 'mangho-scanner', 'test', 'fixtures', 'feeds');
    const fxAlt = path.join(__dirname, '..', '..', '..', '..', 'mobingi', 'mangho-scanner', 'test', 'fixtures', 'feeds');
    const dir = [fx, fxAlt].find((d) => fs.existsSync(d));
    if (dir) {
      const shared = require('../../src/shared/updater');
      let n = 0;
      let agree = true;
      for (const v of fs.readdirSync(dir)) {
        const f = path.join(dir, v, 'latest.json');
        if (!fs.existsSync(`${f}.minisig`)) continue;
        const data = fs.readFileSync(f);
        const sig = fs.readFileSync(`${f}.minisig`, 'utf8');
        const a = (() => { try { minisig.verify(data, sig, 'latest.json'); return 'ok'; } catch (e) { return e.message; } })();
        const b = (() => { try { shared.verifyMinisig(data, sig, 'latest.json'); return 'ok'; } catch (e) { return e.message; } })();
        const c = (() => { try { minisig.verify(Buffer.concat([data, Buffer.from(' ')]), sig, 'latest.json'); return 'ok'; } catch (e) { return e.message; } })();
        if (a !== 'ok' || b !== 'ok' || c === 'ok') agree = false;
        n += 1;
      }
      t.check('real signed releases (the scanner\'s fixtures): the host\'s check and the shared one both accept, a changed byte refused', n > 0 && agree, `${n} files`);
    } else {
      t.check('(the scanner\'s signed fixtures are not beside this folder - skipped)', true);
    }
  } catch (e) {
    t.fail('exception', e);
  }
  await server.close();
  fs.rmSync(tmp, { recursive: true, force: true });
  process.exit(t.done() ? 0 : 1);
})();
