// Boteco Dominó client: fixed 960x540 stage, screens, the table and its input.
// One session interface drives the table: solo (rules run here from logic.js, for one person or for several sharing
// the phone), host (rules run here, guests play over the network through src/room.js) or guest (views arrive from the
// host). The interface only ever reads a view.
import * as L from './logic.js';
import { createRenderer } from './src/render.js';
import { createAudio } from './src/audio.js';
import { SeatPlates, seatName, teamName, tally as chalk, make, festa } from './src/ui.js';
import { Board, Hand, sayTile, landing } from './src/board.js';
import { tileEl } from './src/tiles.js';
import { createMusicPlayer } from './src/music.js';
import { createHost, createGuest, cleanName, cleanSettings, parseRoomCode, MAX_HUMANS } from './src/room.js';
import { seatSpots } from './src/layout.js';
import { lobbySupported, hostRoom, joinRoom, failureKey, inviteLink } from './src/net.js';
import { t, lang, setLang } from './src/i18n.js';

const KEY = k => `boteco-domino.${k}`;
const SELF = 'you';
const $ = id => document.getElementById(id);
// The table repaints on every logic tick (10 Hz): write only what changed, so focus and screen readers stay put.
const setText = (el, s) => { s = String(s); if (el.textContent !== s) el.textContent = s; };
const setHidden = (el, h) => { if (el.hidden !== h) el.hidden = h; };
const setDisabled = (el, d) => { if (el.disabled !== d) el.disabled = d; };
const stage = $('stage'), canvas = $('game');
// Every frame starts with the opaque backdrop, so the canvas needs no alpha channel to blend with the page.
const g = canvas.getContext('2d', { alpha: false });

// ---------- persistence ----------
const store = {
  get(k, d) { try { const v = localStorage.getItem(KEY(k)); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(KEY(k), JSON.stringify(v)); } catch { /* private mode: play on without saving */ } },
};
// The house rules of the solo table, plus choices of this player alone: coloured tiles, the knock reminders, and who
// sits where when the phone is shared.
const settings = (() => {
  const s = store.get('settings', {}) || {}, people = Array.isArray(s.people) && s.people.length === 4 ? s.people.map(Boolean) : [true, false, true, false];
  people[0] = true;
  return { ...cleanSettings(s), colored: s.colored === true, hints: s.hints !== false, people, names: Array.isArray(s.names) ? s.names.slice(0, 4).map(n => cleanName(n, '')) : [] };
})();
const saveSettings = () => store.set('settings', settings);
const record = Object.assign({ games: 0, wins: 0, outs: 0, streak: 0, bestStreak: 0 }, store.get('record', {}));
const applyLooks = () => { stage.classList.toggle('colored', settings.colored); };
applyLooks();

// ---------- words ----------
setLang(store.get('lang', /^pt/i.test(navigator.language || '') ? 'pt' : 'en'));
document.documentElement.lang = lang === 'pt' ? 'pt-BR' : 'en';
for (const el of document.querySelectorAll('[data-t]')) el.textContent = t(el.dataset.t);
for (const el of document.querySelectorAll('[data-a]')) el.setAttribute('aria-label', t(el.dataset.a));
for (const el of document.querySelectorAll('[data-p]')) el.placeholder = t(el.dataset.p);
// The rules. These strings carry markup from src/i18n.js only.
function paintRules(rules = settings) {
  const fill = (root, key, n, vars) => { root.replaceChildren(...Array.from({ length: n }, (_, i) => { const li = document.createElement('li'); li.innerHTML = t(key + (i + 1), vars); return li; })); };
  const vars = { n: rules.target, carroca: rules.bonus ? 2 : 1, laelo: rules.bonus ? 3 : 1, cruzada: rules.bonus ? 4 : 1, tieNote: t(rules.carry ? 'how.tieCarry' : 'how.tieNone') };
  fill($('intro-rules'), 'intro.', 3, { n: settings.target }); fill($('how-list'), 'how.', 7, vars);
  $('how-sub').innerHTML = t('how.sub');
}

// ---------- randomness for the local rules ----------
function mulberry(seed) { return () => { seed = (seed + 0x6d2b79f5) >>> 0; let x = Math.imul(seed ^ (seed >>> 15), seed | 1); x ^= x + Math.imul(x ^ (x >>> 7), x | 61); return ((x ^ (x >>> 14)) >>> 0) / 4294967296; }; }
const freshSeed = () => { try { return crypto.getRandomValues(new Uint32Array(1))[0]; } catch { return (performance.now() * 1000) >>> 0; } };
const ctx = { tick: 0, now: 0, random: mulberry(freshSeed()) };

// ---------- fit: crisp letterboxed stage ----------
// The stage fits inside the safe area (display cut-outs, rounded corners). While a text field has focus and an
// on-screen keyboard shrinks the viewport (the layout viewport or only the visual one), the stage keeps its size and
// slides so the field stays in view; it settles back when the keyboard closes.
let pxScale = 1, steady = null, redraw = true; // redraw: resizing cleared the canvas
const frameEl = $('frame');
const insetProbe = document.createElement('div');
insetProbe.style.cssText = 'position:fixed;left:0;top:0;visibility:hidden;pointer-events:none;'
  + 'padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)';
document.body.append(insetProbe);
const typingField = () => { const a = document.activeElement; return a instanceof HTMLInputElement && a.type === 'text' && stage.contains(a) ? a : null; };
function fit() {
  const pad = getComputedStyle(insetProbe), px = v => parseFloat(v) || 0;
  const it = px(pad.paddingTop), ir = px(pad.paddingRight), ib = px(pad.paddingBottom), il = px(pad.paddingLeft);
  const W = innerWidth, H = innerHeight, vv = window.visualViewport;
  const visTop = vv ? vv.offsetTop : 0, visH = vv ? Math.min(H - visTop, vv.height) : H;
  const field = typingField();
  const keyboard = !!field && !!steady && W === steady.w && visH < steady.h * 0.85;
  if (!keyboard) steady = { w: W, h: H };
  const aw = W - il - ir, ah = steady.h - it - ib;
  const s = Math.min(aw / 960, ah / 540);
  const x = Math.round(il + (aw - 960 * s) / 2);
  let y = Math.round(it + (ah - 540 * s) / 2);
  if (keyboard) {
    const fr = field.getBoundingClientRect(), sr = stage.getBoundingClientRect(), k = s / (sr.height / 540);
    const top = (fr.top - sr.top) * k, bottom = (fr.bottom - sr.top) * k;
    if (y + top < visTop + 8 || y + bottom > visTop + visH - 8) y = Math.round(visTop + visH / 2 - (top + bottom) / 2);
  }
  frameEl.scrollTop = 0; frameEl.scrollLeft = 0;
  stage.style.transform = `translate(${x}px,${y}px) scale(${s})`;
  Object.assign(canvas.style, { left: x + 'px', top: y + 'px', width: Math.round(960 * s) + 'px', height: Math.round(540 * s) + 'px' });
  const ps = Math.max(1, Math.min(3, s * (devicePixelRatio || 1)));
  if (ps !== pxScale || canvas.width !== Math.round(960 * ps)) { pxScale = ps; canvas.width = Math.round(960 * ps); canvas.height = Math.round(540 * ps); redraw = true; }
}
addEventListener('resize', fit);
window.visualViewport?.addEventListener('resize', fit);
window.visualViewport?.addEventListener('scroll', fit);
document.addEventListener('focusin', () => requestAnimationFrame(fit));
document.addEventListener('focusout', () => setTimeout(fit, 0));
// Focusing a field can scroll the clipped frame to reveal it; fit() places the stage instead.
frameEl.addEventListener('scroll', fit);
// Nothing inside the stage may scroll it either (a focused control near its edge would).
stage.addEventListener('scroll', () => { stage.scrollTop = 0; stage.scrollLeft = 0; });
fit();
// A long press on a touch screen opens no menu (save image, select); text fields keep theirs.
addEventListener('contextmenu', e => { if (!(e.target instanceof HTMLInputElement) && (e.pointerType === 'touch' || matchMedia('(pointer: coarse)').matches)) e.preventDefault(); });
// Pinch zoom never scales the fixed stage: mobile browsers may ignore user-scalable=no, and iOS has no touch-action pinch-zoom support.
for (const type of ['gesturestart', 'gesturechange', 'gestureend']) addEventListener(type, e => e.preventDefault(), { passive: false });
addEventListener('touchmove', e => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });

// ---------- modules ----------
const renderer = createRenderer(g);
const audio = createAudio();
const plates = new SeatPlates($('seats'));
const hand = new Hand($('hand'), tapTile);
const board = new Board($('board'));
plates.hints = settings.hints;
audio.setMuted(store.get('muted', false));
const syncMute = () => { const m = audio.isMuted(); $('mute').classList.toggle('off', m); $('mute').setAttribute('aria-label', t(m ? 'sound.off' : 'sound.on')); };
syncMute();
const ost = createMusicPlayer({ mount: $('music'), store });
ost.setMuted(audio.isMuted());
// The Android wrapper's bridge (share sheet), absent in a browser.
const app = globalThis.BotecoHost;

// ---------- game state ----------
let state = null, view = null, lastEventId = 0, screen = 'title', sawOver = false, lastClockSec = -1;
let sel = null, adviceShown = null, dealing = false, refusal = '', ghostKey = '';
// A batida about to be drawn: what it is worth (1 to 4), so the last tile comes down as hard as it deserves.
let slam = 0;
// How often you chose what the waiter would have, and the rounds you closed out yourself, for the result screen.
let tally = { moves: 0, same: 0, outs: 0 };
// A guest's own move between sending it and the host's view showing it: the controls wait.
let pending = 0;
let introDone = store.get('intro', 0) >= 1, introOpen = false;
let panelAt = 0; // when the round summary may cover the table
const timers = new Set();
const later = (ms, fn) => { const id = setTimeout(() => { timers.delete(id); fn(); }, ms); timers.add(id); };
const dropTimers = () => { for (const id of timers) clearTimeout(id); timers.clear(); };

// What lies over the table: null, 'menu' or 'help' (How to play, opened from the menu). The screen stays 'table'
// underneath: a solo table waits, an online table plays on.
let overlay = null, closeArmed = false;

const SCREENS = ['title', 'setup', 'local', 'howto', 'result', 'lobby', 'join', 'notice'];
function setScreen(name) {
  setOverlay(null);
  screen = name; stage.dataset.screen = name;
  for (const id of SCREENS) $(id).hidden = id !== name;
  if (name !== 'table') { $('callout').hidden = true; $('roundend').hidden = true; closeIntro(); hideCover(); }
  if (name === 'title') { showRecord(); paintResume(); }
}

// ---------- sessions ----------
// Every session answers view(), act(action) and tickNow(frac). Solo steps its own rules from the frame loop; host and
// guest sessions are paced by a clock worker, since timers in a background page are throttled.
// On a shared phone the solo table has several people: `viewer` is whose eyes it is shown through (null: nobody's,
// until the next person has the phone in hand).
let viewer = SELF, people = null, coverSeat = -1, sharedRound = 0;
const shared = () => !!people;
const solo = {
  kind: 'solo',
  view: () => (state ? L.viewFor(state, viewer ?? '-', ctx) : null),
  act(action) {
    if (!state) return false;
    const id = action.type === 'continue' && shared() ? people[0] : viewer;
    ctx.now = ctx.tick * 100;
    if (!L.validateAction(state, id, action, ctx)) return false;
    state = L.applyAction(state, id, action, ctx);
    refresh();
    return true;
  },
  tickNow: frac => (state?.tick ?? 0) + frac,
};
const hostSession = room => ({ kind: 'host', room, view: () => room.view(), act: a => room.act(a), tickNow: () => room.tickNow() });
const guestSession = room => ({ kind: 'guest', room, view: () => room.view, act: a => room.act(a), tickNow: () => room.tickNow() });
let session = solo;
const inRoom = () => session.kind !== 'solo';

function startTable() {
  leaveRoom();
  people = null; viewer = SELF;
  ctx.random = mulberry(freshSeed()); ctx.tick = 0; ctx.now = 0;
  state = L.setup(ctx, [SELF], { rules: settings });
  enterTable();
  if (!introDone) openIntro();
}
// Several people at one phone: the seats marked as people get ids, the computer plays the rest.
function startShared() {
  const ids = settings.people.map((p, i) => (p ? (i ? 'p' + i : SELF) : null));
  if (ids.filter(Boolean).length < 2) { startTable(); return; }
  leaveRoom();
  const names = {};
  ids.forEach((id, i) => { if (id) names[id] = cleanName(settings.names[i], t('local.name', { n: i + 1 })); });
  people = ids.filter(Boolean); viewer = null; sharedRound = 0;
  ctx.random = mulberry(freshSeed()); ctx.tick = 0; ctx.now = 0;
  state = L.setup(ctx, people, { seating: ids, rules: settings, names });
  enterTable();
}
function logicTick() {
  ctx.tick = (state.tick || 0) + 1; ctx.now = ctx.tick * 100;
  state = L.applyAction(state, null, { type: 'tick' }, ctx);
  refresh();
}

// ---------- passing the phone ----------
// The seat whose person must take the phone before the table can go on, or -1.
function waitingPerson() {
  if (!shared() || !state || state.phase !== 'playing') return -1;
  const seat = L.waitingOn(state);
  return seat >= 0 && state.seats[seat].kind === 'human' && state.seats[seat].id !== viewer ? seat : -1;
}
function showCover(seat) {
  coverSeat = seat; stage.dataset.cover = '';
  const name = state.seats[seat].name;
  $('cover-title').textContent = t('cover.title', { name }); $('cover-text').textContent = t('cover.text', { name }); $('cover-go').textContent = t('cover.go', { name });
  $('cover').hidden = false; $('callout').hidden = true;
  board.clearTargets(); ghostKey = '';
  $('cover-go').focus({ preventScroll: true });
}
function hideCover() { coverSeat = -1; delete stage.dataset.cover; $('cover').hidden = true; }
function acceptCover() {
  if (coverSeat < 0 || !state) return;
  viewer = state.seats[coverSeat].id;
  hideCover();
  plates.key = ''; hand.clear(); dealing = true;
  refresh();
}

// ---------- the solo match outlives the app ----------
// Saved whenever something happens, so leaving, or Android reclaiming the app, loses nothing: the title offers the match
// again until it is played out or a new one is dealt. A shared-phone table is not kept.
const SAVE_VERSION = 1;
function saveTable() {
  if (session !== solo || !state || shared()) return;
  store.set('table', state.phase === 'over' ? null : { v: SAVE_VERSION, state, tally });
}
// The saved match, or null when there is none or this version cannot play it on (checked on a copy).
function savedTable() {
  const s = store.get('table', null);
  if (!s || s.v !== SAVE_VERSION || !s.tally) return null;
  try {
    const copy = JSON.parse(JSON.stringify(s.state)), c = { tick: copy.tick + 1, now: 0, random: mulberry(1) };
    const v = L.viewFor(copy, SELF, c);
    if (!['playing', 'handover'].includes(v.phase) || v.you < 0 || v.seats.length !== 4) return null;
    L.viewFor(L.applyAction(copy, null, { type: 'tick' }, c), SELF, c);
    return s;
  } catch { return null; }
}
function resumeTable() {
  const s = savedTable();
  if (!s) { paintResume(); return; }
  leaveRoom();
  people = null; viewer = SELF;
  ctx.random = mulberry(freshSeed());
  state = s.state; ctx.tick = state.tick; ctx.now = ctx.tick * 100;
  enterTable(true);
  tally = Object.assign({ moves: 0, same: 0, outs: 0 }, s.tally);
}
function paintResume() {
  const s = savedTable();
  $('resume').hidden = !s;
  if (s) $('resume').textContent = t('title.resume', { a: s.state.score[0], b: s.state.score[1] });
  $('start').textContent = t(s ? 'title.new' : 'title.play');
  $('start').classList.toggle('brass', !s); $('start').classList.toggle('ghost', !!s);
}
const focusTitle = () => ($('resume').hidden ? $('start') : $('resume')).focus({ preventScroll: true });

// ---------- table menu ----------
function setOverlay(o) {
  if (overlay === o) return;
  const was = overlay;
  overlay = o; closeArmed = false;
  if (o) stage.dataset.overlay = o; else delete stage.dataset.overlay;
  $('tablemenu').hidden = o !== 'menu'; $('howto').hidden = o !== 'help';
  for (const id of ['hand', 'bar', 'hud', 'roundend', 'board', 'btn-advice', 'cover']) $(id).inert = !!o;
  if (o === 'menu') {
    const k = session.kind;
    $('tm-title').textContent = t(k === 'solo' ? 'menu.solo' : 'menu.room'); $('tm-text').textContent = t(k === 'solo' ? 'menu.solo.d' : 'menu.room.d');
    $('tm-note').textContent = t(k === 'solo' && shared() ? 'menu.local.n' : `menu.${k}.n`); $('tm-leave').textContent = t(k === 'host' ? 'menu.close' : 'menu.leave');
    (was === 'help' ? $('tm-how') : $('tm-back')).focus({ preventScroll: true });
  } else if (o === 'help') $('how-back').focus({ preventScroll: true });
  else if (coverSeat >= 0) $('cover-go').focus({ preventScroll: true });
}
function openMenu() { if (screen === 'table' && !introOpen) setOverlay('menu'); }
function leaveTable() {
  // Closing a hosted table ends it for everyone: ask once more, in place.
  if (session.kind === 'host' && !closeArmed) {
    closeArmed = true;
    $('tm-leave').textContent = t('menu.sure'); $('tm-note').textContent = t('menu.sure.n');
    return;
  }
  toTitle();
}
// One step back (Escape, and Back in the Android app). False when there is nowhere to go back to, or when going back
// would drop a lobby: the app then goes to the background, like Home.
function goBack() {
  if (ost.closePanel()) return true;
  if (introOpen) { closeIntro(); return true; }
  if (screen === 'table') { if (overlay === 'help') setOverlay('menu'); else if (overlay) setOverlay(null); else if (sel !== null) { sel = null; paintTable(); } else openMenu(); return true; }
  if (screen === 'result' && !inRoom()) { toTitle(); return true; }
  const button = { howto: 'how-back', setup: 'setup-back', local: 'local-back', join: 'join-back', notice: 'notice-ok' }[screen];
  if (button) $(button).click();
  return !!button;
}

// Shared by every session: sit down at a freshly dealt table, or back at a saved one.
function enterTable(resumed = false) {
  dropTimers(); sawOver = false; pending = 0; sel = null; adviceShown = null; refusal = ''; panelAt = 0; ghostKey = '';
  tally = { moves: 0, same: 0, outs: 0 };
  hideCover();
  view = session.view();
  if (!view) return;
  const evs = view.events || [];
  lastEventId = resumed && evs.length ? evs[evs.length - 1].id : 0;
  plates.key = ''; plates.hints = settings.hints; hand.clear(); board.clear();
  dealing = resumed;
  setScreen('table');
  audio.unlock(); ost.setScene('table'); ost.unlock();
  refresh();
}
function send(action) {
  if (!view || screen !== 'table' || pending) return false;
  const ok = session.act(action);
  // A guest's move goes over the network: the controls wait until the host's view shows it, two seconds at most.
  if (ok && session.kind === 'guest') { pending = lastEventId + 1; const mark = pending; later(2000, () => { if (pending === mark) { pending = 0; paintTable(); } }); }
  return ok;
}

// ---------- view to interface ----------
const nameOf = i => seatName(view, i);
// A seat's sounds come from its side of the table.
const panOf = i => { const s = seatSpots(view.you)[i]; return s && !s.self ? ((s.x - 480) / 480) * 0.8 : 0; };
function callout(text, cls = '', ms = 1800, under = '') {
  const c = $('callout');
  c.className = cls; c.textContent = text; c.hidden = false;
  if (under) c.append(make('small', '', under));
  c.style.animation = 'none'; void c.offsetWidth; c.style.animation = '';
  clearTimeout(callout.id); callout.id = setTimeout(() => { c.hidden = true; }, ms);
}
const canBuzz = !app && typeof navigator.vibrate === 'function';
function buzz(p) { if (canBuzz && !audio.isMuted()) { try { navigator.vibrate(p); } catch { /* not allowed yet */ } } }

function refresh() {
  // A new round on a shared phone: nobody's tiles show until the next person takes it.
  if (session === solo && shared() && state && (state.round !== sharedRound || (state.phase !== 'playing' && viewer !== null))) { sharedRound = state.round; viewer = null; plates.key = ''; hand.clear(); }
  const next = session.view();
  if (!next) return;
  view = next;
  const fresh = (view.events || []).filter(e => e.id > lastEventId);
  if (fresh.length) { lastEventId = fresh[fresh.length - 1].id; pending = 0; }
  // After a long gap (an online table in the background) only the tail animates.
  const quiet = Math.max(0, fresh.length - 10);
  plates.update(view);
  fresh.forEach((e, i) => { if (i >= quiet) onEvent(e); else if (e.kind === 'hand') newHand(); });
  paintTable(fresh.length > 0 && !quiet);
  if (fresh.length) saveTable();
  if (session === solo && coverSeat < 0) { const seat = waitingPerson(); if (seat >= 0) showCover(seat); }
}
function newHand() { sel = null; adviceShown = null; refusal = ''; dealing = true; panelAt = 0; plates.hush(); board.clear(); ghostKey = ''; }

function onEvent(e) {
  const me = e.seat === view.you && view.you >= 0;
  switch (e.kind) {
    case 'hand':
      newHand(); audio.sfx('shuffle');
      callout(e.round === 1 ? t('call.hand1') : t('call.hand', { n: e.round }), '', 1100);
      later(1150, () => { if (view && view.phase === 'playing' && view.chain.length === 0 && coverSeat < 0) callout(e.seat === view.you ? t('call.startsYou') : t('call.starts', { name: nameOf(e.seat) }), e.seat === view.you ? 'good' : '', 1300); });
      break;
    case 'turn':
      sel = null; adviceShown = null; refusal = '';
      if (me && !view.passing) { audio.sfx('turn'); announceTurn(); }
      break;
    case 'play':
      // The last tile of a hand is slammed: the end of the round, which follows, sounds it.
      if (e.left > 0) audio.sfx('play', panOf(e.seat), 1, landing());
      if (e.left === 0) plates.say(e.seat, t('say.out'), 'out', 2400);
      else if (e.tile === L.SENA && view.chain.length === 1 && view.round === 1) plates.say(e.seat, t('say.open'), '', 1200);
      break;
    case 'pass': audio.sfx('pass', panOf(e.seat)); plates.say(e.seat, t('say.pass'), 'pass', 1300); break;
    case 'timeout': audio.sfx('timeout'); callout(me ? t('call.timeoutYou') : t('call.timeout', { name: nameOf(e.seat) }), 'red', 1800); break;
    case 'end': {
      const mine = view.you >= 0 ? view.you & 1 : -1, batida = e.how !== 'blocked' && e.how !== 'tie';
      // What the batida is worth on its own, 1 to 4: the special ones get their moment before the summary.
      const worth = batida ? finishOf(e.how, view.rules) : 0, wait = worth > 1 ? 2100 : 1500, hit = landing(true);
      panelAt = performance.now() + wait; later(wait + 50, paintTable);
      if (batida) {
        if (me) tally.outs++;
        slam = worth;
        audio.sfx('slam', panOf(e.seat), worth, hit);
        if (worth > 1) later(hit * 1000 + 60, () => { if (view?.phase !== 'playing') callout(t('how.' + e.how), 'stamp' + (mine >= 0 && e.team !== mine ? ' theirs' : ''), wait, t('end.points', { n: e.points, team: teamName(view, e.team) })); });
      } else {
        audio.sfx('block', 0, 1, landing() + 0.2);
        plates.say(e.seat, t('say.block'), 'pass', 2200);
        later(500, () => { if (view?.phase !== 'playing') callout(t('how.' + e.how), 'red', 1000); });
      }
      // Then the table reacts: the winners' flourish and a toast, or a low note. Watching, everybody hears the flourish.
      later(hit * 1000 + 380, () => {
        if (e.team < 0) return;
        if (mine < 0 || e.team === mine) { audio.sfx('out', 0, Math.max(1, worth)); audio.sfx('glass', 0, 1, 0.12); } else { audio.sfx('bad'); buzz([60, 50, 90]); }
      });
      break;
    }
  }
}

// What a batida shows as: its own kind while the special batidas are on, a plain one otherwise (it then scores 1).
const finishKind = (how, rules) => (rules.bonus || how === 'blocked' || how === 'tie' ? how : 'simple');
const finishOf = (how, rules) => L.POINTS[finishKind(how, rules)];

// ---------- what you may do now ----------
const myTurn = () => !!view && view.phase === 'playing' && view.you >= 0 && view.turn === view.you && !view.passing && !pending && coverSeat < 0;
const myHand = () => (view && view.you >= 0 && view.seats[view.you].hand) || [];
// The ends a tile may go on. With both ends alike it is one move: the shorter arm keeps the line tidy.
function sidesFor(tile) {
  const e = view.ends;
  if (!e) return view.opener === null || tile === view.opener ? [1] : [];
  if (e[0] === e[1]) return L.has(tile, e[0]) ? [view.origin <= view.chain.length - 1 - view.origin ? 0 : 1] : [];
  return [0, 1].filter(s => L.has(tile, e[s]));
}
function tapTile(tile) {
  if (screen !== 'table' || overlay || introOpen || coverSeat >= 0 || !view) return;
  if (!myTurn()) {
    if (view.phase === 'playing' && view.you >= 0 && !pending) { refuse(tile, t(view.turn === view.you ? 'hint.pass' : 'no.turn', { a: view.ends?.[0], b: view.ends?.[1] })); const mark = refusal; later(1600, () => { if (refusal === mark) { refusal = ''; paintTable(); } }); }
    return;
  }
  refusal = '';
  const sides = sidesFor(tile);
  if (!sides.length) { refuse(tile, view.ends ? t('no.fit', { a: view.ends[0], b: view.ends[1] }) : t('no.open')); return; }
  if (sides.length === 1) { play(tile, sides[0]); return; }
  sel = sel === tile ? null : tile;
  audio.sfx('pick'); paintTable();
}
function refuse(tile, text) { refusal = text; hand.refuse(tile); audio.sfx('bad'); paintTable(); }
function play(tile, side) {
  if (!myTurn()) return;
  const w = view.advice, solid = !shared() && session === solo;
  const same = !!w && w.tile === tile && (w.side === side || sidesFor(tile).length === 1);
  if (solid) { tally.moves++; if (same) tally.same++; }
  if (!send({ type: 'play', tile, side })) { if (solid) { tally.moves--; if (same) tally.same--; } return; }
  sel = null; adviceShown = null; paintTable();
}
function askAdvice() {
  if (!myTurn() || !view.advice) return;
  const a = adviceShown = view.advice;
  refusal = ''; sel = sidesFor(a.tile).length > 1 ? a.tile : null;
  audio.sfx('click'); paintTable();
}

// ---------- painting the table ----------
function hintText() {
  const v = view, e = v.ends;
  if (refusal) return refusal;
  if (v.phase !== 'playing' || v.turn < 0) return '';
  if (v.turn === v.you) {
    if (v.passing) return t('hint.pass', { a: e[0], b: e[1] });
    if (!e) return t(v.opener !== null ? 'hint.open' : 'hint.lead');
    if (sel !== null) return t('hint.side');
    return e[0] === e[1] ? t('hint.turn1', { a: e[0] }) : t('hint.turn', { a: e[0], b: e[1] });
  }
  const name = nameOf(v.turn);
  if (v.passing) return t('hint.waitPass', { name });
  if (v.you < 0 && !shared()) return t('hud.watch');
  return t(v.you >= 0 && (v.turn & 1) === (v.you & 1) ? 'hint.partner' : 'hint.wait', { name });
}
function paintSlate() {
  const v = view, mine = v.you >= 0 ? v.you & 1 : 0;
  const key = v.score.join('-') + '|' + mine + '|' + v.you;
  if ($('slate').key !== key) {
    $('slate').key = key;
    $('sl-us-k').textContent = teamName(v, mine); $('sl-them-k').textContent = teamName(v, 1 - mine);
    for (const [id, n] of [['sl-us-n', v.score[mine]], ['sl-them-n', v.score[1 - mine]]]) {
      const el = $(id), grew = $('slate').key && n > Number(el.textContent);
      el.textContent = n; el.classList.remove('up');
      if (grew) { void el.offsetWidth; el.classList.add('up'); }
    }
    $('sl-us-t').innerHTML = chalk(v.score[mine]); $('sl-them-t').innerHTML = chalk(v.score[1 - mine]);
    $('slate').setAttribute('aria-label', `${t('aria.score')}: ${teamName(v, mine)} ${v.score[mine]}, ${teamName(v, 1 - mine)} ${v.score[1 - mine]}`);
  }
  // Beside the score: the round, the target, and what a carried tie adds.
  const info = [t('hud.round', { n: v.round }), t('hud.target', { n: v.rules.target }), v.carry ? t('hud.carry', { n: v.carry }) : ''];
  if ($('hud-round').key !== info.join('|')) { $('hud-round').key = info.join('|'); $('hud-round').replaceChildren(...info.filter(Boolean).map((x, i) => make(i ? 'span' : 'b', i === 2 ? 'carry' : '', x))); }
}
function paintTable(animate = false) {
  if (!view || screen !== 'table') return;
  const v = view, turn = myTurn(), over = v.phase !== 'playing';
  paintSlate();
  // The line first: a tile's flight starts where it stood in your rack.
  const spots = seatSpots(v.you);
  board.update(v, c => (c.s === v.you ? hand.where(c.t) : null) || { x: spots[c.s].hx, y: spots[c.s].hy }, animate, slam);
  slam = 0;
  const tiles = over ? [] : myHand();
  if (sel !== null && (!turn || !tiles.includes(sel))) sel = null;
  const deal = dealing; dealing = false;
  const can = new Set(turn ? tiles.filter(x => sidesFor(x).length) : []);
  hand.update(tiles, { deal, live: turn, sel, hint: turn && adviceShown ? adviceShown.tile : null, dull: id => turn && !can.has(id) });
  // Where the chosen tile may go.
  const hintSide = adviceShown && adviceShown.tile === sel ? adviceShown.side : -1;
  const gk = sel === null ? '' : [sel, v.chain.length, hintSide].join('|');
  if (gk !== ghostKey) { ghostKey = gk; if (sel === null) board.clearTargets(); else board.targets(v, sel, sidesFor(sel), hintSide, side => play(sel, side)); }
  // Words and the waiter.
  setHidden($('bar'), over);
  $('bar').classList.toggle('mine', turn);
  $('bar').classList.toggle('timed', turn && v.turnEndsAt > 0);
  setText($('hint'), hintText());
  setHidden($('btn-advice'), over || v.you < 0);
  setDisabled($('btn-advice'), !turn || !v.advice);
  const a = turn ? adviceShown : null;
  $('btn-advice').classList.toggle('said', !!a);
  setText($('btn-advice'), !a ? t('btn.advice') : sidesFor(a.tile).length > 1 ? t('advice.side' + a.side, { tile: sayTile(a.tile), n: v.ends[a.side] }) : t('advice.play', { tile: sayTile(a.tile) }));
  paintRoundEnd();
}
// The end of a round: what happened, every hand turned up, the score.
function paintRoundEnd() {
  const v = view, el = $('roundend'), l = v.last;
  const show = v.phase !== 'playing' && !!l && performance.now() >= panelAt;
  if (!show) { setHidden(el, true); el.key = ''; return; }
  const final = v.phase === 'over';
  setText($('btn-continue'), t(final ? 'btn.final' : (v.ready || v.you < 0) ? 'btn.waiting' : 'btn.next')); setDisabled($('btn-continue'), !final && (v.ready || v.you < 0));
  const key = l.round + ':' + v.phase + ':' + v.you;
  if (el.key === key) return;
  el.key = key;
  $('callout').hidden = true;
  const mine = v.you >= 0 ? v.you & 1 : -1, batida = l.how !== 'blocked' && l.how !== 'tie';
  el.dataset.won = l.team < 0 ? 'tie' : mine < 0 || l.team === mine ? 'yes' : 'no';
  // The heading: the tile that did it, what kind of ending it was, and what it scored.
  const kind = finishKind(l.how, v.rules), both = kind === 'laelo' || kind === 'cruzada';
  el.dataset.how = kind;
  const head = [make('span', '', t('how.' + kind))];
  if (batida) { const x = tileEl(l.tile, 'span', 're-tile'); x.setAttribute('aria-hidden', 'true'); head.unshift(x); }
  if (l.team >= 0) head.push(make('b', 'pts', '+' + l.points));
  $('re-title').replaceChildren(...head);
  const who = l.seat === v.you, name = nameOf(l.seat);
  const parts = [];
  if (l.how === 'tie') parts.push(t('end.tie', { n: l.sums[0] }), t(v.rules.carry ? 'end.tieCarry' : 'end.tieNone'));
  else {
    parts.push(batida ? t((both ? 'end.outBoth' : 'end.out') + (who ? 'You' : ''), { name, tile: sayTile(l.tile) }) : t(who ? 'end.blockedYou' : 'end.blocked', { name }));
    const b = make('b', '', t('end.points', { n: l.points, team: teamName(v, l.team) }));
    parts.push(b);
    if (l.carried) parts.push(t('end.carried', { n: l.carried }));
  }
  $('re-text').replaceChildren(...parts.flatMap((p, i) => (i ? [' ', p] : [p])));
  const base = v.you >= 0 ? v.you : 0;
  $('re-hands').replaceChildren(...[0, 2, 1, 3].map(d => {
    const i = (base + d) % 4, s = v.seats[i], li = make('li', batida && i === l.seat ? 'out' : '');
    li.dataset.team = mine < 0 ? i & 1 : (i & 1) === mine ? 'us' : 'them';
    const w = make('div', 'w', nameOf(i)); w.append(make('small', '', mine < 0 ? t('team.' + (i & 1)) : i === v.you ? t('yourSeat') : (i & 1) === mine ? t('partner') : t('rival')));
    const th = make('div', 'ts'); th.append(...(s.hand || []).map(x => { const e = tileEl(x, 'span'); e.setAttribute('role', 'img'); e.setAttribute('aria-label', sayTile(x)); return e; }));
    li.append(w, th, make('div', 'n', batida && i === l.seat ? t('end.none') : t('end.left', { n: l.pips[i] })));
    return li;
  }));
  const us = mine < 0 ? 0 : mine;
  $('re-score').replaceChildren(teamName(v, us) + ' ', make('b', l.team === us ? 'up' : '', v.score[us]), '×', make('b', l.team === 1 - us ? 'up' : '', v.score[1 - us]), ' ' + teamName(v, 1 - us));
  el.hidden = false;
  if (!overlay) $('btn-continue').focus({ preventScroll: true });
}
function updateClock(frac) {
  if (!myTurn() || !view.turnEndsAt) return;
  const left = Math.max(0, view.turnEndsAt - session.tickNow(frac));
  $('clock-fill').style.transform = `scaleX(${Math.min(1, left / view.rules.turnTimeoutTicks)})`;
  const sec = Math.ceil(left / view.rules.tickRate);
  $('clock').classList.toggle('hurry', sec <= 8);
  if (sec !== lastClockSec) { if (sec <= 5 && sec > 0) audio.sfx('tick'); lastClockSec = sec; }
}
// Screen readers hear whose turn it is, with your tiles.
function announceTurn() { $('sr').textContent = `${t('sr.turn')} ${hintText()} ${myHand().map(sayTile).join(', ')}`; }

// ---------- first table ----------
// The first match is dealt under a short card with the rules that matter at once; the table waits until it is closed.
function openIntro() { introOpen = true; $('intro').hidden = false; $('callout').hidden = true; paintChoices(); $('intro-go').focus({ preventScroll: true }); }
function closeIntro() {
  if (!introOpen) return;
  introOpen = false; introDone = true; $('intro').hidden = true; store.set('intro', 1);
}

// ---------- choices shared by the setup screens, the first-table card and the lobby ----------
const CHOICES = { level: Object.keys(L.config.levels), target: L.config.targets };
const choiceLabel = (k, v) => (k === 'level' ? t('level.' + v) : t('length.n', { n: v }));
const RULES = [['bonus', 'rule.bonus'], ['carry', 'rule.carry']];
const PERSONAL = [['colored', 'rule.colored'], ['hints', 'rule.hints']];
const roomRules = () => (session.kind === 'host' ? session.room.settings : session.kind === 'guest' ? session.room.lobby?.settings : null);

for (const root of document.querySelectorAll('[data-choice]')) {
  const k = root.dataset.choice;
  root.setAttribute('role', 'radiogroup'); root.setAttribute('aria-label', t(k === 'level' ? 'level' : 'length'));
  for (const v of CHOICES[k]) {
    const b = make('button', 'stake', choiceLabel(k, v));
    b.type = 'button'; b.value = v; b.setAttribute('role', 'radio');
    b.addEventListener('click', () => choose(k, v, 'room' in root.dataset));
    root.append(b);
  }
}
function choose(k, v, room) {
  audio.sfx('pick');
  if (room) { hostSet({ [k]: v }); return; }
  if (settings[k] === v) return;
  settings[k] = v; saveSettings(); paintRules();
  // On the first-table card nothing has been played yet: deal again at the chosen level.
  if (introOpen) startTable(); else paintChoices();
}
function paintChoices() {
  for (const root of document.querySelectorAll('[data-choice]')) {
    const s = 'room' in root.dataset ? roomRules() : settings;
    if (s) for (const b of root.children) { const on = b.value === String(s[root.dataset.choice]); b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); }
  }
  for (const n of document.querySelectorAll('[data-note]')) n.textContent = t(`level.${settings.level}.d`);
}
function check(cls, key, on, change, note) {
  const l = make('label', cls), i = document.createElement('input');
  i.type = 'checkbox'; i.checked = on; i.addEventListener('change', () => { audio.sfx('pick'); change(i.checked); });
  l.append(i, make('span', '', t(key)));
  if (note) l.append(make('small', '', t(key + '.d')));
  return l;
}

// ---------- setup screens ----------
function showSetup() {
  const toggle = ([k, key]) => check('toggle', key, settings[k], on => { settings[k] = on; saveSettings(); applyLooks(); plates.hints = settings.hints; }, true);
  $('setup-toggles').replaceChildren(...[...RULES, ...PERSONAL].map(toggle));
  paintChoices();
  if (screen !== 'setup') setScreen('setup');
}
// Who sits where when one phone goes round the table.
function showLocal() {
  $('local-seats').replaceChildren(...[0, 1, 2, 3].map(i => {
    const card = make('div', 'seatcard'); card.dataset.team = i & 1;
    const head = make('div', 'sc-k'); head.append(make('span', '', t('local.name', { n: i + 1 })), make('b', '', t('team.' + (i & 1))));
    const kind = make('button', settings.people[i] ? 'brass' : 'ghost', t(settings.people[i] ? 'local.human' : 'local.bot')); kind.type = 'button';
    kind.disabled = i === 0; kind.setAttribute('aria-pressed', String(settings.people[i]));
    const name = document.createElement('input'); name.type = 'text'; name.maxLength = 16; name.spellcheck = false; name.autocomplete = 'off';
    name.setAttribute('aria-label', t('local.nameL', { n: i + 1 }));
    const paint = () => { name.disabled = !settings.people[i]; name.value = settings.people[i] ? settings.names[i] || '' : L.config.botRoster[i].name; name.placeholder = t('local.name', { n: i + 1 }); };
    paint();
    kind.addEventListener('click', () => { audio.sfx('pick'); settings.people[i] = !settings.people[i]; saveSettings(); kind.className = settings.people[i] ? 'brass' : 'ghost'; kind.textContent = t(settings.people[i] ? 'local.human' : 'local.bot'); kind.setAttribute('aria-pressed', String(settings.people[i])); paint(); });
    name.addEventListener('change', () => { settings.names[i] = cleanName(name.value, ''); name.value = settings.names[i]; saveSettings(); });
    card.append(head, kind, name);
    return card;
  }));
  paintChoices();
  if (screen !== 'local') setScreen('local');
}

// ---------- result ----------
function showResult() {
  if (screen !== 'table' || view?.phase !== 'over') return;
  const v = view, mine = v.you >= 0 ? v.you & 1 : -1, win = v.result === 'win';
  // The personal record counts matches played alone against the computer.
  if (!inRoom() && !shared()) {
    record.games++; record.outs += tally.outs;
    if (win) { record.wins++; record.streak++; record.bestStreak = Math.max(record.bestStreak, record.streak); } else record.streak = 0;
    store.set('record', record);
  }
  $('res-title').textContent = mine < 0 ? t('res.watch', { team: t('team.' + v.winner) }) : t(win ? 'res.win' : 'res.loss');
  // Winners get the bandeirinhas; a table watched from no seat celebrates whoever won.
  $('result').dataset.won = mine < 0 || win ? 'yes' : 'no';
  $('res-fest').replaceChildren(...(mine < 0 || win ? festa() : []));
  $('res-toast').textContent = mine < 0 ? t('res.toast.watch', { team: t('team.' + (1 - v.winner)) }) : t(win ? 'res.toast.win' : 'res.toast.loss');
  const us = mine < 0 ? 0 : mine;
  $('res-rank').replaceChildren(make('small', '', teamName(v, us)), `${v.score[us]} × ${v.score[1 - us]}`, make('small', '', teamName(v, 1 - us)));
  $('res-detail').textContent = [t('res.rounds', { n: v.round }), !inRoom() && !shared() && tally.moves ? (tally.moves === 1 ? t('res.review1', { a: tally.same }) : t('res.review', { a: tally.same, b: tally.moves })) : ''].join(' ');
  const k = session.kind;
  $('again').hidden = k === 'guest'; $('res-setup').hidden = k !== 'solo'; $('res-lobby').hidden = k !== 'host'; $('res-wait').hidden = k !== 'guest';
  $('res-title-btn').textContent = t(k === 'host' ? 'lobby.close' : k === 'guest' ? 'menu.leave' : 'res.title');
  if (mine >= 0) audio.sfx(win ? 'win' : 'lose');
  setScreen('result');
  (k === 'guest' ? $('res-title-btn') : $('again')).focus({ preventScroll: true });
}
function showRecord() {
  $('title-record').textContent = record.games ? t('record', { w: record.wins, g: record.games, b: record.outs, s: record.bestStreak }) : '';
}

// ---------- online tables ----------
const roomParam = new URLSearchParams(location.search).get('room');
let roomCode = null, roomNet = null, seenDeal = 0, clock = null, joinAttempt = 0, noticeRetry = null;
let connectingCount = 0, connectingCode = null;
const savedName = () => cleanName(store.get('name', ''), '');

// A worker timer keeps firing at 10 Hz in a background tab, where page timers are throttled; the host still derives
// its ticks from elapsed time, so a late timer only means a catch-up.
function startClock(fn) {
  stopClock();
  try {
    const url = URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 100);'], { type: 'text/javascript' }));
    const w = new Worker(url);
    URL.revokeObjectURL(url);
    w.onmessage = fn;
    clock = { stop: () => w.terminate() };
  } catch {
    const id = setInterval(fn, 100);
    clock = { stop: () => clearInterval(id) };
  }
}
function stopClock() { if (clock) { clock.stop(); clock = null; } }

// Ends any room session (closing it for guests when hosting) and returns to solo.
function leaveRoom() {
  if (!inRoom()) return;
  const r = session.room;
  r.onChange = null;
  if (session.kind === 'host') r.close(); else if (r.status !== 'closed' && r.status !== 'refused') r.leave();
  if (roomNet) { roomNet.close(); roomNet = null; }
  stopClock(); dropTimers();
  session = solo; state = null; view = null; roomCode = null; seenDeal = 0;
}
function toTitle() {
  leaveRoom(); joinAttempt++; dropTimers();
  // A table several people shared on this phone ends when it is left.
  if (shared()) { state = null; people = null; viewer = SELF; }
  // Back at the title the invitation is spent: a reload should not rejoin.
  if (location.search) history.replaceState(null, '', location.pathname);
  ost.setScene('intro');
  view = null;
  setScreen('title'); focusTitle();
}
function showNotice(title, text, retry = null) {
  $('notice-title').textContent = title; $('notice-text').textContent = text;
  $('notice-retry').hidden = !retry; noticeRetry = retry;
  setScreen('notice');
  (retry ? $('notice-retry') : $('notice-ok')).focus();
}

async function createLobby() {
  leaveRoom();
  people = null; viewer = SELF;
  const room = createHost({ L, hostName: savedName() || t('lobby.host'), settings: cleanSettings(store.get('lobby', null), cleanSettings(settings)), now: () => performance.now(), random: mulberry(freshSeed()) });
  room.setHidden(document.hidden);
  session = hostSession(room); seenDeal = 0; roomCode = null;
  room.onChange = onRoom;
  startClock(() => room.pump());
  showLobby();
  connectingCount++; connectingCode = null;
  try {
    const net = await hostRoom({ attach: ch => room.attach(ch), onTrouble: x => console.debug('lobby: ' + x) });
    if (session.room !== room) { net.close(); return; }
    roomNet = net; roomCode = net.code;
    paintLobby();
    $('invite-copy').focus();
  } catch (e) {
    if (session.room !== room) return;
    leaveRoom();
    showNotice(t('notice.noLobby'), t(failureKey(e, 'host')), createLobby);
  } finally {
    if (--connectingCount === 0) connectingCode = null;
  }
}

async function joinLobby() {
  const r = parseRoomCode($('join-input').value);
  if (r.error) {
    $('join-status').textContent = t(r.error === 'empty' ? 'join.empty' : 'join.format');
    $('join-input').setAttribute('aria-invalid', 'true'); $('join-input').focus();
    return;
  }
  const code = r.code, name = cleanName($('join-name').value, '');
  $('join-input').value = code; $('join-input').removeAttribute('aria-invalid');
  if (!name) { $('join-status').textContent = t('join.noName'); $('join-name').focus(); return; }
  store.set('name', name);
  // The code becomes the page's invitation: a reload goes back to the same seat.
  history.replaceState(null, '', location.pathname + '?room=' + code);
  leaveRoom();
  people = null; viewer = SELF;
  const attempt = ++joinAttempt, saved = store.get('room', null);
  const resume = saved && saved.code === code && typeof saved.secret === 'string' ? saved.secret : undefined;
  const busy = b => { for (const id of ['join-go', 'join-name', 'join-input']) $(id).disabled = b; };
  busy(true); $('join-status').textContent = t('join.going');
  connectingCount++; connectingCode = code;
  let room = null;
  try {
    const ch = await joinRoom({ code, onText: x => room?.receive(x), onClose: () => room?.dropped() });
    if (attempt !== joinAttempt) { ch.close(); return; }
    room = createGuest({ channel: ch, name, resume, now: () => performance.now() });
    room.setHidden(document.hidden);
    roomNet = ch; session = guestSession(room); seenDeal = 0; roomCode = code;
    room.onChange = onRoom;
    startClock(() => room.pulse());
    room.start();
  } catch (e) {
    if (attempt === joinAttempt) showNotice(t('notice.noJoin'), t(failureKey(e, 'guest')), () => { showJoin(code); joinLobby(); });
  } finally {
    if (--connectingCount === 0) connectingCode = null;
    busy(false);
  }
}

// Host and guest rooms call this whenever something changed.
function onRoom() {
  const r = session.room;
  if (!r) return;
  if (session.kind === 'guest') {
    if (r.secret && r.secret !== store.get('room', null)?.secret) store.set('room', { code: roomCode, secret: r.secret });
    if (r.status === 'refused' || r.status === 'closed') { roomEnded(r); return; }
    if (r.status === 'joining') return;
  }
  const table = session.kind === 'host' ? r.mode === 'table' : r.status === 'table';
  const deal = session.kind === 'host' ? r.deals : r.deal;
  if (table) {
    if (deal !== seenDeal) { seenDeal = deal; enterTable(); }
    else if (screen === 'table') refresh();
  } else if (screen !== 'lobby') showLobby();
  else paintLobby();
}
function roomEnded(r) {
  // Only the host's explicit close is 'host-left' (that table is gone); drops and silence are 'lost' and keep the secret.
  const reason = r.reason, offline = navigator.onLine === false, code = roomCode, seated = !!r.id;
  leaveRoom();
  const known = { full: ['notice.full', 'notice.full.d'], replaced: ['notice.replaced', 'notice.replaced.d'], version: ['notice.version', 'notice.version.d'] };
  let keys, retry = null;
  if (known[reason]) keys = known[reason];
  else if (reason === 'lost' && !offline) {
    keys = seated ? ['notice.dropped', 'notice.dropped.d'] : ['notice.noJoin', 'notice.lost.d'];
    retry = code ? () => { showJoin(code); joinLobby(); } : null;
  } else if (reason === 'lost' || offline) {
    keys = ['notice.offline', 'notice.offline.d'];
    retry = code ? () => showJoin(code) : null;
  } else {
    if (reason === 'host-left') store.set('room', null);
    keys = ['notice.left', 'notice.left.d'];
    retry = code ? () => showJoin(code) : null;
  }
  showNotice(t(keys[0]), t(keys[1]), retry);
}

function showLobby() {
  dropTimers(); ost.setScene('intro');
  view = null;
  $('lobby-name').value = savedName();
  setScreen('lobby');
  paintLobby();
}
function paintLobby() {
  if (!inRoom()) return;
  const host = session.kind === 'host', r = session.room, l = host ? r.lobby() : r.lobby;
  $('lobby-title').textContent = t(host ? 'lobby.yours' : 'lobby.theirs');
  $('lobby-code').textContent = roomCode || '\u2026';
  $('invite-copy').disabled = $('invite-share').disabled = !roomCode;
  if (!copyInvite.id) $('invite-copy').textContent = t('lobby.copy');
  $('invite-share').hidden = !canShare();
  $('lobby-start').hidden = !host; $('lobby-start').disabled = !roomCode;
  $('lobby-swap').hidden = !host;
  $('lobby-leave').textContent = t(host ? 'lobby.close' : 'lobby.leave');
  $('lobby-status').textContent = t(!host ? 'lobby.guest.s' : roomCode ? 'lobby.host.s' : 'lobby.opening');
  if (!l) return;
  // The four seats in the order of play: pair A is seats 1 and 3, pair B seats 2 and 4.
  $('lobby-players').replaceChildren(...l.seats.map((p, i) => {
    const li = make('li', p ? (p.connected ? '' : 'away') : 'cpu'); li.dataset.team = i & 1;
    li.append(make('span', 'pl-pair', t('team.' + (i & 1))), make('span', 'pl-name', p ? p.name : L.config.botRoster[i].name));
    if (!p) li.append(make('span', 'pl-tag off', t('lobby.cpu')));
    else {
      if (p.host) li.append(make('span', 'pl-tag host', t('lobby.tagHost')));
      if (p.you) li.append(make('span', 'pl-tag you', t('lobby.tagYou')));
      if (!p.connected) li.append(make('span', 'pl-tag off', t('lobby.tagAway')));
    }
    return li;
  }));
  $('lobby-count').textContent = t('lobby.count', { a: l.seats.filter(Boolean).length, b: MAX_HUMANS });
  $('lobby-swap').disabled = l.seats.filter(Boolean).length < 2;
  const key = JSON.stringify([l.settings, host]);
  if ($('lobby-toggles').key !== key) {
    $('lobby-toggles').key = key;
    $('lobby-toggles').replaceChildren(...RULES.map(([k, rk]) => { const c = check('lb-check', rk, l.settings[k], on => hostSet({ [k]: on })); c.firstChild.disabled = !host; return c; }));
    paintChoices();
  }
  for (const root of document.querySelectorAll('[data-room]')) { root.classList.toggle('readonly', !host); for (const b of root.children) b.tabIndex = host ? 0 : -1; }
}
function hostSet(patch) {
  if (session.kind !== 'host') return;
  const s = cleanSettings({ ...session.room.settings, ...patch });
  store.set('lobby', s); session.room.setSettings(s);
}
function commitName() {
  const name = cleanName($('lobby-name').value, '');
  $('lobby-name').value = name || savedName();
  if (!name || name === savedName()) return;
  store.set('name', name); session.room?.setName(name);
}
const invitation = () => t('invite', { code: roomCode }) + '\n' + inviteLink(roomCode);
async function copyInvite() {
  if (!roomCode) return;
  let ok = false;
  try { await navigator.clipboard.writeText(invitation()); ok = true; } catch {
    const box = document.createElement('textarea');
    box.value = invitation(); box.style.cssText = 'position:fixed;left:0;top:0;opacity:0'; document.body.append(box); box.select();
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    box.remove();
  }
  $('invite-copy').textContent = t(ok ? 'lobby.copied' : 'lobby.copyFail');
  clearTimeout(copyInvite.id); copyInvite.id = setTimeout(() => { copyInvite.id = 0; $('invite-copy').textContent = t('lobby.copy'); }, 1600);
}
// Inside the Android app the phone's share sheet; otherwise the browser's, where there is one. Copy stays either way.
const canShare = () => typeof app?.share === 'function' || typeof navigator.share === 'function';
async function shareInvite() {
  if (!roomCode) return;
  if (typeof app?.share === 'function') { app.share(invitation()); return; }
  try { await navigator.share({ title: 'Boteco Dominó', text: invitation() }); } catch { /* dismissed: Copy still works */ }
}
function showJoin(code = '') {
  $('join-input').value = code; $('join-name').value = savedName(); $('join-status').textContent = '';
  $('join-input').removeAttribute('aria-invalid');
  setScreen('join');
  (code && !savedName() ? $('join-name') : $('join-input')).focus();
  if (code && savedName()) $('join-input').select(); // typing another code replaces it
}

// ---------- buttons ----------
const on = (id, fn) => $(id).addEventListener('click', e => { audio.unlock(); audio.sfx('click'); fn(e); });
on('btn-menu', openMenu); on('tm-back', () => setOverlay(null)); on('tm-how', () => { paintRules(view?.rules || settings); setOverlay('help'); }); on('tm-leave', leaveTable);
on('btn-continue', () => { if (view?.phase === 'over') showResult(); else { send({ type: 'continue' }); paintTable(); } });
$('btn-advice').addEventListener('click', askAdvice);
on('cover-go', acceptCover);
on('intro-go', closeIntro);
on('start', startTable); on('resume', resumeTable); on('btn-lobby', createLobby); on('btn-join', () => { const r = store.get('room', null); showJoin(r && typeof r.code === 'string' ? r.code : ''); });
on('btn-setup', () => { showSetup(); $('setup-go').focus({ preventScroll: true }); }); on('setup-go', startTable); on('setup-back', () => { setScreen('title'); focusTitle(); });
on('btn-local', () => { showLocal(); $('local-go').focus({ preventScroll: true }); }); on('local-go', startShared); on('local-back', () => { setScreen('title'); focusTitle(); });
on('btn-how', () => { paintRules(); setScreen('howto'); $('how-back').focus({ preventScroll: true }); });
on('how-back', () => { if (overlay) setOverlay('menu'); else { setScreen('title'); focusTitle(); } });
on('btn-lang', () => { store.set('lang', lang === 'pt' ? 'en' : 'pt'); location.reload(); });
on('again', () => { if (session.kind === 'host') session.room.deal(); else if (shared()) startShared(); else startTable(); });
on('res-setup', showSetup); on('res-title-btn', toTitle); on('res-lobby', () => { if (session.kind === 'host') session.room.toLobby(); });
on('lobby-swap', () => { if (session.kind === 'host') session.room.rotate(); });
$('lobby-name').addEventListener('change', commitName);
on('invite-copy', copyInvite); on('invite-share', shareInvite);
on('lobby-start', () => { if (session.kind !== 'host') return; commitName(); session.room.deal(); }); on('lobby-leave', toTitle);
on('join-go', joinLobby); on('join-back', toTitle);
$('join-input').addEventListener('input', () => { $('join-input').removeAttribute('aria-invalid'); $('join-status').textContent = ''; });
on('notice-ok', toTitle); on('notice-retry', () => noticeRetry?.());
$('mute').addEventListener('click', e => { e.currentTarget.blur(); toggleMute(); });
function toggleMute() { audio.unlock(); audio.setMuted(!audio.isMuted()); ost.setMuted(audio.isMuted()); store.set('muted', audio.isMuted()); syncMute(); }
$('lobby-pair').hidden = !lobbySupported();
// Closing the page: the host tells guests the table is closed; a guest frees its seat for the house at once.
addEventListener('pagehide', () => { if (!inRoom()) return; if (session.kind === 'host') session.room.close(); else session.room.leave(); });

// ---------- keyboard ----------
addEventListener('keydown', e => {
  const k = e.key;
  if (typingField()) {
    if (k !== 'Enter') return;
    e.preventDefault();
    if (e.target.id === 'lobby-name') commitName();
    else if (e.target.id === 'join-input' && !$('join-name').value.trim()) $('join-name').focus();
    else if (e.target.closest('#join')) $('join-go').click();
    else e.target.blur();
    return;
  }
  if (e.repeat && !/Arrow/.test(k)) return;
  if (/^m$/i.test(k)) { toggleMute(); return; }
  if (/^n$/i.test(k)) { ost.next(); return; }
  if (/^p$/i.test(k)) { ost.toggle(); return; }
  if (k === 'Escape') { if (goBack()) e.preventDefault(); return; }
  if (screen !== 'table' || !view || overlay || introOpen || coverSeat >= 0) return;
  if (k === 'ArrowLeft' || k === 'ArrowRight') { e.preventDefault(); hand.focusBy(k === 'ArrowLeft' ? -1 : 1); }
  else if (/^a$/i.test(k)) askAdvice();
});

// ---------- loop: fixed 60 Hz step, rules at meta.tickRate (solo; rooms are paced by their clock) ----------
const STEP = 1000 / 60, LOGIC_EVERY = Math.round(60 / L.meta.tickRate);
// A solo table waits under the menu, the first-table card, the round summary and while the phone changes hands.
const tableHeld = () => session === solo && (!!overlay || introOpen || coverSeat >= 0 || view?.phase === 'handover' || view?.phase === 'over');
let acc = 0, last = performance.now(), steps = 0, paused = false;
document.addEventListener('visibilitychange', () => {
  paused = document.hidden;
  if (inRoom()) session.room.setHidden?.(paused);
  if (paused) { audio.sleep(); } else { audio.wake(); last = performance.now(); acc = 0; }
});
function frame(now) {
  const dt = Math.min(250, now - last); last = now;
  if (!paused) {
    acc += dt;
    while (acc >= STEP) { acc -= STEP; steps++; if (screen === 'table' && session === solo && state && steps % LOGIC_EVERY === 0 && !tableHeld()) logicTick(); }
  }
  renderer.draw(screen === 'table' ? view : null, now, pxScale, redraw);
  redraw = false;
  if (view && screen === 'table') updateClock(tableHeld() ? 0 : (steps % LOGIC_EVERY) / LOGIC_EVERY);
  requestAnimationFrame(frame);
}

// ---------- hooks for the Android wrapper and the tests ----------
window.__omGame = {
  getState: () => ({ screen, overlay, cover: coverSeat, phase: view?.phase ?? null, result: view?.result ?? null, view: view ? JSON.parse(JSON.stringify(view)) : null }),
  // Room status: no hands, no secrets. While opening/joining, connecting: true without changing kind (Android's probe).
  getRoom: () => {
    const r = inRoom() ? { kind: session.kind, code: roomCode, deal: seenDeal, status: session.kind === 'guest' ? session.room.status : session.room.mode, lobby: session.kind === 'host' ? session.room.lobby() : session.room.lobby } : { kind: 'solo' };
    return connectingCount > 0 ? { ...r, connecting: true, code: connectingCode } : r;
  },
  // The Android app's Back button: true when the page took the step itself.
  back: goBack,
  sendAction: send,
};

paintRules();
setScreen('title'); focusTitle();
if (roomParam !== null && lobbySupported()) {
  const code = parseRoomCode(roomParam).code || '', saved = store.get('room', null);
  showJoin(code);
  // Coming back to a table you sat at: take the seat again straight away.
  if (code && saved?.code === code && savedName()) joinLobby();
}
requestAnimationFrame(frame);
