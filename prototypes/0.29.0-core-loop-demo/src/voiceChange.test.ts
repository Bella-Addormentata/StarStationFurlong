import { describe, expect, it } from 'vitest';
import { DEFAULT_VOICE, FRAME_SAMPLES, VOICES, VOICE_WORKLET_SOURCE, cleanVoice, voiceSettings } from './voiceChange';

describe('the call voices (Dorkmo 2026-12-19: "Low voice high voice etc.")', () => {
  it('offer PLAIN, LOW, HIGH and TUNED, a new fox starting lightly tuned', () => {
    expect(VOICES.map((v) => v.name)).toEqual(['PLAIN', 'LOW', 'HIGH', 'TUNED']);
    expect(DEFAULT_VOICE).toBe('tuned');
    for (const v of VOICES) expect(v.blurb.length).toBeGreaterThan(0);
  });

  it('read back only a voice on the list', () => {
    expect(cleanVoice('low')).toBe('low');
    expect(cleanVoice('plain')).toBe('plain');
    expect(cleanVoice('robot')).toBe(DEFAULT_VOICE);
    expect(cleanVoice(null)).toBe(DEFAULT_VOICE);
  });

  it('move LOW and HIGH three notes, leave PLAIN untouched and keep TUNED at its own pitch', () => {
    expect(12 * Math.log2(voiceSettings('low').ratio)).toBeCloseTo(-3, 6);
    expect(12 * Math.log2(voiceSettings('high').ratio)).toBeCloseTo(3, 6);
    expect(voiceSettings('plain')).toMatchObject({ mode: 'shift', ratio: 1, sync: false });
    expect(voiceSettings('tuned')).toMatchObject({ mode: 'tuned', ratio: 1 });
  });

  it('send 20 ms frames and register the three sound processors', () => {
    expect(FRAME_SAMPLES).toBe(960);
    for (const name of ['ssf-voice-changer', 'ssf-voice-tap', 'ssf-voice-player']) {
      expect(VOICE_WORKLET_SOURCE).toContain(`registerProcessor('${name}'`);
    }
  });
});
