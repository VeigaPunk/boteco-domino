// Stage geometry, in logical pixels of the fixed 960x540 stage. Read by the canvas (src/render.js) and the DOM.
import { TILES } from '../logic.js';

export const STAGE = { w: 960, h: 540 };
// The table top, and the part of it the line of tiles may use.
export const TABLE = { x: 150, y: 82, w: 660, h: 270, r: 30 };
export const BOARD = { left: 176, right: 784, top: 96, bottom: 338, cx: 480, cy: 217 };
// The two corners where things stand on the table (the glass and bottle caps, the peanuts and the other glass).
// The line reaches them last, on its way back along the top and the bottom, and stops short of them.
export const CORNERS = { topRight: { x0: 746, y0: TABLE.y, x1: TABLE.x + TABLE.w, y1: 174 }, bottomLeft: { x0: TABLE.x, y0: 282, x1: 272, y1: TABLE.y + TABLE.h } };
export const HAND = { y: 422, w: 52, h: 104, gap: 8 };
BOARD.backRight = CORNERS.topRight.x0 - 4; BOARD.backLeft = CORNERS.bottomLeft.x1 + 4;
export const UNITS = [24, 22, 20, 18, 16, 14]; // half a tile on the table, tried from the largest

// Where everyone sits, seen from seat `self`: you at the bottom, the next to play on your right, your partner
// across, the last on your left. (x, y) is the centre of the name plate; (hx, hy) where that seat's tiles come from.
const SPOTS = [
  { x: 102, y: 476, hx: 480, hy: 474, self: true, side: 'bottom' },
  { x: 874, y: 214, hx: 820, hy: 214, side: 'right' },
  { x: 480, y: 43, hx: 480, hy: 74, side: 'top' },
  { x: 86, y: 214, hx: 140, hy: 214, side: 'left' },
];
export function seatSpots(self) {
  const you = self >= 0 ? self : 0;
  return [0, 1, 2, 3].map((i) => SPOTS[(i - you + 4) % 4]);
}
// Left edges of n tiles standing in your rack.
export function handXs(n) {
  const step = HAND.w + HAND.gap, start = (960 - (n * step - HAND.gap)) / 2;
  return Array.from({ length: n }, (_, i) => start + i * step);
}

// ---------- the line of tiles ----------
// Lays the line out as a snake: the first tile in the middle, one arm to the right that turns down and comes back
// along the bottom, one arm to the left that turns up and comes back along the top. Each placed tile is
// { x, y, rot, u }: its centre, the CSS rotation of an upright tile whose top half shows TILES[t][0], and the unit.
// `line` is the view's chain ([{ t, f }], left to right) and `origin` the index of the first tile played.
function place(entry, near, far, nearIsLeft) {
  // near -> far is the direction from the half that touches the line to the half that is the new end.
  const [a] = TILES[entry.t], dx = far.x - near.x, dy = far.y - near.y;
  // Which value sits on the near half: on the right arm the left value of the entry, on the left arm its right value.
  const leftValue = entry.f ? TILES[entry.t][1] : a;
  const nearValue = nearIsLeft ? leftValue : (entry.f ? a : TILES[entry.t][1]);
  const aNear = nearValue === a && !(TILES[entry.t][0] === TILES[entry.t][1]);
  const ax = aNear ? dx : -dx, ay = aNear ? dy : -dy; // direction from the a half to the b half
  const rot = ax > 0 ? -90 : ax < 0 ? 90 : ay > 0 ? 0 : 180;
  return { x: (near.x + far.x) / 2, y: (near.y + far.y) / 2, rot };
}
function walk(entries, start, dir, vert, u, box, rightArm) {
  const out = [];
  let c = { ...start }, d = { x: dir, y: 0 }, phase = 0, leg = 0, fits = true;
  const corner = (e, nd) => {
    const near = { x: c.x + d.x * u / 2, y: c.y + d.y * u / 2 }, far = { x: near.x + nd.x * u, y: near.y + nd.y * u };
    out.push(place(e, near, far, rightArm));
    c = { x: far.x + nd.x * u / 2, y: far.y + nd.y * u / 2 }; d = nd;
  };
  // On the short leg between the two rows a double lies along the line like any other tile, so nothing juts out.
  const inline = (e, along = false) => {
    if (!along && TILES[e.t][0] === TILES[e.t][1]) {
      out.push({ x: c.x + d.x * u / 2, y: c.y + d.y * u / 2, rot: d.x ? 0 : 90 });
      c = { x: c.x + d.x * u, y: c.y + d.y * u };
    } else {
      const near = { x: c.x + d.x * u / 2, y: c.y + d.y * u / 2 }, far = { x: near.x + d.x * u, y: near.y + d.y * u };
      out.push(place(e, near, far, rightArm));
      c = { x: c.x + d.x * 2 * u, y: c.y + d.y * 2 * u };
    }
  };
  for (const e of entries) {
    const len = TILES[e.t][0] === TILES[e.t][1] ? u : 2 * u;
    if (phase === 0) {
      const room = dir > 0 ? box.right - u - (c.x + len) : (c.x - len) - (box.left + u);
      if (room >= 0) inline(e); else { corner(e, { x: 0, y: vert }); phase = 1; leg = 0; }
    } else if (phase === 1) {
      if (leg < 1) { inline(e, true); leg++; } else { corner(e, { x: -dir, y: 0 }); phase = 2; }
    } else {
      // The way back: the right arm runs left along the bottom, the left arm right along the top.
      const room = dir > 0 ? (c.x - len) - (box.backLeft ?? box.left) : (box.backRight ?? box.right) - (c.x + len);
      if (room < 0) fits = false;
      inline(e);
    }
  }
  return { out, fits };
}
function layoutAt(line, origin, u, box) {
  const first = line[origin], dbl = TILES[first.t][0] === TILES[first.t][1], half = dbl ? u / 2 : u;
  const centre = { x: box.cx, y: box.cy, rot: dbl ? 0 : first.f ? 90 : -90 };
  const right = walk(line.slice(origin + 1), { x: box.cx + half, y: box.cy }, 1, 1, u, box, true);
  const left = walk(line.slice(0, origin).reverse(), { x: box.cx - half, y: box.cy }, -1, -1, u, box, false);
  return { spots: [...left.out.reverse(), centre, ...right.out].map((s) => ({ ...s, u })), fits: left.fits && right.fits, u };
}
export function layoutLine(line, origin, box = BOARD, force = 0) {
  if (!line.length) return { spots: [], fits: true, u: force || UNITS[0] };
  if (force) return layoutAt(line, origin, force, box);
  let last = null;
  for (const u of UNITS) { last = layoutAt(line, origin, u, box); if (last.fits) return last; }
  return last;
}
// Where a tile would land on one end (0 left, 1 right) of the line as it lies now, at the unit it is drawn with.
export function ghostSpot(line, origin, tile, side, ends, u, box = BOARD) {
  if (!line.length) return { x: box.cx, y: box.cy, rot: TILES[tile][0] === TILES[tile][1] ? 0 : -90, u };
  const [a, b] = TILES[tile];
  const entry = side === 1 ? { t: tile, f: a !== ends[1] } : { t: tile, f: b !== ends[0] };
  const ext = side === 1 ? [...line, entry] : [entry, ...line];
  const l = layoutAt(ext, side === 1 ? origin : origin + 1, u, box);
  return l.spots[side === 1 ? ext.length - 1 : 0];
}
