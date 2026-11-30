// installer stand-in (user 2026-11-30: the local concept downloads nothing). It walks the real steps - download,
// verify, unpack, register - with a short pause each so the settings window shows the flow, checks what the real one
// would check from the entry alone (a digest in the right shape, the version), and keeps what is "installed" in the
// host's own settings (<data>/installed.json) - nothing else on disk, nothing on the network.
'use strict';

const fs = require('fs');
const path = require('path');

const STEPS = { install: ['download', 'verify', 'unpack', 'register'], remove: ['files', 'register'] };
const TEXT = {
  download: (e) => `내려받는 중 — ${e.id}-${e.version}.zip (시연: 받지 않음)`,
  verify: () => '서명 확인 (시연: 목록의 다이제스트 모양만 확인)',
  unpack: () => '푸는 중 (시연: 파일을 만들지 않음)',
  register: () => '설치 목록에 기록',
  files: () => '애드온 파일 지우는 중 (시연: 지울 파일 없음)',
};

function create({ dataDir, delay = 350 }) {
  const regFile = path.join(dataDir, 'installed.json');
  const read = () => { try { return JSON.parse(fs.readFileSync(regFile, 'utf8')); } catch { return {}; } };
  const write = (r) => { fs.mkdirSync(dataDir, { recursive: true }); fs.writeFileSync(regFile, JSON.stringify(r, null, 1)); };
  const pause = () => new Promise((r) => setTimeout(r, delay));

  async function walk(kind, entry, onStep) {
    const steps = STEPS[kind];
    for (const [k, step] of steps.entries()) {
      if (onStep) onStep({ step, n: k + 1, of: steps.length, text: TEXT[step](entry) });
      await pause();
      if (step === 'verify' && !/^[0-9a-f]{64}$/.test(entry.digest || '')) return { ok: false, why: '서명(다이제스트)이 없거나 모양이 틀림 — 설치하지 않음' };
    }
    return { ok: true };
  }

  return {
    stub: true,
    installed: read,
    dirOf: (id) => path.join(dataDir, 'addons', id),       // (where the real one puts it - nothing there in the stand-in)
    async install(entry, { onStep } = {}) {
      const r = await walk('install', entry, onStep);
      if (!r.ok) return r;
      const reg = read();
      reg[entry.id] = { version: entry.version, at: new Date().toISOString(), enabled: reg[entry.id] ? !!reg[entry.id].enabled : false, stub: true };
      write(reg);
      return { ok: true, version: entry.version };
    },
    async remove(id, { onStep } = {}) {
      const reg = read();
      if (!reg[id]) return { ok: false, why: '설치되어 있지 않음' };
      await walk('remove', { id }, onStep);
      delete reg[id];
      write(reg);
      return { ok: true };
    },
    setEnabled(id, on) {
      const reg = read();
      if (!reg[id]) return false;
      reg[id].enabled = !!on;
      write(reg);
      return true;
    },
  };
}

module.exports = { create, STEPS };
