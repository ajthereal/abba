import { call as realCall, configure, rawCall } from './api.js';
import * as auth from './auth.js';
import { bibleUrl } from './bible.js';

const DEMO = new URLSearchParams(location.search).get('demo') === '1';
let api = realCall;
if (DEMO) { api = (await import('./demo.js')).demoCall; }

/* ---------- tiny helpers ---------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseYmd = (s) => { const [y, m, d] = s.slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const shortDate = (v) => { const d = typeof v === 'string' && v.length === 10 ? parseYmd(v) : new Date(v); return `${d.getDate()} ${MONTHS[d.getMonth()]}` + (d.getFullYear() !== new Date().getFullYear() ? ` ${d.getFullYear()}` : ''); };
const fmtDay = (d) => `${WEEKDAYS[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]}` + (d.getFullYear() !== new Date().getFullYear() ? ` ${d.getFullYear()}` : '');
const fmtTime = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

function spanText(fromIso, toIso) {
  const a = parseYmd(ymd(new Date(fromIso))); const b = parseYmd(toIso.length === 10 ? toIso : ymd(new Date(toIso)));
  const days = Math.max(0, Math.round((b - a) / 864e5));
  if (days === 0) return 'the same day';
  if (days < 60) return plural(days, 'day');
  if (days < 365) return plural(Math.round(days / 30), 'month');
  const y = Math.floor(days / 365); const mo = Math.round((days - y * 365) / 30);
  return plural(y, 'year') + (mo ? ` ${plural(mo, 'month')}` : '');
}
function agoText(dateStr) {
  const t = new Date(); const d = parseYmd(dateStr);
  const months = (t.getFullYear() - d.getFullYear()) * 12 + t.getMonth() - d.getMonth();
  if (months >= 12 && months % 12 === 0) return `${plural(months / 12, 'year')} ago`;
  if (months >= 1) return `${plural(months, 'month')} ago`;
  return shortDate(dateStr);
}

/* ---------- state ---------- */
const S = {
  msgs: [], local: [], hasOlder: false, hasNewer: false, loadingOlder: false, loadingNewer: false,
  prayers: [], wins: [], listsLoaded: false, winFilter: 'all', view: 'talk', panel: 'prayers',
  photo: null, retrying: new Set(), otd: [], stick: false, started: false
};
const app = $('#app'), scroller = $('#scroller'), listEl = $('#list'), input = $('#input');
const photoUrls = new Map(), photoPromises = new Map();

/* ---------- feedback ---------- */
let toastTimer;
function toast(msg, bad = false) {
  const t = $('#toast'); t.textContent = msg; t.className = bad ? 'bad' : ''; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, bad ? 7000 : 3500);
}
function fail(what, e) {
  if (e && e.code === 'auth') { lock('This device is no longer authorised. Set it up again.', true); return; }
  toast(`Couldn't ${what} (${e && e.message ? e.message : 'unknown error'}).`, true);
}

/* ---------- photos ---------- */
function photoUrl(id) {
  if (photoUrls.has(id)) return Promise.resolve(photoUrls.get(id));
  if (!photoPromises.has(id)) {
    photoPromises.set(id, api('getPhoto', { photoId: id }).then((r) => {
      const bin = atob(r.base64); const a = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i);
      const u = URL.createObjectURL(new Blob([a], { type: r.mime }));
      photoUrls.set(id, u); photoPromises.delete(id); return u;
    }).catch((e) => { photoPromises.delete(id); throw e; }));
  }
  return photoPromises.get(id);
}
const imgTag = (id, cls = '') => `<img class="${cls}${photoUrls.has(id) ? '' : ' ph'}" data-photo="${esc(id)}" ${photoUrls.has(id) ? `src="${photoUrls.get(id)}"` : ''} alt="Photo">`;
function hydrate(root) {
  $$('img[data-photo]:not([src])', root).forEach((img) => {
    const id = img.dataset.photo;
    photoUrl(id).then((u) => {
      img.src = u; img.classList.remove('ph');
      img.addEventListener('load', () => { if (S.stick) scrollBottom(); }, { once: true });
    }).catch((e) => {
      const b = document.createElement('button');
      b.className = 'photo-fail'; b.dataset.photoRetry = id; b.style.cssText = 'color:var(--danger);font-size:12.5px;text-align:left;padding:4px 0';
      b.textContent = `Photo couldn't load (${e.message}). Tap to retry.`;
      img.replaceWith(b);
    });
  });
}
async function compress(file) {
  let bmp;
  try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch {
    bmp = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('this image format cannot be read')); i.src = URL.createObjectURL(file); });
  }
  const w = bmp.width || bmp.naturalWidth, h = bmp.height || bmp.naturalHeight;
  const k = Math.min(1, 1600 / Math.max(w, h));
  const c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.8));
  if (!blob) throw new Error('the image could not be compressed');
  const b64 = await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(blob); });
  return { url: URL.createObjectURL(blob), b64 };
}

/* ---------- chat rendering ---------- */
const nearBottom = () => scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 140;
function scrollBottom() { scroller.scrollTop = scroller.scrollHeight; }

function versesOf(v) {
  const m = v.meta || {};
  if (m.verses && m.verses.length) return m.verses;
  const refs = (v.verse_ref || '').split(' | '), texts = (v.text || '').split('\n\n');
  return refs.filter(Boolean).map((ref, i) => ({ ref, text: texts[i] || '', translation: v.lang === 'id' ? 'TB' : 'WEB' }));
}
function verseHtml(v, replyId) {
  const m = v.meta || {};
  if (S.retrying.has(replyId)) return '<div class="thinking" aria-label="Looking for a verse"><i></i><i></i><i></i></div>';
  if (m.error) {
    return `<div class="notice" data-vid="${esc(v.id)}">Your message is saved. Couldn't get a verse right now (${esc(m.error)}). <button data-retry="${esc(replyId)}">Tap to try again.</button></div>`;
  }
  const verses = versesOf(v).map((x) => `<div class="verse"><p class="vtext">${esc(x.text)}</p><a class="vref" target="_blank" rel="noopener" href="${esc(bibleUrl(x.ref, x.translation))}" title="Read the full passage on Bible.com">${esc(x.ref)} · ${esc(x.translation)}</a></div>`).join('');
  let meta = '';
  if (m.applied) {
    const verb = m.applied.kind === 'prayer_added' ? 'Added to' : 'Saved to';
    meta = `${verb} ${esc(m.applied.label || 'your lists')} · <button data-undo="${esc(v.id)}">Undo</button>`;
  } else if (m.detect && m.detect.type === 'prayer_request') {
    meta = `<button class="chip" data-addprayer="${esc(v.id)}"><svg class="ic"><use href="#i-plus"/></svg>Add to prayer list</button>`;
  }
  return `<div class="vwrap" id="m-${esc(v.id)}"><div class="vcard">${verses}</div><div class="vmeta">${meta}</div></div>`;
}
function meHtml(m) {
  const d = new Date(m.timestamp);
  const img = m.photo_id ? imgTag(m.photo_id, m.text ? '' : 'imgonly') : '';
  return `<div class="msg" id="m-${esc(m.id)}"><div class="bubble">${img}${esc(m.text)}</div><div class="time">${fmtTime(d)}</div></div>`;
}
function localHtml(it) {
  const img = it.preview ? `<img src="${it.preview}" alt="Photo">` : '';
  let s = `<div class="msg" id="m-${esc(it.clientId)}"><div class="bubble pending">${img}${esc(it.text)}</div><div class="time">${it.state === 'sending' ? 'Sending…' : 'Not sent'}</div></div>`;
  if (it.state === 'sending') s += '<div class="thinking"><i></i><i></i><i></i></div>';
  else s += `<div class="notice">Not sent (${esc(it.error)}). <button data-retry-local="${esc(it.clientId)}">Tap to try again</button> or <button data-restore-local="${esc(it.clientId)}">put it back in the box</button>.</div>`;
  return s;
}

function render(mode = 'keep', focusId = null) {
  const wasNear = nearBottom(); const oldH = scroller.scrollHeight, oldTop = scroller.scrollTop;
  const byReply = new Map(); const shown = new Set();
  S.msgs.forEach((m) => { if (m.role === 'verse' && m.meta && m.meta.reply_to) byReply.set(m.meta.reply_to, m); });
  const ids = new Set(S.msgs.map((m) => m.id));
  let html = '', lastDay = '';
  const dayHead = (iso) => { const d = new Date(iso); const k = ymd(d); if (k !== lastDay) { lastDay = k; html += `<div class="day">${fmtDay(d)}</div>`; } };
  if (S.hasOlder) html += '<div class="older-note">Loading earlier entries…</div>';
  for (const m of S.msgs) {
    if (m.role === 'me') {
      dayHead(m.timestamp); html += meHtml(m);
      const v = byReply.get(m.id); if (v) { html += verseHtml(v, m.id); shown.add(v.id); }
    } else if (!shown.has(v0(m, ids))) { dayHead(m.timestamp); html += verseHtml(m, m.meta && m.meta.reply_to); shown.add(m.id); }
  }
  if (!S.hasNewer) for (const it of S.local) { dayHead(it.at); html += localHtml(it); }
  if (!S.msgs.length && !S.local.length && !S.hasOlder) html = '<div class="empty">Nothing here yet.<br>Tell Him anything.</div>';
  listEl.innerHTML = html; hydrate(listEl);
  $('#to-latest').hidden = !S.hasNewer;
  if (mode === 'bottom') { S.stick = true; scrollBottom(); setTimeout(() => { S.stick = false; }, 900); }
  else if (mode === 'prepend') scroller.scrollTop = oldTop + (scroller.scrollHeight - oldH);
  else if (mode === 'focus' && focusId) {
    const el = $('#m-' + CSS.escape(focusId));
    if (el) { el.scrollIntoView({ block: 'center' }); el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 1800); }
  } else if (wasNear && !S.hasNewer) scrollBottom(); else scroller.scrollTop = oldTop;
}
// a verse row is rendered with its message when that message is loaded
function v0(m, ids) { return m.meta && m.meta.reply_to && ids.has(m.meta.reply_to) ? m.id : '__none__'; }

async function loadLatest() {
  try {
    const r = await api('getMessages', { limit: 50 });
    S.msgs = r.messages; S.hasOlder = r.hasOlder; S.hasNewer = r.hasNewer; render('bottom');
  } catch (e) { listEl.innerHTML = `<div class="notice">Couldn't load your entries (${esc(e.message)}). <button id="reload">Tap to try again.</button></div>`; if (e.code === 'auth') fail('load', e); }
}
async function loadOlder() {
  if (S.loadingOlder || !S.hasOlder || !S.msgs.length) return;
  S.loadingOlder = true;
  try {
    const r = await api('getMessages', { before: S.msgs[0].id, limit: 50 });
    S.msgs = [...r.messages, ...S.msgs]; S.hasOlder = r.hasOlder; render('prepend');
  } catch (e) { fail('load earlier entries', e); S.hasOlder = true; setTimeout(() => { S.loadingOlder = false; }, 4000); return; }
  S.loadingOlder = false;
}
async function loadNewer() {
  if (S.loadingNewer || !S.hasNewer || !S.msgs.length) return;
  S.loadingNewer = true;
  try {
    const r = await api('getMessages', { after: S.msgs[S.msgs.length - 1].id, limit: 50 });
    S.msgs = [...S.msgs, ...r.messages]; S.hasNewer = r.hasNewer; render('keep');
  } catch (e) { fail('load newer entries', e); }
  S.loadingNewer = false;
}
async function jumpTo(params) {
  setView('talk');
  try {
    const r = await api('getMessages', { ...params, limit: 50 });
    S.msgs = r.messages; S.hasOlder = r.hasOlder; S.hasNewer = r.hasNewer; render('focus', r.focusId);
  } catch (e) { fail('open that entry', e); }
}

scroller.addEventListener('scroll', () => {
  if (scroller.scrollTop < 140) loadOlder();
  if (S.hasNewer && scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 240) loadNewer();
}, { passive: true });

/* ---------- sending ---------- */
function resizeInput() {
  const was = nearBottom();
  input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 148) + 'px';
  $('#btn-send').disabled = !(input.value.trim() || S.photo);
  if (was) scrollBottom();
}
input.addEventListener('input', resizeInput);
input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); $('#composer').requestSubmit(); } });
$('#btn-photo').addEventListener('click', () => $('#file').click());
$('#file').addEventListener('change', async (e) => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try { S.photo = await compress(f); $('#preview img').src = S.photo.url; $('#preview').hidden = false; resizeInput(); }
  catch (err) { toast(`Couldn't use that photo (${err.message}).`, true); }
});
$('#photo-remove').addEventListener('click', () => { S.photo = null; $('#preview').hidden = true; resizeInput(); });
$('#composer').addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = input.value.trim(); if (!text && !S.photo) return;
  const it = { clientId: newId(), text, photo: S.photo ? S.photo.b64 : null, preview: S.photo ? S.photo.url : null, state: 'sending', error: '', at: new Date().toISOString() };
  S.local.push(it);
  input.value = ''; S.photo = null; $('#preview').hidden = true; resizeInput();
  if (S.hasNewer) await loadLatest();
  render('bottom'); dispatchLocal(it);
});
async function dispatchLocal(it) {
  it.state = 'sending'; it.error = ''; render('keep');
  try {
    const r = await api('sendMessage', { text: it.text, photo: it.photo, clientId: it.clientId });
    S.local = S.local.filter((x) => x !== it);
    S.msgs.push(r.message); if (r.verse) S.msgs.push(r.verse);
    render('bottom');
    if (r.verse && r.verse.meta && r.verse.meta.applied) loadLists();
  } catch (e) {
    if (e.code === 'auth') { fail('send', e); return; }
    it.state = 'failed'; it.error = e.message; render('keep');
  }
}
function replaceVerse(v) {
  const i = S.msgs.findIndex((m) => m.id === v.id || (m.role === 'verse' && m.meta && v.meta && m.meta.reply_to === v.meta.reply_to));
  if (i >= 0) S.msgs[i] = v; else S.msgs.push(v);
}

listEl.addEventListener('click', async (e) => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.id === 'reload') return loadLatest();
  if (b.dataset.retry) {
    const id = b.dataset.retry; S.retrying.add(id); render('keep');
    try { const r = await api('retryVerse', { messageId: id }); replaceVerse(r.verse); if (r.verse.meta && r.verse.meta.applied) loadLists(); }
    catch (err) { fail('get a verse', err); }
    S.retrying.delete(id); render('keep');
  } else if (b.dataset.retryLocal) {
    const it = S.local.find((x) => x.clientId === b.dataset.retryLocal); if (it) dispatchLocal(it);
  } else if (b.dataset.restoreLocal) {
    const it = S.local.find((x) => x.clientId === b.dataset.restoreLocal); if (!it) return;
    S.local = S.local.filter((x) => x !== it); input.value = it.text; resizeInput(); render('keep'); input.focus();
  } else if (b.dataset.undo) {
    try { const r = await api('undo', { verseId: b.dataset.undo }); const v = S.msgs.find((m) => m.id === b.dataset.undo); v.meta = r.meta; render('keep'); loadLists(); toast('Undone.'); }
    catch (err) { fail('undo that', err); }
  } else if (b.dataset.addprayer) {
    b.disabled = true;
    try { const v = S.msgs.find((m) => m.id === b.dataset.addprayer); const r = await api('addPrayerFromSuggestion', { verseId: v.id, title: v.meta.detect.title }); v.meta = r.meta; render('keep'); loadLists(); }
    catch (err) { b.disabled = false; fail('add that prayer', err); }
  } else if (b.dataset.photoRetry) { photoPromises.delete(b.dataset.photoRetry); render('keep'); }
});
$('#to-latest').addEventListener('click', () => loadLatest());

/* ---------- view switching ---------- */
function setView(v) { S.view = v; app.dataset.view = v; }
function setPanel(p) { S.panel = p; app.dataset.panel = p; renderPanel(); }
$('#nav').addEventListener('click', (e) => {
  const b = e.target.closest('[data-go]'); if (!b) return;
  const go = b.dataset.go;
  if (go === 'talk') { setView('talk'); if (innerWidth >= 700) input.focus(); else scrollBottom(); return; }
  setView('panel'); setPanel(go);
});

/* ---------- lists (prayers, answered, wins) ---------- */
async function loadLists() {
  try { const r = await api('getLists'); S.prayers = r.prayers; S.wins = r.wins; S.listsLoaded = true; renderPanel(); }
  catch (e) { S.listsLoaded = S.listsLoaded || 'error'; S.listError = e.message; renderPanel(); if (e.code === 'auth') fail('load', e); }
}
const byNew = (a, b) => (a < b ? 1 : -1);
function renderPanel() {
  const head = $('#panel-head'), body = $('#panel-body'); const p = S.panel;
  if (!S.listsLoaded) { head.innerHTML = ''; body.innerHTML = '<div class="panel-empty">Loading…</div>'; return; }
  if (S.listsLoaded === 'error') { head.innerHTML = ''; body.innerHTML = `<div class="notice">Couldn't load your lists (${esc(S.listError)}). <button id="reload-lists">Tap to try again.</button></div>`; return; }
  const praying = S.prayers.filter((x) => x.status === 'praying').sort((a, b) => byNew(a.created, b.created));
  const answered = S.prayers.filter((x) => x.status === 'answered').sort((a, b) => byNew(a.answered_date + a.created, b.answered_date + b.created));
  if (p === 'prayers') {
    head.innerHTML = `<div><h2>Prayers</h2><div class="sub">${praying.length ? plural(praying.length, 'prayer') + ' you are bringing to Him' : 'Nothing on the list yet'}</div></div><button class="add-btn" id="add-prayer"><svg class="ic"><use href="#i-plus"/></svg>Add</button>`;
    body.innerHTML = praying.length ? praying.map((x) => `<button class="item" data-prayer="${esc(x.id)}"><h3>${esc(x.title)}</h3>${x.detail ? `<p>${esc(x.detail)}</p>` : ''}<div class="when">Since ${shortDate(x.created)} · ${spanText(x.created, ymd(new Date())).replace('the same day', 'today')}</div></button>`).join('')
      : '<div class="panel-empty">When something weighs on you, it can wait here with Him.</div>';
  } else if (p === 'answered') {
    head.innerHTML = `<div><h2>Answered</h2><div class="sub">${answered.length ? plural(answered.length, 'answered prayer') + ', remember His faithfulness' : 'A place to remember His faithfulness'}</div></div>`;
    body.innerHTML = answered.length ? `<div class="tl">${answered.map((x) => `<button class="item" data-prayer="${esc(x.id)}"><h3>${esc(x.title)}</h3><div class="when" style="margin:0 0 6px">${shortDate(x.answered_date || x.created)} · <span class="took">answered after ${spanText(x.created, x.answered_date || ymd(new Date()))}</span></div>${x.answer_note ? `<p class="note">${esc(x.answer_note)}</p>` : ''}</button>`).join('')}</div>`
      : '<div class="panel-empty">Answered prayers will gather here, so you can look back and remember.</div>';
  } else {
    const f = S.winFilter; const list = S.wins.filter((w) => f === 'all' || w.size === f).sort((a, b) => byNew(a.date, b.date));
    head.innerHTML = `<div><h2>Wins</h2><div class="sub">${plural(S.wins.length, 'moment')} worth remembering</div></div><button class="add-btn" id="add-win"><svg class="ic"><use href="#i-plus"/></svg>Add</button>`;
    body.innerHTML = `<div class="seg" role="group" aria-label="Filter">${['all', 'big', 'small'].map((k) => `<button data-filter="${k}" aria-pressed="${f === k}">${k[0].toUpperCase() + k.slice(1)}</button>`).join('')}</div>` +
      (list.length ? list.map((w) => `<button class="item win" data-win="${esc(w.id)}">${w.photo_id ? imgTag(w.photo_id, 'thumb') : ''}<div class="grow"><h3><span class="dot ${w.size}"></span>${esc(w.title)}</h3>${w.note ? `<p>${esc(w.note)}</p>` : ''}<div class="when">${shortDate(w.date)} · ${w.size === 'big' ? 'Big win' : 'Small win'}</div></div></button>`).join('')
        : '<div class="panel-empty">Big and small, they all count. Add one when it happens.</div>');
    hydrate(body);
  }
  body.scrollTop = 0;
}
$('#panel').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.id === 'reload-lists') { S.listsLoaded = false; renderPanel(); return loadLists(); }
  if (b.id === 'add-prayer') return prayerForm();
  if (b.id === 'add-win') return winForm();
  if (b.dataset.prayer) return openPrayer(b.dataset.prayer);
  if (b.dataset.win) return openWin(b.dataset.win);
  if (b.dataset.filter) { S.winFilter = b.dataset.filter; const top = $('#panel-body').scrollTop; renderPanel(); $('#panel-body').scrollTop = top; }
});

/* ---------- sheets ---------- */
function openSheet(html, cls = '') {
  const o = $('#overlay'); o.hidden = false;
  o.innerHTML = `<div class="sheet ${cls}" role="dialog" aria-modal="true">${html}</div>`;
  const sh = $('.sheet', o); hydrate(sh); return sh;
}
function closeSheet() { const o = $('#overlay'); o.hidden = true; o.innerHTML = ''; }
$('#overlay').addEventListener('mousedown', (e) => { if (e.target.id === 'overlay') closeSheet(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#overlay').hidden) closeSheet(); });

async function sourceQuote(id) {
  if (!id) return '';
  let m = S.msgs.find((x) => x.id === id);
  if (!m) { try { m = await api('getMessage', { id }); } catch (e) { return `<div class="err">The original message couldn't be loaded (${esc(e.message)}).</div>`; } }
  const d = new Date(m.timestamp);
  return `<div class="quote"><q>${esc(m.text || '(photo)')}</q><div class="qd">${fmtDay(d)}, ${fmtTime(d)}</div></div><div class="actions" style="margin-top:8px"><button class="btn" data-jump="${esc(id)}">Show in Talk</button></div>`;
}
async function openPrayer(id) {
  const p = S.prayers.find((x) => x.id === id); if (!p) return;
  const done = p.status === 'answered';
  const meta = done ? `Prayed since ${shortDate(p.created)} · answered ${shortDate(p.answered_date)}, after ${spanText(p.created, p.answered_date || ymd(new Date()))}` : `Praying since ${shortDate(p.created)} · ${spanText(p.created, ymd(new Date())).replace('the same day', 'today')}`;
  const sh = openSheet(`<h2>${esc(p.title)}</h2><div class="meta">${meta}</div>
    ${p.detail ? `<div class="note-block">${esc(p.detail)}</div>` : ''}
    ${done && p.answer_note ? `<label>How it was answered</label><div class="note-block">${esc(p.answer_note)}</div>` : ''}
    <div id="src"></div>
    <div class="actions" id="acts">
      ${done ? '<button class="btn" id="a-reopen">Move back to praying</button>' : '<button class="btn primary" id="a-answer">Mark answered</button>'}
      <button class="btn" id="a-edit">Edit</button><span class="spacer"></span><button class="btn danger" id="a-del">Delete</button>
    </div>`);
  sh.dataset.id = id;
  sourceQuote(p.source_msg_id).then((h) => { const s = $('#src', sh); if (s) s.innerHTML = h; });
  $('#a-edit', sh).onclick = () => prayerForm(p);
  $('#a-answer', sh)?.addEventListener('click', () => {
    $('#acts', sh).outerHTML = `<label>How did He answer?</label><textarea class="field" id="note" placeholder="Write it down so you remember"></textarea><div class="actions"><button class="btn primary" id="save-ans">Save as answered</button><button class="btn" id="cancel">Cancel</button></div><div class="err" id="ferr"></div>`;
    $('#note', sh).focus(); $('#cancel', sh).onclick = () => openPrayer(id);
    $('#save-ans', sh).onclick = () => act(sh, 'save-ans', async () => { const r = await api('answerPrayer', { id, note: $('#note', sh).value.trim() }); Object.assign(p, r); renderPanel(); closeSheet(); toast('Moved to Answered.'); }, 'save that');
  });
  $('#a-reopen', sh)?.addEventListener('click', () => act(sh, 'a-reopen', async () => { Object.assign(p, await api('reopenPrayer', { id })); renderPanel(); closeSheet(); }, 'move it back'));
  $('#a-del', sh).onclick = () => confirmDelete(sh, 'prayer', async () => { await api('deletePrayer', { id }); S.prayers = S.prayers.filter((x) => x.id !== id); renderPanel(); closeSheet(); toast('Deleted.'); });
}
async function act(sh, btnId, fn, what) {
  const b = $('#' + btnId, sh); if (b) b.disabled = true; const er = $('#ferr', sh); if (er) er.textContent = '';
  try { await fn(); } catch (e) { if (b) b.disabled = false; if (e.code === 'auth') return fail(what, e); const m = `Couldn't ${what} (${e.message}).`; if (er) er.textContent = m; else toast(m, true); }
}
function confirmDelete(sh, what, fn) {
  $('#acts', sh).innerHTML = `<span style="font-size:14px">Delete this ${what}?</span><span class="spacer"></span><button class="btn" id="d-no">Cancel</button><button class="btn danger" id="d-yes">Delete</button>`;
  $('#d-no', sh).onclick = () => (what === 'prayer' ? openPrayer : openWin)(sh.dataset.id);
  $('#d-yes', sh).onclick = () => act(sh, 'd-yes', fn, 'delete it');
  sh.dataset.id = sh.dataset.id || '';
}
function prayerForm(p = null) {
  const sh = openSheet(`<h2>${p ? 'Edit prayer' : 'New prayer'}</h2>
    <label for="f-title">Title</label><input class="field" id="f-title" maxlength="120" value="${esc(p ? p.title : '')}" placeholder="What are you praying for?">
    <label for="f-detail">Details (optional)</label><textarea class="field" id="f-detail">${esc(p ? p.detail : '')}</textarea>
    <div class="actions"><button class="btn primary" id="f-save">Save</button><button class="btn" id="f-cancel">Cancel</button></div><div class="err" id="ferr"></div>`);
  $('#f-title', sh).focus();
  $('#f-cancel', sh).onclick = () => (p ? openPrayer(p.id) : closeSheet());
  $('#f-save', sh).onclick = () => act(sh, 'f-save', async () => {
    const title = $('#f-title', sh).value.trim(); if (!title) throw new Error('give it a title first');
    const r = await api('savePrayer', { id: p ? p.id : undefined, title, detail: $('#f-detail', sh).value.trim() });
    if (p) Object.assign(p, r); else S.prayers.push(r);
    renderPanel(); closeSheet();
  }, 'save the prayer');
}
async function openWin(id) {
  const w = S.wins.find((x) => x.id === id); if (!w) return;
  const sh = openSheet(`<h2>${esc(w.title)}</h2><div class="meta">${w.size === 'big' ? 'Big win' : 'Small win'} · ${shortDate(w.date)}</div>
    ${w.note ? `<div class="note-block">${esc(w.note)}</div>` : ''}${w.photo_id ? imgTag(w.photo_id, 'big-photo') : ''}
    <div id="src"></div>
    <div class="actions" id="acts"><button class="btn" id="a-edit">Edit</button><span class="spacer"></span><button class="btn danger" id="a-del">Delete</button></div>`);
  sh.dataset.id = id;
  sourceQuote(w.source_msg_id).then((h) => { const s = $('#src', sh); if (s) s.innerHTML = h; });
  $('#a-edit', sh).onclick = () => winForm(w);
  $('#a-del', sh).onclick = () => confirmDelete(sh, 'win', async () => { await api('deleteWin', { id }); S.wins = S.wins.filter((x) => x.id !== id); renderPanel(); closeSheet(); toast('Deleted.'); });
}
function winForm(w = null) {
  let size = w ? w.size : 'small', photo = null;
  const sh = openSheet(`<h2>${w ? 'Edit win' : 'New win'}</h2>
    <label>Size</label><div class="sizes"><button type="button" data-size="big" aria-pressed="${size === 'big'}">Big</button><button type="button" data-size="small" aria-pressed="${size === 'small'}">Small</button></div>
    <label for="f-title">Title</label><input class="field" id="f-title" maxlength="120" value="${esc(w ? w.title : '')}" placeholder="What happened?">
    <label for="f-note">Note (optional)</label><textarea class="field" id="f-note">${esc(w ? w.note : '')}</textarea>
    <label for="f-date">Date</label><input class="field" type="date" id="f-date" value="${esc(w ? w.date : ymd(new Date()))}">
    <label>Photo (optional)</label><div class="photo-pick"><button type="button" class="btn" id="f-photo">${w && w.photo_id ? 'Replace photo' : 'Add photo'}</button><span id="f-pname" style="font-size:13px;color:var(--mute)"></span></div><input type="file" accept="image/*" id="f-file" hidden>
    <div class="actions"><button class="btn primary" id="f-save">Save</button><button class="btn" id="f-cancel">Cancel</button></div><div class="err" id="ferr"></div>`);
  $$('[data-size]', sh).forEach((b) => b.onclick = () => { size = b.dataset.size; $$('[data-size]', sh).forEach((x) => x.setAttribute('aria-pressed', x === b)); });
  $('#f-photo', sh).onclick = () => $('#f-file', sh).click();
  $('#f-file', sh).onchange = async (e) => { const f = e.target.files[0]; if (!f) return; try { photo = await compress(f); $('#f-pname', sh).textContent = 'Photo ready'; } catch (err) { $('#ferr', sh).textContent = `Couldn't use that photo (${err.message}).`; } };
  $('#f-cancel', sh).onclick = () => (w ? openWin(w.id) : closeSheet());
  $('#f-save', sh).onclick = () => act(sh, 'f-save', async () => {
    const title = $('#f-title', sh).value.trim(); if (!title) throw new Error('give it a title first');
    const r = await api('saveWin', { id: w ? w.id : undefined, size, title, note: $('#f-note', sh).value.trim(), date: $('#f-date', sh).value, photo: photo ? photo.b64 : undefined });
    if (w) Object.assign(w, r); else S.wins.push(r);
    renderPanel(); closeSheet();
  }, 'save the win');
}
$('#overlay').addEventListener('click', (e) => {
  const j = e.target.closest('[data-jump]'); if (j) { closeSheet(); jumpTo({ around: j.dataset.jump }); }
});

/* ---------- search + on this day ---------- */
function highlight(text, q) {
  const i = text.toLowerCase().indexOf(q.toLowerCase()); let t = text;
  if (i > 80) t = '…' + text.slice(i - 40);
  const j = t.toLowerCase().indexOf(q.toLowerCase());
  if (j < 0) return esc(t);
  return esc(t.slice(0, j)) + '<mark>' + esc(t.slice(j, j + q.length)) + '</mark>' + esc(t.slice(j + q.length));
}
function openSearch() {
  const sh = openSheet(`<div class="searchbox"><input class="field" id="q" type="search" placeholder="Search everything you have said" aria-label="Search"><button class="icon-btn" id="q-close" aria-label="Close"><svg class="ic"><use href="#i-x"/></svg></button></div>
    <div class="jump"><span>Jump to a date</span><input type="date" id="q-date" max="${ymd(new Date())}"><button class="btn" id="q-go" style="padding:7px 14px">Go</button></div>
    <div id="q-res" style="margin-top:8px"></div>`, 'tall');
  const q = $('#q', sh), res = $('#q-res', sh); q.focus();
  $('#q-close', sh).onclick = closeSheet;
  $('#q-go', sh).onclick = () => { const d = $('#q-date', sh).value; if (!d) { res.innerHTML = '<div class="err">Pick a date first.</div>'; return; } closeSheet(); jumpTo({ date: d }); };
  let timer, seq = 0;
  q.addEventListener('input', () => {
    clearTimeout(timer); const term = q.value.trim();
    if (term.length < 2) { res.innerHTML = ''; return; }
    timer = setTimeout(async () => {
      const my = ++seq; res.innerHTML = '<div class="panel-empty" style="padding:24px">Searching…</div>';
      try {
        const r = await api('search', { q: term }); if (my !== seq) return;
        res.innerHTML = r.results.length ? r.results.map((m) => `<button class="result" data-hit="${esc(m.id)}"><b>${fmtDay(new Date(m.timestamp))}${m.role === 'verse' ? ' · Verse' : ''}</b><span>${highlight(m.role === 'verse' ? `${m.verse_ref}  ${m.text}` : m.text, term)}</span></button>`).join('') : '<div class="panel-empty" style="padding:24px">Nothing found for that.</div>';
      } catch (e) { if (my === seq) res.innerHTML = `<div class="err">Search didn't work (${esc(e.message)}). Try again.</div>`; }
    }, 280);
  });
  res.addEventListener('click', (e) => { const h = e.target.closest('[data-hit]'); if (h) { closeSheet(); jumpTo({ around: h.dataset.hit }); } });
}
$('#btn-search').addEventListener('click', openSearch);

async function loadOtd() {
  const box = $('#otd'); const today = ymd(new Date());
  if (sessionStorage.getItem('abba.otd') === today) { box.hidden = true; return; }
  try {
    const r = await api('onThisDay', { date: today });
    S.otd = r.entries || [];
    if (!S.otd.length) { box.hidden = true; return; }
    box.hidden = false;
    const more = Math.min(S.otd.length, 3) - 1;
    box.innerHTML = `<div class="otd-card${innerWidth >= 700 ? ' open' : ''}"><div class="otd-head"><button id="otd-t" class="otd-t">On this day${more > 0 ? ' <i>+' + more + ' more</i>' : ''}</button><button id="otd-x" aria-label="Dismiss"><svg class="ic"><use href="#i-x"/></svg></button></div>${S.otd.slice(0, 3).map((e) => `<button class="otd-item" data-otd="${esc(e.id)}"><b>${esc(agoText(e.date))}</b><span>${esc(e.text || '(photo)')}</span></button>`).join('')}</div>`;
  } catch { box.hidden = true; }
}
$('#otd').addEventListener('click', (e) => {
  if (e.target.closest('#otd-t')) { $('.otd-card', $('#otd')).classList.toggle('open'); return; }
  if (e.target.closest('#otd-x')) { sessionStorage.setItem('abba.otd', ymd(new Date())); $('#otd').hidden = true; return; }
  const b = e.target.closest('[data-otd]'); if (b) jumpTo({ around: b.dataset.otd });
});

/* ---------- lock, setup, boot ---------- */
const gate = $('#gate');
let hiddenAt = 0;
function wipe() {
  S.msgs = []; S.local = []; S.prayers = []; S.wins = []; S.listsLoaded = false; S.photo = null; S.started = false;
  listEl.innerHTML = ''; $('#panel-body').innerHTML = ''; $('#panel-head').innerHTML = ''; $('#otd').hidden = true; $('#preview').hidden = true; input.value = '';
  photoUrls.forEach((u) => URL.revokeObjectURL(u)); photoUrls.clear(); closeSheet();
}
function lock(message = '', needSetup = false) {
  auth.lockNow(); wipe(); app.hidden = true;
  if (needSetup) { auth.resetDevice(); return showSetup(message); }
  showLock(message);
}
function showLock(message = '') {
  gate.hidden = false;
  gate.innerHTML = `<h1>Abba</h1><button class="btn primary" id="unlock">Unlock with Face ID</button><div class="gerr" id="gerr">${esc(message)}</div><button class="link" id="reset">Set up this device again</button>`;
  $('#unlock').onclick = async () => {
    const b = $('#unlock'); b.disabled = true; $('#gerr').textContent = '';
    try { await auth.unlock(); gate.hidden = true; await start(); }
    catch (e) { $('#gerr').textContent = e.message; b.disabled = false; }
  };
  $('#reset').onclick = () => { if (confirm('Remove Abba from this device and set it up again? Your entries stay safe in your sheet.')) { auth.resetDevice(); showSetup(); } };
}
function showSetup(message = '') {
  gate.hidden = false; app.hidden = true;
  gate.innerHTML = `<h1>Abba</h1><p class="tag">Set up this device</p>
    <form id="setup"><label for="s-code">Setup code</label><input class="field" id="s-code" type="password" autocomplete="off" placeholder="The code from your Script Properties">
    <div class="hint">You will be asked to set up Face ID next. Only this device will be able to open Abba.</div>
    <button class="btn primary" id="s-go" type="submit">Set up with Face ID</button>
    <div id="adv" hidden><label for="s-url">Server URL</label><input class="field" id="s-url" inputmode="url" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="https://script.google.com/macros/s/…/exec" value="${esc(auth.getOverride())}"><div class="hint">Leave empty to use the built-in server.</div></div></form>
    <div class="gerr" id="gerr">${esc(message)}</div><button class="link" id="adv-t" type="button">Advanced</button>`;
  $('#adv').hidden = !auth.getOverride();
  $('#adv-t').onclick = () => { $('#adv').hidden = !$('#adv').hidden; };
  $('#setup').onsubmit = async (e) => {
    e.preventDefault();
    const ov = $('#s-url').value.trim(), code = $('#s-code').value.trim(); const er = $('#gerr'); er.textContent = '';
    if (ov && !/^https:\/\/script\.google\.com\/.+\/exec$/.test(ov)) { er.textContent = 'That does not look like an Apps Script web app URL. It should start with https://script.google.com/ and end with /exec.'; return; }
    if (!code) { er.textContent = 'Enter your setup code.'; return; }
    auth.setOverride(ov); const url = auth.getUrl();
    const b = $('#s-go'); b.disabled = true; b.textContent = 'Setting up…';
    try {
      const r = await auth.enroll(url, code);
      gate.hidden = true; if (r.note) setTimeout(() => toast(r.note, true), 600);
      await start();
    } catch (err) { er.textContent = err.message; b.disabled = false; b.textContent = 'Set up with Face ID'; }
  };
}
async function start() {
  if (!DEMO) configure(auth.getUrl(), auth.getToken);
  app.hidden = false; S.started = true; setView('talk'); setPanel(S.panel); resizeInput();
  await Promise.all([loadLatest(), loadLists(), loadOtd()]);
}

document.addEventListener('visibilitychange', () => {
  if (DEMO) return;
  if (document.hidden) { hiddenAt = Date.now(); document.body.classList.add('veil'); }
  else {
    document.body.classList.remove('veil');
    if (hiddenAt && Date.now() - hiddenAt > 5 * 60 * 1000 && S.started) lock();
    hiddenAt = 0;
  }
});
window.addEventListener('pageshow', (e) => { if (e.persisted && !DEMO && S.started) lock(); });

/* keyboard / viewport (iOS) */
if (window.visualViewport) {
  const vv = window.visualViewport;
  const fit = () => {
    document.documentElement.style.setProperty('--app-h', vv.height + 'px');
    app.classList.toggle('kb', innerWidth < 700 && vv.height < innerHeight - 140);
    if (document.activeElement === input) { window.scrollTo(0, 0); if (nearBottom()) scrollBottom(); }
  };
  vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit); fit();
}

(async function boot() {
  resizeInput();
  if (DEMO) { await start(); return; }
  if (!auth.isConfigured()) showSetup(); else showLock();
})();
