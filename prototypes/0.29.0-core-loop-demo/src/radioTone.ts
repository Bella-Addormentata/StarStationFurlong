/**
 * 📻 How a voice sounds out of a radio: thin, a little rough, and with a short rush of noise once somebody has spoken. (On a call it sounds
 * as it was said: callAudio.ts.)
 */

export interface RadioTone {
  /** What comes in here goes out of the speakers. */
  input: AudioNode;
  /** Somebody has let go of it. */
  over(): void;
  /** It was turned to another channel, on or off. */
  click(): void;
  dispose(): void;
}

export function createRadioTone(audio: AudioContext): RadioTone {
  const [low, high, rough, out] = [audio.createBiquadFilter(), audio.createBiquadFilter(), audio.createWaveShaper(), audio.createGain()];
  low.type = 'highpass';
  low.frequency.value = 320;
  high.type = 'lowpass';
  high.frequency.value = 3300;
  rough.curve = Float32Array.from({ length: 257 }, (_, i) => Math.tanh((i / 128 - 1) * 2.2) / Math.tanh(2.2));
  out.gain.value = 0.85;
  low.connect(rough).connect(high).connect(out).connect(audio.destination);

  const noise = audio.createBuffer(1, audio.sampleRate / 4, audio.sampleRate);
  const samples = noise.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  const rush = (loud: number, lasts: number): void => {
    const [source, gain] = [audio.createBufferSource(), audio.createGain()];
    source.buffer = noise;
    gain.gain.setValueAtTime(loud, audio.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + lasts);
    source.connect(gain).connect(high);
    source.start();
    source.stop(audio.currentTime + lasts);
    source.onended = () => gain.disconnect();
  };
  return {
    input: low,
    over: () => rush(0.09, 0.14),
    click: () => rush(0.14, 0.035),
    dispose: () => out.disconnect(),
  };
}
