// voiceGate.ts: what of an open microphone goes out.

import { describe, expect, it } from 'vitest';
import { HOLDS_FRAMES, VoiceGate, loudnessDb } from './voiceGate';

/** How many of so many frames, that loud, go out. */
const through = (gate: VoiceGate, frames: number, db: number, isOthersVoice = false): number =>
  Array.from({ length: frames }, () => gate.hears(db, isOthersVoice)).filter(Boolean).length;

describe('the voice gate', () => {
  it('measures loudness', () => {
    expect(loudnessDb(new Float32Array(960).fill(1))).toBeCloseTo(0);
    expect(loudnessDb(new Float32Array(960).fill(0.1))).toBeCloseTo(-20);
    expect(loudnessDb(new Float32Array(960))).toBeLessThan(-90);
  });
  it('lets a voice through, and the pauses in it, but not the quiet around it', () => {
    const gate = new VoiceGate();
    expect(through(gate, 200, -62)).toBe(0);
    expect(through(gate, 50, -30)).toBeGreaterThan(47);
    expect(through(gate, 20, -62)).toBe(20); // between two words
    expect(through(gate, 200, -62)).toBeLessThanOrEqual(HOLDS_FRAMES);
    expect(through(gate, 50, -62)).toBe(0);
  });
  it('does not open for a click', () => {
    const gate = new VoiceGate();
    through(gate, 100, -62);
    expect(through(gate, 1, -20) + through(gate, 20, -62)).toBe(0);
  });
  it('gets used to a fan', () => {
    const gate = new VoiceGate();
    through(gate, 50, -62);
    expect(through(gate, 1500, -46)).toBeGreaterThan(0); // at first it may be somebody
    expect(through(gate, 500, -46)).toBe(0);
    expect(through(gate, 50, -28)).toBeGreaterThan(40);
  });
  it('takes a louder voice while somebody comes out of the speakers', () => {
    const gate = new VoiceGate();
    through(gate, 100, -60);
    expect(through(gate, 50, -42, true)).toBe(0);
    expect(through(gate, 50, -25, true)).toBeGreaterThan(40);
  });
});
