// 개발 모드's link (src/services/dev-link.js, user 2026-12-01) - a made-up workspace in a temp folder, never the real one:
// - a packaged build: neither the list nor the linker can be made (the code path is closed)
// - the list: each app folder there with a package.json, its version and main from it, the manifest from APPS
//   (주간 납품 위젯: early, package mobingi-scroll-widget); a folder missing: not listed
// - link: recorded (installed.json { version, link }), dirOf = the working tree itself, nothing copied; a folder outside
//   the workspace or of another package: refused
// - the version read from the working tree now (an edit to package.json shows at once; never "behind")
// - unlink: the record only - the working tree untouched; purge: its addon-data only
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const t = require('../lib/check')();
const L = require('../../src/services/dev-link');

(async () => {
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'addon-devlink-'));
try {
  let threw = 0;
  try { L.source({ packaged: true }); } catch { threw += 1; }
  try { L.linker({ dataDir: tmp, packaged: true }); } catch { threw += 1; }
  t.check('a packaged build: no list, no linker (the code path closed)', threw === 2);

  const ws = path.join(tmp, 'ws');
  const app = (id, pkg) => { fs.mkdirSync(path.join(ws, id, 'src'), { recursive: true }); fs.writeFileSync(path.join(ws, id, 'package.json'), JSON.stringify(pkg)); };
  app('mangho-scanner', { name: 'mangho-scanner', version: '1.18.0', main: 'src/main.js' });
  app('scroll-widget', { name: 'mobingi-scroll-widget', version: '1.14.0', main: 'src/main.js' });
  const src = L.source({ packaged: false, workspace: ws });
  const list = src.list({ host: '1.1.1' }).apps;
  const by = Object.fromEntries(list.map((a) => [a.id, a]));
  t.check('the list: the workspace\'s app folders there (no homework-helper / weight-widget folder: not listed)', list.map((a) => a.id).join() === 'mangho-scanner,scroll-widget', list.map((a) => a.id).join());
  t.check('...version and main from package.json, the manifest from APPS, ok, linked', by['mangho-scanner'].version === '1.18.0' && by['mangho-scanner'].main === 'src/main.js'
    && by['mangho-scanner'].name === '망호 스캐너' && by['mangho-scanner'].ok && by['mangho-scanner'].link === path.join(ws, 'mangho-scanner') && by['mangho-scanner'].dev === true);
  t.check('...주간 납품 위젯: early, package mobingi-scroll-widget', by['scroll-widget'].early === true && by['scroll-widget'].package === 'mobingi-scroll-widget');

  // the linker checks "inside the workspace" against the real one (the folder above mobingi-addon/): link the real
  // tree's own entries for that, made-up ones for the refusals
  const data = path.join(tmp, 'data');
  const lk = L.linker({ dataDir: data, packaged: false });
  const real = L.source({ packaged: false }).list({}).apps.find((a) => a.id === 'mangho-scanner');
  let r = await (lk.install(real));
  t.check('link: recorded, nothing copied (no addons/ folder), dirOf = the working tree', r.ok && lk.installed()['mangho-scanner'].link === path.resolve(real.link)
    && lk.dirOf('mangho-scanner') === path.resolve(real.link) && !fs.existsSync(path.join(data, 'addons')), JSON.stringify(r));
  r = await (lk.install(by['mangho-scanner']));
  t.check('...a folder outside the workspace: refused', !r.ok && /작업 공간 밖/.test(r.why), JSON.stringify(r));
  r = await (lk.install({ ...real, package: 'something-else' }));
  t.check('...a folder of another package: refused', !r.ok && /폴더가 아님/.test(r.why), JSON.stringify(r));
  const reg = JSON.parse(fs.readFileSync(path.join(data, 'installed.json'), 'utf8'));
  reg['mangho-scanner'].version = '0.0.1';
  fs.writeFileSync(path.join(data, 'installed.json'), JSON.stringify(reg));
  t.check('the version read from the working tree now (never "behind")', lk.installed()['mangho-scanner'].version === real.version);
  fs.mkdirSync(path.join(data, 'addon-data', 'mangho-scanner'), { recursive: true });
  r = await (lk.remove('mangho-scanner', { purge: true }));
  t.check('unlink + purge: the record and its addon-data gone, the working tree untouched', r.ok && !lk.installed()['mangho-scanner']
    && !fs.existsSync(path.join(data, 'addon-data', 'mangho-scanner')) && fs.existsSync(path.join(real.link, 'package.json')));
} catch (e) {
  t.fail('exception', e);
}
fs.rmSync(tmp, { recursive: true, force: true });
process.exitCode = t.done() ? 0 : 1;
})();
