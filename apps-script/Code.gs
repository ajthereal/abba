/**
 * Abba backend (Google Apps Script web app)
 *
 * Deploy: Extensions > Apps Script (or a standalone script) > paste this file.
 * Project settings: set time zone to Asia/Jakarta (or yours).
 * Script Properties (Project Settings > Script Properties):
 *   ANTHROPIC_API_KEY  your Anthropic API key
 *   SETUP_CODE         a long secret code you type once on each new device
 * Run setup() once from the editor (again after an update; it is safe), then Deploy > New deployment > Web app:
 *   Execute as: Me, Who has access: Anyone. Paste the /exec URL into Abba.
 *
 * Secrets live ONLY in Script Properties. Device tokens are never stored raw:
 * only their SHA-256 hashes are kept (Script Property TOKEN_HASHES).
 */

const SHEET_ID = '1fwvgmnRr7QIULYJ6HnTmd7n1h5aIOVSnugFAR4wRxHw';
const PHOTOS_FOLDER_ID = '1joa81xFTFNPvVDvy1s6ItFBGkLNT0CGr';
const MODEL = 'claude-haiku-5-5';
const MAX_DEVICES = 10;
const PENDING_MS = 15 * 60 * 1000;

const HEADERS = {
  Messages: ['id', 'timestamp', 'role', 'text', 'photo_id', 'lang', 'verse_ref', 'prayer_or_win_suggestion'],
  Prayers: ['id', 'created', 'title', 'detail', 'status', 'answered_date', 'answer_note', 'source_msg_id', 'due', 'history'],
  Wins: ['id', 'date', 'size', 'title', 'note', 'photo_id', 'source_msg_id']
};

/* ------------------------------------------------------------------ */
/* Setup (run once from the editor)                                    */
/* ------------------------------------------------------------------ */

function setup() {
  const props = PropertiesService.getScriptProperties();
  const problems = [];
  ['ANTHROPIC_API_KEY', 'SETUP_CODE'].forEach(function (k) {
    if (!props.getProperty(k)) problems.push('Missing Script Property: ' + k + ' (Project Settings > Script Properties)');
  });
  const ss = SpreadsheetApp.openById(SHEET_ID);
  Object.keys(HEADERS).forEach(function (name) {
    let sh = ss.getSheetByName(name);
    if (!sh) { sh = ss.insertSheet(name); Logger.log('Created tab ' + name); }
    const want = HEADERS[name];
    cols_(sh, want.length);
    const have = sh.getRange(1, 1, 1, want.length).getValues()[0];
    // blank, or a tab from before some columns were added: fill in what is missing
    const fits = have.every(function (v, i) { return v === want[i] || have.slice(i).every(function (x) { return x === ''; }); });
    if (!fits) {
      problems.push('Tab ' + name + ' has different headers than expected: ' + have.join(', '));
    } else if (have.join('|') !== want.join('|')) {
      sh.getRange(1, 1, 1, want.length).setValues([want]);
      Logger.log('Wrote headers for ' + name);
    }
    sh.setFrozenRows(1);
    // plain text columns so ISO dates and ids are never auto-converted
    sh.getRange(1, 1, sh.getMaxRows(), want.length).setNumberFormat('@');
    sh.getRange(1, 1, 1, want.length).setFontWeight('bold');
  });
  try {
    DriveApp.getFolderById(PHOTOS_FOLDER_ID).getName();
  } catch (e) {
    problems.push('Cannot open the photos folder: ' + e.message);
  }
  try {
    reminders_();
    pushKeys_();
    ScriptApp.getProjectTriggers().forEach(function (t) {
      if (t.getHandlerFunction() === 'remindTick') ScriptApp.deleteTrigger(t);
    });
    ScriptApp.newTrigger('remindTick').timeBased().everyMinutes(5).create();
    Logger.log('Reminders are ready.');
  } catch (e) {
    problems.push('Reminders are not ready: ' + e.message);
  }
  if (problems.length) {
    Logger.log('SETUP INCOMPLETE:\n- ' + problems.join('\n- '));
  } else {
    Logger.log('Abba setup OK. Now Deploy: New deployment the first time (Execute as: Me, Access: Anyone), or Manage deployments > Edit > New version to update.');
  }
}

/* ------------------------------------------------------------------ */
/* Web app entry                                                       */
/* ------------------------------------------------------------------ */

function doGet() {
  return json_({ ok: true, data: 'Abba backend is running' });
}

function doPost(e) {
  let out;
  try {
    const req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    out = { ok: true, data: route_(req) };
  } catch (err) {
    out = { ok: false, error: String((err && err.message) || err) };
    if (err && err.code) out.code = err.code;
  }
  return json_(out);
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

function fail_(msg, code) {
  const e = new Error(msg);
  if (code) e.code = code;
  return e;
}

function route_(req) {
  const action = req.action;
  if (action === 'enroll') return locked_(enroll_, req);
  if (!tokenValid_(req.token)) throw fail_('This device is not authorised. Set it up again.', 'auth');
  const lockedActions = {
    sendMessage: 1, retryVerse: 1, savePrayer: 1, answerPrayer: 1, reopenPrayer: 1, deletePrayer: 1,
    passPrayer: 1, saveWin: 1, deleteWin: 1, undo: 1, addPrayerFromSuggestion: 1, registerPasskey: 1,
    editMessage: 1, deleteMessage: 1, recheckVerse: 1, repairVerses: 1, removeDevice: 1,
    savePush: 1, removePush: 1, saveReminders: 1
  };
  const fn = {
    registerPasskey: registerPasskey_,
    listDevices: listDevices_,
    getReminders: getReminders_,
    savePush: savePush_,
    removePush: removePush_,
    saveReminders: saveReminders_,
    testPush: testPush_,
    removeDevice: removeDevice_,
    editMessage: editMessage_,
    deleteMessage: deleteMessage_,
    recheckVerse: recheckVerse_,
    repairVerses: repairVerses_,
    getMessages: getMessages_,
    getMessage: getMessage_,
    sendMessage: sendMessage_,
    retryVerse: retryVerse_,
    getLists: getLists_,
    savePrayer: savePrayer_,
    answerPrayer: answerPrayer_,
    reopenPrayer: reopenPrayer_,
    passPrayer: passPrayer_,
    deletePrayer: deletePrayer_,
    saveWin: saveWin_,
    deleteWin: deleteWin_,
    undo: undo_,
    addPrayerFromSuggestion: addPrayerFromSuggestion_,
    getPhoto: getPhoto_,
    search: search_,
    onThisDay: onThisDay_
  }[action];
  if (!fn) throw fail_('Unknown action: ' + action);
  return lockedActions[action] ? locked_(fn, req) : fn(req);
}

function locked_(fn, req) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try { return fn(req); } finally { lock.releaseLock(); }
}

/* ------------------------------------------------------------------ */
/* Auth                                                                */
/* ------------------------------------------------------------------ */

function sha256_(s) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8)
    .map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
}

// Only a missing property means "no devices". A failed or corrupt read must throw,
// never look like an empty list (that would sign devices out or overwrite the list).
function tokenHashes_() {
  try {
    const raw = PropertiesService.getScriptProperties().getProperty('TOKEN_HASHES');
    if (raw === null || raw === undefined) return [];
    const list = JSON.parse(raw);
    if (Array.isArray(list)) return list;
  } catch (e) {}
  throw fail_('The server could not check this device just now. Try again in a moment.');
}

// A new device stays "pending" for 15 minutes until registerPasskey confirms it.
function expired_(x) { return !!x.pending && !(Date.now() - Date.parse(x.pending) < PENDING_MS); }

function tokenValid_(token) {
  if (!token || typeof token !== 'string' || token.length < 40) return false;
  const h = sha256_(token);
  return tokenHashes_().some(function (x) { return x.h === h && !expired_(x); });
}

function saveDevices_(list) {
  PropertiesService.getScriptProperties().setProperty('TOKEN_HASHES', JSON.stringify(list));
}

function enroll_(req) {
  const props = PropertiesService.getScriptProperties();
  const code = props.getProperty('SETUP_CODE');
  if (!code) throw fail_('SETUP_CODE is not set in Script Properties. Run setup() and add it.');
  const cache = CacheService.getScriptCache();
  const fails = Number(cache.get('enroll_fails') || 0);
  if (fails >= 8) throw fail_('Too many wrong codes. Wait 15 minutes and try again.');
  if (!req.code || String(req.code) !== code) {
    cache.put('enroll_fails', String(fails + 1), 900);
    throw fail_('That setup code is not correct.');
  }
  const token = [1, 2, 3, 4].map(function () { return Utilities.getUuid().replace(/-/g, ''); }).join('');
  const list = tokenHashes_().filter(function (x) { return !expired_(x); });
  const now = new Date().toISOString();
  list.push({ h: sha256_(token), device: String(req.device || '').slice(0, 80), created: now, pending: now });
  // keep the property small: only unconfirmed entries can be dropped here
  let extra = list.filter(function (x) { return x.pending; }).length - MAX_DEVICES;
  saveDevices_(list.filter(function (x) { return !(x.pending && extra-- > 0); }));
  return { token: token };
}

// Confirms the calling device. MAX_DEVICES applies to confirmed devices only.
function registerPasskey_(req) {
  const h = sha256_(req.token);
  const list = tokenHashes_();
  const me = list.filter(function (x) { return x.h === h; })[0];
  if (me && me.pending) {
    delete me.pending;
    list.splice(list.indexOf(me), 1);
    list.push(me);
    let extra = list.filter(function (x) { return !x.pending; }).length - MAX_DEVICES;
    saveDevices_(list.filter(function (x) { return x.pending || !(extra-- > 0); }));
  }
  return { saved: true };
}

function listDevices_(req) {
  const h = sha256_(req.token);
  return {
    devices: tokenHashes_().filter(function (x) { return !x.pending; }).map(function (x) {
      return { id: x.h.slice(0, 12), device: x.device, created: x.created, current: x.h === h };
    })
  };
}

function removeDevice_(req) {
  const id = String(req.id || '');
  if (id === sha256_(req.token).slice(0, 12)) throw fail_('You cannot remove the device you are using.');
  saveDevices_(tokenHashes_().filter(function (x) { return x.h.slice(0, 12) !== id; }));
  return listDevices_(req);
}

/* ------------------------------------------------------------------ */
/* Reminders: three empty Web Push nudges a day                        */
/* ------------------------------------------------------------------ */

const SLOT_NAMES = ['morning', 'noon', 'evening'];
const SLOT_MINUTES = 30; // how late a nudge may still go out
const MAX_SUBS = 10;
const PUSH_SUB = 'https://ajthereal.github.io/abba/';

function reminders_() {
  const raw = PropertiesService.getScriptProperties().getProperty('REMINDERS');
  if (raw === null || raw === undefined) {
    return { slots: { morning: { on: true, time: '06:30' }, noon: { on: true, time: '12:00' }, evening: { on: true, time: '21:00' } }, done: {}, subs: [], last: null };
  }
  try {
    const s = JSON.parse(raw);
    if (s.done && Array.isArray(s.subs) && SLOT_NAMES.every(function (k) { return s.slots[k]; })) return s;
  } catch (e) {}
  throw fail_('The reminder settings on the server could not be read, so nothing was changed. Check the REMINDERS Script Property.');
}

function saveReminderState_(s) {
  PropertiesService.getScriptProperties().setProperty('REMINDERS', JSON.stringify(s));
}

function devId_(token) { return sha256_(token).slice(0, 12); }

function clock_() { return Utilities.formatDate(new Date(), tz_(), 'HH:mm'); }
function minutes_(hhmm) { return Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3)); }

function getReminders_(req) {
  const s = reminders_();
  const tick = PropertiesService.getScriptProperties().getProperty('REMINDERS_TICK');
  const dev = devId_(req.token);
  return {
    publicKey: pushKeys_().pub, slots: s.slots, last: s.last,
    on: s.subs.some(function (x) { return x.dev === dev; }),
    running: !!tick && Date.now() - Date.parse(tick) < 20 * 60000
  };
}

// Only the browser push services, so the server can never be pointed anywhere else.
function pushOrigin_(endpoint) {
  const m = String(endpoint).match(/^https:\/\/([a-z0-9.-]+)\/\S*$/i);
  const host = m ? m[1].toLowerCase() : '';
  return /(\.push\.apple\.com|^fcm\.googleapis\.com|\.push\.services\.mozilla\.com)$/.test(host) ? 'https://' + host : '';
}

function savePush_(req) {
  const endpoint = String(req.endpoint || '');
  if (!pushOrigin_(endpoint) || endpoint.length > 500) throw fail_('That is not a push address Abba can send to.');
  const s = reminders_(), dev = devId_(req.token);
  s.subs = s.subs.filter(function (x) { return x.dev !== dev && x.endpoint !== endpoint; })
    .concat({ endpoint: endpoint, dev: dev, device: String(req.device || '').slice(0, 40), added: new Date().toISOString() })
    .slice(-MAX_SUBS);
  saveReminderState_(s);
  return { saved: true };
}

function removePush_(req) {
  const s = reminders_(), dev = devId_(req.token);
  s.subs = s.subs.filter(function (x) { return x.dev !== dev; });
  saveReminderState_(s);
  return { saved: true };
}

function saveReminders_(req) {
  const s = reminders_(), slots = {}, now = minutes_(clock_());
  SLOT_NAMES.forEach(function (k) {
    const x = (req.slots || {})[k];
    if (!x || typeof x.on !== 'boolean' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(x.time)) throw fail_('Each reminder needs a time and on or off.');
    slots[k] = { on: x.on, time: x.time };
    // a time already gone by today waits for tomorrow instead of firing at once
    const changed = x.time !== s.slots[k].time || (x.on && !s.slots[k].on);
    if (x.on && changed && minutes_(x.time) <= now) s.done[k] = today_();
  });
  s.slots = slots;
  saveReminderState_(s);
  return { slots: slots };
}

// Sends to this device only.
function testPush_(req) {
  const dev = devId_(req.token);
  const subs = reminders_().subs.filter(function (x) { return x.dev === dev; });
  if (!subs.length) throw fail_('Reminders are not turned on for this device.');
  const r = sendPush_(subs);
  locked_(function () { recordPush_(r); });
  if (!r.sent) throw fail_('The test did not go through. ' + r.error);
  return { sent: r.sent };
}

// One empty push per subscription. Never throws for a single device.
function sendPush_(subs) {
  const keys = pushKeys_(), jwts = {}, out = { sent: 0, gone: [], error: '' };
  const plain = function (s) { return clean_(String(s).replace(/https?:\/\/\S+/g, '(address)')).slice(0, 120); };
  subs.forEach(function (x) {
    try {
      const origin = pushOrigin_(x.endpoint);
      jwts[origin] = jwts[origin] || jwt_(origin, keys);
      const res = UrlFetchApp.fetch(x.endpoint, {
        method: 'post', payload: '', muteHttpExceptions: true,
        headers: { TTL: '7200', Urgency: 'high', Topic: 'abba', Authorization: 'vapid t=' + jwts[origin] + ', k=' + keys.pub }
      });
      const code = res.getResponseCode();
      if (code >= 200 && code < 300) { out.sent++; return; }
      if (code === 404 || code === 410) { out.gone.push(x.endpoint); out.error = 'A device address has expired. Turn reminders on again on that device.'; }
      else out.error = 'Push service said ' + code + ': ' + plain(res.getContentText());
    } catch (e) {
      out.error = 'Could not reach the push service: ' + plain(e.message);
    }
  });
  return out;
}

// Re-reads the state, so a save made while we were sending is kept. Call with the lock held.
function recordPush_(r, done, day) {
  const s = reminders_();
  s.subs = s.subs.filter(function (x) { return r.gone.indexOf(x.endpoint) < 0; });
  s.last = { at: new Date().toISOString(), sent: r.sent, error: r.error };
  if (r.sent && done) done.forEach(function (k) { s.done[k] = day; });
  saveReminderState_(s);
}

// Run by the 5 minute trigger that setup() installs.
function remindTick() {
  try { tick_(); }
  catch (e) { console.log('remindTick: ' + e.message); }
}

function tick_() {
  PropertiesService.getScriptProperties().setProperty('REMINDERS_TICK', new Date().toISOString());
  const cache = CacheService.getScriptCache();
  // Claim what is due under the lock, so two overlapping ticks cannot both send it.
  const job = locked_(function () {
    const s = reminders_();
    if (!s.subs.length) return null;
    const devs = tokenHashes_().filter(function (x) { return !expired_(x); }).map(function (x) { return x.h.slice(0, 12); });
    const subs = s.subs.filter(function (x) { return devs.indexOf(x.dev) >= 0; });
    if (subs.length < s.subs.length) { s.subs = subs; saveReminderState_(s); }
    const now = minutes_(clock_()), day = today_();
    const due = SLOT_NAMES.filter(function (k) {
      const late = now - minutes_(s.slots[k].time);
      return s.slots[k].on && late >= 0 && late < SLOT_MINUTES && s.done[k] !== day && !cache.get('remind_' + k + day);
    });
    if (!subs.length || !due.length) return null;
    due.forEach(function (k) { cache.put('remind_' + k + day, '1', 240); });
    return { due: due, subs: subs, day: day };
  });
  if (!job) return;
  let r = { sent: 0 };
  try { r = sendPush_(job.subs); }
  finally {
    // sent: remember it even if the write below cannot get the lock. Not sent: free it for the next tick.
    job.due.forEach(function (k) {
      if (r.sent) cache.put('remind_' + k + job.day, '1', 21600);
      else cache.remove('remind_' + k + job.day);
    });
  }
  locked_(function () { recordPush_(r, job.due, job.day); });
}

/* ------------------------------------------------------------------ */
/* VAPID: a P-256 key and ES256 signatures (Apps Script has no ECDSA)  */
/* BigInt() calls, not 1n literals: the Apps Script editor rejects those */
/* ------------------------------------------------------------------ */

const N0 = BigInt(0), N1 = BigInt(1), N2 = BigInt(2), N3 = BigInt(3), N4 = BigInt(4), N8 = BigInt(8);
const EC_P = BigInt('0xffffffff00000001000000000000000000000000ffffffffffffffffffffffff');
const EC_N = BigInt('0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551');
const EC_G = [BigInt('0x6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296'),
  BigInt('0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5'), N1];

function mod_(a, m) { const r = a % m; return r < N0 ? r + m : r; }

function inverse_(a, m) {
  let r0 = m, r1 = mod_(a, m), t0 = N0, t1 = N1;
  while (r1 !== N0) {
    const q = r0 / r1;
    const r = r0 - q * r1, t = t0 - q * t1;
    r0 = r1; r1 = r; t0 = t1; t1 = t;
  }
  return mod_(t0, m);
}

// Points are Jacobian [X, Y, Z], so only one inversion is needed at the end. Z = 0 is infinity.
function double_(a) {
  const X = a[0], Y = a[1], Z = a[2], p = EC_P;
  const delta = Z * Z % p, gamma = Y * Y % p, beta = X * gamma % p;
  const alpha = mod_(N3 * (X - delta) * (X + delta), p); // curve a = -3
  const x = mod_(alpha * alpha - N8 * beta, p);
  return [x, mod_(alpha * (N4 * beta - x) - N8 * gamma * gamma, p), mod_((Y + Z) * (Y + Z) - gamma - delta, p)];
}

function add_(a, b) {
  if (a[2] === N0) return b;
  if (b[2] === N0) return a;
  const p = EC_P, za = a[2] * a[2] % p, zb = b[2] * b[2] % p;
  const u1 = a[0] * zb % p, u2 = b[0] * za % p;
  const s1 = a[1] * zb % p * b[2] % p, s2 = b[1] * za % p * a[2] % p;
  const h = mod_(u2 - u1, p), r = mod_(s2 - s1, p);
  if (h === N0) return r === N0 ? double_(a) : [N0, N1, N0];
  const h2 = h * h % p, h3 = h2 * h % p, v = u1 * h2 % p;
  const x = mod_(r * r - h3 - N2 * v, p);
  return [x, mod_(r * (v - x) - s1 * h3, p), h * a[2] % p * b[2] % p];
}

// k times the base point, as affine [x, y]
function multiply_(k) {
  let sum = [N0, N1, N0];
  for (let i = 255; i >= 0; i--) {
    sum = double_(sum);
    if ((k >> BigInt(i)) & N1) sum = add_(sum, EC_G);
  }
  const z = inverse_(sum[2], EC_P), z2 = z * z % EC_P;
  return [sum[0] * z2 % EC_P, sum[1] * z2 % EC_P * z % EC_P];
}

// Apps Script bytes are signed (-128..127).
function signed_(bytes) { return bytes.map(function (b) { return b > 127 ? b - 256 : b; }); }
function bytes_(n) {
  const hex = n.toString(16).padStart(64, '0'), out = [];
  for (let i = 0; i < 64; i += 2) out.push(parseInt(hex.slice(i, i + 2), 16));
  return signed_(out);
}
function int_(bytes) {
  return BigInt('0x' + bytes.map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join(''));
}
function b64url_(bytes) { return Utilities.base64EncodeWebSafe(bytes).replace(/=+$/, ''); }

// ECDSA over SHA-256(message) with the RFC 6979 nonce, so no random source can leak the key.
function sign_(message, d) {
  const h = BigInt('0x' + sha256_(message)) % EC_N;
  const hmac = function (key, data) { return Utilities.computeHmacSha256Signature(data, key); };
  const seed = bytes_(d).concat(bytes_(h));
  let V = bytes_(N0).map(function () { return 1; }), K = bytes_(N0);
  [0, 1].forEach(function (i) {
    K = hmac(K, V.concat(i, seed));
    V = hmac(K, V);
  });
  for (;;) {
    V = hmac(K, V);
    const k = int_(V);
    if (k > N0 && k < EC_N) {
      const r = multiply_(k)[0] % EC_N;
      const s = inverse_(k, EC_N) * (h + r * d) % EC_N;
      if (r !== N0 && s !== N0) return [r, s];
    }
    K = hmac(K, V.concat(0));
    V = hmac(K, V);
  }
}

function jwt_(audience, keys) {
  const part = function (o) { return b64url_(Utilities.newBlob(JSON.stringify(o)).getBytes()); };
  const head = part({ typ: 'JWT', alg: 'ES256' }) + '.' + part({ aud: audience, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: PUSH_SUB });
  const sig = sign_(head, BigInt('0x' + keys.d));
  return head + '.' + b64url_(bytes_(sig[0]).concat(bytes_(sig[1])));
}

// The key pair is made once and never replaced: devices are subscribed to its public half.
function readKeys_() {
  const raw = PropertiesService.getScriptProperties().getProperty('PUSH_KEYS');
  if (raw === null || raw === undefined) return null;
  try {
    const k = JSON.parse(raw);
    if (/^[0-9a-f]{64}$/.test(k.d) && k.pub) return k;
  } catch (e) {}
  throw fail_('The reminder key on the server could not be read, so nothing was changed. Check the PUSH_KEYS Script Property.');
}

// Takes the lock to create, so never call this while already holding it.
function pushKeys_() {
  return readKeys_() || locked_(function () {
    const found = readKeys_();
    if (found) return found;
    const seed = [1, 2, 3, 4].map(function () { return Utilities.getUuid(); }).join('');
    const d = BigInt('0x' + sha256_(seed)) % (EC_N - N1) + N1;
    const pub = multiply_(d);
    const keys = { d: d.toString(16).padStart(64, '0'), pub: b64url_([4].concat(bytes_(pub[0]), bytes_(pub[1]))) };
    PropertiesService.getScriptProperties().setProperty('PUSH_KEYS', JSON.stringify(keys));
    return keys;
  });
}

/* ------------------------------------------------------------------ */
/* Sheet helpers                                                       */
/* ------------------------------------------------------------------ */

function sheet_(name) {
  const sh = SpreadsheetApp.openById(SHEET_ID).getSheetByName(name);
  if (!sh) throw fail_('Tab "' + name + '" is missing. Run setup() in Apps Script.');
  cols_(sh, HEADERS[name].length);
  return sh;
}

// A trimmed tab can have fewer columns than we now use.
function cols_(sh, n) {
  const have = sh.getMaxColumns();
  if (have < n) sh.insertColumnsAfter(have, n - have);
}

// Names columns added since setup() was last run, so it does not need running again.
function heads_(name) {
  const sh = sheet_(name);
  const want = HEADERS[name];
  const have = sh.getRange(1, 1, 1, want.length).getValues()[0];
  for (let i = want.length - 1; i >= 0 && have[i] === ''; i--) {
    sh.getRange(1, i + 1, sh.getMaxRows(), 1).setNumberFormat('@');
    sh.getRange(1, i + 1).setValue(want[i]).setFontWeight('bold');
  }
}

function norm_(v) {
  if (v instanceof Date) return v.toISOString();
  return v === null || v === undefined ? '' : String(v);
}

function rows_(name) {
  const sh = sheet_(name);
  const head = HEADERS[name];
  const last = sh.getLastRow();
  if (last < 2) return [];
  const vals = sh.getRange(2, 1, last - 1, head.length).getValues();
  const out = [];
  for (let i = 0; i < vals.length; i++) {
    const o = { _row: i + 2 };
    for (let j = 0; j < head.length; j++) o[head[j]] = norm_(vals[i][j]);
    if (o[head[0]] !== '') out.push(o);
  }
  return out;
}

function append_(name, obj) {
  const sh = sheet_(name);
  const row = HEADERS[name].map(function (k) { return obj[k] === undefined ? '' : obj[k]; });
  const r = sh.getLastRow() + 1;
  sh.getRange(r, 1, 1, row.length).setNumberFormat('@').setValues([row]);
  return r;
}

function update_(name, rowNum, patch) {
  const sh = sheet_(name);
  const head = HEADERS[name];
  Object.keys(patch).forEach(function (k) {
    const c = head.indexOf(k);
    if (c >= 0) sh.getRange(rowNum, c + 1).setNumberFormat('@').setValue(patch[k]);
  });
}

function findById_(name, id) {
  const all = rows_(name);
  for (let i = 0; i < all.length; i++) if (all[i][HEADERS[name][0]] === id) return all[i];
  return null;
}

function deleteById_(name, id) {
  const r = findById_(name, id);
  if (!r) throw fail_('That item was not found (it may already be deleted).');
  sheet_(name).deleteRow(r._row);
}

function newId_() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

function tz_() { return Session.getScriptTimeZone() || 'Asia/Jakarta'; }
function localDate_(iso) { return Utilities.formatDate(new Date(iso), tz_(), 'yyyy-MM-dd'); }
function today_() { return Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd'); }

function parseMeta_(s) {
  if (!s) return null;
  try { return JSON.parse(s); } catch (e) { return null; }
}

function msgOut_(r) {
  const o = {
    id: r.id, timestamp: r.timestamp, role: r.role, text: r.text,
    photo_id: r.photo_id, lang: r.lang, verse_ref: r.verse_ref
  };
  if (r.role === 'verse') o.meta = parseMeta_(r.prayer_or_win_suggestion);
  return o;
}

/* ------------------------------------------------------------------ */
/* Messages                                                            */
/* ------------------------------------------------------------------ */

function getMessages_(req) {
  const all = rows_('Messages');
  const N = all.length;
  const limit = Math.max(1, Math.min(Number(req.limit) || 50, 100));
  let start, end, focusId = null;
  function idx(id) {
    for (let i = 0; i < N; i++) if (all[i].id === id) return i;
    throw fail_('That message was not found.');
  }
  if (req.before) { end = idx(req.before); start = Math.max(0, end - limit); }
  else if (req.after) { start = idx(req.after) + 1; end = Math.min(N, start + limit); }
  else if (req.around || req.date) {
    let i;
    if (req.around) { i = idx(req.around); focusId = req.around; }
    else {
      i = N - 1;
      for (let k = 0; k < N; k++) { if (localDate_(all[k].timestamp) >= req.date) { i = k; break; } }
      if (N) focusId = all[i].id;
    }
    start = Math.max(0, i - Math.floor(limit / 2));
    end = Math.min(N, start + limit);
    start = Math.max(0, end - limit);
  } else { end = N; start = Math.max(0, N - limit); }
  return {
    messages: all.slice(start, end).map(msgOut_),
    hasOlder: start > 0, hasNewer: end < N, focusId: focusId
  };
}

function getMessage_(req) {
  const r = findById_('Messages', req.id);
  if (!r) throw fail_('That message was not found.');
  return msgOut_(r);
}

function saveImage_(b64, prefix) {
  if (!b64) return '';
  const raw = String(b64).replace(/^data:[^,]*,/, '');
  const blob = Utilities.newBlob(Utilities.base64Decode(raw), 'image/jpeg', (prefix || 'abba') + '-' + Date.now() + '.jpg');
  return DriveApp.getFolderById(PHOTOS_FOLDER_ID).createFile(blob).getId();
}

function sendMessage_(req) {
  const text = String(req.text || '').trim();
  if (!text && !req.photo) throw fail_('Write something or add a photo first.');
  let id = /^[a-z0-9]{6,24}$/.test(req.clientId || '') ? req.clientId : newId_();
  let row = findById_('Messages', id);
  if (!row) {
    let photoId = '';
    if (req.photo) {
      try { photoId = saveImage_(req.photo, 'msg'); }
      catch (e) { throw fail_('The photo could not be saved to Drive (' + e.message + '). Nothing was sent.'); }
    }
    const rec = { id: id, timestamp: new Date().toISOString(), role: 'me', text: text, photo_id: photoId, lang: '', verse_ref: '', prayer_or_win_suggestion: '' };
    append_('Messages', rec);
    row = rec;
  } else if (row.role === 'me' && row.text !== text && (text || row.photo_id)) {
    update_('Messages', row._row, { text: text });
    row.text = text;
  }
  const out = { message: msgOut_(row) };
  out.verse = makeVerse_(row, req.photo || null);
  return out;
}

function editMessage_(req) {
  const row = findById_('Messages', req.id);
  if (!row || row.role !== 'me') throw fail_('That message was not found.');
  const text = String(req.text || '').trim();
  if (!text && !row.photo_id) throw fail_('Write something first.');
  update_('Messages', row._row, { text: text });
  row.text = text;
  return { message: msgOut_(row) };
}

// Removes an entry and its verse reply. Prayers and wins stay.
function deleteMessage_(req) {
  const all = rows_('Messages');
  const row = all.filter(function (m) { return m.id === req.id; })[0];
  if (!row) return { deleted: true };
  if (row.role !== 'me') throw fail_('Only your own entries can be deleted.');
  ['Prayers', 'Wins'].forEach(function (name) {
    rows_(name).forEach(function (r) {
      if (r.source_msg_id === row.id) update_(name, r._row, { source_msg_id: '' });
    });
  });
  const sh = sheet_('Messages');
  all.filter(function (m) {
    return m === row || (m.role === 'verse' && (parseMeta_(m.prayer_or_win_suggestion) || {}).reply_to === row.id);
  }).reverse().forEach(function (m) { sh.deleteRow(m._row); });
  if (row.photo_id && !rows_('Wins').some(function (w) { return w.photo_id === row.photo_id; })) {
    try { DriveApp.getFileById(row.photo_id).setTrashed(true); } catch (e) { /* the entry is deleted either way */ }
  }
  return { deleted: true };
}

function retryVerse_(req) {
  const row = findById_('Messages', req.messageId);
  if (!row) throw fail_('That message was not found.');
  return { verse: makeVerse_(row, null) };
}

// Creates (or fills a failed placeholder for) the verse reply to a user message.
// Never throws: failures are stored on the verse row so the chat can show a retry.
function makeVerse_(userRow, photoB64) {
  const all = rows_('Messages');
  let existing = null;
  for (let i = 0; i < all.length; i++) {
    if (all[i].role === 'verse') {
      const m = parseMeta_(all[i].prayer_or_win_suggestion);
      if (m && m.reply_to === userRow.id) existing = all[i];
    }
  }
  if (existing) {
    const m = parseMeta_(existing.prayer_or_win_suggestion);
    if (!m.error) return msgOut_(existing);
  }
  let verseRow, meta = null;
  try {
    let b64 = photoB64;
    if (!b64 && userRow.photo_id) { try { b64 = photoBase64_(userRow.photo_id).base64; } catch (e) { b64 = null; } }
    const res = askClaude_(userRow, all, b64);
    const detect = res.detect || { type: 'none' };
    meta = { reply_to: userRow.id, verses: res.verses, detect: detect, applied: null, undone: false };
    verseRow = {
      id: existing ? existing.id : newId_(), timestamp: new Date().toISOString(), role: 'verse',
      text: joinTexts_(res.verses),
      photo_id: '', lang: res.lang,
      verse_ref: res.verses.map(function (v) { return v.ref; }).join(' | '),
      prayer_or_win_suggestion: JSON.stringify(meta)
    };
    update_('Messages', findById_('Messages', userRow.id)._row, { lang: res.lang });
  } catch (err) {
    meta = null;
    verseRow = {
      id: existing ? existing.id : newId_(), timestamp: new Date().toISOString(), role: 'verse',
      text: '', photo_id: '', lang: '', verse_ref: '',
      prayer_or_win_suggestion: JSON.stringify({ reply_to: userRow.id, error: String((err && err.message) || err).slice(0, 300) })
    };
  }
  let rowNum = existing && existing._row;
  if (existing) update_('Messages', rowNum, verseRow);
  else rowNum = append_('Messages', verseRow);
  // File only after the reply is saved, so a retry can never file the same thing twice.
  if (meta) {
    try {
      meta.applied = applyDetect_(meta.detect, userRow);
      verseRow.prayer_or_win_suggestion = JSON.stringify(meta);
      update_('Messages', rowNum, { prayer_or_win_suggestion: verseRow.prayer_or_win_suggestion });
    } catch (e) { /* the reply stays; nothing is filed again */ }
  }
  return msgOut_(verseRow);
}

/* ------------------------------------------------------------------ */
/* Claude (Haiku) verse reply                                          */
/* ------------------------------------------------------------------ */

const SYSTEM_PROMPT = [
  'You help a Christian man (AJ) who writes to God in a private prayer journal. After each entry you reply with Scripture only.',
  '',
  'RULES',
  '1. NEVER speak as God or in God\'s voice. No "My child", no "I am with you", no first-person divine speech, no prophecy, no personal commentary, no advice, no greeting, no explanation. Do not write anything except the tool call described in rule 5.',
  '2. Reply ONLY with 1 or 2 Bible verses that fit what he wrote and strengthen him (comfort, hope, wisdom, thanksgiving, repentance, as fits). Do not use any reference listed under ALREADY SHOWN again unless nothing else fits.',
  '3. Language: if his entry is mainly Indonesian, use the Indonesian Terjemahan Baru (TB) and Indonesian book names (for example "Matius 11:28", "Mazmur 23:1-3"). If mainly English, use English and English book names (for example "Matthew 11:28") and the World English Bible wording. If the entry is a photo with no text, use English. In TB the psalm heading counts as verse 1, so psalm verse numbers follow the printed Terjemahan Baru.',
  '4. Draw from the whole Bible: law, history, psalms, wisdom, prophets, gospels, letters. Choose by what truly fits his situation, not by how famous a verse is; a lesser-known passage that speaks to it is better than a popular one that is only roughly right. Keep the meaning true to its context. Give the reference carefully and make sure it exists: the app looks up the exact words from it. Still write the wording as closely as you can, because it helps find the right verse. Use at most 3 verses per reference.',
  '5. Answer by calling the reply_with_verses tool. Do not write any other text.',
  '',
  'DETECTION (the "detect" object; be conservative, use "none" when unsure or when he is only venting or reflecting)',
  '- prayer_request: he asks God for something or brings an ongoing need or worry to God.',
  '- answered_prayer: he reports that something he prayed for has happened or been resolved. If it matches one of the OPEN PRAYERS you are given, put that prayer\'s id in matches_prayer_id, otherwise null.',
  '- big_win: a major milestone, breakthrough or big blessing he reports.',
  '- small_win: a small good thing or moment of gratitude worth remembering.',
  '- none: anything else.',
  '"title" is 2 to 8 words in his language, written as a short label (not a sentence addressed to anyone). Use "" when type is none.'
].join('\n');

const REPLY_TOOL = {
  name: 'reply_with_verses',
  description: 'Reply to the journal entry with 1 or 2 Bible verses and the detection result.',
  input_schema: {
    type: 'object',
    properties: {
      lang: { type: 'string', enum: ['id', 'en'] },
      verses: {
        type: 'array', minItems: 1, maxItems: 2,
        items: {
          type: 'object',
          properties: { ref: { type: 'string' }, text: { type: 'string' }, translation: { type: 'string' } },
          required: ['ref', 'text', 'translation']
        }
      },
      detect: {
        type: 'object',
        properties: {
          type: { type: 'string', enum: ['none', 'prayer_request', 'answered_prayer', 'big_win', 'small_win'] },
          title: { type: 'string' },
          matches_prayer_id: { type: ['string', 'null'] }
        },
        required: ['type', 'title', 'matches_prayer_id']
      }
    },
    required: ['lang', 'verses', 'detect']
  }
};

// Parse a raw Anthropic /v1/messages response body into the reply object.
// Prefers the tool_use block; falls back to parsing JSON out of text. Throws Error with a useful message.
function parseClaudeBody_(body) {
  let data;
  try { data = JSON.parse(body); }
  catch (e) { throw new Error('unreadable response from the Anthropic API'); }
  const blocks = Array.isArray(data.content) ? data.content : [];
  const stop = data.stop_reason || 'unknown';
  for (let i = 0; i < blocks.length; i++) {
    if (blocks[i] && blocks[i].type === 'tool_use' && blocks[i].input && typeof blocks[i].input === 'object') return blocks[i].input;
  }
  let text = blocks.map(function (c) { return (c && c.text) || ''; }).join('');
  text = text.replace(/```(?:json)?/gi, '');
  const a = text.indexOf('{'), b = text.lastIndexOf('}');
  try { return JSON.parse(text.slice(a, b + 1)); }
  catch (e) {
    throw new Error(stop === 'max_tokens'
      ? 'the reply was cut off (max_tokens)'
      : 'the reply was not valid JSON (stop_reason: ' + stop + ')');
  }
}

function askClaude_(userRow, allMsgs, photoB64) {
  const key = PropertiesService.getScriptProperties().getProperty('ANTHROPIC_API_KEY');
  if (!key) throw fail_('ANTHROPIC_API_KEY is not set in Script Properties');

  // last ~10 entries before this one
  let upto = allMsgs.length;
  for (let i = 0; i < allMsgs.length; i++) if (allMsgs[i].id === userRow.id) { upto = i; break; }
  const hist = allMsgs.slice(Math.max(0, upto - 10), upto).map(function (m) {
    const d = localDate_(m.timestamp);
    if (m.role === 'me') return '[' + d + '] AJ wrote: ' + (m.text || '(photo)').slice(0, 600);
    const meta = parseMeta_(m.prayer_or_win_suggestion);
    if (meta && meta.error) return null;
    return '[' + d + '] Verses shown: ' + (m.verse_ref || '');
  }).filter(Boolean).join('\n');

  const prayers = rows_('Prayers').filter(function (p) { return p.status === 'praying'; })
    .map(function (p) { return '- ' + p.id + ': ' + p.title; }).join('\n');

  const shown = [];
  for (let i = allMsgs.length - 1; i >= 0 && shown.length < 40; i--) {
    if (allMsgs[i].role !== 'verse') continue;
    allMsgs[i].verse_ref.split(' | ').forEach(function (r) {
      if (r && shown.length < 40 && shown.indexOf(r) < 0) shown.push(r);
    });
  }

  const content = [];
  if (photoB64) {
    content.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: String(photoB64).replace(/^data:[^,]*,/, '') } });
  }
  content.push({
    type: 'text',
    text: 'RECENT ENTRIES (oldest first):\n' + (hist || '(none)') +
      '\n\nALREADY SHOWN (do not use these again):\n' + (shown.join('; ') || '(none)') +
      '\n\nOPEN PRAYERS:\n' + (prayers || '(none)') +
      '\n\nNEW ENTRY (' + today_() + '):\n' + (userRow.text || '(photo only)') +
      '\n\nAnswer by calling the reply_with_verses tool only.'
  });

  let resp;
  try {
    resp = UrlFetchApp.fetch('https://api.anthropic.com/v1/messages', {
      method: 'post', muteHttpExceptions: true, contentType: 'application/json',
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      payload: JSON.stringify({ model: MODEL, max_tokens: 1500, system: SYSTEM_PROMPT, tools: [REPLY_TOOL], tool_choice: { type: 'tool', name: 'reply_with_verses' }, messages: [{ role: 'user', content: content }] })
    });
  } catch (e) {
    throw fail_('could not reach the Anthropic API: ' + e.message);
  }
  const code = resp.getResponseCode();
  const body = resp.getContentText();
  if (code !== 200) {
    let detail = body.slice(0, 160);
    try { detail = JSON.parse(body).error.message; } catch (e) {}
    throw fail_('Anthropic API error ' + code + ': ' + detail);
  }
  let parsed;
  try { parsed = parseClaudeBody_(body); }
  catch (e) { throw fail_(e.message); }
  if (!parsed.verses || !parsed.verses.length) throw fail_('the reply had no verses');
  parsed.verses = parsed.verses.slice(0, 2).map(function (v) {
    return { ref: String(v.ref || '').trim(), text: String(v.text || '').trim(), translation: String(v.translation || '').trim() };
  }).filter(function (v) { return v.ref && v.text; });
  if (!parsed.verses.length) throw fail_('the reply had no usable verses');
  parsed.lang = parsed.lang === 'id' ? 'id' : 'en';
  exact_(parsed.verses, parsed.lang);
  const d = parsed.detect || {};
  if (['prayer_request', 'answered_prayer', 'big_win', 'small_win'].indexOf(d.type) < 0) d.type = 'none';
  d.title = String(d.title || '').slice(0, 120);
  d.matches_prayer_id = d.matches_prayer_id && d.matches_prayer_id !== 'null' ? String(d.matches_prayer_id) : null;
  parsed.detect = d;
  return parsed;
}

/* ------------------------------------------------------------------ */
/* Exact verse text                                                    */
/* ------------------------------------------------------------------ */

const TB_BOOKS = ('Kejadian|Keluaran|Imamat|Bilangan|Ulangan|Yosua|Hakim-hakim|Rut|1 Samuel|2 Samuel|1 Raja-raja|2 Raja-raja|' +
  '1 Tawarikh|2 Tawarikh|Ezra|Nehemia|Ester|Ayub|Mazmur|Amsal|Pengkhotbah|Kidung Agung|Yesaya|Yeremia|Ratapan|Yehezkiel|Daniel|' +
  'Hosea|Yoel|Amos|Obaja|Yunus|Mikha|Nahum|Habakuk|Zefanya|Hagai|Zakharia|Maleakhi|Matius|Markus|Lukas|Yohanes|Kisah Para Rasul|' +
  'Roma|1 Korintus|2 Korintus|Galatia|Efesus|Filipi|Kolose|1 Tesalonika|2 Tesalonika|1 Timotius|2 Timotius|Titus|Filemon|Ibrani|' +
  'Yakobus|1 Petrus|2 Petrus|1 Yohanes|2 Yohanes|3 Yohanes|Yudas|Wahyu').split('|');
const PSALMS = 19;

// Sets translation, text and checked on each verse. The wording passed in is only used
// to find the right psalm verse; it is never kept. Never throws.
function exact_(verses, lang) {
  const said = verses.map(function (v) { return v.text; });
  verses.forEach(function (v) { v.translation = lang === 'id' ? 'TB' : 'WEB'; v.text = ''; v.checked = false; });
  try {
    if (lang === 'id') exactTb_(verses, said);
    else exactWeb_(verses);
  } catch (e) { /* unchecked: only the reference is shown */ }
}

// Response bodies, '' for anything that failed.
function fetchEach_(urls) {
  if (!urls.length) return [];
  try {
    return UrlFetchApp.fetchAll(urls.map(function (u) { return { url: u, muteHttpExceptions: true }; }))
      .map(function (r) { return r.getResponseCode() === 200 ? r.getContentText() : ''; });
  } catch (e) {
    return urls.map(function () { return ''; });
  }
}

function clean_(s) { return String(s || '').replace(/\s+/g, ' ').trim(); }

// World English Bible from bible-api.com.
function exactWeb_(verses) {
  fetchEach_(verses.map(function (v) {
    return 'https://bible-api.com/' + encodeURIComponent(v.ref) + '?translation=web';
  })).forEach(function (body, i) {
    let t = '';
    try { t = clean_(JSON.parse(body).text); } catch (e) {}
    if (t) { verses[i].text = t; verses[i].checked = true; }
  });
}

function parseRef_(ref) {
  const m = String(ref).trim().match(/^(.+?)\s+(\d+):(\d+)(?:\s*[-–]\s*(\d+))?$/);
  if (!m) return null;
  const key = function (s) { return s.toLowerCase().replace(/[.\s]+/g, ''); };
  const name = key(m[1]) === 'kisahrasul' ? 'kisahpararasul' : key(m[1]);
  let book = 0;
  TB_BOOKS.forEach(function (b, i) { if (key(b) === name) book = i + 1; });
  const from = Number(m[3]), to = Number(m[4] || m[3]);
  if (!book || to < from || to - from > 200) return null;
  return { name: m[1], book: book, chap: Number(m[2]), from: from, to: to };
}

// SABDA XML to { 'chapter:verse' (printed TB numbering): text }.
// SABDA may number like English Bibles and put the printed number in the text as (34-2).
function parseSabda_(xml, chap) {
  const map = {};
  const c = (xml.match(/<chap>\s*(\d+)/) || [])[1] || chap;
  const ent = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", apos: "'" };
  function add(k, t) { t = clean_(t); if (t) map[k] = map[k] ? map[k] + ' ' + t : t; }
  (xml.match(/<verse>[\s\S]*?<\/verse>/g) || []).forEach(function (block) {
    const n = block.match(/<number>\s*(\d+)\s*<\/number>/), t = block.match(/<text>([\s\S]*?)<\/text>/);
    if (!n || !t) return;
    const parts = t[1].replace(/&(amp|lt|gt|quot|#39|apos);/g, function (_, e) { return ent[e]; })
      .split(/\((\d+)-(\d+)\)\s*/);
    add(c + ':' + n[1], parts[0]);
    for (let i = 1; i < parts.length; i += 3) add(parts[i] + ':' + parts[i + 1], parts[i + 2]);
  });
  return map;
}

function words_(s) {
  return String(s || '').toLowerCase().split(/[^a-z0-9]+/).filter(function (w, i, a) { return w && a.indexOf(w) === i; });
}

// Psalm headings count as a verse in TB, so a single psalm reference can be off by one or two.
function psalmVerse_(map, ref, said) {
  const mine = words_(said);
  function score(n) {
    const theirs = words_(map[ref.chap + ':' + n]);
    return mine.length ? mine.filter(function (w) { return theirs.indexOf(w) >= 0; }).length / mine.length : 0;
  }
  const given = score(ref.from);
  let best = ref.from, top = 0;
  [-1, 1, 2].forEach(function (d) {
    const s = score(ref.from + d);
    if (s > top) { top = s; best = ref.from + d; }
  });
  return top >= 0.5 && top - given >= 0.25 ? best : ref.from;
}

// Terjemahan Baru: SABDA first, bolls.life for whatever SABDA did not give.
function exactTb_(verses, said) {
  const refs = verses.map(function (v) { return parseRef_(v.ref); });
  const chapters = {};
  refs.forEach(function (p) {
    if (!p) return;
    const k = p.book + ':' + p.chap;
    const c = chapters[k] || (chapters[k] = { book: p.book, chap: p.chap, need: [], map: {} });
    for (let n = p.from; n <= p.to; n++) c.need.push(p.chap + ':' + n);
  });
  const list = Object.keys(chapters).map(function (k) { return chapters[k]; });
  fetchEach_(list.map(function (c) {
    const passage = TB_BOOKS[c.book - 1].toLowerCase() + ' ' + c.chap;
    return 'https://alkitab.sabda.org/api/passage.php?passage=' + encodeURIComponent(passage) + '&ver=tb';
  })).forEach(function (body, i) { list[i].map = parseSabda_(body, list[i].chap); });
  const rest = list.filter(function (c) { return c.need.some(function (k) { return !c.map[k]; }); });
  fetchEach_(rest.map(function (c) {
    return 'https://bolls.life/get-text/TB/' + c.book + '/' + c.chap + '/';
  })).forEach(function (body, i) {
    const c = rest[i];
    try {
      JSON.parse(body).forEach(function (x) {
        const k = c.chap + ':' + x.verse;
        const t = clean_(String(x.text || '').replace(/<[^>]*>/g, ' '));
        if (!c.map[k] && t) c.map[k] = t;
      });
    } catch (e) {}
  });
  refs.forEach(function (p, i) {
    if (!p) return;
    const map = chapters[p.book + ':' + p.chap].map;
    if (p.book === PSALMS && p.from === p.to) {
      const n = psalmVerse_(map, p, said[i]);
      if (n !== p.from) { p.from = p.to = n; verses[i].ref = p.name + ' ' + p.chap + ':' + n; }
    }
    const out = [];
    for (let n = p.from; n <= p.to; n++) {
      if (!map[p.chap + ':' + n]) return;
      out.push(map[p.chap + ':' + n]);
    }
    verses[i].text = out.join(' ');
    verses[i].checked = true;
  });
}

/* ------------------------------------------------------------------ */
/* Re-check stored verses (no AI call)                                 */
/* ------------------------------------------------------------------ */

function joinTexts_(verses) {
  return verses.map(function (v) { return v.text; }).filter(Boolean).join('\n\n');
}

function storedVerses_(row, meta) {
  if (meta.verses && meta.verses.length) return meta.verses;
  const texts = row.text.split('\n\n');
  return row.verse_ref.split(' | ').filter(Boolean).map(function (ref, i) {
    return { ref: ref, text: texts[i] || '', translation: row.lang === 'id' ? 'TB' : 'WEB' };
  });
}

function lookAgain_(row, old) {
  const fresh = old.map(function (v) { return { ref: v.ref, text: v.text }; });
  exact_(fresh, row.lang);
  return fresh;
}

function saveVerses_(row, meta, old, verses) {
  if (!meta.was && old.some(function (v) { return !('checked' in v); })) {
    meta.was = old.map(function (v) { return { ref: v.ref, text: v.text }; });
  }
  meta.verses = verses;
  const patch = {
    text: joinTexts_(verses),
    verse_ref: verses.map(function (v) { return v.ref; }).join(' | '),
    prayer_or_win_suggestion: JSON.stringify(meta)
  };
  update_('Messages', row._row, patch);
  Object.keys(patch).forEach(function (k) { row[k] = patch[k]; });
}

function recheckVerse_(req) {
  const row = findById_('Messages', req.verseId);
  if (!row || row.role !== 'verse') throw fail_('That reply was not found.');
  const meta = parseMeta_(row.prayer_or_win_suggestion) || {};
  if (meta.error) return { verse: msgOut_(row) };
  const old = storedVerses_(row, meta);
  const fresh = lookAgain_(row, old);
  const merged = old.map(function (v, i) { return fresh[i].checked ? fresh[i] : v; });
  if (fresh.some(function (v) { return v.checked; })) saveVerses_(row, meta, old, merged);
  const out = msgOut_(row);
  out.meta = meta;
  // failed lookups stay as stored; only the answer says they are unchecked
  meta.verses = merged.map(function (v) {
    return v.checked ? v : { ref: v.ref, text: v.text, translation: v.translation, checked: false };
  });
  return { verse: out };
}

function repairVerses_() {
  const cache = CacheService.getScriptCache();
  // rows that failed lately go to the back of the queue so they never block the others
  let failed = [];
  try { failed = JSON.parse(cache.get('repair_failed') || '[]'); } catch (e) {}
  const todo = [];
  rows_('Messages').forEach(function (row) {
    if (row.role !== 'verse') return;
    const meta = parseMeta_(row.prayer_or_win_suggestion) || {};
    if (meta.error) return;
    const old = storedVerses_(row, meta);
    if (old.some(function (v) { return !('checked' in v); })) todo.push({ row: row, meta: meta, old: old });
  });
  todo.sort(function (a, b) { return failed.indexOf(a.row.id) - failed.indexOf(b.row.id); });
  let fixed = 0;
  todo.slice(0, 8).forEach(function (t) {
    const fresh = lookAgain_(t.row, t.old);
    failed = failed.filter(function (id) { return id !== t.row.id; });
    if (!t.old.every(function (v, i) { return 'checked' in v || fresh[i].checked; })) { failed.push(t.row.id); return; }
    saveVerses_(t.row, t.meta, t.old, t.old.map(function (v, i) { return 'checked' in v ? v : fresh[i]; }));
    fixed++;
  });
  cache.put('repair_failed', JSON.stringify(failed.slice(-500)), 21600);
  return { fixed: fixed, remaining: todo.length - fixed };
}

/* ------------------------------------------------------------------ */
/* Auto filing + undo                                                  */
/* ------------------------------------------------------------------ */

function applyDetect_(detect, userRow) {
  const t = detect.type;
  const day = localDate_(userRow.timestamp); // the day it was written, even if filed on a later retry
  const title = detect.title || String(userRow.text || '').slice(0, 60) || 'Photo';
  if (t === 'answered_prayer') {
    const open = detect.matches_prayer_id ? findById_('Prayers', detect.matches_prayer_id) : null;
    if (open && open.status === 'praying') {
      update_('Prayers', open._row, { status: 'answered', answered_date: day, answer_note: userRow.text });
      return { kind: 'prayer_answered', prayerId: open.id, created: false, label: 'Answered prayers' };
    }
    const id = newId_();
    append_('Prayers', {
      id: id, created: userRow.timestamp, title: title, detail: '', status: 'answered',
      answered_date: day, answer_note: userRow.text, source_msg_id: userRow.id
    });
    return { kind: 'prayer_answered', prayerId: id, created: true, label: 'Answered prayers' };
  }
  if (t === 'big_win' || t === 'small_win') {
    const id = newId_();
    const size = t === 'big_win' ? 'big' : 'small';
    append_('Wins', { id: id, date: day, size: size, title: title, note: userRow.text, photo_id: userRow.photo_id || '', source_msg_id: userRow.id });
    return { kind: 'win', winId: id, label: size === 'big' ? 'Big wins' : 'Small wins' };
  }
  return null;
}

function undo_(req) {
  const row = findById_('Messages', req.verseId);
  if (!row) throw fail_('That reply was not found.');
  const meta = parseMeta_(row.prayer_or_win_suggestion) || {};
  const ap = meta.applied;
  if (!ap) return { meta: meta };
  if (ap.kind === 'prayer_answered') {
    if (ap.created) { const p = findById_('Prayers', ap.prayerId); if (p) sheet_('Prayers').deleteRow(p._row); }
    else {
      const p = findById_('Prayers', ap.prayerId);
      if (p) update_('Prayers', p._row, { status: 'praying', answered_date: '', answer_note: '' });
    }
  } else if (ap.kind === 'win') {
    const w = findById_('Wins', ap.winId); if (w) sheet_('Wins').deleteRow(w._row);
  } else if (ap.kind === 'prayer_added') {
    const p = findById_('Prayers', ap.prayerId); if (p) sheet_('Prayers').deleteRow(p._row);
  }
  meta.applied = null;
  meta.undone = true;
  update_('Messages', row._row, { prayer_or_win_suggestion: JSON.stringify(meta) });
  return { meta: meta };
}

function addPrayerFromSuggestion_(req) {
  const row = findById_('Messages', req.verseId);
  if (!row) throw fail_('That reply was not found.');
  const meta = parseMeta_(row.prayer_or_win_suggestion) || {};
  const user = findById_('Messages', meta.reply_to);
  const id = newId_();
  append_('Prayers', {
    id: id, created: new Date().toISOString(),
    title: String(req.title || (meta.detect && meta.detect.title) || 'Prayer').slice(0, 120),
    detail: '', status: 'praying', answered_date: '', answer_note: '',
    source_msg_id: meta.reply_to || ''
  });
  meta.applied = { kind: 'prayer_added', prayerId: id, label: 'Prayers' };
  update_('Messages', row._row, { prayer_or_win_suggestion: JSON.stringify(meta) });
  return { meta: meta };
}

/* ------------------------------------------------------------------ */
/* Prayers and wins                                                    */
/* ------------------------------------------------------------------ */

function pOut_(r) {
  return { id: r.id, created: r.created, title: r.title, detail: r.detail, status: r.status,
    answered_date: r.answered_date, answer_note: r.answer_note, source_msg_id: r.source_msg_id,
    due: r.due || '', history: history_(r.history) };
}
function history_(s) {
  const list = parseMeta_(s);
  return Array.isArray(list) ? list : [];
}
// The history column with one more event; due is what it was before the event.
function event_(r, kind, note) {
  return JSON.stringify(history_(r.history).concat({ on: today_(), kind: kind, due: r.due, note: String(note || '').trim() }));
}
function due_(v) {
  const s = String(v || '');
  if (s && !/^\d{4}-\d{2}-\d{2}$/.test(s)) throw fail_('That date could not be read. Pick it again.');
  return s;
}
function wOut_(r) {
  return { id: r.id, date: r.date, size: r.size, title: r.title, note: r.note, photo_id: r.photo_id, source_msg_id: r.source_msg_id };
}

function getLists_() {
  return { prayers: rows_('Prayers').map(pOut_), wins: rows_('Wins').map(wOut_), v: 3 };
}

function savePrayer_(req) {
  const title = String(req.title || '').trim();
  if (!title) throw fail_('Give the prayer a title.');
  const patch = { title: title, detail: String(req.detail || '') };
  if (req.due !== undefined) { patch.due = due_(req.due); heads_('Prayers'); }
  if (req.id) {
    const r = findById_('Prayers', req.id);
    if (!r) throw fail_('That prayer was not found.');
    update_('Prayers', r._row, patch);
    return pOut_(findById_('Prayers', req.id));
  }
  const rec = { id: newId_(), created: new Date().toISOString(), title: title, detail: String(req.detail || ''),
    status: 'praying', answered_date: '', answer_note: '', source_msg_id: '', due: patch.due || '' };
  append_('Prayers', rec);
  return pOut_(rec);
}

function answerPrayer_(req) {
  const r = findById_('Prayers', req.id);
  if (!r) throw fail_('That prayer was not found.');
  update_('Prayers', r._row, { status: 'answered', answered_date: req.date || today_(), answer_note: String(req.note || '') });
  return pOut_(findById_('Prayers', req.id));
}

function reopenPrayer_(req) {
  const r = findById_('Prayers', req.id);
  if (!r) throw fail_('That prayer was not found.');
  const patch = { status: 'praying', answered_date: '', answer_note: '' };
  if (r.status === 'laid') {
    heads_('Prayers');
    patch.due = '';
    patch.history = event_(r, 'picked');
  }
  update_('Prayers', r._row, patch);
  return pOut_(findById_('Prayers', req.id));
}

// He either keeps praying (with a new date or none) or lays it down.
function passPrayer_(req) {
  const r = findById_('Prayers', req.id);
  if (!r) throw fail_('That prayer was not found.');
  if (req.choice !== 'keep' && req.choice !== 'lay') throw fail_('Choose to keep praying or to lay it down.');
  if (r.status !== 'praying') throw fail_('That prayer is no longer in Praying.');
  const keep = req.choice === 'keep';
  const patch = { status: keep ? 'praying' : 'laid', due: keep ? due_(req.due) : r.due, history: event_(r, keep ? 'kept' : 'laid', req.note) };
  heads_('Prayers');
  update_('Prayers', r._row, patch);
  return pOut_(findById_('Prayers', req.id));
}

function deletePrayer_(req) { deleteById_('Prayers', req.id); return { deleted: true }; }

function saveWin_(req) {
  const title = String(req.title || '').trim();
  if (!title) throw fail_('Give the win a title.');
  const size = req.size === 'big' ? 'big' : 'small';
  let photoId = '';
  if (req.photo) {
    try { photoId = saveImage_(req.photo, 'win'); }
    catch (e) { throw fail_('The photo could not be saved to Drive (' + e.message + ').'); }
  }
  if (req.id) {
    const r = findById_('Wins', req.id);
    if (!r) throw fail_('That win was not found.');
    const patch = { title: title, note: String(req.note || ''), size: size, date: req.date || r.date };
    if (photoId) patch.photo_id = photoId;
    update_('Wins', r._row, patch);
    return wOut_(findById_('Wins', req.id));
  }
  const rec = { id: newId_(), date: req.date || today_(), size: size, title: title, note: String(req.note || ''), photo_id: photoId, source_msg_id: '' };
  append_('Wins', rec);
  return wOut_(rec);
}

function deleteWin_(req) { deleteById_('Wins', req.id); return { deleted: true }; }

/* ------------------------------------------------------------------ */
/* Photos                                                              */
/* ------------------------------------------------------------------ */

function photoBase64_(photoId) {
  const file = DriveApp.getFileById(photoId);
  let inFolder = false;
  const parents = file.getParents();
  while (parents.hasNext()) { if (parents.next().getId() === PHOTOS_FOLDER_ID) inFolder = true; }
  if (!inFolder) throw fail_('That file is not an Abba photo.');
  const blob = file.getBlob();
  return { mime: blob.getContentType() || 'image/jpeg', base64: Utilities.base64Encode(blob.getBytes()) };
}

function getPhoto_(req) {
  if (!req.photoId) throw fail_('No photo id.');
  return photoBase64_(req.photoId);
}

/* ------------------------------------------------------------------ */
/* Search and On this day                                              */
/* ------------------------------------------------------------------ */

function search_(req) {
  const q = String(req.q || '').trim().toLowerCase();
  if (q.length < 2) return { results: [] };
  const out = [];
  const all = rows_('Messages');
  for (let i = all.length - 1; i >= 0 && out.length < 40; i--) {
    const m = all[i];
    const hay = (m.text + ' ' + m.verse_ref).toLowerCase();
    if (hay.indexOf(q) >= 0) out.push(msgOut_(m));
  }
  return { results: out };
}

function onThisDay_(req) {
  const today = String(req.date || today_());
  const parts = today.split('-').map(Number);
  const out = [];
  rows_('Messages').forEach(function (m) {
    if (m.role !== 'me') return;
    const d = localDate_(m.timestamp);
    if (d >= today) return;
    const p = d.split('-').map(Number);
    if (p[2] === parts[2]) out.push({ id: m.id, date: d, text: m.text, photo_id: m.photo_id });
  });
  // whole years first (newest year first), then months (newest first)
  const md = today.slice(5);
  out.sort(function (a, b) {
    return ((b.date.slice(5) === md) - (a.date.slice(5) === md)) || (a.date < b.date ? 1 : -1);
  });
  const seen = {};
  const picked = out.filter(function (x) { if (seen[x.date] >= 2) return false; seen[x.date] = (seen[x.date] || 0) + 1; return true; });
  return { entries: picked.slice(0, 6) };
}
