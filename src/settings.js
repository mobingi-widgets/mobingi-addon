// The settings window - all add-on management (user 2026-11-30), laid out like VS Code's extensions view (user
// 2026-12-01): two sections that fold - 설치됨 n / 사용 가능 n - and a card per add-on:
//   [icon 32] name (…)  꺼짐  ⚠                version | ↑ new version
//             one line (…)
//             mobingi-widgets ✓                       ⚙ | 설치
// ⚙ opens the host's menu for it (the overlays' shared menu, main.js gearItems): 켜기 끔|켬 · 업데이트 → v… · 권한 · 삭제….
// On the card itself too (user 2026-12-07 - one thought less): [업데이트] (a new version, not in the update queue) · 끔|켬
// (dim while a job or the queue has it, as the menu's) · ⚙; a right-click anywhere on the card = the ⚙ menu at the pointer.
// A job in progress: a thin bar in its card. A failure: ⚠ by the name, why in its tooltip. A success says nothing here
// (the app log keeps it). It talks to the host only (window.host.do) and draws what list() returns, whatever runs
// behind (stand-ins or real).
const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const WORDS = { install: '설치', update: '업데이트', remove: '삭제', on: '켜기', off: '끄기', purge: '데이터 지우기' };
const ICONS = {
  refresh: '<path d="M13.4 8a5.4 5.4 0 1 1-1.6-3.8"/><path d="M12.3 1.8v2.8H9.5"/>',
  chev: '<path d="M4 6l4 4 4-4"/>',
  warn: '<path d="M8 1.9 14.6 13.6H1.4z"/><path d="M8 6.2v3.6"/><path d="M8 11.7v.1"/>',
  verified: '<path d="M8 1.6l1.6 1.2 2-.1.6 1.9 1.6 1.2-.6 1.9.6 1.9-1.6 1.2-.6 1.9-2-.1L8 14.4l-1.6-1.2-2 .1-.6-1.9-1.6-1.2.6-1.9-.6-1.9 1.6-1.2.6-1.9 2 .1z"/><path d="M5.6 8.1l1.7 1.7 3.2-3.4"/>',
  // a cog with teeth (user 2026-12-07, A - the rays before read as a sun)
  gear: '<path d="M6.9 1.5h2.2l.4 1.9 1.3.6 1.7-1 1.5 1.5-1 1.7.6 1.3 1.9.4v2.2l-1.9.4-.6 1.3 1 1.7-1.5 1.5-1.7-1-1.3.6-.4 1.9H6.9l-.4-1.9-1.3-.6-1.7 1-1.5-1.5 1-1.7-.6-1.3-1.9-.4V6.9l1.9-.4.6-1.3-1-1.7 1.5-1.5 1.7 1 1.3-.6z"/><circle cx="8" cy="8" r="2.2"/>',
};
// (fixed shapes from this file - no text from the list goes through innerHTML)
function icon(n) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 16 16');
  s.innerHTML = ICONS[n];
  return s;
}
const size = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)}MB` : n >= 1024 ? `${Math.round(n / 1024)}KB` : `${n}B`);

// ---------------------------------------------------------------- search and filters (user 2026-12-01)
ICONS.search = '<circle cx="7" cy="7" r="4.6"/><path d="M10.4 10.4l3.6 3.6"/>';
// 종류: early -> 얼리 액세스, a pre-release on offer -> 베타, else 정식 (one can be both early and beta: either chip shows it)
const kindsOf = (a) => [a.early && 'early', a.beta && 'beta', !a.early && !a.beta && 'stable'].filter(Boolean);
const stateOf = (a) => (a.installed ? 'installed' : 'available');
const GROUPS = { kind: ['stable', 'beta', 'early'], state: ['installed', 'available'] };
// the chips on - kept in the host's host.json (user 2026-12-01; the search is not kept: an empty list on opening would
// puzzle); every chip on at first
const filters = Object.fromEntries(Object.entries(GROUPS).map(([g, vs]) => [g, new Set(vs)]));
const loadFilters = async () => {
  const saved = await window.host.do('filters');
  if (!saved) return;
  for (const [g, vs] of Object.entries(GROUPS)) if (Array.isArray(saved[g])) filters[g] = new Set(saved[g].filter((v) => vs.includes(v)));
};
const saveFilters = () => window.host.do('filters-set', Object.fromEntries(Object.entries(filters).map(([g, set]) => [g, [...set]])));
// the search: name and one line, case and spaces ignored
const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, '');
let query = '';
function shown(a) {
  const q = norm(query);
  if (q && !norm(a.name).includes(q) && !norm(a.summary).includes(q)) return false;
  if (!kindsOf(a).some((k) => filters.kind.has(k))) return false;
  return filters.state.has(stateOf(a));
}
function drawChips() {
  for (const box of document.querySelectorAll('.chips')) {
    const g = box.dataset.group;
    const all = GROUPS[g].every((v) => filters[g].has(v));
    for (const c of box.querySelectorAll('.chip')) c.classList.toggle('on', c.dataset.v === '*' ? all : filters[g].has(c.dataset.v));
  }
}
for (const box of document.querySelectorAll('.chips')) {
  box.addEventListener('click', (e) => {
    const c = e.target.closest('.chip');
    if (!c) return;
    const g = box.dataset.group;
    const v = c.dataset.v;
    if (v === '*') {
      // 전체: all on -> all off; otherwise -> all on (user 2026-12-01)
      const all = GROUPS[g].every((x) => filters[g].has(x));
      filters[g] = new Set(all ? [] : GROUPS[g]);
    } else if (filters[g].has(v)) filters[g].delete(v); else filters[g].add(v);
    saveFilters();
    drawChips();
    draw();
  });
}
$('searchicon').append(icon('search'));
$('q').addEventListener('input', () => { query = $('q').value; draw(); });
// with the 상태 filter the two sections stay (user 2026-12-01): 설치됨 / 사용 가능, each shown - head and all - while its
// 상태 chip is on, its count after filtering

// no icon: the first letter of its name on the apps' blue rounded tile
function letterTile(name) { return el('span', 'icon tile', [...String(name || '?')][0] || '?'); }
function iconOf(a) {
  if (!a.icon) return letterTile(a.name);
  const i = document.createElement('img');
  i.className = 'icon';
  i.alt = '';
  i.src = a.icon;
  i.addEventListener('error', () => i.replaceWith(letterTile(a.name)));
  return i;
}

let impl = null;
let ctxOpen = null;        // the add-on whose right-click menu is open
function card(a) {
  const off = !!a.installed && !a.running;
  const c = el('div', `app${off ? ' off' : ''}${ctxOpen === a.id ? ' ctx' : ''}`);
  c.dataset.id = a.id;
  // (for the tests and for anyone reading the page: what it is, in one word)
  c.dataset.state = !a.installed ? 'available' : a.update ? 'update' : a.running ? 'on' : 'off';
  c.append(iconOf(a));
  const body = el('div', 'body');
  const l1 = el('div', 'l1');
  const name = el('span', 'name', a.name);
  name.title = `${a.name} v${a.installed || a.version}${a.summary ? `\n${a.summary}` : ''}`;
  l1.append(name);
  if (off) {
    // (why it is off, when the host knows: "애드온의 종료로 꺼짐", or what 끄기 reclaimed - no result line any more)
    const tag = el('span', 'tag', '꺼짐');
    if (a.result && a.result.ok && a.result.note) tag.title = a.result.note;
    l1.append(tag);
  }
  // a failure: the last job's, else why it cannot be installed (another Electron, a newer host needed)
  const why = a.result && !a.result.ok ? `${WORDS[a.result.cmd] || a.result.cmd} 안 됨 — ${a.result.why || ''}` : !a.ok ? a.why : null;
  if (why) {
    const w = el('span', 'warn');
    w.append(icon('warn'));
    w.title = why;
    l1.append(w);
  }
  // 업데이트 대기열 (user 2026-12-05): waiting -> ↑ 대기 n
  const queued = a.job && a.job.queued;
  if (queued) {
    const u = el('span', 'upd queued', `↑ 대기 ${queued}`);
    u.title = `업데이트 대기 · ${queued}번째`;
    // ✕ (user 2026-12-05): out of the queue without opening ⚙ (dim while it swaps - a waiting one never does)
    const x = el('button', 'ib deq', '✕');
    x.type = 'button';
    x.dataset.deq = a.id;
    x.title = '대기열에서 빼기';
    x.disabled = ['swap', 'start'].includes(a.job.step);
    x.addEventListener('click', () => window.host.do('dequeue', a.id));
    l1.append(u, x);
  } else if (a.update) {
    const u = el('span', 'upd', `↑ ${a.version}`);
    u.title = `업데이트 v${a.installed} → v${a.version}`;
    l1.append(u);
  } else l1.append(el('span', 'ver', a.installed || a.version));
  // the list's version a pre-release (the host's 베타 받기 on - user 2026-12-01): a small yellow 베타 after it
  if (a.beta) {
    const b = el('span', 'betatag', '베타');
    b.title = '정식 전 시험판 — ☰ 메뉴의 베타 받기가 켜져 있어 보입니다';
    l1.append(b);
  }
  // an early-access app (☰ 얼리 액세스 앱 체험하기): a small sky-blue 얼리 액세스 after the version (and 베타)
  if (a.early) {
    const e = el('span', 'earlytag', '얼리 액세스');
    e.title = '다듬는 중인 앱 — 기능 · 화면이 자주 바뀔 수 있음';
    l1.append(e);
  }
  const l2 = el('div', 'l2', a.summary || '');
  l2.title = a.summary || '';
  const l3 = el('div', 'l3');
  const pub = el('span', 'pub', 'mobingi-widgets');
  if (impl !== 'stub') {
    const v = el('span', 'verified');
    v.append(icon('verified'));
    v.title = '서명 확인됨 — mobingi-widgets가 서명한 릴리스';
    pub.append(v);
  }
  const act = el('span', 'act');
  const busy = !!a.job;
  // 설치 ▾ (user 2026-12-01): the button = 설치 후 켜기; ▾ -> 설치 후 켜기 ✓ | 꺼 둔 채 설치 (this press only)
  if (!a.installed) {
    const sp = el('span', 'split');
    const b = el('button', 'btn', '설치');
    b.type = 'button';
    b.dataset.cmd = 'install';
    b.disabled = busy || !a.ok;
    b.title = a.ok ? '설치 후 켜기' : (a.why || '');
    b.addEventListener('click', () => window.host.do('install', { id: a.id, run: true }));
    const m = el('button', 'btn more', '▾');
    m.type = 'button';
    m.dataset.more = a.id;
    m.disabled = b.disabled;
    m.title = '꺼 둔 채 설치';
    m.addEventListener('click', () => {
      const r = m.getBoundingClientRect();
      window.host.do('install-menu', { id: a.id, x: r.left, y: r.top, w: r.width, h: r.height });
    });
    sp.append(b, m);
    act.append(sp);
  }
  // installed: [업데이트] (a new version, not queued, nothing running - the ⚙ menu's 업데이트 → v…) and 끔|켬 (the menu's
  // 켜기; dim while a job or the queue has it - the menu shows why)
  if (a.installed) {
    if (a.update && !busy) {
      const u = el('button', 'btn upbtn', '업데이트');
      u.type = 'button';
      u.dataset.upd = a.id;
      u.disabled = !a.ok;
      u.title = a.ok ? `v${a.installed} → v${a.version}` : (a.why || '');
      u.addEventListener('click', () => window.host.do('card', { id: a.id, pick: 'update' }));
      act.append(u);
    }
    const seg = el('span', `seg${busy ? ' disabled' : ''}`);
    seg.dataset.onoff = a.id;
    for (const [o, label] of [['off', '끔'], ['on', '켬']]) {
      const s = el('span', !!a.running === (o === 'on') ? 'on' : '', label);
      s.dataset.o = o;
      s.addEventListener('click', () => { if (!busy && !!a.running !== (o === 'on')) window.host.do('card', { id: a.id, pick: 'onoff', opt: o }); });
      seg.append(s);
    }
    act.append(seg);
  }
  // ⚙: installed -> its menu; removed with its data kept -> 데이터 지우기 there
  if (a.installed || a.leftover != null) {
    const g = el('button', 'ib gear');
    g.type = 'button';
    g.append(icon('gear'));
    g.dataset.gear = a.id;
    g.title = a.installed ? '켜기 · 끄기 · 업데이트 · 삭제 · 권한' : `데이터 지우기 (${size(a.leftover)})`;
    // (an add-on in the update queue keeps its ⚙: 업데이트 대기열에서 빼기 is there)
    g.disabled = busy && a.job.cmd !== 'update';
    g.addEventListener('click', () => {
      const r = g.getBoundingClientRect();
      window.host.do('gear', { id: a.id, x: r.left, y: r.top, w: r.width, h: r.height });
    });
    act.append(g);
  }
  l3.append(pub, act);
  // a right-click on the card: the ⚙ menu at the pointer (a small button is hard to hit - user 2026-12-07)
  if (a.installed || a.leftover != null) {
    c.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      // (the card marked while its menu is open - by id: a redraw meanwhile makes a new card)
      ctxOpen = a.id;
      c.classList.add('ctx');
      window.host.do('ctx', { id: a.id, x: e.clientX, y: e.clientY, w: 0, h: 0 }).finally(() => {
        if (ctxOpen === a.id) ctxOpen = null;
        const now = document.querySelector(`.app[data-id="${CSS.escape(a.id)}"]`);
        if (now) now.classList.remove('ctx');
      });
    });
  }
  body.append(l1, l2, l3);
  if (a.job && !queued) {
    const bar = el('div', 'bar');
    const fill = el('i');
    fill.style.width = `${a.job.of ? Math.round((100 * a.job.n) / a.job.of) : 5}%`;
    bar.append(fill);
    bar.title = `${WORDS[a.job.cmd] || a.job.cmd} ${a.job.of ? `${a.job.n}/${a.job.of} · ` : ''}${a.job.text || ''}`;
    bar.dataset.job = a.job.cmd;
    body.append(bar);
  }
  c.append(body);
  c.dataset.sig = JSON.stringify(a);
  return c;
}

// the two sections fold; which are folded is kept for this window (and the next time it opens)
const folded = new Set(JSON.parse(localStorage.getItem('folded') || '[]'));
function section(key, title, list) {
  const h = el('button', `sec${folded.has(key) ? ' folded' : ''}`);
  h.type = 'button';
  h.dataset.sec = key;
  const chev = el('span', 'chev');
  chev.append(icon('chev'));
  h.append(chev, document.createTextNode(title), el('span', 'count', String(list.length)));
  h.addEventListener('click', () => {
    if (folded.has(key)) folded.delete(key); else folded.add(key);
    localStorage.setItem('folded', JSON.stringify([...folded]));
    draw();
  });
  const out = [h];
  if (!folded.has(key)) for (const a of list) out.push(card(a));
  return out;
}

// when the list was read: "11월 30일 13:52" in this PC's time (a bare date as it is)
function readAt(s) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return s;
  return `${d.getMonth() + 1}월 ${d.getDate()}일 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

$('refresh').append(icon('refresh'));
$('refresh').addEventListener('click', () => window.host.do('refresh'));

async function draw() {
  const L = await window.host.do('list');
  impl = L.impl;
  $('demo').hidden = L.impl !== 'stub';
  $('refresh').classList.toggle('spin', !!L.refreshing);
  $('refresh').disabled = !!L.refreshing;
  $('refresh').title = L.refreshing ? '목록 읽는 중…' : `목록 다시 읽기${L.updated ? ` · 마지막으로 읽음 ${readAt(L.updated)}` : ''}`;
  $('error').hidden = !L.error;
  $('error').textContent = L.error || '';
  const apps = L.apps.filter(shown);
  const out = [
    ...(filters.state.has('installed') ? section('installed', '설치됨', apps.filter((a) => a.installed)) : []),
    ...(filters.state.has('available') ? section('available', '사용 가능', apps.filter((a) => !a.installed)) : []),
  ];
  if (!apps.length) {
    // nothing matches: one dim mark - the rule in its tooltip
    const n = el('div', 'none', '∅');
    n.title = '맞는 애드온이 없습니다\n· 검색: 이름 · 설명\n· 종류와 상태에서 하나 이상씩 켜져 있어야 보입니다';
    out.push(n);
  }
  // 모두 업데이트 (n) (user 2026-12-05): add-ons with a new version not already in the update queue
  const n = L.apps.filter((a) => a.installed && a.update && a.ok && !(L.queue || []).some((q) => q.id === a.id)).length;
  $('updall').hidden = !n;
  $('updall').textContent = `모두 업데이트 (${n})`;
  place(out);
}

// the list put in place: only what changed is replaced (user 2026-12-05: a download's progress redrew every card, and a
// click on another add-on's ⚙ between two redraws was lost - "A 업데이트 중에 B 업데이트를 누를 수 없었음"). Same
// rows in the same order -> each row whose content changed is swapped alone, the others are the same elements;
// otherwise the whole list.
const keyOf = (n) => (n.dataset.id ? `app:${n.dataset.id}` : n.dataset.sec ? `sec:${n.dataset.sec}` : n.className);
const sigOf = (n) => n.dataset.sig || n.outerHTML;
function place(out) {
  const box = $('apps');
  const now = [...box.children];
  if (now.length !== out.length || now.some((n, i) => keyOf(n) !== keyOf(out[i]))) { box.replaceChildren(...out); return; }
  now.forEach((n, i) => { if (sigOf(n) !== sigOf(out[i])) n.replaceWith(out[i]); });
}
$('updall').addEventListener('click', () => { $('updall').disabled = true; window.host.do('update-all').finally(() => { $('updall').disabled = false; }); });

window.host.onChange(draw);
loadFilters().then(() => { drawChips(); draw(); });
