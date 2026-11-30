// The add-on list (catalog.js): the public apps' entries in feeds/apps.local.json are valid manifests (id, version,
// lowest host, permissions, entry point, digest); versions compare (a beta before its release); an entry for a newer
// host or with a bad shape is kept, greyed with why. Only public add-ons are listed (user 2026-11-30: no private channel).
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const catalog = require('../../src/catalog');
const t = require('../lib/check')();

const FEED = path.join(__dirname, '..', '..', 'feeds', 'apps.local.json');
const raw = JSON.parse(fs.readFileSync(FEED, 'utf8'));
const ids = raw.apps.map((a) => a.id);
t.check('the local list: the public add-ons only - 망호 스캐너 · 숙제도우미 (the weekly widget stays a standalone app)', JSON.stringify(ids) === '["mangho-scanner","homework-helper"]', JSON.stringify(ids));
for (const a of raw.apps) t.check(`${a.id}: a valid manifest (id, version, min_host, permissions, main, digest)`, catalog.problems(a).length === 0, catalog.problems(a).join(', '));
const scanner = raw.apps.find((a) => a.id === 'mangho-scanner');
t.check('망호 스캐너: net with its hosts, overlay; no connector', scanner.permissions.includes('net') && scanner.hosts.includes('gall.dcinside.com') && !scanner.permissions.some((p) => p.startsWith('connector')));

t.check('compare: 1.16.0 > 1.9.9, 1.12.0-beta.1 < 1.12.0, equal = 0',
  catalog.compare('1.16.0', '1.9.9') > 0 && catalog.compare('1.12.0-beta.1', '1.12.0') < 0 && catalog.compare('0.1.0', '0.1.0') === 0);
t.check('problems: a bad id, a version, an unknown permission, net without hosts, a main outside, no digest',
  ['id', 'version', 'permission nope', 'hosts (net without hosts)', 'main', 'digest'].every((w) => catalog.problems({ id: 'X', name: 'x', version: '1',
    main: '../evil.js', permissions: ['nope', 'net'] }).includes(w)), JSON.stringify(catalog.problems({ id: 'X', name: 'x', version: '1', main: '../evil.js', permissions: ['nope', 'net'] })));

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'addon-catalog-'));
const f = path.join(tmp, 'apps.json');
fs.writeFileSync(f, JSON.stringify({ apps: [...raw.apps, { ...scanner, id: 'future', min_host: '9.0.0' }, { id: 'broken' }] }));
let L = catalog.load(f, { host: '0.1.0' });
const by = Object.fromEntries(L.apps.map((a) => [a.id, a]));
t.check('load: a newer host needed -> kept, greyed with why', by.future && !by.future.ok && /호스트 9\.0\.0 이상/.test(by.future.why), JSON.stringify(by.future && by.future.why));
t.check('load: a bad entry -> kept, greyed with what is wrong', by.broken && !by.broken.ok && /잘못됨/.test(by.broken.why));
t.check('load: no channel field in the format', raw.apps.every((a) => !('channel' in a)));
L = catalog.load(path.join(tmp, 'none.json'), {});
t.check('load: no list -> an error to show, no throw', L.apps.length === 0 && /목록을 못 읽음/.test(L.error));
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(t.done() ? 0 : 1);
