// runtime stand-in (user 2026-11-30: nothing is really switched on). It says what the real one would do - load the
// add-on's entry point in the host's process, open its overlay windows - and keeps "running" in memory only.
'use strict';

function create({ delay = 350, installed }) {
  const running = new Map();          // id -> { since, windows }
  const pause = () => new Promise((r) => setTimeout(r, delay));
  return {
    stub: true,
    async start(entry, { onStep } = {}) {
      if (!(installed() || {})[entry.id]) return { ok: false, why: '설치되어 있지 않음' };
      if (running.has(entry.id)) return { ok: false, why: '이미 켜져 있음' };
      if (onStep) onStep({ step: 'load', n: 1, of: 2, text: `${entry.main} 불러오는 중 (시연: 불러오지 않음)` });
      await pause();
      if (onStep) onStep({ step: 'windows', n: 2, of: 2, text: '오버레이 창 여는 중 (시연: 창을 열지 않음)' });
      await pause();
      running.set(entry.id, { since: Date.now(), windows: 0 });
      return { ok: true };
    },
    async stop(id) { return { ok: running.delete(id) }; },
    state: (id) => ({ running: running.has(id), windows: 0 }),
    stopAll() { running.clear(); },
  };
}

module.exports = { create };
