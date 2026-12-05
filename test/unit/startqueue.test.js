// 애드온 부팅 (services/startqueue.js, user 2026-12-05): add-on starts through one queue - at most `parallel` at a
// time, the next when one before it is ready or its time is up; 최적 within 1..threads-2.
'use strict';
const t = require('../lib/check')();
const q = require('../../src/services/startqueue');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  try {
    // the range and 최적
    t.check('max = threads - 2 (16 -> 14), never under 1 (2 -> 1, 1 -> 1)', q.maxOf(16) === 14 && q.maxOf(2) === 1 && q.maxOf(1) === 1);
    t.check(`최적: 1 up to 17 threads (4, 8, 16 - the 16-thread PC that stuttered), 2 from 18, never over CAP (${q.CAP})`,
      q.optimal(4) === 1 && q.optimal(8) === 1 && q.optimal(16) === 1 && q.optimal(17) === 1 && q.optimal(18) === 2 && q.optimal(32) === 2 && q.optimal(64) === q.CAP,
      [4, 8, 16, 17, 18, 32, 64].map((n) => q.optimal(n)).join());
    t.check('최적 always within 1..max', [1, 2, 3, 4, 6, 8, 12, 16, 24, 32, 128].every((n) => q.optimal(n) >= 1 && q.optimal(n) <= q.maxOf(n)));
    t.check('limit: auto / missing / junk = 최적; a number clamped to max', q.limitOf('auto', 16) === q.optimal(16) && q.limitOf(undefined, 16) === q.optimal(16)
      && q.limitOf('x', 16) === q.optimal(16) && q.limitOf(0, 16) === q.optimal(16) && q.limitOf(3, 16) === 3 && q.limitOf(99, 16) === 14 && q.limitOf(5, 4) === 2);

    // order and how many at once: each start is ready 60 ms after it began
    const log = [];
    let live = 0;
    let most = 0;
    const readyAt = new Map();
    const mk = (limit) => q.create({ parallel: () => limit, threads: 16, timeoutMs: 1000,
      ready: async (id) => { await wait(60); readyAt.set(id, Date.now()); live -= 1; } });
    const start = (id) => async () => { live += 1; most = Math.max(most, live); log.push(id); return { ok: true }; };
    let Q = mk(1);
    await Promise.all(['a', 'b', 'c', 'd'].map((id) => Q.run(id, start(id))));
    await wait(300);
    t.check('parallel 1: in the order asked, one at a time', log.join() === 'a,b,c,d' && most === 1, `${log.join()} most ${most}`);

    log.length = 0; most = 0; live = 0;
    Q = mk(2);
    const t0 = Date.now();
    await Promise.all(['a', 'b', 'c', 'd'].map((id) => Q.run(id, start(id))));
    await wait(300);
    t.check('parallel 2: never more than 2 starting at once', most === 2 && log.join() === 'a,b,c,d', `most ${most}`);
    t.check('...2 rounds of ~60 ms (not 4)', readyAt.get('d') - t0 < 200, `${readyAt.get('d') - t0} ms`);

    // run() answers with start()'s own result as soon as it started (a caller is not kept until ready)
    Q = q.create({ parallel: 1, threads: 16, timeoutMs: 1000, ready: () => wait(200) });
    const t1 = Date.now();
    const r = await Q.run('x', async () => ({ ok: true, v: 7 }));
    t.check("run(): start()'s result, before the add-on is ready", r.v === 7 && Date.now() - t1 < 100, `${Date.now() - t1} ms`);
    const t2 = Date.now();
    await Q.run('y', async () => ({ ok: true }));
    t.check('...the next start waited for it to be ready', Date.now() - t2 >= 150, `${Date.now() - t2} ms`);

    // the time limit: a ready that never comes holds the queue only timeoutMs
    const warn = [];
    Q = q.create({ parallel: 1, threads: 16, timeoutMs: 120, ready: () => new Promise(() => {}), log: (l, id, m) => warn.push(`${l} ${id} ${m}`) });
    const t3 = Date.now();
    await Q.run('slow', async () => ({ ok: true }));
    await Q.run('next', async () => ({ ok: true }));
    const took = Date.now() - t3;
    t.check('never ready: the next starts after the time limit', took >= 110 && took < 400, `${took} ms`);
    t.check('...said in the log (warn, which add-on)', warn.length === 1 && /^warn slow /.test(warn[0]), warn.join(' | '));
    await wait(150);
    t.check('...recorded as timed out', Q.stats().recent.some((x) => x.id === 'slow' && x.timedOut) && Q.stats().recent.some((x) => x.id === 'next' && x.timedOut));

    // a failed start frees its place at once (no ready wait); a throw too - and the caller gets it
    let readyCalls = 0;
    Q = q.create({ parallel: 1, threads: 16, timeoutMs: 1000, ready: async () => { readyCalls += 1; await wait(300); } });
    const t4 = Date.now();
    const bad = await Q.run('bad', async () => ({ ok: false, why: 'x' }));
    let thrown = null;
    try { await Q.run('boom', async () => { throw new Error('boom'); }); } catch (e) { thrown = e.message; }
    await Q.run('fine', async () => ({ ok: true }));
    t.check('a failed start: its result, its place freed at once (no ready wait)', bad.ok === false && readyCalls === 1 && Date.now() - t4 < 150, `${Date.now() - t4} ms, ready ${readyCalls}`);
    t.check('a start that throws: the caller gets the error, the queue goes on', thrown === 'boom');

    // the setting read each time (changed in the menu: the next start uses it)
    let lim = 1;
    log.length = 0; most = 0; live = 0;
    Q = q.create({ parallel: () => lim, threads: 16, timeoutMs: 1000, ready: async () => { await wait(50); live -= 1; } });
    const ps = ['a', 'b', 'c', 'd', 'e'].map((id) => Q.run(id, start(id)));
    lim = 3;
    await Promise.all(ps);
    await wait(200);
    t.check('the limit is read at each start (raised: more at once from then on)', most >= 2 && most <= 3, `most ${most}`);
  } catch (e) { t.fail('startqueue', e); }
  process.exit(t.done() ? 0 : 1);
})();
