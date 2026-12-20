/**
 * 🎙️ Voice changes for calls (Dorkmo 2026-12-19: "a light auto tune voice
 * manipulation to the voice input into the call so the real voice is
 * slightly tweaked. Perhaps the user can select from different tweaks. Low
 * voice high voice etc.", set "in the avatar editing menu", a plain voice
 * allowed). The voice is changed here, before it is encoded and sent: the
 * friend only ever hears the changed one.
 *
 * PLAIN, LOW and HIGH (three notes down or up) and TUNED (each sung or
 * spoken note pulled toward the nearest true note: the light auto-tune).
 * A new fox starts on TUNED. The changer is two crossfaded read heads over
 * the last few milliseconds of the voice, the crossfade fitted to the
 * voice's own period by a pitch tracker; the plan's test 5 measured its
 * notes within 0.2 cents, 15 to 23 ms added, about 1.5% of a core. Like any
 * simple changer it moves the voice's colour with its pitch: a light change,
 * not a disguise.
 *
 * The same audio worklet module holds the two other pieces of a call's
 * sound: the TAP that hands the changed voice to the encoder in 20 ms
 * frames, and the PLAYER that plays the far voices through a small buffer.
 */

export type VoiceId = 'plain' | 'low' | 'high' | 'tuned';

export interface VoiceDef {
  id: VoiceId;
  name: string;
  /** For the avatar menu's row. */
  blurb: string;
}

export const VOICES: readonly VoiceDef[] = [
  { id: 'plain', name: 'PLAIN', blurb: 'Your own voice, unchanged' },
  { id: 'low', name: 'LOW', blurb: 'Three notes lower' },
  { id: 'high', name: 'HIGH', blurb: 'Three notes higher' },
  { id: 'tuned', name: 'TUNED', blurb: 'A light auto-tune: notes pulled true' },
];

/** A new fox's voice. */
export const DEFAULT_VOICE: VoiceId = 'tuned';

const STORE_KEY = 'ssf-call-voice';

export function cleanVoice(raw: unknown): VoiceId {
  return VOICES.some((v) => v.id === raw) ? (raw as VoiceId) : DEFAULT_VOICE;
}

export function loadVoice(): VoiceId {
  try {
    return cleanVoice(localStorage.getItem(STORE_KEY));
  } catch {
    return DEFAULT_VOICE;
  }
}

export function saveVoice(v: VoiceId): void {
  try {
    localStorage.setItem(STORE_KEY, cleanVoice(v));
  } catch {
    /* this session only */
  }
}

/** The changer's settings for a voice. */
export function voiceSettings(v: VoiceId): { mode: 'shift' | 'tuned'; ratio: number; sync: boolean; retune: number } {
  switch (v) {
    case 'low':
      return { mode: 'shift', ratio: Math.pow(2, -3 / 12), sync: true, retune: 0.35 };
    case 'high':
      return { mode: 'shift', ratio: Math.pow(2, 3 / 12), sync: true, retune: 0.35 };
    case 'tuned':
      return { mode: 'tuned', ratio: 1, sync: true, retune: 0.35 };
    default:
      return { mode: 'shift', ratio: 1, sync: false, retune: 0.35 };
  }
}

/** Samples in one 20 ms frame at 48 kHz (what Opus sends). */
export const FRAME_SAMPLES = 960;

/**
 * The audio worklet module: 'ssf-voice-changer', 'ssf-voice-tap' and
 * 'ssf-voice-player'. Kept as text and loaded from a blob, so the module is
 * one file the browser takes as it is.
 */
export const VOICE_WORKLET_SOURCE = String.raw`
class SsfVoiceChanger extends AudioWorkletProcessor {
  constructor(o) {
    super();
    const p = (o && o.processorOptions) || {};
    this.set(p);
    this.N = 16384; this.buf = new Float32Array(this.N); this.w = 0;
    this.W = Math.round(sampleRate * 0.03); this.d = 0;
    this.ds = 4; this.dsr = sampleRate / this.ds;
    this.dn = 512; this.dbuf = new Float32Array(this.dn); this.dw = 0; this.dacc = 0; this.dcount = 0;
    this.hop = Math.round(this.dsr * 0.01); this.sinceHop = 0;
    this.f0 = 0; this.voiced = false; this.cur = 1;
    this.lin = new Float32Array(this.dn); this.c = new Float32Array(Math.ceil(this.dsr / 70) + 3);
    this.port.onmessage = (e) => this.set(e.data || {});
  }
  set(p) {
    this.mode = p.mode || 'shift'; this.ratio = p.ratio || 1; this.sync = !!p.sync;
    this.retune = p.retune == null ? 0.35 : p.retune;
    this.plain = this.mode === 'shift' && Math.abs(this.ratio - 1) < 1e-6;
  }
  track() {
    const n = this.dn, x = this.lin;
    for (let i = 0; i < n; i++) x[i] = this.dbuf[(this.dw + i) % n];
    const lo = Math.floor(this.dsr / 400), hi = Math.ceil(this.dsr / 70);
    let e0 = 0; for (let i = 0; i < n - hi; i++) e0 += x[i] * x[i];
    if (e0 < 1e-6) { this.voiced = false; return; }
    const c = this.c; let best = -1, bl = 0;
    for (let l = lo - 1; l <= hi + 1; l++) {
      let s = 0, e1 = 0; for (let i = 0; i < n - hi - 1; i++) { s += x[i] * x[i + l]; e1 += x[i + l] * x[i + l]; }
      c[l] = s / Math.sqrt(e0 * e1 + 1e-12);
    }
    let top = 0; for (let l = lo; l <= hi; l++) if (c[l] > top) top = c[l];
    for (let l = lo; l <= hi; l++) if (c[l] > c[l - 1] && c[l] >= c[l + 1] && c[l] > 0.9 * top) { best = c[l]; bl = l; break; }
    if (best < 0.5) { this.voiced = false; return; }
    const a = c[bl - 1], b = c[bl], cc = c[bl + 1]; const den = a - 2 * b + cc; const off = den ? (a - cc) / (2 * den) : 0;
    this.f0 = this.dsr / (bl + off); this.voiced = true;
  }
  process(inputs, outputs) {
    const inp = inputs[0] && inputs[0][0], out = outputs[0] && outputs[0][0]; if (!out) return true;
    if (this.plain) { if (inp) out.set(inp); else out.fill(0); return true; }
    const N = this.N;
    for (let i = 0; i < out.length; i++) {
      const s = inp ? inp[i] : 0;
      this.buf[this.w] = s;
      this.dacc += s;
      if (++this.dcount === this.ds) {
        this.dbuf[this.dw] = this.dacc / this.ds; this.dw = (this.dw + 1) % this.dn; this.dacc = 0; this.dcount = 0;
        if (++this.sinceHop >= this.hop) {
          this.sinceHop = 0;
          if (this.mode === 'tuned' || this.sync) this.track();
          if (this.mode === 'tuned') {
            if (this.voiced) { const note = 440 * Math.pow(2, Math.round(12 * Math.log2(this.f0 / 440)) / 12); const want = note / this.f0; this.cur += (want - this.cur) * this.retune; }
          } else this.cur = this.ratio;
        }
      }
      const r = this.cur, W = this.W;
      this.d += 1 - r;
      if (this.d >= W || this.d < 0) {
        if (this.sync && this.voiced && this.f0 > 0) { const T = sampleRate / this.f0; const m = Math.max(1, Math.round((sampleRate * 0.015) / T)); const nW = Math.round(2 * m * T); this.d = this.d >= W ? this.d - W : this.d + nW; this.W = nW; }
        else this.d = this.d >= W ? this.d - W : this.d + W;
      }
      const W2 = this.W; let d2 = this.d + W2 / 2; if (d2 >= W2) d2 -= W2;
      const g1 = 0.5 - 0.5 * Math.cos((2 * Math.PI * this.d) / W2), g2 = 1 - g1;
      let p = this.w - this.d - 1, i0 = Math.floor(p), f = p - i0;
      let x0 = this.buf[(i0 + N) % N], x1 = this.buf[(i0 + 1 + N) % N];
      const r1 = x0 + (x1 - x0) * f;
      p = this.w - d2 - 1; i0 = Math.floor(p); f = p - i0;
      x0 = this.buf[(i0 + N) % N]; x1 = this.buf[(i0 + 1 + N) % N];
      out[i] = g1 * r1 + g2 * (x0 + (x1 - x0) * f);
      this.w = (this.w + 1) % N;
    }
    return true;
  }
}
registerProcessor('ssf-voice-changer', SsfVoiceChanger);

// Hands the voice on in frames of 960 samples (20 ms at 48 kHz).
class SsfVoiceTap extends AudioWorkletProcessor {
  constructor() { super(); this.f = new Float32Array(960); this.n = 0; }
  process(inputs) {
    const inp = inputs[0] && inputs[0][0];
    if (!inp) return true;
    for (let i = 0; i < inp.length; i++) {
      this.f[this.n++] = inp[i];
      if (this.n === 960) { this.port.postMessage(this.f, [this.f.buffer]); this.f = new Float32Array(960); this.n = 0; }
    }
    return true;
  }
}
registerProcessor('ssf-voice-tap', SsfVoiceTap);

// Plays every far voice through a small buffer: frames come in by number
// (out of order, some lost); each voice waits for 4 frames (80 ms) before
// playing, catches up if more than 12 pile up, and a lost frame is silence.
const SILENT = new Float32Array(960);
class SsfVoicePlayer extends AudioWorkletProcessor {
  constructor() {
    super();
    this.streams = new Map();
    this.port.onmessage = (e) => {
      const m = e.data; if (!m || !m.samples) return;
      let s = this.streams.get(m.from);
      if (!s) { s = { frames: new Map(), next: -1, cur: null, pos: 0, dry: 0 }; this.streams.set(m.from, s); }
      if (s.next >= 0 && m.counter < s.next) return;
      s.frames.set(m.counter, m.samples);
    };
  }
  process(inputs, outputs) {
    const out = outputs[0] && outputs[0][0]; if (!out) return true;
    out.fill(0);
    for (const [key, s] of this.streams) {
      if (s.next < 0) {
        if (s.frames.size < 4) continue;
        s.next = Math.min(...s.frames.keys()); s.cur = null; s.pos = 0;
      }
      if (s.frames.size > 12) {
        const newest = Math.max(...s.frames.keys());
        for (const k of [...s.frames.keys()]) if (k < newest - 4) s.frames.delete(k);
        s.next = Math.min(...s.frames.keys()); s.cur = null; s.pos = 0;
      }
      for (let i = 0; i < out.length; i++) {
        if (!s.cur || s.pos >= s.cur.length) {
          const f = s.frames.get(s.next);
          s.frames.delete(s.next); s.next++; s.pos = 0;
          if (f) { s.cur = f; s.dry = 0; } else { s.cur = SILENT; s.dry++; }
          if (s.dry > 25) { s.next = -1; s.dry = 0; s.cur = null; break; }
        }
        out[i] += s.cur[s.pos];
        s.pos++;
      }
      if (s.next < 0 && s.frames.size === 0) this.streams.delete(key);
    }
    for (let i = 0; i < out.length; i++) out[i] = Math.max(-1, Math.min(1, out[i]));
    return true;
  }
}
registerProcessor('ssf-voice-player', SsfVoicePlayer);
`;

const loaded = new WeakMap<BaseAudioContext, Promise<void>>();

/** Load the module into an audio context (once per context). */
export function loadVoiceWorklets(ctx: BaseAudioContext): Promise<void> {
  let p = loaded.get(ctx);
  if (!p) {
    const url = URL.createObjectURL(new Blob([VOICE_WORKLET_SOURCE], { type: 'text/javascript' }));
    p = ctx.audioWorklet.addModule(url).finally(() => URL.revokeObjectURL(url));
    loaded.set(ctx, p);
  }
  return p;
}
