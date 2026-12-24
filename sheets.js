// One sheet at a time. Typed text is never thrown away without asking; focus is trapped and returned.
import { $, $$, esc, icon, hydrate } from './core.js';

const overlay = $('#overlay'), app = $('#app');
let opener = null, after = null, parked = false;
export const isOpen = () => !overlay.hidden;

const dirty = () => {
  const sh = $('.sheet', overlay);
  return !!sh && (sh.dataset.dirty === '1' || $$('input:not([type=file]):not([data-nodirty]), textarea', sh).some((f) => f.value !== f.defaultValue));
};

export function openSheet({ label, body, cls = '', top = '', back = false, onClose = null }) {
  if (overlay.hidden) opener = document.activeElement;
  after = onClose;
  overlay.hidden = false; app.inert = true;
  overlay.innerHTML = `<div class="sheet ${cls}" role="dialog" aria-modal="true" aria-label="${esc(label)}" tabindex="-1" data-scroll>
    <div class="sh-top"><button type="button" class="ib sh-close" aria-label="Close">${icon(back ? 'back' : 'x')}</button>${top}</div>${body}</div>`;
  const sh = $('.sheet', overlay);
  $('.sh-close', sh).onclick = () => requestClose();
  sh.focus({ preventScroll: true });
  hydrate(sh);
  return sh;
}

export function closeSheet() {
  if (overlay.hidden) return;
  overlay.hidden = true; overlay.innerHTML = ''; app.inert = false; after = null; parked = false;
  const back = opener; opener = null;
  if (back && back.isConnected && back !== document.body) back.focus({ preventScroll: true });
  else if (!app.hidden) $(`#nav [data-go="${app.dataset.view}"]`)?.focus({ preventScroll: true });
}

export function requestClose() {
  const sh = $('.sheet', overlay); if (!sh) return;
  if (!dirty()) { const next = after; closeSheet(); if (next) next(); return; }
  if ($('.discard', sh)) return;
  const bar = document.createElement('div');
  bar.className = 'discard'; bar.setAttribute('role', 'alertdialog'); bar.setAttribute('aria-label', 'Keep writing or discard?');
  bar.innerHTML = '<p>Keep writing or discard?</p><div class="actions"><button type="button" class="btn primary" data-keep>Keep writing</button><button type="button" class="btn danger" data-discard>Discard</button></div>';
  sh.append(bar);
  $('[data-keep]', bar).onclick = () => { bar.remove(); ($('textarea, input:not([type=file])', sh) || sh).focus(); };
  $('[data-discard]', bar).onclick = () => { const next = after; closeSheet(); if (next) next(); };
  $('[data-keep]', bar).focus();
}

// Locking keeps a sheet with unsaved typing, out of sight, until he unlocks again.
export function parkSheet() {
  if (isOpen() && dirty()) { overlay.hidden = true; parked = true; app.inert = false; } else closeSheet();
}
export function unparkSheet() {
  if (parked) { overlay.hidden = false; app.inert = true; parked = false; }
}
export function forgetSheet() { overlay.hidden = false; closeSheet(); }

let downOutside = false;
overlay.addEventListener('pointerdown', (e) => { downOutside = e.target === overlay; });
overlay.addEventListener('click', (e) => { if (downOutside && e.target === overlay) requestClose(); });
document.addEventListener('keydown', (e) => {
  if (!isOpen()) return;
  if (e.key === 'Escape') { e.preventDefault(); return requestClose(); }
  if (e.key !== 'Tab') return;
  const scope = $('.discard', overlay) || overlay;
  const f = $$('button, [href], input:not([type=file]), textarea', scope).filter((x) => !x.disabled && x.offsetParent !== null);
  if (!f.length) return;
  const first = f[0], last = f[f.length - 1];
  if (e.shiftKey && (document.activeElement === first || !scope.contains(document.activeElement))) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && (document.activeElement === last || !scope.contains(document.activeElement))) { e.preventDefault(); first.focus(); }
});
