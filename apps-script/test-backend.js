// Run: node apps-script/test-backend.js
const fs = require('fs'), vm = require('vm'), crypto = require('crypto'), assert = require('assert');

// --- compact Apps Script mock ---
function sheet() {
  const d = [];
  return { d,
    getLastRow() { let n = d.length; while (n && !(d[n - 1] || []).some(x => x !== '' && x !== undefined)) n--; return n; },
    getMaxRows: () => 1000, setFrozenRows() {}, deleteRow(n) { d.splice(n - 1, 1); },
    getRange(r, c, nr = 1, nc = 1) {
      const o = {
        getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => (d[r - 1 + i] || [])[c - 1 + j] ?? '')),
        setValues(v) { v.forEach((row, i) => { d[r - 1 + i] = d[r - 1 + i] || []; row.forEach((x, j) => { d[r - 1 + i][c - 1 + j] = x; }); }); return o; },
        setValue(x) { d[r - 1] = d[r - 1] || []; d[r - 1][c - 1] = x; return o; },
        setNumberFormat: () => o, setFontWeight: () => o
      };
      return o;
    } };
}
const G = { sheets: {}, props: { ANTHROPIC_API_KEY: 'k', SETUP_CODE: 'code123' }, cache: {}, propFail: false, logs: [], trashed: [], photos: 0,
  sabda: {}, bolls: {}, web: {}, urls: [], reply: null, payload: null };
const resp = (code, body) => ({ getResponseCode: () => code, getContentText: () => body });
function get(url) {
  G.urls.push(url);
  let key, hit;
  if (url.includes('sabda')) { key = decodeURIComponent(url.match(/passage=([^&]+)/)[1]); hit = G.sabda[key]; }
  else if (url.includes('bolls')) { key = url.split('/TB/')[1]; hit = G.bolls[key]; }
  else { key = decodeURIComponent(url.match(/\.com\/([^?]+)/)[1]); hit = G.web[key] && JSON.stringify({ text: G.web[key] }); }
  return hit ? resp(200, hit) : resp(500, '');
}
const log = x => G.logs.push(String(x));
const ctx = { console: { log }, Logger: { log }, Date, JSON, Math, String, Number, Object, Array,
  PropertiesService: { getScriptProperties: () => ({
    getProperty: k => { if (G.propFail && k === 'TOKEN_HASHES') throw new Error('Service error'); return G.props[k] ?? null; },
    setProperty: (k, v) => { G.props[k] = v; } }) },
  CacheService: { getScriptCache: () => ({ get: k => G.cache[k] ?? null, put: (k, v) => { G.cache[k] = v; } }) },
  LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
  Session: { getScriptTimeZone: () => 'Asia/Jakarta' },
  SpreadsheetApp: { openById: () => ({ getSheetByName: n => G.sheets[n] || null, insertSheet: n => (G.sheets[n] = sheet()) }) },
  DriveApp: { getFolderById: () => ({ getName: () => 'p', createFile: () => { const id = 'photo' + (++G.photos); return { getId: () => id }; } }),
    getFileById: id => ({ setTrashed: () => G.trashed.push(id), getParents: () => { throw new Error('no'); } }) },
  Utilities: { DigestAlgorithm: {}, Charset: {}, getUuid: () => crypto.randomUUID(), newBlob: () => ({}), base64Decode: () => [],
    computeDigest: (_, s) => [...crypto.createHash('sha256').update(s).digest()],
    formatDate: d => new Date(+d + 7 * 36e5).toISOString().slice(0, 10) },
  ContentService: { MimeType: {}, createTextOutput: s => ({ s, setMimeType() { return this; } }) },
  UrlFetchApp: {
    fetch: (u, o) => { G.payload = JSON.parse(o.payload); if (!G.reply) return resp(529, 'down');
      return resp(200, JSON.stringify({ stop_reason: 'tool_use', content: [{ type: 'tool_use', input: G.reply() }] })); },
    fetchAll: rs => rs.map(r => get(r.url))
  }
};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(__dirname + '/Code.gs', 'utf8'), ctx);
ctx.setup();
assert(!G.sheets.Auth);

const post = o => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(o) } }).s);
const enroll = device => post({ action: 'enroll', code: 'code123', device }).data.token;
const token = enroll('iPhone');
const as = t => (action, p = {}) => post({ action, token: t, ...p });
let call = as(token);
const ok = (a, p) => { const r = call(a, p); assert(r.ok, a + ': ' + r.error); return r.data; };
ok('registerPasskey', { device: 'iPhone' });

const none = { type: 'none', title: '', matches_prayer_id: null };
const answer = (lang, ref, text, detect = none) => () => ({ lang, verses: [{ ref, text, translation: 'x' }], detect });
let n = 0;
const send = (text, extra = {}) => ok('sendMessage', { text, clientId: 'client' + (1000 + ++n), ...extra });
const tab = name => G.sheets[name].d.slice(1);
const verseOf = r => r.verse.meta.verses[0];

// --- TB lookup (SABDA shape) ---
const v = (num, text, title) => `<verse><number>${num}</number>${title ? `<title>${title}</title>` : ''}<text>${text}</text></verse>`;
const xml = (chap, verses) => `<?xml version="1.0"?><bible><title>t</title><book name="Mazmur"><book_id>19</book_id><title>Mazmur</title><chapter><chap>${chap}</chap><verses>${verses}</verses></chapter></book></bible>`;
G.sabda['mazmur 34'] = xml(34,
  v(1, 'Dari Daud, ketika ia pura-pura tidak waras. (34-2) Aku hendak memuji TUHAN pada segala waktu;', 'Dalam perlindungan TUHAN') +
  v(17, '(34-18) Apabila orang-orang benar itu berseru-seru, maka TUHAN mendengar.') +
  v(18, '(34-19) TUHAN itu dekat kepada orang-orang yang patah hati, &amp; Ia menyelamatkan orang-orang yang remuk jiwanya.') +
  v(19, '(34-20) Kemalangan orang benar banyak, tetapi TUHAN melepaskan dia dari semuanya itu;') +
  v(20, '(34-21) Ia melindungi segala tulangnya, tidak satu pun yang patah.'));

G.reply = answer('id', 'Mazmur 34:19', 'Kemalangan orang benar banyak, tetapi TUHAN melepaskan dia dari semuanya itu');
let r = send('berat sekali');
assert.deepStrictEqual(verseOf(r), { ref: 'Mazmur 34:20', text: 'Kemalangan orang benar banyak, tetapi TUHAN melepaskan dia dari semuanya itu;', translation: 'TB', checked: true });
assert.strictEqual(r.verse.verse_ref, 'Mazmur 34:20');
G.reply = answer('id', 'Mazmur 34:1-2', 'salah');
assert.strictEqual(verseOf(send('a')).text, 'Dari Daud, ketika ia pura-pura tidak waras. Aku hendak memuji TUHAN pada segala waktu;');
assert(G.payload.messages[0].content[0].text.includes('ALREADY SHOWN (do not use these again):\nMazmur 34:20'));
G.reply = answer('id', 'Mazmur 34:19', 'x');
assert(verseOf(send('a2')).text.includes('& Ia menyelamatkan'));
G.reply = answer('id', 'Mazmur 34:21-25', 'x');
assert.deepStrictEqual([verseOf(send('a3')).checked, verseOf(send('a4')).text], [false, '']);

// SABDA down: bolls backup. Both down: reference only.
G.bolls['40/11/'] = JSON.stringify([{ pk: 1, verse: 28, text: 'Marilah <i>kepada-Ku</i>' }]);
G.reply = answer('id', 'Matius 11:28', 'TEKS KARANGAN');
assert.deepStrictEqual(verseOf(send('b')), { ref: 'Matius 11:28', text: 'Marilah kepada-Ku', translation: 'TB', checked: true });
delete G.bolls['40/11/'];
r = send('c');
assert.deepStrictEqual(verseOf(r), { ref: 'Matius 11:28', text: '', translation: 'TB', checked: false });
assert.strictEqual(r.verse.text, '');
G.bolls['44/2/'] = '[{"verse":1,"text":"Ketika tiba hari Pentakosta"}]';
G.reply = answer('id', 'Kisah Rasul 2:1', 'x');
assert.strictEqual(verseOf(send('c2')).checked, true);

// English
G.reply = answer('en', 'Psalm 200:1', 'made up words');
assert.deepStrictEqual(verseOf(send('d')), { ref: 'Psalm 200:1', text: '', translation: 'WEB', checked: false });
G.web['Psalm 46:1'] = 'God is our refuge\n and strength.';
G.reply = answer('en', 'Psalm 46:1', 'wrong');
assert.deepStrictEqual(verseOf(send('e')), { ref: 'Psalm 46:1', text: 'God is our refuge and strength.', translation: 'WEB', checked: true });

// --- recheck ---
G.reply = answer('id', 'Yohanes 3:16', 'karangan');
const late = send('f').verse;
let re = ok('recheckVerse', { verseId: late.id }).verse;
assert.deepStrictEqual([re.meta.verses[0].checked, re.text], [false, '']);
G.bolls['43/3/'] = '[{"verse":16,"text":"Karena begitu besar kasih Allah"}]';
re = ok('recheckVerse', { verseId: late.id }).verse;
assert.deepStrictEqual([re.meta.verses[0].checked, re.text, re.meta.reply_to], [true, 'Karena begitu besar kasih Allah', late.meta.reply_to]);

// --- repairVerses ---
const M = G.sheets.Messages.d;
const oldRow = (id, ref, text, extra = {}) => M.push([id, '2026-01-01T00:00:00.000Z', 'verse', text, '', 'id', ref,
  JSON.stringify({ reply_to: 'zz', applied: null, keep: 1, ...extra })]);
M.splice(1); // only old rows
for (let i = 0; i < 9; i++) oldRow('bad' + i, 'Ayub 1:1', 'lama');
oldRow('good1', 'Yohanes 3:16', 'kata lama', { verses: [{ ref: 'Yohanes 3:16', text: 'kata lama', translation: 'TB' }] });
oldRow('err1', '', '', { error: 'x' });
assert.deepStrictEqual(ok('repairVerses'), { fixed: 0, remaining: 10 });
const badBefore = JSON.stringify(M[1]);
assert.deepStrictEqual(ok('repairVerses'), { fixed: 1, remaining: 9 }); // failing rows do not block
assert.strictEqual(JSON.stringify(M[1]), badBefore);
const good = M.find(x => x[0] === 'good1'), meta = JSON.parse(good[7]);
assert.strictEqual(good[3], 'Karena begitu besar kasih Allah');
assert.deepStrictEqual(meta.was, [{ ref: 'Yohanes 3:16', text: 'kata lama' }]);
assert.deepStrictEqual([meta.keep, meta.verses[0].checked], [1, true]);

// --- props hiccup ---
const hashes = G.props.TOKEN_HASHES;
G.propFail = true;
for (const res of [call('getLists'), post({ action: 'enroll', code: 'code123', device: 'x' })]) {
  assert(!res.ok && !res.code && /could not check this device/.test(res.error));
}
G.propFail = false;
G.props.TOKEN_HASHES = '{broken';
assert(!call('getLists').code);
assert.strictEqual(G.props.TOKEN_HASHES, '{broken');
G.props.TOKEN_HASHES = hashes;
assert.strictEqual(ok('getLists').v, 2);

// --- devices ---
for (let i = 0; i < 9; i++) as(enroll('d' + i))('registerPasskey'); // 10 confirmed
for (let i = 0; i < 10; i++) enroll('cancelled');
assert.strictEqual(ok('listDevices').devices.length, 10); // first device still in
const tk = enroll('iPad');
assert(as(tk)('getLists').ok);
const list = JSON.parse(G.props.TOKEN_HASHES);
list[list.length - 1].pending = new Date(Date.now() - 16 * 60000).toISOString();
G.props.TOKEN_HASHES = JSON.stringify(list);
assert.strictEqual(as(tk)('getLists').code, 'auth');
assert.strictEqual(as(tk)('registerPasskey').code, 'auth');
let devs = ok('listDevices').devices;
assert.strictEqual(devs.filter(d => d.current).length, 1);
const me = devs.find(d => d.current), other = devs.find(d => !d.current);
assert.strictEqual(me.id.length, 12);
assert(!call('removeDevice', { id: me.id }).ok);
devs = ok('removeDevice', { id: other.id }).devices;
assert(devs.length === 9 && !devs.some(d => d.id === other.id));
assert(!call('ping').ok);
// the limit applies when a device is confirmed
as(enroll('n1'))('registerPasskey'); as(enroll('n2'))('registerPasskey');
assert.strictEqual(JSON.parse(G.props.TOKEN_HASHES).filter(x => !x.pending).length, 10);
assert.strictEqual(call('getLists').code, 'auth'); // oldest confirmed made room
call = as(enroll('iPhone'));
ok('registerPasskey');

// --- filing and undo ---
M.splice(1);
ok('savePrayer', { title: 'Neighbour' });
const open = ok('savePrayer', { title: 'Job' });
ok('saveWin', { title: 'Other win' });
const snapshot = () => JSON.stringify([tab('Prayers'), tab('Wins')]);
for (const detect of [
  { type: 'answered_prayer', title: 'Job', matches_prayer_id: open.id },
  { type: 'answered_prayer', title: 'New answer', matches_prayer_id: null },
  { type: 'small_win', title: 'Win', matches_prayer_id: null }
]) {
  const before = snapshot();
  G.reply = answer('en', 'Psalm 46:1', 'x', detect);
  const sent = send('thanks');
  assert(sent.verse.meta.applied, detect.title);
  assert.notStrictEqual(snapshot(), before);
  assert.strictEqual(ok('undo', { verseId: sent.verse.id }).meta.undone, true);
  assert.strictEqual(snapshot(), before);
}

// --- delete ---
send('neighbour before');
G.reply = answer('en', 'Psalm 46:1', 'x', { type: 'big_win', title: 'Kept', matches_prayer_id: null });
const gone = send('remove me', { photo: 'aGk=' });
G.reply = answer('en', 'Psalm 46:1', 'x');
send('neighbour after');
const keptIds = tab('Messages').map(x => x[0]).filter(id => id !== gone.message.id && id !== gone.verse.id);
assert.deepStrictEqual(ok('deleteMessage', { id: gone.message.id }), { deleted: true });
assert.deepStrictEqual(tab('Messages').map(x => x[0]), keptIds);
const win = ok('getLists').wins.find(w => w.title === 'Kept');
assert(win && win.source_msg_id === '' && win.photo_id);
assert.deepStrictEqual(G.trashed, []); // the win still uses the photo
const lone = send('photo only', { photo: 'aGk=' });
ok('deleteMessage', { id: lone.message.id });
assert.deepStrictEqual(G.trashed, [lone.message.photo_id]);

// --- edit and resend ---
const e = send('first');
assert.strictEqual(ok('editMessage', { id: e.message.id, text: ' second ' }).message.text, 'second');
assert(!call('editMessage', { id: e.message.id, text: '' }).ok);
assert(!call('editMessage', { id: e.verse.id, text: 'no' }).ok);
r = ok('sendMessage', { text: 'third', clientId: e.message.id });
assert.strictEqual(r.message.text, 'third');
assert.strictEqual(r.verse.id, e.verse.id);
assert.strictEqual(tab('Messages').filter(x => x[0] === e.message.id).length, 1);

// --- late retry uses the day of the entry; a failed save never files twice ---
G.reply = null;
const w = send('win!');
M.find(x => x[0] === w.message.id)[1] = '2026-12-01T03:00:00.000Z';
G.reply = answer('en', 'Psalm 46:1', 'x', { type: 'big_win', title: 'Late', matches_prayer_id: null });
ok('retryVerse', { messageId: w.message.id });
assert.strictEqual(tab('Wins').find(x => x[3] === 'Late')[1], '2026-12-01');
ok('retryVerse', { messageId: w.message.id });
assert.strictEqual(tab('Wins').filter(x => x[3] === 'Late').length, 1);

// --- on this day ---
M.splice(1);
for (const d of ['2026-12-24', '2027-03-24', '2027-04-24', '2027-05-24', '2027-06-24', '2027-07-24', '2027-08-24', '2027-11-24']) {
  M.push(['o' + d, d + 'T03:00:00.000Z', 'me', d, '', '', '', '']);
}
assert.deepStrictEqual(ok('onThisDay', { date: '2027-12-24' }).entries.map(x => x.date),
  ['2026-12-24', '2027-11-24', '2027-08-24', '2027-07-24', '2027-06-24', '2027-05-24']);

// --- nothing from the AI reply is logged ---
assert(!G.logs.some(l => /TEKS KARANGAN|reply_with|tool_use/.test(l)));
console.log('all backend tests passed');
