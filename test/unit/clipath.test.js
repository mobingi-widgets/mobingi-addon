// 커넥터 위치 (services/clipath.js, user 2026-12-06): the host keeps one MabinogiMobile_CLI.exe path for the add-ons and
// hands it on - the hook (globalThis.__mobingiHost, contract 1: cli.path / cli.pick) and env MOBINGI_HOST_CLI; the picker
// (title, filter; another file -> a toast, nothing kept; cancel -> nothing; one picker at a time); set / clear.
// Stand-ins only: a fake dialog, env and global objects - no window, no real settings.
'use strict';
const t = require('../lib/check')();
const lib = require('../../src/services/clipath');

const A = 'Q:\\Games\\MabinogiMobile\\MabinogiMobile_CLI.exe';
const B = 'R:\\Nexon\\MabinogiMobile\\MabinogiMobile_CLI.exe';

(async () => {
  try {
    let kept;
    const env = {};
    const g = {};
    const toasts = [];
    const logs = [];
    const asked = [];
    let answer = { canceled: true, filePaths: [] };
    let release = null;
    const dialog = {
      showOpenDialog: (opts) => { asked.push(opts); return release ? new Promise((r) => { const a = answer; release = () => r(a); }) : Promise.resolve(answer); },
    };
    const c = lib.create({ get: () => kept, save: (p) => { kept = p; }, dialog, toast: (x) => toasts.push(x), log: (l, m, d) => logs.push([l, m, d]), env, global: g });

    c.install();
    t.check('install: the hook, contract 1, cli.path / cli.pick', g.__mobingiHost && g.__mobingiHost.contract === 1
      && typeof g.__mobingiHost.cli.path === 'function' && typeof g.__mobingiHost.cli.pick === 'function');
    t.check('nothing kept: path() null, no env', g.__mobingiHost.cli.path() === null && !('MOBINGI_HOST_CLI' in env));

    // cancel
    let r = await g.__mobingiHost.cli.pick();
    t.check('cancel: { picked: false, path: null }, nothing kept', r.picked === false && r.path === null && kept === undefined, JSON.stringify(r));
    t.check('the picker: title "MabinogiMobile_CLI.exe 선택", one file, filter on .exe named after the file',
      asked[0].title === 'MabinogiMobile_CLI.exe 선택' && asked[0].properties.join() === 'openFile'
      && asked[0].filters[0].name === 'MabinogiMobile_CLI.exe' && asked[0].filters[0].extensions.join() === 'exe', JSON.stringify(asked[0]));

    // another file
    answer = { canceled: false, filePaths: ['Q:\\Games\\MabinogiMobile\\MabinogiMobile.exe'] };
    r = await c.pick();
    t.check('another file: not kept, toast "MabinogiMobile_CLI.exe를 골라 주세요", { picked: false }',
      r.picked === false && kept === undefined && toasts.join() === 'MabinogiMobile_CLI.exe를 골라 주세요', `${JSON.stringify(r)} ${toasts}`);

    // the right one (any case)
    answer = { canceled: false, filePaths: [A.replace('MabinogiMobile_CLI.exe', 'mabinogimobile_cli.EXE')] };
    r = await c.pick();
    const got = A.replace('MabinogiMobile_CLI.exe', 'mabinogimobile_cli.EXE');
    t.check('the CLI (case aside): kept, { picked: true, path }', r.picked === true && r.path === got && kept === got, JSON.stringify(r));
    t.check('...path() and env MOBINGI_HOST_CLI = it at once (no restart)', g.__mobingiHost.cli.path() === got && env.MOBINGI_HOST_CLI === got);
    t.check('...logged', logs.some(([l, m, d]) => l === 'info' && m === '커넥터 위치 지정' && d === got), JSON.stringify(logs));

    // the next picker starts in the kept folder
    answer = { canceled: true, filePaths: [] };
    await c.pick();
    t.check('the next picker opens in the kept folder', asked[asked.length - 1].defaultPath === 'Q:\\Games\\MabinogiMobile', asked[asked.length - 1].defaultPath);

    // one picker at a time
    release = () => {};
    answer = { canceled: false, filePaths: [B] };
    const p1 = c.pick();
    const p2 = g.__mobingiHost.cli.pick();
    const n = asked.length;
    release();
    const [r1, r2] = await Promise.all([p1, p2]);
    release = null;
    t.check('two asks while one picker is open: one picker, the same answer', p1 === p2 && r1 === r2 && r1.path === B && n === asked.length, `${n} ${asked.length}`);

    // set / clear (the agent command cli.set)
    c.set(A, 'agent:test');
    t.check('set(): kept, env, path(), logged with who', kept === A && env.MOBINGI_HOST_CLI === A && c.path() === A
      && logs.some(([, m, d]) => m === '커넥터 위치 지정' && d === `${A} (agent:test)`));
    c.set(null);
    t.check('set(null): cleared - kept undefined, env gone, path() null', kept === undefined && !('MOBINGI_HOST_CLI' in env) && c.path() === null);

    // a dialog that throws: nothing kept, { picked: false }, logged
    const c2 = lib.create({ get: () => undefined, save: () => { throw new Error('should not save'); }, dialog: { showOpenDialog: async () => { throw new Error('boom'); } },
      toast: () => {}, log: (l, m) => logs.push([l, m]), env: {}, global: {} });
    r = await c2.pick();
    t.check('a picker that fails: { picked: false }, a warn line', r.picked === false && logs.some(([l, m]) => l === 'warn' && m === '커넥터 위치 지정 실패'));

    // publish() at install with a kept path (the host starting again)
    const env3 = {};
    lib.create({ get: () => B, save: () => {}, dialog, toast: () => {}, log: () => {}, env: env3, global: {} }).install();
    t.check('a host starting with a kept path: env set at once', env3.MOBINGI_HOST_CLI === B);
    t.check('isCliFile: the name only, any case', lib.isCliFile(A) && lib.isCliFile('x/MABINOGIMOBILE_CLI.EXE') && !lib.isCliFile('x/MabinogiMobile.exe') && !lib.isCliFile(null));
  } catch (e) {
    t.fail('exception', e);
  }
  process.exit(t.done() ? 0 : 1);
})();
