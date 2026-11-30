// The host's widget page - the overlays' ☰ (homework-helper / mangho-scanner renderer.js) alone (user 2026-12-01: no
// band, no lock): press-drag moves it (dock.js in main), a click opens the menu; what takes the mouse is reported for
// click-through (hitrects.js -> hitpoll.js). A dot on it: an installed add-on has a newer version.
const $ = (id) => document.getElementById(id);
const ui = (a, arg) => window.widget.ui(a, arg);

window.watchHitRects('.hit', (list) => ui('hits', list));
window.watchHitRects('.head .pill', (list) => ui('near', list), { inert: true });
window.watchHitRects('#area', (list) => ui('keep', list), { inert: true });

let draggingNow = false;
let blockUntil = 0;
const blocked = () => draggingNow || Date.now() < blockUntil;
const MENU_DRAG_PX = 5;
let press = null;
const menuEl = $('menu');
menuEl.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || blocked()) return;
  press = { x: e.screenX, y: e.screenY, drag: false };
  try { menuEl.setPointerCapture(e.pointerId); } catch { /* not capturable */ }
});
menuEl.addEventListener('pointermove', (e) => {
  if (!press || press.drag) return;
  if (Math.hypot(e.screenX - press.x, e.screenY - press.y) >= MENU_DRAG_PX) {
    press.drag = true;
    ui('drag-start');
  }
});
menuEl.addEventListener('pointerup', () => {
  if (!press) return;
  const wasDrag = press.drag;
  press = null;
  if (wasDrag) ui('drag-end');
  else if (!blocked()) ui('menu');
});
menuEl.addEventListener('pointercancel', () => { if (press && press.drag) ui('drag-end'); press = null; });
document.addEventListener('mousedown', (e) => {
  if (!draggingNow || press) return;
  e.preventDefault();
  e.stopPropagation();
  ui('drop');
}, true);

// the page's height -> the window's
let told = 0;
// (and the update bubble under it: the window grows by it, then back)
const BUBBLES = ['updbubble'];
const report = () => {
  let y = Math.ceil($('root').getBoundingClientRect().height) + 3;
  for (const id of BUBBLES) {
    const b = $(id);
    if (b.hidden) continue;
    b.style.top = `${y}px`;
    y += Math.ceil(b.getBoundingClientRect().height) + 5;
  }
  const h = y - 3;
  if (h !== told) { told = h; ui('height', h); }
};
new ResizeObserver(report).observe($('root'));
for (const id of BUBBLES) {
  new ResizeObserver(report).observe($(id));
  new MutationObserver(report).observe($(id), { attributes: true, attributeFilter: ['hidden'] });
}
// the updates (update-ui.js): a newer version = a bubble to click (the update window); a word = shown a few seconds
let updPill = null;
let updWord = null;
let updWordT = null;
function drawUpd() {
  const b = $('updbubble');
  const word = updWord;
  b.hidden = !(word || updPill);
  b.textContent = word ? word.text : updPill ? `새로운 업데이트가 있습니다! v${updPill}${updBeta ? ' (베타)' : ''}` : '';
  b.classList.toggle('hit', !word && !!updPill);
  b.classList.toggle('warn', !!(word && word.level === 'warn'));
}
let updBeta = false;
$('updbubble').addEventListener('click', () => { if (!updWord && updPill) ui('update-show'); });

window.widget.onFeed((d) => {
  if (d.type === 'state') {
    // add-on updates are the host's (DESIGN §6-6): a dot on the ☰ (the menu's 확장 프로그램 line says how many)
    $('dot').hidden = !d.updates;
    $('menu').title = `모빙기 애드온 — 클릭: 메뉴 · 끌기: 위치 옮기기${d.updates ? ` · 애드온 업데이트 ${d.updates}` : ''}`;
  } else if (d.type === 'update') {
    updPill = d.pill && d.version ? d.version : null;
    updBeta = !!d.beta;
    drawUpd();
  } else if (d.type === 'update-toast') {
    updWord = { text: d.text, level: d.level };
    clearTimeout(updWordT);
    updWordT = setTimeout(() => { updWord = null; drawUpd(); }, (d.sec || 6) * 1000);
    drawUpd();
  } else if (d.type === 'side') {
    // the side it hangs on (docked left / right, else the middle)
    document.body.dataset.across = d.across || 'right';
  } else if (d.type === 'window') {
    document.body.classList.toggle('left', d.align === 'left');
  } else if (d.type === 'movemode') {
    draggingNow = !!d.on;
    document.body.classList.toggle('moving', draggingNow);
    document.body.classList.toggle('blocked', draggingNow && !!d.blocked);
    if (!draggingNow) blockUntil = Date.now() + 300;
  }
});
report();
