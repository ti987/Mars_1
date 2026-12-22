//  This file is part of Mars 1 - a Mars colony strategy game
//
//    Mars 1 is free software: you can redistribute it and/or modify
//    it under the terms of the GNU General Public License as published by
//    the Free Software Foundation, either version 3 of the License, or
//    (at your option) any later version.
//
//    Mars 1 is distributed in the hope that it will be useful,
//    but WITHOUT ANY WARRANTY; without even the implied warranty of
//    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
//    GNU General Public License for more details.
//
//    You should have received a copy of the GNU General Public License
//    along with Mars 1.  If not, see <https://www.gnu.org/licenses/>.
//
//  Copyright (C) 2026 Toshi Isogai

// Background music composed while you play. No recordings: slow chords, a bass,
// bell notes and wind, chosen by the mood of the colony.
export type Mood = 'calm' | 'tense' | 'hope';
interface Song { bar: number; chords: number[][]; scale: number[]; bells: number; tune: number; bright: number; pulse: number; wind: number }
const SONGS: Record<Mood, Song> = {
  // D minor colours, unhurried
  calm: { bar: 9, chords: [[38, 57, 60, 64, 65], [34, 53, 57, 62, 65], [41, 55, 57, 60, 64], [36, 52, 55, 59, 62]], scale: [62, 64, 65, 69, 72, 74, 76, 81], bells: 0.34, tune: 0.5, bright: 850, pulse: 0, wind: 0.02 },
  // the same key, unsettled, with a heartbeat
  tense: { bar: 7, chords: [[38, 50, 57, 62, 63], [39, 51, 55, 58, 62], [38, 53, 56, 62, 65], [37, 49, 55, 58, 64]], scale: [62, 63, 65, 68, 69, 74], bells: 0.16, tune: 0.12, bright: 520, pulse: 1, wind: 0.075 },
  // F major, open and warm
  hope: { bar: 8, chords: [[41, 57, 60, 64, 67], [36, 55, 60, 62, 67], [38, 57, 60, 65, 69], [34, 58, 62, 65, 69], [43, 58, 62, 65, 72], [36, 55, 60, 65, 67]], scale: [65, 67, 69, 72, 74, 77, 79, 81, 84], bells: 0.5, tune: 0.75, bright: 1250, pulse: 0, wind: 0.012 },
};
const hz = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

export class Music {
  out: GainNode;
  mood: Mood = 'calm';
  private bus: GainNode; private echo: GainNode; private wind: GainNode;
  private next = 0; private bar = 0; private step = 0;
  constructor(private ctx: BaseAudioContext, to: AudioNode) {
    this.out = ctx.createGain(); this.out.connect(to);
    this.bus = ctx.createGain(); this.bus.gain.value = 0.75; this.bus.connect(this.out);
    this.echo = ctx.createGain();
    const room = ctx.createConvolver(); room.buffer = this.hall(4.5);
    const wet = ctx.createGain(); wet.gain.value = 0.55;
    this.echo.connect(room).connect(wet).connect(this.out);
    this.wind = ctx.createGain(); this.wind.gain.value = 0;
    const noise = ctx.createBufferSource(); noise.buffer = this.noise(6); noise.loop = true;
    const band = ctx.createBiquadFilter(); band.type = 'bandpass'; band.frequency.value = 420; band.Q.value = 0.8;
    const lfo = ctx.createOscillator(), depth = ctx.createGain(); lfo.frequency.value = 0.07; depth.gain.value = 220;
    lfo.connect(depth).connect(band.frequency); lfo.start();
    noise.connect(band).connect(this.wind).connect(this.out); noise.start();
  }
  private noise(sec: number) {
    const b = this.ctx.createBuffer(1, sec * this.ctx.sampleRate, this.ctx.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return b;
  }
  private hall(sec: number) {
    const n = Math.floor(sec * this.ctx.sampleRate), b = this.ctx.createBuffer(2, n, this.ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); let low = 0; for (let i = 0; i < n; i++) { low += (Math.random() * 2 - 1 - low) * (0.6 - 0.5 * i / n); d[i] = low * Math.pow(1 - i / n, 2.6); } }
    return b;
  }
  private voice(type: OscillatorType, note: number, at: number, len: number, vol: number, rise: number, fall: number, cut: number, wet: number, detune = 0, pan = 0) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain(), f = c.createBiquadFilter(), p = c.createStereoPanner(), w = c.createGain();
    o.type = type; o.frequency.value = hz(note); o.detune.value = detune;
    f.type = 'lowpass'; f.frequency.setValueAtTime(cut * 0.55, at); f.frequency.linearRampToValueAtTime(cut, at + len * 0.5); f.frequency.linearRampToValueAtTime(cut * 0.5, at + len + fall);
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(vol, at + rise); g.gain.setValueAtTime(vol, at + Math.max(rise, len)); g.gain.linearRampToValueAtTime(0, at + Math.max(rise, len) + fall);
    p.pan.value = pan; w.gain.value = wet;
    o.connect(f).connect(g).connect(p); p.connect(this.bus); p.connect(w).connect(this.echo);
    o.start(at); o.stop(at + Math.max(rise, len) + fall + 0.05);
  }
  private bell(note: number, at: number, vol: number) {
    const c = this.ctx, o = c.createOscillator(), m = c.createOscillator(), mg = c.createGain(), g = c.createGain(), w = c.createGain(), p = c.createStereoPanner();
    const f = hz(note); o.frequency.value = f; m.frequency.value = f * 3.01;
    mg.gain.setValueAtTime(f * 1.1, at); mg.gain.exponentialRampToValueAtTime(1, at + 0.7);
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(vol, at + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, at + 2.6);
    p.pan.value = Math.random() * 1.2 - 0.6; w.gain.value = 0.9;
    m.connect(mg).connect(o.frequency); o.connect(g).connect(p); p.connect(this.bus); p.connect(w).connect(this.echo);
    o.start(at); m.start(at); o.stop(at + 2.7); m.stop(at + 2.7);
  }
  private thump(at: number, vol: number) {
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.frequency.setValueAtTime(74, at); o.frequency.exponentialRampToValueAtTime(38, at + 0.16);
    g.gain.setValueAtTime(vol, at); g.gain.exponentialRampToValueAtTime(0.0001, at + 0.5);
    o.connect(g).connect(this.bus); o.start(at); o.stop(at + 0.55);
  }
  /** Write every bar that starts before `until`. Call it often. */
  schedule(until: number) {
    if (this.next < this.ctx.currentTime) this.next = this.ctx.currentTime + 0.1;
    while (this.next < until) {
      const s = SONGS[this.mood], t = this.next, chord = s.chords[this.bar % s.chords.length], beat = s.bar / 16;
      this.wind.gain.setTargetAtTime(s.wind, t, 2.5);
      this.voice('sine', chord[0], t, s.bar * 0.8, 0.2, 1.2, 2.5, 400, 0.1);
      this.voice('triangle', chord[0] + 12, t, s.bar * 0.7, 0.05, 1.5, 2.5, 500, 0.2);
      chord.slice(1).forEach((n, i) => {
        const pan = (i - 1.5) * 0.35;
        this.voice('sawtooth', n, t + i * 0.22, s.bar * 0.72, 0.026, 2.6, 3.6, s.bright, 0.5, -6, pan);
        this.voice('sawtooth', n, t + i * 0.22, s.bar * 0.72, 0.026, 2.6, 3.6, s.bright, 0.5, 7, -pan);
      });
      for (let i = 0; i < 16; i++) if (Math.random() < s.bells * (i % 2 ? 0.45 : 0.8)) this.bell(s.scale[Math.floor(Math.random() * s.scale.length)] + (Math.random() < 0.2 ? 12 : 0), t + i * beat + Math.random() * 0.02, 0.022 + Math.random() * 0.02);
      if (Math.random() < s.tune) {          // a short wandering phrase
        this.step = Math.max(0, Math.min(s.scale.length - 1, this.step || 3));
        let at = t + beat * (Math.random() < 0.5 ? 2 : 4);
        for (let i = 0, n = 3 + Math.floor(Math.random() * 4); i < n && at < t + s.bar; i++) {
          const len = beat * [2, 2, 3, 4][Math.floor(Math.random() * 4)];
          this.voice('triangle', s.scale[this.step], at, len * 0.7, 0.05, 0.06, 0.9, 1800, 0.8, 0, 0.15);
          this.step = Math.max(0, Math.min(s.scale.length - 1, this.step + [-2, -1, -1, 1, 1, 2][Math.floor(Math.random() * 6)]));
          at += len;
        }
      }
      if (s.pulse) for (let i = 0; i < 16; i += 2) this.thump(t + i * beat, i % 4 ? 0.12 : 0.24);
      this.bar++; this.next += s.bar;
    }
  }
}

export class Sound {
  ctx: AudioContext | null = null;
  music!: Music;
  private sfx!: GainNode;
  private vol = { music: 0.6, sfx: 0.7 };
  /** Browsers allow sound only after a click, so this waits for one. */
  start() {
    if (this.ctx) { void this.ctx.resume(); return; }
    try { this.ctx = new AudioContext(); } catch { return; }
    const limit = this.ctx.createDynamicsCompressor(); limit.threshold.value = -14; limit.ratio.value = 6; limit.connect(this.ctx.destination);
    this.sfx = this.ctx.createGain(); this.sfx.connect(limit);
    this.music = new Music(this.ctx, limit);
    this.volumes(this.vol.music, this.vol.sfx);
    const tick = () => { if (this.ctx!.state === 'running') this.music.schedule(this.ctx!.currentTime + 2.5); };
    tick(); setInterval(tick, 700);
    document.addEventListener('visibilitychange', () => { void (document.hidden ? this.ctx!.suspend() : this.ctx!.resume()); });
  }
  volumes(music: number, sfx: number) {
    this.vol = { music, sfx };
    if (!this.ctx) return;
    this.music.out.gain.setTargetAtTime(music * 2.8, this.ctx.currentTime, 0.1);
    this.sfx.gain.setTargetAtTime(sfx, this.ctx.currentTime, 0.05);
  }
  mood(m: Mood) { if (this.ctx) this.music.mood = m; }
  private tone(type: OscillatorType, from: number, to: number, at: number, len: number, vol: number) {
    const c = this.ctx!, t = c.currentTime + at, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + len);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.connect(g).connect(this.sfx); o.start(t); o.stop(t + len + 0.02);
  }
  private rumble(len: number, cut: number, vol: number) {
    const c = this.ctx!, t = c.currentTime, s = c.createBufferSource(), b = c.createBuffer(1, Math.ceil(len * c.sampleRate), c.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const f = c.createBiquadFilter(), g = c.createGain(); f.type = 'lowpass'; f.frequency.value = cut; s.buffer = b;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + len * 0.7); g.gain.linearRampToValueAtTime(0, t + len);
    s.connect(f).connect(g).connect(this.sfx); s.start(t);
  }
  play(what: 'click' | 'place' | 'done' | 'bad' | 'month' | 'tech' | 'rocket' | 'thud' | 'no' | 'storm' | 'win') {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const T = this.tone.bind(this);
    switch (what) {
      case 'click': T('sine', 900, 700, 0, 0.06, 0.12); break;
      case 'no': T('square', 170, 120, 0, 0.14, 0.06); break;
      case 'month': T('sine', 330, 330, 0, 0.25, 0.08); T('sine', 495, 495, 0.05, 0.3, 0.05); break;
      case 'place': T('triangle', 130, 70, 0, 0.22, 0.35); T('sine', 520, 520, 0.05, 0.12, 0.07); break;
      case 'done': T('triangle', 523, 523, 0, 0.3, 0.12); T('triangle', 784, 784, 0.11, 0.5, 0.12); break;
      case 'tech': [523, 659, 784, 1047].forEach((f, i) => T('sine', f, f, i * 0.09, 0.6, 0.11)); break;
      case 'bad': T('sawtooth', 311, 300, 0, 0.35, 0.06); T('sawtooth', 220, 208, 0.18, 0.6, 0.07); break;
      case 'rocket': this.rumble(6.4, 260, 0.8); break;
      case 'thud': T('sine', 90, 35, 0, 0.6, 0.5); break;
      case 'storm': this.rumble(4, 700, 0.35); T('sawtooth', 110, 82, 0, 1.6, 0.08); break;
      case 'win': [392, 523, 659, 784, 1047, 1319].forEach((f, i) => T('triangle', f, f, i * 0.16, 1.5, 0.11)); break;
    }
  }
}
