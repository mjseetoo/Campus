// Procedural sound: no audio files. Party music and marching-band loops, crowd roar, small effects.
// Everything is synthesized with WebAudio and starts only after a user gesture (the Play button).
export class Audio {
  constructor() { this.ctx = null; this.muted = false; this.musicLevel = 0; this.style = 'party'; this.nextBeat = 0; this.beat = 0; }
  start() {
    if (this.ctx) { this.ctx.resume?.(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const c = this.ctx = new AC();
    this.master = c.createGain(); this.master.gain.value = this.muted ? 0 : 0.8; this.master.connect(c.destination);
    this.music = c.createGain(); this.music.gain.value = 0; this.music.connect(this.master);
    this.musicLP = c.createBiquadFilter(); this.musicLP.type = 'lowpass'; this.musicLP.frequency.value = 2200; this.musicLP.connect(this.music);
    this.sfx = c.createGain(); this.sfx.gain.value = 0.9; this.sfx.connect(this.master);
    const len = c.sampleRate * 2, buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; b0 = 0.997 * b0 + w * 0.029; b1 = 0.985 * b1 + w * 0.032; b2 = 0.95 * b2 + w * 0.048; d[i] = (b0 + b1 + b2 + w * 0.05) * 0.6; }
    this.noise = buf;
    // Engine hum for the golf cart.
    this.engine = c.createOscillator(); this.engine.type = 'sawtooth'; this.engine.frequency.value = 50;
    this.engineLP = c.createBiquadFilter(); this.engineLP.type = 'lowpass'; this.engineLP.frequency.value = 400;
    this.engineG = c.createGain(); this.engineG.gain.value = 0;
    this.engine.connect(this.engineLP).connect(this.engineG).connect(this.sfx); this.engine.start();
    this.timer = setInterval(() => this.schedule(), 90);
  }
  setMuted(m) { this.muted = m; if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.8, this.ctx.currentTime, 0.05); }
  // level 0..1 from distance to the nearest party / band; style 'party' or 'band'.
  setMusic(level, style = this.style) {
    if (!this.ctx) return;
    this.style = style;
    this.musicLevel = level;
    this.music.gain.setTargetAtTime(level * 0.55, this.ctx.currentTime, 0.4);
    // Far away it is muffled through walls and trees.
    this.musicLP.frequency.setTargetAtTime(500 + level * 3500, this.ctx.currentTime, 0.4);
  }
  setEngine(speed) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.engineG.gain.setTargetAtTime(speed < 0 ? 0 : 0.035 + Math.min(speed, 24) * 0.0025, t, 0.1);
    this.engine.frequency.setTargetAtTime(45 + Math.abs(speed) * 5, t, 0.1);
  }
  // ---- music scheduler (lookahead)
  schedule() {
    const c = this.ctx;
    if (!c || this.musicLevel < 0.01) { this.nextBeat = c ? c.currentTime + 0.05 : 0; return; }
    const spb = this.style === 'band' ? 60 / 120 / 2 : 60 / 118 / 2; // eighth notes
    if (this.nextBeat < c.currentTime) this.nextBeat = c.currentTime + 0.05;
    while (this.nextBeat < c.currentTime + 0.3) { this.playStep(this.beat, this.nextBeat); this.nextBeat += spb; this.beat = (this.beat + 1) % 32; }
  }
  playStep(s, t) {
    const out = this.musicLP;
    const prog = [57, 53, 60, 55];                    // A minor, F, C, G roots (MIDI)
    const root = prog[Math.floor(s / 8) % 4];
    if (this.style === 'band') {
      // Marching band: snare cadence, bass drum on beats, brass chords on the off-beat.
      this.drum(t, out, s % 2 === 0 ? 0.5 : 0.25, 'snare');
      if (s % 4 === 0) this.kick(t, out, 0.8);
      if (s % 8 === 2 || s % 8 === 6) this.chord(t, out, root + 12, 0.28, 'sawtooth', 0.12);
    } else {
      // Party: four on the floor, claps, hats, a bass line and a stab.
      if (s % 2 === 0) this.kick(t, out, 0.9);
      if (s % 4 === 2) this.drum(t, out, 0.45, 'clap');
      this.drum(t, out, s % 2 ? 0.12 : 0.06, 'hat');
      const bassPat = [0, 0, 12, 0, 0, 7, 0, 10];
      this.tone(t, out, root - 24 + bassPat[s % 8], 0.18, 'sawtooth', 0.16, 900);
      if (s % 8 === 3) this.chord(t, out, root, 0.16, 'square', 0.06);
    }
  }
  hz(m) { return 440 * Math.pow(2, (m - 69) / 12); }
  tone(t, out, midi, dur, type, vol, lp = 4000) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain(), f = c.createBiquadFilter();
    o.type = type; o.frequency.value = this.hz(midi); f.type = 'lowpass'; f.frequency.value = lp;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(f).connect(g).connect(out); o.start(t); o.stop(t + dur + 0.05);
  }
  chord(t, out, root, dur, type, vol) { for (const iv of [0, 3, 7]) this.tone(t, out, root + iv, dur, type, vol, 2600); }
  kick(t, out, vol) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain();
    o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
    o.connect(g).connect(out); o.start(t); o.stop(t + 0.25);
  }
  drum(t, out, vol, kind) {
    const c = this.ctx, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise; s.playbackRate.value = kind === 'hat' ? 2 : 1;
    f.type = kind === 'hat' ? 'highpass' : 'bandpass'; f.frequency.value = kind === 'hat' ? 7000 : kind === 'clap' ? 1500 : 2200; f.Q.value = kind === 'clap' ? 0.8 : 0.6;
    const d = kind === 'hat' ? 0.04 : kind === 'clap' ? 0.14 : 0.1;
    g.gain.setValueAtTime(vol * 1.6, t); g.gain.exponentialRampToValueAtTime(0.001, t + d);
    s.connect(f).connect(g).connect(out); s.start(t, Math.random() * 1.5); s.stop(t + d + 0.02);
  }
  // ---- effects
  burst({ dur = 0.3, vol = 0.5, f = 1200, q = 0.7, type = 'bandpass', attack = 0.005, rate = 1 } = {}) {
    const c = this.ctx; if (!c) return;
    const t = c.currentTime, s = c.createBufferSource(), fl = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise; s.playbackRate.value = rate; fl.type = type; fl.frequency.value = f; fl.Q.value = q;
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(fl).connect(g).connect(this.sfx); s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }
  beep(midi, dur = 0.12, type = 'sine', vol = 0.25, delay = 0) { if (this.ctx) this.tone(this.ctx.currentTime + delay, this.sfx, midi, dur, type, vol); }
  crack() { this.burst({ dur: 0.07, vol: 0.6, f: 5000, type: 'highpass' }); this.burst({ dur: 0.35, vol: 0.18, f: 3000, q: 0.4 }); }
  gulp(n = 3) { for (let i = 0; i < n; i++) this.beep(40 + (i % 2) * 2, 0.09, 'sine', 0.35, i * 0.16); }
  splash() { this.burst({ dur: 0.45, vol: 0.35, f: 900, type: 'lowpass' }); }
  pickup() { this.beep(81, 0.1, 'triangle', 0.3); this.beep(88, 0.18, 'triangle', 0.3, 0.09); }
  fanfare() { [72, 76, 79, 84].forEach((m, i) => this.beep(m, i === 3 ? 0.5 : 0.14, 'square', 0.12, i * 0.13)); }
  horn() { this.beep(69, 0.25, 'square', 0.1); this.beep(73, 0.25, 'square', 0.08); }
  clap() { this.burst({ dur: 0.12, vol: 0.7, f: 1500, q: 1 }); }
  plink() { this.beep(96, 0.06, 'sine', 0.2); this.beep(91, 0.08, 'sine', 0.15, 0.08); }
  roar(big = true) {
    this.burst({ dur: big ? 3.2 : 1.6, vol: big ? 0.9 : 0.45, f: 700, q: 0.35, attack: 0.25, rate: 0.9 });
    this.burst({ dur: big ? 2.6 : 1.2, vol: big ? 0.5 : 0.25, f: 2200, q: 0.5, attack: 0.3 });
  }
}
