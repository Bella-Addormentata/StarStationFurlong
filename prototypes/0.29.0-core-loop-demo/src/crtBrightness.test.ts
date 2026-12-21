import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BRIGHTNESS_DEFAULT, BRIGHTNESS_MAX, brightnessFactor, brightnessLevel, brightnessPercent, knobTurn,
  resetBrightnessForTest, setBrightness, stepBrightness, subscribeBrightness,
} from './crtBrightness';

const store = new Map<string, string>();
const fakeStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => { store.set(k, v); },
  removeItem: (k: string) => { store.delete(k); },
};

describe('CRT brightness knobs', () => {
  beforeEach(() => {
    store.clear();
    vi.stubGlobal('localStorage', fakeStorage);
    resetBrightnessForTest();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    resetBrightnessForTest();
  });

  it('starts every tube as it was drawn before, the knobs half way up', () => {
    for (const id of ['monitor', 'monitor2', 'monitor5', 'helm'] as const) expect(brightnessLevel(id)).toBe(BRIGHTNESS_DEFAULT);
    expect(brightnessFactor(BRIGHTNESS_DEFAULT)).toBe(1);
  });

  it('turns one step down or up a click, and stops at either end', () => {
    expect(stepBrightness('monitor', -1)).toBe(BRIGHTNESS_DEFAULT - 1);
    expect(stepBrightness('monitor', 1)).toBe(BRIGHTNESS_DEFAULT);
    for (let i = 0; i < 20; i++) stepBrightness('monitor', -1);
    expect(brightnessLevel('monitor')).toBe(0);
    for (let i = 0; i < 20; i++) stepBrightness('monitor', 1);
    expect(brightnessLevel('monitor')).toBe(BRIGHTNESS_MAX);
  });

  it('keeps each monitor its own', () => {
    stepBrightness('monitor3', -1);
    stepBrightness('helm', 1);
    expect(brightnessLevel('monitor3')).toBe(BRIGHTNESS_DEFAULT - 1);
    expect(brightnessLevel('helm')).toBe(BRIGHTNESS_DEFAULT + 1);
    expect(brightnessLevel('monitor')).toBe(BRIGHTNESS_DEFAULT);
  });

  it('remembers the knobs in this browser, and ignores a broken record', () => {
    setBrightness('monitor2', 2);
    resetBrightnessForTest();
    expect(brightnessLevel('monitor2')).toBe(2);
    store.set('ssf-crt-brightness', '{"monitor":99,"helm":"loud","monitor4":-3}');
    resetBrightnessForTest();
    expect(brightnessLevel('monitor')).toBe(BRIGHTNESS_MAX);
    expect(brightnessLevel('helm')).toBe(BRIGHTNESS_DEFAULT);
    expect(brightnessLevel('monitor4')).toBe(0);
    store.set('ssf-crt-brightness', 'not json');
    resetBrightnessForTest();
    expect(brightnessLevel('monitor')).toBe(BRIGHTNESS_DEFAULT);
  });

  it('tells listeners of a change only', () => {
    const heard = vi.fn();
    const off = subscribeBrightness(heard);
    stepBrightness('helm', 1);
    setBrightness('helm', BRIGHTNESS_DEFAULT + 1);
    expect(heard).toHaveBeenCalledTimes(1);
    off();
    stepBrightness('helm', 1);
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it('maps a level to the picture, the pointer and a percentage', () => {
    expect(brightnessFactor(0)).toBe(0.4);
    expect(brightnessFactor(BRIGHTNESS_MAX)).toBe(1.2);
    expect(knobTurn(0)).toBe(-135);
    expect(knobTurn(BRIGHTNESS_MAX)).toBe(135);
    expect(knobTurn(BRIGHTNESS_MAX / 2)).toBe(0);
    expect(brightnessPercent(BRIGHTNESS_MAX)).toBe(100);
    expect(brightnessPercent(BRIGHTNESS_DEFAULT)).toBe(75);
  });
});
