// In-browser mock backend, used only with ?demo=1. Same actions and shapes as apps-script/Code.gs.
const DAY = 864e5;
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const at = (daysAgo, h, m = 0) => { const d = new Date(); d.setDate(d.getDate() - daysAgo); d.setHours(h, m, 0, 0); return d; };
const monthsAgo = (n, h, m = 0) => { const d = new Date(); d.setMonth(d.getMonth() - n); d.setHours(h, m, 0, 0); return d; };
const yearsAgo = (n, h, m = 0) => { const d = new Date(); d.setFullYear(d.getFullYear() - n); d.setHours(h, m, 0, 0); return d; };

function photoSvg(c1, c2) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient></defs><rect width="640" height="480" fill="url(#g)"/><circle cx="470" cy="150" r="54" fill="#fff" fill-opacity=".55"/><path d="M0 360 Q160 270 300 340 T640 320 V480 H0Z" fill="#fff" fill-opacity=".35"/></svg>`;
  return btoa(svg);
}

const V = {
  phil: { ref: 'Filipi 4:6-7', translation: 'TB', text: 'Janganlah hendaknya kamu kuatir tentang apapun juga, tetapi nyatakanlah dalam segala hal keinginanmu kepada Allah dalam doa dan permohonan dengan ucapan syukur. Damai sejahtera Allah, yang melampaui segala akal, akan memelihara hati dan pikiranmu dalam Kristus Yesus.' },
  mat: { ref: 'Matius 11:28', translation: 'TB', text: 'Marilah kepada-Ku, semua yang letih lesu dan berbeban berat, Aku akan memberi kelegaan kepadamu.' },
  jos: { ref: 'Yosua 1:9', translation: 'TB', text: 'Bukankah telah Kuperintahkan kepadamu: kuatkan dan teguhkanlah hatimu? Janganlah kecut dan tawar hati, sebab TUHAN, Allahmu, menyertai engkau, ke manapun engkau pergi.' },
  ps107: { ref: 'Mazmur 107:1', translation: 'TB', text: 'Bersyukurlah kepada TUHAN, sebab Ia baik! Bahwasanya untuk selama-lamanya kasih setia-Nya!' },
  ps46: { ref: 'Psalm 46:1', translation: 'WEB', text: 'God is our refuge and strength, a very present help in trouble.' },
  isa: { ref: 'Isaiah 41:10', translation: 'WEB', text: 'Don’t you be afraid, for I am with you. Don’t be dismayed, for I am your God. I will strengthen you. Yes, I will help you. Yes, I will uphold you with the right hand of my righteousness.' },
  pro: { ref: 'Proverbs 22:6', translation: 'WEB', text: 'Train up a child in the way he should go, and when he is old he will not depart from it.' },
  lam: { ref: 'Lamentations 3:22-23', translation: 'WEB', text: 'It is because of Yahweh’s loving kindnesses that we are not consumed, because his compassion doesn’t fail. They are new every morning. Great is your faithfulness.' }
};

Object.values(V).forEach((v) => { v.checked = true; });

let seq = 100;
const nid = () => 'd' + (seq++).toString(36) + 'x';
let messages = [], prayers = [], wins = [];
let retryFails = true;

function verse(id, when, replyTo, verses, lang, extra = {}) {
  return { id, timestamp: when.toISOString(), role: 'verse', text: verses.map((v) => v.text).join('\n\n'), photo_id: '', lang, verse_ref: verses.map((v) => v.ref).join(' | '),
    meta: { reply_to: replyTo, verses, detect: { type: 'none' }, applied: null, undone: false, ...extra } };
}
const me = (id, when, text, lang, photo = '') => ({ id, timestamp: when.toISOString(), role: 'me', text, photo_id: photo, lang, verse_ref: '' });

function seed() {
  const m = messages;
  m.push(me('a1', yearsAgo(1, 21, 14), 'Lord, thank You for this year. So many things I did not expect, and You carried us through all of it.', 'en'));
  m.push(verse('a1v', yearsAgo(1, 21, 14), 'a1', [V.lam], 'en'));
  m.push(me('a2', monthsAgo(1, 7, 40), 'Hari ini berat banget, Tuhan. Aku capek mikirin semuanya sendirian.', 'id'));
  m.push(verse('a2v', monthsAgo(1, 7, 40), 'a2', [V.mat], 'id'));
  m.push(me('b1', at(6, 22, 5), 'Tuhan, aku takut soal bisnis bulan ini. Tolong aku percaya sama Engkau, bukan sama angka-angka di layar.', 'id'));
  m.push(verse('b1v', at(6, 22, 5), 'b1', [V.phil], 'id', { detect: { type: 'prayer_request', title: 'Percaya Tuhan soal bisnis bulan ini' }, applied: { kind: 'prayer_added', prayerId: 'p3', label: 'Prayers' } }));
  m.push(me('b2', at(4, 6, 30), 'Good morning Lord. I want to start today by saying thank You for Jasmine\'s laugh at breakfast.', 'en'));
  m.push(verse('b2v', at(4, 6, 31), 'b2', [{ ref: 'Psalm 126:3', translation: 'WEB', text: '', checked: false }], 'en', { detect: { type: 'small_win', title: 'Jasmine\'s laugh at breakfast' }, applied: { kind: 'win', winId: 'w3', label: 'Small wins' } }));
  m.push(me('b3', at(3, 20, 12), 'Tuhan terima kasih, klien itu akhirnya closing! Aku sempat mau menyerah minggu lalu.', 'id'));
  m.push(verse('b3v', at(3, 20, 12), 'b3', [V.ps107], 'id', { detect: { type: 'answered_prayer', title: 'Klien baru closing', matches_prayer_id: null }, applied: { kind: 'prayer_answered', prayerId: 'p5', created: false, label: 'Answered prayers' } }));
  m.push(me('b4', at(2, 19, 45), 'Jayden finished his first full level in our game today. I stood behind him and nearly cried. Thank You, God.', 'en', 'ph1'));
  m.push(verse('b4v', at(2, 19, 46), 'b4', [V.pro], 'en', { detect: { type: 'big_win', title: 'Jayden finished his first level' }, applied: { kind: 'win', winId: 'w1', label: 'Big wins' } }));
  m.push(me('b5', at(1, 23, 2), 'Aku masih khawatir soal keuangan keluarga. Ajarin aku tenang ya, Tuhan.', 'id'));
  m.push(verse('b5v', at(1, 23, 3), 'b5', [V.jos], 'id', { detect: { type: 'prayer_request', title: 'Tenang soal keuangan keluarga' } }));
  m.push(me('b6', at(0, 8, 20), 'Lord, I am tired but I am trying to trust You with this week.', 'en'));
  m.push({ id: 'b6v', timestamp: at(0, 8, 20).toISOString(), role: 'verse', text: '', photo_id: '', lang: '', verse_ref: '', meta: { reply_to: 'b6', error: 'the Anthropic API did not answer in time' } });

  prayers.push(
    { id: 'p1', created: at(21, 9).toISOString(), title: 'Wisdom for the team this month', due: ymd(at(-30, 12)), detail: 'Clear heart for each conversation, and patience with the ones who are slow to start.', status: 'praying', answered_date: '', answer_note: '', source_msg_id: '' },
    { id: 'p2', created: at(14, 22).toISOString(), title: 'Jayden\'s heart for God', due: ymd(at(1, 12)), detail: 'That he would love You for himself, not because we do.', status: 'praying', answered_date: '', answer_note: '', source_msg_id: '' },
    { id: 'p3', created: at(6, 22, 6).toISOString(), title: 'Percaya Tuhan soal bisnis bulan ini', detail: '', status: 'praying', answered_date: '', answer_note: '', source_msg_id: 'b1' },
    { id: 'p4', created: at(40, 8).toISOString(), title: 'Safe trip and good rest in Singapore', detail: '', status: 'answered', answered_date: ymd(at(9, 12)), answer_note: 'We landed safe, everybody slept well, and the kids loved it. Thank You.', source_msg_id: '' },
    { id: 'p5', created: at(17, 7).toISOString(), title: 'A new client who is ready to start', detail: '', status: 'answered', answered_date: ymd(at(3, 20)), answer_note: 'Tuhan terima kasih, klien itu akhirnya closing! Aku sempat mau menyerah minggu lalu.', source_msg_id: 'b3' },
    { id: 'p6', created: at(60, 8).toISOString(), title: 'Reach 10K this month', detail: '', status: 'laid', answered_date: '', answer_note: '', source_msg_id: '', due: ymd(at(12, 12)),
      history: [{ on: ymd(at(8, 21)), kind: 'laid', due: ymd(at(12, 12)), note: 'Not this time. I give it to You, and I will keep showing up.' }] }
  );
  wins.push(
    { id: 'w1', date: ymd(at(2, 19)), size: 'big', title: 'Jayden finished his first level', note: 'We built it together, night after night. He did the last jump himself.', photo_id: 'ph1', source_msg_id: 'b4' },
    { id: 'w2', date: ymd(at(12, 21)), size: 'big', title: 'Team reached the monthly goal', note: 'Everyone did their part. Nobody was left behind.', photo_id: '', source_msg_id: '' },
    { id: 'w3', date: ymd(at(4, 6)), size: 'small', title: 'Jasmine\'s laugh at breakfast', note: 'Good morning Lord. I want to start today by saying thank You for Jasmine\'s laugh at breakfast.', photo_id: '', source_msg_id: 'b2' }
  );
}
// ?demo=1&stones=40 adds made-up wins and answered prayers across this year, to look at the pile.
function seedStones(n) {
  const start = new Date(new Date().getFullYear(), 0, 1), span = Math.max(1, Math.floor((Date.now() - start) / DAY));
  for (let i = 0; i < n; i++) {
    const d = new Date(start.getTime() + Math.floor((i / n) * span) * DAY + 12 * 36e5), k = [0, 1, 2, 0, 2][i % 5];
    if (k === 0) prayers.push({ id: 'sp' + i, created: new Date(d - (3 + (i % 40)) * DAY).toISOString(), title: `Sample answered prayer ${i + 1}`, detail: '', status: 'answered', answered_date: ymd(d), answer_note: 'Thank You.', source_msg_id: '' });
    else wins.push({ id: 'sw' + i, date: ymd(d), size: k === 1 ? 'big' : 'small', title: `Sample ${k === 1 ? 'big' : 'small'} win ${i + 1}`, note: '', photo_id: '', source_msg_id: '' });
  }
}
seed();
seedStones(Math.min(500, Number(new URLSearchParams(globalThis.location ? location.search : '').get('stones')) || 0));
prayers.forEach((p) => { p.due ||= ''; p.history ||= []; });
let devices = [{ id: 'a1b2c3d4e5f6', device: 'iPhone', created: at(30, 9).toISOString(), current: true }, { id: 'f6e5d4c3b2a1', device: 'iPad', created: at(12, 9).toISOString(), current: false }];

// Reminders are only pretended: no subscription is made in the demo.
let reminders = { on: false, last: null, slots: { morning: { on: true, time: '06:30' }, noon: { on: true, time: '12:00' }, evening: { on: true, time: '21:00' } } };
const delay = (ms = 220) => new Promise((r) => setTimeout(r, ms));
const clone = (x) => JSON.parse(JSON.stringify(x));
const find = (arr, id) => arr.find((x) => x.id === id);

function pickVerse(text) {
  const t = text.toLowerCase();
  const id = /[àèìòù]|\b(aku|tuhan|yang|dan|ini|banget|terima kasih|khawatir)\b/.test(t);
  if (id) return { lang: 'id', verses: [/capek|letih|berat/.test(t) ? V.mat : /syukur|terima kasih/.test(t) ? V.ps107 : V.jos] };
  return { lang: 'en', verses: [/thank|grateful/.test(t) ? V.lam : /afraid|worr|tired|anxious/.test(t) ? V.isa : V.ps46] };
}

const handlers = {
  getMessages({ before, after, around, date, limit = 50 }) {
    const N = messages.length; let start, end, focusId = null;
    const idx = (id) => messages.findIndex((m) => m.id === id);
    if (before) { end = idx(before); start = Math.max(0, end - limit); }
    else if (after) { start = idx(after) + 1; end = Math.min(N, start + limit); }
    else if (around || date) {
      let i = around ? idx(around) : Math.max(0, messages.findIndex((m) => ymd(new Date(m.timestamp)) >= date));
      if (i < 0) i = N - 1; focusId = messages[i].id;
      start = Math.max(0, i - Math.floor(limit / 2)); end = Math.min(N, start + limit);
    } else { end = N; start = Math.max(0, N - limit); }
    return { messages: clone(messages.slice(start, end)), hasOlder: start > 0, hasNewer: end < N, focusId };
  },
  getMessage: ({ id }) => clone(find(messages, id)),
  async sendMessage({ text, photo, clientId }) {
    let row = clientId && find(messages, clientId);
    if (row) {
      row.text = text;
      const had = messages.find((m) => m.role === 'verse' && m.meta && m.meta.reply_to === row.id);
      if (had) return { message: clone(row), verse: clone(had) };
    } else {
      row = me(clientId || nid(), new Date(), text, '', photo ? 'ph1' : '');
      messages.push(row);
    }
    await delay(700);
    const res = pickVerse(text);
    const detect = /closing|answered|dijawab/i.test(text) ? { type: 'answered_prayer', title: 'Answered prayer', matches_prayer_id: null }
      : /tolong|please help|pray for|doakan/i.test(text) ? { type: 'prayer_request', title: text.slice(0, 40) } : { type: 'none' };
    const v = verse(nid(), new Date(), row.id, res.verses, res.lang, { detect });
    if (detect.type === 'answered_prayer') {
      const id = nid(); prayers.push({ id, created: row.timestamp, title: detect.title, detail: '', status: 'answered', answered_date: ymd(new Date()), answer_note: text, source_msg_id: row.id, due: '', history: [] });
      v.meta.applied = { kind: 'prayer_answered', prayerId: id, created: true, label: 'Answered prayers' };
    }
    messages.push(v);
    return { message: clone(row), verse: clone(v) };
  },
  async retryVerse({ messageId }) {
    await delay(500);
    const v = messages.find((m) => m.role === 'verse' && m.meta && m.meta.reply_to === messageId);
    if (retryFails) { retryFails = false; v.meta = { reply_to: messageId, error: 'the verse service is busy right now' }; return { verse: clone(v) }; }
    const user = find(messages, messageId);
    Object.assign(v, { text: V.isa.text, verse_ref: V.isa.ref, lang: 'en', timestamp: new Date().toISOString(), meta: { reply_to: messageId, verses: [V.isa], detect: { type: 'none' }, applied: null } });
    void user; return { verse: clone(v) };
  },
  getLists: () => clone({ prayers, wins, v: 3 }),
  editMessage({ id, text }) {
    const m = find(messages, id);
    if (!text && !m.photo_id) throw new Error('Write something first.');
    m.text = text; return { message: clone(m) };
  },
  deleteMessage({ id }) {
    messages = messages.filter((m) => m.id !== id && !(m.meta && m.meta.reply_to === id));
    [...prayers, ...wins].forEach((x) => { if (x.source_msg_id === id) x.source_msg_id = ''; });
    return { deleted: true };
  },
  recheckVerse({ verseId }) {
    const v = find(messages, verseId);
    v.meta.verses.forEach((x) => { if (!x.checked) Object.assign(x, { text: 'Yahweh has done great things for us, and we are glad.', checked: true }); });
    v.text = v.meta.verses.map((x) => x.text).join('\n\n');
    return { verse: clone(v) };
  },
  repairVerses: () => ({ fixed: 0, remaining: 0 }),
  listDevices: () => clone({ devices }),
  removeDevice({ id }) { devices = devices.filter((d) => d.current || d.id !== id); return clone({ devices }); },
  registerPasskey: () => ({ saved: true }),
  getReminders: () => clone({ publicKey: 'demo', running: true, ...reminders }),
  savePush() { reminders.on = true; return { saved: true }; },
  removePush() { reminders.on = false; return { saved: true }; },
  saveReminders({ slots }) { reminders.slots = clone(slots); return clone({ slots }); },
  testPush() { reminders.last = { at: new Date().toISOString(), sent: 1, error: '' }; return { sent: 1 }; },
  savePrayer({ id, title, detail, due }) {
    if (id) { const p = find(prayers, id); Object.assign(p, { title, detail }, due === undefined ? {} : { due }); return clone(p); }
    const p = { id: nid(), created: new Date().toISOString(), title, detail, status: 'praying', answered_date: '', answer_note: '', source_msg_id: '', due: due || '', history: [] };
    prayers.push(p); return clone(p);
  },
  answerPrayer({ id, note }) { const p = find(prayers, id); Object.assign(p, { status: 'answered', answered_date: ymd(new Date()), answer_note: note || '' }); return clone(p); },
  reopenPrayer({ id }) {
    const p = find(prayers, id);
    if (p.status === 'laid') { p.history.push({ on: ymd(new Date()), kind: 'picked', due: p.due, note: '' }); p.due = ''; }
    Object.assign(p, { status: 'praying', answered_date: '', answer_note: '' }); return clone(p);
  },
  passPrayer({ id, choice, due, note }) {
    const p = find(prayers, id);
    if (choice !== 'keep' && choice !== 'lay') throw new Error('Choose to keep praying or to lay it down.');
    if (p.status !== 'praying') throw new Error('That prayer is no longer in Praying.');
    p.history.push({ on: ymd(new Date()), kind: choice === 'keep' ? 'kept' : 'laid', due: p.due, note: note || '' });
    if (choice === 'keep') p.due = due || ''; else p.status = 'laid';
    return clone(p);
  },
  deletePrayer({ id }) { prayers = prayers.filter((p) => p.id !== id); return { deleted: true }; },
  saveWin({ id, size, title, note, date, photo }) {
    if (id) { const w = find(wins, id); Object.assign(w, { size, title, note, date: date || w.date }); if (photo) w.photo_id = 'ph2'; return clone(w); }
    const w = { id: nid(), date: date || ymd(new Date()), size, title, note, photo_id: photo ? 'ph2' : '', source_msg_id: '' };
    wins.push(w); return clone(w);
  },
  deleteWin({ id }) { wins = wins.filter((w) => w.id !== id); return { deleted: true }; },
  undo({ verseId }) {
    const v = find(messages, verseId); const ap = v.meta.applied;
    if (ap) {
      if (ap.kind === 'prayer_answered') { if (ap.created) prayers = prayers.filter((p) => p.id !== ap.prayerId); else Object.assign(find(prayers, ap.prayerId) || {}, { status: 'praying', answered_date: '', answer_note: '' }); }
      if (ap.kind === 'win') wins = wins.filter((w) => w.id !== ap.winId);
      if (ap.kind === 'prayer_added') prayers = prayers.filter((p) => p.id !== ap.prayerId);
    }
    v.meta.applied = null; v.meta.undone = true; return { meta: clone(v.meta) };
  },
  addPrayerFromSuggestion({ verseId, title }) {
    const v = find(messages, verseId); const user = find(messages, v.meta.reply_to);
    const p = { id: nid(), created: new Date().toISOString(), title: title || v.meta.detect.title, detail: '', status: 'praying', answered_date: '', answer_note: '', source_msg_id: user.id, due: '', history: [] };
    prayers.push(p); v.meta.applied = { kind: 'prayer_added', prayerId: p.id, label: 'Prayers' }; return { meta: clone(v.meta) };
  },
  getPhoto: ({ photoId }) => ({ mime: 'image/svg+xml', base64: photoSvg(photoId === 'ph2' ? '#cfd8cf' : '#e7dcc6', photoId === 'ph2' ? '#9fb09f' : '#b9c6b3') }),
  search({ q }) {
    const s = q.toLowerCase();
    return { results: clone(messages.filter((m) => (m.text + ' ' + m.verse_ref).toLowerCase().includes(s)).reverse().slice(0, 40)) };
  },
  onThisDay({ date }) {
    const [y, mo, d] = date.split('-').map(Number);
    const entries = messages.filter((m) => m.role === 'me').map((m) => ({ id: m.id, date: ymd(new Date(m.timestamp)), text: m.text, photo_id: m.photo_id }))
      .filter((e) => e.date < date && Number(e.date.slice(8)) === d && (e.date.slice(5, 7) !== String(mo).padStart(2, '0') || e.date.slice(0, 4) !== String(y)));
    return { entries };
  }
};

export async function demoCall(action, payload = {}) {
  await delay();
  const h = handlers[action];
  if (!h) throw new Error('Unknown action: ' + action);
  return h(payload);
}
