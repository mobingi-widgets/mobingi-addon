// The services' contract (services/index.js) - what the stand-ins the local concept runs and the real implementations
// must both do, so one can replace the other without the settings window changing:
// installer: install -> steps download · verify · unpack · register in order (a step may repeat for progress), then installed() has it (not enabled);
//   an update = install of a newer version; a missing / wrong digest -> not ok, nothing recorded; remove -> steps
//   files · register, then gone; setEnabled only for what is installed
// runtime: start only what is installed; steps load · windows; state running; a second start refused; stop -> not
//   running
// Run against: the stand-ins (installer-stub, runtime-stub), the local-build installer (it copies a made-up app from a
// temp folder) and the real one (installer-feed: signed zips from a local stand-in for GitHub, signed with a test key).
// The in-process runtime needs Electron: page/runtime.page.js covers it.
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const t = require('../lib/check')();
const { digest } = require('../../src/services/installer-local');

// a made-up add-on in a temp folder (the local-build installer's source), and its entries
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'addon-contract-'));
const src = path.join(tmp, 'src-app');
fs.mkdirSync(path.join(src, 'src'), { recursive: true });
const writeApp = (v) => {
  fs.writeFileSync(path.join(src, 'package.json'), JSON.stringify({ name: 'demo-addon', version: v, main: 'src/main.js' }));
  fs.writeFileSync(path.join(src, 'src', 'main.js'), `// demo ${v}\n`);
  return { id: 'demo-addon', name: '시험 애드온', version: v, main: 'src/main.js', min_host: '0.1.0', permissions: ['overlay'],
    source: path.relative(path.join(tmp, 'feeds'), src), digest: digest(src) };
};

// make(dataDir) -> { installer, runtime?, entry?(version) -> the list's entry for that version, bad?(entry) -> it with a
// wrong digest }; by default the local-build entries above
async function contract(name, make) {
  const dataDir = path.join(tmp, `data-${name}`);
  const { installer, runtime, entry = writeApp, bad = (e) => ({ ...e, id: 'no-digest', digest: 'x' }) } = await make(dataDir);
  const steps = [];
  const e1 = await entry('1.0.0');
  let r = await installer.install(e1, { onStep: (s) => steps.push(s.step) });
  t.check(`${name}: install -> ok, its version`, r.ok && r.version === '1.0.0', JSON.stringify(r));
  t.check(`${name}: ...steps download · verify · unpack · register, in order`, steps.filter((x, i) => x !== steps[i - 1]).join(',') === 'download,verify,unpack,register', steps.join(','));
  t.check(`${name}: ...installed() has it, not enabled`, installer.installed()['demo-addon'] && installer.installed()['demo-addon'].version === '1.0.0' && !installer.installed()['demo-addon'].enabled);
  const e2 = await entry('1.1.0');
  r = await installer.install(e2, {});
  t.check(`${name}: an update = install of a newer version`, r.ok && installer.installed()['demo-addon'].version === '1.1.0', JSON.stringify(r));
  const eb = bad(e2);
  r = await installer.install(eb, {});
  t.check(`${name}: a wrong digest -> not ok, nothing recorded`, !r.ok && (eb.id === 'demo-addon' ? installer.installed()['demo-addon'].version === '1.1.0' : !installer.installed()[eb.id])
    && /서명|sha256/.test(r.why), JSON.stringify(r));
  t.check(`${name}: setEnabled only for what is installed`, installer.setEnabled('demo-addon', true) === true && installer.installed()['demo-addon'].enabled && installer.setEnabled('nothing', true) === false);
  if (runtime) {
    const rs = [];
    r = await runtime.start({ ...e2, id: 'nothing' }, {});
    t.check(`${name}: runtime start of what is not installed -> refused`, !r.ok);
    r = await runtime.start(e2, { onStep: (s) => rs.push(s.step) });
    t.check(`${name}: runtime start -> ok, steps load · windows, running`, r.ok && rs.join(',') === 'load,windows' && runtime.state('demo-addon').running, JSON.stringify([r, rs]));
    r = await runtime.start(e2, {});
    t.check(`${name}: ...a second start refused`, !r.ok);
    await runtime.stop('demo-addon');
    t.check(`${name}: stop -> not running`, !runtime.state('demo-addon').running);
  }
  const rm = [];
  r = await installer.remove('demo-addon', { onStep: (s) => rm.push(s.step) });
  t.check(`${name}: remove -> ok, steps files · register, gone`, r.ok && rm.join(',') === 'files,register' && !installer.installed()['demo-addon'], JSON.stringify([r, rm]));
  r = await installer.remove('demo-addon', {});
  t.check(`${name}: remove of what is not there -> not ok`, !r.ok);
}

(async () => {
  try {
    await contract('stand-ins', (dataDir) => {
      const installer = require('../../src/services/installer-stub').create({ dataDir, delay: 0 });
      return { installer, runtime: require('../../src/services/runtime-stub').create({ delay: 0, installed: () => installer.installed() }) };
    });
    const before = fs.readdirSync(path.join(tmp, 'data-stand-ins'));
    t.check('stand-ins: nothing on disk but the host\'s own installed.json', JSON.stringify(before) === '["installed.json"]', JSON.stringify(before));
    await contract('local-build', (dataDir) => ({ installer: require('../../src/services/installer-local').create({ dataDir, feedDir: path.join(tmp, 'feeds') }) }));
    t.check('local-build: its files gone after remove', !fs.existsSync(path.join(tmp, 'data-local-build', 'addons', 'demo-addon')));
    const server = await require('../lib/feedserver').start();
    try {
      const key = require('../lib/testsign').keypair();
      const rel = require('../lib/fakerelease').create({ server, key, tmp });
      rel.directory({ 'demo-addon': { name: '시험 애드온', main: 'src/main.js', min_host: '0.1.0', permissions: ['overlay'] } });
      await contract('feed', (dataDir) => {
        const s = require('../../src/services').create({ dataDir, impl: 'feed', test: server.base, publicKey: key.publicKey, electron: '45.3.1' });
        const entry = async (v) => {
          rel.publish('demo-addon', v, { electron: '45.3.1' });
          await s.source.refresh();
          return s.source.list().apps.find((a) => a.id === 'demo-addon');
        };
        return { installer: s.installer, entry, bad: (e) => ({ ...e, asset: { ...e.asset, sha256: '0'.repeat(64) } }) };
      });
      t.check('feed: its files gone after remove', !fs.existsSync(path.join(tmp, 'data-feed', 'addons', 'demo-addon')));
    } finally {
      await server.close();
    }
  } catch (e) {
    t.fail('exception', e);
  }
  fs.rmSync(tmp, { recursive: true, force: true });
  process.exit(t.done() ? 0 : 1);
})();
