// Runs on the audio thread: turns the microphone into steady 40 ms blocks at 48 kHz.
const OUT_RATE = 48000, BLOCK = 1920;
class Mic extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buf = new Float32Array(BLOCK); this.n = 0;
    this.pos = 0; this.last = 0; this.step = sampleRate / OUT_RATE;
  }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (!ch) return true;
    // linear resampling, carrying the last sample over from the previous block
    while (this.pos < ch.length) {
      const i = Math.floor(this.pos), f = this.pos - i;
      const a = i === 0 ? this.last : ch[i - 1], b = ch[i];
      this.buf[this.n++] = a + (b - a) * f;
      this.pos += this.step;
      if (this.n === BLOCK) { this.port.postMessage(this.buf); this.buf = new Float32Array(BLOCK); this.n = 0; }
    }
    this.pos -= ch.length;
    this.last = ch[ch.length - 1];
    return true;
  }
}
registerProcessor('mic', Mic);
