// The Reminders sheet and this device's Web Push subscription. The server sends empty nudges; sw.js words them.
import { $, $$, api, DEMO, esc, timeLabel, toast, fail, problem, isUnknown, NEEDS_UPDATE } from './core.js';
import { openSheet } from './sheets.js';
import { b64u, deviceName } from './auth.js';

const FLAG = 'abba.push';
const SLOTS = { morning: 'Morning', noon: 'Noon', evening: 'Evening' };
const HOME = 'Open Abba from your Home Screen to turn on reminders.';
const BLOCKED = 'Notifications for Abba are off. Allow them in Settings, Notifications, Abba.';

const need = (msg) => Object.assign(new Error(msg), { plain: true });
const kind = () => { const k = deviceName().split(' ')[0]; return k === 'Browser' ? 'device' : k; };
const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

// Why reminders cannot be turned on here, or ''.
function blocker() {
  const ios = ['iPhone', 'iPad'].includes(kind());
  if (ios && !(navigator.standalone || matchMedia('(display-mode: standalone)').matches)) return HOME;
  if (!supported()) return 'This browser cannot show reminders.';
  return Notification.permission === 'denied' ? BLOCKED : '';
}
function worker() {
  return Promise.race([navigator.serviceWorker.ready, new Promise((_, rej) => setTimeout(() => rej(new Error('Abba is not ready yet, close it and open it again')), 8000))]);
}
const subscription = async () => (supported() ? (await worker()).pushManager.getSubscription() : null);
async function subscribe(publicKey) {
  try {
    const push = (await worker()).pushManager;
    let sub = await push.getSubscription();
    const key = sub?.options?.applicationServerKey;
    if (sub && !(key && b64u.enc(key) === publicKey)) { await sub.unsubscribe(); sub = null; }
    sub = sub || await push.subscribe({ userVisibleOnly: true, applicationServerKey: b64u.dec(publicKey) });
    return sub.endpoint;
  } catch (e) { throw need(`Couldn't turn on reminders on this ${kind()} (${e.message}).`); }
}
async function unsubscribe() {
  if (DEMO) return;
  try { await (await subscription())?.unsubscribe(); } catch { /* the server drops a dead address by itself */ }
}

// After unlock: tell the server this device's address again (it can change, and so can the device id).
export async function syncReminders() {
  if (DEMO || localStorage.getItem(FLAG) !== '1') return;
  try {
    const sub = await subscription();
    if (!sub || Notification.permission !== 'granted') {
      localStorage.removeItem(FLAG);
      toast('Reminders stopped on this device. Turn them on again under Remember.', true);
      return;
    }
    await api('savePush', { endpoint: sub.endpoint, device: deviceName() });
  } catch { /* try again at the next unlock */ }
}
export function forgetReminders() { localStorage.removeItem(FLAG); unsubscribe(); }

const lastText = (l) => {
  if (!l) return 'Nothing sent yet.';
  if (!l.sent) return `Last try, ${timeLabel(l.at)}, did not go through. ${l.error}`;
  return `Last sent: ${timeLabel(l.at)}.${l.error ? ` One device did not get it. ${l.error}` : ''}`;
};

export function openReminders() {
  const sh = openSheet({ label: 'Reminders', body: `<h2>Reminders</h2><p class="meta">Three quiet nudges a day to talk to Him.</p>
    <div id="rem" aria-live="polite"><p class="meta">Loading…</p></div><p class="err" id="ferr" role="alert"></p>` });
  const box = $('#rem', sh);
  let state, on = false;
  const oops = (what, e) => {
    if (e.code === 'auth') return fail(what, e);
    const er = $('#ferr', sh); er.textContent = e.plain ? e.message : isUnknown(e) ? NEEDS_UPDATE : problem(what, e);
    er.scrollIntoView({ block: 'nearest' });
  };
  const run = async (btn, what, fn) => {
    $('#ferr', sh).textContent = ''; btn.disabled = true;
    try { await fn(); } catch (e) { oops(what, e); }
    btn.disabled = false;
  };

  // Only these two parts change after loading, so typed times stay put.
  function showDevice() {
    const why = blocker();
    $('#r-device', sh).innerHTML = why ? `<p class="notice">${esc(why)}</p>`
      : on ? `<div class="rem-on"><b>On for this ${kind()}</b><button type="button" class="btn" id="r-off">Turn off</button></div>`
        : `<div class="actions"><button type="button" class="btn primary" id="r-turn-on">Turn on for this ${kind()}</button></div>`;
    $('#r-test', sh).innerHTML = on && !why ? '<button type="button" class="btn" id="r-send">Send a test</button>' : '';
    const off = $('#r-off', sh), turnOn = $('#r-turn-on', sh), send = $('#r-send', sh);
    if (off) off.onclick = () => run(off, 'turn reminders off', async () => {
      await api('removePush');
      await unsubscribe(); localStorage.removeItem(FLAG);
      on = false; showDevice();
    });
    if (turnOn) turnOn.onclick = () => {
      // iOS only asks when this runs straight from the tap, so nothing may be awaited before it.
      const asked = DEMO ? Promise.resolve('granted') : Notification.requestPermission();
      run(turnOn, 'turn reminders on', async () => {
        if (await asked !== 'granted') throw need(BLOCKED);
        if (!DEMO) {
          const endpoint = await subscribe(state.publicKey);
          try { await api('savePush', { endpoint, device: deviceName() }); }
          catch (e) { await unsubscribe(); throw e; }
          localStorage.setItem(FLAG, '1');
        } else await api('savePush', {});
        on = true; showDevice();
      });
    };
    if (send) send.onclick = () => run(send, 'send a test', async () => {
      await api('testPush');
      $('#r-last', sh).textContent = lastText({ at: new Date().toISOString(), sent: 1, error: '' });
      toast('Test sent. It should arrive in a moment.');
    });
  }

  function show() {
    box.innerHTML = `<div id="r-device"></div>
      ${Object.entries(SLOTS).map(([k, label]) => `<div class="rem-row"><label><input type="checkbox" data-nodirty id="r-${k}-on" ${state.slots[k].on ? 'checked' : ''}>${label}</label><input class="field" type="time" id="r-${k}" value="${esc(state.slots[k].time)}" aria-label="${label} time"></div>`).join('')}
      <p class="meta">These times apply to all your devices.</p>
      <div class="actions"><button type="button" class="btn" id="r-save">Save</button></div>
      <div class="actions" id="r-test"></div>
      <p class="meta rem-note" id="r-last">${esc(lastText(state.last))}</p>
      ${state.running ? '' : '<p class="notice rem-note">Abba\'s reminder clock isn\'t running yet. Run setup once in Apps Script.</p>'}`;
    // data-nodirty: the sheet compares values, which say nothing about a checkbox
    const checks = $$('input[type=checkbox]', box);
    checks.forEach((c) => { c.onchange = () => { sh.dataset.dirty = checks.some((x) => x.checked !== x.defaultChecked) ? '1' : ''; }; });
    const save = $('#r-save', sh);
    save.onclick = () => run(save, 'save the times', async () => {
      const slots = {};
      Object.keys(SLOTS).forEach((k) => { slots[k] = { on: $(`#r-${k}-on`, sh).checked, time: $(`#r-${k}`, sh).value }; });
      if (Object.values(slots).some((s) => !s.time)) throw need('Pick a time for each reminder.');
      await api('saveReminders', { slots });
      checks.forEach((c) => { c.defaultChecked = c.checked; });
      $$('input[type=time]', box).forEach((t) => { t.defaultValue = t.value; });
      sh.dataset.dirty = '';
      toast('Saved.');
    });
    showDevice();
  }

  async function load() {
    $('#ferr', sh).textContent = '';
    box.innerHTML = '<p class="meta">Loading…</p>';
    try {
      state = await api('getReminders');
      on = state.on && (DEMO || (!blocker() && !!(await subscription())));
      show();
    } catch (e) {
      box.innerHTML = isUnknown(e) || e.code === 'auth' ? '' : '<div class="actions"><button type="button" class="btn" id="r-again">Try again</button></div>';
      const again = $('#r-again', sh); if (again) again.onclick = load;
      oops('load your reminders', e);
    }
  }
  load();
}
