// The pile of stones. pile(items, width) -> { stones, height }. items are oldest first: {id, kind}.
// x is from the left, y from the bottom. A stone keeps its shape because everything random comes from its id.
import { rand, blob } from './core.js';

const WEIGHT = { big: 1.25, answered: 1.1, small: 0.8 };
const COLORS = { answered: ['#59737F', '#6F8894'], big: ['#D3BC93', '#C4A878'], small: ['#93A283', '#A3B094'] };

// up to 6 stones: a cairn, row sizes from the bottom
const CAIRN = [[], [1], [1, 1], [2, 1], [2, 1, 1], [2, 2, 1], [3, 2, 1]];
const RANK = { big: 0, answered: 1, small: 2 };

export function pile(items, width) {
  const n = items.length;
  if (!n) return { stones: [], height: 0 };
  const few = n <= 10;
  // a small pile puts the heavy stones at the bottom (the sort keeps oldest first within a kind)
  const order = few ? [...items].sort((a, b) => RANK[a.kind] - RANK[b.kind]) : items;
  let base = 1; while ((base * (base + 1)) / 2 < n) base++;
  const rows = [];
  for (let i = 0, r = 0; i < n; r++) {
    const size = CAIRN[n] ? CAIRN[n][r] : base - r;
    rows.push(order.slice(i, i + size)); i += size;
  }

  const room = width - 12, sum = (row) => row.reduce((a, s) => a + WEIGHT[s.kind], 0);
  const unit = Math.min((few ? 158 : 150) / WEIGHT.big, ...rows.map((r) => room / (sum(r) * 0.99)));
  const stones = [];
  let below = null; // previous row: {width, count, level, h, made}
  rows.forEach((row, level0) => {
    let u = unit;
    // a row is never much wider than the one it rests on
    if (below) u = Math.min(u, (below.width * Math.min(1, (row.length + 0.35) / below.count)) / (sum(row) * 0.97));
    const made = row.map((it) => {
      const r = rand(it.id);
      const w = Math.min(160, u * WEIGHT[it.kind] * (0.96 + r() * 0.08));
      const h = w * (0.57 + r() * 0.07);
      return { id: it.id, kind: it.kind, w, h, rot: Math.round((r() * 6 - 3) * 10) / 10, radius: blob(r), color: COLORS[it.kind][r() < 0.5 ? 0 : 1], dx: r() * 3 - 1.5 };
    });
    // in a small pile each stone is clearly smaller than what carries it
    if (few && below) {
      const widest = Math.max(...below.made.map((s) => s.w));
      made.forEach((s) => { const k = Math.min(1, (widest * 0.86) / s.w); s.w *= k; s.h *= k; });
    }
    made.forEach((s) => { s.row = level0; });
    const overlap = 0.97; // neighbours touch
    const total = made.reduce((a, s) => a + s.w * overlap, 0) + made[0].w * (1 - overlap);
    const fit = Math.min(1, room / total, few && below && made.length === below.count ? (below.width * 0.86) / total : 1);
    // fewer stones than the row below: sit over its joins; otherwise over its middle
    let mid = width / 2;
    if (few && below) {
      const m = below.made, centre = (s) => s.x + s.w / 2;
      mid = made.length < m.length
        ? m.slice(1).reduce((a, s, i) => a + (m[i].x + m[i].w + s.x) / 2, 0) / (m.length - 1)
        : m.reduce((a, s) => a + centre(s), 0) / m.length;
      // one stone on two of different height leans towards the taller one, so it sits rather than balances
      if (made.length === 1 && m.length === 2) mid += ((m[1].h - m[0].h) / (m[1].h + m[0].h)) * made[0].w;
    }
    let x = mid - (total * fit) / 2;
    made.forEach((s) => { s.w *= fit; s.h *= fit; s.x = x + s.dx; x += s.w * overlap; });
    const level = below && !few ? below.level + below.h * 0.5 : 0;
    made.forEach((s) => { s.y = below ? Math.max(level, rest(s, stones) - s.h * (few ? 0.17 : 0.2)) : 3; });
    below = { width: total * fit, count: row.length, level: Math.min(...made.map((s) => s.y)), h: Math.min(...made.map((s) => s.h)), made };
    stones.push(...made);
  });
  stones.forEach((s) => { s.x = Math.max(3, Math.min(width - 3 - s.w, s.x)); delete s.dx; });
  return { stones, height: Math.ceil(Math.max(...stones.map((s) => s.y + s.h)) + 5) };
}

// Lowest position (bottom edge) at which stone s touches the domes already placed under it.
function rest(s, placed) {
  const a = s.w / 2, b = s.h / 2, cx = s.x + a;
  let need = 0;
  for (const p of placed) {
    const pa = p.w / 2, pb = p.h / 2, pcx = p.x + pa;
    const from = Math.max(s.x, p.x), to = Math.min(s.x + s.w, p.x + p.w);
    for (let i = 1; i < 8 && to > from; i++) {
      const x = from + ((to - from) * i) / 8;
      const mine = b * Math.sqrt(Math.max(0, 1 - ((x - cx) / a) ** 2));
      const theirs = pb * Math.sqrt(Math.max(0, 1 - ((x - pcx) / pa) ** 2));
      need = Math.max(need, p.y + pb + theirs + mine - b);
    }
  }
  return need;
}
