// The table protocol end to end, in memory: a host and its guests over channel pairs, with a clock the test owns.
// Run: node tests/room.mjs
import * as L from '../logic.js';
import { createHost, createGuest, channelPair, cleanAction, cleanSettings, parseRoomCode, sanitizeView, MAX_HUMANS, TICK_MS } from '../src/room.js';

let checks = 0;
const ok = (cond, what) => { checks++; if (!cond) { console.error('FAILED: ' + what); process.exit(1); } };
function mulberry(seed) { return () => { seed = (seed + 0x6d2b79f5) >>> 0; let x = Math.imul(seed ^ (seed >>> 15), seed | 1); x ^= x + Math.imul(x ^ (x >>> 7), x | 61); return ((x ^ (x >>> 14)) >>> 0) / 4294967296; }; }
const settle = () => new Promise(r => setTimeout(r, 0));

function table(seed = 7, settings = {}) {
  let clock = 0;
  const now = () => clock;
  const host = createHost({ L, hostName: 'Ana', settings, now, random: mulberry(seed) });
  const guests = [];
  const join = (name, resume) => {
    const [a, b] = channelPair();
    const port = host.attach(a);
    a.onText = port.receive; a.onClose = port.drop;
    const g = createGuest({ channel: b, name, resume, now });
    b.onText = t => g.receive(t); b.onClose = () => g.dropped();
    g.raw = b; g.start(); guests.push(g);
    return g;
  };
  const step = async (ms = TICK_MS) => { clock += ms; host.pump(); for (const g of guests) g.pulse(); await settle(); };
  return { host, guests, join, step, now };
}

// ---- room codes and cleaning
ok(parseRoomCode(' abc234 ').code === 'ABC234', 'a typed code is tidied');
ok(parseRoomCode('').error === 'empty' && parseRoomCode('!!').error, 'bad codes are refused');
ok(parseRoomCode('botecodomino://join?room=ABC234').code === 'ABC234', 'an invitation link carries its code');
ok(cleanAction({ type: 'play', tile: 27, side: 1, extra: 1 }).extra === undefined, 'actions are rebuilt');
ok(cleanAction({ type: 'play', tile: 28, side: 0 }) === null && cleanAction({ type: 'play', tile: 3, side: 2 }) === null, 'tiles and sides are checked');
ok(cleanAction({ type: 'tick' }) === null && cleanAction({ type: 'membership' }) === null, 'guests cannot send the table\'s own actions');
ok(cleanSettings({ target: 99, level: 'x' }).target === 6 && cleanSettings({ target: 10 }).target === 10, 'settings fall back to the defaults');

// ---- a lobby fills: the first guest is the host's partner
{
  const t = table();
  const bia = t.join('Bia'); await t.step();
  ok(bia.status === 'lobby' && bia.lobby.seats[2]?.you, 'the first guest sits across from the host');
  const caio = t.join('Caio'), duda = t.join('Duda'); await t.step();
  ok(caio.lobby.seats[1]?.you && duda.lobby.seats[3]?.you, 'the next two take the other pair');
  ok(t.host.lobby().seats.every(Boolean) && t.host.lobby().seats[0].host, 'four people seated');
  const eva = t.join('Eva'); await t.step();
  ok(eva.status === 'refused' && eva.reason === 'full', 'a fifth person is told the table is full');
  ok(MAX_HUMANS === 4, 'four seats');
  // the host changes partner
  ok(t.host.rotate(), 'seats can be moved in the lobby'); await t.step();
  ok(duda.lobby.seats[1]?.you && bia.lobby.seats[3]?.you && caio.lobby.seats[2]?.you, 'rotation moves every guest one seat');
  t.host.setSettings({ target: 3, bonus: false }); await t.step();
  ok(bia.lobby.settings.target === 3 && bia.lobby.settings.bonus === false, 'guests see the house rules');

  // ---- a whole match, every person following the waiter
  ok(t.host.deal(), 'the host deals'); await t.step();
  ok(t.guests.slice(0, 3).every(g => g.status === 'table' && g.view), 'everyone is at the table');
  ok(!t.host.rotate(), 'no moving seats mid-match');
  for (const g of t.guests.slice(0, 3)) {
    const v = g.view;
    ok(v.seats.filter(s => s.hand).length === 1 && v.seats[v.you].hand.length === 7, g.id + ' sees only their own tiles');
    ok(v.seats.every(s => s.kind === 'human'), 'no computer at a full table');
  }
  ok(new Set([t.host.view().you, ...t.guests.slice(0, 3).map(g => g.view.you)]).size === 4, 'four different seats');
  ok(caio.view.you === 2 && (caio.view.you & 1) === 0, 'the rotated partner sits across');
  let guard = 0, cheats = 0;
  while (t.host.view().phase !== 'over' && guard++ < 20000) {
    const hv = t.host.view();
    if (hv.phase === 'handover') { if (!hv.ready) t.host.act({ type: 'continue' }); for (const g of t.guests.slice(0, 3)) if (g.view && !g.view.ready && g.view.phase === 'handover') g.act({ type: 'continue' }); }
    else {
      if (hv.turn === hv.you && !hv.passing && hv.advice) t.host.act({ type: 'play', tile: hv.advice.tile, side: hv.advice.side });
      for (const g of t.guests.slice(0, 3)) {
        const v = g.view;
        if (v.turn === v.you && !v.passing && v.advice) g.act({ type: 'play', tile: v.advice.tile, side: v.advice.side });
        // now and then somebody tries a tile they do not hold, out of turn
        else if (guard % 37 === 0) { cheats++; g.act({ type: 'play', tile: (v.seats[v.you].hand[0] + 5) % 28, side: 0 }); }
      }
    }
    await t.step();
    const s = t.host.state;
    const all = [...s.seats.flatMap(x => x.hand), ...s.chain.map(c => c.t)];
    if (s.phase === 'playing') ok(all.length === 28 && new Set(all).size === 28, 'all 28 tiles accounted for');
  }
  ok(t.host.view().phase === 'over' && t.host.view().score.some(x => x >= 3), 'the match reaches its target');
  ok(cheats > 0, 'the test tried to cheat');
  await t.step(400);
  ok(bia.view.phase === 'over' && bia.view.winner === t.host.view().winner, 'guests see the same ending');
  ok((bia.view.result === 'win') === ((bia.view.you & 1) === bia.view.winner), 'each sees their own result');
  ok(t.host.toLobby(), 'back to the lobby'); await t.step();
  ok(bia.status === 'lobby' && bia.view === null, 'guests follow to the lobby');
  t.host.close(); await t.step();
  ok(bia.status === 'closed' && bia.reason === 'host-left', 'closing the table tells the guests');
}

// ---- two people and two computers; a guest leaves and comes back
{
  const t = table(11);
  const bia = t.join('Bia'); await t.step();
  t.host.deal(); await t.step();
  const v = bia.view;
  ok(v.you === 2 && v.seats[1].kind === 'bot' && v.seats[3].kind === 'bot', 'the computer takes the empty seats');
  const secret = bia.secret;
  bia.raw.close(); await t.step(); await t.step();
  ok(t.host.state.seats[2].connected === false, 'a dropped guest is marked away; the house plays for them');
  for (let i = 0; i < 80; i++) await t.step();
  const back = t.join('Bia', secret); await t.step(); await t.step(300);
  ok(back.status === 'table' && back.view.you === 2, 'the same person takes the same seat again');
  ok(t.host.state.seats[2].connected === true, 'and is marked present');
  // the timed clock: a person who does nothing is played for
  let guard = 0; const before = t.host.state.chain.length + t.host.state.round * 100;
  while (guard++ < 400) await t.step();
  ok(t.host.state.chain.length + t.host.state.round * 100 > before, 'a silent table still moves (turn clock)');
}

// ---- hostile input
{
  const t = table(3);
  const [a, b] = channelPair();
  const port = t.host.attach(a); a.onText = port.receive; a.onClose = port.drop;
  let closed = false; b.onClose = () => { closed = true; }; b.onText = () => {};
  b.send('not json'); b.send(JSON.stringify({ v: 1, t: 'act', a: { type: 'play', tile: 1, side: 0 } })); b.send('x'.repeat(100000));
  for (let i = 0; i < 200; i++) b.send(JSON.stringify({ v: 1, t: 'hello', name: '<img src=x onerror=alert(1)>' }));
  await t.step(); await t.step();
  ok(t.host.lobby().seats.filter(Boolean).length <= 2, 'a flood cannot fill the table');
  const names = t.host.lobby().seats.filter(Boolean).map(s => s.name).join('|');
  ok(t.host.lobby().seats.filter(Boolean).every(s => s.name.length <= 16), 'names are capped (they are only ever drawn as text): ' + names);
  ok(sanitizeView({ phase: 'playing', seats: 'x' }) === null && sanitizeView(null) === null, 'a broken view is dropped');
  const g = t.join('Zé'); await t.step(); t.host.deal(); await t.step();
  if (g.view) {
    const copy = JSON.parse(JSON.stringify(t.host.view())); copy.seats[0].name = 'A'.repeat(500); copy.evil = '<script>'; copy.chain = [{ t: 99, f: 1, s: 0 }];
    const clean = sanitizeView(copy);
    ok(clean && clean.evil === undefined && clean.seats[0].name.length <= 32 && clean.chain.every(c => c.t <= 27), 'views are rebuilt field by field');
  }
}
console.log(`room: ${checks} checks passed`);
