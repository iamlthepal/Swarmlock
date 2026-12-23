// Procedural soundtrack: original music synthesized live with Web Audio.
// Tempo and layers follow the danger level: slow and sparse while calm,
// faster and fuller with every swarm.

const midiHz = (n) => 440 * Math.pow(2, (n - 69) / 12);

// D minor: i - VI - iv - V  (Dm, Bb, Gm, A), one chord per bar.
const CHORDS = [
  { root: 38, tones: [50, 53, 57] }, // Dm
  { root: 34, tones: [46, 50, 53] }, // Bb
  { root: 31, tones: [43, 46, 50] }, // Gm
  { root: 33, tones: [45, 49, 52] }, // A (major V for tension)
];

export class Music {
  constructor() {
    this.ctx = null;
    this.out = null;
    this.bpm = 80;
    this.targetBpm = 80;
    this.intensity = 0;        // 0 calm .. 3 frantic
    this.tension = 0;          // countdown about to end
    this.step = 0;             // 16th-note counter
    this.nextTime = 0;
    this.timer = null;
    this.playing = false;
    this.volume = Number(localStorage.getItem('zc-music-vol') ?? 0.5);
    this.base = this.volume;   // the settings slider scales this
    this.muted = localStorage.getItem('zc-music-muted') === '1';
  }

  attach(ctx) {
    if (this.ctx) return;
    this.ctx = ctx;
    this.out = ctx.createGain();
    this.out.gain.value = this.muted ? 0 : this.volume * 0.5;
    // Gentle compression keeps the mix even under the sound effects.
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.ratio.value = 3;
    this.out.connect(comp).connect(ctx.destination);
    this.noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }

  start() {
    if (!this.ctx || this.playing) return;
    this.playing = true;
    this.step = 0;
    this.bpm = this.targetBpm = 78;
    this.nextTime = this.ctx.currentTime + 0.1;
    this.timer = setInterval(() => this.schedule(), 25);
  }

  stop() {
    this.playing = false;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  setLevel(v) {
    this.volume = v * this.base;
    if (this.out && !this.muted) this.out.gain.setTargetAtTime(this.volume * 0.5, this.ctx.currentTime, 0.1);
  }

  toggleMute() {
    this.muted = !this.muted;
    localStorage.setItem('zc-music-muted', this.muted ? '1' : '0');
    if (this.out) this.out.gain.setTargetAtTime(this.muted ? 0 : this.volume * 0.5, this.ctx.currentTime, 0.1);
    return this.muted;
  }

  // Called with each game snapshot.
  update(snap) {
    if (!snap || !snap.wave) return;
    const w = snap.wave;
    const cleared = w.s === 'swarm' ? w.i - 1 : w.i;   // swarms survived on this level
    const lv = snap.lv || 1;
    let bpm, intensity;
    if (snap.st === 'intermission') {
      bpm = 76; intensity = 0;
    } else if (w.s === 'swarm') {
      bpm = 104 + w.i * 10 + (lv - 1) * 3;
      intensity = Math.min(3, 1 + Math.floor(w.i / 2));
    } else {
      bpm = 78 + cleared * 6 + (lv - 1) * 3;
      intensity = 0;
    }
    if (snap.gate) { bpm += 14; intensity = 3; }
    this.tension = w.s === 'calm' && w.t < 6 && snap.st === 'playing' ? 1 : 0;
    if (this.tension) bpm += 8;
    this.targetBpm = Math.min(172, bpm);
    this.intensity = intensity;
  }

  schedule() {
    const ctx = this.ctx;
    // Ease toward the target tempo so speed-ups feel like the music is building.
    this.bpm += (this.targetBpm - this.bpm) * 0.015;
    const sixteenth = 60 / this.bpm / 4;
    while (this.nextTime < ctx.currentTime + 0.12) {
      this.playStep(this.step, this.nextTime, sixteenth);
      this.nextTime += sixteenth;
      this.step = (this.step + 1) % 64;
    }
  }

  playStep(step, t, dur) {
    const s = step % 16;
    const chord = CHORDS[Math.floor(step / 16) % 4];
    const I = this.intensity;

    // Pad: a dark sustained chord at the start of each bar (always on).
    if (s === 0) this.pad(chord, t, dur * 16);

    // Bass: sparse heartbeat when calm, driving 8ths/syncopation in swarms.
    const bassHits = I === 0 ? [0, 10] : I === 1 ? [0, 3, 8, 11] : [0, 2, 3, 6, 8, 10, 11, 14];
    if (bassHits.includes(s)) this.bass(chord.root, t, dur * (I === 0 ? 4 : 1.6), I === 0 ? 0.32 : 0.42);

    // Drums.
    if (I === 0) {
      if (s === 0 || s === 3) this.kick(t, s === 0 ? 0.55 : 0.32); // slow heartbeat
    } else {
      if (s % 4 === 0) this.kick(t, 0.75);
      if (s === 4 || s === 12) this.snare(t, 0.32);
      if (I >= 2 && (s === 7 || s === 15)) this.snare(t, 0.12);
    }
    if (I >= 1 && s % 2 === 0) this.hat(t, s % 4 === 2 ? 0.1 : 0.05);
    if (I >= 3 && s % 2 === 1) this.hat(t, 0.04);
    if (this.tension && s % 2 === 0) this.hat(t, 0.09);   // ticking clock before a swarm

    // Arpeggio: creeping single notes when calm, fast 16ths in swarms.
    const tones = chord.tones;
    if (I === 0) {
      if (s === 6 || s === 14) this.lead(tones[(step >> 3) % 3] + 12, t, dur * 3, 0.05);
    } else {
      const order = [0, 1, 2, 1, 0, 2, 1, 2];
      const n = tones[order[s % 8]] + 12 + (I >= 3 && s >= 8 ? 12 : 0);
      this.lead(n, t, dur * 0.9, I >= 2 ? 0.07 : 0.055);
    }

    // Swarm stinger: a dissonant swell on the first beat of every other bar.
    if (I >= 2 && s === 0 && Math.floor(step / 16) % 2 === 0) this.swell(chord.root + 25, t, dur * 8);
  }

  // ---- instruments ----
  env(g, t, a, peak, d) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  }

  pad(chord, t, len) {
    const ctx = this.ctx;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 500 + this.intensity * 250;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.06, t + len * 0.3);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len * 1.05);
    f.connect(g).connect(this.out);
    for (const n of chord.tones) {
      for (const det of [-7, 7]) {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = midiHz(n - 12);
        o.detune.value = det;
        o.connect(f);
        o.start(t); o.stop(t + len * 1.1);
      }
    }
  }

  bass(n, t, len, vol) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.value = midiHz(n);
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.Q.value = 6;
    f.frequency.setValueAtTime(900, t);
    f.frequency.exponentialRampToValueAtTime(140, t + len);
    const g = ctx.createGain();
    this.env(g, t, 0.005, vol, len);
    o.connect(f).connect(g).connect(this.out);
    o.start(t); o.stop(t + len + 0.05);
  }

  lead(n, t, len, vol) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = 'square';
    o.frequency.value = midiHz(n);
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 1800;
    const g = ctx.createGain();
    this.env(g, t, 0.005, vol, len);
    o.connect(f).connect(g).connect(this.out);
    o.start(t); o.stop(t + len + 0.05);
  }

  swell(n, t, len) {
    const ctx = this.ctx;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.035, t + len * 0.8);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    g.connect(this.out);
    for (const k of [0, 1]) {               // minor second: unsettling
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = midiHz(n + k);
      o.connect(g);
      o.start(t); o.stop(t + len + 0.05);
    }
  }

  kick(t, vol) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(140, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
    const g = ctx.createGain();
    this.env(g, t, 0.002, vol, 0.25);
    o.connect(g).connect(this.out);
    o.start(t); o.stop(t + 0.3);
  }

  noiseHit(t, vol, type, freq, len) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    const g = ctx.createGain();
    this.env(g, t, 0.001, vol, len);
    src.connect(f).connect(g).connect(this.out);
    src.start(t, Math.random() * 0.5);
    src.stop(t + len + 0.02);
  }

  snare(t, vol) { this.noiseHit(t, vol, 'bandpass', 1800, 0.14); }
  hat(t, vol) { this.noiseHit(t, vol, 'highpass', 7500, 0.04); }
}
