// 커넥터 위치 (services/clipath.js, user 2026-12-06): the host keeps one MabinogiMobile_CLI.exe path for the add-ons and
// hands it on - the hook (globalThis.__mobingiHost, contract 1: cli.path / cli.pick) and env MOBINGI_HOST_CLI; cli.pick()
// opens the host's 커넥터 위치 card (user 2026-12-07 - shared/clicard.js; here a stand-in) and answers when it closes
// (picked = the path changed; one card at a time); set / clear.
// Stand-ins only: a fake card, env and global objects - no window, no real settings.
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
    const logs = [];
    let opened = 0;
    let closeWith = null;            // what the stand-in card does before it closes
    let release = null;
    const open = () => {
      opened += 1;
      const run = () => { const changed = closeWith ? closeWith() : false; return { changed, path: kept || null }; };
      return release ? new Promise((r) => { release = () => r(run()); }) : Promise.resolve(run());
    };
    const c = lib.create({ get: () => kept, save: (p) => { kept = p; }, open, log: (l, m, d) => logs.push([l, m, d]), env, global: g });

    c.install();
    t.check('install: the hook, contract 1, cli.path / cli.pick', g.__mobingiHost && g.__mobingiHost.contract === 1
      && typeof g.__mobingiHost.cli.path === 'function' && typeof g.__mobingiHost.cli.pick === 'function');
    t.check('nothing kept: path() null, no env', g.__mobingiHost.cli.path() === null && !('MOBINGI_HOST_CLI' in env));

    // closed with nothing changed
    let r = await g.__mobingiHost.cli.pick();
    t.check('pick() opens the card; closed unchanged: { picked: false, path: null }', opened === 1 && r.picked === false && r.path === null, JSON.stringify(r));

    // the card saved a path (it calls set - as main.js wires it)
    closeWith = () => { c.set(A, '화면'); return true; };
    r = await c.pick();
    t.check('saved in the card: { picked: true, path }', r.picked === true && r.path === A && kept === A, JSON.stringify(r));
    t.check('...path() and env MOBINGI_HOST_CLI = it at once (no restart)', g.__mobingiHost.cli.path() === A && env.MOBINGI_HOST_CLI === A);
    t.check('...logged with who', logs.some(([l, m, d]) => l === 'info' && m === '커넥터 위치 지정' && d === `${A} (화면)`), JSON.stringify(logs));

    // 자동 감지 in the card dropped the pick
    closeWith = () => { c.set(null, '화면'); return true; };
    r = await c.pick();
    t.check('자동 감지 dropped it: { picked: true, path: null }, env gone', r.picked === true && r.path === null && !('MOBINGI_HOST_CLI' in env), JSON.stringify(r));

    // one card at a time
    closeWith = () => { c.set(B); return true; };
    release = () => {};
    const p1 = c.pick();
    const p2 = g.__mobingiHost.cli.pick();
    const n = opened;
    release();
    const [r1, r2] = await Promise.all([p1, p2]);
    release = null;
    t.check('two asks while the card is open: one card, the same answer', p1 === p2 && r1 === r2 && r1.path === B && n === opened, `${n} ${opened}`);

    // set / clear (the agent command cli.set)
    c.set(A, 'agent:test');
    t.check('set(): kept, env, path(), logged with who', kept === A && env.MOBINGI_HOST_CLI === A && c.path() === A
      && logs.some(([, m, d]) => m === '커넥터 위치 지정' && d === `${A} (agent:test)`));
    c.set(null);
    t.check('set(null): cleared - kept undefined, env gone, path() null', kept === undefined && !('MOBINGI_HOST_CLI' in env) && c.path() === null);

    // a card that fails: nothing kept, { picked: false }, logged
    const c2 = lib.create({ get: () => undefined, save: () => { throw new Error('should not save'); }, open: async () => { throw new Error('boom'); },
      log: (l, m) => logs.push([l, m]), env: {}, global: {} });
    r = await c2.pick();
    t.check('a card that fails: { picked: false }, a warn line', r.picked === false && logs.some(([l, m]) => l === 'warn' && m === '커넥터 위치 지정 실패'));

    // publish() at install with a kept path (the host starting again)
    const env3 = {};
    lib.create({ get: () => B, save: () => {}, open, log: () => {}, env: env3, global: {} }).install();
    t.check('a host starting with a kept path: env set at once', env3.MOBINGI_HOST_CLI === B);
    t.check('isCliFile: the name only, any case', lib.isCliFile(A) && lib.isCliFile('x/MABINOGIMOBILE_CLI.EXE') && !lib.isCliFile('x/MabinogiMobile.exe') && !lib.isCliFile(null));
  } catch (e) {
    t.fail('exception', e);
  }
  process.exit(t.done() ? 0 : 1);
})();
