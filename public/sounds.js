// Gun sounds, built from scratch when the game loads. Real gunshots are layers: the
// mechanism, the sharp crack, the low blast, the echo, then the gun reloading itself.
// Every weapon gets its own mix of those, in a few slightly different takes.
const TAU = Math.PI * 2;

export function renderGun(name, sr, seed = 1) {
  let a = (seed * 7919 + name.length * 104729 + name.charCodeAt(0) * 31 + name.charCodeAt(1)) | 0;
  const rnd = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const vary = (v, k = 0.06) => v * (1 + (rnd() * 2 - 1) * k);
  const out = new Float32Array(Math.ceil(sr * (LEN[name] || 0.6)));

  // filtered noise with a fast attack and a natural fall-off. lp may slide down over time.
  const noise = (at, dur, gain, { lp = 20000, lpEnd = lp, hp = 0, curve = 5, attack = 0.0005 } = {}) => {
    const s0 = Math.floor(at * sr), n = Math.floor(dur * sr);
    let l1 = 0, l2 = 0, h = 0;
    for (let i = 0; i < n && s0 + i < out.length; i++) {
      const k = i / n, t = i / sr;
      const c = 1 - Math.exp(-TAU * Math.min(0.45, (lp * Math.pow(lpEnd / lp, k)) / sr));
      let v = rnd() * 2 - 1;
      l1 += (v - l1) * c; l2 += (l1 - l2) * c; v = l2;
      if (hp) { h += (v - h) * (1 - Math.exp((-TAU * hp) / sr)); v -= h; }
      out[s0 + i] += v * gain * Math.min(1, t / attack) * Math.exp(-curve * k) * (1 - k);
    }
  };
  // a tone that drops in pitch: the thump you feel
  const thump = (at, dur, gain, f0, f1, curve = 5, shape = Math.sin) => {
    const s0 = Math.floor(at * sr), n = Math.floor(dur * sr);
    let ph = 0;
    for (let i = 0; i < n && s0 + i < out.length; i++) {
      const k = i / n;
      ph += (TAU * (f1 + (f0 - f1) * Math.exp(-k * 6))) / sr;
      out[s0 + i] += shape(ph) * gain * Math.min(1, i / (sr * 0.001)) * Math.exp(-curve * k) * (1 - k);
    }
  };
  // metal on metal: a few ringing tones that don't line up
  const metal = (at, gain, f, dur = 0.05) => {
    const s0 = Math.floor(at * sr), n = Math.floor(dur * sr), fs = [1, 1.47, 2.09, 2.76, 3.9].map((m) => vary(f * m, 0.02));
    for (let i = 0; i < n && s0 + i < out.length; i++) {
      const e = Math.exp((-7 * i) / n);
      let v = (rnd() * 2 - 1) * 0.6 * Math.exp((-40 * i) / n);
      for (let j = 0; j < fs.length; j++) v += Math.sin((TAU * fs[j] * i) / sr) * (0.5 / (j + 1));
      out[s0 + i] += v * gain * e;
    }
  };
  // sound bouncing off walls and buildings
  const echo = (taps) => {
    const dry = out.slice();
    for (const [delay, gain, lp] of taps) {
      const d = Math.floor(vary(delay, 0.08) * sr), c = 1 - Math.exp((-TAU * lp) / sr);
      let l = 0;
      for (let i = 0; i + d < out.length; i++) { l += (dry[i] - l) * c; out[i + d] += l * gain; }
    }
  };
  // one shot of a firearm
  const shot = ({ crack, blast, low, f0, f1, tail, bright, dark = 300, len = 0.12 }) => {
    noise(0, 0.005, crack * 1.5, { hp: 2600, curve: 2 });
    noise(0, 0.045, crack * 1.5, { hp: 900, curve: 5 });
    noise(0, vary(len), blast * 0.8, { lp: bright * 1.6, lpEnd: bright * 0.3, hp: 350, curve: 5 });
    noise(0, vary(len), blast * 0.7, { lp: vary(bright), lpEnd: dark, curve: 5.5 });
    thump(0, vary(len * 1.5), low * 0.45, vary(f0), f1, 5);
    noise(0.012, tail, blast * 0.22, { lp: bright * 0.35, lpEnd: 180, curve: 4.5, attack: 0.01 });
  };

  switch (name) {
    case 'pistol':
      shot({ crack: 0.8, blast: 1.7, low: 0.75, f0: 210, f1: 75, tail: 0.32, bright: 5200, len: 0.09 });
      metal(0.052, 0.1, vary(2300)); metal(0.085, 0.08, vary(1800));
      echo([[0.07, 0.16, 1500], [0.13, 0.08, 900]]);
      break;
    case 'dualp':
      shot({ crack: 0.95, blast: 1.45, low: 0.55, f0: 250, f1: 95, tail: 0.22, bright: 6800, len: 0.07 });
      metal(0.04, 0.12, vary(2900));
      echo([[0.055, 0.14, 1900]]);
      break;
    case 'smg':
      shot({ crack: 0.65, blast: 1.3, low: 0.55, f0: 170, f1: 90, tail: 0.13, bright: 3800, len: 0.055 });
      metal(0.03, 0.17, vary(1500), 0.035);
      break;
    case 'dualsmg':
      shot({ crack: 0.8, blast: 1.05, low: 0.35, f0: 230, f1: 120, tail: 0.09, bright: 6200, len: 0.04 });
      metal(0.02, 0.14, vary(2500), 0.025);
      break;
    case 'shotgun':
      shot({ crack: 0.6, blast: 2.5, low: 1.35, f0: 125, f1: 42, tail: 0.6, bright: 3000, len: 0.22, dark: 160 });
      echo([[0.09, 0.22, 900], [0.19, 0.13, 600]]);
      // pump: back, then forward
      noise(0.36, 0.07, 0.3, { lp: 5200, hp: 900, curve: 2, attack: 0.012 }); metal(0.41, 0.2, vary(950), 0.06);
      noise(0.51, 0.06, 0.34, { lp: 6000, hp: 1100, curve: 2, attack: 0.01 }); metal(0.555, 0.26, vary(1250), 0.07);
      break;
    case 'rifle':
      noise(0, 0.006, 1.5, { hp: 4200, curve: 1.5 });
      shot({ crack: 1.35, blast: 2.0, low: 0.9, f0: 165, f1: 50, tail: 0.95, bright: 8000, len: 0.13, dark: 220 });
      echo([[0.12, 0.26, 1500], [0.27, 0.17, 850], [0.46, 0.1, 500]]);
      metal(0.24, 0.07, vary(1700), 0.05); metal(0.31, 0.08, vary(1300), 0.05);
      break;
    case 'magnum':
      metal(0, 0.12, 1100, 0.02);
      shot({ crack: 1.05, blast: 2.5, low: 1.5, f0: 145, f1: 36, tail: 0.8, bright: 4000, len: 0.2, dark: 130 });
      echo([[0.1, 0.24, 1000], [0.23, 0.15, 600], [0.4, 0.08, 400]]);
      break;
    case 'lmg':
      shot({ crack: 0.55, blast: 1.75, low: 1.15, f0: 125, f1: 55, tail: 0.24, bright: 2700, len: 0.09, dark: 200 });
      metal(0.035, 0.3, vary(800), 0.05); metal(0.062, 0.16, vary(3300), 0.03);   // bolt, then the belt links
      echo([[0.08, 0.14, 800]]);
      break;
    case 'minigun':
      shot({ crack: 0.45, blast: 1.35, low: 0.85, f0: 108, f1: 70, tail: 0.1, bright: 2100, len: 0.05, dark: 260 });
      // the electric motor spinning the barrels
      thump(0, 0.13, 0.3, vary(395, 0.015), 392, 1.2, (p) => (p % TAU) / Math.PI - 1);
      thump(0, 0.13, 0.2, 790, 788, 1.2);
      break;
    case 'crossbow': {
      // no blast at all: trigger, the string snapping forward, and the bolt leaving
      metal(0, 0.12, 1900, 0.018);
      noise(0.006, 0.05, 0.75, { lp: 1500, lpEnd: 350, curve: 5 });
      thump(0.006, 0.09, 0.7, 190, 95, 5);
      const n = Math.floor(sr / vary(148, 0.03)), line = new Float32Array(n);
      for (let i = 0; i < n; i++) line[i] = rnd() * 2 - 1;
      for (let i = Math.floor(0.008 * sr), j = 0, t = 0; i < out.length; i++, t++) {
        const nx = (j + 1) % n;
        out[i] += line[j] * 0.42 * Math.exp((-t / sr) * 13);
        line[j] = (line[j] + line[nx]) * 0.4965; j = nx;
      }
      noise(0.02, 0.2, 0.2, { lp: 4200, lpEnd: 900, hp: 700, curve: 3, attack: 0.03 });
      break;
    }
    case 'launcher':
      // a hollow tube: "thoomp"
      metal(0, 0.14, 700, 0.03);
      thump(0.004, 0.26, 1.6, 215, 72, 4.5);
      thump(0.004, 0.18, 0.5, 430, 150, 5);
      noise(0.002, 0.14, 0.9, { lp: 900, lpEnd: 200, curve: 5 });
      noise(0.05, 0.32, 0.2, { lp: 1400, lpEnd: 300, hp: 250, curve: 3, attack: 0.04 });
      metal(0.42, 0.16, 820, 0.07); metal(0.53, 0.2, 1080, 0.07);
      break;
    case 'tesla': {
      // buzzing arc made of many tiny sparks, over a mains hum
      const n = Math.floor(0.3 * sr), f = vary(118, 0.04);
      let ph = 0, spark = 0, h = 0;
      for (let i = 0; i < n; i++) {
        const k = i / n, e = Math.min(1, i / (sr * 0.002)) * Math.exp(-3.2 * k) * (1 - k);
        ph += (f * (1 + 0.25 * Math.sin(i * 0.004))) / sr;
        if (rnd() < 0.018) spark = 0.5 + rnd();
        spark *= 0.93;
        let v = (rnd() * 2 - 1) * spark; h += (v - h) * 0.22; v -= h;
        const saw = (ph % 1) * 2 - 1;
        out[i] += (v * 1.3 + (Math.abs(saw) > 0.72 ? saw : 0) * 0.55 + Math.sin(ph * TAU * 9.02) * 0.14) * e;
      }
      noise(0, 0.012, 1.1, { hp: 3500, curve: 3 });
      break;
    }
    case 'flamer':
      // overlapping breaths of burning fuel: a steady roar when held down
      noise(0, 0.34, 1.5, { lp: 620, lpEnd: 260, curve: 1.6, attack: 0.07 });
      noise(0, 0.3, 0.8, { lp: 2600, lpEnd: 1200, hp: 900, curve: 1.4, attack: 0.09 });
      thump(0, 0.3, 0.25, vary(58, 0.2), 46, 1.5);
      break;
  }
  // soft clipping, like a microphone close to a loud gun, then level the peak
  const drive = DRIVE[name] || 1.6;
  let peak = 0;
  for (let i = 0; i < out.length; i++) { out[i] = Math.tanh(out[i] * drive); peak = Math.max(peak, Math.abs(out[i])); }
  const fade = Math.floor(0.01 * sr);
  for (let i = 0; i < out.length; i++) out[i] *= (0.95 / (peak || 1)) * Math.min(1, (out.length - 1 - i) / fade);
  return out;
}

const LEN = { pistol: 0.45, dualp: 0.32, smg: 0.17, dualsmg: 0.12, shotgun: 0.85, rifle: 1.35, magnum: 1.15, lmg: 0.34, minigun: 0.15, crossbow: 0.42, launcher: 0.65, tesla: 0.32, flamer: 0.36 };
const DRIVE = { shotgun: 2.6, magnum: 2.4, rifle: 2, crossbow: 1.1, flamer: 1.1, tesla: 1.3, launcher: 1.4 };
const LOUD = { pistol: 0.42, dualp: 0.38, smg: 0.32, dualsmg: 0.26, shotgun: 0.7, rifle: 0.62, magnum: 0.7, lmg: 0.42, minigun: 0.3, crossbow: 0.34, launcher: 0.5, tesla: 0.34, flamer: 0.17 };
export const GUNS = Object.keys(LEN);

export class GunSounds {
  constructor() { this.takes = {}; }
  attach(ctx, out) {
    this.ctx = ctx; this.out = out;
    // made one at a time in the background so the menu never freezes
    const jobs = GUNS.flatMap((g) => [1, 2, 3, 4].map((n) => [g, n]));
    const next = () => {
      const j = jobs.shift();
      if (!j) return;
      const pcm = renderGun(j[0], ctx.sampleRate, j[1]);
      const b = ctx.createBuffer(1, pcm.length, ctx.sampleRate);
      b.copyToChannel(pcm, 0);
      (this.takes[j[0]] ||= []).push(b);
      setTimeout(next, 4);
    };
    next();
  }
  // dist 0..1 (1 = as far as you can hear), pan -1..1
  play(gun, dist, pan) {
    const t = this.takes[gun] || this.takes.pistol;
    if (!t || dist >= 1) return;
    const s = this.ctx.createBufferSource();
    let i = Math.floor(Math.random() * t.length);
    if (i === this.last && t.length > 1) i = (i + 1) % t.length;
    this.last = i;
    s.buffer = t[i];
    s.playbackRate.value = 0.97 + Math.random() * 0.06;
    // far shots lose their crack and leave only the boom
    const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 18000 * Math.pow(0.045, dist);
    const g = this.ctx.createGain(); g.gain.value = (LOUD[gun] || 0.4) * Math.pow(1 - dist, 1.4);
    const p = this.ctx.createStereoPanner(); p.pan.value = Math.max(-0.8, Math.min(0.8, pan));
    s.connect(f).connect(g).connect(p).connect(this.out);
    s.start();
  }
}
