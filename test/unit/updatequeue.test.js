// 업데이트 대기열 (services/updatequeue.js, user 2026-12-05): one at a time, first in first done, an add-on once,
// taken out while waiting (gone) or while running (cancelled() turns true), idle() when empty.
'use strict';
const t = require('../lib/check')();
const Q = require('../../src/services/updatequeue');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  try {
    const ran = [];
    let live = 0;
    let most = 0;
    const gates = new Map();
    const q = Q.create({
      run: async (id, { onStep, cancelled }) => {
        live += 1; most = Math.max(most, live);
        ran.push(id);
        onStep({ step: 'download', n: 1, of: 5, text: '받는 중' });
        for (let i = 0; i < 20; i += 1) {
          if (cancelled()) { live -= 1; return { ok: false, cancelled: true, why: '대기열에서 뺌' }; }
          if (gates.get(id) === 'fail') { live -= 1; return { ok: false, why: '받는 중 끊김' }; }
          await wait(10);
        }
        live -= 1;
        return { ok: true, version: '1.1.0' };
      },
    });
    const a = q.add('a', '화면');
    const b = q.add('b', '화면');
    const c = q.add('c', '에이전트');
    t.check('add: a running (position 0), b 1st, c 2nd waiting', a.added && q.position('a') === 0 && q.position('b') === 1 && q.position('c') === 2, JSON.stringify(q.items().map((x) => [x.id, x.state, x.position])));
    const again = q.add('b', '모두 업데이트');
    t.check('the same add-on again: not added twice, the same done', !again.added && again.done === b.done && q.items().length === 3);
    t.check('items: the running one has its step', q.items()[0].step && q.items()[0].step.text === '받는 중' && q.items()[1].state === 'waiting');
    t.check('remove a waiting one: gone at once, its done says cancelled', q.remove('c') === 'removed' && q.position('c') === null);
    const rc = await c.done;
    t.check('...its result: ok false, cancelled', rc.ok === false && rc.cancelled === true);
    const [ra, rb] = await Promise.all([a.done, b.done]);
    t.check('one at a time, in order: a then b', ran.join() === 'a,b' && most === 1 && ra.ok && rb.ok, `${ran.join()} most ${most}`);
    t.check('empty after: not busy, idle() at once', !q.busy() && await Promise.race([q.idle().then(() => true), wait(50).then(() => false)]));

    // remove the running one: cancelled() true, its own run decides
    ran.length = 0;
    const d = q.add('d');
    const e = q.add('e');
    await wait(30);
    t.check('remove the running one: "stopping" (it is told, it is not dropped)', q.remove('d') === 'stopping' && q.items()[0].stopping === true);
    const rd = await d.done;
    await e.done;
    t.check('...it stopped (cancelled), the next went on', rd.cancelled === true && ran.join() === 'd,e');

    // a failure does not stop the queue
    gates.set('f', 'fail');
    const f = q.add('f');
    const g = q.add('g');
    const [rf, rg] = await Promise.all([f.done, g.done]);
    t.check('a failure: its result, the next one still done', rf.ok === false && /끊김/.test(rf.why) && rg.ok);
    t.check('recent: the last results (ok, why, cancelled)', q.recent().some((x) => x.id === 'f' && !x.ok) && q.recent().some((x) => x.id === 'c' && x.cancelled));

    // run() throwing: a failed result, the queue goes on
    const q2 = Q.create({ run: async (id) => { if (id === 'x') throw new Error('boom'); return { ok: true }; } });
    const x = q2.add('x');
    const y = q2.add('y');
    const [rx, ry] = await Promise.all([x.done, y.done]);
    t.check('run() throws: ok false with the message; the next done', rx.ok === false && rx.why === 'boom' && ry.ok);

    // idle() waits for the whole queue (the host's own update)
    const q3 = Q.create({ run: async () => { await wait(40); return { ok: true }; } });
    q3.add('p'); q3.add('q');
    const t0 = Date.now();
    await q3.idle();
    t.check('idle(): only when the last one is done', Date.now() - t0 >= 70 && !q3.busy(), `${Date.now() - t0} ms`);

    // onChange on every change
    let changes = 0;
    const q4 = Q.create({ run: async () => ({ ok: true }), onChange: () => { changes += 1; } });
    await q4.add('z').done;
    t.check('onChange: told when added, started, done', changes >= 3, String(changes));
  } catch (e) { t.fail('updatequeue', e); }
  process.exit(t.done() ? 0 : 1);
})();
