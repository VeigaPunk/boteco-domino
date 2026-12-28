// Rules, scoring and the computer players of Boteco Dominó. Run: node tests/rules.mjs
import assert from 'node:assert/strict';
import * as L from '../logic.js';

function mulberry(seed) { return () => { seed = (seed + 0x6d2b79f5) >>> 0; let x = Math.imul(seed ^ (seed >>> 15), seed | 1); x ^= x + Math.imul(x ^ (x >>> 7), x | 61); return ((x ^ (x >>> 14)) >>> 0) / 4294967296; }; }
const T = L.tileId;
let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks++; };
const eq = (a, b, m) => { assert.deepEqual(a, b, m); checks++; };

// ---------- the set ----------
eq(L.TILES.length, 28, '28 tiles');
eq(L.TILES[L.SENA], [6, 6], 'the double six is tile 27');
eq(L.TILES.reduce((n, t) => n + t[0] + t[1], 0), 168, '168 pips in a set');
for (let n = 0; n <= 6; n++) eq(L.TILES.filter((_, i) => L.has(i, n)).length, 7, `seven tiles carry a ${n}`);

// ---------- batidas ----------
eq(L.batida(T(2, 5), [5, 1]), 'simple');
eq(L.batida(T(3, 3), [3, 1]), 'carroca');
eq(L.batida(T(3, 5), [3, 5]), 'laelo');
eq(L.batida(T(3, 5), [5, 3]), 'laelo');
eq(L.batida(T(4, 4), [4, 4]), 'cruzada');
eq(L.batida(T(4, 5), [4, 4]), 'laelo', 'a plain tile that goes on either end');
eq(L.endsAfter([5, 1], T(2, 5), 0), [2, 1]);
eq(L.endsAfter([5, 1], T(1, 1), 1), [5, 1]);
eq(L.endsAfter(null, T(6, 6), 1), [6, 6]);
eq(L.legalMoves([T(3, 5), T(0, 0)], [3, 5]).length, 2, 'lá-e-lô tile has two different moves');
eq(L.legalMoves([T(3, 5)], [3, 3]).length, 1, 'equal ends: one move');
eq(L.legalMoves([T(1, 2), T(6, 6)], null, L.SENA), [{ tile: L.SENA, side: 1 }], 'only the double six opens the match');

// ---------- a table played by hand ----------
function table(seed, opts = {}) {
  const ctx = { tick: 0, now: 0, random: mulberry(seed) };
  const ids = opts.ids || ['you'];
  const state = L.setup(ctx, ids, { rules: opts.rules, timed: opts.timed, seating: opts.seating });
  return { ctx, state };
}
function tick(g, n = 1) { for (let i = 0; i < n; i++) { g.ctx.tick = g.state.tick + 1; g.state = L.applyAction(g.state, null, { type: 'tick' }, g.ctx); } }

{
  const g = table(7);
  const v = L.viewFor(g.state, 'you', g.ctx);
  eq(v.seats.length, 4); eq(v.seats.map(s => s.count), [7, 7, 7, 7]);
  eq(v.seats.map(s => s.team), [0, 1, 0, 1], 'partners sit opposite');
  ok(v.seats[0].hand.length === 7 && v.seats.slice(1).every(s => s.hand === null), 'other hands are hidden');
  eq(v.seats.map(s => s.kind), ['human', 'bot', 'bot', 'bot']);
  const holder = g.state.seats.findIndex(s => s.hand.includes(L.SENA));
  eq(g.state.turn, holder, 'the double six leads'); eq(g.state.opener, L.SENA);
  ok(!JSON.stringify(v).includes('"hand":[') || JSON.stringify(v.seats.slice(1)).indexOf('"hand":[') < 0, 'no hidden hand leaks');
}

// The opener must be the double six.
{
  let g, seed = 1;
  do { g = table(seed++); } while (g.state.turn !== 0);
  const hand = g.state.seats[0].hand, other = hand.find(t => t !== L.SENA);
  ok(!L.validateAction(g.state, 'you', { type: 'play', tile: other, side: 1 }, g.ctx), 'another tile cannot open');
  ok(L.validateAction(g.state, 'you', { type: 'play', tile: L.SENA, side: 1 }, g.ctx), 'the double six can');
  ok(!L.validateAction(g.state, 'bot1', { type: 'play', tile: g.state.seats[1].hand[0], side: 1 }, g.ctx), 'a bot id cannot act');
  ok(!L.validateAction(g.state, 'you', { type: 'play', tile: L.SENA, side: 2 }, g.ctx), 'bad side');
  ok(!L.validateAction(g.state, 'you', { type: 'play', tile: L.SENA, side: 1, extra: 1 } && { type: 'pass' }, g.ctx), 'there is no pass action');
  g.state = L.applyAction(g.state, 'you', { type: 'play', tile: L.SENA, side: 1 }, g.ctx);
  eq(g.state.ends, [6, 6]); eq(g.state.turn, 1, 'play goes to the next seat'); eq(g.state.chain.length, 1);
}

// ---------- scoring, with hands set up by force ----------
function rig(hands, ends, turn, rules) {
  const g = table(3, { rules });
  g.state.seats.forEach((s, i) => { s.hand = hands[i].slice(); });
  g.state.ends = ends.slice(); g.state.chain = [{ t: T(ends[0], ends[1]), f: false, s: 0 }]; g.state.origin = 0; g.state.opener = null;
  g.state.turn = turn; g.state.passAt = 0; g.state.actAt = 0; g.state.turnEndsAt = 0; g.state.starter = turn;
  return g;
}
const filler = [T(0, 0), T(0, 1)];
{
  const g = rig([[T(2, 5)], filler, filler, filler], [5, 1], 0);
  g.state = L.applyAction(g.state, 'you', { type: 'play', tile: T(2, 5), side: 0 }, g.ctx);
  eq(g.state.last.how, 'simple'); eq(g.state.score, [1, 0]); eq(g.state.phase, 'handover'); eq(g.state.nextStarter, 0);
}
{
  const g = rig([[T(5, 5)], filler, filler, filler], [5, 1], 0);
  g.state = L.applyAction(g.state, 'you', { type: 'play', tile: T(5, 5), side: 0 }, g.ctx);
  eq(g.state.last.how, 'carroca'); eq(g.state.score, [2, 0]);
}
{
  const g = rig([[T(1, 5)], filler, filler, filler], [5, 1], 0);
  ok(L.validateAction(g.state, 'you', { type: 'play', tile: T(1, 5), side: 1 }, g.ctx), 'either end');
  g.state = L.applyAction(g.state, 'you', { type: 'play', tile: T(1, 5), side: 0 }, g.ctx);
  eq(g.state.last.how, 'laelo'); eq(g.state.score, [3, 0]);
}
{
  const g = rig([[T(4, 4)], filler, filler, filler], [4, 4], 0);
  g.state = L.applyAction(g.state, 'you', { type: 'play', tile: T(4, 4), side: 1 }, g.ctx);
  eq(g.state.last.how, 'cruzada'); eq(g.state.score, [4, 0]);
}
{
  // Special batidas off: every batida is one point.
  const g = rig([[T(4, 4)], filler, filler, filler], [4, 4], 0, { bonus: false });
  g.state = L.applyAction(g.state, 'you', { type: 'play', tile: T(4, 4), side: 1 }, g.ctx);
  eq(g.state.score, [1, 0]);
}
{
  // A closed line: the lighter pair takes one point and its lighter hand leads next.
  const g = rig([[T(6, 2), T(0, 0)], [T(5, 5)], [T(0, 1)], [T(4, 5)]], [6, 3], 0);
  g.state.chain = [{ t: T(3, 6), f: true, s: 0 }];
  g.state = L.applyAction(g.state, 'you', { type: 'play', tile: T(6, 2), side: 0 }, g.ctx);
  // ends are now [2, 3]; nobody holds a 2 or a 3
  eq(g.state.last.how, 'blocked'); eq(g.state.last.sums, [1, 19]); eq(g.state.last.team, 0); eq(g.state.score, [1, 0]);
  eq(g.state.nextStarter, 0, 'the lighter hand of the winning pair leads');
}
{
  // A tie on a closed line carries a point to the next round.
  const g = rig([[T(6, 2), T(0, 3 + 1)], [T(4, 4)], [T(0, 5)], [T(0, 1)]], [6, 3], 0);
  g.state.seats[0].hand = [T(6, 2), T(0, 4)]; g.state.seats[1].hand = [T(4, 4)]; g.state.seats[2].hand = [T(0, 5)]; g.state.seats[3].hand = [T(0, 1)];
  g.state = L.applyAction(g.state, 'you', { type: 'play', tile: T(6, 2), side: 0 }, g.ctx);
  eq(g.state.last.how, 'tie'); eq(g.state.last.sums, [9, 9]); eq(g.state.score, [0, 0]); eq(g.state.carry, 1);
  eq(g.state.nextStarter, g.state.starter, 'after a tie the same seat leads again');
  // The next batida is worth one more.
  g.state = L.applyAction(g.state, 'you', { type: 'continue' }, g.ctx);
  eq(g.state.phase, 'playing'); eq(g.state.round, 2); eq(g.state.opener, null, 'only the first round needs the double six');
  const h = rig([[T(2, 5)], filler, filler, filler], [5, 1], 0);
  h.state.carry = 1;
  h.state = L.applyAction(h.state, 'you', { type: 'play', tile: T(2, 5), side: 0 }, h.ctx);
  eq(h.state.score, [2, 0]); eq(h.state.carry, 0); eq(h.state.last.carried, 1);
}
{
  // Knocking: a seat with nothing to play passes by itself and the table remembers the numbers.
  const g = rig([[T(0, 0), T(0, 1)], [T(2, 2), T(5, 1)], filler, filler], [5, 6], 0);
  g.state.seats[2].hand = [T(1, 1), T(1, 2)]; g.state.seats[3].hand = [T(3, 3), T(3, 4)];
  g.state.turn = 3; tick(g, 0);
  // seat 0 cannot play on [5, 6]
  g.state.turn = 0; g.state.passAt = g.state.tick + L.config.passTicks;
  tick(g, L.config.passTicks + 1);
  eq(g.state.voids[0], [5, 6]); eq(g.state.turn, 1);
  ok(g.state.events.some(e => e.kind === 'pass' && e.seat === 0), 'a pass event');
}
{
  // The match ends at the target.
  const g = rig([[T(4, 4)], filler, filler, filler], [4, 4], 0, { target: 3 });
  g.state = L.applyAction(g.state, 'you', { type: 'play', tile: T(4, 4), side: 1 }, g.ctx);
  eq(g.state.phase, 'over'); eq(g.state.winner, 0);
  eq(L.viewFor(g.state, 'you', g.ctx).result, 'win');
  ok(L.viewFor(g.state, 'you', g.ctx).seats.every(s => Array.isArray(s.hand)), 'hands are turned up at the end');
  ok(!L.validateAction(g.state, 'you', { type: 'continue' }, g.ctx), 'nothing to continue after the match');
}
eq(L.cleanRules({ target: 5, bonus: 'x', level: 'nope' }), { target: 6, bonus: true, carry: true, level: 'boteco' });
eq(L.cleanRules({ target: 10, bonus: false, carry: false, level: 'pro' }), { target: 10, bonus: false, carry: false, level: 'pro' });

// ---------- whole matches between computer players ----------
function autoplay(seed, rules, humans = false) {
  const ctx = { tick: 0, now: 0, random: mulberry(seed) };
  let state = L.setup(ctx, humans ? ['a', 'b', 'c', 'd'] : [], { rules, seating: humans ? ['a', 'b', 'c', 'd'] : [null, null, null, null] });
  if (!humans) eq(state.seats.map(s => s.kind), ['bot', 'bot', 'bot', 'bot']);
  let rounds = 0, guard = 0, lastRound = 0;
  const hows = {};
  while (state.phase !== 'over' && guard++ < 200000) {
    if (state.phase === 'handover') {
      const l = state.last;
      hows[l.how] = (hows[l.how] || 0) + 1;
      // Every tile is either on the line or in a hand.
      const all = [...state.chain.map(c => c.t), ...state.seats.flatMap(s => s.hand)].sort((a, b) => a - b);
      assert.deepEqual(all, L.TILES.map((_, i) => i), 'tiles conserved');
      checkChain(state);
      if (humans) state = L.applyAction(state, 'a', { type: 'continue' }, ctx);
      else { state.ready = [0]; ctx.tick = state.tick + 1; state.handoverEndsAt = ctx.tick; state = L.applyAction(state, null, { type: 'tick' }, ctx); }
      rounds++;
      continue;
    }
    if (humans) {
      const seat = L.waitingOn(state);
      if (seat >= 0) {
        const id = state.seats[seat].id, v = L.viewFor(state, id, ctx);
        assert.ok(v.advice, 'the waiter always has a move when a person can play');
        assert.ok(L.validateAction(state, id, { type: 'play', ...v.advice }, ctx), 'the advice is legal');
        // Nobody sees another hand during play.
        v.seats.forEach((s, i) => { if (i !== v.you) assert.equal(s.hand, null); });
        state = L.applyAction(state, id, { type: 'play', ...v.advice }, ctx);
        continue;
      }
    }
    ctx.tick = state.tick + 1;
    state = L.applyAction(state, null, { type: 'tick' }, ctx);
    if (state.round !== lastRound) { lastRound = state.round; }
  }
  assert.ok(state.phase === 'over', 'the match ends');
  hows[state.last.how] = (hows[state.last.how] || 0) + 1;
  assert.ok(state.score[state.winner] >= state.rules.target);
  assert.ok(state.score[1 - state.winner] < state.rules.target);
  return { state, rounds: rounds + 1, hows };
}
function checkChain(state) {
  // Neighbouring halves match, and the ends are what the line shows.
  const shown = state.chain.map(c => (c.f ? [L.TILES[c.t][1], L.TILES[c.t][0]] : L.TILES[c.t]));
  for (let i = 1; i < shown.length; i++) assert.equal(shown[i - 1][1], shown[i][0], 'line matches at ' + i);
  if (shown.length) assert.deepEqual(state.ends, [shown[0][0], shown[shown.length - 1][1]]);
  assert.ok(state.origin >= 0 && state.origin < Math.max(1, shown.length));
}
const tally = {}; let totalRounds = 0;
for (const level of ['friendly', 'boteco', 'pro']) {
  for (let seed = 1; seed <= (level === 'pro' ? 12 : 60); seed++) {
    const r = autoplay(seed * 13 + level.length, { level });
    totalRounds += r.rounds;
    for (const k in r.hows) tally[k] = (tally[k] || 0) + r.hows[k];
  }
}
checks += 132;
ok(tally.simple > 0 && tally.carroca > 0 && tally.blocked > 0, 'the common endings all happen: ' + JSON.stringify(tally));
for (let seed = 1; seed <= 8; seed++) autoplay(seed + 500, { level: 'boteco', target: 3 }, true);
checks += 8;

// ---------- the levels differ in strength: a pro pair beats a friendly pair ----------
{
  // Seats 0 and 2 think at one level and seats 1 and 3 at another, by swapping the table's level before each move.
  let wins = 0, games = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const ctx = { tick: 0, now: 0, random: mulberry(seed * 977) };
    let state = L.setup(ctx, [], { rules: { level: 'boteco', target: 6 }, seating: [null, null, null, null] });
    const strong = seed % 2; // alternate which pair is strong
    let guard = 0;
    while (state.phase !== 'over' && guard++ < 100000) {
      if (state.phase === 'handover') { ctx.tick = state.tick + 1; state.handoverEndsAt = ctx.tick; }
      else if (state.turn >= 0) state.rules.level = L.teamOf(state.turn) === strong ? 'boteco' : 'friendly';
      ctx.tick = state.tick + 1;
      state = L.applyAction(state, null, { type: 'tick' }, ctx);
    }
    games++; if (state.winner === strong) wins++;
  }
  ok(wins / games > 0.55, `the boteco pair beats the friendly pair more often than not (${wins}/${games})`);
  console.log(`  strength: boteco pair won ${wins} of ${games} against a friendly pair`);
}

// ---------- membership: the house plays an absent person's seat ----------
{
  const g = table(11, { ids: ['a', 'b'], seating: ['a', null, 'b', null], timed: true });
  eq(g.state.seats.map(s => s.kind), ['human', 'bot', 'human', 'bot']);
  g.state = L.applyAction(g.state, null, { type: 'membership', player: 'b', connected: false }, g.ctx);
  let guard = 0;
  while (g.state.phase === 'playing' && guard++ < 5000) {
    const seat = L.waitingOn(g.state);
    if (seat === 0) { const v = L.viewFor(g.state, 'a', g.ctx); g.state = L.applyAction(g.state, 'a', { type: 'play', ...v.advice }, g.ctx); }
    else { assert.notEqual(seat, 2, 'the absent seat never waits for its person'); tick(g); }
  }
  ok(g.state.phase !== 'playing', 'the round finishes with an absent partner');
  // Timed table: an idle person is played for when the clock runs out.
  const h = table(12, { ids: ['a'], timed: true });
  let n = 0;
  while (L.waitingOn(h.state) !== 0 && n++ < 3000) tick(h);
  const before = h.state.seats[0].hand.length;
  ok(h.state.turnEndsAt > 0, 'a timed table has a turn clock');
  tick(h, L.config.turnTimeoutTicks + 2);
  ok(h.state.seats[0].hand.length === before - 1 && h.state.events.some(e => e.kind === 'timeout'), 'the clock plays the move');
  // An untimed table never does.
  const u = table(12, { ids: ['a'] });
  n = 0;
  while (L.waitingOn(u.state) !== 0 && n++ < 3000) tick(u);
  eq(u.state.turnEndsAt, 0);
}

// ---------- state is plain JSON ----------
{
  const g = table(5);
  tick(g, 40);
  const copy = JSON.parse(JSON.stringify(g.state));
  eq(copy, g.state, 'state survives JSON');
}

console.log(`rules: ${checks} checks passed; ${totalRounds} rounds played; endings ${JSON.stringify(tally)}`);
