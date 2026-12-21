import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BRIGHTNESS_DEFAULT, BRIGHTNESS_MAX, brightnessFactor, brightnessLevel, brightnessLinear, brightnessPercent, crtScreenKey,
  knobTurn, resetBrightnessForTest, setBrightness, stepBrightness, subscribeBrightness,
} from './crtBrightness';

const store = new Map<string, string>();
const fakeStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => { store.set(k, v); },
  removeItem: (k: string) => { store.delete(k); },
};

const deskA = crtScreenKey('desk-a', 'monitor', 'room-1');
const deskB = crtScreenKey('desk-b', 'monitor', 'room-1');
const helm = crtScreenKey('helm-1', 'helm', 'room-1');
const small = crtScreenKey('desk-a', 'monitor3', 'room-1');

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

  it('starts every tube as it was drawn before, at 100%', () => {
    for (const k of [deskA, deskB, helm, small]) expect(brightnessLevel(k)).toBe(BRIGHTNESS_DEFAULT);
    expect(brightnessFactor(BRIGHTNESS_DEFAULT)).toBe(1);
    expect(brightnessPercent(BRIGHTNESS_DEFAULT)).toBe(100);
  });

  it('turns one step down or up a click, and stops at either end', () => {
    expect(stepBrightness(deskA, -1)).toBe(BRIGHTNESS_DEFAULT - 1);
    expect(stepBrightness(deskA, 1)).toBe(BRIGHTNESS_DEFAULT);
    for (let i = 0; i < 20; i++) stepBrightness(deskA, -1);
    expect(brightnessLevel(deskA)).toBe(0);
    for (let i = 0; i < 20; i++) stepBrightness(deskA, 1);
    expect(brightnessLevel(deskA)).toBe(BRIGHTNESS_MAX);
  });

  it('keeps each monitor of each desk and helm its own', () => {
    stepBrightness(small, -1);
    stepBrightness(helm, 1);
    stepBrightness(deskB, -1);
    expect(brightnessLevel(small)).toBe(BRIGHTNESS_DEFAULT - 1);
    expect(brightnessLevel(helm)).toBe(BRIGHTNESS_DEFAULT + 1);
    expect(brightnessLevel(deskB)).toBe(BRIGHTNESS_DEFAULT - 1);
    expect(brightnessLevel(deskA)).toBe(BRIGHTNESS_DEFAULT);
  });

  it('keeps the same desk id in two rooms apart (every room\'s first desk is inv-computer-desk-1)', () => {
    const here = crtScreenKey('inv-computer-desk-1', 'monitor', 'room-1');
    const there = crtScreenKey('inv-computer-desk-1', 'monitor', 'room-2');
    expect(here).not.toBe(there);
    stepBrightness(here, -1);
    expect(brightnessLevel(there)).toBe(BRIGHTNESS_DEFAULT);
    // Unless told, the key is the room the player is in (main.ts's __ssfRoomId).
    vi.stubGlobal('__ssfRoomId', 'room-2');
    expect(crtScreenKey('inv-computer-desk-1', 'monitor')).toBe(there);
  });

  it('remembers each monitor under its own key, and ignores a broken one', () => {
    setBrightness(small, 2);
    setBrightness(helm, 7);
    expect([...store.keys()].sort()).toEqual([`ssf-crt-brightness:${small}`, `ssf-crt-brightness:${helm}`].sort());
    resetBrightnessForTest();
    expect(brightnessLevel(small)).toBe(2);
    expect(brightnessLevel(helm)).toBe(7);
    store.set(`ssf-crt-brightness:${deskA}`, '99');
    store.set(`ssf-crt-brightness:${deskB}`, 'loud');
    store.set(`ssf-crt-brightness:${small}`, '');
    resetBrightnessForTest();
    expect(brightnessLevel(deskA)).toBe(BRIGHTNESS_MAX);
    expect(brightnessLevel(deskB)).toBe(BRIGHTNESS_DEFAULT);
    expect(brightnessLevel(small)).toBe(BRIGHTNESS_DEFAULT);
  });

  it('writes only the monitor turned, so another game turning another monitor is not undone', () => {
    setBrightness(deskA, 3);
    // Another tab turns the helm, writing its own key alone.
    store.set(`ssf-crt-brightness:${helm}`, '8');
    setBrightness(deskA, 4);
    expect(store.get(`ssf-crt-brightness:${helm}`)).toBe('8');
  });

  it('takes another tab\'s turn of a monitor it has read, with nothing subscribed', () => {
    type OnStorage = (e: { key: string | null }) => void;
    const win: { onStorage: OnStorage | null; addEventListener: (type: string, fn: OnStorage) => void; removeEventListener: () => void } = {
      onStorage: null,
      addEventListener: (type, fn) => { if (type === 'storage') win.onStorage = fn; },
      removeEventListener: () => { win.onStorage = null; },
    };
    vi.stubGlobal('window', win);
    resetBrightnessForTest();
    expect(brightnessLevel(helm)).toBe(BRIGHTNESS_DEFAULT);
    const onStorage = win.onStorage;
    if (!onStorage) throw new Error('no storage listener after the first read');
    store.set(`ssf-crt-brightness:${helm}`, '2');
    onStorage({ key: `ssf-crt-brightness:${helm}` });
    expect(brightnessLevel(helm)).toBe(2);
    // Someone else's key, and a monitor never read here, are left alone.
    store.set(`ssf-crt-brightness:${deskA}`, '1');
    onStorage({ key: `ssf-crt-brightness:${deskA}` });
    onStorage({ key: 'ssf-something-else' });
    expect(brightnessLevel(deskA)).toBe(1);
    const heard = vi.fn();
    subscribeBrightness(heard);
    store.set(`ssf-crt-brightness:${deskA}`, '5');
    onStorage({ key: `ssf-crt-brightness:${deskA}` });
    expect(heard).toHaveBeenCalledTimes(1);
    expect(brightnessLevel(deskA)).toBe(5);
  });

  it('tells listeners of a change only', () => {
    const heard = vi.fn();
    const off = subscribeBrightness(heard);
    stepBrightness(helm, 1);
    setBrightness(helm, BRIGHTNESS_DEFAULT + 1);
    expect(heard).toHaveBeenCalledTimes(1);
    off();
    stepBrightness(helm, 1);
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it('maps a level to the picture, the tube in the room, the pointer and a percentage', () => {
    expect(brightnessFactor(0)).toBe(0.4);
    expect(brightnessFactor(BRIGHTNESS_MAX)).toBe(1.2);
    expect(brightnessPercent(0)).toBe(40);
    expect(brightnessPercent(BRIGHTNESS_MAX)).toBe(120);
    // The room's tube is multiplied in linear light: the screen's change, decoded.
    expect(brightnessLinear(BRIGHTNESS_DEFAULT)).toBe(1);
    expect(brightnessLinear(0)).toBeCloseTo(Math.pow(0.4, 2.2), 6);
    expect(brightnessLinear(3)).toBeLessThan(brightnessFactor(3));
    expect(knobTurn(0)).toBe(-135);
    expect(knobTurn(BRIGHTNESS_MAX)).toBe(135);
    expect(knobTurn(BRIGHTNESS_MAX / 2)).toBe(0);
  });
});
