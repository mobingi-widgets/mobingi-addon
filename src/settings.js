// The settings window - all add-on management (user 2026-11-30), laid out like VS Code's extensions view (user
// 2026-12-01): two sections that fold - 설치됨 n / 사용 가능 n - and a card per add-on:
//   [icon 32] name (…)  꺼짐  ⚠                version | ↑ new version
//             one line (…)
//             mobingi-widgets ✓                       ⚙ | 설치
// ⚙ opens the host's menu for it (the overlays' shared menu, main.js gearItems): 켜기 끔|켬 · 업데이트 → v… · 권한 · 삭제….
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
  gear: '<circle cx="8" cy="8" r="2.1"/><path d="M8 1.6v1.6M8 12.8v1.6M14.4 8h-1.6M3.2 8H1.6M12.5 3.5l-1.1 1.1M4.6 11.4l-1.1 1.1M12.5 12.5l-1.1-1.1M4.6 4.6 3.5 3.5"/>',
};
// (fixed shapes from this file - no text from the list goes through innerHTML)
function icon(n) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 16 16');
  s.innerHTML = ICONS[n];
  return s;
}
const size = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)}MB` : n >= 1024 ? `${Math.round(n / 1024)}KB` : `${n}B`);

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
function card(a) {
  const off = !!a.installed && !a.running;
  const c = el('div', `app${off ? ' off' : ''}`);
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
    tag.title = a.result && a.result.ok && a.result.note ? a.result.note : '⚙에서 켭니다';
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
  if (a.update) {
    const u = el('span', 'upd', `↑ ${a.version}`);
    u.title = `업데이트 v${a.installed} → v${a.version} · ⚙에서`;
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
  if (!a.installed) {
    const b = el('button', 'btn', '설치');
    b.type = 'button';
    b.dataset.cmd = 'install';
    b.disabled = busy || !a.ok;
    if (!a.ok) b.title = a.why || '';
    b.addEventListener('click', () => window.host.do('install', a.id));
    act.append(b);
  }
  // ⚙: installed -> its menu; removed with its data kept -> 데이터 지우기 there
  if (a.installed || a.leftover != null) {
    const g = el('button', 'ib gear');
    g.type = 'button';
    g.append(icon('gear'));
    g.dataset.gear = a.id;
    g.title = a.installed ? '켜기 · 끄기 · 업데이트 · 삭제 · 권한' : `데이터 지우기 (${size(a.leftover)})`;
    g.disabled = busy;
    g.addEventListener('click', () => {
      const r = g.getBoundingClientRect();
      window.host.do('gear', { id: a.id, x: r.left, y: r.top, w: r.width, h: r.height });
    });
    act.append(g);
  }
  l3.append(pub, act);
  body.append(l1, l2, l3);
  if (a.job) {
    const bar = el('div', 'bar');
    const fill = el('i');
    fill.style.width = `${a.job.of ? Math.round((100 * a.job.n) / a.job.of) : 5}%`;
    bar.append(fill);
    bar.title = `${WORDS[a.job.cmd] || a.job.cmd} ${a.job.of ? `${a.job.n}/${a.job.of} · ` : ''}${a.job.text || ''}`;
    bar.dataset.job = a.job.cmd;
    body.append(bar);
  }
  c.append(body);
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
  $('apps').replaceChildren(
    ...section('installed', '설치됨', L.apps.filter((a) => a.installed)),
    ...section('available', '사용 가능', L.apps.filter((a) => !a.installed)),
  );
}

window.host.onChange(draw);
draw();
