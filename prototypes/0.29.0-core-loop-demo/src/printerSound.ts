/**
 * 🔊 The noise of the desk's PRINTER (deskPrinterBuild.ts), made on the spot: its needles buzz along a line, and it goes on to the next one with a
 * clack. Only the player who prints hears it, 📠 and whoever is in the room as a fax comes out. Nothing needs it: a browser that gives no sound just stays quiet.
 */

import { LINE_S } from './deskPrinterBuild';

export interface PrinterSound {
  /** Print for so long, ms, from now on. */
  print(ms: number): void;
  dispose(): void;
}
const SILENT: PrinterSound = { print: () => {}, dispose: () => {} };

/** Made as the player presses a button, when the browser lets a page be heard. */
export function createPrinterSound(): PrinterSound {
  let audio: AudioContext;
  try {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    audio = new Ctor();
  } catch {
    return SILENT;
  }
  void audio.resume().catch(() => {});
  const out = audio.createGain();
  out.gain.value = 0.35;
  out.connect(audio.destination);

  /** One note through a narrow band: a line of needles, or a clack. */
  const strike = (type: OscillatorType, frequency: number, band: number, at: number, lasts: number, loud: number): void => {
    const [osc, filter, gain] = [audio.createOscillator(), audio.createBiquadFilter(), audio.createGain()];
    osc.type = type;
    osc.frequency.value = frequency;
    filter.type = 'bandpass';
    filter.frequency.value = band;
    filter.Q.value = 1.2;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(loud, at + 0.01);
    gain.gain.setValueAtTime(loud, at + Math.max(0.011, lasts - 0.03));
    gain.gain.exponentialRampToValueAtTime(0.0001, at + lasts);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(out);
    osc.start(at);
    osc.stop(at + lasts + 0.02);
  };

  return {
    print(ms) {
      const from = audio.currentTime + 0.02;
      for (let line = 0; line * LINE_S < ms / 1000 - LINE_S / 2; line++) {
        const at = from + line * LINE_S;
        // (No two lines are alike: so many letters are on them.)
        strike('sawtooth', 168 + ((line * 5) % 4) * 7, 2100, at, LINE_S * (0.55 + 0.07 * ((line * 3) % 5)), 0.16);
        strike('square', 74, 480, at + LINE_S * 0.88, 0.035, 0.2);
      }
    },
    dispose() {
      void audio.close().catch(() => {});
    },
  };
}

/** 📠 One that prints for so long, ms, and is through with it. */
export function hearPrinter(ms: number): void {
  const sound = createPrinterSound();
  sound.print(ms);
  setTimeout(() => sound.dispose(), ms + 500);
}
