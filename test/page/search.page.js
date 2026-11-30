// 확장 프로그램 window: search and filters (user 2026-12-01), offscreen (test/lib/page-app), the stand-ins and a list of
// the test's own - plain (정식, installed), beta (a pre-release, installed), early (얼리 액세스, not installed; shown:
// 얼리 액세스 앱 체험하기 is on), another plain one not installed:
// - the search: name and one line, case and spaces ignored, live as it is typed
// - 종류 (정식 · 베타 · 얼리 액세스) and 상태 (설치됨 · 사용 가능): OR inside a group, AND between them
// - a group's 전체: on only while all of its chips are; a click with one off -> all on; all on -> all off
// - nothing shown: one dim mark, the rule in its tooltip
// - the chips kept in host.json (filters); the search not (the window opened again: empty search, the same chips)
// - pictures: the two layouts the user picks from - sections (설치됨 / 사용 가능) and flat - in <tmp>/mobingi-addon-test/search/
'use strict';

const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const t = require('../lib/check')();

const OUT = path.join(os.tmpdir(), 'mobingi-addon-test', 'search');
fs.mkdirSync(OUT, { recursive: true });
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'mobingi-addon-data-'));
process.env.MOBINGI_ADDON_DATA = DATA;
process.env.MOBINGI_ADDON_IMPL = 'stub';
process.env.MOBINGI_ADDON_DELAY = '30';
process.env.MOBINGI_ADDON_FAKE_GAME = '100,100,1280,720';
process.env.MOBINGI_ADDON_APPDATA = path.join(DATA, 'appdata-electron');
process.env.MOBINGI_ADDON_LOGIN_FILE = path.join(DATA, 'login.json');
fs.writeFileSync(path.join(DATA, 'host.json'), JSON.stringify({ notice: 2, noticeAt: '2026-11-30T00:00:00.000Z', early: true }));
const D = 'a'.repeat(64);
const E = (id, name, summary, o = {}) => ({ id, name, summary, version: '1.0.0', main: 'src/main.js', min_host: '0.1.0', permissions: ['overlay'], digest: D, ...o });
const FEED = path.join(DATA, 'apps.test.json');
fs.writeFileSync(FEED, JSON.stringify({ format: 1, updated: '2026-12-01', apps: [
  E('plain-a', '망호 스캐너', '에반 갤러리 망호 말머리 최근 글'),
  E('beta-b', '숙제도우미', '캐릭터별 일일 · 주간 숙제 체크리스트', { beta: true }),
  E('early-c', '주간 납품 위젯', '주간 납품 스크롤 진행', { early: true }),
  E('plain-d', '무게추', '보관처별 무게·수량을 트리맵으로'),
] }));
process.env.MOBINGI_ADDON_FEED = FEED;
fs.writeFileSync(path.join(DATA, 'installed.json'), JSON.stringify({ 'plain-a': { version: '1.0.0', enabled: false }, 'beta-b': { version: '1.0.0', enabled: false } }));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const host = require('../../src/main.js');

app.whenReady().then(async () => {
  try {
    await wait(700);
    host.openSettings();
    await wait(900);
    let sw = BrowserWindow.getAllWindows().find((w) => /settings\.html/.test(w.webContents.getURL()));
    const js = (s) => sw.webContents.executeJavaScript(s);
    const ids = async () => (await js("[...document.querySelectorAll('.app')].map((e) => e.dataset.id).join()"));
    const chips = async () => js("Object.fromEntries([...document.querySelectorAll('.chips')].map((b) => [b.dataset.group, [...b.querySelectorAll('.chip.on')].map((c) => c.dataset.v).join()]))");
    const click = async (g, v) => { await js(`document.querySelector('.chips[data-group="${g}"] .chip[data-v="${v}"]').click()`); await wait(250); };
    const type = async (s) => { await js(`(() => { const q = document.getElementById('q'); q.value = ${JSON.stringify(s)}; q.dispatchEvent(new Event('input')); })()`); await wait(250); };

    t.check('at first: every chip on (전체 too), all four listed', (await ids()) === 'plain-a,beta-b,early-c,plain-d' && JSON.stringify(await chips()) === JSON.stringify({ kind: '*,stable,beta,early', state: '*,installed,available' }),
      JSON.stringify([await ids(), await chips()]));
    fs.writeFileSync(path.join(OUT, 'sections.png'), (await sw.webContents.capturePage()).toPNG());

    await type('숙제');
    t.check('search, live: by name', (await ids()) === 'beta-b', await ids());
    await type('트리 맵');
    t.check('...by the one line, spaces ignored ("트리 맵" finds 트리맵)', (await ids()) === 'plain-d', await ids());
    await type('');

    await click('kind', 'stable');
    t.check('종류: 정식 off -> 베타 and 얼리 액세스 only; 전체 off (one is off)', (await ids()) === 'beta-b,early-c' && (await chips()).kind === 'beta,early', JSON.stringify([await ids(), await chips()]));
    await click('kind', '*');
    t.check('...전체 with one off -> all on', (await chips()).kind === '*,stable,beta,early' && (await ids()) === 'plain-a,beta-b,early-c,plain-d');
    await click('kind', '*');
    t.check('...전체 with all on -> all off: nothing listed, one dim mark with the rule in its tooltip', (await chips()).kind === '' && (await ids()) === ''
      && await js("(() => { const n = document.querySelector('.none'); return !!n && /종류와 상태/.test(n.title); })()"), JSON.stringify(await chips()));
    await click('kind', 'early');
    await click('state', 'installed');
    t.check('얼리 액세스 on, 설치됨 off: AND between the groups - the early one (not installed)', (await ids()) === 'early-c', await ids());
    await click('state', 'available');
    t.check('...사용 가능 off too: 상태 all off - nothing (the 상태 전체 off)', (await ids()) === '' && (await chips()).state === '');

    // kept: host.json has the chips; the window opened again - the same chips, the search empty
    await click('state', '*');
    await type('무게');
    const cfg = JSON.parse(fs.readFileSync(path.join(DATA, 'host.json'), 'utf8'));
    t.check('host.json keeps the chips (filters), not the search', JSON.stringify(cfg.filters) === JSON.stringify({ kind: ['early'], state: ['installed', 'available'] }) && !JSON.stringify(cfg).includes('무게'), JSON.stringify(cfg.filters));
    sw.close();
    await wait(400);
    host.openSettings();
    await wait(900);
    sw = BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && /settings\.html/.test(w.webContents.getURL()));
    t.check('opened again: the same chips, the search empty', JSON.stringify(await chips()) === JSON.stringify({ kind: 'early', state: '*,installed,available' })
      && (await js("document.getElementById('q').value")) === '' && (await ids()) === 'early-c', JSON.stringify([await chips(), await ids()]));

    // the two layouts for the user: all chips on again, then the flat one
    await click('kind', '*');
    fs.writeFileSync(path.join(OUT, 'sections-all.png'), (await sw.webContents.capturePage()).toPNG());
    await click('state', 'available');
    fs.writeFileSync(path.join(OUT, 'sections-installed.png'), (await sw.webContents.capturePage()).toPNG());
    await click('state', 'available');
    await sw.webContents.loadFile(path.join(__dirname, '..', '..', 'src', 'settings.html'), { query: { layout: 'flat' } });
    await wait(900);
    t.check('the flat layout: one list, installed first, no section heads', (await ids()) === 'plain-a,beta-b,early-c,plain-d' && (await js("document.querySelectorAll('.sec').length")) === 0, await ids());
    fs.writeFileSync(path.join(OUT, 'flat-all.png'), (await sw.webContents.capturePage()).toPNG());
    await click('state', 'available');
    fs.writeFileSync(path.join(OUT, 'flat-installed.png'), (await sw.webContents.capturePage()).toPNG());
  } catch (e) {
    t.fail('exception', e);
  }
  for (const w of BrowserWindow.getAllWindows()) { try { w.destroy(); } catch { /* gone */ } }
  try { fs.rmSync(DATA, { recursive: true, force: true }); } catch { /* temp */ }
  process.exitCode = t.done() ? 0 : 1;
  app.exit(process.exitCode);
});
