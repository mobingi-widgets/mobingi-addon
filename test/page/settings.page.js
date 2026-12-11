// The host as the user would see it, offscreen (test/lib/page-app - nothing on the screen), with the stand-ins and a
// temp data folder: the small widget (one ☰) opens 확장 프로그램 - laid out like VS Code's extensions view (user
// 2026-12-01): 설치됨 n / 사용 가능 n (they fold), a card each - name, version or ↑ new one, one line, ⚙ or 설치; 꺼짐 and
// dimmed when off, ⚠ with why when a job failed, no result line (the app log keeps them). 설치 shows its steps on a thin
// bar (download · verify · unpack · register); ⚙ is the shared menu - 켜기 끔|켬 · 업데이트 → v… · 권한 · 삭제… ·
// 데이터 지우기 (picked here through main.js gearAct, as the menu does); ↻ reads the list again. Only public add-ons
// (user 2026-11-30: no private channel); the demo badge; the host's memory (the user's starting point - PC load).
// Pictures of each.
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
fs.writeFileSync(path.join(DATA, 'host.json'), JSON.stringify({ notice: 3, noticeAt: '2026-11-30T00:00:00.000Z' }));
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
    // the add-ons' overlays must keep drawing under a full-screen catcher (a menu's, a 폭 · 높이 drag's) - the host turns
    // Chromium's window occlusion off before ready (user 2026-12-01: every add-on vanished while a bar was dragged)
    t.check('Chromium window occlusion off in the host (disable-features: CalculateNativeWinOcclusion)',
      /(^|,)CalculateNativeWinOcclusion(,|$)/.test(app.commandLine.getSwitchValue('disable-features')), app.commandLine.getSwitchValue('disable-features'));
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
    // a card as the user reads it (user 2026-12-01: VS Code's extensions view) - its section, state, the words on it
    const rows = () => js(`[...document.querySelectorAll('.app')].map((c) => {
      let s = c.previousElementSibling; while (s && !s.classList.contains('sec')) s = s.previousElementSibling;
      const q = (x) => c.querySelector(x);
      return { id: c.dataset.id, sec: s && s.dataset.sec, state: c.dataset.state, off: c.classList.contains('off'),
        name: q('.name').textContent, tag: q('.tag') ? q('.tag').textContent : null, warn: q('.warn') ? q('.warn').title : null,
        ver: q('.ver') ? q('.ver').textContent : null, upd: q('.upd') ? q('.upd').textContent : null, summary: q('.l2').textContent,
        install: q('.split .btn') ? [q('.split .btn').textContent, q('.split .btn').disabled] : null, gear: q('.gear') ? q('.gear').title : null,
        updbtn: q('.upbtn') ? [q('.upbtn').textContent, q('.upbtn').disabled] : null,
        seg: q('.seg') ? [...q('.seg').querySelectorAll('span')].map((x) => x.textContent + (x.classList.contains('on') ? '*' : '')).join('|') + (q('.seg').classList.contains('disabled') ? ' dim' : '') : null,
        job: q('.bar') ? q('.bar').title : null, verified: !!q('.verified') };
    })`);
    const secs = () => js("[...document.querySelectorAll('.sec')].map((s) => s.textContent)");
    let R = await rows();
    t.check('settings: the public add-ons (망호 스캐너 · 숙제도우미) and nothing else, no private-channel switch', JSON.stringify(R.map((r) => r.id)) === '["mangho-scanner","homework-helper"]', JSON.stringify(R.map((r) => r.id)));
    t.check('the layout (user 2026-12-01): 설치됨 0 / 사용 가능 2, each card: name, its version, one line, 설치',
      JSON.stringify(await secs()) === '["설치됨0","사용 가능2"]' && R.every((r) => r.sec === 'available' && r.state === 'available' && r.install[0] === '설치' && !r.install[1] && r.ver && r.summary && !r.gear),
      JSON.stringify([await secs(), R]));
    t.check('...no memory line, no ⓘ, no "나누지 않음" sentence, no result line', !(await js("!!document.getElementById('mem') || document.body.textContent.includes('나누지 않') || !!document.querySelector('.result, .perm')")));
    t.check('...the demo badge (stand-ins behind), so no ✓ 서명 확인됨 (nothing signed here)', await js("!document.getElementById('demo').hidden && document.getElementById('demo').textContent === '시연'") && R.every((r) => !r.verified));
    t.check('...↻ in the header: 목록 다시 읽기 · 마지막으로 읽음 …', /^목록 다시 읽기 · 마지막으로 읽음 /.test(await js("document.getElementById('refresh').title")), await js("document.getElementById('refresh').title"));
    await shot('settings-start');

    // 설치 ▾ -> 꺼 둔 채 설치 (설치 후 켜기, the button itself: page/install-run.page.js): the steps on a thin bar in its
    // card, then it moves to 설치됨, 꺼짐
    const install = async (id) => {
      await js(`document.querySelector('.app[data-id="${id}"] .btn.more').click()`);
      await wait(300);
      host.installAct(id, 'norun');
      host.gearMenu().close();
    };
    await install('mangho-scanner');
    const seen = new Set();
    for (let i = 0; i < 60; i += 1) {
      await wait(60);
      const r = (await rows()).find((x) => x.id === 'mangho-scanner');
      if (r.job) seen.add(r.job.replace(/ ·.*/, ''));
      if (i === 4) await shot('settings-installing');
      if (r.state !== 'available' && !r.job) break;
    }
    R = await rows();
    let S = R.find((x) => x.id === 'mangho-scanner');
    t.check('설치: the steps on the card\'s bar as they go (설치 1/4 … 4/4)', ['설치 1/4', '설치 2/4', '설치 3/4', '설치 4/4'].every((s) => seen.has(s)), JSON.stringify([...seen]));
    t.check('...then under 설치됨 1: 꺼짐 by its name, dimmed, its version, ⚙ (no 설치), no result line',
      JSON.stringify(await secs()) === '["설치됨1","사용 가능1"]' && S.sec === 'installed' && S.state === 'off' && S.off && S.tag === '꺼짐' && /^\d/.test(S.ver) && !S.install && /켜기/.test(S.gear) && !S.warn,
      JSON.stringify([await secs(), S]));
    t.check('...on the card itself (user 2026-12-07): 끔|켬 with 끔 on, no 업데이트 (none newer); the ⚙ a cog with teeth',
      S.seg === '끔*|켬' && !S.updbtn && await js("document.querySelector('.app[data-id=\"mangho-scanner\"] .gear svg path').getAttribute('d').startsWith('M6.9 1.5h2.2')"), JSON.stringify(S));
    // a right-click on the card: the ⚙ menu - the same one (gearMenu: the restack rule knows it), the same items - at the pointer
    {
      const pt = await js("(() => { const b = document.querySelector('.app[data-id=\"mangho-scanner\"] .l2').getBoundingClientRect(); return { x: Math.round(b.left + 20), y: Math.round(b.top + b.height / 2) }; })()");
      const k = settings.getContentBounds().width / await js('innerWidth');
      for (const type of ['mouseDown', 'mouseUp']) settings.webContents.sendInputEvent({ type, x: Math.round(pt.x * k), y: Math.round(pt.y * k), button: 'right', clickCount: 1 });
      await wait(600);
      const mw = host.gearMenu().window();
      const cb = settings.getContentBounds();
      const z = settings.webContents.getZoomFactor();
      const mx = mw ? mw.getBounds().x + 20 * z : null;      // (the menu's left edge: its window less the shadow's room - MENU_MARGIN)
      t.check('right-click on the card -> the ⚙ menu opens, its left edge at the pointer, the same items as ⚙',
        host.gearMenu().isOpen() && mw && Math.abs(mx - (cb.x + pt.x * z)) <= 3, JSON.stringify([mw && mw.getBounds(), cb, pt, z, mw && mw.getTitle()]));
      const marked = () => js("document.querySelector('.app[data-id=\"mangho-scanner\"]').classList.contains('ctx')");
      t.check('...the card marked while it is open', await marked());
      await shot('settings-rightclick');
      host.gearMenu().close();
      await wait(200);
      t.check('...and not once it closes', !(await marked()));
    }
    // ⚙ -> the overlays' shared menu, built for this add-on
    await js(`document.querySelector('.app[data-id="mangho-scanner"] .gear').click()`);
    await wait(500);
    let GI = host.gearItems('mangho-scanner');
    t.check('⚙ -> the shared menu: its name and version (idle dot), 켜기 끔|켬 (끔 on), its permissions as lines, 삭제…',
      host.gearMenu() && host.gearMenu().isOpen() && GI[0].type === 'title' && GI[0].label === '망호 스캐너' && GI[0].dot === 'idle'
      && GI[1].id === 'onoff' && GI[1].options.find((o) => o.on).id === 'off'
      && GI.filter((x) => x.type === 'info').map((x) => x.label).join('|') === '권한 · 네트워크|권한 · 게임 창 위 오버레이 창'
      && GI[GI.length - 1].id === 'remove' && GI[GI.length - 1].label === '삭제…' && !GI.some((x) => x.id === 'update'), JSON.stringify(GI));
    // the ⚙ menu stays over this window (user 2026-12-01, 1.1.0: it went under it - the 2 s raise put the window back on
    // top): while it is open nothing is raised over it - the settings window is not moved up, the menu is the top layer
    {
      const sw = BrowserWindow.getAllWindows().find((w) => /settings\.html$/.test(w.webContents.getURL()));
      let raised = 0;
      const realTop = sw.moveTop.bind(sw);
      sw.moveTop = () => { raised += 1; return realTop(); };
      host.raise();
      await wait(2300);                                                 // (and the host's own 2 s raise)
      sw.moveTop = realTop;
      const L = host.layers();
      t.check('...while it is open: the settings window not raised over it (a forced raise and the 2 s one), the ⚙ menu the top layer',
        host.gearMenu().isOpen() && raised === 0 && L[L.length - 1] === 'hostmenu:⚙', JSON.stringify([raised, L]));
    }
    host.gearMenu().close();
    // updates are the host's (DESIGN §6-6): an older version installed -> ↑ on its card, 업데이트 in its ⚙, the dot on the ☰
    const reg = path.join(DATA, 'installed.json');
    const regNow = JSON.parse(fs.readFileSync(reg, 'utf8'));
    const realVersion = regNow['mangho-scanner'].version;
    regNow['mangho-scanner'].version = '0.0.1';
    fs.writeFileSync(reg, JSON.stringify(regNow));
    // (a job ends when its result is in: wait for none running)
    const idle = async (id) => { for (let i = 0; i < 80 && host.list().apps.find((x) => x.id === id).job; i += 1) await wait(60); await wait(200); };
    await js(`document.querySelector('.app[data-id="mangho-scanner"] .seg [data-o="on"]').click()`);   // (the card's 켬)
    await wait(100);
    await idle('mangho-scanner');
    R = await rows();
    S = R.find((x) => x.id === 'mangho-scanner');
    // (the ☰ menu's own two windows - the menu and its click catcher - stay made after it closes: not counted)
    const mine = () => wins().filter((w) => !/guide|menu\.html|^data:/.test(w.webContents.getURL()) && !['menu catcher', 'menu'].includes(w.getTitle()));
    t.check('켜기 켬 -> on: no 꺼짐, not dimmed (the stand-in: no add-on loaded, no window opened)', S.state === 'update' && !S.off && !S.tag && mine().length === 2,
      JSON.stringify([S, mine().map((w) => w.webContents.getURL().split('/').pop())]));
    GI = host.gearItems('mangho-scanner');
    t.check('...an older version installed: "↑ <new>" in place of its version, 업데이트 → v… in its ⚙, the dot green',
      S.upd === `↑ ${realVersion}` && !S.ver && GI.some((x) => x.id === 'update' && x.label === `업데이트 → v${realVersion}`) && GI[0].dot === 'ok', JSON.stringify([S, GI]));
    t.check('...on the card: [업데이트] and 끔|켬 with 켬 on', S.updbtn && S.updbtn[0] === '업데이트' && !S.updbtn[1] && S.seg === '끔|켬*', JSON.stringify(S));
    await shot('settings-on');
    await wait(300);
    const dotNow = await widget.webContents.executeJavaScript("[document.getElementById('dot').hidden, document.getElementById('menu').title]");
    t.check('...the widget: a dot on the ☰ (its tooltip says 애드온 업데이트 1), the menu: 확장 프로그램 · 업데이트 1',
      !dotNow[0] && /애드온 업데이트 1/.test(dotNow[1]) && host.menuItems()[1].label === '확장 프로그램 · 업데이트 1', JSON.stringify([dotNow, host.menuItems()[1]]));
    fs.writeFileSync(path.join(OUT, 'widget-update.png'), (await widget.webContents.capturePage()).toPNG());
    // only the list scrolls (user 2026-12-11): the window at its least height (420) and the page zoomed so two cards
    // overflow - the title row and search · chips stay, the list scrolls under a section title stuck at its top
    const was = { b: settings.getBounds(), z: settings.webContents.getZoomFactor() };
    settings.setBounds({ ...was.b, height: 420 });
    settings.webContents.setZoomFactor(was.z * 1.8);
    await wait(400);
    const scrollState = () => js(`(() => { const a = document.getElementById('apps'); const r = a.getBoundingClientRect();
      const top = document.elementFromPoint(r.left + 8, r.top + 3); const sec = top && top.closest('.sec');
      return { st: a.scrollTop, max: a.scrollHeight - a.clientHeight, doc: document.scrollingElement.scrollTop,
        head: Math.round(document.querySelector('header').getBoundingClientRect().top), q: Math.round(document.getElementById('q').getBoundingClientRect().top),
        stuck: sec ? sec.dataset.sec : null, bg: sec ? getComputedStyle(sec).backgroundColor : null }; })()`);
    const before = await scrollState();
    await js("document.getElementById('apps').scrollTop = 1e6");
    await wait(200);
    const down = await scrollState();
    t.check('narrow window (420 high): the list overflows and scrolls on its own, the page itself does not',
      before.max > 40 && down.st > 40 && down.doc === 0, JSON.stringify([before, down]));
    t.check('...the title row and the search box stay where they were', down.head === before.head && down.q === before.q && down.q > 0, JSON.stringify([before, down]));
    t.check('...a section title stuck at the list\'s top, on an opaque background (no card shows through)',
      !!down.stuck && /^rgb\(/.test(down.bg), JSON.stringify(down));
    await shot('settings-scrolled');
    await js(`document.querySelector('.app[data-id="mangho-scanner"] .upbtn').click()`);        // (the card's 업데이트)
    await wait(100);
    S = (await rows()).find((x) => x.id === 'mangho-scanner');
    t.check('...updating: no [업데이트], 끔|켬 dim (the ⚙ menu blocks 켜기 then too)', !S.updbtn && / dim$/.test(S.seg || ''), JSON.stringify(S));
    const during = [];
    for (let i = 0; i < 80 && host.list().apps.find((x) => x.id === 'mangho-scanner').job; i += 1) { during.push((await scrollState()).st); await wait(60); }
    await idle('mangho-scanner');
    S = (await rows()).find((x) => x.id === 'mangho-scanner');
    t.check('업데이트 -> the list\'s version on the card, still on, the dot gone',
      JSON.parse(fs.readFileSync(reg, 'utf8'))['mangho-scanner'].version === realVersion && S.state === 'on' && S.ver === realVersion && !S.upd
      && (await widget.webContents.executeJavaScript("document.getElementById('dot').hidden")), JSON.stringify(S));
    const after = await scrollState();
    t.check('...the list did not jump back to the top while the bar redrew (nor after)',
      during.length > 0 && during.every((s) => s > 0) && after.st > 0, JSON.stringify([during, after.st, after.max]));
    // a right-click on a card in the scrolled list: the ⚙ menu at the pointer still
    {
      // (its card brought to the list's bottom edge: the list scrolled, the card in view)
      await js("document.querySelector('.app[data-id=\"mangho-scanner\"]').scrollIntoView({ block: 'end' }); 0");
      await wait(150);
      const st = await js("document.getElementById('apps').scrollTop");
      const pt = await js("(() => { const b = document.querySelector('.app[data-id=\"mangho-scanner\"] .l2').getBoundingClientRect(); return { x: Math.round(b.left + 20), y: Math.round(b.top + b.height / 2) }; })()");
      const z = settings.webContents.getZoomFactor();
      // (where the page saw the click - an injected event's units under a test zoom are not the point here)
      await js("window.__at = null; document.addEventListener('contextmenu', (e) => { window.__at = { x: e.clientX, y: e.clientY, card: !!e.target.closest('.app[data-id=\"mangho-scanner\"]') }; }, { capture: true, once: true }); 0");
      for (const type of ['mouseDown', 'mouseUp']) settings.webContents.sendInputEvent({ type, x: Math.round(pt.x * z), y: Math.round(pt.y * z), button: 'right', clickCount: 1 });
      await wait(600);
      const at = await js('window.__at');
      const mw = host.gearMenu().window();
      const cb = settings.getContentBounds();
      const margin = mw ? (cb.x + at.x * z) - mw.getBounds().x : null;   // (the menu's shadow room - MENU_MARGIN at its zoom)
      t.check('...scrolled: a right-click on a card -> the ⚙ menu with its left edge at the pointer (the same shadow room as unscrolled)',
        st > 0 && host.gearMenu().isOpen() && mw && at && at.card && Math.abs(margin - 20 * z) <= 2, JSON.stringify([st, mw && mw.getBounds(), cb, pt, at, z, margin]));
      host.gearMenu().close();
      await wait(200);
    }
    // the section titles still fold and unfold while stuck
    {
      const fold = () => js("(() => { const s = document.querySelector('.sec[data-sec=\"installed\"]'); s.click(); return null; })()");
      await fold();
      await wait(150);
      const hid = (await rows()).every((r) => r.sec !== 'installed');
      await fold();
      await wait(150);
      t.check('...a section title still folds and unfolds (chev) in the scrolling list', hid && (await rows()).some((r) => r.sec === 'installed'), String(hid));
    }
    settings.webContents.setZoomFactor(was.z);
    settings.setBounds(was.b);
    await js("document.getElementById('apps').scrollTop = 0");
    await wait(300);
    fs.writeFileSync(path.join(OUT, 'widget-on.png'), (await widget.webContents.capturePage()).toPNG());
    await js(`document.querySelector('.app[data-id="mangho-scanner"] .seg [data-o="off"]').click()`);  // (the card's 끔)
    await wait(100);
    await idle('mangho-scanner');
    t.check('켜기 끔 -> 꺼짐 again', (await rows()).find((x) => x.id === 'mangho-scanner').state === 'off');
    // 삭제 asks first: the confirm card (its data box off unless ticked) - 취소 leaves it installed, 삭제 removes
    const card = async () => { for (let i = 0; i < 40; i += 1) { const w = wins().find((x) => /confirm\.html$/.test(x.webContents.getURL())); if (w && !w.webContents.isLoading()) return w; await wait(60); } return null; };
    host.gearAct('mangho-scanner', 'remove');
    let c = await card();
    const cm = c && await c.webContents.executeJavaScript("({ check: !document.getElementById('checkrow').hidden, on: document.getElementById('check').checked, label: document.getElementById('checklabel').textContent, yes: document.getElementById('yes').textContent })");
    t.check('⚙ 삭제… -> the confirm card first, with "data too" unticked', !!cm && cm.check && !cm.on && /데이터/.test(cm.label), JSON.stringify(cm));
    if (c) await c.webContents.executeJavaScript("document.getElementById('no').click()");
    await wait(500);
    t.check('...취소 -> still installed', (await rows()).find((x) => x.id === 'mangho-scanner').sec === 'installed');
    host.gearAct('mangho-scanner', 'remove');
    c = await card();
    if (c) await c.webContents.executeJavaScript("document.getElementById('yes').click()");
    for (let i = 0; i < 30 && (await rows()).find((x) => x.id === 'mangho-scanner').sec !== 'available'; i += 1) await wait(60);
    t.check('삭제 -> back under 사용 가능 with 설치', (await rows()).find((x) => x.id === 'mangho-scanner').state === 'available');
    // (agent: the agent window's endpoint file in a test run - MOBINGI_ADDON_DATA set; installed: %APPDATA%\mobingi-agent)
    t.check('the stand-ins touched nothing but the host\'s settings (installed.json, host.json, its own folders)',
      fs.readdirSync(DATA).every((f) => ['installed.json', 'host.json', 'host', 'appdata', 'appdata-electron', 'agent'].includes(f)), JSON.stringify(fs.readdirSync(DATA)));
    t.check('...no private-channel switch anywhere in the settings', !(await js("!!document.getElementById('private') || document.body.textContent.includes('비공개')")));

    // 최근 작업 is gone from this window (user 2026-12-01): what was done is in the app log (☰ → 앱 로그 보기)
    t.check('no 최근 작업 in 확장 프로그램 (the app log has it)', !(await js("!!document.getElementById('history') || document.body.textContent.includes('최근 작업')")));
    const logged = host.logRecent().filter((e) => e.src === 'mangho-scanner').map((e) => e.msg);
    t.check('...the app log: 설치 · 켜기 · 업데이트 · 끄기 · 삭제, each with how it ended',
      ['설치 끝', '켜기 끝', '업데이트 끝', '끄기 끝', '삭제 끝'].every((m) => logged.includes(m)), JSON.stringify(logged));

    // a failed job: ⚠ by its name with why (a success says nothing - the app log keeps both). 켜기 on one not installed:
    // the stand-in runtime refuses it inside the job, so the result is recorded
    await host.act('on', 'homework-helper');
    await wait(300);
    S = (await rows()).find((x) => x.id === 'homework-helper');
    t.check('a job that failed: ⚠ by the name, its tooltip "켜기 안 됨 — why"', !!S.warn && /^켜기 안 됨 — ./.test(S.warn), JSON.stringify(S));
    await shot('settings-warn');

    // a pre-release in the list (the host's 베타 받기 on, aa016ab): a small 베타 after its version, why in its tooltip
    const bt = await js(`(() => { const c = card({ ...${JSON.stringify(host.list().apps[1])}, version: '9.0.0-beta.1', beta: true });
      const b = c.querySelector('.betatag'); return b ? [b.textContent, b.title, b.previousElementSibling.className] : null; })()`);
    t.check('a beta in the list: "베타" after its version, its tooltip says why it shows', !!bt && bt[0] === '베타' && /베타 받기/.test(bt[1]) && /ver|upd/.test(bt[2]), JSON.stringify(bt));
    // an early-access app (list() early): "얼리 액세스" after its version - and after 베타 when both
    const ea = await js(`(() => { const base = ${JSON.stringify(host.list().apps[1])};
      const tag = (c) => { const e = c.querySelector('.earlytag'); return e ? [e.textContent, e.title, e.previousElementSibling.className] : null; };
      return [tag(card({ ...base, early: true })), tag(card({ ...base, version: '9.0.0-beta.1', beta: true, early: true })), tag(card({ ...base, early: false }))]; })()`);
    t.check('an early app: "얼리 액세스" after its version, its tooltip; with 베타 after 베타; none when not early',
      !!ea[0] && ea[0][0] === '얼리 액세스' && ea[0][1] === '다듬는 중인 앱 — 기능 · 화면이 자주 바뀔 수 있음' && /ver|upd/.test(ea[0][2])
        && !!ea[1] && ea[1][2] === 'betatag' && ea[2] === null, JSON.stringify(ea));

    // the sections fold (kept for the next time)
    await js("document.querySelector('.sec[data-sec=\"available\"]').click()");
    await wait(200);
    t.check('사용 가능 folds: its cards hidden, its count kept', (await rows()).every((r) => r.sec !== 'available') && (await secs())[1] === '사용 가능2', JSON.stringify(await secs()));
    await js("document.querySelector('.sec[data-sec=\"available\"]').click()");
    await wait(200);

    // ↻: the list read again (the stand-in reads its file), the time in its tooltip
    t.check('↻ -> the host reads the list again', (await js("window.host.do('refresh')")) === true);
    await wait(300);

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

    // ---- 데이터 지우기 (user 2026-12-01): a removed add-on whose data is still there -> ⚙ beside its 설치, asked first
    const left = path.join(DATA, 'addon-data', 'mangho-scanner');
    fs.mkdirSync(left, { recursive: true });
    fs.writeFileSync(path.join(left, 'overlay.json'), 'x'.repeat(2048));
    await js('draw()');
    await wait(300);
    R = await rows();
    S = R.find((x) => x.id === 'mangho-scanner');
    t.check('a removed add-on with its data left: ⚙ beside 설치 ("데이터 지우기 (2KB)"), its menu: 데이터 지우기 (2KB)',
      S.state === 'available' && S.install[0] === '설치' && S.gear === '데이터 지우기 (2KB)' && host.gearItems('mangho-scanner').some((x) => x.id === 'purge' && x.label === '데이터 지우기 (2KB)'), JSON.stringify(S));
    t.check('...no ⚙ on a card without data left', !R.find((x) => x.id === 'homework-helper').gear, JSON.stringify(R));
    await shot('settings-leftover');
    const shownCard = async () => { for (let i = 0; i < 20; i += 1) { const cc = wins().find((w) => /confirm\.html$/.test(w.webContents.getURL()) && w.isVisible()); if (cc) return cc; await wait(60); } return null; };
    host.gearAct('mangho-scanner', 'purge');
    let lc = await shownCard();
    t.check('...picked: the confirm card (지우기 red)', !!lc && (await lc.webContents.executeJavaScript("[document.getElementById('yes').textContent, document.getElementById('yes').className]")).join('|').includes('지우기'), lc ? 'card' : 'no card');
    await lc.webContents.executeJavaScript("document.getElementById('no').click()");
    await wait(300);
    t.check('...취소: the data stays', fs.existsSync(path.join(left, 'overlay.json')));
    host.gearAct('mangho-scanner', 'purge');
    lc = await shownCard();
    await lc.webContents.executeJavaScript("document.getElementById('yes').click()");
    for (let i = 0; i < 30 && fs.existsSync(left); i += 1) await wait(60);
    await wait(300);
    S = (await rows()).find((x) => x.id === 'mangho-scanner');
    t.check('...지우기: its data gone (the empty addon-data folder too), its ⚙ gone',
      !fs.existsSync(left) && !fs.existsSync(path.join(DATA, 'addon-data')) && !S.gear, JSON.stringify(S));
    t.check('...in the app log too (데이터 지우기 끝); the cancelled one not', host.logRecent().filter((e) => e.src === 'mangho-scanner' && /데이터 지우기 끝/.test(e.msg)).length === 1,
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
