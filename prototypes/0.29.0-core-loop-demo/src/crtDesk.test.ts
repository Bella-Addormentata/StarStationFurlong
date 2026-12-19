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
