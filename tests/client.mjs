// Client behaviour against the real room protocol: a small DOM and in-memory PeerJS stand-in run client.js.
// Run: node tests/client.mjs  (or node --test tests/client.mjs)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as L from '../logic.js';
import { createHost, createGuest, parseRoomCode, PROTOCOL } from '../src/room.js';
import { hostRoom, joinRoom } from '../src/net.js';
import { TABLES, setLang, t } from '../src/i18n.js';
import { SeatPlates } from '../src/ui.js';

let checks = 0;
function ok(cond, what) { checks++; assert.ok(cond, what); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, what, ms = 3000) {
  const end = Date.now() + ms;
  while (!fn()) { if (Date.now() > end) assert.fail('timed out: ' + what); await sleep(20); }
  checks++;
}
function mulberry(seed) {
  return () => { seed = (seed + 0x6d2b79f5) >>> 0; let x = Math.imul(seed ^ (seed >>> 15), seed | 1); x ^= x + Math.imul(x ^ (x >>> 7), x | 61); return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
}

// ---------- minimal DOM ----------
function matches(el, sel) {
  if (sel.startsWith('#')) return el.id === sel.slice(1);
  if (sel.startsWith('.')) return sel.slice(1).split('.').every(c => el._cls.has(c));
  return el.tagName === sel.toUpperCase();
}
class Element {
  constructor(tag = 'div', id = '') {
    this.tagName = tag.toUpperCase(); this.id = id; this.type = ''; this._cls = new Set(); this._cl = null;
    this.hidden = false; this.disabled = false; this.checked = false; this.inert = false; this.tabIndex = 0;
    this.value = ''; this.dataset = {}; this.attributes = {}; this.style = { setProperty(k, v) { this[k] = String(v); } };
    this.childNodes = []; this.parentNode = null; this.listeners = {}; this._synth = new Map();
    this._text = ''; this._html = ''; this.width = 960; this.height = 540; this.clientWidth = 100; this.scrollWidth = 10;
    this.scrollTop = 0; this.scrollLeft = 0;
  }
  get children() { return this.childNodes.filter(n => n instanceof Element); }
  get firstChild() { return this.childNodes[0] || null; }
  get childElementCount() { return this.children.length; }
  get offsetWidth() { return 100; }
  get isConnected() { return true; }
  get className() { return [...this._cls].join(' '); }
  set className(v) { this._cls = new Set(String(v).split(/\s+/).filter(Boolean)); this._cl = null; }
  get classList() {
    if (!this._cl) {
      const el = this;
      this._cl = {
        add(...c) { c.forEach(x => el._cls.add(x)); },
        remove(...c) { c.forEach(x => el._cls.delete(x)); },
        contains(c) { return el._cls.has(c); },
        toggle(c, f) { const on = f === undefined ? !el._cls.has(c) : !!f; if (on) el._cls.add(c); else el._cls.delete(c); return on; },
      };
    }
    return this._cl;
  }
  get textContent() { return this._text + this.childNodes.map(n => n.textContent).join(''); }
  set textContent(v) { this._text = String(v); this._html = ''; this.childNodes = []; }
  get innerHTML() { return this._html; }
  set innerHTML(v) { this._html = String(v); this._text = ''; this.childNodes = []; }
  append(...nodes) {
    for (const n of nodes) {
      const node = n instanceof Element ? n : { nodeType: 3, textContent: String(n), parentNode: this };
      node.parentNode = this;
      this.childNodes.push(node);
    }
  }
  appendChild(n) { this.append(n); return n; }
  replaceChildren(...nodes) { this.childNodes = []; this._text = ''; this._html = ''; this.append(...nodes); }
  remove() { if (this.parentNode) this.parentNode.childNodes = this.parentNode.childNodes.filter(n => n !== this); this.parentNode = null; }
  setAttribute(k, v) { this.attributes[k] = String(v); if (k === 'class') this.className = v; }
  getAttribute(k) { return k in this.attributes ? this.attributes[k] : null; }
  removeAttribute(k) { delete this.attributes[k]; }
  addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
  removeEventListener(type, fn) { this.listeners[type] = (this.listeners[type] || []).filter(f => f !== fn); }
  dispatch(type, extra = {}) { const e = { type, target: this, currentTarget: this, preventDefault() {}, ...extra }; for (const f of [...(this.listeners[type] || [])]) f(e); }
  click() { if (!this.disabled) this.dispatch('click'); }
  focus() { document.activeElement = this; }
  blur() { if (document.activeElement === this) document.activeElement = null; }
  select() {}
  closest(sel) { let el = this; while (el) { if (matches(el, sel)) return el; el = el.parentNode; } return null; }
  querySelector(sel) {
    const walk = root => { for (const n of root.children) { if (matches(n, sel)) return n; const r = walk(n); if (r) return r; } return null; };
    const found = walk(this);
    if (found) return found;
    if (!this._synth.has(sel)) this._synth.set(sel, new Element('div'));
    return this._synth.get(sel);
  }
  querySelectorAll(sel) { const out = [], walk = root => { for (const n of root.children) { if (matches(n, sel)) out.push(n); walk(n); } }; walk(this); return out; }
  getBoundingClientRect() { return { top: 0, left: 0, right: 960, bottom: 540, width: 960, height: 540 }; }
  animate() { return {}; }
  getContext() {
    const grad = { addColorStop() {} };
    return new Proxy({}, { get(t, k) { if (k === 'createRadialGradient' || k === 'createLinearGradient') return () => grad; if (!(k in t)) t[k] = () => {}; return t[k]; }, set(t, k, v) { t[k] = v; return true; } });
  }
}
class HTMLInputElement extends Element {}

class FakeAudio {
  constructor() { this.volume = 1; this.muted = false; this.paused = true; this.currentTime = 0; this.duration = 60; this.src = ''; this.listeners = {}; }
  canPlayType() { return 'probably'; }
  play() { this.paused = false; return Promise.resolve(); }
  pause() { this.paused = true; }
  load() {}
  removeAttribute(k) { if (k === 'src') this.src = ''; }
  getAttribute(k) { return k === 'src' ? this.src || null : null; }
  addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
  removeEventListener() {}
}

class FakeAudioContext {
  static instances = [];
  constructor() {
    FakeAudioContext.instances.push(this);
    this.state = 'running'; this.currentTime = 0; this.sampleRate = 8000; this.destination = {}; this.suspends = 0; this.resumes = 0; this.sources = 0;
  }
  createDynamicsCompressor() { return { threshold: { value: 0 }, ratio: { value: 0 }, connect() {} }; }
  createGain() { return { gain: { value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} }; }
  createBuffer(ch, len) { return { getChannelData() { return new Float32Array(len); } }; }
  createBufferSource() { this.sources++; return { connect() {}, start() {}, stop() {} }; }
  createBiquadFilter() { return { frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, Q: { value: 0 }, connect() {} }; }
  createOscillator() { this.sources++; return { frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {}, start() {}, stop() {} }; }
  createStereoPanner() { return { pan: { value: 0 }, connect() {} }; }
  suspend() { this.suspends++; this.state = 'suspended'; return Promise.resolve(); }
  resume() { this.resumes++; this.state = 'running'; return Promise.resolve(); }
}

// ---------- fake PeerJS (in-memory data channels) ----------
let peerSeq = 0;
class FakeConnection {
  constructor(peer, remoteId) { this.peer = peer; this.remoteId = remoteId; this.open = false; this.serialization = 'raw'; this.listeners = {}; this.other = null; this._closed = false; peer.conns.push(this); }
  on(ev, fn) { (this.listeners[ev] ||= []).push(fn); }
  once(ev, fn) { const w = (...a) => { this.off(ev, w); fn(...a); }; this.on(ev, w); }
  off(ev, fn) { this.listeners[ev] = (this.listeners[ev] || []).filter(f => f !== fn); }
  emit(ev, ...args) { for (const f of [...(this.listeners[ev] || [])]) f(...args); }
  send(data) { const o = this.other; if (this.open && o?.open) queueMicrotask(() => { if (o.open) o.emit('data', data); }); }
  close() {
    if (this._closed) return;
    this._closed = true; this.open = false;
    const o = this.other;
    queueMicrotask(() => this.emit('close'));
    if (o && !o._closed) { o._closed = true; o.open = false; queueMicrotask(() => o.emit('close')); }
  }
}
class FakePeer {
  static peers = new Map();
  constructor(id) {
    if (id && typeof id === 'object') id = null;
    this.id = id || 'anon-' + (++peerSeq); this.handlers = {}; this.conns = []; this.destroyed = false;
    FakePeer.peers.set(this.id, this);
    queueMicrotask(() => { if (!this.destroyed) this.emit('open', this.id); });
  }
  on(ev, fn) { (this.handlers[ev] ||= []).push(fn); }
  once(ev, fn) { const w = (...a) => { this.off(ev, w); fn(...a); }; this.on(ev, w); }
  off(ev, fn) { this.handlers[ev] = (this.handlers[ev] || []).filter(f => f !== fn); }
  emit(ev, ...args) { for (const f of [...(this.handlers[ev] || [])]) f(...args); }
  connect(remoteId) {
    const remote = FakePeer.peers.get(remoteId);
    const conn = new FakeConnection(this, remoteId);
    if (!remote || remote.destroyed) { queueMicrotask(() => this.emit('error', { type: 'peer-unavailable' })); return conn; }
    const rconn = new FakeConnection(remote, this.id);
    conn.other = rconn; rconn.other = conn;
    queueMicrotask(() => {
      if (this.destroyed || remote.destroyed || conn._closed) { conn.close(); return; }
      conn.open = true; rconn.open = true;
      remote.emit('connection', rconn);
      queueMicrotask(() => { if (conn.open) conn.emit('open'); if (rconn.open) rconn.emit('open'); });
    });
    return conn;
  }
  reconnect() {}
  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    for (const c of [...this.conns]) c.close();
    if (FakePeer.peers.get(this.id) === this) FakePeer.peers.delete(this.id);
  }
}

// ---------- environment per page load ----------
const INPUT_IDS = new Set(['join-input', 'join-name', 'lobby-name']);
let prevPageCleanup = null;
async function loadClient({ search = '', name = 'Bia', lang = 'pt', settings = null, savedRoom = null, savedTable = null } = {}) {
  if (prevPageCleanup) prevPageCleanup();
  FakeAudioContext.instances = [];
  const storageData = new Map();
  const localStorage = {
    getItem: k => (storageData.has(k) ? storageData.get(k) : null),
    setItem: (k, v) => storageData.set(k, String(v)),
    removeItem: k => storageData.delete(k),
    clear: () => storageData.clear(),
  };
  if (name != null) localStorage.setItem('boteco-domino.name', JSON.stringify(name));
  localStorage.setItem('boteco-domino.lang', JSON.stringify(lang));
  if (settings) localStorage.setItem('boteco-domino.settings', JSON.stringify(settings));
  if (savedRoom) localStorage.setItem('boteco-domino.room', JSON.stringify(savedRoom));
  if (savedTable) {
    localStorage.setItem('boteco-domino.table', JSON.stringify(savedTable));
    localStorage.setItem('boteco-domino.intro', '1');
  }

  const doc = new Element('html');
  doc.body = new Element('body'); doc.head = new Element('head'); doc.documentElement = new Element('html');
  doc.activeElement = null; doc.hidden = false;
  const byId = new Map();
  doc.getElementById = id => {
    if (!byId.has(id)) byId.set(id, INPUT_IDS.has(id) ? Object.assign(new HTMLInputElement(), { id, type: 'text' }) : new Element('div', id));
    return byId.get(id);
  };
  doc.createElement = tag => new (tag === 'input' ? HTMLInputElement : Element)(tag);
  doc.createElementNS = (ns, tag) => new Element(tag);
  const choiceRoots = [
    { choice: 'level', room: false }, { choice: 'target', room: false }, { choice: 'level', room: false },
    { choice: 'target', room: true }, { choice: 'level', room: true },
  ].map(({ choice, room }) => { const e = new Element('div'); e.dataset.choice = choice; if (room) e.dataset.room = ''; return e; });
  const noteRoot = new Element('p'); noteRoot.dataset.note = 'level';
  doc.querySelectorAll = sel => {
    if (sel === '[data-choice]') return choiceRoots;
    if (sel === '[data-room]') return choiceRoots.filter(r => 'room' in r.dataset);
    if (sel === '[data-note]') return [noteRoot];
    return [];
  };

  const winListeners = {};
  const addEventListener = (t, f) => { (winListeners[t] ||= []).push(f); };
  const removeEventListener = (t, f) => { winListeners[t] = (winListeners[t] || []).filter(x => x !== f); };
  const location = { search, pathname: '/index.html', origin: 'https://appassets.androidplatform.net', protocol: 'https:', reload() {} };
  const history = { replaceState(a, b, url) { const u = new URL(url, location.origin); location.pathname = u.pathname; location.search = u.search; } };
  const nav = { language: 'pt-BR', onLine: true, mediaSession: { metadata: null, setActionHandler() {} } };

  Object.assign(globalThis, {
    document: doc, localStorage, location, history, addEventListener, removeEventListener,
    innerWidth: 1280, innerHeight: 720, devicePixelRatio: 1,
    HTMLInputElement, Audio: FakeAudio, AudioContext: FakeAudioContext,
    RTCPeerConnection: class {}, Worker: undefined,
  });
  globalThis.window = globalThis; globalThis.self = globalThis;
  globalThis.peerjs = { Peer: FakePeer };
  globalThis.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  globalThis.getComputedStyle = () => ({ paddingTop: '0', paddingRight: '0', paddingBottom: '0', paddingLeft: '0' });
  globalThis.requestAnimationFrame = () => 1;
  globalThis.cancelAnimationFrame = () => {};
  globalThis.visualViewport = null;
  globalThis.MediaMetadata = class { constructor(init) { Object.assign(this, init); } };
  Object.defineProperty(globalThis, 'navigator', { value: nav, configurable: true });

  const $ = id => doc.getElementById(id);
  const g = () => globalThis.__omGame;
  const dispatchWindow = (type, extra = {}) => { let prevented = false; const e = { type, preventDefault() { prevented = true; }, ...extra }; for (const f of [...(winListeners[type] || [])]) f(e); return prevented; };
  delete globalThis.__omGame;
  // Let the page leave its room (stops its clock interval) before another page replaces globals.
  prevPageCleanup = () => {
    if (g().getRoom().kind !== 'solo') { $('btn-menu').click(); $('tm-leave').click(); }
    if (g().getState().screen !== 'title') $('notice-ok').click();
    dispatchWindow('pagehide');
  };
  await import('../client.js?case=' + Math.random());
  return { $, doc, nav, location, localStorage, g, dispatchWindow };
}

async function standaloneHost(settings = {}, seed = 7) {
  let clock = performance.now(), lastReal = clock;
  const now = () => clock;
  const host = createHost({ L, hostName: 'Ana', settings, now, random: mulberry(seed) });
  const net = await hostRoom({ attach: ch => host.attach(ch) });
  const timer = setInterval(() => { const r = performance.now(); clock += Math.max(0, r - lastReal); lastReal = r; host.pump(); }, 50);
  return {
    host, net, code: net.code,
    advance(ms) { clock += ms; host.pump(); },
    pause() { clearInterval(timer); },
    close() { clearInterval(timer); host.close(); net.close(); },
  };
}
async function externalGuest(code, name) {
  let g = null;
  const ch = await joinRoom({ code, onText: t => g?.receive(t), onClose: () => g?.dropped() });
  g = createGuest({ channel: ch, name, now: () => performance.now() });
  g.start();
  return { g, ch };
}
const leaveToTitle = env => { if (env.g().getRoom().kind !== 'solo') { env.$('btn-menu').click(); env.$('tm-leave').click(); } };

// i18n tables stay in sync.
assert.deepEqual(Object.keys(TABLES.pt).sort(), Object.keys(TABLES.en).sort(), 'PT and EN keys match');
checks++;
setLang('pt');
ok(TABLES.pt['how.tieCarry'] && TABLES.pt['how.tieNone'] && TABLES.en['how.tieCarry'] && TABLES.en['how.tieNone'], 'tie rule strings exist in both languages');

// ---------- 1) Full table: drop, secret kept, retry way back, rejoin; leave + Join; URL reload ----------
{
  const env = await loadClient({});
  const h = await standaloneHost({ target: 6, bonus: true, carry: true });
  env.$('btn-join').click();
  env.$('join-input').value = h.code; env.$('join-name').value = 'Bia';
  env.$('join-go').click();
  await until(() => env.g().getRoom().status === 'lobby', 'client in lobby');
  const code = h.code;
  ok(env.location.search === '?room=' + code, 'joining writes ?room=CODE into the URL');

  const g1 = await externalGuest(code, 'Caio'), g2 = await externalGuest(code, 'Duda');
  await until(() => h.host.lobby().seats.filter(Boolean).length === 4, 'four humans in lobby');
  h.host.deal();
  await until(() => env.g().getState().screen === 'table' && env.g().getState().view?.you === 2, 'client seated at 2');

  ok(navigator.mediaSession.metadata?.artist === 'Boteco Dominó' && navigator.mediaSession.metadata?.album === 'Boteco Dominó', 'music metadata names Boteco Dominó');

  // Backgrounding an online table suspends sound effects.
  const ac = FakeAudioContext.instances[0];
  ok(ac && ac.state === 'running', 'audio context running at the table');
  env.doc.hidden = true; env.doc.dispatch('visibilitychange');
  await sleep(10);
  ok(ac.suspends > 0 && ac.state === 'suspended', 'hiding an online table suspends sound effects');
  const sourcesWhileHidden = ac.sources;
  h.host.pump();
  await sleep(50);
  ok(ac.sources === sourcesWhileHidden, 'no effects scheduled while hidden');
  env.doc.hidden = false; env.doc.dispatch('visibilitychange');
  await sleep(10);
  ok(ac.state === 'running', 'returning to the page resumes sound effects');

  const saved = JSON.parse(env.localStorage.getItem('boteco-domino.room'));
  ok(saved?.code === code && typeof saved.secret === 'string', 'secret saved while seated');
  const memberId = h.host.state.seats[2].id;
  ok(memberId && h.host.state.seats.every(s => s.kind === 'human'), 'four human seats in play');

  // The guest's own WebRTC link drops; Wi-Fi is still on.
  navigator.onLine = true;
  const biaPeer = [...FakePeer.peers.values()].find(p => p.id.startsWith('anon-') && p.conns.some(c => c.remoteId === 'boteco-domino-v1-' + code));
  ok(biaPeer && biaPeer.conns.length > 0, 'found the client peer');
  for (const c of biaPeer.conns) c.close();
  await until(() => env.g().getState().screen === 'notice', 'drop lands on notice');
  ok(JSON.parse(env.localStorage.getItem('boteco-domino.room'))?.secret === saved.secret, 'drop keeps the saved resume secret');
  ok(env.$('notice-title').textContent === t('notice.dropped') && env.$('notice-text').textContent === t('notice.dropped.d'), 'a seated drop is not blamed on the host');
  ok(!env.$('notice-retry').hidden, 'notice offers a retry way back');
  ok(h.host.state.seats[2].id === memberId && h.host.state.seats[2].kind === 'human' && h.host.state.seats[2].connected === false, 'host reserves the seat');

  env.$('notice-retry').click();
  await until(() => env.g().getState().screen === 'table' && env.g().getRoom().status === 'table', 'retry reconnects straight back to the table');
  ok(env.g().getState().view.you === 2 && h.host.state.seats[2].id === memberId && h.host.state.seats[2].connected === true, 'rejoin with secret restores original seat');

  // Deliberate leave to title, then "Join a table": code prefilled and seat reclaimable.
  leaveToTitle(env);
  ok(env.g().getState().screen === 'title' && env.location.search === '', 'leaving returns to title and clears the invite URL');
  env.$('btn-join').click();
  ok(env.g().getState().screen === 'join' && env.$('join-input').value === code, 'Join a table prefills the saved room code');
  env.$('join-go').click();
  await until(() => env.g().getState().screen === 'table' && env.g().getRoom().status === 'table', 'rejoined from prefilled title join');
  ok(env.g().getState().view.you === 2, 'seat reclaimed after deliberate leave too');

  // Fresh load with ?room=CODE (what the apps restore after process/renderer death) auto-rejoins from localStorage.
  const hostPeer = FakePeer.peers.get('boteco-domino-v1-' + code);
  for (const p of [...FakePeer.peers.values()]) if (p !== hostPeer) p.destroy();
  await until(() => env.g().getState().screen === 'notice', 'second drop on notice');
  const savedAgain = JSON.parse(env.localStorage.getItem('boteco-domino.room'));
  const env2 = await loadClient({ search: '?room=' + code, savedRoom: savedAgain });
  await until(() => env2.g().getState().screen === 'table' && env2.g().getState().view?.you === 2, 'startup URL with ?room= auto-rejoins seat');
  ok(env2.g().getRoom().code === code, 'auto-rejoined the same room');
  leaveToTitle(env2);
  h.close(); g1.g.leave(); g2.g.leave();
  await sleep(50);
}

// ---------- 2) Spectator at handover has a disabled waiting button ----------
{
  const env = await loadClient({});
  const h = await standaloneHost({ target: 6, bonus: true, carry: true, level: 'boteco' });
  h.host.deal();
  let guard = 0;
  while (h.host.state.phase === 'playing' && guard++ < 5000) {
    const hv = h.host.view();
    if (hv.phase === 'playing' && hv.turn === hv.you && !hv.passing && hv.advice) h.host.act({ type: 'play', tile: hv.advice.tile, side: hv.advice.side });
    h.advance(200);
    if (guard % 30 === 0) await sleep(1);
  }
  ok(h.host.state.phase === 'handover', 'match reached a round handover');
  // Freeze the host clock so the handover timer does not deal while the summary panel's delay runs.
  h.pause();

  env.$('btn-join').click(); env.$('join-input').value = h.code; env.$('join-name').value = 'Bia'; env.$('join-go').click();
  await until(() => env.g().getState().screen === 'table' && env.g().getState().view?.phase === 'handover', 'late joiner spectates the handover');
  ok(env.g().getState().view.you === -1, 'late joiner has you = -1');
  await until(() => !env.$('roundend').hidden, 'round summary shown', 5000);
  ok(env.g().getState().view.you === -1, 'still a spectator at handover');
  ok(env.$('btn-continue').disabled === true, 'continue button is disabled for a spectator');
  ok(env.$('btn-continue').textContent === t('btn.waiting'), 'continue button says waiting for others');
  const refusedBefore = h.host.stats.refused;
  env.$('btn-continue').click();
  await sleep(50);
  ok(h.host.stats.refused === refusedBefore, 'clicking disabled button sends nothing');

  leaveToTitle(env);
  h.close();
  await sleep(30);
}

// ---------- 3) "Como jogar" follows bonus/carry/target settings, local and online, in PT and EN ----------
{
  const env = await loadClient({});
  env.$('btn-setup').click();
  const boxes = env.$('setup-toggles').children.map(l => l.children[0]);
  ok(boxes[0].checked === true && boxes[1].checked === true, 'bonus and carry on by default');
  boxes[0].checked = false; boxes[0].dispatch('change');
  boxes[1].checked = false; boxes[1].dispatch('change');
  env.$('setup-back').click(); env.$('btn-how').click();
  let lis = env.$('how-list').children.map(li => li.innerHTML);
  ok(lis.length === 7, 'seven rule items');
  ok(lis[3].includes('de <b>carroça</b> (pedra dupla) vale <b>1</b>.') && !lis[3].includes('{'), 'PT carroca shows 1 when bonus off');
  ok(lis[4].startsWith('<b>Lá e lô</b> vale <b>1</b>') && lis[4].includes('<b>Cruzada</b> vale <b>1</b>') && !lis[4].includes('{'), 'PT lá e lô and cruzada show 1 when bonus off');
  ok(lis[5].includes('Deu empate, ninguém marca e a próxima rodada vale 1.') && !lis[5].includes('a mais') && !lis[5].includes('{'), 'PT tie text follows carry off');

  setLang('en');
  env.$('btn-how').click();
  lis = env.$('how-list').children.map(li => li.innerHTML);
  ok(lis[3].includes('scores <b>1</b>') && lis[3].includes('(carroça) scores <b>1</b>.') && !lis[3].includes('{'), 'EN carroca shows 1 when bonus off');
  ok(lis[4].startsWith('<b>Lá e lô</b> scores <b>1</b>') && lis[4].includes('<b>Cruzada</b> scores <b>1</b>') && !lis[4].includes('{'), 'EN lá e lô and cruzada show 1 when bonus off');
  ok(lis[5].includes('On a tie, nobody scores and the next round is worth 1.') && !lis[5].includes('{'), 'EN tie text follows carry off');
  setLang('pt');
  env.$('how-back').click();

  // Online menu "Como jogar" uses the host's rules, not local settings.
  // Local settings here are bonus=false, carry=false, target=6; host A deals bonus=true, carry=true, target=10.
  const hA = await standaloneHost({ target: 10, bonus: true, carry: true, level: 'boteco' });
  env.$('btn-join').click(); env.$('join-input').value = hA.code; env.$('join-name').value = 'Bia'; env.$('join-go').click();
  await until(() => env.g().getRoom().status === 'lobby', 'guest in lobby for rules A');
  hA.host.deal();
  await until(() => env.g().getState().screen === 'table' && env.g().getState().view?.rules.target === 10, 'guest at online table A');
  env.$('btn-menu').click(); env.$('tm-how').click();
  ok(env.g().getState().overlay === 'help', 'rules overlay open from table menu');
  lis = env.$('how-list').children.map(li => li.innerHTML);
  ok(lis[3].includes('de <b>carroça</b> (pedra dupla) vale <b>2</b>.') && !lis[3].includes('{'), 'online rules show host bonus 2 over local off');
  ok(lis[4].includes('vale <b>3</b>') && lis[4].includes('vale <b>4</b>'), 'online rules show host bonus 3 and 4');
  ok(lis[5].includes('Deu empate, a próxima rodada vale 1 a mais.'), 'online rules show host carry text when on');
  ok(lis[6].includes('<b>10 pontos</b>'), 'online rules show host target 10 over local 6');
  env.$('tm-back').click();
  leaveToTitle(env);
  hA.close();
  await sleep(30);

  // Flip local settings to bonus/carry on, target 6; host B deals bonus/carry off, target 3.
  env.$('btn-setup').click();
  const boxes2 = env.$('setup-toggles').children.map(l => l.children[0]);
  boxes2[0].checked = true; boxes2[0].dispatch('change');
  boxes2[1].checked = true; boxes2[1].dispatch('change');
  env.$('setup-back').click();

  const hB = await standaloneHost({ target: 3, bonus: false, carry: false, level: 'boteco' });
  env.$('btn-join').click(); env.$('join-input').value = hB.code; env.$('join-name').value = 'Bia'; env.$('join-go').click();
  await until(() => env.g().getRoom().status === 'lobby', 'guest in lobby for rules B');
  hB.host.deal();
  await until(() => env.g().getState().screen === 'table' && env.g().getState().view?.rules.target === 3, 'guest at online table B');
  env.$('btn-menu').click(); env.$('tm-how').click();
  lis = env.$('how-list').children.map(li => li.innerHTML);
  ok(lis[3].includes('de <b>carroça</b> (pedra dupla) vale <b>1</b>.') && !lis[3].includes('{'), 'online rules show host bonus off over local on');
  ok(lis[4].includes('vale <b>1</b>') && !lis[4].includes('<b>3</b>'), 'online rules show host laelo 1');
  ok(lis[5].includes('ninguém marca') && !lis[5].includes('a mais'), 'online rules show host carry off over local on');
  ok(lis[6].includes('<b>3 pontos</b>'), 'online rules show host target 3 over local 6');
  env.$('tm-back').click();
  leaveToTitle(env);
  hB.close();
  await sleep(30);
}

// Fresh title Join with no saved room stays blank.
{
  const env = await loadClient({ name: 'Bia' });
  env.$('btn-join').click();
  ok(env.$('join-input').value === '', 'Join a table with no saved room starts blank');
}
// ---------- 4) Invitations carry the deep link and still parse by pasted code ----------
{
  let appText = '';
  globalThis.BotecoHost = { share(s) { appText = s; } };
  const env = await loadClient({ lang: 'pt' });
  delete globalThis.BotecoHost;
  let copied = '';
  env.nav.clipboard = { writeText: async s => { copied = s; } };
  env.$('btn-lobby').click();
  await until(() => env.g().getRoom().kind === 'host' && env.g().getRoom().code, 'host lobby open for invite');
  const code = env.g().getRoom().code;
  ok(env.$('invite-share').hidden === false, 'share button shown when app bridge can share');

  env.$('invite-copy').click();
  await sleep(20);
  ok(copied.includes('botecodomino://join?room=' + code) && parseRoomCode(copied).code === code, 'copied invitation carries the deep link and parses');
  env.$('invite-share').click();
  await sleep(10);
  ok(appText === copied, 'Android share bridge sends the same invitation with the link');
  env.$('lobby-leave').click();

  const env2 = await loadClient({ lang: 'en' });
  let sharedText = '';
  env2.nav.share = async p => { sharedText = p.text; };
  env2.$('btn-lobby').click();
  await until(() => env2.g().getRoom().kind === 'host' && env2.g().getRoom().code, 'host lobby open for navigator.share');
  ok(env2.$('invite-share').hidden === false, 'share button shown when browser navigator.share exists');
  env2.$('invite-share').click();
  await sleep(20);
  ok(sharedText.includes('botecodomino://join?room=' + env2.g().getRoom().code) && parseRoomCode(sharedText).code === env2.g().getRoom().code, 'browser share sends the link too');
  env2.$('lobby-leave').click();

  // Pasting a full English invitation (prose plus link) into Join extracts the code and joins.
  const h = await standaloneHost({});
  const other = await loadClient({ lang: 'en' });
  const enInvite = TABLES.en.invite.replace('{code}', h.code) + '\nbotecodomino://join?room=' + h.code;
  other.$('btn-join').click();
  other.$('join-input').value = enInvite;
  other.$('join-name').value = 'Bia';
  other.$('join-go').click();
  await until(() => other.g().getRoom().status === 'lobby', 'joining from a pasted full invitation with link works');
  ok(other.g().getRoom().code === h.code, 'pasted invitation joined the right room');
  other.$('lobby-leave').click();
  h.close();
  await sleep(30);
}

// ---------- 5) Connection-drop notices offer the right retry (or none) ----------
const connTo = (code, peerIdPrefix) => [...FakePeer.peers.values()]
  .find(p => p.id.startsWith(peerIdPrefix) && p.conns.some(c => c.remoteId === 'boteco-domino-v1-' + code))
  ?.conns.find(c => c.remoteId === 'boteco-domino-v1-' + code);

{
  // Drop while still joining ('lost'): notice says try again and Retry reconnects by itself, keeping the seat secret.
  const h = await standaloneHost({ target: 6 });
  const ext = await externalGuest(h.code, 'Bia');
  await until(() => ext.g.status === 'lobby', 'external Bia seated first');
  const secret = ext.g.secret;
  const env = await loadClient({ savedRoom: { code: h.code, secret } });
  const peerId = 'boteco-domino-v1-' + h.code;
  const origSend = FakeConnection.prototype.send;
  let dropOnce = true;
  FakeConnection.prototype.send = function (data) {
    if (dropOnce && this.remoteId === peerId && typeof data === 'string' && data.includes('"hello"')) {
      dropOnce = false;
      origSend.call(this, data);
      this.close();
      return;
    }
    return origSend.call(this, data);
  };
  try {
    env.$('btn-join').click();
    ok(env.$('join-input').value === h.code, 'join code prefilled for lost test');
    env.$('join-go').click();
    await until(() => env.g().getState().screen === 'notice', 'drop before sitting down lands on notice');
  } finally { FakeConnection.prototype.send = origSend; }
  ok(env.$('notice-text').textContent === t('notice.lost.d') && !env.$('notice-retry').hidden, 'lost connection notice shows its text and Retry');
  ok(env.$('notice-text').textContent.includes('Tente de novo'), 'PT lost notice tells the player to try again');
  env.$('notice-retry').click();
  ok(env.$('join-input').value === h.code, 'Retry restored the room code on Join');
  await until(() => env.g().getRoom().kind === 'guest' && env.g().getRoom().status === 'lobby' && env.g().getState().screen === 'lobby', 'Retry reconnected without another tap');
  ok(JSON.parse(env.localStorage.getItem('boteco-domino.room'))?.secret === secret, 'reconnected retry reused the saved seat secret');
  env.$('lobby-leave').click();
  ext.g.leave(); ext.ch.close(); h.close();
  await sleep(40);
}

{
  // Host leaves while guest is in the lobby ('host-left', online): Retry prefills code/name and does not auto-join.
  const h = await standaloneHost({ target: 6 });
  const env = await loadClient({ lang: 'en' });
  env.$('btn-join').click(); env.$('join-input').value = h.code; env.$('join-name').value = 'Bia'; env.$('join-go').click();
  await until(() => env.g().getRoom().status === 'lobby', 'guest in lobby before host leaves');
  connTo(h.code, 'anon-').emit('data', JSON.stringify({ v: PROTOCOL, t: 'closed' }));
  h.close();
  await until(() => env.g().getState().screen === 'notice', 'host leaving lands on notice');
  ok(env.$('notice-text').textContent === TABLES.en['notice.left.d'] && !env.$('notice-retry').hidden, 'host-left notice offers Retry');
  ok(JSON.parse(env.localStorage.getItem('boteco-domino.room')) === null, 'real host close clears the saved room entry');
  env.$('notice-retry').click();
  ok(env.g().getState().screen === 'join' && env.$('join-input').value === h.code && env.$('join-name').value === 'Bia', 'host-left Retry opens Join with code and name');
  await sleep(80);
  ok(env.g().getState().screen === 'join' && env.g().getRoom().kind === 'solo', 'host-left Retry does not auto-join');

  // Offline drop: same code prefill, no auto-join; back online the prefill is still there to tap Join.
  env.$('join-back').click();
  const h2 = await standaloneHost({ target: 6 });
  env.$('btn-join').click(); env.$('join-input').value = h2.code; env.$('join-name').value = 'Bia'; env.$('join-go').click();
  await until(() => env.g().getRoom().status === 'lobby', 'guest in lobby before going offline');
  env.nav.onLine = false;
  const conn = connTo(h2.code, 'anon-');
  ok(conn, 'found guest connection for offline drop');
  conn.close();
  await until(() => env.g().getState().screen === 'notice', 'offline drop lands on notice');
  ok(env.$('notice-text').textContent === TABLES.en['notice.offline.d'] && !env.$('notice-retry').hidden, 'offline notice offers Retry');
  env.$('notice-retry').click();
  ok(env.g().getState().screen === 'join' && env.$('join-input').value === h2.code, 'offline Retry opens Join with code filled in');
  await sleep(80);
  ok(env.g().getState().screen === 'join' && env.g().getRoom().kind === 'solo', 'offline Retry does not auto-join while offline');
  env.nav.onLine = true;
  env.$('join-back').click();
  h2.close();

  // 'replaced' (seat taken on another screen) and 'version'/'full' refusals: no misleading Retry.
  for (const reason of ['replaced', 'version', 'full']) {
    const hx = await standaloneHost({ target: 6 });
    const e2 = await loadClient({ lang: 'en' });
    e2.$('btn-join').click(); e2.$('join-input').value = hx.code; e2.$('join-name').value = 'Bia'; e2.$('join-go').click();
    await until(() => e2.g().getRoom().status === 'lobby', 'guest in lobby before refuse ' + reason);
    const c2 = connTo(hx.code, 'anon-');
    ok(c2, 'found guest connection for refuse ' + reason);
    c2.emit('data', JSON.stringify({ v: PROTOCOL, t: 'refuse', reason }));
    await until(() => e2.g().getState().screen === 'notice', reason + ' refusal lands on notice');
    ok(e2.$('notice-title').textContent === TABLES.en['notice.' + reason] && e2.$('notice-retry').hidden, reason + ' notice has no Retry button');
    e2.$('notice-ok').click();
    hx.close();
    await sleep(20);
  }
}

// ---------- 6) Result plurals and tile-count aria labels ----------
function findRoundOneFinish() {
  for (let seed = 1; seed < 400; seed++) {
    const c = { tick: 0, now: 0, random: mulberry(seed) };
    let s = L.setup(c, ['you'], { rules: { target: 3, bonus: true, carry: false, level: 'friendly' } });
    for (let step = 0; step < 3000 && s.phase !== 'over'; step++) {
      c.tick = s.tick + 1; c.now = c.tick * 100;
      if (s.phase === 'handover') { s = L.applyAction(s, 'you', { type: 'continue' }, c); continue; }
      if (s.phase !== 'playing') { s = L.applyAction(s, null, { type: 'tick' }, c); continue; }
      if (s.turn === 0 && !s.passAt) {
        for (const tile of s.seats[0].hand) {
          const e = s.ends;
          const sides = !e ? [1] : e[0] === e[1] ? [0] : [0, 1].filter(sd => L.has(tile, e[sd]));
          if (sides.length !== 1) continue;
          const a = { type: 'play', tile, side: sides[0] };
          if (!L.validateAction(s, 'you', a, { tick: s.tick + 1, now: (s.tick + 1) * 100 })) continue;
          const ns = L.applyAction(JSON.parse(JSON.stringify(s)), 'you', a, { tick: s.tick + 1, now: (s.tick + 1) * 100, random: c.random });
          if (ns.phase === 'over' && ns.round === 1) return { state: s, tile, side: sides[0] };
        }
        const adv = L.viewFor(s, 'you', c).advice;
        if (adv) { s = L.applyAction(s, 'you', { type: 'play', tile: adv.tile, side: adv.side }, c); continue; }
      }
      s = L.applyAction(s, null, { type: 'tick' }, c);
    }
  }
  return null;
}
const roundOne = findRoundOneFinish();
ok(roundOne, 'found a round-1 match finish to test result plurals');
if (roundOne) {
  for (const [lang, tallyBefore, head, needle, bad] of [
    ['pt', { moves: 0, same: 0, outs: 0 }, 'Rodadas: 1.', ' de 1 jogada.', '1 jogadas'],
    ['en', { moves: 0, same: 0, outs: 0 }, 'Rounds: 1.', ' of 1 turn.', '1 turns'],
    ['pt', { moves: 3, same: 2, outs: 0 }, 'Rodadas: 1.', ' jogadas.', '1 jogadas'],
  ]) {
    const env = await loadClient({ lang, savedTable: { v: 1, state: roundOne.state, tally: tallyBefore } });
    env.$('resume').click();
    await until(() => env.g().getState().screen === 'table', 'resumed near-finish table');
    const btn = env.$('hand').children.find(b => Number(b.dataset.t) === roundOne.tile);
    ok(btn, 'winning tile button is in hand');
    btn.click();
    await until(() => env.g().getState().view?.phase === 'over', 'match over on round 1');
    env.$('btn-continue').click();
    await until(() => env.g().getState().screen === 'result', 'result screen shown');
    const detail = env.$('res-detail').textContent;
    ok(detail.startsWith(head) && detail.includes(needle) && !detail.includes(bad) && !detail.includes('{'), 'result detail has clean plurals: ' + detail);
    env.$('res-title-btn').click();
  }
}

{
  for (const [lang, one, two] of [['pt', '1 pedra', '2 pedras'], ['en', '1 tile', '2 tiles']]) {
    setLang(lang);
    const root = new Element('div'), plates = new SeatPlates(root);
    const view = {
      you: 0, turn: 0, phase: 'playing',
      seats: [
        { id: 'you', name: 'Bia', kind: 'human', connected: true, count: 5, voids: [] },
        { id: 'p2', name: 'Caio', kind: 'human', connected: true, count: 1, voids: [] },
        { id: 'p3', name: 'Duda', kind: 'bot', connected: true, count: 2, voids: [] },
        { id: 'p4', name: 'Eva', kind: 'bot', connected: true, count: 0, voids: [] },
      ],
    };
    plates.update(view);
    const backs = root.children.map(el => el.querySelector('.backs'));
    ok(backs[0].getAttribute('aria-label') === null && backs[3].getAttribute('aria-label') === null, lang + ': empty backs carry no tile-count label');
    ok(backs[1].getAttribute('aria-label') === one && backs[2].getAttribute('aria-label') === two, lang + ': 1 vs 2 tile aria labels agree in number');
    view.seats[1].count = 2;
    plates.update(view);
    ok(backs[1].getAttribute('aria-label') === two, lang + ': label updates when count changes to 2');
  }
  setLang('pt');
}

// ---------- 7) No pinch zoom and coarse touch hit areas ----------
{
  const env = await loadClient({});
  ok(env.dispatchWindow('gesturestart'), 'gesturestart is cancelled so pinch cannot zoom');
  ok(env.dispatchWindow('gesturechange'), 'gesturechange is cancelled');
  ok(env.dispatchWindow('touchmove', { touches: [{}, {}] }), 'two-finger touchmove is cancelled');
  ok(!env.dispatchWindow('touchmove', { touches: [{}] }), 'one-finger touchmove is not cancelled (sliders and lists still move)');

  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../style.css', import.meta.url), 'utf8');
  const mcss = readFileSync(new URL('../music.css', import.meta.url), 'utf8');
  ok(html.includes('maximum-scale=1') && html.includes('user-scalable=no'), 'viewport meta disallows pinch zoom');
  const bodyRule = css.match(/html, body \{([^}]*)\}/)?.[1] || '';
  ok(bodyRule.includes('touch-action: pan-x pan-y') && !bodyRule.includes('manipulation'), 'html/body touch-action excludes pinch-zoom');
  const coarseRules = [...css.matchAll(/@media \(pointer: coarse\) \{([\s\S]*?)\n\}/g)].map(m => m[1]).join('\n');
  ok(coarseRules.includes('#btn-lang::after, #btn-how::after { inset: -10px -6px; }'), 'coarse title language/help buttons get wider/taller ::after hit insets');
  ok(coarseRules.includes('button.stake::after { inset: -7px -3px; }'), 'coarse stake chips get taller ::after hit insets');
  const coarseMusic = mcss.slice(mcss.indexOf('@media (pointer: coarse)'));
  ok(coarseMusic.includes('.mp-item { min-height: 44px; align-items: center; }') && coarseMusic.includes('.mp-item::after { inset: 0; }') && coarseMusic.includes('.mp-row + .mp-row { margin-top: 8px; }'), 'coarse playlist rows are 44px tall, 8px apart, with non-overlapping hit boxes');
}

// ---------- 8) Native room probes, joining state, and iOS background/keyboard guards ----------
{
  const swift = readFileSync(new URL('../ios/App/Sources/GameViewController.swift', import.meta.url), 'utf8');
  const javaSrc = readFileSync(new URL('../android/app/src/main/java/io/github/veigapunk/botecodomino/MainActivity.java', import.meta.url), 'utf8');
  const joinStrings = src => [...src.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map(m => JSON.parse('"' + m[1] + '"')).join('');
  const iosProbeJs = joinStrings(swift.match(/private static let roomProbe = [^\n]+\n[^\n]+/)?.[0] || '');
  const androidProbeJs = joinStrings(javaSrc.match(/String ROOM_PROBE = [^\n]+\n[^\n]+/)?.[0] || '');
  ok(iosProbeJs.includes('getRoom()') && androidProbeJs.includes('getRoom()'), 'extracted iOS and Android room probes');
  const runProbe = (js, env) => new Function('window', 'return ' + js)({ __omGame: env.g() });
  const androidRoomRe = /^(host|guest) [A-Z2-9]{0,6}$/;

  // Source guards for the Swift side (Swift cannot run here): keyboard dock check, probe error guard, 90 s settle.
  ok(swift.includes('if view.bounds.maxY - frame.maxY < 60'), 'iOS keyboard inset ignores keyboards not docked near the bottom');
  ok(swift.includes('guard error == nil, let raw = result as? String else { return }'), 'iOS room probe ignores failed evaluateJavaScript calls');
  ok(swift.includes('parts[0] == "joining"') && swift.includes('settleInterval: TimeInterval = 90'), 'iOS accepts joining room state and keeps a 90 s settle window');
  ok(swift.includes('scroll.pinchGestureRecognizer?.isEnabled = false') && swift.includes('webView.scrollView.pinchGestureRecognizer?.isEnabled = false'), 'iOS web view keeps pinch zoom disabled');

  const h = await standaloneHost({ target: 6 });
  const env = await loadClient({ lang: 'en' });
  ok(runProbe(iosProbeJs, env) === '' && runProbe(androidProbeJs, env) === '', 'idle page probes empty on both platforms');

  // Delay signalling 'open' so the join is still awaiting when we inspect getRoom().
  class SlowOpenPeer extends FakePeer {
    emit(ev, ...args) {
      if (ev === 'open') { setTimeout(() => { if (!this.destroyed) super.emit(ev, ...args); }, 80); return; }
      super.emit(ev, ...args);
    }
  }
  globalThis.peerjs = { Peer: SlowOpenPeer };
  try {
    env.$('btn-join').click(); env.$('join-input').value = h.code; env.$('join-name').value = 'Bia'; env.$('join-go').click();
    const mid = env.g().getRoom();
    ok(mid.kind === 'solo' && mid.connecting === true && mid.code === h.code, 'getRoom reports connecting while kind stays solo');
    ok(runProbe(androidProbeJs, env) === '', 'Android probe sees no room while joining (ROOM_STATE unchanged)');
    ok(runProbe(iosProbeJs, env) === 'joining ' + h.code, 'iOS probe sees joining CODE while joining');
    await until(() => env.g().getRoom().status === 'lobby', 'join settles into lobby');
  } finally { globalThis.peerjs = { Peer: FakePeer }; }
  const after = env.g().getRoom();
  ok(!after.connecting && after.kind === 'guest' && !('connecting' in after), 'connecting cleared once join settles');
  ok(runProbe(iosProbeJs, env) === 'guest ' + h.code && androidRoomRe.test(runProbe(androidProbeJs, env)), 'settled guest probe matches both platforms');

  // Host room creation also stays compatible with Android's ROOM_STATE and iOS's joining state.
  env.$('lobby-leave').click();
  globalThis.peerjs = { Peer: SlowOpenPeer };
  try {
    env.$('btn-lobby').click();
    const midHost = env.g().getRoom();
    ok(midHost.connecting === true && (midHost.code === null || typeof midHost.code === 'string'), 'createLobby reports connecting while opening');
    ok(androidRoomRe.test(runProbe(androidProbeJs, env)), 'Android ROOM_STATE still matches host while creating');
    ok(runProbe(iosProbeJs, env).startsWith('joining '), 'iOS probe reports joining while creating');
    await until(() => !!env.g().getRoom().code, 'host room code arrived');
  } finally { globalThis.peerjs = { Peer: FakePeer }; }
  ok(runProbe(iosProbeJs, env) === 'host ' + env.g().getRoom().code, 'iOS probe reports host CODE once open');
  env.$('lobby-leave').click();
  h.close();
  await sleep(40);
}

setLang('pt');
console.log(`client: ${checks} checks passed`);
