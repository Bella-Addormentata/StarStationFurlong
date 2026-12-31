/**
 * 🎙️ The voice gate of an open microphone: it lets through what is somebody speaking, and nothing in between. So a space walker on the radio
 * (radioHere.ts) sends no hum of their fan to everybody all the time.
 *
 * It learns how loud it is around the player when nobody speaks, and opens for what is clearly louder than that. While a voice comes out
 * of the player's own speakers it takes more, so that this one doesn't go out again.
 *
 * Pure. Pinned by voiceGate.test.ts.
 */

/** One frame lasts 20 ms. */
const FRAMES_A_SECOND = 50;
/** Nothing quieter than this is a voice, dB (0 is the loudest there can be). */
const LEAST = -52;
/** A voice is so much louder than what is around the player, dB, and so much more while somebody comes out of the speakers. */
const OVER = 9;
const OVER_VOICES = 14;
/** It opens after so many loud frames in a row (a click is one), and shuts so long after the last. */
const OPENS_AFTER = 2;
export const HOLDS_FRAMES = 0.6 * FRAMES_A_SECOND;
/** What came just before it opened goes out as well, so many frames: the start of a word is quiet. */
export const EARLY_FRAMES = 6;

export function loudnessDb(samples: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
  return 10 * Math.log10(sum / Math.max(1, samples.length) + 1e-10);
}

export class VoiceGate {
  /** How loud it is around the player, dB. */
  private floor = -60;
  private loud = 0;
  private open = 0;

  /** The next frame: does it go out? */
  hears(db: number, isOthersVoice: boolean): boolean {
    // (Down to what is quieter at once, and up to what stays louder over many seconds.)
    this.floor += (db - this.floor) * (db < this.floor ? 0.25 : 0.0015);
    this.floor = Math.min(-34, Math.max(-75, this.floor));
    const isLoud = db > Math.max(LEAST, this.floor + OVER + (isOthersVoice ? OVER_VOICES : 0));
    this.loud = isLoud ? this.loud + 1 : 0;
    if (this.loud >= OPENS_AFTER || (isLoud && this.open > 0)) this.open = HOLDS_FRAMES;
    else if (this.open > 0) this.open--;
    return this.open > 0;
  }
  shut(): void {
    this.loud = this.open = 0;
  }
}
