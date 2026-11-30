// The host as the user would see it, offscreen (test/lib/page-app - nothing on the screen), with the stand-ins and a
// temp data folder: the small widget (one ☰) opens the settings; the settings list the add-ons with their permissions
// (only public add-ons - user 2026-11-30: no private channel); 설치 shows its steps (download · verify · unpack ·
// register) and ends 설치됨; 켜기 · 끄기 · 삭제 the same; the demo badge; the host's
// memory (the user's starting point - PC load). Pictures of each.
'use strict';

const { app, BrowserWindow, screen } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const t = require('../lib/check')();

const OUT = path.join(os.tmpdir(), 'mobingi-addon-test', 'settings');
fs.mkdirSync(OUT, { recursive: true });
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'mobingi-addon-data-'));
process.env.MOBINGI_ADDON_DATA = DATA;
process.env.MOBINGI_ADDON_IMPL = 'stub';           // the stand-ins (the real feed: unit/feed.test.js, page/runtime.page.js)
// the 이용 안내 agreed already (its own suite: page/notice.page.js)
fs.writeFileSync(path.join(DATA, 'host.json'), JSON.stringify({ notice: 1, noticeAt: '2026-11-30T00:00:00.000Z' }));
process.env.MOBINGI_ADDON_DELAY = '250';
// a made-up game window (no tracker, no tray) and an appData of the test's own (the docking registry included)
process.env.MOBINGI_ADDON_FAKE_GAME = '100,100,1280,720';
process.env.MOBINGI_ADDON_APPDATA = path.join(DATA, 'appdata-electron');
// 부팅 시 자동 실행: a stand-in login store (never the registry), outside DATA
const LOGIN = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mobingi-addon-login-')), 'login.json');
process.env.MOBINGI_ADDON_LOGIN_FILE = LOGIN;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const host = require('../../src/main.js');

app.whenReady().then(async () => {
  try {
    await wait(800);
    // (dock.js's guide window - made at the start, shown only while dragging, as in the other overlays - is not counted)
    const wins = () => BrowserWindow.getAllWindows().filter((w) => !/guide\.html$/.test(w.webContents.getURL()));
    const g = screen.screenToDipRect(null, { x: 100, y: 100, width: 1280, height: 720 });     // the made-up game window, in DIP
    const widget = wins().find((w) => /widget\.html$/.test(w.webContents.getURL()));
    const wb = widget && widget.getBounds();
    t.check('the host on screen: its widget only, on the game window\'s top right (dock.js area: right-aligned, a little down)', !!widget && wins().length === 1 && widget.isVisible()
      && wb.x + wb.width <= g.x + g.width + 1 && wb.x + wb.width >= g.x + g.width - 20 && wb.y >= g.y && wb.y < g.y + g.height * 0.3 && wb.height < 120,
      JSON.stringify([g, wins().map((w) => [w.webContents.getURL().split('/').pop(), w.getBounds()])]));
    const page = await widget.webContents.executeJavaScript(`({ pills: [...document.querySelectorAll('.head > *')].map((e) => e.id || e.className),
      band: !!document.getElementById('band'), lock: !!document.getElementById('lockbtn'), menu: getComputedStyle(document.getElementById('menu')).fontSize,
      bg: getComputedStyle(document.querySelector('.head')).backgroundImage, dot: document.getElementById('dot').hidden })`);
    t.check('the widget (user 2026-12-01): the ☰ alone - no band, no padlock - 15 px on a round shadow, no update dot',
      page.pills.join(',') === 'menu' && !page.band && !page.lock && page.menu === '15px' && /radial-gradient/.test(page.bg) && page.dot, JSON.stringify(page));
    fs.writeFileSync(path.join(OUT, 'widget.png'), (await widget.webContents.capturePage()).toPNG());
    await widget.webContents.executeJavaScript("window.widget.ui('menu')");      // (what a click on ☰ sends)
    await wait(700);
    const MI = host.menuItems();
    t.check('☰ -> the menu, not a window: 모빙기 애드온 · 애드온 없음, then 확장 프로그램',
      host.menu() && host.menu().isOpen() && !wins().some((w) => /settings\.html$/.test(w.webContents.getURL()))
      && MI[0].type === 'title' && MI[0].label === '모빙기 애드온' && MI[0].value === '애드온 없음' && MI[1].id === 'extensions' && MI[1].label === '확장 프로그램', JSON.stringify(MI.slice(0, 2)));
    const bar = MI.find((x) => x.type === 'bar');
    t.check('...the host\'s settings in the menu: the update line (this source copy: 개발 버전입니다), 이용 안내 · 부팅 시 자동 실행 · 앱 로그, 호스트 끄기 at the bar\'s end',
      MI.some((x) => x.type === 'line' && x.value === '개발 버전입니다') && !!bar && bar.buttons.map((b) => b.id).join(',') === 'notice,autostart,applog'
      && bar.end.id === 'quit' && bar.end.label === '호스트 끄기', JSON.stringify(bar));
    host.menu().close();
    host.menuAct('extensions');                       // (the menu's 확장 프로그램)
    await wait(900);
    const settings = wins().find((w) => /settings\.html$/.test(w.webContents.getURL()));
    t.check('확장 프로그램 -> the add-on manager, titled so; the host\'s own settings not in it',
      !!settings && settings.getTitle() === '확장 프로그램 — 모빙기 애드온'
      && !(await settings.webContents.executeJavaScript("!!document.getElementById('bootOn') || !!document.getElementById('quit') || !!document.getElementById('updrow') || !!document.getElementById('shrinkOn')")),
      settings && settings.getTitle());
    const js = (c) => settings.webContents.executeJavaScript(c);
    const shot = async (name) => { await wait(200); fs.writeFileSync(path.join(OUT, `${name}.png`), (await settings.webContents.capturePage()).toPNG()); };
    const rows = () => js("[...document.querySelectorAll('.app')].map((c) => ({ id: c.dataset.id, state: c.querySelector('.state').textContent, buttons: [...c.querySelectorAll('button')].map((b) => [b.textContent, b.disabled]), job: (c.querySelector('.jobtext') || {}).textContent || null, result: (c.querySelector('.result') || {}).textContent || null, perms: [...c.querySelectorAll('.perm')].map((p) => p.textContent) }))");
    let R = await rows();
    t.check('settings: the public add-ons (망호 스캐너 · 숙제도우미) and nothing else, no private-channel switch', JSON.stringify(R.map((r) => r.id)) === '["mangho-scanner","homework-helper"]', JSON.stringify(R.map((r) => r.id)));
    t.check('...each with its permissions and 설치', R[0].perms.join('|') === '네트워크|게임 창 위 오버레이 창' && R.every((r) => r.state === '설치 안 됨' && r.buttons[0][0] === '설치'), JSON.stringify(R));
    t.check('...the demo badge (stand-ins behind)', await js("!document.getElementById('demo').hidden && document.getElementById('demo').textContent === '시연'"));
    await shot('settings-start');

    // 설치: its steps show, then 설치됨
    const press = (id, label) => js(`[...document.querySelector('.app[data-id="${id}"]').querySelectorAll('button')].find((b) => b.textContent.startsWith(${JSON.stringify(label)})).click()`);
    await press('mangho-scanner', '설치');
    const seen = new Set();
    for (let i = 0; i < 60; i += 1) {
      await wait(60);
      const r = (await rows())[0];
      if (r.job) seen.add(r.job.replace(/ ·.*/, ''));
      if (i === 4) await shot('settings-installing');
      if (r.result) break;
    }
    R = await rows();
    t.check('설치: the steps shown as they go (설치 1/4 … 4/4)', ['설치 1/4', '설치 2/4', '설치 3/4', '설치 4/4'].every((s) => seen.has(s)), JSON.stringify([...seen]));
    t.check('...ends 설치됨 v1.16.0 with 켜기 · 삭제, and "설치 끝"', /^설치됨 v/.test(R[0].state) && R[0].buttons.map((b) => b[0]).join(',') === '켜기,삭제' && R[0].result === '설치 끝', JSON.stringify(R[0]));
    // updates are the host's (DESIGN §6-6): an older version installed -> 업데이트 on its row, the dot on the ☰
    const reg = path.join(DATA, 'installed.json');
    const regNow = JSON.parse(fs.readFileSync(reg, 'utf8'));
    const realVersion = regNow['mangho-scanner'].version;
    regNow['mangho-scanner'].version = '0.0.1';
    fs.writeFileSync(reg, JSON.stringify(regNow));
    await press('mangho-scanner', '켜기');
    for (let i = 0; i < 30 && !((await rows())[0].result || '').startsWith('켜기'); i += 1) await wait(60);
    R = await rows();
    // (the ☰ menu's own two windows - the menu and its click catcher - stay made after it closes: not counted)
    const mine = () => wins().filter((w) => !/guide|menu\.html|^data:/.test(w.webContents.getURL()) && w.getTitle() !== 'menu catcher');
    t.check('켜기 -> 켜짐 (the stand-in: no add-on loaded, no window opened)', R[0].state === '켜짐' && mine().length === 2, JSON.stringify([R[0], mine().map((w) => w.webContents.getURL().split('/').pop())]));
    t.check('...an older version installed: 업데이트 → v… on its row', R[0].buttons.some((b) => b[0].startsWith('업데이트')), JSON.stringify(R[0]));
    await shot('settings-on');
    await wait(300);
    const dotNow = await widget.webContents.executeJavaScript("[document.getElementById('dot').hidden, document.getElementById('menu').title]");
    t.check('...the widget: a dot on the ☰ (its tooltip says 애드온 업데이트 1), the menu: 확장 프로그램 · 업데이트 1',
      !dotNow[0] && /애드온 업데이트 1/.test(dotNow[1]) && host.menuItems()[1].label === '확장 프로그램 · 업데이트 1', JSON.stringify([dotNow, host.menuItems()[1]]));
    fs.writeFileSync(path.join(OUT, 'widget-update.png'), (await widget.webContents.capturePage()).toPNG());
    await press('mangho-scanner', '업데이트');
    for (let i = 0; i < 60 && !((await rows())[0].result || '').startsWith('업데이트'); i += 1) await wait(60);
    R = await rows();
    t.check('업데이트 -> the list\'s version, still 켜짐, the dot gone',
      JSON.parse(fs.readFileSync(reg, 'utf8'))['mangho-scanner'].version === realVersion && R[0].state === '켜짐'
      && (await widget.webContents.executeJavaScript("document.getElementById('dot').hidden")), JSON.stringify(R[0]));
    fs.writeFileSync(path.join(OUT, 'widget-on.png'), (await widget.webContents.capturePage()).toPNG());
    await press('mangho-scanner', '끄기');
    await wait(400);
    t.check('끄기 -> 설치됨 again', /^설치됨/.test((await rows())[0].state));
    // 삭제 asks first: the confirm card (its data box off unless ticked) - 취소 leaves it installed, 삭제 removes
    const card = async () => { for (let i = 0; i < 40; i += 1) { const w = wins().find((x) => /confirm\.html$/.test(x.webContents.getURL())); if (w && !w.webContents.isLoading()) return w; await wait(60); } return null; };
    await press('mangho-scanner', '삭제');
    let c = await card();
    const cm = c && await c.webContents.executeJavaScript("({ check: !document.getElementById('checkrow').hidden, on: document.getElementById('check').checked, label: document.getElementById('checklabel').textContent, yes: document.getElementById('yes').textContent })");
    t.check('삭제 -> the confirm card first, with "data too" unticked', !!cm && cm.check && !cm.on && /데이터/.test(cm.label), JSON.stringify(cm));
    if (c) await c.webContents.executeJavaScript("document.getElementById('no').click()");
    await wait(500);
    t.check('...취소 -> still installed', /^설치됨/.test((await rows())[0].state));
    await press('mangho-scanner', '삭제');
    c = await card();
    if (c) await c.webContents.executeJavaScript("document.getElementById('yes').click()");
    for (let i = 0; i < 30 && !((await rows())[0].result || '').startsWith('삭제'); i += 1) await wait(60);
    t.check('삭제 -> 설치 안 됨', (await rows())[0].state === '설치 안 됨');
    t.check('the stand-ins touched nothing but the host\'s settings (installed.json, host.json, its own folders)',
      fs.readdirSync(DATA).every((f) => ['installed.json', 'host.json', 'host', 'appdata', 'appdata-electron'].includes(f)), JSON.stringify(fs.readdirSync(DATA)));
    t.check('...no private-channel switch anywhere in the settings', !(await js("!!document.getElementById('private') || document.body.textContent.includes('비공개')")));

    // 최근 작업 is gone from this window (user 2026-12-01): what was done is in the app log (☰ → 앱 로그 보기)
    t.check('no 최근 작업 in 확장 프로그램 (the app log has it)', !(await js("!!document.getElementById('history') || document.body.textContent.includes('최근 작업')")));
    const logged = host.logRecent().filter((e) => e.src === 'mangho-scanner').map((e) => e.msg);
    t.check('...the app log: 설치 · 켜기 · 업데이트 · 끄기 · 삭제, each with how it ended',
      ['설치 끝', '켜기 끝', '업데이트 끝', '끄기 끝', '삭제 끝'].every((m) => logged.includes(m)), JSON.stringify(logged));

    // ---- 부팅 시 자동 실행 (user 2026-12-01, shared/autostart.js) - in the ☰ menu: this source copy -> greyed, nothing written
    const bootBtn = () => host.menuItems().find((x) => x.type === 'bar').buttons.find((b) => b.id === 'autostart');
    let boot = bootBtn();
    t.check('부팅 시 자동 실행 in a source copy: greyed in the menu (설치한 앱에서만), the login store untouched (start sync too)',
      boot.disabled === true && /설치한 앱에서만/.test(boot.tip) && !fs.existsSync(LOGIN), JSON.stringify([boot, fs.existsSync(LOGIN)]));
    process.env.MOBINGI_ADDON_PRETEND_INSTALLED = '1';               // (an installed host - only with the stand-in store)
    host.menuAct('autostart', 'on');
    const items = () => { try { return JSON.parse(fs.readFileSync(LOGIN, 'utf8')).launchItems; } catch { return []; } };
    boot = bootBtn();
    t.check('...installed: 네 -> one login entry, mobingi-addon starting this exe (--autostart is a switch: not in the args seen), the menu says 네',
      items().length === 1 && items()[0].name === 'mobingi-addon' && items()[0].path === process.execPath && !boot.disabled && boot.on === true, JSON.stringify([items(), boot]));
    host.menuAct('autostart', 'off');
    t.check('...아니오 -> the entry gone, the menu says 아니오', items().length === 0 && bootBtn().on === false, JSON.stringify(items()));
    delete process.env.MOBINGI_ADDON_PRETEND_INSTALLED;

    // ---- 데이터 지우기 (user 2026-12-01): a removed add-on whose data is still there -> its own button, asked first
    const left = path.join(DATA, 'addon-data', 'mangho-scanner');
    fs.mkdirSync(left, { recursive: true });
    fs.writeFileSync(path.join(left, 'overlay.json'), 'x'.repeat(2048));
    await js('draw()');
    await wait(300);
    R = await rows();
    t.check('a removed add-on with its data left: "데이터 지우기 · 2KB" on its row (설치 as before)',
      R[0].state === '설치 안 됨' && R[0].buttons.some((b) => b[0] === '데이터 지우기 · 2KB') && R[0].buttons[0][0] === '설치', JSON.stringify(R[0]));
    t.check('...none on a row without data left', !R[1].buttons.some((b) => b[0].startsWith('데이터 지우기')), JSON.stringify(R[1]));
    await shot('settings-leftover');
    const shownCard = async () => { for (let i = 0; i < 20; i += 1) { const c = wins().find((w) => /confirm\.html$/.test(w.webContents.getURL()) && w.isVisible()); if (c) return c; await wait(60); } return null; };
    press('mangho-scanner', '데이터 지우기');
    let lc = await shownCard();
    t.check('...pressed: the confirm card (지우기 red)', !!lc && (await lc.webContents.executeJavaScript("[document.getElementById('yes').textContent, document.getElementById('yes').className]")).join('|').includes('지우기'), lc ? 'card' : 'no card');
    await lc.webContents.executeJavaScript("document.getElementById('no').click()");
    await wait(300);
    t.check('...취소: the data stays', fs.existsSync(path.join(left, 'overlay.json')));
    press('mangho-scanner', '데이터 지우기');
    lc = await shownCard();
    await lc.webContents.executeJavaScript("document.getElementById('yes').click()");
    for (let i = 0; i < 30 && fs.existsSync(left); i += 1) await wait(60);
    await wait(300);
    R = await rows();
    t.check('...지우기: its data gone (the empty addon-data folder too), the button gone, "데이터 지우기 끝"',
      !fs.existsSync(left) && !fs.existsSync(path.join(DATA, 'addon-data')) && !R[0].buttons.some((b) => b[0].startsWith('데이터 지우기')) && R[0].result === '데이터 지우기 끝', JSON.stringify(R[0]));
    t.check('...in the app log too (데이터 지우기 끝); the cancelled one not', host.logRecent().filter((e) => e.src === 'mangho-scanner' && /데이터 지우기/.test(e.msg)).length === 1,
      JSON.stringify(host.logRecent().filter((e) => e.src === 'mangho-scanner').map((e) => e.msg)));

    // ---- the ☰ on the side it hangs on (dock.js hpos): docked left / right -> that side, else the middle
    const align = () => widget.webContents.executeJavaScript("getComputedStyle(document.getElementById('root')).alignItems");
    widget.webContents.send('feed', { type: 'side', across: 'center' });     // (what main.js sends when it is placed)
    await wait(150);
    const mid = await align();
    widget.webContents.send('feed', { type: 'side', across: 'right' });
    await wait(150);
    t.check('the ☰ hanging on its middle (docked top / bottom, free) sits in the middle; docked right, on the right', mid === 'center' && (await align()) === 'flex-end', mid);

    const m = host.metrics();
    fs.writeFileSync(path.join(OUT, 'memory.json'), JSON.stringify({ at: new Date().toISOString(), note: 'offscreen render (test/lib/page-app); widget + settings open', ...m }, null, 1));
    t.check(`the host's memory read: ${m.privateMb}MB private (${m.mb}MB working sets), ${m.processes} processes`, m.privateMb > 0 && m.processes > 0, JSON.stringify(m));
  } catch (e) {
    t.fail('exception', e);
  }
  for (const w of BrowserWindow.getAllWindows()) w.destroy();
  try { fs.rmSync(DATA, { recursive: true, force: true }); } catch { /* temp */ }
  app.exit(t.done() ? 0 : 1);
});
