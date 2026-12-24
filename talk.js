// Talk: the journal, the composer, the draft and the outbox.
import { $, S, api, DEMO, esc, icon, newId, pebble, timeLabel, todayTitle, longDate, pad, WEEKDAYS, isPhone,
  fail, toast, problem, hydrate, photoTag, compress } from './core.js';
import * as store from './store.js';
import { bibleUrl } from './bible.js';
import { openSheet, closeSheet } from './sheets.js';
import { loadLists, seeStone } from './remember.js';

const app = $('#app'), scroller = $('#scroller'), listEl = $('#list'), input = $('#input'), composer = $('#composer');

/* ---------- messages ---------- */
// Merged by id everywhere, so nothing shows twice. Server order is kept.
export function merge(list, front = false) {
  const fresh = [];
  for (const m of list) {
    if (!m) continue;
    const i = S.msgs.findIndex((x) => x.id === m.id || (m.role === 'verse' && x.role === 'verse' && m.meta && x.meta && m.meta.reply_to && x.meta.reply_to === m.meta.reply_to));
    if (i >= 0) S.msgs[i] = m; else fresh.push(m);
  }
  S.msgs = front ? [...fresh, ...S.msgs] : [...S.msgs, ...fresh];
}

function versesOf(v) {
  const m = v.meta || {};
  if (m.verses && m.verses.length) return m.verses;
  const refs = (v.verse_ref || '').split(' | '), texts = (v.text || '').split('\n\n');
  return refs.filter(Boolean).map((ref, i) => ({ ref, text: texts[i] || '', translation: v.lang === 'id' ? 'TB' : 'WEB' }));
}
function verseHtml(v, replyId) {
  const m = v.meta || {};
  if (S.retrying.has(replyId)) return `<div class="vr">${pebble(v.id)}<p class="quiet-text">Looking for a verse…</p></div>`;
  if (m.error) return `<div class="notice"><p>Your words are saved. Couldn't get a verse just now (${esc(m.error)}).</p><button type="button" class="btn" data-retry="${esc(replyId)}">Try again</button></div>`;
  let unchecked = false;
  const verses = versesOf(v).map((x) => {
    const link = `<a class="vref" target="_blank" rel="noopener" href="${esc(bibleUrl(x.ref, x.translation))}">${esc(x.ref)}, ${esc(x.translation)}</a>`;
    if (x.checked === false || !x.text) { unchecked = true; return `<p class="quiet-text">Couldn't check the exact words just now.</p>${link}`; }
    return `<p class="vtext">${esc(x.text)}</p>${link}`;
  }).join('');
  let extra = unchecked ? `<button type="button" class="btn after" data-recheck="${esc(v.id)}">Check again</button>` : '';
  const a = m.applied;
  if (a) {
    const stone = a.kind === 'prayer_answered' || a.kind === 'win';
    extra += `<div class="filed"><span>${stone ? 'This became a stone.' : "It's in Praying."}</span>${stone ? `<button type="button" class="quiet" data-see="${esc(a.winId || a.prayerId)}">See it</button>` : ''}<button type="button" class="quiet" data-undo="${esc(v.id)}">Undo</button></div>`;
  } else if (m.detect && m.detect.type === 'prayer_request') extra += `<button type="button" class="btn after" data-addprayer="${esc(v.id)}">Keep praying for this</button>`;
  return `<div class="vr">${pebble(v.id)}<div>${verses}</div></div>${extra}`;
}

function entryHtml(m, verse) {
  return `<article class="entry" id="m-${esc(m.id)}"><div class="said">
    ${m.photo_id ? photoTag(m.photo_id) : ''}${m.text ? `<p class="words">${esc(m.text)}</p>` : ''}<div class="when"><button type="button" class="ib dots" data-menu="${esc(m.id)}" aria-label="Entry options">${icon('dots')}</button><span>${esc(timeLabel(m.timestamp))}</span></div></div>${verse ? verseHtml(verse, m.id) : ''}</article>`;
}
function unsentHtml(it) {
  let note = '', row = '<p class="when" role="status">Sending…</p>';
  if (it.state === 'failed') {
    row = `<div class="when"><span>${esc(timeLabel(it.at))}</span></div>`;
    const kept = it.kept !== false || DEMO;
    const text = it.code === 'network' || it.code === 'timeout'
      ? (kept ? "Not sent yet. It's kept on this device and will go when you're back online." : "Not sent yet, and it couldn't be kept on this device. Copy it before you leave.")
      : `Not sent (${it.error}).${kept ? '' : " It couldn't be kept on this device. Copy it before you leave."}`;
    note = `<div class="notice"><p>${esc(text)}</p><div class="actions"><button type="button" class="btn" data-send="${esc(it.clientId)}">Send now</button><button type="button" class="btn" data-unsend="${esc(it.clientId)}">Edit</button></div></div>`;
  }
  return `<article class="entry unsent" id="m-${esc(it.clientId)}"><div class="said">
    ${it.photo ? `<button type="button" class="photo" data-view-photo aria-label="Open photo"><img src="${esc(it.photo)}" alt="Photo"></button>` : ''}${it.text ? `<p class="words">${esc(it.text)}</p>` : ''}${row}</div>${note}</article>`;
}

/* ---------- rendering ---------- */
const nearBottom = () => scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 140;
export const scrollBottom = () => { scroller.scrollTop = scroller.scrollHeight; };
let shownDay = '', cacheTimer;

export function render(mode = 'keep', focusId = null) {
  if (!S.started) return;
  const wasNear = nearBottom(), oldH = scroller.scrollHeight, oldTop = scroller.scrollTop;
  shownDay = todayTitle(); $('#today').textContent = shownDay;
  const byReply = new Map(), mine = new Set();
  S.msgs.forEach((m) => { if (m.role === 'me') mine.add(m.id); else if (m.meta && m.meta.reply_to) byReply.set(m.meta.reply_to, m); });
  const unsent = new Map(S.outbox.map((x) => [x.clientId, x]));
  let html = S.hasOlder ? `<p class="older">${S.synced ? 'Loading earlier entries…' : 'Earlier entries show when your journal is reached.'}</p>` : '';
  for (const m of S.msgs) {
    if (m.role === 'me') {
      const u = unsent.get(m.id);
      if (u) { html += unsentHtml(u); unsent.delete(m.id); } else html += entryHtml(m, byReply.get(m.id));
    } else if (!(m.meta && mine.has(m.meta.reply_to))) html += `<article class="entry" id="m-${esc(m.id)}">${verseHtml(m, m.meta && m.meta.reply_to)}</article>`;
  }
  if (!S.hasNewer) unsent.forEach((it) => { html += unsentHtml(it); });
  if (!html) {
    if (S.loading) html = '<p class="empty" role="status">Opening your journal…</p>';
    else if (S.syncError && !S.msgs.length) html = `<div class="notice"><p>Couldn't load your entries (${esc(S.syncError)}).</p><button type="button" class="btn" data-reload>Try again</button></div>`;
    else html = '<p class="empty">Nothing here yet. Tell Him anything.</p>';
  }
  listEl.innerHTML = html;
  const bar = $('#talk-notice'), showBar = !!S.syncError && S.msgs.length + S.outbox.length > 0;
  bar.hidden = !showBar;
  if (showBar) bar.innerHTML = `<p>Showing what was saved on this device. Couldn't reach your journal (${esc(S.syncError)}).</p><button type="button" class="btn" data-reload>Try again</button>`;
  $('#to-latest').hidden = !S.hasNewer;
  if (mode === 'bottom' || (mode === 'keep' && wasNear && !S.hasNewer)) scrollBottom();
  else if (mode === 'prepend') scroller.scrollTop = oldTop + (scroller.scrollHeight - oldH);
  else if (mode === 'focus' && focusId) {
    const el = document.getElementById('m-' + focusId);
    if (el) { el.scrollIntoView({ block: 'center' }); el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 1800); }
  } else scroller.scrollTop = oldTop;
  hydrate(listEl);
  cacheTalk();
}
export const newDay = () => shownDay !== todayTitle();

// The last 50 messages are kept for an offline start, only where the key needs Face ID.
function cacheTalk() {
  clearTimeout(cacheTimer);
  if (DEMO || !S.synced || S.hasNewer || localStorage.getItem('abba.mode') !== 'prf') return;
  cacheTimer = setTimeout(() => { if (S.started) store.put('talk', { messages: S.msgs.slice(-50), hasOlder: S.hasOlder || S.msgs.length > 50 }).catch(() => {}); }, 300);
}

/* ---------- loading ---------- */
let viewSeq = 0, sentSince = [], loadingOlder = false, loadingNewer = false;
export async function sync(mode = 'keep') {
  const seq = ++viewSeq, session = S.session;
  sentSince = [];
  S.loading = true; if (!S.msgs.length) render(mode);
  try {
    const r = await api('getMessages', { limit: 50 });
    if (seq !== viewSeq || session !== S.session || !S.started) return false;
    S.msgs = r.messages; merge(sentSince);
    S.hasOlder = r.hasOlder; S.hasNewer = r.hasNewer; S.synced = true; S.syncError = ''; S.loading = false;
    render(mode);
    return true;
  } catch (e) {
    if (seq !== viewSeq || session !== S.session || !S.started) return false;
    S.loading = false;
    if (e.code === 'auth') { fail('load', e); return false; }
    S.syncError = e.message; render('keep');
    return false;
  }
}
async function loadOlder() {
  if (loadingOlder || !S.synced || !S.hasOlder || !S.msgs.length) return;
  loadingOlder = true;
  const seq = viewSeq;
  try {
    const r = await api('getMessages', { before: S.msgs[0].id, limit: 50 });
    if (seq === viewSeq && S.started) { merge(r.messages, true); S.hasOlder = r.hasOlder; render('prepend'); }
    loadingOlder = false;
  } catch (e) { fail('load earlier entries', e); setTimeout(() => { loadingOlder = false; }, 4000); }
}
async function loadNewer() {
  if (loadingNewer || !S.hasNewer || !S.msgs.length) return;
  loadingNewer = true;
  const seq = viewSeq;
  try {
    const r = await api('getMessages', { after: S.msgs[S.msgs.length - 1].id, limit: 50 });
    if (seq === viewSeq && S.started) { merge(r.messages); S.hasNewer = r.hasNewer; render('keep'); }
  } catch (e) { fail('load newer entries', e); }
  loadingNewer = false;
}
export async function jumpTo(params) {
  const seq = ++viewSeq;
  try {
    const r = await api('getMessages', { ...params, limit: 50 });
    if (seq !== viewSeq || !S.started) return;
    S.msgs = r.messages; S.hasOlder = r.hasOlder; S.hasNewer = r.hasNewer; S.synced = true; S.loading = false; S.syncError = '';
    render('focus', r.focusId);
  } catch (e) { fail('open that entry', e); }
}
scroller.addEventListener('scroll', () => {
  if (scroller.scrollTop < 140) loadOlder();
  if (S.hasNewer && scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 240) loadNewer();
}, { passive: true });

/* ---------- draft and outbox on this device ---------- */
let restored = false, restoring = null, stash = null, draftTimer;
const status = $('#draft-status');
function say(ok) {
  status.textContent = DEMO || ok === null ? '' : ok ? 'Kept on this device as you type' : "Couldn't keep this draft on the device. Copy it before you leave.";
  status.classList.toggle('bad', ok === false);
}
function currentDraft() {
  if (!input.value.trim() && !S.photo) { S.draftId = null; return null; }
  if (!S.draftId) S.draftId = newId();
  return { text: input.value, photo: S.photo, clientId: S.draftId };
}
function putBack(d) {
  if (!d) return;
  const have = input.value;
  input.value = d.text && have && d.text !== have ? `${d.text}\n\n${have}` : d.text || have;
  S.photo = S.photo || d.photo || null;
  S.draftId = d.clientId || S.draftId;
}
export function restore() {
  if (restored) return Promise.resolve(true);
  if (DEMO) { restored = true; return Promise.resolve(true); }
  if (!restoring) {
    const session = S.session;
    restoring = (async () => {
      let draft = null, outbox = null, ok = true;
      try { [draft, outbox] = await Promise.all([store.get('draft'), store.get('outbox')]); }
      catch { ok = false; }
      if (session !== S.session || !S.started) return false;
      if (stash) { draft = stash.draft || draft; outbox = [...stash.outbox, ...(outbox || [])]; }
      const have = new Set(S.outbox.map((x) => x.clientId));
      const back = [];
      (outbox || []).forEach((x) => { if (!have.has(x.clientId)) { have.add(x.clientId); back.push({ ...x, state: 'queued', kept: true }); } });
      S.outbox = [...back, ...S.outbox];
      // a draft that already made it into the outbox is not restored twice
      if (draft && S.outbox.some((x) => x.clientId === draft.clientId && x.text === (draft.text || '').trim() && x.photo === draft.photo)) draft = null;
      putBack(draft); composerChanged();
      if (ok) { restored = true; stash = null; }
      restoring = null;
      return ok;
    })();
  }
  return restoring;
}
export async function saveDraft() {
  clearTimeout(draftTimer);
  if (DEMO || !S.started) return true;
  if (!restored && !(await restore())) { if (input.value || S.photo) say(false); return false; }
  if (!S.started) return false;
  const d = currentDraft();
  try { await store.put('draft', d); say(d ? true : null); return true; }
  catch { if (S.started && d) say(false); return false; }
}
async function saveOutbox() {
  if (DEMO || !S.started) return true;
  if (!restored && !(await restore())) return false;
  if (!S.started) return false;
  const list = S.outbox.map(({ clientId, text, photo, at }) => ({ clientId, text, photo, at }));
  try { await store.put('outbox', list.length ? list : null); return true; }
  catch { return false; }
}
export const hasUnsentInMemory = () => !!(stash && (stash.draft || stash.outbox.length));

// Called while locking: write what is there, then forget it here.
export function lockTalk() {
  const snapshot = { draft: currentDraft(), outbox: S.outbox.slice() };
  clearTimeout(draftTimer); clearTimeout(cacheTimer);
  const both = restored ? Promise.all([saveDraft(), saveOutbox()]) : Promise.resolve([false, false]);
  if (snapshot.draft || snapshot.outbox.length) stash = snapshot;
  both.then(([a, b]) => { if (a && b) stash = null; });
  restored = false; restoring = null; viewSeq++; loadingOlder = loadingNewer = false;
  S.msgs = []; S.outbox = []; S.photo = null; S.draftId = null; S.synced = false; S.loading = false; S.syncError = ''; S.hasOlder = S.hasNewer = false;
  input.value = ''; listEl.innerHTML = ''; say(null); composerChanged(); leaveWriting();
}
export function forgetUnsent() { stash = null; }

/* ---------- sending ---------- */
let pumping = -1;
export async function pump() {
  const session = S.session;
  if (pumping === session) return;
  pumping = session;
  let it;
  while (S.started && S.session === session && (it = S.outbox.find((x) => x.state === 'queued'))) await dispatch(it);
  if (pumping === session) pumping = -1;
}
async function dispatch(it) {
  it.state = 'sending'; render('keep');
  try {
    const r = await api('sendMessage', { text: it.text, photo: it.photo, clientId: it.clientId });
    if (!S.started) return; // locked meanwhile: it stays in the outbox, and the same id makes the retry safe
    S.outbox = S.outbox.filter((x) => x.clientId !== it.clientId);
    merge([r.message, r.verse]); sentSince.push(r.message, r.verse);
    // An older server script keeps the first text for an id. Send the newer words as their own entry.
    if ((r.message.text || '') !== it.text.trim() || (it.photo && !r.message.photo_id)) S.outbox.push({ ...it, clientId: newId(), state: 'queued' });
    await saveOutbox(); saveDraft();
    render('keep');
    if (r.verse && r.verse.meta && r.verse.meta.applied) loadLists();
  } catch (e) {
    if (e.code === 'auth') { it.state = 'failed'; fail('send', e); return; }
    if (!S.started) return;
    const now = S.outbox.find((x) => x.clientId === it.clientId); if (!now) return;
    Object.assign(now, { state: 'failed', error: e.message, code: e.code });
    now.kept = await saveOutbox();
    render('keep');
  }
}
export function retryAll() {
  S.outbox.forEach((x) => { if (x.state === 'failed') x.state = 'queued'; });
  pump();
}

async function send() {
  const text = input.value.trim(), photo = S.photo;
  if (!text && !photo) return;
  const clientId = S.draftId || newId();
  const it = { clientId, text, photo, at: new Date().toISOString(), state: 'queued' };
  S.outbox = [...S.outbox.filter((x) => x.clientId !== clientId), it];
  clearTimeout(draftTimer);
  input.value = ''; S.photo = null; S.draftId = null; composerChanged(); say(null); leaveWriting();
  if (S.hasNewer) { S.msgs = []; S.hasOlder = S.hasNewer = false; sync('bottom'); }
  render('bottom');
  it.kept = await saveOutbox();       // in the outbox on disk first,
  if (it.kept) await saveDraft();     // only then is the draft cleared
  pump();
}
async function unsend(id) {
  const it = S.outbox.find((x) => x.clientId === id); if (!it || it.state === 'sending') return;
  if (it.photo && S.photo) { toast('The box already has a photo. Send or remove that one first.', true); return; }
  const have = input.value;
  input.value = have.trim() ? `${it.text}${it.text ? '\n\n' : ''}${have}` : it.text;
  S.photo = S.photo || it.photo; S.draftId = it.clientId;
  S.outbox = S.outbox.filter((x) => x !== it);
  composerChanged(); render('keep'); input.focus();
  if (isPhone()) enterWriting();
  if (await saveDraft()) await saveOutbox();
}

/* ---------- composer ---------- */
const enterWriting = () => { if (isPhone()) app.classList.add('writing'); };
function leaveWriting() {
  app.classList.remove('writing'); input.blur(); input.scrollTop = 0;
  composerChanged();
}
export function composerChanged() {
  const has = !!(input.value.trim() || S.photo);
  composer.classList.toggle('has', has);
  $('#btn-send').disabled = !has;
  $('#preview').hidden = !S.photo;
  if (S.photo) $('#preview img').src = S.photo; else $('#preview img').removeAttribute('src');
  input.style.height = '';
  if (!isPhone() && input.value) input.style.height = Math.min(input.scrollHeight, Math.round((parseFloat(document.documentElement.style.getPropertyValue('--app-h')) || innerHeight) * 0.4)) + 'px';
}
input.addEventListener('focus', enterWriting);
input.addEventListener('click', enterWriting);
input.addEventListener('input', () => {
  const was = nearBottom();
  composerChanged();
  if (!input.value && !S.photo) say(null);
  clearTimeout(draftTimer); draftTimer = setTimeout(saveDraft, 250);
  if (was && !isPhone()) scrollBottom();
});
input.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); send(); }
  else if (e.key === 'Escape') leaveWriting();
});
// keep the keyboard up while pressing Send or the photo button, so they do not move under the finger
['#btn-send', '#btn-photo'].forEach((s) => $(s).addEventListener('mousedown', (e) => e.preventDefault()));
$('#w-close').addEventListener('click', () => { saveDraft(); leaveWriting(); });
composer.addEventListener('submit', (e) => { e.preventDefault(); send(); });
$('#btn-photo').addEventListener('click', () => $('#file').click());
$('#file').addEventListener('change', async (e) => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try { S.photo = await compress(f); composerChanged(); enterWriting(); await saveDraft(); }
  catch (err) { toast(`Couldn't use that photo (${err.message}).`, true); }
});
$('#photo-remove').addEventListener('click', () => { S.photo = null; composerChanged(); saveDraft(); });

/* ---------- entry actions ---------- */
function entryMenu(id) {
  const m = S.msgs.find((x) => x.id === id); if (!m) return;
  const sh = openSheet({ label: 'Entry options', body: `<div id="menu" class="menu">
    <button type="button" data-a="edit">Edit</button><button type="button" data-a="copy">Copy</button><button type="button" data-a="del" class="danger">Delete</button></div>` });
  sh.addEventListener('click', async (e) => {
    const a = e.target.closest('[data-a]')?.dataset.a; if (!a) return;
    if (a === 'edit') editEntry(m);
    else if (a === 'copy') {
      try { await navigator.clipboard.writeText(m.text); closeSheet(); toast('Copied.'); }
      catch { closeSheet(); toast("Couldn't copy it on this device.", true); }
    } else {
      $('#menu', sh).innerHTML = `<p>Delete this entry and its verse? Anything it added to Praying or Remember stays.</p>
        <div class="actions"><button type="button" class="btn danger" id="d-yes">Delete</button></div><p class="err" id="ferr" role="alert"></p>`;
      $('#d-yes', sh).onclick = async (ev) => {
        ev.stopPropagation(); ev.target.disabled = true;
        try {
          await api('deleteMessage', { id });
          S.msgs = S.msgs.filter((x) => x.id !== id && !(x.meta && x.meta.reply_to === id));
          closeSheet(); render('keep'); loadLists(); toast('Deleted.');
        } catch (err) { ev.target.disabled = false; if (err.code === 'auth') return fail('delete it', err); $('#ferr', sh).textContent = problem('delete it', err); }
      };
    }
  });
}
function editEntry(m) {
  const sh = openSheet({ label: 'Edit entry', cls: 'tall', body: `<h2>Edit entry</h2>
    <label class="sr" for="e-text">Your words</label><textarea class="field big" id="e-text">${esc(m.text)}</textarea>
    <div class="actions"><button type="button" class="btn primary" id="e-save">Save</button></div><p class="err" id="ferr" role="alert"></p>` });
  const t = $('#e-text', sh); t.focus();
  $('#e-save', sh).onclick = async (ev) => {
    const text = t.value.trim(), er = $('#ferr', sh); er.textContent = '';
    if (!text && !m.photo_id) { er.textContent = 'Write something first, or delete the entry instead.'; return; }
    ev.target.disabled = true;
    try { const r = await api('editMessage', { id: m.id, text }); merge([r.message]); closeSheet(); render('keep'); }
    catch (e) { ev.target.disabled = false; if (e.code === 'auth') return fail('save the change', e); er.textContent = problem('save the change', e); }
  };
}

async function onClick(e) {
  const b = e.target.closest('button'); if (!b) return;
  const d = b.dataset;
  if ('reload' in d) { S.syncError = ''; retryAll(); loadLists(); return sync(); }
  if (d.menu) return entryMenu(d.menu);
  if (d.send) { const it = S.outbox.find((x) => x.clientId === d.send); if (it) { it.state = 'queued'; render('keep'); pump(); } return; }
  if (d.unsend) return unsend(d.unsend);
  if (d.see) return seeStone(d.see);
  if (d.retry) {
    S.retrying.add(d.retry); render('keep');
    try { const r = await api('retryVerse', { messageId: d.retry }); merge([r.verse]); if (r.verse.meta && r.verse.meta.applied) loadLists(); }
    catch (err) { fail('get a verse', err); }
    S.retrying.delete(d.retry); render('keep');
    return;
  }
  const id = d.recheck || d.undo || d.addprayer; if (!id) return;
  const v = S.msgs.find((x) => x.id === id); if (!v) return;
  b.disabled = true;
  try {
    if (d.recheck) {
      const r = await api('recheckVerse', { verseId: id }); merge([r.verse]);
      if (versesOf(r.verse).some((x) => x.checked === false || !x.text)) toast("Still couldn't check the exact words. Try again later.");
    } else if (d.undo) { v.meta = (await api('undo', { verseId: id })).meta; toast('Undone.'); loadLists(); }
    else { v.meta = (await api('addPrayerFromSuggestion', { verseId: id, title: v.meta.detect.title })).meta; loadLists(); }
    render('keep');
  } catch (err) { b.disabled = false; fail(d.recheck ? 'check the words' : d.undo ? 'undo that' : 'add that prayer', err); }
}
listEl.addEventListener('click', onClick);
$('#talk-notice').addEventListener('click', onClick);
$('#to-latest').addEventListener('click', () => { S.msgs = []; S.hasOlder = S.hasNewer = false; sync('bottom'); });

export async function sourceEntry(id) {
  if (!id) return null;
  return S.msgs.find((x) => x.id === id) || api('getMessage', { id });
}
export const fullWhen = (iso) => { const d = new Date(iso); return `${WEEKDAYS[d.getDay()]}, ${longDate(d)}, ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
