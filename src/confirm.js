// The confirm card's page (confirm-ui.js): a title, one line, an optional choice (a checkbox - off unless the model
// says), 취소 (the default: Esc, Enter on it) / the action. Sized to the card (cardsize.js) as the 베타 받기 card is; a
// held button keeps the mouse (cardwin.js).
'use strict';
const $ = (id) => document.getElementById(id);
window.hhc.onModel((m) => {
  $('title').textContent = m.title || '';
  $('body').textContent = m.body || '';
  $('body').hidden = !m.body;
  $('checkrow').hidden = !m.check;
  if (m.check) { $('checklabel').textContent = m.check.label || ''; $('check').checked = !!m.check.checked; }
  $('yes').textContent = m.yes || '확인';
  $('yes').classList.toggle('danger', !!m.danger);
  $('no').textContent = m.no || '취소';
  $('no').focus();
  report();
});
$('no').addEventListener('click', () => window.hhc.act('answer', false));
$('yes').addEventListener('click', () => window.hhc.act('answer', { yes: true, check: !$('checkrow').hidden && $('check').checked }));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') window.hhc.act('answer', false); });
let told = 0;
function report() {
  const h = Math.ceil(window.cardHeight($('card')));
  if (h === told) return;
  told = h;
  window.hhc.act('height', h);
}
new ResizeObserver(report).observe($('card'));
window.addEventListener('resize', report);
if (document.fonts) {
  document.fonts.ready.then(report);
  document.fonts.addEventListener('loadingdone', report);
}
$('card').addEventListener('pointerdown', () => window.hhc.act('hold', true));
for (const ev of ['pointerup', 'pointercancel']) window.addEventListener(ev, () => window.hhc.act('hold', false));
window.addEventListener('blur', () => window.hhc.act('hold', false));
