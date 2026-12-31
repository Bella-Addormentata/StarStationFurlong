/**
 * 🔊 What one hears in a space suit, made on the spot: one's own breath, the hiss of the thrusters through the frame, a knock against a hull,
 * and a warning. Nothing here is needed to play: a browser that gives no sound just stays quiet.
 */

export interface WalkSound {
  /** Every frame: how hard the thrusters burn, 0 to 1, and whether they weld something (fitOutside.ts). */
  tick(burn: number, welds?: boolean): void;
  /** A part is set in its place, or is on. */
  clank(): void;
  /** Against something, at so many m/s. */
  bump(speed: number): void;
  warn(): void;
  dispose(): void;
}
const SILENT: WalkSound = { tick: () => {}, clank: () => {}, bump: () => {}, warn: () => {}, dispose: () => {} };

export function createWalkSound(): WalkSound {
  let audio: AudioContext;
  try {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    audio = new Ctor();
  } catch {
    return SILENT;
  }
  void audio.resume().catch(() => {});
  const out = audio.createGain();
  out.gain.value = 0.45;
  out.connect(audio.destination);
  const noise = audio.createBuffer(1, audio.sampleRate * 2, audio.sampleRate);
  const samples = noise.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  /** Noise through a narrow band, as loud as one says. */
  const hiss = (frequency: number, q: number) => {
    const [source, band, gain] = [audio.createBufferSource(), audio.createBiquadFilter(), audio.createGain()];
    source.buffer = noise;
    source.loop = true;
    band.type = 'bandpass';
    band.frequency.value = frequency;
    band.Q.value = q;
    gain.gain.value = 0;
    source.connect(band).connect(gain).connect(out);
    source.start();
    return { band, gain };
  };
  const [jets, breath, arc] = [hiss(620, 0.7), hiss(900, 1.1), hiss(3400, 0.9)];
  const note = (frequency: number, at: number, loud: number, lasts: number, type: OscillatorType = 'sine'): void => {
    const [osc, gain] = [audio.createOscillator(), audio.createGain()];
    osc.type = type;
    osc.frequency.value = frequency;
    gain.gain.setValueAtTime(loud, at);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + lasts);
    osc.connect(gain).connect(out);
    osc.start(at);
    osc.stop(at + lasts);
  };
  return {
    tick(burn, welds = false) {
      const now = audio.currentTime;
      // (It crackles.)
      arc.gain.gain.setTargetAtTime(welds ? 0.05 + Math.random() * 0.16 : 0, now, 0.012);
      jets.gain.gain.setTargetAtTime(burn * 0.22, now, 0.04);
      // In, and a little longer out again.
      const k = (now % 4.2) / 4.2;
      const [loud, high] = k < 0.36 ? [Math.sin((k / 0.36) * Math.PI), 1250] : k < 0.46 ? [0, 1000] : k < 0.92 ? [0.8 * Math.sin(((k - 0.46) / 0.46) * Math.PI), 720] : [0, 720];
      breath.gain.gain.setTargetAtTime(loud * 0.05, now, 0.05);
      breath.band.frequency.setTargetAtTime(high, now, 0.1);
    },
    clank() {
      const now = audio.currentTime;
      note(311, now, 0.2, 0.18, 'triangle');
      note(207, now + 0.05, 0.22, 0.26, 'triangle');
    },
    bump(speed) {
      const now = audio.currentTime;
      note(74, now, Math.min(0.7, 0.15 + speed * 0.12), 0.24);
      note(52, now, Math.min(0.7, 0.15 + speed * 0.12), 0.34, 'triangle');
    },
    warn() {
      for (const i of [0, 1, 2]) note(880, audio.currentTime + i * 0.22, 0.14, 0.14, 'square');
    },
    dispose() {
      out.gain.setTargetAtTime(0, audio.currentTime, 0.05);
      window.setTimeout(() => void audio.close().catch(() => {}), 500);
    },
  };
}
