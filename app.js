// Boot, lock and setup, the three views, coming back to the app.
import { $, $$, S, api, DEMO, esc, ymd, fail, toast, hooks, dropPhotos } from './core.js';
import { configure } from './api.js';
import * as auth from './auth.js';
import * as store from './store.js';
import { sync, render, restore, saveDraft, lockTalk, pump, retryAll, composerChanged, scrollBottom, newDay, hasUnsentInMemory, forgetUnsent } from './talk.js';
import { loadLists, renderLists, renderRemember, lockLists } from './remember.js';
import { openSheet, parkSheet, unparkSheet, forgetSheet } from './sheets.js';
import { openSearch, openDevices } from './more.js';
import { openReminders, syncReminders, forgetReminders } from './reminders.js';

const app = $('#app'), gate = $('#gate');

/* ---------- views ---------- */
export function setView(v) {
  S.view = v; app.dataset.view = v;
  if (v !== 'talk') { S.panel = v; app.dataset.panel = v; }
  $$('[data-go]').forEach((b) => {
    const on = b.dataset.go === (b.closest('#side-tabs') ? S.panel : S.view);
    if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
  if (v === 'remember') renderRemember();
}
app.addEventListener('click', (e) => {
  const go = e.target.closest('[data-go]');
  if (go) { setView(go.dataset.go); if (go.dataset.go === 'talk') scrollBottom(); return; }
  if (e.target.closest('[data-search]')) return openSearch();
  if (e.target.closest('[data-reminders]')) return openReminders();
  if (e.target.closest('[data-devices]')) openDevices(() => lock());
});
// photos open full screen, from Talk and from a stone
document.addEventListener('click', (e) => {
  const img = e.target.closest('[data-view-photo]')?.querySelector('img');
  if (img && img.src) openSheet({ label: 'Photo', cls: 'viewer', body: `<img src="${esc(img.src)}" alt="Photo">` });
});

/* ---------- on this day ---------- */
async function loadOtd() {
  const session = S.session;
  try {
    const r = await api('onThisDay', { date: ymd(new Date()) });
    if (session !== S.session || !S.started) return;
    S.otd = r.entries || []; renderRemember();
  } catch { /* a memory, not worth an error */ }
}

/* ---------- one-time repair of old verses ---------- */
let repairing = false;
async function repair() {
  if (repairing || S.oldServer || localStorage.getItem('abba.repaired')) return;
  repairing = true;
  let fixed = 0;
  try {
    for (let i = 0; i < 10 && S.started; i++) {
      const r = await api('repairVerses', {});
      fixed += r.fixed;
      if (r.remaining === 0) { localStorage.setItem('abba.repaired', '1'); break; }
      if (!r.fixed) break;
    }
  } catch { /* try again next time */ }
  if (fixed && S.started) {
    if (!S.hasNewer) await sync('keep');
    toast(`Corrected ${fixed} ${fixed === 1 ? 'verse' : 'verses'} to the exact Bible text.`);
  }
  repairing = false;
}

/* ---------- lock, setup, start ---------- */
let hiddenAt = 0;
function lock(message = '') {
  if (!S.started) return;
  lockTalk(); lockLists(); parkSheet();
  S.started = false; S.session++;
  auth.lockNow(); store.close(); dropPhotos(); app.hidden = true;
  $('#toast').hidden = true;
  showLock(message);
}
hooks.lock = lock;

const gateStone = '<div class="gate-stone" aria-hidden="true"></div><h1>Abba</h1>';
function showLock(message = '') {
  gate.hidden = false; app.hidden = true;
  gate.innerHTML = `${gateStone}<button type="button" class="btn primary large" id="unlock">Unlock with Face ID</button><p class="err" id="gerr" role="alert">${esc(message)}</p><button type="button" class="quiet" id="reset">Set up this device again</button>`;
  $('#unlock').onclick = async () => {
    const b = $('#unlock'); b.disabled = true; $('#gerr').textContent = '';
    try { const token = await auth.unlock(); gate.hidden = true; await start(token); }
    catch (e) { $('#gerr').textContent = e.message; b.disabled = false; }
  };
  $('#reset').onclick = async () => {
    let unsent = hasUnsentInMemory();
    try { unsent = unsent || (await store.has('draft')) || (await store.has('outbox')); } catch { /* no storage, nothing kept */ }
    const lost = unsent ? ' Writing on this device that has not been sent yet will be lost.' : '';
    if (!confirm(`Remove Abba from this device and set it up again? Your entries stay safe in your sheet.${lost}`)) return;
    auth.resetDevice(); forgetReminders(); forgetUnsent(); forgetSheet();
    store.clear().catch(() => {});
    showSetup();
  };
}
function showSetup(message = '') {
  gate.hidden = false; app.hidden = true;
  gate.innerHTML = `${gateStone}<p class="meta">Set up this device</p>
    <form id="setup"><label for="s-code">Setup code</label><input class="field" id="s-code" type="password" autocomplete="off" placeholder="From your Script Properties">
    <p class="meta">You will be asked to set up Face ID next.</p>
    <button class="btn primary large" id="s-go" type="submit">Set up with Face ID</button>
    <div id="adv"><label for="s-url">Server URL</label><input class="field" id="s-url" inputmode="url" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="https://script.google.com/macros/s/…/exec" value="${esc(auth.getOverride())}"><p class="meta">Leave empty to use the built-in server.</p></div></form>
    <p class="err" id="gerr" role="alert">${esc(message)}</p><button class="quiet" id="adv-t" type="button">Advanced</button>`;
  $('#adv').hidden = !auth.getOverride();
  $('#adv-t').onclick = () => { $('#adv').hidden = !$('#adv').hidden; };
  $('#setup').onsubmit = async (e) => {
    e.preventDefault();
    const ov = $('#s-url').value.trim(), code = $('#s-code').value.trim(); const er = $('#gerr'); er.textContent = '';
    if (ov && !/^https:\/\/script\.google\.com\/.+\/exec$/.test(ov)) { er.textContent = 'That does not look like an Apps Script web app URL. It should start with https://script.google.com/ and end with /exec.'; return; }
    if (!code) { er.textContent = 'Enter your setup code.'; return; }
    auth.setOverride(ov);
    const b = $('#s-go'); b.disabled = true; b.textContent = 'Setting up…';
    try {
      await auth.enroll(auth.getUrl(), code);
      gate.hidden = true;
      await start(auth.getToken());
    } catch (err) { er.textContent = err.message; b.disabled = false; b.textContent = 'Set up with Face ID'; }
  };
}

async function start(token) {
  if (!DEMO) configure(auth.getUrl(), auth.getToken);
  S.session++; const session = S.session;
  S.started = true; S.loading = true; app.hidden = false;
  setView('talk'); composerChanged(); unparkSheet();
  render('bottom'); renderLists();
  if (!DEMO) {
    try { await store.open(token); } catch { /* the draft status will say so */ }
    await restore();
    if (localStorage.getItem('abba.mode') === 'prf') {
      try {
        const [talk, lists] = await Promise.all([store.get('talk'), store.get('lists')]);
        if (session !== S.session) return;
        if (talk) { S.msgs = talk.messages; S.hasOlder = talk.hasOlder; }
        if (lists) { S.prayers = lists.prayers; S.wins = lists.wins; S.listsReady = true; renderLists(); }
      } catch { /* no cache */ }
    }
  }
  if (session !== S.session) return;
  render('bottom'); pump(); loadOtd(); syncReminders();
  const [talkOk, listsOk] = await Promise.all([sync('bottom'), loadLists()]);
  if (talkOk && listsOk && session === S.session) repair();
}

/* ---------- coming back ---------- */
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    hiddenAt = Date.now();
    if (!DEMO) { if (S.started) saveDraft(); document.body.classList.add('veil'); }
    return;
  }
  document.body.classList.remove('veil');
  if (!DEMO && S.started && hiddenAt && Date.now() - hiddenAt > 5 * 60 * 1000) lock();
  else if (S.started && newDay()) { render('keep'); renderLists(); loadOtd(); }
  hiddenAt = 0;
});
window.addEventListener('pagehide', () => { if (S.started) saveDraft(); });
window.addEventListener('pageshow', (e) => { if (e.persisted && !DEMO && S.started) lock(); });
window.addEventListener('online', () => {
  if (!S.started) return;
  retryAll();
  if (S.syncError || !S.synced) sync('keep');
  if (S.listsError) loadLists();
});

// a tapped reminder opens Talk (when locked, unlocking lands there anyway)
navigator.serviceWorker?.addEventListener('message', (e) => { if (e.data?.open === 'talk' && S.started) { setView('talk'); scrollBottom(); } });

/* keyboard and viewport (iOS) */
const fit = () => {
  const vv = window.visualViewport, h = vv ? vv.height : innerHeight;
  document.documentElement.style.setProperty('--app-h', h + 'px');
  app.classList.toggle('kb', h < innerHeight - 140);
  if (document.activeElement === $('#input')) window.scrollTo(0, 0);
};
window.visualViewport?.addEventListener('resize', fit);
window.visualViewport?.addEventListener('scroll', fit);
window.addEventListener('resize', () => { fit(); composerChanged(); });
fit();

// started after every module has loaded (they import setView from here)
queueMicrotask(async () => {
  if (DEMO) return start(null);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  if (!auth.isConfigured()) showSetup(); else showLock();
});
