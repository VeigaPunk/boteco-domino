// The domino tiles, drawn as SVG: an upright tile whose top half shows TILES[t][0]. Colours come from style.css.
import { TILES } from '../logic.js';

const SPOTS = {
  0: [], 1: [[50, 50]], 2: [[27, 27], [73, 73]], 3: [[27, 27], [50, 50], [73, 73]],
  4: [[27, 27], [73, 27], [27, 73], [73, 73]], 5: [[27, 27], [73, 27], [50, 50], [27, 73], [73, 73]],
  6: [[27, 24], [73, 24], [27, 50], [73, 50], [27, 76], [73, 76]],
};
const half = (n, dy) => SPOTS[n].map(([x, y]) => `<circle class="pp p${n}" cx="${x}" cy="${y + dy}" r="${n === 6 ? 9.5 : 10}"/>`).join('');
const cache = new Map();
export function tileSvg(t) {
  if (!cache.has(t)) {
    const [a, b] = TILES[t];
    cache.set(t, '<svg viewBox="0 0 100 200" aria-hidden="true" focusable="false">'
      + '<rect class="tf" x="2" y="2" width="96" height="196" rx="15"/>'
      + '<rect class="ts" x="7.500" y="7.500" width="85" height="185" rx="10"/>'
      + '<path class="td" d="M17 100H83"/>'
      + half(a, 0) + half(b, 100)
      + '<circle class="tn" cx="50" cy="100" r="5.500"/></svg>');
  }
  return cache.get(t);
}
export function tileEl(t, tag = 'div', cls = '') {
  const el = document.createElement(tag);
  el.className = 'tile' + (cls ? ' ' + cls : '');
  el.dataset.t = t;
  el.innerHTML = tileSvg(t);
  if (tag === 'button') el.type = 'button';
  return el;
}
export const tileName = (t) => `${TILES[t][0]}-${TILES[t][1]}`;

// The same tile on a canvas, for the backdrop: (x, y) the centre, u half a tile, rot in degrees as in CSS.
export function paintTile(g, x, y, u, t, rot = 0, alpha = 1) {
  const [a, b] = TILES[t], k = u / 100;
  g.save();
  g.translate(x, y); g.rotate((rot * Math.PI) / 180); g.scale(k, k); g.translate(-50, -100);
  g.globalAlpha = alpha;
  const rr = (x0, y0, w, h, r) => { g.beginPath(); g.roundRect(x0, y0, w, h, r); };
  g.fillStyle = 'rgba(0,0,0,.35)'; rr(5, 8, 96, 196, 15); g.fill();
  g.fillStyle = '#f7f0dc'; rr(2, 2, 96, 196, 15); g.fill();
  g.strokeStyle = '#1a1612'; g.lineWidth = 3; g.stroke();
  g.strokeStyle = 'rgba(60,40,10,.45)'; g.lineWidth = 3; g.beginPath(); g.moveTo(17, 100); g.lineTo(83, 100); g.stroke();
  g.fillStyle = '#17130f';
  for (const [n, dy] of [[a, 0], [b, 100]]) for (const [px, py] of SPOTS[n]) { g.beginPath(); g.arc(px, py + dy, 10, 0, 7); g.fill(); }
  g.fillStyle = '#c9972e'; g.beginPath(); g.arc(50, 100, 5.5, 0, 7); g.fill();
  g.restore();
}
