// The settings window - all add-on management (user 2026-11-30). It talks to the host only (window.host.do): list,
// install · update · remove · on · off, and is told when something changed (a job's step, its result). It knows
// nothing of which implementation runs behind (stand-ins or real) - it draws what list() returns.
const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const WORDS = { install: '설치', update: '업데이트', remove: '삭제', on: '켜기', off: '끄기', purge: '데이터 지우기' };

function button(label, cls, cmd, a, disabled, tip) {
  const b = el('button', `btn ${cls || ''}`, label);
  b.disabled = !!disabled;
  if (tip) b.title = tip;
  b.dataset.cmd = cmd;
  b.addEventListener('click', () => window.host.do(cmd, a.id));
  return b;
}

// no icon: the first letter of its name on the apps' blue rounded tile
function letterTile(name) { return el('span', 'icon tile', [...String(name || '?')][0] || '?'); }

function card(a) {
  const c = el('div', `app${a.ok ? '' : ' bad'}`);
  c.dataset.id = a.id;
  const top = el('div', 'top');
  // its icon (main.js iconFor: the installed copy's own, else the signed list's), else the name's first letter on the
  // same tile (user 2026-12-01)
  let ic;
  if (a.icon) {
    ic = document.createElement('img');
    ic.className = 'icon';
    ic.alt = '';
    ic.src = a.icon;
    ic.addEventListener('error', () => ic.replaceWith(letterTile(a.name)));
  } else ic = letterTile(a.name);
  top.append(ic, el('span', 'name', a.name), el('span', 'ver', `v${a.version}`));
  const st = a.running ? ['켜짐', 'on'] : a.update ? [`업데이트 있음 (설치 v${a.installed})`, 'upd'] : a.installed ? [`설치됨 v${a.installed}`, ''] : ['설치 안 됨', ''];
  top.append(el('span', `state ${st[1]}`, st[0]));
  c.append(top, el('div', 'summary', a.summary || ''));
  const perms = el('div', 'perms');
  for (const p of a.permissions) {
    const chip = el('span', `perm${p.id === 'connector.paid' ? ' paid' : ''}`, p.label);
    chip.title = p.id === 'net' && a.hosts.length ? `접속하는 곳: ${a.hosts.join(', ')}` : p.id;
    perms.append(chip);
  }
  c.append(perms);
  const busy = !!a.job;
  const row = el('div', 'row');
  if (!a.ok) row.append(el('span', 'why', a.why));
  else if (!a.installed) row.append(button('설치', 'primary', 'install', a, busy));
  else {
    if (a.update) row.append(button(`업데이트 → v${a.version}`, 'primary', 'update', a, busy));
    if (a.running) row.append(button('끄기', '', 'off', a, busy));
    else row.append(button('켜기', a.update ? '' : 'primary', 'on', a, busy));
    row.append(button('삭제', 'danger', 'remove', a, busy));
  }
  // a removed add-on's data left behind (user 2026-12-01): its own button, with its size
  if (a.ok && !a.installed && a.leftover != null) row.append(button(`데이터 지우기 · ${size(a.leftover)}`, 'danger', 'purge', a, busy, '삭제한 뒤 남은 이 애드온의 설정 · 기록'));
  c.append(row);
  if (a.job) {
    const j = el('div', 'job');
    const bar = el('div', 'bar');
    const fill = el('i');
    fill.style.width = `${a.job.of ? Math.round((100 * a.job.n) / a.job.of) : 5}%`;
    bar.append(fill);
    j.append(bar, el('div', 'jobtext', `${WORDS[a.job.cmd] || a.job.cmd} ${a.job.of ? `${a.job.n}/${a.job.of} · ` : ''}${a.job.text || ''}`));
    c.append(j);
  } else if (a.result) {
    c.append(el('div', `result ${a.result.ok ? 'ok' : 'bad'}`, `${WORDS[a.result.cmd] || a.result.cmd} ${a.result.ok ? `끝${a.result.note ? ` · ${a.result.note}` : ''}` : `안 됨 — ${a.result.why || ''}`}`));
  }
  return c;
}

const size = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)}MB` : n >= 1024 ? `${Math.round(n / 1024)}KB` : `${n}B`);

// when the list was read: "11월 30일 13:52" in this PC's time (a bare date as it is)
function readAt(s) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return s;
  return `${d.getMonth() + 1}월 ${d.getDate()}일 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

async function draw() {
  const L = await window.host.do('list');
  $('demo').hidden = L.impl !== 'stub';
  $('host').textContent = `호스트 v${L.host}${L.updated ? ` · 목록 ${readAt(L.updated)}` : ''}`;
  $('error').hidden = !L.error;
  $('error').textContent = L.error || '';
  $('apps').replaceChildren(...L.apps.map(card));
  $('history').replaceChildren(...L.history.map((h) => {
    const li = el('li');
    li.append(`${new Date(h.at).toTimeString().slice(0, 8)} ${h.id} ${WORDS[h.cmd] || h.cmd} `, el('span', h.ok ? 'ok' : 'bad', h.ok ? '끝' : `안 됨 — ${h.why || ''}`));
    return li;
  }));
  if (!L.history.length) $('history').append(el('li', 'dim', '없음'));
  // 부팅 시 자동 실행 (shared/autostart.js button): greyed in a source copy - it never registers
}

async function memory() {
  const m = await window.host.do('metrics');
  // private bytes - what this host alone holds; the working sets counted together include the shared DLL pages of
  // every process again and again (so they read far higher)
  $('mem').textContent = `호스트 메모리 ${m.privateMb}MB · 프로세스 ${m.processes}개`;
  $('mem').title = `전용 메모리 합 ${m.privateMb}MB (프로세스마다 따로 쥔 몫)\n작업 집합 합 ${m.mb}MB — 공유 DLL이 프로세스마다 거듭 세어져 큼\n${Object.entries(m.byType).map(([k, v]) => `${k} ${v}`).join(' · ')}`;
}

window.host.onChange(draw);
draw();
memory();
setInterval(memory, 5000);
