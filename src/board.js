// The tiles in play: the line on the table, the places a tile may go, and your rack.
import { TILES } from '../logic.js';
import { layoutLine, ghostSpot, handXs, HAND } from './layout.js';
import { tileEl, tileName } from './tiles.js';
import { t } from './i18n.js';

// A tile on the table is moved as a whole and turned inside (--rot, on its drawing), so its shadow always falls the
// same way whichever way the tile lies.
const at = (s, lift = 0, tilt = 0) => `translate(${s.x}px,${s.y - lift}px) rotate(${tilt}deg)`;
const lay = (el, s) => { el.style.setProperty('--u', s.u); el.style.setProperty('--rot', s.rot + 'deg'); el.style.transform = at(s); };
export const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
// A played tile flies to its place and touches the wood this long after it left the hand (seconds): the moment for
// its sound. A batida is lifted and slammed, and lands later.
export const landing = (slam = false) => (reduced() ? 0 : slam ? 0.33 : 0.22);
export const sayTile = (tile) => { const [a, b] = TILES[tile]; return a === b ? t('tile.dbl', { a }) : t('tile', { a: b, b: a }); };

export class Board {
  constructor(root) { this.root = root; this.els = new Map(); this.ghosts = []; this.u = 24; this.key = ''; this.layout = null; }
  clear() { this.root.textContent = ''; this.root.classList.remove('quake', 'quake2'); this.els.clear(); this.ghosts = []; this.key = ''; this.layout = null; }
  // from(entry) gives { x, y } of where a newly played tile comes from; animate is false when catching up.
  // slam (0, or 1 to 4): the newest tile is a batida and comes down hard, harder the more it is worth.
  update(view, from, animate, slam = 0) {
    const line = view.chain, key = line.map(c => c.t + (c.f ? 'f' : '')).join(',') + '|' + view.origin;
    if (key === this.key) return;
    this.key = key;
    const on = new Set(line.map(c => c.t));
    for (const [id, el] of this.els) if (!on.has(id)) { el.remove(); this.els.delete(id); }
    const l = this.layout = layoutLine(line, view.origin);
    this.u = l.u;
    const lastPlayed = view.phase === 'playing' || view.last ? this.newest(view) : -1;
    line.forEach((c, i) => {
      const s = l.spots[i];
      let el = this.els.get(c.t);
      const fresh = !el;
      if (fresh) { el = tileEl(c.t, 'div', 'btile'); el.setAttribute('role', 'img'); el.setAttribute('aria-label', sayTile(c.t)); this.root.append(el); this.els.set(c.t, el); }
      lay(el, s);
      el.classList.toggle('last', c.t === lastPlayed);
      if (fresh && animate && !reduced()) {
        const o = from(c) || { x: s.x, y: s.y - 40 };
        if (slam && c.t === lastPlayed) { this.slam(el, s, o, slam); return; }
        el.animate([
          { transform: at(o, 0, -18) + ' scale(1.5)', opacity: 0.4, offset: 0 },
          { transform: at(s, 7) + ' scale(1.16)', opacity: 1, offset: 0.72 },
          { transform: at(s) + ' scale(1)', opacity: 1, offset: 1 },
        ], { duration: 340, easing: 'cubic-bezier(.2,.75,.3,1)' });
      }
    });
  }
  // The last tile of a hand: carried over its place, held a beat, and brought down. The table shows the blow.
  slam(el, s, o, n) {
    el.animate([
      { transform: at(o, 0, -24) + ' scale(1.5)', opacity: 0.4, offset: 0, easing: 'cubic-bezier(.2,.7,.3,1)' },
      { transform: at(s, 30) + ' scale(1.9)', opacity: 1, offset: 0.52, easing: 'cubic-bezier(.6,0,.9,.3)' },
      { transform: at(s) + ' scale(.94)', opacity: 1, offset: 0.8 },
      { transform: at(s) + ' scale(1)', opacity: 1, offset: 1 },
    ], { duration: 420 });
    setTimeout(() => {
      if (!el.isConnected) return;
      const ring = document.createElement('i');
      ring.className = 'shock'; ring.style.left = s.x + 'px'; ring.style.top = s.y + 'px';
      ring.addEventListener('animationend', () => ring.remove());
      this.root.append(ring);
      this.root.classList.remove('quake', 'quake2'); void this.root.offsetWidth; this.root.classList.add(n > 1 ? 'quake2' : 'quake');
    }, 336);
  }
  // The tile played last: the newest 'play' event names it.
  newest(view) { for (let i = view.events.length - 1; i >= 0; i--) if (view.events[i].kind === 'play') return view.events[i].tile; return -1; }
  // Shows where `tile` may go: one button per side in `sides`; `hint` (a side or -1) gets the waiter's glow.
  targets(view, tile, sides, hint, pick) {
    this.clearTargets();
    for (const side of sides) {
      const s = ghostSpot(view.chain, view.origin, tile, side, view.ends, this.u);
      const b = tileEl(tile, 'button', 'btile ghost' + (side === hint ? ' hint' : ''));
      lay(b, s);
      b.setAttribute('aria-label', t('aria.end' + side) + ': ' + sayTile(tile));
      b.addEventListener('click', () => pick(side));
      this.root.append(b); this.ghosts.push(b);
    }
  }
  clearTargets() { for (const g of this.ghosts) g.remove(); this.ghosts = []; }
}

export class Hand {
  constructor(root, onTap) { this.root = root; this.onTap = onTap; this.els = new Map(); this.order = []; }
  clear() { this.root.textContent = ''; this.els.clear(); this.order = []; }
  // The centre of a tile in the rack, for the flight to the table.
  where(tile) { const i = this.order.indexOf(tile); if (i < 0) return null; const xs = handXs(this.order.length); return { x: xs[i] + HAND.w / 2, y: HAND.y + HAND.h / 2 }; }
  // tiles: your hand. o.dull(tile): drawn dim; o.sel: the chosen tile; o.hint: the waiter's; o.live: your move; o.deal: a new hand.
  update(tiles, o) {
    const want = new Set(tiles);
    for (const [id, el] of this.els) if (!want.has(id)) { el.remove(); this.els.delete(id); }
    this.order = tiles.slice();
    const xs = handXs(tiles.length);
    tiles.forEach((id, i) => {
      let el = this.els.get(id);
      if (!el) {
        el = tileEl(id, 'button', 'htile');
        el.addEventListener('click', () => this.onTap(id));
        this.root.append(el); this.els.set(id, el);
        if (o.deal && !reduced()) el.animate([{ transform: `translate(${xs[i]}px,${HAND.y + 130}px)`, opacity: 0 }, { transform: `translate(${xs[i]}px,${HAND.y}px)`, opacity: 1 }], { duration: 300, delay: 70 * i, easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'backwards' });
      }
      const sel = o.sel === id, dull = o.dull(id);
      el.style.setProperty('--at', `translate(${xs[i]}px,${HAND.y - (sel ? 16 : o.live && !dull ? 6 : 0)}px)`);
      el.classList.toggle('sel', sel); el.classList.toggle('dull', dull); el.classList.toggle('hint', o.hint === id); el.classList.toggle('can', !!o.live && !dull);
      el.setAttribute('aria-label', sayTile(id)); el.setAttribute('aria-pressed', String(sel));
      el.tabIndex = o.live ? 0 : -1;
    });
  }
  refuse(tile) { const el = this.els.get(tile); if (!el) return; el.classList.remove('no'); void el.offsetWidth; el.classList.add('no'); }
  focusBy(step) {
    const list = this.order.map(id => this.els.get(id)); if (!list.length) return;
    const i = list.indexOf(document.activeElement);
    list[(i < 0 ? (step > 0 ? 0 : list.length - 1) : (i + step + list.length) % list.length)].focus({ preventScroll: true });
  }
}
export { tileName };
