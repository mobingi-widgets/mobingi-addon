// 업데이트 대기열 (user 2026-12-05: "A 업데이트 중에 B 업데이트를 누를 수 없었음" - an update can be asked for at
// any time; they run one after another). One queue for the add-ons' updates: an add-on is in it once; first in, first
// done; one runs at a time. The host's own update waits until it is empty (main.js).
//   create({ run: async (id, { onStep, cancelled }) -> result, onChange?, log? }) ->
//     add(id, by?) -> { added, position, done: Promise<result> }   (already in it: added false, the same done)
//     remove(id) -> 'removed' (waiting: gone, its done gives { ok: false, cancelled: true }) | 'stopping' (running:
//                   cancelled() turns true - run() decides how far it still goes) | null (not in it)
//     items() -> [{ id, state: 'running' | 'waiting', position (0 = running), by, at, step }]
//     position(id) -> 0 running, n waiting n-th, null not in it
//     busy() · idle() -> Promise resolved when empty · recent() -> the last results
'use strict';

function create({ run, onChange = () => {}, log = () => {} }) {
  const waiting = [];                 // { id, by, at, done, resolve }
  let current = null;                 // { id, by, at, done, resolve, step, cancel }
  const idleWaiters = [];
  const results = [];

  const changed = () => { try { onChange(); } catch { /* a listener's fault is not the queue's */ } };
  function settleIdle() {
    if (current || waiting.length) return;
    while (idleWaiters.length) idleWaiters.shift()();
  }

  async function next() {
    if (current || !waiting.length) { settleIdle(); return; }
    current = waiting.shift();
    current.cancel = false;
    current.step = null;
    changed();
    const me = current;
    let r;
    try {
      r = await run(me.id, {
        onStep: (s) => { me.step = s; changed(); },
        cancelled: () => me.cancel,
      });
    } catch (e) {
      r = { ok: false, why: (e && e.message) || String(e) };
    }
    if (!r || typeof r !== 'object') r = { ok: !!r };
    results.push({ id: me.id, ok: !!r.ok, why: r.why || null, cancelled: !!r.cancelled, at: new Date().toISOString() });
    if (results.length > 20) results.shift();
    current = null;
    me.resolve(r);
    changed();
    next();
  }

  function add(id, by = null) {
    const there = (current && current.id === id) ? current : waiting.find((w) => w.id === id);
    if (there) return { added: false, position: position(id), done: there.done };
    let resolve;
    const done = new Promise((res) => { resolve = res; });
    waiting.push({ id, by, at: new Date().toISOString(), done, resolve });
    const pos = position(id);
    changed();
    next();
    return { added: true, position: position(id) ?? pos, done };
  }

  function remove(id) {
    if (current && current.id === id) {
      current.cancel = true;
      log('info', id, '업데이트 대기열에서 뺌 — 받는 중이면 멈춤');
      changed();
      return 'stopping';
    }
    const i = waiting.findIndex((w) => w.id === id);
    if (i < 0) return null;
    const [w] = waiting.splice(i, 1);
    w.resolve({ ok: false, cancelled: true, why: '대기열에서 뺌' });
    results.push({ id, ok: false, why: '대기열에서 뺌', cancelled: true, at: new Date().toISOString() });
    changed();
    settleIdle();
    return 'removed';
  }

  function position(id) {
    if (current && current.id === id) return 0;
    const i = waiting.findIndex((w) => w.id === id);
    return i < 0 ? null : i + 1;
  }

  function items() {
    const out = [];
    if (current) out.push({ id: current.id, state: 'running', position: 0, by: current.by, at: current.at, step: current.step, stopping: !!current.cancel });
    waiting.forEach((w, i) => out.push({ id: w.id, state: 'waiting', position: i + 1, by: w.by, at: w.at, step: null }));
    return out;
  }

  const busy = () => !!current || waiting.length > 0;
  const idle = () => (busy() ? new Promise((res) => idleWaiters.push(res)) : Promise.resolve());

  return { add, remove, items, position, busy, idle, recent: () => results.slice() };
}

module.exports = { create };
