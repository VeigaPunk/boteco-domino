// Table sounds, all synthesized with Web Audio: tiles on a wooden table, knuckles, a glass and a tamborim. Every call
// is safe before the first touch, without an AudioContext, or while muted.
const GAP = { tick: 0.2, play: 0.03, pick: 0.03, click: 0.03 };
export function createAudio() {
  let ac = null, out = null, noise = null, muted = false;
  const last = {};
  function unlock() {
    try {
      if (!ac) {
        ac = new (globalThis.AudioContext || globalThis.webkitAudioContext)();
        const comp = ac.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4;
        out = ac.createGain(); out.gain.value = 0.5; out.connect(comp); comp.connect(ac.destination);
        noise = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
        const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      }
      if (ac.state === 'suspended') ac.resume().catch(() => {});
    } catch { ac = null; }
  }
  let bus = null;
  const env = (t, peak, attack, dur) => { const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(peak, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); g.connect(bus); return g; };
  function hiss(t, freq, q, peak, dur, type = 'bandpass', to = 0, attack = 0.002) {
    const s = ac.createBufferSource(), f = ac.createBiquadFilter(); s.buffer = noise;
    f.type = type; f.Q.value = q; f.frequency.setValueAtTime(freq, t); if (to) f.frequency.exponentialRampToValueAtTime(to, t + dur);
    s.connect(f); f.connect(env(t, peak, attack, dur)); s.start(t, Math.random() * 0.5, dur + 0.05);
  }
  function tone(t, freq, peak, dur, type = 'sine', to = 0, attack = 0.004) {
    const o = ac.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t); if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
    o.connect(env(t, peak, attack, dur)); o.start(t); o.stop(t + dur + 0.05);
  }
  const pluck = (t, f, p = 0.22, d = 0.5) => { tone(t, f, p, d, 'triangle'); tone(t, f * 2, p * 0.35, d * 0.5); };
  const wob = () => 0.93 + Math.random() * 0.14;
  const tamborim = (t, p) => { tone(t, 760, p, 0.07, 'triangle', 620, 0.001); hiss(t, 3200, 1.2, p * 0.7, 0.045); };
  // One tile touching something hard: the crack of its edge and the tile's own short ring.
  const tap = (t, k, w = wob()) => {
    hiss(t, 4300 * w, 0.8, 0.55 * k, 0.022, 'highpass');
    tone(t, 2150 * w, 0.32 * k, 0.036, 'triangle', 1750 * w, 0.001); tone(t, 1280 * w, 0.22 * k, 0.05, 'sine', 0, 0.001);
  };
  // A tile put down with a will: the tap, the table top answering below, and the tile settling flat a moment later.
  // k is how hard.
  const clack = (t, k = 1) => {
    const w = wob();
    tap(t, k, w);
    tone(t, 185 * wob(), 0.3 * k, 0.1, 'sine', 100, 0.001); hiss(t, 520, 1.1, 0.3 * k, 0.06);
    tap(t + 0.042 + Math.random() * 0.03, 0.3 * k, w * 0.9);
  };
  // Knuckles on the table: no crack, only wood.
  const knock = (t, p) => { tone(t, 320 * wob(), p, 0.08, 'sine', 190, 0.002); tone(t, 650 * wob(), p * 0.45, 0.045, 'triangle', 470, 0.002); hiss(t, 1100, 1.4, p * 0.5, 0.03); };
  // Each takes the start time and, where it matters, n: what the moment is worth (1 to 4).
  const SFX = {
    click: t => { hiss(t, 2400, 1.5, 0.16, 0.03); tone(t, 420, 0.1, 0.04, 'triangle', 300); },
    // A tile lifted off the rack.
    pick: t => tap(t, 0.32),
    play: t => clack(t, 0.85 + Math.random() * 0.3),
    // The tiles stirred face down before a round: they slide over the wood and click against each other.
    shuffle: t => {
      hiss(t, 620, 0.7, 0.11, 0.95, 'bandpass', 480, 0.18);
      for (let i = 0; i < 20; i++) tap(t + 0.03 + Math.random() * 0.82, 0.18 + Math.random() * 0.3, 0.75 + Math.random() * 0.5);
    },
    // Passing is a knock on the table, twice.
    pass: t => { knock(t, 0.42); knock(t + 0.13, 0.33); },
    turn: t => { pluck(t, 587); pluck(t + 0.09, 784); },
    bad: t => { tone(t, 200, 0.22, 0.14, 'triangle', 150); },
    // The line is closed: a flat hand on the table.
    block: t => { tone(t, 128, 0.5, 0.26, 'sine', 56, 0.003); tone(t, 300, 0.3, 0.14, 'triangle', 170, 0.003); hiss(t, 250, 0.8, 0.34, 0.14, 'lowpass'); hiss(t, 620, 0.9, 0.22, 0.08); },
    // A batida is slammed: the hardest clack, the whole table booming, and everything on it jumping.
    slam: (t, n = 1) => {
      clack(t, 1.25 + 0.12 * n);
      tone(t, 96, 0.55, 0.3 + 0.05 * n, 'sine', 48, 0.002); hiss(t, 180, 0.7, 0.3, 0.16, 'lowpass');
      for (let i = 0; i < 2 + 2 * n; i++) tap(t + 0.05 + Math.random() * (0.1 + 0.05 * n), 0.1 + Math.random() * 0.12, 0.8 + Math.random() * 0.5);
      if (n > 1) { tone(t + 0.03, 2350, 0.03 * n, 0.5, 'sine'); tone(t + 0.03, 3710, 0.016 * n, 0.3, 'sine'); }
    },
    // The winning pair's flourish, longer the more the batida is worth.
    out: (t, n = 1) => {
      const run = [392, 523, 659, 784, 1047, 1319].slice(n > 2 ? 0 : 1, n > 3 ? 6 : n > 1 ? 5 : 4), step = 0.075, end = t + run.length * step;
      run.forEach((f, i) => pluck(t + i * step, f, 0.2));
      if (n < 2) return;
      pluck(end, run[run.length - 1], 0.17, 0.8); pluck(end, run[run.length - 3], 0.12, 0.8);
      for (let i = 0; i < n; i++) tamborim(end + 0.03 + i * 0.09, 0.2);
    },
    tick: t => tone(t, 1150, 0.11, 0.035, 'square'),
    timeout: t => { tone(t, 330, 0.2, 0.25, 'triangle', 220); tone(t + 0.2, 220, 0.2, 0.4, 'triangle', 150); },
    win: t => { [392, 523, 659, 784, 1047].forEach((f, i) => pluck(t + i * 0.11, f, 0.24, 0.8)); for (let i = 0; i < 9; i++) tamborim(t + 0.55 + [0, 0.12, 0.3, 0.42, 0.6, 0.72, 0.84, 1.02, 1.14][i], 0.2); },
    lose: t => [440, 392, 349, 294].forEach((f, i) => pluck(t + i * 0.17, f, 0.2, 0.7)),
    glass: t => { tone(t, 2350, 0.12, 0.6, 'sine'); tone(t, 3710, 0.07, 0.4, 'sine'); },
  };
  return {
    unlock,
    setMuted(m) { muted = !!m; }, isMuted: () => muted,
    // pan: -1 (left of the table) to 1 (right). n: what the moment is worth, for the sounds that grow with it.
    // delay: seconds from now, for a sound that belongs to the end of a movement.
    sfx(name, pan = 0, n = 1, delay = 0) {
      if (!ac || muted || ac.state !== 'running' || !SFX[name]) return;
      const t = ac.currentTime;
      if (t - (last[name] ?? -9) < (GAP[name] ?? 0.08)) return;
      last[name] = t;
      try { bus = out; if (pan && ac.createStereoPanner) { bus = ac.createStereoPanner(); bus.pan.value = Math.max(-1, Math.min(1, pan)); bus.connect(out); } SFX[name](t + 0.004 + delay, n); } catch { /* no sound, no harm */ }
    },
    sleep() { ac?.suspend?.().catch(() => {}); }, wake() { ac?.resume?.().catch(() => {}); },
  };
}
