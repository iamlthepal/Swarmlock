// Zombie voices. The files in /zombies are made by the 3D game's own sound code (ZombieVoice.cs), not recorded.
const KINDS = { moan: 6, rasp: 4, brute: 3, alert: 4, shriek: 3, snarl: 4, bite: 3, pain: 4, death: 5, gore: 4, bossgrowl: 3, bossroar: 4 };
const FAR = 1000, MAX = 12;   // px; voices at once
const rnd = (a, b) => a + Math.random() * (b - a);
export class Zombies {
  constructor() { this.clips = {}; this.all = new Map(); this.on = []; this.calm = 0; this.amb = 0; this.last = {}; }
  async attach(ctx, out) {
    this.ctx = ctx; this.out = out;
    await Promise.all(Object.entries(KINDS).flatMap(([k, n]) => Array.from({ length: n }, async (_, i) => {
      try { const r = await fetch(`zombies/${k}${i}.m4a`); if (r.ok) (this.clips[k] ||= []).push(await ctx.decodeAudioData(await r.arrayBuffer())); } catch { /* this one stays silent */ }
    })));
  }
  // x, y: where it is, seen from you; muffle: on another floor
  say(kind, id, x, y, vol, rank = 0, pitch = 1, muffle = 1) {
    const set = this.clips[kind], d = Math.hypot(x, y); if (!this.ctx || !set || !set.length || d > FAR) return false;
    const mine = id && this.on.find((v) => v.id === id);
    if (mine) { if (mine.rank > rank) return false; mine.src.stop(); this.on = this.on.filter((v) => v !== mine); }
    if (this.on.length >= MAX) { const weak = this.on.find((v) => v.rank < rank); if (!weak) return false; weak.src.stop(); this.on = this.on.filter((v) => v !== weak); }
    let n = Math.floor(Math.random() * set.length); if (n === this.last[kind] && set.length > 1) n = (n + 1) % set.length; this.last[kind] = n;
    const c = this.ctx, src = c.createBufferSource(), low = c.createBiquadFilter(), g = c.createGain(), pan = c.createStereoPanner(), v = { id, rank, src };
    src.buffer = set[n]; src.playbackRate.value = pitch * rnd(0.93, 1.07); low.type = 'lowpass'; low.frequency.value = 11000 - 9900 * Math.sqrt(d / FAR);
    g.gain.value = vol * (1 - d / FAR) ** 2 * muffle; pan.pan.value = Math.max(-0.8, Math.min(0.8, x / 500));
    src.connect(low).connect(g).connect(pan).connect(this.out); src.onended = () => { this.on = this.on.filter((q) => q !== v); }; src.start(); this.on.push(v); return true;
  }
  // list: the zombies in the latest snapshot; me: {x, y}; same(y): on your floor?
  tick(list, me, now, same) {
    if (!this.ctx) return; const seen = new Set();
    for (const z of list) {
      const id = z[0], ty = z[1], x = z[2] - me.x, y = z[3] - me.y, d = Math.hypot(x, y), mad = !!z[9], m = same(z[3]) ? 1 : 0.15; seen.add(id);
      let s = this.all.get(id); if (!s) this.all.set(id, s = { next: now + rnd(0.5, 7), mad: false, hurt: -9 });
      if (mad && !s.mad && now > this.calm && d < 750 && this.say(ty === 3 ? 'bossroar' : ty === 1 ? 'shriek' : ty === 2 ? 'brute' : 'alert', id, x, y, 0.6, 2, 1, m)) { this.calm = now + rnd(0.35, 0.9); s.next = now + rnd(2.5, 6); }
      s.mad = mad; if (now < s.next) continue;
      s.next = now + (ty === 1 ? rnd(1.8, 4.5) : rnd(3.5, 9)) * (mad ? 0.75 : 1.2); if (now < this.amb) continue;
      const close = mad && d < 120 && ty < 3;
      if (this.say(close ? 'snarl' : ['moan', 'rasp', 'brute', 'bossgrowl'][ty], id, x, y, close ? 0.65 : 0.5, close ? 1 : 0, 1, m)) this.amb = now + rnd(0.12, 0.5);
    }
    for (const id of this.all.keys()) if (!seen.has(id)) this.all.delete(id);
  }
  hit(id, ty, x, y, now) { const s = this.all.get(id); if (!s || ty === 3 || now - s.hurt < 0.9 || Math.random() > 0.4) return; s.hurt = now; this.say('pain', id, x, y, 0.5, 2, [1, 1.25, 0.72][ty]); }
  die(ty, head, x, y) { this.say('gore', 0, x, y, head ? 0.65 : 0.45, 2); if (ty === 3) this.say('bossroar', 0, x, y, 0.8, 4, 0.72); else if (!head) this.say('death', 0, x, y, 0.55, 2, [1, 1.22, 0.7][ty]); }
  bite(id, x, y) { this.say('bite', 0, x, y, 0.55, 3); this.say('snarl', id, x, y, 0.7, 3); }
}
