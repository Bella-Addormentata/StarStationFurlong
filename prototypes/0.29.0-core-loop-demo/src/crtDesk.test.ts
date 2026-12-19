import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { FURNITURE_DEFS } from './furniture';
import { CRT_DESK_APPS } from './crtDeskBuild';
import { CRT_SCREEN_H, CRT_SCREEN_W, LED_H, LED_W, crtClock, paintCrtLed, paintCrtScreen } from './crtDeskScreen';
import { dockScale } from './phoneDock';
import { PIXEL_ICONS } from './pixelFont';

/** A canvas stand-in that records what is filled. */
function recorder() {
  const rects: Array<{ x: number; y: number; w: number; h: number; fill: string }> = [];
  const images: number[][] = [];
  const surface = {
    fillStyle: '' as string | CanvasGradient | CanvasPattern,
    globalAlpha: 1,
    fillRect(x: number, y: number, w: number, h: number) { rects.push({ x, y, w, h, fill: String(this.fillStyle) }); },
    drawImage(_i: CanvasImageSource, x: number, y: number, w: number, h: number) { images.push([x, y, w, h]); },
  };
  return { surface, rects, images };
}

describe('the retro computer desk', () => {
  it('is a 2 × 1 floor piece whose player stands clear of it', () => {
    const def = FURNITURE_DEFS['computer-desk'];
    expect(def.footprint).toEqual({ w: 2, d: 1 });
    expect(def.wallMount).toBeUndefined();
    expect(def.device?.kind).toBe('deskComputer');
    // The stand-point is past the footprint's front edge, facing the desk.
    expect(def.device!.front.z).toBeGreaterThan(def.footprint!.d / 2);
    expect(def.device!.faceAngle).toBe(Math.PI);
  });

  it('lists PHONE LINK first and the three apps named for later after it', () => {
    expect(CRT_DESK_APPS.map((a) => a.id)).toEqual(['phone', 'video', 'market', 'rooms']);
    expect(CRT_DESK_APPS.filter((a) => a.installed).map((a) => a.id)).toEqual(['phone']);
    for (const a of CRT_DESK_APPS) expect(PIXEL_ICONS[a.icon]).toBeDefined();
  });

  it('paints the idle screen inside the canvas, with the wallpaper once it is loaded', () => {
    const { surface, rects, images } = recorder();
    paintCrtScreen(surface, { apps: CRT_DESK_APPS, app: null, docked: false, clock: '14:32', blink: true }, {} as CanvasImageSource);
    expect(rects.length).toBeGreaterThan(50);
    for (const r of rects) {
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.y).toBeGreaterThanOrEqual(0);
      expect(r.x + r.w).toBeLessThanOrEqual(CRT_SCREEN_W);
      expect(r.y + r.h).toBeLessThanOrEqual(CRT_SCREEN_H);
    }
    expect(images).toHaveLength(1);
  });

  it('paints the app in use, and never the wallpaper over it', () => {
    for (const app of CRT_DESK_APPS) {
      for (const docked of [false, true]) {
        const { surface, rects, images } = recorder();
        paintCrtScreen(surface, { apps: CRT_DESK_APPS, app: app.id, docked, clock: '09:05', blink: false }, {} as CanvasImageSource);
        expect(images).toHaveLength(0);
        for (const r of rects) {
          expect(r.x + r.w, app.id).toBeLessThanOrEqual(CRT_SCREEN_W);
          expect(r.y + r.h, app.id).toBeLessThanOrEqual(CRT_SCREEN_H);
        }
      }
    }
  });

  it('keeps the readout inside its panel', () => {
    const { surface, rects } = recorder();
    paintCrtLed(surface, true, '23:59');
    for (const r of rects) {
      expect(r.x + r.w).toBeLessThanOrEqual(LED_W);
      expect(r.y + r.h).toBeLessThanOrEqual(LED_H);
    }
  });

  it('keeps a 24-hour clock', () => {
    expect(crtClock(new Date(2026, 11, 19, 7, 4))).toBe('07:04');
    expect(crtClock(new Date(2026, 11, 19, 23, 59))).toBe('23:59');
  });

  it('scales the docked phone by whole numbers only', () => {
    expect(dockScale(200)).toBe(1);
    expect(dockScale(360)).toBe(2);
    expect(dockScale(700)).toBe(2);
    expect(dockScale(900)).toBe(3);
  });

  it("counts the Bank as off screen while another desk app hides the docked phone", () => {
    // main.ts cannot be imported (it starts the game): take the function out
    // and run it against stand-ins. Off screen is what wipes BACK UP's words.
    const main = readFileSync(fileURLToPath(new URL('./main.ts', import.meta.url)), 'utf8');
    const file = ts.createSourceFile('main.ts', main, ts.ScriptTarget.Latest, true);
    const fn = file.statements.find((x) => ts.isFunctionDeclaration(x) && x.name?.text === 'treasuryViewOnScreen');
    expect(fn).toBeDefined();
    const js = ts.transpileModule(fn!.getText(file), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
    const phone = new Set<string>();
    const list = (set: Set<string>) => ({ classList: { contains: (c: string) => set.has(c) } });
    const realm = vm.createContext({ document: { getElementById: (id: string) => (id === 'spacephone-container' ? list(phone) : null) } });
    const onScreen = vm.runInContext(`${js}\ntreasuryViewOnScreen;`, realm) as (v: unknown) => boolean;
    const view = list(new Set(['active']));
    phone.add('active');
    phone.add('docked');
    expect(onScreen(view)).toBe(true);
    phone.add('dock-hidden');
    expect(onScreen(view)).toBe(false);
    phone.delete('dock-hidden');
    phone.delete('active');
    expect(onScreen(view)).toBe(false);
  });
});

describe("the desk's pixel mouse pointer", () => {
  it('has three shapes, each drawn only in outline, fill and clear, with its hotspot on the art', async () => {
    const { CRT_CURSORS } = await import('./crtCursor');
    for (const [kind, art] of Object.entries(CRT_CURSORS)) {
      const w = art.rows[0]!.length;
      for (const row of art.rows) {
        expect(row.length, kind).toBe(w);
        expect(row, kind).toMatch(/^[o#.]+$/);
      }
      expect(art.hotspot.x).toBeLessThan(w);
      expect(art.hotspot.y).toBeLessThan(art.rows.length);
      // Small enough for every browser's pointer at four device pixels a cell.
      expect((w + 2) * 4).toBeLessThanOrEqual(128);
      expect((art.rows.length + 2) * 4).toBeLessThanOrEqual(128);
    }
    // The arrow's tip and the hand's fingertip are where they click.
    expect(CRT_CURSORS.arrow.rows[0]![0]).toBe('o');
    expect(CRT_CURSORS.hand.rows[0]![CRT_CURSORS.hand.hotspot.x]).toBe('o');
  });

  it('paints inside its size: halo, then outline, then fill', async () => {
    const { CRT_CURSORS, crtCursorSize, paintCrtCursor } = await import('./crtCursor');
    const art = CRT_CURSORS.arrow;
    const size = crtCursorSize(art, 2);
    expect(size).toEqual({ w: 28, h: 38 });
    const { surface, rects } = recorder();
    paintCrtCursor(surface, art, 2);
    expect(rects.length).toBeGreaterThan(0);
    for (const r of rects) {
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.y).toBeGreaterThanOrEqual(0);
      expect(r.x + r.w).toBeLessThanOrEqual(size.w);
      expect(r.y + r.h).toBeLessThanOrEqual(size.h);
    }
    const fills = [...new Set(rects.map((r) => r.fill))];
    expect(fills).toEqual(['rgba(242,154,46,0.3)', '#120801', '#f29a2e']);
    // The tip's outline cell sits one halo cell in.
    expect(rects).toContainEqual({ x: 2, y: 2, w: 2, h: 2, fill: '#120801' });
  });

  it("follows the page's own pointer: hand, text bar or arrow", async () => {
    const { crtCursorKind } = await import('./crtCursor');
    expect(crtCursorKind('pointer', false)).toBe('hand');
    expect(crtCursorKind('text', false)).toBe('text');
    expect(crtCursorKind('auto', true)).toBe('text');
    expect(crtCursorKind('auto', false)).toBe('arrow');
    expect(crtCursorKind('default', true)).toBe('arrow');
    expect(crtCursorKind('not-allowed', false)).toBe('arrow');
  });
});

describe('the pointer parked at the screen edge', () => {
  it('stops just inside the nearest edge, and stays put when already inside', async () => {
    const { parkOnScreen } = await import('./crtCursor');
    const W = 800;
    const H = 600;
    // Inside: untouched.
    expect(parkOnScreen(400, 300, W, H, 26, 32, 1)).toEqual({ x: 400, y: 300 });
    // Off each side, level with the middle: on that edge.
    expect(parkOnScreen(-50, 300, W, H, 26, 32, 1)).toEqual({ x: 1, y: 300 });
    expect(parkOnScreen(900, 300, W, H, 26, 32, 1)).toEqual({ x: 799, y: 300 });
    expect(parkOnScreen(400, -10, W, H, 26, 32, 1)).toEqual({ x: 400, y: 1 });
    expect(parkOnScreen(400, 700, W, H, 26, 32, 1)).toEqual({ x: 400, y: 599 });
  });

  it('follows a rounded corner instead of sitting in the clipped-off square', async () => {
    const { parkOnScreen } = await import('./crtCursor');
    const W = 800;
    const H = 600;
    for (const [x, y, cx, cy] of [[-100, -100, 26, 32], [900, -100, 774, 32], [-100, 700, 26, 568], [900, 700, 774, 568]]) {
      const p = parkOnScreen(x!, y!, W, H, 26, 32, 1);
      // On the corner's arc, one in from the edge.
      expect(Math.hypot((p.x - cx!) / 25, (p.y - cy!) / 31)).toBeCloseTo(1, 6);
      // And on the side of the centre the mouse is.
      expect(Math.sign(p.x - cx!)).toBe(Math.sign(x! - cx!));
      expect(Math.sign(p.y - cy!)).toBe(Math.sign(y! - cy!));
    }
    // Straight out from a corner's straight part: just its edge.
    expect(parkOnScreen(10, -40, W, H, 26, 32, 1).y).toBeGreaterThan(1);
    // A square screen has square corners.
    expect(parkOnScreen(-100, -100, W, H, 0, 0, 1)).toEqual({ x: 1, y: 1 });
  });
});
