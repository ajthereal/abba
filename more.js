// Search (with jump to a date) and the Devices sheet.
import { $, S, api, DEMO, esc, ymd, longDate, fail, problem } from './core.js';
import { openSheet, closeSheet } from './sheets.js';
import { jumpTo, fullWhen } from './talk.js';
import { setView } from './app.js';

function highlight(text, q) {
  const i = text.toLowerCase().indexOf(q.toLowerCase()); let t = text;
  if (i > 80) t = '…' + text.slice(i - 40);
  const j = t.toLowerCase().indexOf(q.toLowerCase());
  if (j < 0) return esc(t);
  return esc(t.slice(0, j)) + '<mark>' + esc(t.slice(j, j + q.length)) + '</mark>' + esc(t.slice(j + q.length));
}

export function openSearch() {
  const sh = openSheet({ label: 'Search', cls: 'tall', body: `
    <input class="field" id="q" type="search" data-nodirty placeholder="Search everything you have said" aria-label="Search">
    <div class="jump"><label for="q-date">Jump to a date</label><input class="field" type="date" id="q-date" data-nodirty max="${ymd(new Date())}"><button type="button" class="btn" id="q-go">Go</button></div>
    <div id="q-res" aria-live="polite"></div>` });
  const q = $('#q', sh), res = $('#q-res', sh); q.focus();
  const go = (params) => { closeSheet(); setView('talk'); jumpTo(params); };
  $('#q-go', sh).onclick = () => { const d = $('#q-date', sh).value; if (!d) { res.innerHTML = '<p class="err">Pick a date first.</p>'; return; } go({ date: d }); };
  let timer, seq = 0;
  q.addEventListener('input', () => {
    clearTimeout(timer); const term = q.value.trim(); const my = ++seq;
    if (term.length < 2) { res.innerHTML = ''; return; }
    timer = setTimeout(async () => {
      res.innerHTML = '<p class="empty">Searching…</p>';
      try {
        const r = await api('search', { q: term }); if (my !== seq) return;
        res.innerHTML = r.results.length ? r.results.map((m) => `<button type="button" class="result" data-hit="${esc(m.id)}"><b>${fullWhen(m.timestamp)}${m.role === 'verse' ? ', verse' : ''}</b><span>${highlight(m.role === 'verse' ? `${m.verse_ref}  ${m.text}` : m.text, term)}</span></button>`).join('') : '<p class="empty">Nothing found for that.</p>';
      } catch (e) { if (my === seq) res.innerHTML = `<p class="err">${esc(problem('search', e))} Try again.</p>`; }
    }, 280);
  });
  res.addEventListener('click', (e) => { const h = e.target.closest('[data-hit]'); if (h) go({ around: h.dataset.hit }); });
}

export function openDevices(lockNow) {
  const sh = openSheet({ label: 'Devices', body: `<h2>Devices</h2><div id="dev" aria-live="polite"><p class="meta">Loading…</p></div>
    <div class="actions"><button type="button" class="btn" id="lock-now">Lock now</button></div><p class="err" id="ferr" role="alert"></p>` });
  const box = $('#dev', sh);
  const show = (list) => {
    box.innerHTML = list.map((d) => `<div class="device"><div><b>${esc(d.device || 'Device')}</b><span class="meta">${d.created ? `Added ${longDate(d.created)}` : ''}${d.current ? `${d.created ? '. ' : ''}This device` : ''}</span></div>${d.current ? '' : `<button type="button" class="btn danger" data-remove="${esc(d.id)}" aria-label="Remove ${esc(d.device)}">Remove</button>`}</div>`).join('') || '<p class="meta">No devices listed.</p>';
  };
  const oops = (what, e) => { if (e.code === 'auth') return fail(what, e); $('#ferr', sh).textContent = problem(what, e); };
  api('listDevices').then((r) => show(r.devices)).catch((e) => { box.innerHTML = ''; oops('list your devices', e); });
  box.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-remove]'); if (!b) return;
    if (!confirm('Remove this device? It will need the setup code to open your journal again.')) return;
    b.disabled = true; $('#ferr', sh).textContent = '';
    try { show((await api('removeDevice', { id: b.dataset.remove })).devices); }
    catch (err) { b.disabled = false; oops('remove it', err); }
  });
  $('#lock-now', sh).onclick = () => { if (DEMO) { $('#ferr', sh).textContent = 'The demo has no lock.'; return; } closeSheet(); lockNow(); };
}
