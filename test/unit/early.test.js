// 얼리 액세스 (user 2026-12-01: "추천, 이미 설치한 경우 목록에 남깁니다. 설치하지 않은 얼리 액세스 앱들은 목록에서
// 숨겨집니다"), against a local signed feed (test key):
// - the manifest's "early" and "package" reach the list (source-feed.js)
// - the rule (catalog.shown, what main.js list() filters with): 체험하기 off -> an early app not installed is left
//   out; installed -> it stays (and keeps its update); on -> every one shown
// - "package": the zip's package.json may carry that name instead of the id (주간 납품 위젯 keeps mobingi-scroll-widget);
//   a zip naming neither -> refused as before; no "package" -> only the id
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const t = require('../lib/check')();
const { keypair } = require('../lib/testsign');
const feedserver = require('../lib/feedserver');
const fakerelease = require('../lib/fakerelease');
const servicesLib = require('../../src/services');
const catalog = require('../../src/catalog');

const M = (name, o = {}) => ({ name, main: 'src/main.js', min_host: '0.1.0', permissions: ['overlay'], ...o });
const E = { electron: '45.3.1' };

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'addon-early-'));
  const server = await feedserver.start();
  try {
    const key = keypair();
    const R = fakerelease.create({ server, key, tmp });
    R.directory({
      'plain-app': M('보통 앱'),
      'early-app': M('얼리 앱', { early: true }),
      'scroll-widget': M('주간 납품 위젯', { early: true, package: 'mobingi-scroll-widget' }),
      'wrong-pkg': M('다른 이름', { package: 'something-else' }),
      'bad-pkg': M('이상한 이름', { package: '../x' }),
    });
    R.publish('plain-app', '1.0.0', E);
    R.publish('early-app', '1.0.0', E);
    R.publish('scroll-widget', '1.14.0', { ...E, pkgName: 'mobingi-scroll-widget' });
    R.publish('wrong-pkg', '1.0.0', { ...E, pkgName: 'not-it' });
    R.publish('bad-pkg', '1.0.0', E);

    const s = servicesLib.create({ dataDir: path.join(tmp, 'data'), impl: 'feed', test: server.base, publicKey: key.publicKey, electron: '45.3.1' });
    await s.source.refresh();
    const L = s.source.list({ host: '1.0.0' });
    const by = Object.fromEntries(L.apps.map((a) => [a.id, a]));
    t.check('the manifest\'s early reaches the list (plain: not early)', by['early-app'].early === true && by['scroll-widget'].early === true && by['plain-app'].early === false);
    t.check('...and its package', by['scroll-widget'].package === 'mobingi-scroll-widget' && by['plain-app'].package === null);
    t.check('...a package that is not a package name: greyed, why says so', by['bad-pkg'].ok === false && /package/.test(by['bad-pkg'].why), by['bad-pkg'].why);

    // the rule
    const ids = (inst, on) => L.apps.filter((a) => catalog.shown(a, inst, on)).map((a) => a.id).sort().join();
    t.check('체험하기 off, none installed: the early ones hidden', ids({}, false) === 'bad-pkg,plain-app,wrong-pkg', ids({}, false));
    t.check('체험하기 on: all of them', ids({}, true) === 'bad-pkg,early-app,plain-app,scroll-widget,wrong-pkg', ids({}, true));
    t.check('체험하기 off, an early one installed: that one stays on the list', ids({ 'early-app': { version: '0.9.0' } }, false) === 'bad-pkg,early-app,plain-app,wrong-pkg');
    t.check('...a missing flag counts as off', ids({}, undefined) === ids({}, false));

    // package
    let r = await s.installer.install(by['scroll-widget'], {});
    t.check('install: a zip whose package.json is the manifest\'s package -> installed', r.ok && s.installer.installed()['scroll-widget'].version === '1.14.0', JSON.stringify(r));
    r = await s.installer.install(by['wrong-pkg'], {});
    t.check('...a zip naming neither the package nor the id -> refused, nothing installed', !r.ok && /이 애드온 것이 아님/.test(r.why) && !s.installer.installed()['wrong-pkg'], JSON.stringify(r));
    r = await s.installer.install(by['early-app'], {});
    t.check('...no package: the id, as before', r.ok);
    // an installed early app, then 체험하기 off: still listed, its update still offered
    R.publish('early-app', '1.1.0', E);
    await s.source.refresh();
    const L2 = s.source.list({ host: '1.0.0' }).apps;
    const ea = L2.find((a) => a.id === 'early-app');
    t.check('installed early app, 체험하기 off: listed, the newer version still there to update to',
      catalog.shown(ea, s.installer.installed(), false) && catalog.compare(ea.version, s.installer.installed()['early-app'].version) > 0, JSON.stringify(ea && ea.version));
  } catch (e) {
    t.fail('exception', e);
  }
  await server.close();
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* temp */ }
  process.exitCode = t.done() ? 0 : 1;
})();
