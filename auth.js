// Device token + Face ID (WebAuthn). The token is held in memory only while unlocked.
// PRF mode: the passkey's PRF output is turned into an AES-GCM key that encrypts the token at rest.
// Gate mode (no PRF support): the token sits in localStorage and a Face ID assertion gates the app.
import { rawCall } from './api.js';
import { BACKEND_URL } from './config.js';

// 'abba.url' is the old stored URL and is ignored. Only 'abba.urlOverride' (set from Advanced) beats the built-in one.
const OVERRIDE = 'abba.urlOverride';
const LS = { cred: 'abba.cred', mode: 'abba.mode', blob: 'abba.blob', salt: 'abba.salt' };
const enc = new TextEncoder();

export const b64u = {
  enc: (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''),
  dec: (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
};

let memToken = null;
export const getToken = () => memToken;
export const lockNow = () => { memToken = null; };
export const isConfigured = () => !!(localStorage.getItem(LS.cred) && localStorage.getItem(LS.blob));
export const getUrl = () => localStorage.getItem(OVERRIDE) || BACKEND_URL;
export const getOverride = () => localStorage.getItem(OVERRIDE) || '';
export const setOverride = (u) => (u ? localStorage.setItem(OVERRIDE, u) : localStorage.removeItem(OVERRIDE));
export const resetDevice = () => { Object.values(LS).forEach((k) => localStorage.removeItem(k)); ['abba.url', CONFIRM].forEach((k) => localStorage.removeItem(k)); };

// A new device stays pending on the server until registerPasskey succeeds. While 'abba.confirm' is set,
// this is tried again before the next request. Failures are silent: an unrecognised device shows up there.
const CONFIRM = 'abba.confirm';
let confirming = null;
export function confirmDevice() {
  if (!localStorage.getItem(CONFIRM) || !memToken) return Promise.resolve();
  confirming = confirming || rawCall(getUrl(), 'registerPasskey', { device: deviceName() }, memToken, 30000)
    .then(() => localStorage.removeItem(CONFIRM), () => {}).finally(() => { confirming = null; });
  return confirming;
}
export function deviceName() {
  const ua = navigator.userAgent; // iPadOS Safari says it is a Macintosh
  const kind = /iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) ? 'iPad' : /iPhone/.test(ua) ? 'iPhone' : 'Browser';
  return kind + ' ' + new Date().toISOString().slice(0, 10);
}

export function passkeySupported() {
  return !!(window.PublicKeyCredential && navigator.credentials && window.isSecureContext);
}

async function aesKey(secret) {
  const k = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: enc.encode('abba-token-v1') },
    k, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

function describeError(e) {
  if (e && e.name === 'NotAllowedError') return 'Face ID was cancelled or did not match. Try again.';
  if (e && e.name === 'SecurityError') return 'Face ID is not allowed on this web address.';
  if (e && e.name === 'InvalidStateError') return 'This device already has an Abba passkey. Remove it in Settings > Passwords and try again.';
  return (e && e.message) || 'Face ID failed.';
}

function prfSecret(ext) {
  const r = ext && ext.prf && ext.prf.results && ext.prf.results.first;
  return r ? new Uint8Array(r) : null;
}

async function assertion(credId, salt) {
  return navigator.credentials.get({
    publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      allowCredentials: [{ type: 'public-key', id: b64u.dec(credId) }],
      userVerification: 'required',
      timeout: 60000,
      extensions: { prf: { eval: { first: salt } } }
    }
  });
}

export async function enroll(url, code) {
  if (!passkeySupported()) throw new Error('Face ID (passkeys) is not available here. Open Abba over https in Safari.');
  const device = deviceName();
  const { token } = await rawCall(url, 'enroll', { code, device });

  let cred;
  const salt = crypto.getRandomValues(new Uint8Array(32));
  try {
    cred = await navigator.credentials.create({
      publicKey: {
        rp: { name: 'Abba', id: location.hostname },
        user: { id: crypto.getRandomValues(new Uint8Array(16)), name: 'abba', displayName: 'Abba' },
        challenge: crypto.getRandomValues(new Uint8Array(32)),
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
        authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred' },
        timeout: 60000,
        extensions: { prf: { eval: { first: salt } } }
      }
    });
  } catch (e) { throw new Error(describeError(e)); }

  const credId = b64u.enc(cred.rawId);
  let secret = prfSecret(cred.getClientExtensionResults());
  if (!secret && cred.getClientExtensionResults().prf?.enabled) {
    try { secret = prfSecret((await assertion(credId, salt)).getClientExtensionResults()); } catch (e) { throw new Error(describeError(e)); }
  }

  let blob, mode;
  if (secret) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(secret), enc.encode(token));
    blob = JSON.stringify({ iv: b64u.enc(iv), ct: b64u.enc(ct) });
    mode = 'prf';
  } else { blob = JSON.stringify({ plain: token }); mode = 'gate'; }

  localStorage.setItem(LS.cred, credId);
  localStorage.setItem(LS.salt, b64u.enc(salt));
  localStorage.setItem(LS.mode, mode);
  localStorage.setItem(LS.blob, blob);
  memToken = token;

  localStorage.setItem(CONFIRM, '1');
  await confirmDevice();
  return { mode };
}

export async function unlock() {
  const credId = localStorage.getItem(LS.cred);
  const mode = localStorage.getItem(LS.mode);
  const blob = JSON.parse(localStorage.getItem(LS.blob) || 'null');
  if (!credId || !blob) throw new Error('This device is not set up yet.');
  let cred;
  try { cred = await assertion(credId, b64u.dec(localStorage.getItem(LS.salt))); }
  catch (e) { throw new Error(describeError(e)); }
  if (mode === 'prf') {
    const secret = prfSecret(cred.getClientExtensionResults());
    if (!secret) throw new Error('Face ID worked, but this device did not return the encryption key. Use "Set up this device again" below.');
    try {
      const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64u.dec(blob.iv) }, await aesKey(secret), b64u.dec(blob.ct));
      memToken = new TextDecoder().decode(pt);
    } catch { throw new Error('Could not unlock the saved key. Use "Set up this device again" below.'); }
  } else memToken = blob.plain;
  return memToken;
}
