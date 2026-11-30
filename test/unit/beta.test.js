// 베타 받기 for the add-ons (user 2026-12-01: the user runs the scanner and 숙제도우미 as add-ons - with the host's 베타 on
// they must get the add-ons' pre-releases too). source-feed.js against a local signed feed (test key), the overlays'
// own rule (shared/updater.js pickBeta): with 베타 off only the stable releases; on - the newest vX.Y.Z with a
// latest.json, if it is a pre-release newer than the stable one, through its own signed latest.json (version = tag).
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const t = require('../lib/check')();
const { keypair } = require('../lib/testsign');
const feedserver = require('../lib/feedserver');
const fakerelease = require('../lib/fakerelease');
const SF = require('../../src/services/source-feed');

const rel = (tag, prerelease) => ({ tag_name: tag, draft: false, prerelease, assets: [{ name: 'latest.json' }] });

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'addon-beta-'));
  const server = await feedserver.start();
  try {
    const key = keypair();
    const R = fakerelease.create({ server, key, tmp });
    const M = { main: 'src/main.js', min_host: '0.1.0', permissions: ['overlay'] };
    R.directory({ 'has-beta': { name: '베타 있음', ...M }, 'old-beta': { name: '옛 베타', ...M }, 'no-list': { name: '목록 없음', ...M },
      'beta-only': { name: '베타만', ...M }, 'bad-tag': { name: '태그 다름', ...M } });
    const E = { electron: '45.3.1' };
    R.publish('has-beta', '1.0.0', E);
    R.publish('has-beta', '1.1.0', { ...E, prerelease: true });
    server.put('/api/has-beta/releases', [rel('v1.1.0', true), rel('v1.0.0', false)]);
    R.publish('old-beta', '1.2.0', E);
    R.publish('old-beta', '1.1.0', { ...E, prerelease: true });
    server.put('/api/old-beta/releases', [rel('v1.2.0', false), rel('v1.1.0', true)]);
    R.publish('no-list', '1.0.0', E);                                  // (no /api/no-list/releases: 404)
    R.publish('beta-only', '0.9.0', { ...E, prerelease: true });
    server.put('/api/beta-only/releases', [rel('v0.9.0', true)]);
    R.publish('bad-tag', '1.0.0', E);
    const lie = R.publish('bad-tag', '1.3.0', { ...E, prerelease: true });
    server.put('/api/bad-tag/releases', [rel('v1.4.0', true), rel('v1.0.0', false)]);
    server.put('/bad-tag/download/v1.4.0/latest.json', lie);                // v1.4.0's latest.json says 1.3.0
    server.put('/bad-tag/download/v1.4.0/latest.json.minisig', key.sign(server.files.get('/bad-tag/download/v1.4.0/latest.json'), 'latest.json'));

    const net = require('../../src/services/net').create({ test: server.base });
    let betaOn = false;
    const src = SF.create({ cacheFile: path.join(tmp, 'feed-cache.json'), net, publicKey: key.publicKey, test: server.base, electron: '45.3.1', beta: () => betaOn });
    const read = async () => { await src.refresh(); return Object.fromEntries(src.list({ host: '1.0.0' }).apps.map((a) => [a.id, a])); };

    let by = await read();
    t.check('베타 off: the stable releases only (1.0.0, not marked beta)', by['has-beta'].version === '1.0.0' && !by['has-beta'].beta && by['old-beta'].version === '1.2.0', JSON.stringify(by['has-beta']));
    t.check('...a pre-release only (nothing stable yet): not offered (why on its row)', by['beta-only'].ok === false && !by['beta-only'].version, JSON.stringify(by['beta-only']));
    t.check('...the release list never asked for', !server.hits.some((h) => h.startsWith('/api/')), JSON.stringify(server.hits.filter((h) => h.startsWith('/api/'))));

    betaOn = true;
    by = await read();
    t.check('베타 on: a newer pre-release offered - 1.1.0, marked beta, its zip under its tag', by['has-beta'].version === '1.1.0' && by['has-beta'].beta === true
      && /\/has-beta\/download\/v1\.1\.0\/has-beta-1\.1\.0-app\.zip$/.test(by['has-beta'].asset.url), JSON.stringify(by['has-beta']));
    t.check('...a pre-release older than the stable one: the stable one (1.2.0)', by['old-beta'].version === '1.2.0' && !by['old-beta'].beta, JSON.stringify(by['old-beta']));
    t.check('...the release list missing: the stable one, silently', by['no-list'].ok && by['no-list'].version === '1.0.0' && !by['no-list'].beta, JSON.stringify(by['no-list']));
    t.check('...a pre-release only: offered (0.9.0, beta)', by['beta-only'].ok && by['beta-only'].version === '0.9.0' && by['beta-only'].beta === true, JSON.stringify(by['beta-only']));
    t.check('...a tag whose signed latest.json names another version: refused (why on its row)', by['bad-tag'].ok === false && /태그와 다름/.test(by['bad-tag'].why), JSON.stringify(by['bad-tag']));

    betaOn = false;
    by = await read();
    t.check('베타 off again: back to the stable ones', by['has-beta'].version === '1.0.0' && !by['has-beta'].beta);
  } catch (e) {
    t.fail('exception', e);
  }
  await server.close();
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* temp */ }
  process.exitCode = t.done() ? 0 : 1;
})();
