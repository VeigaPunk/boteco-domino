// The line on the table: across many played rounds no two tiles overlap, every joint shows matching numbers side by
// side, and the snake stays on the table. Run: node tests/layout.mjs
import * as L from '../logic.js';
import { layoutLine, ghostSpot, BOARD, CORNERS, UNITS } from '../src/layout.js';

let checks = 0;
const fail = (what, extra) => { console.error('FAILED: ' + what, extra ?? ''); process.exit(1); };
const ok = (c, what, extra) => { checks++; if (!c) fail(what, extra); };
function mulberry(seed) { return () => { seed = (seed + 0x6d2b79f5) >>> 0; let x = Math.imul(seed ^ (seed >>> 15), seed | 1); x ^= x + Math.imul(x ^ (x >>> 7), x | 61); return ((x ^ (x >>> 14)) >>> 0) / 4294967296; }; }

const dbl = t => L.TILES[t][0] === L.TILES[t][1];
// The rectangle a placed tile covers, and the centre of each half with its number.
function shape(t, s) {
  const flat = Math.abs(s.rot) === 90, w = flat ? 2 * s.u : s.u, h = flat ? s.u : 2 * s.u, [a, b] = L.TILES[t], q = s.u / 2;
  const off = { 0: [0, -q], 180: [0, q], '-90': [-q, 0], 90: [q, 0] }[s.rot];
  return { x0: s.x - w / 2, y0: s.y - h / 2, x1: s.x + w / 2, y1: s.y + h / 2, halves: [{ v: a, x: s.x + off[0], y: s.y + off[1] }, { v: b, x: s.x - off[0], y: s.y - off[1] }], c: { x: s.x, y: s.y } };
}
const dist = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
function inspect(chain, origin, tag) {
  const l = layoutLine(chain, origin);
  ok(l.spots.length === chain.length, 'one place per tile');
  const sh = chain.map((c, i) => shape(c.t, l.spots[i]));
  for (let i = 0; i < sh.length; i++) for (let j = i + 1; j < sh.length; j++) {
    const a = sh[i], b = sh[j], e = 0.01;
    ok(!(a.x0 < b.x1 - e && b.x0 < a.x1 - e && a.y0 < b.y1 - e && b.y0 < a.y1 - e), `tiles ${i} and ${j} overlap (${tag})`, JSON.stringify({ chain, origin, u: l.u }));
  }
  for (let i = 0; i + 1 < chain.length; i++) {
    const A = chain[i], B = chain[i + 1], [a0, a1] = L.TILES[A.t], [b0, b1] = L.TILES[B.t];
    const right = A.f ? a0 : a1, left = B.f ? b1 : b0;
    ok(right === left, 'the chain itself joins matching numbers');
    // A double lying across the line touches with its middle; any other tile with the half that carries the number.
    const pa = [...sh[i].halves.filter(h => h.v === right), ...(dbl(A.t) ? [sh[i].c] : [])];
    const pb = [...sh[i + 1].halves.filter(h => h.v === left), ...(dbl(B.t) ? [sh[i + 1].c] : [])];
    const d = Math.min(...pa.flatMap(p => pb.map(q => dist(p, q))));
    ok(Math.abs(d - l.u) < 0.01 || (dbl(A.t) !== dbl(B.t) && Math.abs(d - l.u) < 0.01), `joint ${i} is not side by side (${tag}): ${d} vs ${l.u}`, JSON.stringify({ chain, origin, u: l.u, a: l.spots[i], b: l.spots[i + 1] }));
  }
  if (l.fits) for (const s of sh) {
    ok(s.x0 >= BOARD.left - 0.01 && s.x1 <= BOARD.right + 0.01 && s.y0 >= BOARD.top - 0.01 && s.y1 <= BOARD.bottom + 0.01, `a tile leaves the table (${tag})`, JSON.stringify({ chain, origin, u: l.u, s }));
    // The glasses, the caps and the peanuts stand in two corners: no tile may lie under them.
    for (const [name, k] of Object.entries(CORNERS)) ok(!(s.x0 < k.x1 && k.x0 < s.x1 && s.y0 < k.y1 && k.y0 < s.y1), `a tile lies in the ${name} corner (${tag})`, JSON.stringify({ chain, origin, u: l.u, s }));
  }
  return l;
}

let rounds = 0, tight = 0, longest = 0, smallest = UNITS[0];
for (let seed = 1; seed <= 160; seed++) {
  const ctx = { tick: 0, now: 0, random: mulberry(seed) };
  let s = L.setup(ctx, [], { rules: { target: 6, level: seed % 3 ? 'boteco' : 'friendly' } });
  let seen = -1, guard = 0;
  while (s.phase !== 'over' && guard++ < 60000) {
    ctx.tick = s.tick + 1; s = L.applyAction(s, null, { type: 'tick' }, ctx);
    if (s.phase === 'handover') { seen = -1; s = L.applyAction(s, null, { type: 'tick' }, ctx); continue; }
    if (s.chain.length !== seen && s.chain.length) {
      seen = s.chain.length;
      const l = inspect(s.chain, s.origin, `seed ${seed}, ${seen} tiles`);
      if (!l.fits) tight++;
      longest = Math.max(longest, seen); smallest = Math.min(smallest, l.u);
      // Where the next tile would land must be free too.
      for (const side of [0, 1]) for (const t of s.seats[s.turn >= 0 ? s.turn : 0].hand) {
        if (!L.has(t, s.ends[side])) continue;
        const g = ghostSpot(s.chain, s.origin, t, side, s.ends, l.u), gs = shape(t, g);
        const others = s.chain.map((c, i) => shape(c.t, l.spots[i]));
        ok(others.every(o => !(gs.x0 < o.x1 - 0.01 && o.x0 < gs.x1 - 0.01 && gs.y0 < o.y1 - 0.01 && o.y0 < gs.y1 - 0.01)), `a landing place covers a tile (seed ${seed})`);
      }
    }
  }
  rounds += s.round;
}
// The worst cases by hand: every tile on one arm.
const all = Array.from({ length: 28 }, (_, i) => i);
for (let trial = 0; trial < 400; trial++) {
  const rnd = mulberry(900 + trial), pool = all.slice(), chain = [];
  let end = null;
  for (;;) {
    const fit = pool.filter(t => end === null || L.has(t, end));
    if (!fit.length) break;
    const t = fit[Math.floor(rnd() * fit.length)]; pool.splice(pool.indexOf(t), 1);
    const [a, b] = L.TILES[t], f = end !== null && a !== end;
    chain.push({ t, f, s: 0 }); end = f ? a : b;
  }
  for (const origin of [0, chain.length - 1, chain.length >> 1]) { const l = inspect(chain, origin, 'one-arm trial ' + trial); if (!l.fits) tight++; smallest = Math.min(smallest, l.u); longest = Math.max(longest, chain.length); }
}
console.log(`layout: ${checks} checks passed over ${rounds} rounds; longest line ${longest} tiles; smallest unit ${smallest}; lines that did not fit: ${tight}`);
