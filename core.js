// Shared state, small helpers, dates, messages to the user, photos.
import { call } from './api.js';
import { confirmDevice } from './auth.js';

export const DEMO = new URLSearchParams(location.search).get('demo') === '1';
export const api = DEMO ? (await import('./demo.js')).demoCall : async (action, payload) => { await confirmDevice(); return call(action, payload); };

export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const icon = (n) => `<svg class="ic" aria-hidden="true"><use href="#i-${n}"/></svg>`;
export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
export const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
export const isPhone = () => matchMedia('(max-width: 743.98px)').matches;
export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export const S = {
  msgs: [], outbox: [], hasOlder: false, hasNewer: false, synced: false, loading: false, syncError: '',
  prayers: [], wins: [], listsReady: false, listsSynced: false, listsError: '', oldServer: false, canDue: null,
  photo: null, draftId: null, view: 'talk', panel: 'praying', filter: '', year: 0, drop: '', otd: [],
  retrying: new Set(), started: false, session: 0
};
export const hooks = { lock: () => {} };

/* ---------- dates ---------- */
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const pad = (n) => String(n).padStart(2, '0');
export const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const toDate = (v) => {
  if (typeof v === 'string' && v.length === 10) { const [y, m, d] = v.split('-').map(Number); return new Date(y, m - 1, d); }
  return new Date(v);
};
const yearPart = (d) => (d.getFullYear() !== new Date().getFullYear() ? ` ${d.getFullYear()}` : '');
export const longDate = (v) => { const d = toDate(v); return `${d.getDate()} ${MONTHS[d.getMonth()]}${yearPart(d)}`; };
export const shortDate = (v) => { const d = toDate(v); return `${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)}${yearPart(d)}`; };
export const todayTitle = () => { const d = new Date(); return `${WEEKDAYS[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]}`; };
export const daysBetween = (a, b) => Math.max(0, Math.round((toDate(ymd(toDate(b))) - toDate(ymd(toDate(a)))) / 864e5));
export function timeLabel(iso) {
  const d = new Date(iso), h = d.getHours();
  const ago = Math.round((toDate(ymd(new Date())) - toDate(ymd(d))) / 864e5);
  let day;
  if (ago === 0) day = h < 12 ? 'This morning' : h < 18 ? 'This afternoon' : 'Tonight';
  else if (ago === 1) day = h >= 18 ? 'Last night' : 'Yesterday';
  else if (ago > 1 && ago < 7) day = WEEKDAYS[d.getDay()];
  else day = longDate(d);
  return `${day}, ${pad(h)}:${pad(d.getMinutes())}`;
}

/* ---------- stones ---------- */
export function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
export function rand(seed) {
  let a = hash(String(seed));
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export function blob(r) {
  const p = () => Math.round(44 + r() * 12), a = p(), c = p(), d = Math.round(54 + r() * 8), e = Math.round(54 + r() * 8);
  return `${a}% ${100 - a}% ${c}% ${100 - c}% / ${d}% ${e}% ${100 - e}% ${100 - d}%`;
}
export const pebble = (id, cls = '') => `<span class="peb ${cls}" aria-hidden="true" style="border-radius:${blob(rand(id))}"></span>`;

/* ---------- messages to the user ---------- */
export const NEEDS_UPDATE = "Abba's server script needs its update before this works.";
export const isUnknown = (e) => /unknown action/i.test((e && e.message) || '');
export function problem(what, e) {
  if (isUnknown(e)) { S.oldServer = true; return NEEDS_UPDATE; }
  return `Couldn't ${what} (${(e && e.message) || 'unknown error'}).`;
}
let toastTimer;
export function toast(msg, bad = false) {
  const t = $('#toast'); t.textContent = msg; t.className = bad ? 'bad' : ''; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, bad ? 7000 : 3500);
}
export function fail(what, e) {
  if (e && e.code === 'auth') return hooks.lock("The server didn't recognise this device. Try again, or set it up again.");
  toast(problem(what, e), true);
}

/* ---------- photos ---------- */
const urls = new Map(), pending = new Map();
function photoUrl(id) {
  if (urls.has(id)) return Promise.resolve(urls.get(id));
  if (!pending.has(id)) {
    pending.set(id, api('getPhoto', { photoId: id }).then((r) => {
      const u = URL.createObjectURL(new Blob([Uint8Array.from(atob(r.base64), (c) => c.charCodeAt(0))], { type: r.mime }));
      urls.set(id, u); pending.delete(id); return u;
    }).catch((e) => { pending.delete(id); throw e; }));
  }
  return pending.get(id);
}
export function dropPhotos() { urls.forEach((u) => URL.revokeObjectURL(u)); urls.clear(); }

// A photo is a button (opens full screen). Its bytes are fetched only when it comes near the screen.
export const photoTag = (id) => `<button type="button" class="photo" data-view-photo aria-label="Open photo"><img data-photo="${esc(id)}" alt="Photo"${urls.has(id) ? ` src="${urls.get(id)}"` : ''}></button>`;

const observers = new WeakMap();
function load(img) {
  const root = img.closest('[data-scroll]');
  photoUrl(img.dataset.photo).then((u) => {
    const stick = root && root.scrollHeight - root.scrollTop - root.clientHeight < 140;
    img.addEventListener('load', () => { if (stick && root.id === 'scroller') root.scrollTop = root.scrollHeight; }, { once: true });
    img.src = u;
  }).catch((e) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'quiet danger'; b.textContent = `Photo couldn't load (${e.message}). Tap to retry.`;
    b.onclick = (ev) => { ev.stopPropagation(); const fresh = document.createElement('div'); fresh.innerHTML = photoTag(img.dataset.photo); const el = fresh.firstChild; b.replaceWith(el); hydrate(el.parentNode); };
    img.closest('.photo').replaceWith(b);
  });
}
export function hydrate(container) {
  $$('img[data-photo]:not([src])', container).forEach((img) => {
    const root = img.closest('[data-scroll]');
    if (!window.IntersectionObserver || !root) return load(img);
    let io = observers.get(root);
    if (!io) {
      io = new IntersectionObserver((list) => list.forEach((x) => { if (x.isIntersecting) { io.unobserve(x.target); load(x.target); } }), { root, rootMargin: '400px 0px' });
      observers.set(root, io);
    }
    io.observe(img);
  });
}

export async function compress(file) {
  let bmp;
  try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch {
    bmp = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('this image format cannot be read')); i.src = URL.createObjectURL(file); });
  }
  const w = bmp.width || bmp.naturalWidth, h = bmp.height || bmp.naturalHeight;
  const k = Math.min(1, 1600 / Math.max(w, h));
  const c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  const out = c.toDataURL('image/jpeg', 0.8);
  if (out.length < 100) throw new Error('the image could not be compressed');
  return out;
}
