// Team voice chat. The microphone is off until the player turns it on. Speech is
// compressed here, passed on by the game server to the rest of the lobby, and played
// straight away on their side. Nothing is recorded or stored.
//
// Packet: [codec][counter][sound]. The codec's top bit means "for my squad only": the server
// then passes it to nobody else. The server puts the speaker's id (2 bytes) in front.
const OPUS = 1, ULAW = 2, SQUAD = 0x80;
const RATE = 48000, BLOCK = 1920;            // 40 ms
const HANG = 450;                            // keep sending this long after you stop talking (ms)
const LEAD = 0.1, MAX_LAG = 0.5;             // seconds of cushion / most delay allowed to build up

// Small, simple fallback for browsers that can't make Opus: 16 kHz mu-law.
const toUlaw = (v) => {
  const s = Math.max(-1, Math.min(1, v)), m = Math.log(1 + 255 * Math.abs(s)) / Math.log(256);
  return Math.round(m * 127) | (s < 0 ? 128 : 0);
};
const fromUlaw = (b) => ((b & 128 ? -1 : 1) * (Math.pow(256, (b & 127) / 127) - 1)) / 255;

export class Voice {
  constructor(sendBytes) {
    this.sendBytes = sendBytes;
    this.on = false;              // microphone open
    this.busy = false;
    this.ptt = false; this.held = false;   // push to talk
    this.squad = false;           // who hears you: only your squad, or everyone
    this.volume = 1;
    this.muted = new Set();       // people this player chose not to hear
    this.peers = new Map();
    this.level = 0; this.floor = 0.004; this.lastLoud = -1e9; this.sending = false;
    this.count = 0; this.stamp = 0; this.recent = [];
    this.error = '';
  }

  attach(ctx) {
    if (this.ctx === ctx || !ctx) return;
    this.ctx = ctx;
    this.out = ctx.createGain(); this.out.gain.value = this.volume;
    // evens out quiet and loud speakers
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -26; comp.ratio.value = 4; comp.attack.value = 0.005; comp.release.value = 0.15;
    const boost = ctx.createGain(); boost.gain.value = 1.6;
    this.out.connect(comp).connect(boost).connect(ctx.destination);
  }

  setVolume(v) { this.volume = v; if (this.out) this.out.gain.value = v; }

  async start() {
    if (this.on || this.busy) return;
    this.busy = true; this.error = '';
    const turn = this.turn = (this.turn || 0) + 1;
    // left the lobby or switched off while the browser was still asking
    const live = () => { if (turn !== this.turn) throw new Error('cancelled'); };
    try {
      if (!this.ctx) throw new Error('Click anywhere in the game first, then try again.');
      if (!navigator.mediaDevices || !window.isSecureContext) throw new Error('insecure');
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
      });
      live();
      if (this.ctx.state === 'suspended') await this.ctx.resume();
      if (!this.loaded) { await this.ctx.audioWorklet.addModule('mic-worklet.js'); this.loaded = true; }
      await this.makeEncoder();
      live();
      this.src = this.ctx.createMediaStreamSource(this.stream);
      this.node = new AudioWorkletNode(this.ctx, 'mic', { numberOfOutputs: 0 });
      this.node.port.onmessage = (e) => this.block(e.data);
      this.src.connect(this.node);
      // unplugged, or permission taken away
      this.stream.getAudioTracks()[0].onended = () => { this.stop(); this.error = 'Your microphone was disconnected.'; };
      this.on = true;
    } catch (e) {
      this.release();
      this.error = e.message === 'cancelled' ? '' : e.message === 'insecure' ? 'insecure'
        : e.name === 'NotAllowedError' ? 'The browser blocked the microphone. Allow it from the icon in the address bar, then try again.'
          : e.name === 'NotFoundError' ? 'No microphone found. Plug one in and try again.'
            : e.name === 'NotReadableError' ? 'Another app is using the microphone. Close it and try again.'
              : e.message;
    }
    this.busy = false;
  }

  release() {
    if (this.node) { this.node.port.onmessage = null; this.node.disconnect(); this.node = null; }
    if (this.src) { this.src.disconnect(); this.src = null; }
    if (this.stream) { for (const t of this.stream.getTracks()) { t.onended = null; t.stop(); } this.stream = null; }
    if (this.enc) { try { this.enc.close(); } catch {} this.enc = null; }
  }
  stop() { this.turn = (this.turn || 0) + 1; this.on = false; this.sending = false; this.level = 0; this.release(); }

  // Each channel gets its own encoder, so nothing said to the squad can slip out to everyone.
  setChannel(squad) {
    if (this.squad === squad) return;
    this.squad = squad; this.recent = []; this.sending = false; this.lastLoud = -1e9;
    const old = this.enc;
    if (old) { this.enc = this.newEncoder(this.cfg); old.flush().then(() => old.close()).catch(() => {}); }
  }

  async makeEncoder() {
    this.enc = null;
    if (typeof AudioEncoder === 'undefined') return;
    const base = { codec: 'opus', sampleRate: RATE, numberOfChannels: 1, bitrate: 24000 };
    for (const cfg of [{ ...base, opus: { frameDuration: 40000, application: 'voip' } }, base]) {
      try { if (!(await AudioEncoder.isConfigSupported(cfg)).supported) continue; } catch { continue; }
      this.cfg = cfg;
      this.enc = this.newEncoder(cfg);
      return;
    }
  }

  newEncoder(cfg) {
    const squad = this.squad;
    const enc = new AudioEncoder({
      output: (chunk) => {
        const pkt = new Uint8Array(chunk.byteLength + 2);
        pkt[0] = OPUS | (squad ? SQUAD : 0); pkt[1] = this.count++ & 255;
        chunk.copyTo(pkt.subarray(2));
        this.sendBytes(pkt);
      },
      error: () => { if (this.enc === enc) this.enc = null; },   // carries on with mu-law
    });
    enc.configure(cfg);
    return enc;
  }

  block(pcm) {
    if (!this.on) return;
    let sum = 0;
    for (let i = 0; i < pcm.length; i++) sum += pcm[i] * pcm[i];
    const rms = Math.sqrt(sum / pcm.length), now = performance.now();
    this.level = Math.max(rms, this.level * 0.7);
    // learn how loud the room is, and only send what clearly stands out from it
    this.floor += (Math.min(rms, 0.03) - this.floor) * (rms < this.floor ? 0.2 : 0.004);
    if (rms > Math.max(0.006, this.floor * 2.6)) this.lastLoud = now;
    const send = this.ptt ? this.held : now - this.lastLoud < HANG;
    if (!send) { this.sending = false; this.recent.push(pcm); if (this.recent.length > 2) this.recent.shift(); return; }
    if (!this.sending) {
      this.sending = true;
      if (!this.ptt) for (const b of this.recent) this.encode(b);   // so the start of a word isn't cut off
      this.recent = [];
    }
    this.encode(pcm);
  }

  encode(pcm) {
    if (this.enc) {
      const d = new AudioData({ format: 'f32-planar', sampleRate: RATE, numberOfFrames: pcm.length, numberOfChannels: 1, timestamp: this.stamp, data: pcm });
      this.stamp += 40000;
      this.enc.encode(d); d.close();
      return;
    }
    const n = BLOCK / 3, pkt = new Uint8Array(n + 2);
    pkt[0] = ULAW | (this.squad ? SQUAD : 0); pkt[1] = this.count++ & 255;
    for (let i = 0; i < n; i++) pkt[i + 2] = toUlaw((pcm[i * 3] + pcm[i * 3 + 1] + pcm[i * 3 + 2]) / 3);
    this.sendBytes(pkt);
  }

  // ---- listening ----
  receive(buf) {
    if (buf.byteLength < 5) return;
    const id = new DataView(buf).getUint16(0), b = new Uint8Array(buf);
    let p = this.peers.get(id);
    if (!p) { p = { next: 0, last: 0, stamp: 0, dec: null, gain: null, heard: 0 }; this.peers.set(id, p); }
    p.last = performance.now(); p.squad = !!(b[2] & SQUAD);
    const codec = b[2] & ~SQUAD;
    if (!this.ctx || this.ctx.state !== 'running' || this.muted.has(id)) return;
    if (!p.gain) { p.gain = this.ctx.createGain(); p.gain.connect(this.out); }
    if (codec === ULAW) {
      const pcm = new Float32Array(b.length - 4);
      for (let i = 0; i < pcm.length; i++) pcm[i] = fromUlaw(b[i + 4]);
      this.play(p, pcm, 16000);
    } else if (codec === OPUS && typeof AudioDecoder !== 'undefined') {
      if (!p.dec || p.dec.state !== 'configured') {
        p.dec = new AudioDecoder({
          output: (d) => {
            const pcm = new Float32Array(d.numberOfFrames);
            d.copyTo(pcm, { planeIndex: 0, format: 'f32-planar' });
            const rate = d.sampleRate; d.close();
            this.play(p, pcm, rate);
          },
          error: () => { p.dec = null; },
        });
        p.dec.configure({ codec: 'opus', sampleRate: RATE, numberOfChannels: 1 });
      }
      try { p.dec.decode(new EncodedAudioChunk({ type: 'key', timestamp: p.stamp += 20000, data: b.subarray(4) })); } catch { p.dec = null; }
    }
  }

  play(p, pcm, rate) {
    const now = this.ctx.currentTime;
    if (p.next < now + 0.01) p.next = now + LEAD;             // new sentence, or it ran dry
    if (p.next > now + MAX_LAG) return;                       // too far behind: skip ahead
    const ab = this.ctx.createBuffer(1, pcm.length, rate);
    ab.copyToChannel(pcm, 0);
    const s = this.ctx.createBufferSource();
    s.buffer = ab; s.connect(p.gain); s.start(p.next);
    p.next += pcm.length / rate;
    p.heard += pcm.length / rate;
  }

  talking(id, self) {
    if (self) return this.on && this.sending;
    const p = this.peers.get(id & 0xffff);
    return !!p && !this.muted.has(id & 0xffff) && performance.now() - p.last < 260;
  }
  toSquad(id, self) { return self ? this.squad : !!this.peers.get(id & 0xffff)?.squad; }
  isMuted(id) { return this.muted.has(id & 0xffff); }
  toggleMute(id) {
    id &= 0xffff;
    if (!this.muted.delete(id)) this.muted.add(id);
    const p = this.peers.get(id);
    if (p && p.gain) p.gain.gain.value = this.muted.has(id) ? 0 : 1;   // also silences what is already queued
  }
  drop() {   // left the lobby
    for (const p of this.peers.values()) { if (p.dec) try { p.dec.close(); } catch {} if (p.gain) p.gain.disconnect(); }
    this.peers.clear(); this.muted.clear(); this.stop();
  }
}
