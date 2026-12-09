/**
 * Abba backend (Google Apps Script web app)
 *
 * Deploy: Extensions > Apps Script (or a standalone script) > paste this file.
 * Project settings: set time zone to Asia/Jakarta (or yours).
 * Script Properties (Project Settings > Script Properties):
 *   ANTHROPIC_API_KEY  your Anthropic API key
 *   SETUP_CODE         a long secret code you type once on each new device
 * Run setup() once from the editor, then Deploy > New deployment > Web app:
 *   Execute as: Me, Who has access: Anyone. Paste the /exec URL into Abba.
 *
 * Secrets live ONLY in Script Properties. Device tokens are never stored raw:
 * only their SHA-256 hashes are kept (Script Property TOKEN_HASHES).
 */

const SHEET_ID = '1fwvgmnRr7QIULYJ6HnTmd7n1h5aIOVSnugFAR4wRxHw';
const PHOTOS_FOLDER_ID = '1joa81xFTFNPvVDvy1s6ItFBGkLNT0CGr';
const MODEL = 'claude-haiku-5-5';
const MAX_DEVICES = 10;

const HEADERS = {
  Messages: ['id', 'timestamp', 'role', 'text', 'photo_id', 'lang', 'verse_ref', 'prayer_or_win_suggestion'],
  Prayers: ['id', 'created', 'title', 'detail', 'status', 'answered_date', 'answer_note', 'source_msg_id'],
  Wins: ['id', 'date', 'size', 'title', 'note', 'photo_id', 'source_msg_id'],
  Auth: ['credential_id', 'public_key', 'created', 'device']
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
    const have = sh.getRange(1, 1, 1, want.length).getValues()[0];
    const empty = have.every(function (v) { return v === ''; });
    if (empty) {
      sh.getRange(1, 1, 1, want.length).setValues([want]);
      Logger.log('Wrote headers for ' + name);
    } else if (have.join('|') !== want.join('|')) {
      problems.push('Tab ' + name + ' has different headers than expected: ' + have.join(', '));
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
  if (problems.length) {
    Logger.log('SETUP INCOMPLETE:\n- ' + problems.join('\n- '));
  } else {
    Logger.log('Abba setup OK. Now Deploy > New deployment > Web app (Execute as: Me, Access: Anyone) and paste the /exec URL into the app.');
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
  if (action === 'enroll') return enroll_(req);
  if (!tokenValid_(req.token)) throw fail_('This device is not authorised. Set it up again.', 'auth');
  const lockedActions = {
    sendMessage: 1, retryVerse: 1, savePrayer: 1, answerPrayer: 1, reopenPrayer: 1, deletePrayer: 1,
    saveWin: 1, deleteWin: 1, undo: 1, addPrayerFromSuggestion: 1, registerPasskey: 1
  };
  const fn = {
    ping: function () { return { pong: true }; },
    registerPasskey: registerPasskey_,
    getMessages: getMessages_,
    getMessage: getMessage_,
    sendMessage: sendMessage_,
    retryVerse: retryVerse_,
    getLists: getLists_,
    savePrayer: savePrayer_,
    answerPrayer: answerPrayer_,
    reopenPrayer: reopenPrayer_,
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
  if (lockedActions[action]) {
    const lock = LockService.getScriptLock();
    lock.waitLock(30000);
    try { return fn(req); } finally { lock.releaseLock(); }
  }
  return fn(req);
}

/* ------------------------------------------------------------------ */
/* Auth                                                                */
/* ------------------------------------------------------------------ */

function sha256_(s) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8)
    .map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
}

function tokenHashes_() {
  try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('TOKEN_HASHES') || '[]'); }
  catch (e) { return []; }
}

function tokenValid_(token) {
  if (!token || typeof token !== 'string' || token.length < 40) return false;
  const h = sha256_(token);
  return tokenHashes_().some(function (x) { return x.h === h; });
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
  const list = tokenHashes_();
  list.push({ h: sha256_(token), device: String(req.device || '').slice(0, 80), created: new Date().toISOString() });
  while (list.length > MAX_DEVICES) list.shift();
  props.setProperty('TOKEN_HASHES', JSON.stringify(list));
  return { token: token };
}

function registerPasskey_(req) {
  append_('Auth', {
    credential_id: String(req.credentialId || ''),
    public_key: String(req.publicKey || ''),
    created: new Date().toISOString(),
    device: String(req.device || '').slice(0, 80)
  });
  return { saved: true };
}

/* ------------------------------------------------------------------ */
/* Sheet helpers                                                       */
/* ------------------------------------------------------------------ */

function sheet_(name) {
  const sh = SpreadsheetApp.openById(SHEET_ID).getSheetByName(name);
  if (!sh) throw fail_('Tab "' + name + '" is missing. Run setup() in Apps Script.');
  return sh;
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
  }
  const out = { message: msgOut_(row) };
  out.verse = makeVerse_(row, req.photo || null);
  return out;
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
  let verseRow;
  try {
    let b64 = photoB64;
    if (!b64 && userRow.photo_id) { try { b64 = photoBase64_(userRow.photo_id).base64; } catch (e) { b64 = null; } }
    const res = askClaude_(userRow, all, b64);
    const detect = res.detect || { type: 'none' };
    const meta = { reply_to: userRow.id, verses: res.verses, detect: detect, applied: null, undone: false };
    verseRow = {
      id: existing ? existing.id : newId_(), timestamp: new Date().toISOString(), role: 'verse',
      text: res.verses.map(function (v) { return v.text; }).join('\n\n'),
      photo_id: '', lang: res.lang,
      verse_ref: res.verses.map(function (v) { return v.ref; }).join(' | '),
      prayer_or_win_suggestion: ''
    };
    meta.applied = applyDetect_(detect, userRow);
    verseRow.prayer_or_win_suggestion = JSON.stringify(meta);
    update_('Messages', findById_('Messages', userRow.id)._row, { lang: res.lang });
  } catch (err) {
    verseRow = {
      id: existing ? existing.id : newId_(), timestamp: new Date().toISOString(), role: 'verse',
      text: '', photo_id: '', lang: '', verse_ref: '',
      prayer_or_win_suggestion: JSON.stringify({ reply_to: userRow.id, error: String((err && err.message) || err).slice(0, 300) })
    };
  }
  if (existing) update_('Messages', existing._row, verseRow);
  else append_('Messages', verseRow);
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
  '2. Reply ONLY with 1 or 2 Bible verses that fit what he wrote and strengthen him (comfort, hope, wisdom, thanksgiving, repentance, as fits). Prefer verses that are not the same as ones shown to him recently.',
  '3. Language: if his entry is mainly Indonesian, use the Indonesian Terjemahan Baru (TB) and Indonesian book names (for example "Matius 11:28", "Mazmur 23:1-3"). If mainly English, use English and English book names (for example "Matthew 11:28") and the World English Bible wording. If the entry is a photo with no text, use English.',
  '4. Quote verses exactly as written in that translation. If you are not sure of the exact wording, pick a different, well-known verse you are sure of. Keep each quotation to at most 3 verses.',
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

  const content = [];
  if (photoB64) {
    content.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: String(photoB64).replace(/^data:[^,]*,/, '') } });
  }
  content.push({
    type: 'text',
    text: 'RECENT ENTRIES (oldest first):\n' + (hist || '(none)') +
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
  try { console.log(String(body).slice(0, 500)); } catch (e) {}
  Logger.log(String(body).slice(0, 500));
  let parsed;
  try { parsed = parseClaudeBody_(body); }
  catch (e) { throw fail_(e.message); }
  if (!parsed.verses || !parsed.verses.length) throw fail_('the reply had no verses');
  parsed.verses = parsed.verses.slice(0, 2).map(function (v) {
    return { ref: String(v.ref || '').trim(), text: String(v.text || '').trim(), translation: String(v.translation || '').trim() };
  }).filter(function (v) { return v.ref && v.text; });
  if (!parsed.verses.length) throw fail_('the reply had no usable verses');
  parsed.lang = parsed.lang === 'id' ? 'id' : 'en';
  if (parsed.lang === 'en') exactWeb_(parsed.verses);
  else parsed.verses.forEach(function (v) { v.translation = 'TB'; });
  const d = parsed.detect || {};
  if (['prayer_request', 'answered_prayer', 'big_win', 'small_win'].indexOf(d.type) < 0) d.type = 'none';
  d.title = String(d.title || '').slice(0, 120);
  d.matches_prayer_id = d.matches_prayer_id && d.matches_prayer_id !== 'null' ? String(d.matches_prayer_id) : null;
  parsed.detect = d;
  return parsed;
}

// Replace model text with the exact World English Bible text when bible-api.com answers.
function exactWeb_(verses) {
  verses.forEach(function (v) { v.translation = 'WEB'; });
  try {
    const reqs = verses.map(function (v) {
      return { url: 'https://bible-api.com/' + encodeURIComponent(v.ref) + '?translation=web', muteHttpExceptions: true };
    });
    const res = UrlFetchApp.fetchAll(reqs);
    res.forEach(function (r, i) {
      if (r.getResponseCode() !== 200) return;
      const j = JSON.parse(r.getContentText());
      const t = String(j.text || '').replace(/\s+/g, ' ').trim();
      if (t) verses[i].text = t;
    });
  } catch (e) { /* keep the model's text */ }
}

/* ------------------------------------------------------------------ */
/* Auto filing + undo                                                  */
/* ------------------------------------------------------------------ */

function applyDetect_(detect, userRow) {
  const t = detect.type;
  const title = detect.title || String(userRow.text || '').slice(0, 60) || 'Photo';
  if (t === 'answered_prayer') {
    const open = detect.matches_prayer_id ? findById_('Prayers', detect.matches_prayer_id) : null;
    if (open && open.status === 'praying') {
      update_('Prayers', open._row, { status: 'answered', answered_date: today_(), answer_note: userRow.text });
      return { kind: 'prayer_answered', prayerId: open.id, created: false, label: 'Answered prayers' };
    }
    const id = newId_();
    append_('Prayers', {
      id: id, created: userRow.timestamp, title: title, detail: '', status: 'answered',
      answered_date: today_(), answer_note: userRow.text, source_msg_id: userRow.id
    });
    return { kind: 'prayer_answered', prayerId: id, created: true, label: 'Answered prayers' };
  }
  if (t === 'big_win' || t === 'small_win') {
    const id = newId_();
    const size = t === 'big_win' ? 'big' : 'small';
    append_('Wins', { id: id, date: today_(), size: size, title: title, note: userRow.text, photo_id: userRow.photo_id || '', source_msg_id: userRow.id });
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
    answered_date: r.answered_date, answer_note: r.answer_note, source_msg_id: r.source_msg_id };
}
function wOut_(r) {
  return { id: r.id, date: r.date, size: r.size, title: r.title, note: r.note, photo_id: r.photo_id, source_msg_id: r.source_msg_id };
}

function getLists_() {
  return { prayers: rows_('Prayers').map(pOut_), wins: rows_('Wins').map(wOut_) };
}

function savePrayer_(req) {
  const title = String(req.title || '').trim();
  if (!title) throw fail_('Give the prayer a title.');
  if (req.id) {
    const r = findById_('Prayers', req.id);
    if (!r) throw fail_('That prayer was not found.');
    update_('Prayers', r._row, { title: title, detail: String(req.detail || '') });
    return pOut_(findById_('Prayers', req.id));
  }
  const rec = { id: newId_(), created: new Date().toISOString(), title: title, detail: String(req.detail || ''),
    status: 'praying', answered_date: '', answer_note: '', source_msg_id: '' };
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
  update_('Prayers', r._row, { status: 'praying', answered_date: '', answer_note: '' });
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
    const sameDay = p[2] === parts[2];
    const sameMonthDay = p[1] === parts[1] && p[2] === parts[2];
    if (sameDay || sameMonthDay) out.push({ id: m.id, date: d, text: m.text, photo_id: m.photo_id });
  });
  out.sort(function (a, b) { return a.date < b.date ? 1 : -1; });
  const seen = {};
  const picked = out.filter(function (x) { if (seen[x.date] >= 2) return false; seen[x.date] = (seen[x.date] || 0) + 1; return true; });
  return { entries: picked.slice(0, 6) };
}
