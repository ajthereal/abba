// Turns a reference like "Matius 11:28" or "Psalm 23:1-3" into a YouVersion (bible.com) link.
const BOOKS = [
  ['GEN', 'Genesis', 'Kejadian'], ['EXO', 'Exodus', 'Keluaran'], ['LEV', 'Leviticus', 'Imamat'],
  ['NUM', 'Numbers', 'Bilangan'], ['DEU', 'Deuteronomy', 'Ulangan'], ['JOS', 'Joshua', 'Yosua'],
  ['JDG', 'Judges', 'Hakim-hakim'], ['RUT', 'Ruth', 'Rut'], ['1SA', '1 Samuel', '1 Samuel'],
  ['2SA', '2 Samuel', '2 Samuel'], ['1KI', '1 Kings', '1 Raja-raja'], ['2KI', '2 Kings', '2 Raja-raja'],
  ['1CH', '1 Chronicles', '1 Tawarikh'], ['2CH', '2 Chronicles', '2 Tawarikh'], ['EZR', 'Ezra', 'Ezra'],
  ['NEH', 'Nehemiah', 'Nehemia'], ['EST', 'Esther', 'Ester'], ['JOB', 'Job', 'Ayub'],
  ['PSA', 'Psalms', 'Mazmur'], ['PRO', 'Proverbs', 'Amsal'], ['ECC', 'Ecclesiastes', 'Pengkhotbah'],
  ['SNG', 'Song of Solomon', 'Kidung Agung'], ['ISA', 'Isaiah', 'Yesaya'], ['JER', 'Jeremiah', 'Yeremia'],
  ['LAM', 'Lamentations', 'Ratapan'], ['EZK', 'Ezekiel', 'Yehezkiel'], ['DAN', 'Daniel', 'Daniel'],
  ['HOS', 'Hosea', 'Hosea'], ['JOL', 'Joel', 'Yoel'], ['AMO', 'Amos', 'Amos'], ['OBA', 'Obadiah', 'Obaja'],
  ['JON', 'Jonah', 'Yunus'], ['MIC', 'Micah', 'Mikha'], ['NAM', 'Nahum', 'Nahum'], ['HAB', 'Habakkuk', 'Habakuk'],
  ['ZEP', 'Zephaniah', 'Zefanya'], ['HAG', 'Haggai', 'Hagai'], ['ZEC', 'Zechariah', 'Zakharia'],
  ['MAL', 'Malachi', 'Maleakhi'], ['MAT', 'Matthew', 'Matius'], ['MRK', 'Mark', 'Markus'],
  ['LUK', 'Luke', 'Lukas'], ['JHN', 'John', 'Yohanes'], ['ACT', 'Acts', 'Kisah Para Rasul'],
  ['ROM', 'Romans', 'Roma'], ['1CO', '1 Corinthians', '1 Korintus'], ['2CO', '2 Corinthians', '2 Korintus'],
  ['GAL', 'Galatians', 'Galatia'], ['EPH', 'Ephesians', 'Efesus'], ['PHP', 'Philippians', 'Filipi'],
  ['COL', 'Colossians', 'Kolose'], ['1TH', '1 Thessalonians', '1 Tesalonika'], ['2TH', '2 Thessalonians', '2 Tesalonika'],
  ['1TI', '1 Timothy', '1 Timotius'], ['2TI', '2 Timothy', '2 Timotius'], ['TIT', 'Titus', 'Titus'],
  ['PHM', 'Philemon', 'Filemon'], ['HEB', 'Hebrews', 'Ibrani'], ['JAS', 'James', 'Yakobus'],
  ['1PE', '1 Peter', '1 Petrus'], ['2PE', '2 Peter', '2 Petrus'], ['1JN', '1 John', '1 Yohanes'],
  ['2JN', '2 John', '2 Yohanes'], ['3JN', '3 John', '3 Yohanes'], ['JUD', 'Jude', 'Yudas'], ['REV', 'Revelation', 'Wahyu']
];
const ALIASES = { psalm: 'PSA', mazmur: 'PSA', 'song of songs': 'SNG', 'songs of solomon': 'SNG',
  'kisah rasul': 'ACT', 'kisah para rasul': 'ACT', 'revelation of john': 'REV', filipi: 'PHP', 'filipi': 'PHP' };
const key = (s) => s.toLowerCase().replace(/[.\s]+/g, '');
const INDEX = {};
for (const [code, en, id] of BOOKS) { INDEX[key(en)] = code; INDEX[key(id)] = code; }
for (const [name, code] of Object.entries(ALIASES)) INDEX[key(name)] = code;

export const VERSIONS = { TB: { id: 306, abbr: 'TB' }, WEB: { id: 206, abbr: 'WEB' } };

export function bibleUrl(ref, translation) {
  const v = VERSIONS[translation] || VERSIONS.WEB;
  const m = String(ref).trim().match(/^(.+?)\s+(\d+)(?::(\d+)(?:\s*[-–]\s*(\d+))?)?/);
  const code = m && INDEX[key(m[1])];
  if (!code) return `https://www.bible.com/search/bible?q=${encodeURIComponent(ref)}&version_id=${v.id}`;
  let path = `${code}.${m[2]}`;
  if (m[3]) path += `.${m[3]}` + (m[4] ? `-${m[4]}` : '');
  return `https://www.bible.com/bible/${v.id}/${path}.${v.abbr}`;
}
