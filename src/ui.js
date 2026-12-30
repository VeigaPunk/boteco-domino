// The name plates round the table, their speech bubbles and the chalk score. Names are player-chosen text: only ever text nodes.
import { seatSpots } from './layout.js';
import { t } from './i18n.js';

export function make(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
const put = (el, s) => { s = String(s); if (el.textContent !== s) el.textContent = s; };
// A seat's name as this viewer reads it.
export const seatName = (view, i) => (i === view.you ? t('you') : view.seats[i]?.name ?? '?');
// The two pairs as this viewer reads them: "Nós" and "Eles" at the table, "Dupla A" and "Dupla B" when watching.
export const teamName = (view, team) => (view.you < 0 ? t('team.' + team) : t(team === (view.you & 1) ? 'us' : 'them'));

export class SeatPlates {
  constructor(root) { this.root = root; this.els = []; this.key = ''; this.timers = []; this.hints = true; }
  build(view) {
    const key = JSON.stringify([view.seats.map(s => [s.id, s.name]), view.you]);
    if (key === this.key) return;
    this.key = key; this.root.textContent = '';
    const spots = seatSpots(view.you);
    this.els = view.seats.map((s, i) => {
      const sp = spots[i];
      const el = make('div', `plate ${sp.side}` + (sp.self ? ' self' : ''));
      el.dataset.team = view.you < 0 ? i & 1 : (i & 1) === (view.you & 1) ? 'us' : 'them';
      el.append(make('div', 'bubble'), make('div', 'nm', seatName(view, i)), make('div', 'tp'), make('div', 'backs'), make('div', 'vd'));
      el.style.left = sp.x + 'px'; el.style.top = sp.y + 'px';
      this.root.append(el);
      return el;
    });
    this.timers = this.els.map(() => 0);
  }
  update(view) {
    this.build(view);
    const playing = view.phase === 'playing';
    view.seats.forEach((s, i) => {
      const el = this.els[i], q = c => el.querySelector(c), me = i === view.you;
      el.classList.toggle('turn', playing && view.turn === i);
      el.classList.toggle('away', s.kind === 'human' && !s.connected);
      const role = view.you < 0 ? t('team.' + (i & 1)) : me ? t('yourSeat') : (i & 1) === (view.you & 1) ? t('partner') : t('rival');
      put(q('.tp'), s.kind === 'human' && !s.connected ? t('away') : role);
      // The tiles still in that hand, face down.
      const backs = q('.backs'), n = me || !playing ? 0 : s.count;
      if (backs.childElementCount !== n) backs.replaceChildren(...Array.from({ length: n }, () => make('i')));
      if (n) backs.setAttribute('aria-label', n === 1 ? t('aria.tiles1') : t('aria.tiles', { n })); else backs.removeAttribute('aria-label');
      // The numbers this seat knocked on.
      const vd = q('.vd'), show = this.hints && playing && s.voids.length > 0;
      const text = show ? s.voids.join(' ') : '';
      if (vd.dataset.v !== text) { vd.dataset.v = text; vd.replaceChildren(...(show ? [make('span', '', t('voids')), ...s.voids.map(n => make('b', 'n' + n, n))] : [])); }
    });
  }
  say(seat, text, cls = '', ms = 1500) {
    const b = this.els[seat]?.querySelector('.bubble');
    if (!b) return;
    b.className = 'bubble ' + cls; b.textContent = text; void b.offsetWidth; b.classList.add('show');
    clearTimeout(this.timers[seat]); this.timers[seat] = setTimeout(() => b.classList.remove('show'), ms);
  }
  hush() { this.els.forEach(el => el.querySelector('.bubble').classList.remove('show')); }
}

// The winners' room: two swags of bandeirinhas and a handful of confetti. Decoration only, never read aloud.
export function festa() {
  const colors = ['#ffd052', '#86c9ef', '#ff8f78', '#fbf4e2', '#8fd19e'], sag = 40, y0 = 52;
  let string = '', flags = '', n = 0;
  for (const [x0, x1] of [[-14, 480], [480, 974]]) {
    string += `M${x0} ${y0}Q${(x0 + x1) / 2} ${y0 + 2 * sag} ${x1} ${y0}`;
    for (let i = 1; i <= 12; i++, n++) {
      const k = i / 13, x = x0 + (x1 - x0) * k, y = y0 + 4 * sag * k * (1 - k), a = Math.atan2(4 * sag * (1 - 2 * k), x1 - x0) * 180 / Math.PI;
      flags += `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${a.toFixed(1)})"><path class="fl" d="M-11 0H11V27L0 19L-11 27Z" fill="${colors[n % colors.length]}" style="animation-delay:${-(n * 0.37 % 1.7).toFixed(2)}s"/></g>`;
    }
  }
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'flags'); svg.setAttribute('viewBox', '0 0 960 150');
  svg.innerHTML = `<path class="str" d="${string}"/>${flags}`;
  const bits = Array.from({ length: 22 }, (_, i) => {
    const b = make('i', i % 4 === 3 ? 'cap' : '');
    b.style.cssText = `left:${(3 + Math.random() * 94).toFixed(1)}%;background:${colors[i % colors.length]};--d:${(0.15 + Math.random() * 1.1).toFixed(2)}s;--t:${(2.3 + Math.random() * 1.5).toFixed(2)}s;--x:${Math.round(Math.random() * 120 - 60)}px;--r:${Math.round(Math.random() * 900 - 450)}deg`;
    return b;
  });
  return [svg, ...bits];
}

// Chalk tallies: four strokes and a fifth across them.
export function tally(n) {
  const groups = [];
  for (let left = n; left > 0; left -= 5) {
    const k = Math.min(5, left), w = k === 5 ? 30 : k * 7;
    let d = '';
    for (let i = 0; i < Math.min(4, k); i++) d += `M${3 + i * 7} ${3 + (i % 2)}L${4 + i * 7} ${21 - (i % 2)}`;
    if (k === 5) d += 'M0 17L29 6';
    groups.push(`<svg viewBox="0 0 ${w} 24" width="${w}" height="24" aria-hidden="true"><path d="${d}"/></svg>`);
  }
  return groups.join('');
}
