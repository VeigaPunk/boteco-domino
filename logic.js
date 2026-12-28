// Boteco Dominó: dominó de duplas as it is played at Brazilian bar tables, with one double-six set.
// Pure JSON state. Randomness comes only from ctx.random(); time comes only from ctx.tick.
//
// Tiles are numbers 0..27 (see TILES); 27 is the double six. Four seats, partners sit opposite: seats 0 and 2 are
// one pair, seats 1 and 3 the other. Play passes from a seat to the next index, which the table draws on its right
// (anticlockwise, as in Brazil).

export const meta = { minPlayers: 1, maxPlayers: 4, tickRate: 10, serverTick: true };

export const TILES = [];
for (let a = 0; a <= 6; a++) for (let b = a; b <= 6; b++) TILES.push([a, b]);
export const SENA = 27; // the double six opens the first round
export const isDouble = (t) => TILES[t][0] === TILES[t][1];
export const pipsOf = (t) => TILES[t][0] + TILES[t][1];
export const has = (t, n) => TILES[t][0] === n || TILES[t][1] === n;
export const tileId = (a, b) => TILES.findIndex((x) => (x[0] === a && x[1] === b) || (x[0] === b && x[1] === a));
// How a round can end, and what a batida is worth with the special batidas on.
export const POINTS = { simple: 1, carroca: 2, laelo: 3, cruzada: 4, blocked: 1, tie: 0 };
export const teamOf = (seat) => seat & 1;

export const config = {
  seats: 4, minSeats: 4, maxSeats: 4, handSize: 7,
  turnTimeoutTicks: 300,      // 30 s human clock at a timed (online) table; running out plays the waiter's move
  botThinkTicks: [9, 17],     // computer players (and absent people) play after this many ticks
  passTicks: 11,              // a seat with nothing to play knocks after this long
  handoverTicks: 250,         // at a timed table the round summary stays up this long unless everybody continues
  targets: [3, 6, 10],        // points that win the match
  // How each regular bends the shared play values.
  temperaments: {
    steady: { pip: 0.14, dbl: 1.3, grip: 0.9, block: 1.6, help: 1.4, noise: 0.08 },
    sly:    { pip: 0.10, dbl: 1.0, grip: 1.0, block: 2.3, help: 1.2, noise: 0.12 },
    bold:   { pip: 0.22, dbl: 1.9, grip: 0.6, block: 1.2, help: 1.0, noise: 0.16 },
    cautious: { pip: 0.12, dbl: 1.2, grip: 1.3, block: 1.3, help: 1.8, noise: 0.08 },
  },
  // The regulars, by seat: your partner sits at 2, the other pair at 1 and 3. Seat 0's stand-in is only ever used
  // by tests that fill every seat with a computer player.
  botRoster: [
    { name: 'Neco', temper: 'cautious' },
    { name: 'Seu Agenor', temper: 'steady' },
    { name: 'Dona Zuleide', temper: 'sly' },
    { name: 'Tião', temper: 'bold' },
  ],
  // Table level. friendly: loose picks, no memory of who knocked. boteco: remembers the knocks. pro: also plays the
  // round out in its head against random deals of the tiles it cannot see (never against the real hidden hands).
  levels: { friendly: { noise: 5, infer: false, sims: 0 }, boteco: { noise: 0.9, infer: true, sims: 0 }, pro: { noise: 0.2, infer: true, sims: 20 } },
  adviceSims: 48,             // the waiter's advice plays out this many random deals per candidate move
};

const MAX_EVENTS = 40;
const DEFAULT_RULES = { target: 6, bonus: true, carry: true, level: 'boteco' };

// ---------- small utilities ----------

function randomFloat(ctx) {
  if (!ctx || typeof ctx.random !== 'function') return 0.5;
  const r = ctx.random();
  if (typeof r !== 'number' || !isFinite(r)) return 0.5;
  return r <= 0 ? 0 : r >= 1 ? 0.999999999 : r;
}
function shuffle(list, random) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    const t = list[i]; list[i] = list[j]; list[j] = t;
  }
  return list;
}
function mulberry(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let t = Math.imul(seed ^ (seed >>> 15), seed | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function event(state, kind, extra) {
  state.serial = (state.serial || 0) + 1;
  state.events.push({ id: state.serial, kind, tick: state.tick, ...extra });
  if (state.events.length > MAX_EVENTS) state.events.splice(0, state.events.length - MAX_EVENTS);
}
const seatIndexById = (state, playerId) => state.seats.findIndex((s) => s.id === playerId && s.kind === 'human');
const sum = (hand) => hand.reduce((n, t) => n + pipsOf(t), 0);
// A person at the table who is there to play their own tiles.
const present = (s) => s.kind === 'human' && s.connected;

export function cleanRules(o, base) {
  const b = base || DEFAULT_RULES, r = o && typeof o === 'object' ? o : {};
  return {
    target: config.targets.includes(r.target) ? r.target : b.target,
    bonus: typeof r.bonus === 'boolean' ? r.bonus : b.bonus,
    carry: typeof r.carry === 'boolean' ? r.carry : b.carry,
    level: Object.prototype.hasOwnProperty.call(config.levels, r.level) ? r.level : b.level,
  };
}

// ---------- the rules of the line ----------

// The ends after `tile` goes on `side` (0 left, 1 right) of a line with `ends` (null: an empty table).
export function endsAfter(ends, tile, side) {
  const [a, b] = TILES[tile];
  if (!ends) return [a, b];
  const out = ends.slice();
  out[side] = a === ends[side] ? b : a;
  return out;
}
// Every legal move for a hand: [{ tile, side }]. With both ends showing the same number the two sides are the same
// move, listed once (side 1); playTile() still accepts either side, so the table can keep the line balanced.
export function legalMoves(hand, ends, opener = null) {
  const out = [];
  if (!ends) { for (const t of hand) if (opener === null || t === opener) out.push({ tile: t, side: 1 }); return out; }
  for (const t of hand) {
    const l = has(t, ends[0]), r = has(t, ends[1]);
    if (ends[0] === ends[1]) { if (l) out.push({ tile: t, side: 1 }); continue; }
    if (l) out.push({ tile: t, side: 0 });
    if (r) out.push({ tile: t, side: 1 });
  }
  return out;
}
export const canPlay = (hand, ends, opener = null) => (ends ? hand.some((t) => has(t, ends[0]) || has(t, ends[1])) : hand.some((t) => opener === null || t === opener));
// What kind of batida the last tile makes on these ends.
export function batida(tile, ends) {
  const both = !!ends && has(tile, ends[0]) && has(tile, ends[1]);
  return isDouble(tile) ? (both ? 'cruzada' : 'carroca') : both ? 'laelo' : 'simple';
}
const batidaPoints = (kind, rules) => (rules.bonus ? POINTS[kind] : 1);

// ---------- setup and dealing ----------

// humanIds: the people, in the order they sit down. options.seating places them: an array of four entries, a
// player id or null for a computer player; without it the people fill seats 0, 2, 1, 3 (a second person is the
// first one's partner). options.timed turns the turn clock on (online tables).
export function setup(ctx, humanIds, options = {}) {
  const ids = Array.isArray(humanIds) ? humanIds.filter((x) => typeof x === 'string') : [];
  const names = options.names && typeof options.names === 'object' ? options.names : {};
  let seating = Array.isArray(options.seating) && options.seating.length === 4 ? options.seating.map((x) => (ids.includes(x) ? x : null)) : null;
  if (!seating || !seating.some(Boolean)) { seating = [null, null, null, null]; [0, 2, 1, 3].forEach((seat, k) => { if (ids[k]) seating[seat] = ids[k]; }); }
  const state = {
    tick: ctx?.tick || 0, phase: 'playing', round: 0, serial: 0, events: [],
    rules: { ...cleanRules(options.rules), timed: options.timed === true },
    seats: seating.map((id, i) => {
      if (id) return { id, name: String(names[id] ?? (id === 'you' ? 'You' : id)).trim().slice(0, 16) || 'Player', kind: 'human', temper: null, connected: true, hand: [] };
      const b = config.botRoster[i];
      return { id: 'bot' + i, name: b.name, kind: 'bot', temper: b.temper, connected: true, hand: [] };
    }),
    score: [0, 0], carry: 0, chain: [], origin: 0, ends: null,
    turn: -1, actAt: 0, passAt: 0, turnEndsAt: 0, starter: -1, nextStarter: -1, opener: null,
    voids: [[], [], [], []], last: null, ready: [], handoverEndsAt: 0, winner: null,
  };
  deal(state, ctx);
  return state;
}

function deal(state, ctx) {
  const random = () => randomFloat(ctx);
  state.round++;
  const set = shuffle(TILES.map((_, i) => i), random);
  state.seats.forEach((s, i) => { s.hand = set.slice(i * 7, i * 7 + 7).sort((a, b) => a - b); });
  state.chain = []; state.origin = 0; state.ends = null; state.voids = [[], [], [], []];
  state.phase = 'playing'; state.ready = []; state.handoverEndsAt = 0;
  // The double six opens the match. After that, whoever won the last round leads with any tile.
  if (state.round === 1 || state.nextStarter < 0) { state.starter = state.seats.findIndex((s) => s.hand.includes(SENA)); state.opener = SENA; }
  else { state.starter = state.nextStarter; state.opener = null; }
  event(state, 'hand', { round: state.round, seat: state.starter });
  beginTurn(state, state.starter, ctx);
}

function beginTurn(state, seat, ctx) {
  const s = state.seats[seat];
  state.turn = seat; state.actAt = 0; state.passAt = 0; state.turnEndsAt = 0;
  if (!canPlay(s.hand, state.ends, state.opener)) state.passAt = state.tick + config.passTicks;
  else if (present(s)) state.turnEndsAt = state.rules.timed ? state.tick + config.turnTimeoutTicks : 0;
  else state.actAt = state.tick + think(ctx);
  event(state, 'turn', { seat });
}
const think = (ctx) => { const [lo, hi] = config.botThinkTicks; return lo + Math.floor(randomFloat(ctx) * (hi - lo + 1)); };

// ---------- playing ----------

function playTile(state, seat, tile, side, ctx) {
  const s = state.seats[seat], [a, b] = TILES[tile], before = state.ends;
  const kind = batida(tile, before);
  s.hand.splice(s.hand.indexOf(tile), 1);
  if (!before) { state.chain = [{ t: tile, f: false, s: seat }]; state.origin = 0; state.ends = [a, b]; }
  else if (side === 1) { state.chain.push({ t: tile, f: a !== before[1], s: seat }); state.ends = endsAfter(before, tile, 1); }
  else { state.chain.unshift({ t: tile, f: b !== before[0], s: seat }); state.origin++; state.ends = endsAfter(before, tile, 0); }
  state.opener = null;
  event(state, 'play', { seat, tile, side, left: s.hand.length });
  if (!s.hand.length) { finish(state, { how: kind, seat, tile }, ctx); return; }
  if (!state.seats.some((x) => canPlay(x.hand, state.ends))) { finish(state, { how: 'blocked', seat, tile }, ctx); return; }
  beginTurn(state, (seat + 1) % 4, ctx);
}

function knock(state, ctx) {
  const seat = state.turn;
  for (const n of state.ends) if (!state.voids[seat].includes(n)) state.voids[seat].push(n);
  state.voids[seat].sort((x, y) => x - y);
  event(state, 'pass', { seat });
  beginTurn(state, (seat + 1) % 4, ctx);
}

function finish(state, { how, seat, tile }, ctx) {
  const pips = state.seats.map((s) => sum(s.hand)), sums = [pips[0] + pips[2], pips[1] + pips[3]];
  let team = teamOf(seat), points = 0, carried = 0;
  if (how === 'blocked') {
    if (sums[0] === sums[1]) { how = 'tie'; team = -1; if (state.rules.carry) state.carry++; }
    else {
      team = sums[0] < sums[1] ? 0 : 1;
      // The lighter hand of the winning pair leads the next round.
      const a = team, b = team + 2;
      state.nextStarter = pips[a] <= pips[b] ? a : b;
    }
  } else state.nextStarter = seat;
  if (team >= 0) { carried = state.carry; state.carry = 0; points = (how === 'blocked' ? 1 : batidaPoints(how, state.rules)) + carried; state.score[team] += points; }
  else state.nextStarter = state.starter;
  state.last = { how, team, points, carried, seat, tile, pips, sums, round: state.round };
  state.turn = -1; state.actAt = 0; state.passAt = 0; state.turnEndsAt = 0;
  event(state, 'end', { how, team, seat, points });
  if (team >= 0 && state.score[team] >= state.rules.target) {
    state.phase = 'over'; state.winner = team;
    event(state, 'over', { team });
  } else {
    state.phase = 'handover'; state.ready = [];
    state.handoverEndsAt = state.rules.timed ? state.tick + config.handoverTicks : 0;
  }
}

// ---------- the computer players ----------

// Tiles nobody has shown yet, from one seat's point of view.
function unseenFor(state, seat) {
  const gone = new Set(state.seats[seat].hand);
  for (const c of state.chain) gone.add(c.t);
  return TILES.map((_, i) => i).filter((t) => !gone.has(t));
}
// The cheap play values, shared by every level: what is good about putting `tile` on `side`.
function rate(move, hand, ends, me, k, w) {
  const { tile, side } = move, [a, b] = TILES[tile];
  const ne = endsAfter(ends, tile, side), rest = hand.filter((t) => t !== tile);
  if (!rest.length) return 100 + POINTS[batida(tile, ends)];
  const mine = (n) => rest.reduce((c, t) => c + (has(t, n) ? 1 : 0), 0);
  const nums = ne[0] === ne[1] ? [ne[0]] : ne;
  let v = (a + b) * w.pip + (a === b ? w.dbl : 0);
  const grip = nums.reduce((c, n) => c + mine(n), 0);
  v += w.grip * grip - (grip ? 0 : 1.2);
  if (!k) return v;
  // What the knocks have told the table.
  const nxt = (me + 1) % 4, par = (me + 2) % 4, prv = (me + 3) % 4, vd = (s, n) => k.voids[s].includes(n);
  for (const n of nums) {
    if (vd(nxt, n)) v += w.block * 0.5;
    if (vd(prv, n)) v += w.block * 0.3;
    if (vd(par, n)) v -= w.help * 0.5;
    // A number only this hand still holds: the end is mine alone. One nobody holds is a dead end.
    const out = k.unseen.reduce((c, t) => c + (has(t, n) ? 1 : 0), 0);
    if (out === 0) v += mine(n) ? 1.2 : -0.6;
  }
  if (nums.every((n) => vd(nxt, n))) v += w.block;
  if (nums.every((n) => vd(par, n))) v -= w.help;
  // Closing the line for certain: worth it only with the lighter pair.
  if (!k.unseen.some((t) => has(t, ne[0]) || has(t, ne[1])) && !grip) {
    const total = sum(k.unseen), share = k.counts[par] / Math.max(1, k.counts[nxt] + k.counts[par] + k.counts[prv]);
    const ours = sum(rest) + total * share, theirs = total * (1 - share);
    v += ours < theirs - 3 ? 6 : ours > theirs + 3 ? -8 : -2;
  }
  return v;
}
// One random deal of the unseen tiles to the other three seats that respects the hand sizes and, when it can, the knocks.
function sampleDeal(k, me, random) {
  const order = [1, 2, 3].map((d) => (me + d) % 4);
  for (let attempt = 0; attempt < 12; attempt++) {
    const hands = [[], [], [], []], strict = attempt < 9;
    let ok = true;
    // The most constrained tiles first.
    const tiles = shuffle(k.unseen.slice(), random);
    if (strict) tiles.sort((x, y) => fits(x) - fits(y));
    function fits(t) { return order.reduce((c, s) => c + (k.voids[s].some((n) => has(t, n)) ? 0 : 1), 0); }
    for (const t of tiles) {
      const open = order.filter((s) => hands[s].length < k.counts[s] && (!strict || !k.voids[s].some((n) => has(t, n))));
      if (!open.length) { ok = false; break; }
      // Weighted by the room left, so the deal is not skewed toward the first seat.
      let pick = random() * open.reduce((c, s) => c + (k.counts[s] - hands[s].length), 0);
      let seat = open[open.length - 1];
      for (const s of open) { pick -= k.counts[s] - hands[s].length; if (pick < 0) { seat = s; break; } }
      hands[seat].push(t);
    }
    if (ok) return hands;
  }
  return null;
}
// Plays a round to its end with the cheap values for every seat. Returns points for seat `me`'s pair (negative: the others).
function playout(hands, ends, turn, me, rules, w) {
  for (let guard = 0; guard < 120; guard++) {
    const hand = hands[turn], moves = legalMoves(hand, ends);
    if (moves.length) {
      let best = moves[0], bv = -Infinity;
      for (const m of moves) { const v = rate(m, hand, ends, turn, null, w); if (v > bv) { bv = v; best = m; } }
      const kind = batida(best.tile, ends);
      ends = endsAfter(ends, best.tile, best.side);
      hand.splice(hand.indexOf(best.tile), 1);
      if (!hand.length) return (teamOf(turn) === teamOf(me) ? 1 : -1) * batidaPoints(kind, rules);
      if (!hands.some((h) => canPlay(h, ends))) {
        const a = sum(hands[0]) + sum(hands[2]), b = sum(hands[1]) + sum(hands[3]);
        return a === b ? 0 : (a < b ? 0 : 1) === teamOf(me) ? 1 : -1;
      }
    }
    turn = (turn + 1) % 4;
  }
  return 0;
}
// The move a seat would make: the cheap values, the knocks it remembers, and at the top level a look ahead.
function chooseMove(state, seat, params, temper, random) {
  const hand = state.seats[seat].hand, moves = legalMoves(hand, state.ends, state.opener);
  if (moves.length <= 1) return moves[0] || null;
  const w = config.temperaments[temper] || config.temperaments.steady;
  const k = params.infer ? { voids: state.voids, unseen: unseenFor(state, seat), counts: state.seats.map((s) => s.hand.length) } : null;
  const scores = moves.map((m) => rate(m, hand, state.ends, seat, k, w));
  if (params.sims > 0 && k && state.ends) {
    const plain = config.temperaments.steady, totals = moves.map(() => 0);
    let done = 0;
    for (let i = 0; i < params.sims; i++) {
      const deal = sampleDeal(k, seat, random);
      if (!deal) continue;
      done++;
      moves.forEach((m, j) => {
        const hands = deal.map((h) => h.slice());
        hands[seat] = hand.filter((t) => t !== m.tile);
        const ends = endsAfter(state.ends, m.tile, m.side);
        let r;
        if (!hands[seat].length) r = batidaPoints(batida(m.tile, state.ends), state.rules);
        else if (!hands.some((h) => canPlay(h, ends))) { const a = sum(hands[0]) + sum(hands[2]), b = sum(hands[1]) + sum(hands[3]); r = a === b ? 0 : (a < b ? 0 : 1) === teamOf(seat) ? 1 : -1; }
        else r = playout(hands, ends, (seat + 1) % 4, seat, state.rules, plain);
        totals[j] += r;
      });
    }
    // The look ahead leads; the cheap values break ties and keep the play sensible.
    if (done) moves.forEach((_, j) => { scores[j] = (totals[j] / done) * 4 + scores[j] * 0.35; });
  }
  let best = 0, bv = -Infinity;
  const noise = params.noise + (params.temperNoise ? w.noise : 0);
  scores.forEach((v, j) => { const x = v + (noise ? (random() - 0.5) * 2 * noise : 0); if (x > bv) { bv = x; best = j; } });
  return moves[best];
}
// With both ends alike the side is only a matter of where the tile lies: the shorter arm.
const tidySide = (state, move) => (state.ends && state.ends[0] === state.ends[1] ? (state.origin <= state.chain.length - 1 - state.origin ? 0 : 1) : move.side);

// The waiter's advice for a seat, worked out once per position.
const adviceCache = new Map();
function adviceFor(state, seat) {
  const hand = state.seats[seat].hand;
  const key = [state.round, state.chain.length, seat, hand.join('.'), state.ends ? state.ends.join('.') : '-', state.rules.level].join('|');
  if (adviceCache.has(key)) return adviceCache.get(key);
  const random = mulberry((state.round * 7919 + state.chain.length * 104729 + seat * 31 + sum(hand)) >>> 0);
  const m = chooseMove(state, seat, { noise: 0, infer: true, sims: config.adviceSims }, 'steady', random);
  const out = m ? { tile: m.tile, side: tidySide(state, m) } : null;
  if (adviceCache.size > 24) adviceCache.delete(adviceCache.keys().next().value);
  adviceCache.set(key, out);
  return out;
}

function botPlay(state, ctx) {
  const seat = state.turn, s = state.seats[seat];
  const level = config.levels[state.rules.level] || config.levels.boteco;
  // An absent person's seat is played by the house: steady, at the table's level.
  const m = chooseMove(state, seat, { ...level, temperNoise: true }, s.temper || 'steady', () => randomFloat(ctx));
  if (m) playTile(state, seat, m.tile, tidySide(state, m), ctx);
}

// ---------- the engine's three entry points ----------

export function validateAction(state, playerId, action, ctx) {
  if (!state || !action || typeof action !== 'object') return false;
  if (playerId === null) {
    if (action.type === 'tick') return true;
    if (action.type === 'membership') return typeof action.player === 'string' && typeof action.connected === 'boolean' && seatIndexById(state, action.player) >= 0;
    return false;
  }
  const seat = seatIndexById(state, playerId);
  if (seat < 0) return false;
  if (action.type === 'continue') return state.phase === 'handover' && !state.ready.includes(seat);
  if (action.type === 'play') {
    if (state.phase !== 'playing' || state.turn !== seat || state.passAt) return false;
    const { tile, side } = action, hand = state.seats[seat].hand;
    if (!Number.isInteger(tile) || !hand.includes(tile) || (side !== 0 && side !== 1)) return false;
    if (!state.ends) return state.opener === null || tile === state.opener;
    return has(tile, state.ends[side]);
  }
  return false;
}

export function applyAction(state, playerId, action, ctx) {
  if (!validateAction(state, playerId, action, ctx)) return state;
  if (ctx && Number.isInteger(ctx.tick) && ctx.tick > state.tick) state.tick = ctx.tick;
  if (action.type === 'tick') { step(state, ctx); return state; }
  if (action.type === 'membership') {
    const seat = seatIndexById(state, action.player), s = state.seats[seat];
    s.connected = action.connected;
    if (state.phase === 'playing' && state.turn === seat && !state.passAt) {
      // The house takes over a seat left in the middle of its turn; a person back in time gets a fresh clock.
      if (action.connected) { state.actAt = 0; state.turnEndsAt = state.rules.timed ? state.tick + config.turnTimeoutTicks : 0; }
      else { state.turnEndsAt = 0; state.actAt = state.tick + think(ctx); }
    }
    if (state.phase === 'handover') maybeDeal(state, ctx);
    return state;
  }
  const seat = seatIndexById(state, playerId);
  if (action.type === 'continue') { state.ready.push(seat); maybeDeal(state, ctx); return state; }
  playTile(state, seat, action.tile, action.side, ctx);
  return state;
}

// The next round is dealt when everyone at the table has asked for it. At one device (no clock) one tap is enough.
function maybeDeal(state, ctx) {
  const people = state.seats.map((s, i) => (present(s) ? i : -1)).filter((i) => i >= 0);
  const all = people.every((i) => state.ready.includes(i));
  if ((!state.rules.timed && state.ready.length) || (people.length && all) || !people.length) deal(state, ctx);
}

function step(state, ctx) {
  if (state.phase === 'handover') { if (state.handoverEndsAt && state.tick >= state.handoverEndsAt) deal(state, ctx); return; }
  if (state.phase !== 'playing') return;
  if (state.passAt) { if (state.tick >= state.passAt) knock(state, ctx); return; }
  if (state.actAt) { if (state.tick >= state.actAt) botPlay(state, ctx); return; }
  if (state.turnEndsAt && state.tick >= state.turnEndsAt) {
    const seat = state.turn, m = adviceFor(state, seat);
    event(state, 'timeout', { seat });
    if (m) playTile(state, seat, m.tile, m.side, ctx);
  }
}

// What one player may see. Other hands are counts only until the round is over, when every hand is turned up.
export function viewFor(state, playerId, ctx) {
  const you = seatIndexById(state, playerId), open = state.phase !== 'playing';
  const mine = state.phase === 'playing' && you >= 0 && state.turn === you && !state.passAt;
  return {
    selfId: playerId, you, phase: state.phase, round: state.round, tick: state.tick,
    rules: { ...state.rules, turnTimeoutTicks: config.turnTimeoutTicks, tickRate: meta.tickRate },
    seats: state.seats.map((s, i) => ({
      id: s.id, name: s.name, kind: s.kind, temper: s.temper, connected: s.connected, team: teamOf(i), count: s.hand.length,
      hand: i === you || open ? s.hand.slice() : null, voids: state.voids[i].slice(),
    })),
    score: state.score.slice(), carry: state.carry,
    chain: state.chain.map((c) => ({ t: c.t, f: c.f, s: c.s })), origin: state.origin, ends: state.ends ? state.ends.slice() : null,
    turn: state.turn, passing: !!state.passAt, opener: state.opener, turnEndsAt: state.turnEndsAt, starter: state.starter,
    last: open && state.last ? { ...state.last, pips: state.last.pips.slice(), sums: state.last.sums.slice() } : null,
    handoverEndsAt: state.handoverEndsAt, ready: you >= 0 && state.ready.includes(you),
    winner: state.winner, result: state.phase === 'over' && you >= 0 ? (state.winner === teamOf(you) ? 'win' : 'loss') : null,
    advice: mine ? adviceFor(state, you) : null,
    events: state.events.slice(),
  };
}

// For tests and tools: the seat whose move the table is waiting for, if it is a person's.
export const waitingOn = (state) => (state.phase === 'playing' && state.turn >= 0 && !state.passAt && !state.actAt ? state.turn : -1);
