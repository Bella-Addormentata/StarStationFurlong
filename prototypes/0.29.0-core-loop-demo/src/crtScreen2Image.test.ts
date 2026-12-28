import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SCREEN2_MODES, nextScreen2Mode, resetScreen2ForTest, screen2ImageId, screen2Mode, setScreen2Image, setScreen2Mode, subscribeScreen2Mode } from './crtScreen2';
import { fitInside, imageWaitText, paintScreen2Image, pickShown, resetScreen2ImageForTest } from './crtScreen2Image';
import { addShot, memoryRollStore, removeShot, setCaption, setRollStoreForTest } from './filmRoll';
import { DISPLAY_APPS, SETTINGS_OPTIONS } from './crtSettingsApp';
import { PIXEL_ICONS, pixelTextWidth } from './pixelFont';

describe('a photo on the second monitor', () => {
  afterEach(() => resetScreen2ForTest());

  it('IMAGE is one of the things SHOW steps through, before OFF', () => {
    expect(SCREEN2_MODES).toContain('image');
    expect(SCREEN2_MODES.indexOf('image')).toBe(SCREEN2_MODES.indexOf('off') - 1);
    setScreen2Mode('radar');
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
    expect(DISPLAY_APPS).toEqual(['maps', 'chat', 'call', 'market', 'clock']);
    expect(SETTINGS_OPTIONS.find((o) => o.id === 'displays')?.label).toBe('DISPLAYS');
    const icon = PIXEL_ICONS.displays;
    expect(icon.w).toBe(16);
    expect(icon.h).toBe(16);
    for (const row of icon.rows) expect(row).toMatch(/^[.#+]{16}$/);
  });
});

describe('IMAGE painting a photo', () => {
  /** A photo decode the test lets finish when it likes. */
  type Decode = { tag: string; finish(): void; fail(): void };
  let decodes: Decode[];
  /** Decode at once (true) or wait for the test (false). */
  let decodeAtOnce: boolean;

  beforeEach(() => {
    decodes = [];
    decodeAtOnce = true;
    setRollStoreForTest(memoryRollStore());
    // A canvas stand-in: what is drawn on it remembers which photo it was.
    vi.stubGlobal('document', {
      createElement: () => {
        const canvas: { width: number; height: number; tag?: string; getContext(): unknown } = {
          width: 0,
          height: 0,
          getContext: () => ({
            imageSmoothingEnabled: false,
            imageSmoothingQuality: 'low',
            drawImage: (bitmap: { tag: string }) => {
              canvas.tag = bitmap.tag;
            },
            getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
            putImageData: () => {},
          }),
        };
        return canvas;
      },
    });
    // The photo's "pixels" are its blob's text: the shot's name.
    vi.stubGlobal('createImageBitmap', async (blob: Blob) => {
      const tag = await blob.text();
      const bitmap = { tag, width: 640, height: 480, close: () => {} };
      if (decodeAtOnce) {
        if (tag === 'broken') throw new Error('not a picture');
        return bitmap;
      }
      return new Promise((resolve, reject) => {
        decodes.push({ tag, finish: () => resolve(bitmap), fail: () => reject(new Error('not a picture')) });
      });
    });
  });

  afterEach(() => {
    resetScreen2ImageForTest();
    resetScreen2ForTest();
    setRollStoreForTest(null);
    vi.unstubAllGlobals();
  });

  /** Let the roll's reads and the decodes run. */
  const settle = async () => {
    for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
  };

  /** Paint IMAGE once: which photo it drew, if any, and how much text. */
  const paint = () => {
    const drawn: string[] = [];
    let rects = 0;
    paintScreen2Image(
      {
        fillStyle: '',
        globalAlpha: 1,
        fillRect: () => {
          rects++;
        },
        drawImage: (image) => {
          drawn.push((image as unknown as { tag: string }).tag);
        },
      },
      { x: 2, y: 13, w: 252, h: 177 },
    );
    return { drawn, rects };
  };

  const shoot = (name: string, ts: number) =>
    addShot({ jpeg: new Blob([name], { type: 'image/jpeg' }), width: 640, height: 480, roomId: 'r', roomName: 'Room' }, ts);

  it('says to take a photo while the roll is empty', async () => {
    setScreen2Mode('image');
    paint();
    await settle();
    const { drawn, rects } = paint();
    expect(drawn).toEqual([]);
    expect(rects).toBeGreaterThan(20);
  });

  it('a later pick wins over a slow earlier one', async () => {
    const a = await shoot('A', 1000);
    const b = await shoot('B', 2000);
    decodeAtOnce = false;
    setScreen2Image(a.id);
    paint();
    await settle();
    expect(decodes.map((d) => d.tag)).toEqual(['A']);
    setScreen2Image(b.id);
    await settle();
    expect(decodes.map((d) => d.tag)).toEqual(['A', 'B']);
    // B comes back first, then the slow A: A is dropped.
    decodes[1]!.finish();
    await settle();
    decodes[0]!.finish();
    await settle();
    expect(paint().drawn).toEqual(['B']);
  });

  it('shows the newest once the picked photo goes from the roll', async () => {
    const a = await shoot('A', 1000);
    await shoot('B', 2000);
    setScreen2Image(a.id);
    paint();
    await settle();
    expect(paint().drawn).toEqual(['A']);
    await removeShot(a.id);
    await settle();
    expect(paint().drawn).toEqual(['B']);
  });

  it('draws a photo once and paints it from then on, through changes that keep it', async () => {
    const a = await shoot('A', 1000);
    const calls = vi.fn();
    const decode = globalThis.createImageBitmap;
    vi.stubGlobal('createImageBitmap', (blob: Blob) => {
      calls();
      return decode(blob);
    });
    setScreen2Image(a.id);
    paint();
    await settle();
    for (let i = 0; i < 5; i++) expect(paint().drawn).toEqual(['A']);
    // A caption or SHOW coming round again keeps the same photo up.
    await setCaption(a.id, 'the cupola');
    setScreen2Mode('off');
    setScreen2Mode('image');
    await settle();
    expect(paint().drawn).toEqual(['A']);
    expect(calls).toHaveBeenCalledTimes(1);
  });

  it("says so when a photo won't decode, and moves on to the next pick", async () => {
    const bad = await shoot('broken', 1000);
    const good = await shoot('G', 2000);
    setScreen2Image(bad.id);
    paint();
    await settle();
    const failed = paint();
    expect(failed.drawn).toEqual([]);
    expect(failed.rects).toBeGreaterThan(20);
    setScreen2Image(good.id);
    await settle();
    expect(paint().drawn).toEqual(['G']);
  });
});
