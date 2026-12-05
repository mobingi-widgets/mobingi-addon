// 애드온 부팅 (user 2026-12-05): the add-ons come on through one queue - at most `parallel` starting at a time; the
// next one goes when one before it is ready (its windows have drawn their first page) or its time is up. The host's
// own start, its restart after an update and addon.update all go through it (2026-12-05: 4 add-ons switched on in
// the same second gave the user 10 s+ of stutter in the game).
//
// parallel: a number 1..max(1, threads - 2), or 'auto' = optimal(threads) (the user's "최적": within 1..threads-2)
//   create({ parallel: () => n | 'auto', threads, ready: (id, ms) => Promise, timeoutMs, now, log }) ->
//   { run(id, start) -> Promise<start()'s result>, size(), running(), limit(), stats() }
// start() is the add-on's own start; ready(id, ms) resolves when it is ready or ms is up (the runtime's whenReady).
// A start that fails (ok false or a throw) frees its place at once.
'use strict';

const os = require('os');

// the user's range: 1..(logical threads - 2), never under 1
const maxOf = (threads) => Math.max(1, Math.floor(Number(threads) || 1) - 2);
// 최적 (measured 2026-12-05, runs/perf/startload-20261205-175131: on a 16-thread PC one add-on's start = a 1-2 s burst of
// ~1 core of Electron + ~1 core of Defender scanning the new processes; 2 at once ~2 + 2, 4 at once ~3 + 2 for 2 s and
// the game's own CPU down by a third): one per 8 threads of the range, at most CAP - 1 up to 17 threads, 2 from 18
const CAP = 2;
const optimal = (threads) => Math.max(1, Math.min(CAP, Math.floor(maxOf(threads) / 8)));
function limitOf(parallel, threads) {
  if (parallel === 'auto' || parallel === undefined || parallel === null) return optimal(threads);
  const n = Math.floor(Number(parallel));
  if (!Number.isFinite(n) || n < 1) return optimal(threads);
  return Math.min(n, maxOf(threads));
}

function create({ parallel = () => 'auto', threads = os.cpus().length, ready = async () => {}, timeoutMs = 8000, now = Date.now, log = () => {} } = {}) {
  const waiting = [];                 // { id, start, resolve, reject, at }
  let active = 0;
  const done = [];                    // { id, waited, took, timedOut, ok }
  const limit = () => limitOf(typeof parallel === 'function' ? parallel() : parallel, threads);

  function pump() {
    while (active < limit() && waiting.length) {
      const job = waiting.shift();
      active += 1;
      const t0 = now();
      (async () => {
        let r;
        let ok = false;
        let timedOut = false;
        try {
          r = await job.start();
          ok = !(r && r.ok === false);
          job.resolve(r);
        } catch (e) {
          job.reject(e);
        }
        if (ok) {
          let t;
          const limitP = new Promise((res) => { t = setTimeout(() => { timedOut = true; res(); }, timeoutMs); });
          try {
            const rr = await Promise.race([Promise.resolve(ready(job.id, timeoutMs)).catch(() => {}), limitP]);
            if (rr && rr.why === 'timeout') timedOut = true;          // (the runtime's own clock ran out first)
          } finally { clearTimeout(t); }
        }
        const rec = { id: job.id, waited: t0 - job.at, took: now() - t0, timedOut, ok };
        done.push(rec);
        if (done.length > 50) done.shift();
        if (timedOut) log('warn', job.id, `준비 확인 시간 초과 (${Math.max(1, Math.round(timeoutMs / 1000))}초) — 다음 애드온 시작`);
        active -= 1;
        pump();
      })();
    }
  }

  function run(id, start) {
    return new Promise((resolve, reject) => {
      waiting.push({ id, start, resolve, reject, at: now() });
      pump();
    });
  }

  return { run, size: () => waiting.length, running: () => active, limit, stats: () => ({ limit: limit(), active, waiting: waiting.map((j) => j.id), recent: done.slice(-10) }) };
}

module.exports = { create, optimal, maxOf, limitOf, CAP };
