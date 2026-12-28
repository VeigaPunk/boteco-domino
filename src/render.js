// The backdrop, painted once per size on a canvas and then only copied: a bar table seen from above, on a floor of
// patterned cement tiles, under one warm lamp. The domino tiles, plates and controls are DOM on top of it.
import { TABLE, BOARD, CORNERS, HAND, handXs } from './layout.js';
import { paintTile } from './tiles.js';
import { tileId } from '../logic.js';

function rnd(seed) { return () => { seed = (seed + 0x6d2b79f5) >>> 0; let x = Math.imul(seed ^ (seed >>> 15), seed | 1); x ^= x + Math.imul(x ^ (x >>> 7), x | 61); return ((x ^ (x >>> 14)) >>> 0) / 4294967296; }; }

function floor(g) {
  // Ladrilho hidráulico: a quiet two-tone pattern of quarter circles.
  const S = 60;
  g.fillStyle = '#0b1c2b'; g.fillRect(0, 0, 960, 540);
  for (let y = 0; y < 540; y += S) for (let x = 0; x < 960; x += S) {
    const odd = ((x / S) + (y / S)) % 2 === 1;
    g.fillStyle = odd ? '#0f2538' : '#0c2031'; g.fillRect(x, y, S, S);
    g.fillStyle = odd ? '#143049' : '#112a41';
    g.save(); g.beginPath(); g.rect(x, y, S, S); g.clip();
    for (const [cx, cy] of [[x, y], [x + S, y], [x, y + S], [x + S, y + S]]) { g.beginPath(); g.arc(cx, cy, S * 0.42, 0, 7); g.fill(); }
    g.restore();
    g.fillStyle = odd ? '#1b3d5c' : '#17364f';
    g.beginPath(); g.moveTo(x + S / 2, y + S / 2 - 7); g.lineTo(x + S / 2 + 7, y + S / 2); g.lineTo(x + S / 2, y + S / 2 + 7); g.lineTo(x + S / 2 - 7, y + S / 2); g.closePath(); g.fill();
  }
  g.strokeStyle = 'rgba(4,12,20,.9)'; g.lineWidth = 1.5;
  for (let x = 0; x <= 960; x += S) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 540); g.stroke(); }
  for (let y = 0; y <= 540; y += S) { g.beginPath(); g.moveTo(0, y); g.lineTo(960, y); g.stroke(); }
}

function wood(g, x, y, w, h, r, seed, base, dark) {
  const random = rnd(seed);
  g.save();
  g.beginPath(); g.roundRect(x, y, w, h, r); g.clip();
  g.fillStyle = base; g.fillRect(x, y, w, h);
  // Planks along the table, each a little different, with a few long grain lines.
  const planks = Math.max(1, Math.round(h / 46)), ph = h / planks;
  for (let i = 0; i < planks; i++) {
    const py = y + i * ph, tone = (random() - 0.5) * 0.12;
    g.fillStyle = tone > 0 ? `rgba(255,214,150,${tone})` : `rgba(30,12,0,${-tone})`; g.fillRect(x, py, w, ph);
    g.strokeStyle = 'rgba(40,18,4,.16)'; g.lineWidth = 1;
    for (let k = 0; k < 7; k++) {
      const gy = py + 4 + random() * (ph - 8), x0 = x + random() * w * 0.5, len = w * (0.25 + random() * 0.6);
      g.beginPath(); g.moveTo(x0, gy); g.bezierCurveTo(x0 + len * 0.3, gy + (random() - 0.5) * 5, x0 + len * 0.7, gy + (random() - 0.5) * 5, x0 + len, gy + (random() - 0.5) * 3); g.stroke();
    }
    g.fillStyle = dark; g.fillRect(x, py - 1, w, 2);
  }
  g.restore();
}

function ring(g, x, y, r) {
  g.strokeStyle = 'rgba(255,236,200,.10)'; g.lineWidth = 2.5; g.beginPath(); g.arc(x, y, r, 0.3, 5.6); g.stroke();
  g.strokeStyle = 'rgba(30,14,2,.12)'; g.lineWidth = 1; g.beginPath(); g.arc(x, y, r + 2, 0, 7); g.stroke();
}
function glass(g, x, y) {
  // A copo americano from above: the facets, the beer, the foam.
  g.fillStyle = 'rgba(0,0,0,.28)'; g.beginPath(); g.ellipse(x + 5, y + 7, 21, 20, 0, 0, 7); g.fill();
  g.fillStyle = '#e9f1f4'; g.beginPath(); g.arc(x, y, 20, 0, 7); g.fill();
  g.fillStyle = '#d9962a'; g.beginPath(); g.arc(x, y, 17, 0, 7); g.fill();
  const foam = g.createRadialGradient(x - 3, y - 3, 2, x, y, 16);
  foam.addColorStop(0, '#fffdf2'); foam.addColorStop(0.7, '#f6e9c4'); foam.addColorStop(1, '#e2b85a');
  g.fillStyle = foam; g.beginPath(); g.arc(x, y, 14.5, 0, 7); g.fill();
  g.strokeStyle = 'rgba(20,24,26,.85)'; g.lineWidth = 2; g.beginPath(); g.arc(x, y, 20, 0, 7); g.stroke();
  g.strokeStyle = 'rgba(255,255,255,.7)'; g.lineWidth = 2; g.beginPath(); g.arc(x, y, 18, 3.6, 4.6); g.stroke();
}
function cap(g, x, y, c) {
  g.fillStyle = 'rgba(0,0,0,.3)'; g.beginPath(); g.arc(x + 2, y + 3, 9, 0, 7); g.fill();
  g.fillStyle = c; g.beginPath();
  for (let i = 0; i < 21; i++) { const a = (i / 21) * Math.PI * 2, r = i % 2 ? 9.5 : 8; g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); }
  g.closePath(); g.fill(); g.strokeStyle = '#14181a'; g.lineWidth = 1.5; g.stroke();
  g.fillStyle = 'rgba(255,255,255,.25)'; g.beginPath(); g.arc(x - 2, y - 2, 3.5, 0, 7); g.fill();
}
function saucer(g, x, y) {
  // A little dish of peanuts.
  const random = rnd(77);
  g.fillStyle = 'rgba(0,0,0,.28)'; g.beginPath(); g.ellipse(x + 5, y + 7, 27, 25, 0, 0, 7); g.fill();
  g.fillStyle = '#f3ecdb'; g.beginPath(); g.arc(x, y, 26, 0, 7); g.fill();
  g.strokeStyle = '#14181a'; g.lineWidth = 2; g.stroke();
  g.strokeStyle = '#2f6fa3'; g.lineWidth = 2.5; g.beginPath(); g.arc(x, y, 21, 0, 7); g.stroke();
  for (let i = 0; i < 16; i++) {
    const a = random() * 7, r = random() * 13;
    g.save(); g.translate(x + Math.cos(a) * r, y + Math.sin(a) * r); g.rotate(random() * 3);
    g.fillStyle = i % 3 ? '#c98a4b' : '#b3703a'; g.beginPath(); g.ellipse(0, 0, 5.5, 3.6, 0, 0, 7); g.fill();
    g.strokeStyle = 'rgba(50,25,5,.6)'; g.lineWidth = 0.8; g.stroke(); g.restore();
  }
}

function scene(g, decor) {
  floor(g);
  const T = TABLE;
  // The table's shadow, its edge band and its top.
  g.fillStyle = 'rgba(0,0,0,.45)'; g.beginPath(); g.roundRect(T.x - 4, T.y + 10, T.w + 8, T.h + 10, T.r + 6); g.fill();
  g.fillStyle = '#3a2412'; g.beginPath(); g.roundRect(T.x - 8, T.y - 8, T.w + 16, T.h + 18, T.r + 8); g.fill();
  g.strokeStyle = '#14181a'; g.lineWidth = 3; g.stroke();
  wood(g, T.x, T.y, T.w, T.h, T.r, 41, '#9a6534', 'rgba(40,18,4,.35)');
  g.strokeStyle = 'rgba(255,220,160,.22)'; g.lineWidth = 2; g.beginPath(); g.roundRect(T.x + 1, T.y + 1, T.w - 2, T.h - 2, T.r); g.stroke();
  g.strokeStyle = 'rgba(20,10,2,.55)'; g.lineWidth = 2; g.beginPath(); g.roundRect(T.x, T.y, T.w, T.h, T.r); g.stroke();
  // Marks of other evenings.
  ring(g, 300, 150, 19); ring(g, 318, 163, 19); ring(g, 640, 290, 19); ring(g, 560, 128, 16);
  // Things on the table, inside the two corners the line keeps out of (CORNERS in layout.js).
  const a = CORNERS.topRight, b = CORNERS.bottomLeft;
  glass(g, a.x1 - 38, a.y0 + 34); cap(g, a.x0 + 14, a.y1 - 20, '#d8452f'); cap(g, a.x1 - 26, a.y1 - 14, '#e0a93a');
  saucer(g, b.x0 + 44, b.y1 - 40); glass(g, b.x0 + 96, b.y1 - 28);
  // The lamp.
  const light = g.createRadialGradient(BOARD.cx, BOARD.cy - 10, 40, BOARD.cx, BOARD.cy, 520);
  light.addColorStop(0, 'rgba(255,214,140,.20)'); light.addColorStop(0.35, 'rgba(255,200,120,.05)'); light.addColorStop(0.6, 'rgba(5,12,20,.25)'); light.addColorStop(1, 'rgba(3,8,14,.72)');
  g.fillStyle = light; g.fillRect(0, 0, 960, 540);
  if (!decor) {
    // Your rack: a strip of the same wood, nearer and darker.
    const xs = handXs(7), rx = xs[0] - 22, rw = xs[6] + HAND.w + 22 - rx;
    g.fillStyle = 'rgba(0,0,0,.4)'; g.beginPath(); g.roundRect(rx - 3, HAND.y + 62, rw + 6, 70, 14); g.fill();
    wood(g, rx, HAND.y + 58, rw, 70, 12, 9, '#6f4622', 'rgba(20,8,0,.4)');
    g.strokeStyle = '#14181a'; g.lineWidth = 3; g.beginPath(); g.roundRect(rx, HAND.y + 58, rw, 70, 12); g.stroke();
    g.strokeStyle = 'rgba(255,220,160,.25)'; g.lineWidth = 2; g.beginPath(); g.moveTo(rx + 12, HAND.y + 61); g.lineTo(rx + rw - 12, HAND.y + 61); g.stroke();
  } else {
    // The title's table: tiles left where the last game ended, clear of the menu.
    const u = 25;
    for (const [x, y, a, b, rot] of [[212, 222, 6, 6, -14], [262, 290, 3, 6, 71], [744, 262, 5, 5, 12], [706, 318, 2, 5, -76], [766, 326, 0, 4, 22]]) paintTile(g, x, y, u, tileId(a, b), rot, 0.96);
  }
}

export function createRenderer(g) {
  const cache = new Map();
  function layer(decor, scale) {
    const key = (decor ? 'd' : 't') + scale;
    if (!cache.has(key)) {
      if (cache.size > 3) cache.clear();
      const c = document.createElement('canvas');
      c.width = Math.round(960 * scale); c.height = Math.round(540 * scale);
      const cg = c.getContext('2d', { alpha: false });
      cg.setTransform(scale, 0, 0, scale, 0, 0);
      scene(cg, decor);
      cache.set(key, c);
    }
    return cache.get(key);
  }
  let shown = '';
  return {
    // Copies the backdrop when it changed (or when the canvas was cleared by a resize).
    draw(view, now, scale, force) {
      const key = (view ? 't' : 'd') + scale;
      if (key === shown && !force) return;
      shown = key;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.drawImage(layer(!view, scale), 0, 0);
    },
  };
}
