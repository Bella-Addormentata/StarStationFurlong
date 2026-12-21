/**
 * 🖥🪟 The desk's terminal drawn on the big monitor's glass in the room
 * (crtGlass.ts, crtDeskUI.ts, phoneDock.ts).
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { GLASS_MAX_W, GLASS_MIN_W, applyQuad, deskView, glassLayoutWidth, quadConvex, quadMatrix3d, setDeskView, unapplyMatrix3d, type PagePoint } from './crtGlass';
import { dockPhone, setDockFrame, setPhoneDockHost, undockPhone } from './phoneDock';

const close = (a: PagePoint | null, b: PagePoint) => {
  expect(a).not.toBeNull();
  expect(a!.x).toBeCloseTo(b.x, 6);
  expect(a!.y).toBeCloseTo(b.y, 6);
};

describe('the terminal on the glass', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('finds the element point under a page point, the glass at a slant (MAPS picks and drags by it)', () => {
    const q = [{ x: 410, y: 240 }, { x: 860, y: 270 }, { x: 830, y: 560 }, { x: 430, y: 600 }];
    const t = quadMatrix3d(800, 600, q)!;
    for (const [x, y] of [[0, 0], [800, 0], [400, 300], [123, 456], [799, 599]] as const) {
      const page = applyQuad(800, 600, q, x, y)!;
      close(unapplyMatrix3d(t, page.x, page.y), { x, y });
    }
    // Not a matrix3d, or nothing to undo: null.
    expect(unapplyMatrix3d('none', 1, 2)).toBeNull();
    expect(unapplyMatrix3d('matrix3d(0,0,0,0,0,0,0,0,0,0,1,0,0,0,0,1)', 1, 2)).toBeNull();
  });

  it('carries the corners onto the glass, as a camera sees it at a slant too', () => {
    const w = 520;
    const h = 386;
    for (const q of [
      // Square on.
      [{ x: 400, y: 200 }, { x: 800, y: 200 }, { x: 800, y: 497 }, { x: 400, y: 497 }],
      // From a little to the left and above: one side nearer, the top wider.
      [{ x: 431, y: 222 }, { x: 842, y: 236 }, { x: 836, y: 520 }, { x: 437, y: 509 }],
      // Turned a little.
      [{ x: 300, y: 150 }, { x: 700, y: 180 }, { x: 680, y: 480 }, { x: 280, y: 450 }],
    ]) {
      expect(quadMatrix3d(w, h, q)).toMatch(/^matrix3d\(/);
      close(applyQuad(w, h, q, 0, 0), q[0]!);
      close(applyQuad(w, h, q, w, 0), q[1]!);
      close(applyQuad(w, h, q, w, h), q[2]!);
      close(applyQuad(w, h, q, 0, h), q[3]!);
    }
    // Square on, the middle is the middle.
    close(applyQuad(w, h, [{ x: 400, y: 200 }, { x: 800, y: 200 }, { x: 800, y: 497 }, { x: 400, y: 497 }], w / 2, h / 2), { x: 600, y: 348.5 });
  });

  it('draws nothing on a picture that is no rectangle seen from in front', () => {
    // Folded (two corners swapped), flat, a corner missing, not a number.
    expect(quadMatrix3d(500, 400, [{ x: 0, y: 0 }, { x: 100, y: 100 }, { x: 100, y: 0 }, { x: 0, y: 100 }])).toBeNull();
    expect(quadMatrix3d(500, 400, [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 200, y: 0 }, { x: 300, y: 0 }])).toBeNull();
    expect(quadMatrix3d(500, 400, [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }])).toBeNull();
    expect(quadMatrix3d(500, 400, [{ x: Number.NaN, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }])).toBeNull();
    expect(quadMatrix3d(0, 400, [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }])).toBeNull();
    expect(quadConvex([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }])).toBe(true);
    // Seen from behind (mirrored): convex, but its back.
    const behind = [{ x: 100, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 100 }, { x: 100, y: 100 }];
    expect(quadConvex(behind)).toBe(true);
    expect(quadMatrix3d(500, 400, behind)).toBeNull();
  });

  it('lays the terminal out a third again as wide as the glass looks, within sizes its apps fit', () => {
    expect(glassLayoutWidth(450)).toBe(600);
    expect(glassLayoutWidth(200)).toBe(GLASS_MIN_W);
    expect(glassLayoutWidth(5000)).toBe(GLASS_MAX_W);
    expect(glassLayoutWidth(Number.NaN)).toBe(GLASS_MIN_W);
    expect(glassLayoutWidth(-3)).toBe(GLASS_MIN_W);
  });

  it('in the room unless this browser picked FULL SCREEN', () => {
    expect(deskView()).toBe('room');
    const kept = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) });
    expect(deskView()).toBe('room');
    setDeskView('screen');
    expect(kept.get('ssf-desk-view')).toBe('screen');
    expect(deskView()).toBe('screen');
    setDeskView('room');
    expect(deskView()).toBe('room');
    kept.set('ssf-desk-view', 'tv');
    expect(deskView()).toBe('room');
  });
});

describe('the docked phone on the glass', () => {
  afterEach(() => {
    setDockFrame(null);
    vi.unstubAllGlobals();
  });

  const stage = () => {
    const classes = new Set<string>();
    const vars = new Map<string, string>();
    const container = {
      classList: {
        add: (...c: string[]) => c.forEach((x) => classes.add(x)),
        remove: (...c: string[]) => c.forEach((x) => classes.delete(x)),
        contains: (c: string) => classes.has(c),
      },
      style: { setProperty: (k: string, v: string) => vars.set(k, v), removeProperty: (k: string) => vars.delete(k) },
    };
    vi.stubGlobal('document', { getElementById: (id: string) => (id === 'spacephone-container' ? container : null) });
    vi.stubGlobal('MutationObserver', class { observe(): void {} disconnect(): void {} });
    setPhoneDockHost({ open: () => { classes.add('active'); }, close: () => { classes.delete('active'); } });
    const slot = { getBoundingClientRect: () => ({ left: 300, top: 200, width: 400, height: 400 }) } as unknown as HTMLElement;
    return { vars, slot };
  };

  it('is drawn through the terminal’s own transform, over the slot as the terminal lays it out', () => {
    const s = stage();
    let frame: { x: number; y: number; w: number; h: number; transform: string } | null = { x: 124, y: 70, w: 368, h: 253, transform: 'matrix3d(1,0,0,0,0,1,0,0,0,0,1,0,40,50,0,1)' };
    setDockFrame(() => frame);
    expect(dockPhone(s.slot, () => {})).toBe(true);
    expect(s.vars.get('--dock-x')).toBe('0px');
    expect(s.vars.get('--dock-scale')).toBe('1');
    expect(s.vars.get('--dock-w')).toBe('368px');
    expect(s.vars.get('--dock-glass')).toBe('matrix3d(1,0,0,0,0,1,0,0,0,0,1,0,40,50,0,1) translate(124px, 70px)');
    // FULL SCREEN: over the slot on the page again, scaled as before.
    frame = null;
    setDockFrame(() => frame);
    expect(s.vars.has('--dock-glass')).toBe(false);
    expect(s.vars.get('--dock-x')).toBe('300px');
    expect(s.vars.get('--dock-scale')).toBe('2');
    undockPhone();
    expect(s.vars.size).toBe(0);
  });
});
