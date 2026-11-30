// All sound is synthesised with WebAudio: no audio files, no network.
export class Audio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = false;
    this.ambientGain = null;
  }

  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.55;
    this.master.connect(this.ctx.destination);
    this.startWind();
  }

  get t() {
    return this.ctx.currentTime;
  }

  startWind() {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const seconds = 3;
    const buffer = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < data.length; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02;
      data[i] = last * 3.2;
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 460;
    filter.Q.value = 0.6;
    const gain = ctx.createGain();
    gain.gain.value = 0.085;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.07;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 150;
    lfo.connect(lfoGain);
    lfoGain.connect(filter.frequency);
    lfo.start();
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    src.start();
    this.ambientGain = gain;
  }

  tone(freq, duration, type = 'sine', volume = 0.2, sweepTo = null) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, ctx.currentTime);
    if (sweepTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, sweepTo), ctx.currentTime + duration);
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(volume, ctx.currentTime + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + duration);
    osc.connect(gain);
    gain.connect(this.master);
    osc.start();
    osc.stop(ctx.currentTime + duration + 0.05);
  }

  noise(duration, frequency = 900, volume = 0.18, type = 'bandpass', q = 1.2) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx;
    const length = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      const fade = 1 - i / length;
      data[i] = (Math.random() * 2 - 1) * fade * fade;
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = q;
    const gain = ctx.createGain();
    gain.gain.value = volume;
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    src.start();
  }

  step(sprinting) {
    this.noise(0.09, 320 + Math.random() * 160, 0.055, 'lowpass', 0.7);
    if (sprinting) this.noise(0.05, 800, 0.02, 'bandpass', 1.4);
  }

  mineTick() {
    this.noise(0.045, 1400 + Math.random() * 800, 0.028, 'bandpass', 2.2);
  }

  breakBlock(tint) {
    const base = 90 + tint[0] * 0.55;
    this.tone(base, 0.16, 'sine', 0.18, base * 0.55);
    this.noise(0.18, 700 + tint[1] * 4, 0.13, 'lowpass', 0.8);
  }

  place() {
    this.tone(150, 0.08, 'triangle', 0.12, 105);
    this.noise(0.06, 520, 0.07, 'lowpass', 0.9);
  }

  shard() {
    const notes = [880, 1320, 1760, 2640];
    notes.forEach((f, i) => setTimeout(() => this.tone(f, 0.5, 'sine', 0.12), i * 55));
    this.noise(0.4, 3200, 0.035, 'bandpass', 2);
  }

  flip() {
    this.noise(0.42, 260, 0.11, 'lowpass', 0.7);
    this.tone(180, 0.35, 'sine', 0.08, 54);
  }

  seal() {
    this.tone(220, 1.2, 'sine', 0.14, 440);
    this.tone(330, 1.4, 'triangle', 0.08, 660);
    this.noise(0.7, 1800, 0.05, 'bandpass', 1.5);
  }

  collapse() {
    this.tone(70, 1.2, 'sine', 0.28, 28);
    this.noise(1.4, 220, 0.2, 'lowpass', 0.6);
  }

  win() {
    const notes = [392, 523, 659, 784, 1047];
    notes.forEach((f, i) => setTimeout(() => this.tone(f, 0.9, 'sine', 0.14), i * 130));
  }

  hurt() {
    this.tone(110, 0.4, 'sawtooth', 0.12, 60);
    this.noise(0.3, 300, 0.12, 'lowpass', 1);
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.master) this.master.gain.value = muted ? 0 : 0.55;
  }
}
