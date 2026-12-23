/**
 * 🔊 The ore cutter's sounds, made on the spot: the beam's hum, rising as the
 * crystal under it heats, and the crack as a unit comes loose, with a chime
 * for a clean cut. Only the player at the cutter hears them.
 *
 * Nothing here is needed to play: a browser that gives no sound just stays
 * quiet.
 */

export interface CutterSound {
  /** The beam on (with how hot what it is on is, 0 to 1) or off (null). */
  beam(heat: number | null): void;
  /** A unit came loose. */
  crack(clean: boolean): void;
  /** Nothing more fits, or nothing is there: a low double knock. */
  refuse(): void;
  dispose(): void;
}

const SILENT: CutterSound = { beam: () => {}, crack: () => {}, refuse: () => {}, dispose: () => {} };

/** Made on the player's first press, when the browser lets a page be heard. */
export function createCutterSound(): CutterSound {
  let audio: AudioContext;
  try {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    audio = new Ctor();
  } catch {
    return SILENT;
  }
  void audio.resume().catch(() => {});

  const out = audio.createGain();
  out.gain.value = 0.5;
  out.connect(audio.destination);
  const hiss = audio.createBuffer(1, audio.sampleRate, audio.sampleRate);
  const samples = hiss.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;

  // The hum: two strings a hair apart, and hiss through a narrow band.
  const hum = audio.createGain();
  hum.gain.value = 0;
  hum.connect(out);
  const low = audio.createBiquadFilter();
  low.type = 'lowpass';
  low.frequency.value = 700;
  low.connect(hum);
  const strings = [98, 98.8].map((frequency) => {
    const osc = audio.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = frequency;
    osc.connect(low);
    osc.start();
    return osc;
  });
  const band = audio.createBiquadFilter();
  band.type = 'bandpass';
  band.frequency.value = 2400;
  band.Q.value = 1.4;
  const sizzle = audio.createBufferSource();
  sizzle.buffer = hiss;
  sizzle.loop = true;
  sizzle.connect(band);
  const sizzleGain = audio.createGain();
  sizzleGain.gain.value = 0.5;
  band.connect(sizzleGain);
  sizzleGain.connect(hum);
  sizzle.start();

  /** One struck note that dies away. */
  const ping = (frequency: number, at: number, loud: number, lasts: number, type: OscillatorType = 'triangle'): void => {
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = type;
    osc.frequency.value = frequency;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(loud, at + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + lasts);
    osc.connect(gain);
    gain.connect(out);
    osc.start(at);
    osc.stop(at + lasts + 0.05);
  };

  return {
    beam(heat) {
      const now = audio.currentTime;
      hum.gain.setTargetAtTime(heat === null ? 0 : 0.11, now, heat === null ? 0.05 : 0.03);
      const h = heat ?? 0;
      for (const [i, osc] of strings.entries()) osc.frequency.setTargetAtTime((98 + i * 0.8) * (1 + 0.5 * h), now, 0.1);
      band.frequency.setTargetAtTime(2000 + 2600 * h, now, 0.1);
    },
    crack(clean) {
      const now = audio.currentTime;
      const burst = audio.createBufferSource();
      burst.buffer = hiss;
      const filter = audio.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(5200, now);
      filter.frequency.exponentialRampToValueAtTime(240, now + 0.28);
      const gain = audio.createGain();
      gain.gain.setValueAtTime(0.5, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.34);
      burst.connect(filter);
      filter.connect(gain);
      gain.connect(out);
      burst.start(now, Math.random() * 0.5, 0.4);
      ping(150, now, 0.4, 0.22, 'sine');
      ping(660, now + 0.05, 0.13, 0.35);
      if (clean) for (const [i, f] of [988, 1319, 1760].entries()) ping(f, now + 0.12 + i * 0.07, 0.12, 0.5);
    },
    refuse() {
      const now = audio.currentTime;
      ping(170, now, 0.25, 0.14, 'square');
      ping(140, now + 0.14, 0.25, 0.18, 'square');
    },
    dispose() {
      hum.gain.setTargetAtTime(0, audio.currentTime, 0.03);
      // Let the last note ring out.
      window.setTimeout(() => void audio.close().catch(() => {}), 900);
    },
  };
}
