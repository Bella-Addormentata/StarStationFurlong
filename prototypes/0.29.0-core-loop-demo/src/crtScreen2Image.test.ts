import { afterEach, describe, expect, it } from 'vitest';
import { SCREEN2_MODES, nextScreen2Mode, resetScreen2ForTest, screen2ImageId, screen2Mode, setScreen2Image, setScreen2Mode, subscribeScreen2Mode } from './crtScreen2';
import { fitInside, imageWaitText, pickShown } from './crtScreen2Image';
import { DISPLAY_APPS, SETTINGS_OPTIONS } from './crtSettingsApp';
import { PIXEL_ICONS, pixelTextWidth } from './pixelFont';

describe('a photo on the second monitor', () => {
  afterEach(() => resetScreen2ForTest());

  it('IMAGE is one of the things SHOW steps through, before OFF', () => {
    expect(SCREEN2_MODES).toContain('image');
    expect(SCREEN2_MODES.indexOf('image')).toBe(SCREEN2_MODES.indexOf('off') - 1);
    setScreen2Mode('clock');
    expect(nextScreen2Mode()).toBe('image');
    expect(nextScreen2Mode()).toBe('off');
  });

  it('picking a photo shows it, and SHOW and SETTINGS hear of it', () => {
    expect(screen2ImageId()).toBeNull();
    let heard = 0;
    subscribeScreen2Mode(() => heard++);
    setScreen2Image('mk3f2-abc123');
    expect(screen2ImageId()).toBe('mk3f2-abc123');
    expect(screen2Mode()).toBe('image');
    expect(heard).toBe(1);
    // Another app keeps the pick for when IMAGE comes round again.
    setScreen2Mode('maps');
    expect(screen2ImageId()).toBe('mk3f2-abc123');
    // Not a photo's id: ignored.
    setScreen2Image('');
    setScreen2Image('x'.repeat(201));
    setScreen2Image(42 as never);
    expect(screen2ImageId()).toBe('mk3f2-abc123');
    expect(screen2Mode()).toBe('maps');
    expect(heard).toBe(2);
  });

  it('shows the picked photo while it is on the roll, else the newest, else none', () => {
    const roll = [{ id: 'new' }, { id: 'mid' }, { id: 'old' }];
    expect(pickShown(roll, 'mid')?.id).toBe('mid');
    expect(pickShown(roll, null)?.id).toBe('new');
    expect(pickShown(roll, 'gone')?.id).toBe('new');
    expect(pickShown([], 'mid')).toBeNull();
    expect(pickShown([], null)).toBeNull();
  });

  it('fits a picture whole inside the screen, centred, in whole pixels', () => {
    const box = { w: 252, h: 177 };
    // A 4:3 shot is as tall as the screen, with bars at the sides.
    expect(fitInside(640, 480, box)).toEqual({ x: 8, y: 0, w: 236, h: 177 });
    // A portrait shot too.
    const tall = fitInside(480, 640, box);
    expect(tall.h).toBe(177);
    expect(tall.w).toBe(133);
    expect(tall.x).toBe(Math.floor((252 - 133) / 2));
    // A wide one is as wide as the screen.
    expect(fitInside(1600, 400, box)).toEqual({ x: 0, y: 57, w: 252, h: 63 });
    // A tiny one is drawn up to the screen's size.
    expect(fitInside(64, 48, box).h).toBe(177);
    for (const [w, h] of [[1, 1000], [1000, 1], [3, 7], [252, 177]] as const) {
      const f = fitInside(w, h, box);
      expect(f.w).toBeGreaterThanOrEqual(1);
      expect(f.h).toBeGreaterThanOrEqual(1);
      expect(f.x + f.w).toBeLessThanOrEqual(box.w);
      expect(f.y + f.h).toBeLessThanOrEqual(box.h);
    }
    expect(fitInside(0, 480, box)).toEqual({ x: 0, y: 0, w: 0, h: 0 });
    expect(fitInside(Number.NaN, 480, box)).toEqual({ x: 0, y: 0, w: 0, h: 0 });
  });

  it('says what it waits for in lines that fit the screen', () => {
    expect(imageWaitText('empty')[0]).toBe('NO PHOTOS YET');
    expect(imageWaitText('bad').join(' ')).toMatch(/SETTINGS ▸ DISPLAYS/);
    expect(imageWaitText('loading')).toEqual(['DEVELOPING…']);
    for (const s of ['empty', 'bad', 'loading'] as const) {
      for (const line of imageWaitText(s)) expect(pixelTextWidth(line)).toBeLessThanOrEqual(252);
    }
  });
});

describe('SETTINGS ▸ DISPLAYS', () => {
  it('lists the second monitor’s apps; IMAGE is a row of photos of its own', () => {
    expect(DISPLAY_APPS).toEqual(['maps', 'chat', 'call', 'clock']);
    expect(SETTINGS_OPTIONS.find((o) => o.id === 'displays')?.label).toBe('DISPLAYS');
    const icon = PIXEL_ICONS.displays;
    expect(icon.w).toBe(16);
    expect(icon.h).toBe(16);
    for (const row of icon.rows) expect(row).toMatch(/^[.#+]{16}$/);
  });
});
