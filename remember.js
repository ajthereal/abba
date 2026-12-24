// Praying, Remember (the pile and the list), one opened stone, and the forms.
import { $, $$, S, api, DEMO, esc, icon, ymd, toDate, longDate, shortDate, daysBetween, plural, pebble, rand, blob, calm,
  fail, toast, problem, photoTag, hydrate, compress, NEEDS_UPDATE } from './core.js';
import * as store from './store.js';
import { pile } from './pile.js';
import { openSheet, closeSheet } from './sheets.js';
import { jumpTo, sourceEntry, fullWhen } from './talk.js';
import { setView } from './app.js';

const prayingBody = $('#praying-body'), rememberBody = $('#remember-body');

/* ---------- data ---------- */
let cacheTimer, listSeq = 0, changes = 0;
export function cacheLists() {
  clearTimeout(cacheTimer);
  if (DEMO || !S.listsSynced || localStorage.getItem('abba.mode') !== 'prf') return;
  cacheTimer = setTimeout(() => { if (S.started) store.put('lists', { prayers: S.prayers, wins: S.wins }).catch(() => {}); }, 300);
}
export async function loadLists() {
  const seq = ++listSeq, session = S.session, seen = changes;
  try {
    const r = await api('getLists');
    if (seq !== listSeq || session !== S.session || !S.started) return false;
    if (seen !== changes) return loadLists();
    S.prayers = r.prayers; S.wins = r.wins; S.listsReady = S.listsSynced = true; S.listsError = ''; S.oldServer = !r.v;
    renderLists(); cacheLists();
    return true;
  } catch (e) {
    if (seq !== listSeq || session !== S.session || !S.started) return false;
    if (e.code === 'auth') { fail('load', e); return false; }
    S.listsError = e.message; renderLists();
    return false;
  }
}
function upsert(list, row) {
  changes++;
  const i = list.findIndex((x) => x.id === row.id);
  if (i >= 0) list[i] = row; else list.push(row);
  renderLists(); cacheLists();
}
function remove(key, id) { changes++; S[key] = S[key].filter((x) => x.id !== id); renderLists(); cacheLists(); }

// Every stone: answered prayers and wins, oldest first.
function stones() {
  return [
    ...S.prayers.filter((p) => p.status === 'answered').map((p) => ({ id: p.id, kind: 'answered', title: p.title, date: p.answered_date || ymd(new Date(p.created)), p })),
    ...S.wins.map((w) => ({ id: w.id, kind: w.size === 'big' ? 'big' : 'small', title: w.title, date: w.date, w }))
  ].sort((a, b) => (a.date + a.id < b.date + b.id ? -1 : 1));
}
const tookText = (p) => { const n = daysBetween(p.created, p.answered_date || new Date()); return n ? plural(n, 'day') : 'the same day'; };
const metaText = (s) => (s.kind === 'answered' ? `Answered ${tookText(s.p) === 'the same day' ? '' : 'after '}${tookText(s.p)}, ${longDate(s.date)}` : `${s.kind === 'big' ? 'Big' : 'Small'} win, ${longDate(s.date)}`);

/* ---------- rendering ---------- */
export function renderLists() { if (!S.started) return; renderPraying(); renderRemember(); }
const waiting = () => (S.listsError && !S.listsReady
  ? `<div class="notice"><p>Couldn't load your lists (${esc(S.listsError)}).</p><button type="button" class="btn" data-lists>Try again</button></div>`
  : '<p class="empty" role="status">Opening your journal…</p>');
const stale = () => (S.listsError && S.listsReady
  ? `<div class="notice"><p>Showing what was saved on this device. Couldn't reach your journal (${esc(S.listsError)}).</p><button type="button" class="btn" data-lists>Try again</button></div>` : '');

function renderPraying() {
  const top = prayingBody.scrollTop;
  if (!S.listsReady) { prayingBody.innerHTML = waiting(); return; }
  const list = S.prayers.filter((x) => x.status === 'praying').sort((a, b) => (a.created < b.created ? -1 : 1));
  prayingBody.innerHTML = stale() + (list.length ? list.map((p) => {
    const n = daysBetween(p.created, new Date());
    return `<article class="prayer">${pebble(p.id, 'hollow')}<div><button type="button" class="p-open" data-prayer="${esc(p.id)}"><b>${esc(p.title)}</b>${p.detail ? `<span>${esc(p.detail)}</span>` : ''}</button>
      <div class="p-foot"><span>${n ? `${plural(n, 'day')}, since ${shortDate(p.created)}` : 'Since today'}</span><button type="button" class="btn" data-answer="${esc(p.id)}">Mark answered</button></div></div></article>`;
  }).join('') + '<p class="hint">When one is answered, it becomes a stone in Remember.</p>'
    : '<p class="empty">Nothing here yet. When something weighs on you, keep it here.</p>');
  prayingBody.scrollTop = top;
}

const CHIPS = [['answered', 'Answered'], ['big', 'Big'], ['small', 'Small']];
const stoneColor = { answered: '#59737F', big: '#D3BC93', small: '#93A283' };
function otdHtml() {
  const today = new Date();
  return S.otd.slice(0, 3).map((e) => {
    const d = toDate(e.date);
    const months = (today.getFullYear() - d.getFullYear()) * 12 + today.getMonth() - d.getMonth();
    const when = months >= 12 && months % 12 === 0 ? `${months === 12 ? 'A year' : `${months / 12} years`} ago today` : months === 1 ? 'A month ago' : months > 1 ? `${months} months ago` : `On ${longDate(e.date)}`;
    return `<button type="button" class="otd" data-otd="${esc(e.id)}"><span>${when}, you wrote</span><p>${esc(e.text || '(photo)')}</p></button>`;
  }).join('');
}
export function renderRemember() {
  const top = rememberBody.scrollTop;
  const notice = S.oldServer ? `<div class="notice"><p>${NEEDS_UPDATE}</p></div>` : '';
  const devices = '<div class="devices"><button type="button" class="quiet" data-devices>Devices</button></div>';
  if (!S.listsReady) { rememberBody.innerHTML = notice + waiting() + devices; return; }
  const all = stones();
  const years = [...new Set(all.map((s) => +s.date.slice(0, 4)))].sort((a, b) => b - a);
  const now = new Date().getFullYear();
  if (!years.includes(S.year)) S.year = years.includes(now) ? now : years[0] || now;
  const shown = years.length > 1 ? all.filter((s) => +s.date.slice(0, 4) === S.year) : all;
  let html = notice + stale();
  if (!all.length) html += '<p class="empty">No stones yet. When a prayer is answered or something good happens, it becomes a stone here.</p>' + otdHtml();
  else {
    if (years.length > 1) html += `<div class="chips" role="group" aria-label="Year">${years.map((y) => `<button type="button" class="chip" data-year="${y}" aria-pressed="${y === S.year}">${y}</button>`).join('')}</div>`;
    html += `<div id="pile" role="img" aria-label="${plural(shown.length, 'stone')}"></div>
      <p class="ebenezer">Sampai di sini TUHAN menolong kita. <a href="https://www.bible.com/bible/306/1SA.7.12.TB" target="_blank" rel="noopener">1 Samuel 7:12</a></p>
      <div class="chips" role="group" aria-label="Filter">${CHIPS.map(([k, label]) => `<button type="button" class="chip" data-filter="${k}" aria-pressed="${S.filter === k}"><i class="peb" style="background:${stoneColor[k]}"></i>${label} ${shown.filter((s) => s.kind === k).length}</button>`).join('')}</div>
      ${otdHtml()}
      <div class="stones">${shown.filter((s) => !S.filter || s.kind === S.filter).reverse().map((s) => `<button type="button" class="row" data-stone="${esc(s.id)}"><i class="peb" style="background:${stoneColor[s.kind]}"></i><span><b>${esc(s.title)}</b><span>${esc(metaText(s))}</span></span></button>`).join('')}</div>`;
  }
  rememberBody.innerHTML = html + devices;
  rememberBody.scrollTop = top;
  drawPile(shown);
}
let pileItems = [], pileWidth = 0;
function drawPile(items = pileItems) {
  pileItems = items;
  const box = $('#pile', rememberBody); if (!box) return;
  pileWidth = Math.min(484, rememberBody.clientWidth ? box.clientWidth : 0);
  if (!pileWidth) return; // hidden: drawn when it is shown
  const { stones: list, height } = pile(items, pileWidth);
  const drop = S.drop;
  box.style.height = height + 'px';
  box.innerHTML = `<div style="width:${pileWidth}px">${list.map((s) => `<i class="stone${s.id === drop && !calm() ? ' drop' : ''}${S.filter && s.kind !== S.filter ? ' faded' : ''}" data-stone="${esc(s.id)}" style="left:${s.x.toFixed(1)}px;bottom:${s.y.toFixed(1)}px;width:${s.w.toFixed(1)}px;height:${s.h.toFixed(1)}px;background:${s.color};border-radius:${s.radius};rotate:${s.rot}deg;box-shadow:inset 0 -${(s.h * 0.13).toFixed(1)}px 0 rgba(31,46,53,.12);--fall:${Math.round(height - s.y)}px"></i>`).join('')}</div>`;
  S.drop = '';
}
if (window.ResizeObserver) new ResizeObserver(() => { const box = $('#pile', rememberBody); if (box && box.clientWidth && Math.min(484, box.clientWidth) !== pileWidth) drawPile(); }).observe(rememberBody);

// Go to Remember and let one stone fall onto the pile.
export async function seeStone(id) {
  setView('remember');
  if (!stones().some((s) => s.id === id)) await loadLists();
  const s = stones().find((x) => x.id === id); if (!s) return;
  S.filter = ''; S.year = +s.date.slice(0, 4); S.drop = id; pileWidth = 0;
  rememberBody.scrollTop = 0;
  renderRemember();
}

rememberBody.addEventListener('click', (e) => {
  const t = e.target.closest('[data-stone], [data-filter], [data-year], [data-otd], [data-lists]'); if (!t) return;
  const d = t.dataset;
  if (d.stone) openStone(d.stone);
  else if (d.filter) { S.filter = S.filter === d.filter ? '' : d.filter; renderRemember(); $(`[data-filter="${d.filter}"]`, rememberBody)?.focus(); }
  else if (d.year) { S.year = +d.year; renderRemember(); }
  else if (d.otd) { setView('talk'); jumpTo({ around: d.otd }); }
  else loadLists();
});
prayingBody.addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.prayer) openPrayer(b.dataset.prayer);
  else if (b.dataset.answer) answerForm(b.dataset.answer);
  else if ('lists' in b.dataset) loadLists();
});
$('#add-prayer').addEventListener('click', () => prayerForm());
$('#add-win').addEventListener('click', () => winForm());

/* ---------- sheets ---------- */
async function act(sh, btn, what, fn) {
  const er = $('#ferr', sh); er.textContent = ''; btn.disabled = true;
  try { await fn(); }
  catch (e) { btn.disabled = false; if (e.code === 'auth') return fail(what, e); er.textContent = e.plain ? e.message : problem(what, e); }
}
const need = (msg) => Object.assign(new Error(msg), { plain: true });
function confirmDelete(sh, what, fn) {
  const box = $('#acts', sh);
  box.innerHTML = `<span>Delete this ${what}?</span><button type="button" class="btn danger" id="d-yes">Delete</button><button type="button" class="btn" id="d-no">Keep it</button>`;
  const before = sh.dataset.id;
  $('#d-no', sh).onclick = () => (what === 'prayer' && S.prayers.find((p) => p.id === before)?.status === 'praying' ? openPrayer : openStone)(before);
  $('#d-yes', sh).onclick = (e) => act(sh, e.currentTarget, 'delete it', fn);
  $('#d-no', sh).focus();
}
const deletePrayer = (id) => async () => { await api('deletePrayer', { id }); remove('prayers', id); closeSheet(); toast('Deleted.'); };

function openPrayer(id) {
  const p = S.prayers.find((x) => x.id === id); if (!p) return;
  const n = daysBetween(p.created, new Date());
  const sh = openSheet({ label: p.title, body: `<h2>${esc(p.title)}</h2><p class="meta">${n ? `${plural(n, 'day')}, since ${shortDate(p.created)}` : 'Since today'}</p>
    ${p.detail ? `<p class="said-text">${esc(p.detail)}</p>` : ''}<div id="src"></div>
    <div class="actions" id="acts"><button type="button" class="btn" id="a-edit">Edit</button><button type="button" class="btn danger" id="a-del">Delete</button></div><p class="err" id="ferr" role="alert"></p>` });
  sh.dataset.id = id;
  if (p.source_msg_id) sourceEntry(p.source_msg_id).then((m) => {
    const box = $('#src', sh); if (!box) return;
    box.innerHTML = `<blockquote><p>${esc(m.text || '(photo)')}</p><footer>${fullWhen(m.timestamp)}</footer></blockquote><button type="button" class="btn" id="a-jump">Show in Talk</button>`;
    $('#a-jump', sh).onclick = () => { closeSheet(); setView('talk'); jumpTo({ around: p.source_msg_id }); };
  }).catch((e) => { const box = $('#src', sh); if (box) box.innerHTML = `<p class="err">${esc(problem('load the entry it came from', e))}</p>`; });
  $('#a-edit', sh).onclick = () => prayerForm(p);
  $('#a-del', sh).onclick = () => confirmDelete(sh, 'prayer', deletePrayer(id));
}

function answerForm(id) {
  const p = S.prayers.find((x) => x.id === id); if (!p) return;
  const sh = openSheet({ label: 'Mark answered', body: `<h2>${esc(p.title)}</h2>
    <label for="note">How was it answered?</label><textarea class="field" id="note" placeholder="Write it down so you remember"></textarea>
    <div class="actions"><button type="button" class="btn primary" id="save-ans">Save as answered</button></div><p class="err" id="ferr" role="alert"></p>` });
  $('#note', sh).focus();
  $('#save-ans', sh).onclick = (e) => act(sh, e.currentTarget, 'save that', async () => {
    const r = await api('answerPrayer', { id, note: $('#note', sh).value.trim() });
    closeSheet(); upsert(S.prayers, r); seeStone(id);
  });
}

function prayerForm(p = null) {
  const sh = openSheet({ label: p ? 'Edit prayer' : 'New prayer', onClose: p ? () => (p.status === 'answered' ? openStone : openPrayer)(p.id) : null, body: `<h2>${p ? 'Edit prayer' : 'New prayer'}</h2>
    <label for="f-title">Title</label><input class="field" id="f-title" maxlength="120" value="${esc(p ? p.title : '')}" placeholder="What are you praying for?">
    <label for="f-detail">Details (optional)</label><textarea class="field" id="f-detail">${esc(p ? p.detail : '')}</textarea>
    <div class="actions"><button type="button" class="btn primary" id="f-save">Save</button></div><p class="err" id="ferr" role="alert"></p>` });
  $('#f-title', sh).focus();
  $('#f-save', sh).onclick = (e) => act(sh, e.currentTarget, 'save the prayer', async () => {
    const title = $('#f-title', sh).value.trim(); if (!title) throw need('Give it a title first.');
    const r = await api('savePrayer', { id: p ? p.id : undefined, title, detail: $('#f-detail', sh).value.trim() });
    closeSheet(); upsert(S.prayers, r);
  });
}

function winForm(w = null) {
  let size = w ? w.size : 'small', photo = null;
  const sh = openSheet({ label: w ? 'Edit win' : 'New win', onClose: w ? () => openStone(w.id) : null, body: `<h2>${w ? 'Edit win' : 'New win'}</h2>
    <div class="chips" role="group" aria-label="Size">${['big', 'small'].map((k) => `<button type="button" class="chip" data-size="${k}" aria-pressed="${size === k}">${k === 'big' ? 'Big' : 'Small'}</button>`).join('')}</div>
    <label for="f-title">Title</label><input class="field" id="f-title" maxlength="120" value="${esc(w ? w.title : '')}" placeholder="What happened?">
    <label for="f-note">Note (optional)</label><textarea class="field" id="f-note">${esc(w ? w.note : '')}</textarea>
    <label for="f-date">Date</label><input class="field" type="date" id="f-date" value="${esc(w ? w.date : ymd(new Date()))}">
    <div class="actions"><button type="button" class="btn" id="f-photo">${w && w.photo_id ? 'Replace photo' : 'Add photo'}</button><span id="f-pname" class="meta"></span></div><input type="file" accept="image/*" id="f-file" hidden>
    <div class="actions"><button type="button" class="btn primary" id="f-save">Save</button></div><p class="err" id="ferr" role="alert"></p>` });
  $$('[data-size]', sh).forEach((b) => { b.onclick = () => { size = b.dataset.size; sh.dataset.dirty = '1'; $$('[data-size]', sh).forEach((x) => x.setAttribute('aria-pressed', x === b)); }; });
  $('#f-title', sh).focus();
  $('#f-photo', sh).onclick = () => $('#f-file', sh).click();
  $('#f-file', sh).onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try { photo = await compress(f); sh.dataset.dirty = '1'; $('#f-pname', sh).textContent = 'Photo ready'; }
    catch (err) { $('#ferr', sh).textContent = `Couldn't use that photo (${err.message}).`; }
  };
  $('#f-save', sh).onclick = (e) => act(sh, e.currentTarget, 'save the win', async () => {
    const title = $('#f-title', sh).value.trim(); if (!title) throw need('Give it a title first.');
    const r = await api('saveWin', { id: w ? w.id : undefined, size, title, note: $('#f-note', sh).value.trim(), date: $('#f-date', sh).value, photo: photo || undefined });
    closeSheet(); upsert(S.wins, r); if (!w) seeStone(r.id);
  });
}

export function openStone(id) {
  const s = stones().find((x) => x.id === id); if (!s) return;
  const big = (a, b) => `<div class="big-stone ${s.kind}" style="border-radius:${blob(rand(s.id))}"><span>${a}</span><small>${b}</small></div>`;
  let body, sh;
  if (s.kind === 'answered') {
    const p = s.p, took = tookText(p);
    body = `${big(took === 'the same day' ? 'The same day' : took, 'from asking to answered')}<h2>${esc(p.title)}</h2>
      <section><h3>You asked on ${longDate(p.created)}</h3>${p.detail || p.source_msg_id ? `<p class="said-text" id="asked">${esc(p.detail)}</p>` : ''}</section>
      <section><h3>Answered on ${longDate(s.date)}</h3>${p.answer_note ? `<p class="said-text">${esc(p.answer_note)}</p>` : ''}</section>`;
  } else {
    const w = s.w;
    body = `${big(longDate(w.date), s.kind === 'big' ? 'Big win' : 'Small win')}<h2>${esc(w.title)}</h2>
      ${w.photo_id ? photoTag(w.photo_id) : ''}${w.note ? `<p class="said-text">${esc(w.note)}</p>` : ''}`;
  }
  const source = (s.p || s.w).source_msg_id;
  sh = openSheet({ label: s.title, cls: 'full', back: true, top: '<button type="button" class="quiet strong" id="a-edit">Edit</button>', body: `<div class="stone-body">${body}</div>
    <div class="actions foot" id="acts">${source ? '<button type="button" class="btn" id="a-jump">Open in Talk</button>' : ''}${s.p ? '<button type="button" class="btn" id="a-reopen">Still praying</button>' : ''}<button type="button" class="quiet danger push" id="a-del">Delete</button></div><p class="err" id="ferr" role="alert"></p>` });
  sh.dataset.id = id;
  if (s.p && !s.p.detail && source) sourceEntry(source).then((m) => { const a = $('#asked', sh); if (a && m.text) a.textContent = m.text; }).catch(() => {});
  $('#a-edit', sh).onclick = () => (s.p ? prayerForm(s.p) : winForm(s.w));
  if (source) $('#a-jump', sh).onclick = () => { closeSheet(); setView('talk'); jumpTo({ around: source }); };
  if (s.p) $('#a-reopen', sh).onclick = (e) => act(sh, e.currentTarget, 'move it back', async () => { const r = await api('reopenPrayer', { id }); closeSheet(); upsert(S.prayers, r); setView('praying'); });
  $('#a-del', sh).onclick = () => confirmDelete(sh, s.p ? 'prayer' : 'win', s.p ? deletePrayer(id) : async () => { await api('deleteWin', { id }); remove('wins', id); closeSheet(); toast('Deleted.'); });
}

export function lockLists() {
  clearTimeout(cacheTimer); listSeq++;
  S.prayers = []; S.wins = []; S.otd = []; S.listsReady = S.listsSynced = false; S.listsError = ''; S.filter = ''; S.year = 0; pileItems = []; pileWidth = 0;
  prayingBody.innerHTML = ''; rememberBody.innerHTML = '';
}
