/** ⌖ The docking scope's pixels (dockScope.ts). */
import { describe, expect, it } from 'vitest';
import { AMBER } from './crtDeskScreen';
import { circlePixels, paintDockScope, ringRadius, type ScopeRect, type ScopeView } from './dockScope';

/** The rectangles drawn, as far as the scope uses a canvas. */
function paint(rect: ScopeRect, view: ScopeView) {
  const rects: Array<{ x: number; y: number; w: number; h: number; fill: string }> = [];
  paintDockScope({
    fillStyle: '#000' as string | CanvasGradient | CanvasPattern,
    globalAlpha: 1,
    fillRect(x: number, y: number, w: number, h: number) { rects.push({ x, y, w, h, fill: String(this.fillStyle) }); },
  }, rect, view);
  return rects;
}
const BIG: ScopeRect = { x: 0, y: 0, w: 190, h: 130 };
const TUBE: ScopeRect = { x: 26, y: 18, w: 226, h: 140 };
const port = (over: Partial<NonNullable<ScopeView['port']>> = {}): ScopeView['port'] => ({ near: 0.5, dx: 0, dy: 0, shut: false, ...over });
const view = (over: Partial<ScopeView> = {}): ScopeView => ({ port: port(), drift: 0, corners: ['', '', '', ''], ...over });

describe('the docking scope', () => {
  it('keeps every pixel inside its frame, wherever the port is and however long the words', () => {
    const long = 'A VERY LONG LINE OF WORDS THAT CANNOT FIT';
    for (const rect of [BIG, TUBE]) {
      for (const v of [
        view(),
        view({ port: null }),
        view({ port: port({ near: 1, shut: true }) }),
        view({ port: port({ near: 1, dx: 1, dy: -1 }), drift: 7.3 }),
        view({ port: port({ near: 0, dx: -9, dy: 9 }) }),
        view({ corners: [long, long, long, long] }),
      ]) {
        const rects = paint(rect, v);
        expect(rects.length).toBeGreaterThan(50);
        for (const r of rects) {
          expect(r.x).toBeGreaterThanOrEqual(rect.x);
          expect(r.y).toBeGreaterThanOrEqual(rect.y);
          expect(r.x + r.w).toBeLessThanOrEqual(rect.x + rect.w);
          expect(r.y + r.h).toBeLessThanOrEqual(rect.y + rect.h);
        }
      }
    }
  });

  it('grows the port\'s ring as the ship comes in, always inside the scope', () => {
    const half = 65;
    const sizes = [0, 0.1, 0.3, 0.55, 0.9, 1].map((n) => ringRadius(n, half));
    expect([...sizes].sort((a, b) => a - b)).toEqual(sizes);
    expect(new Set(sizes).size).toBe(sizes.length);
    expect(sizes[0]).toBe(2);
    expect(ringRadius(5, half)).toBe(sizes[5]);
    expect(ringRadius(-1, half)).toBe(2);
    expect(sizes[5]).toBeLessThan(half);
  });

  it('draws a round ring: the same pixels turned about its middle', () => {
    for (const r of [1, 2, 7, 30, 52]) {
      const at = new Set(circlePixels(r).map(([x, y]) => `${x},${y}`));
      for (const key of at) {
        const [x, y] = key.split(',').map(Number);
        expect(at.has(`${-y},${x}`.replace('-0', '0')), `${r}: ${key}`).toBe(true);
        expect(Math.abs(Math.hypot(x, y) - r)).toBeLessThan(0.75);
      }
    }
  });

  it('shows docked apart from close, and nothing to line up with apart from both', () => {
    const drawn = (v: ScopeView) => JSON.stringify(paint(BIG, v));
    const shut = drawn(view({ port: port({ near: 1, shut: true }) }));
    const close = drawn(view({ port: port({ near: 1 }) }));
    const none = drawn(view({ port: null }));
    expect(new Set([shut, close, none]).size).toBe(3);
    // The ring sits off the cross while the nose points elsewhere.
    const hot = (v: ScopeView) => paint(BIG, v).filter((r) => r.fill === AMBER.hot).map((r) => r.x);
    const mid = (xs: number[]) => (Math.min(...xs) + Math.max(...xs)) / 2;
    expect(mid(hot(view()))).toBe(95);
    expect(mid(hot(view({ port: port({ dx: 0.5 }) })))).toBeGreaterThan(120);
    expect(mid(hot(view({ port: port({ dx: -0.5 }) })))).toBeLessThan(70);
  });

  it('moves its stars only while the ship is under way', () => {
    const drawn = (drift: number) => JSON.stringify(paint(BIG, view({ drift })));
    expect(drawn(0)).toBe(drawn(0));
    expect(drawn(1)).not.toBe(drawn(2));
  });
});
