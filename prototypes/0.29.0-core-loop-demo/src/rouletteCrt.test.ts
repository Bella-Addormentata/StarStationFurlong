/**
 * 🖥🎡 The number screen in the roulette table (rouletteCrt.ts): what its
 * picture shows for a list of numbers, and the piece in the table: lying on
 * clear felt, face up, the right way up for whoever stands at the table, on
 * any side of it.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import type { CasinoTableVisualHandle } from './casinoTable3d';
import { buildItemGroup } from './furniture';
import { ROULETTE_CRT, ROULETTE_LAYOUT, ROULETTE_WHEEL } from './games/casinoLayout';
import type { FeltRect } from './games/casinoLayout';
import { NUMBER_CRT_H as H, NUMBER_CRT_W as W, NUMBERS_ON_CRT, paintNumberCrt } from './rouletteCrt';
import { NUMBERS_KEPT } from './rouletteNumbers';

const RED = '#C9302C';
const BLACK = '#14171D';
const GREEN = '#17803F';
const INK = '#FFF8E8';

/** A canvas that keeps its pixels, as filled rectangles left them. */
function pixels() {
  const px: string[] = new Array(W * H).fill('');
  let fills = 0;
  const ctx = {
    fillStyle: '' as string | CanvasGradient | CanvasPattern,
    globalAlpha: 1,
    fillRect(x: number, y: number, w: number, h: number) {
      fills += 1;
      for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) {
        if (i < 0 || j < 0 || i >= W || j >= H) throw new Error(`painted outside the picture: ${i},${j}`);
        px[j * W + i] = String(this.fillStyle);
      }
    },
  };
  return { ctx, at: (x: number, y: number) => px[y * W + x], fills: () => fills };
}

/** [column, row, columns, rows] of cells `cw` × `ch`, as pixels. */
const tiles = (cw: number, ch: number, cells: [number, number, number, number][]) =>
  cells.map(([c, r, cs, rs]) => ({ x: c * cw, y: r * ch, w: cs * cw, h: rs * ch }));

/** The picture as its reader has it before them: its size, its tiles (newest
 *  first), and the tube's pixel under each of its own. */
const VIEWS = [
  {
    from: 'a long side', end: false, w: W, h: H, on: (x: number, y: number) => [x, y],
    tiles: tiles(32, 40, [
      [0, 0, 2, 2], [2, 0, 1, 1], [3, 0, 1, 1], [4, 0, 1, 1], [2, 1, 1, 1], [3, 1, 1, 1], [4, 1, 1, 1],
      [0, 2, 1, 1], [1, 2, 1, 1], [2, 2, 1, 1], [3, 2, 1, 1], [4, 2, 1, 1],
    ]),
  },
  {
    // (A quarter round: its top at the tube's right edge, its left at the top.)
    from: 'an end', end: true, w: H, h: W, on: (x: number, y: number) => [W - 1 - y, x],
    tiles: tiles(40, 40, [
      [0, 0, 2, 2], [2, 0, 1, 1], [2, 1, 1, 1], [0, 2, 1, 1], [1, 2, 1, 1], [2, 2, 1, 1], [0, 3, 1, 1], [1, 3, 1, 1], [2, 3, 1, 1],
    ]),
  },
];

const NUMBERS = [17, 0, 32, 5, 26, 11, 36, 8, 23, 10, 4, 19];
const COLORS = [BLACK, GREEN, RED, RED, BLACK, BLACK, RED, BLACK, RED, BLACK, BLACK, RED];

describe.each(VIEWS)('the picture from $from of the table', (view) => {
  /** Paint `numbers`; the color of any of the picture's pixels. */
  const painted = (numbers: readonly number[]) => {
    const s = pixels();
    paintNumberCrt(s.ctx, numbers, view.end);
    return (x: number, y: number) => {
      const [i, j] = view.on(x, y);
      return s.at(i, j);
    };
  };

  it('shows the newest number large, the others after it in reading order, each in its pocket\'s color', () => {
    const at = painted(NUMBERS);
    view.tiles.forEach((t, i) => expect(at(t.x + 4, t.y + 4), `tile ${i}`).toBe(COLORS[i]));
    // The digits stay well inside their tile, and the large one's are twice as tall at least.
    const tall = view.tiles.map((t, i) => {
      const ys: number[] = [];
      for (let y = t.y; y < t.y + t.h; y++) for (let x = t.x; x < t.x + t.w; x++) {
        if (at(x, y) !== INK) continue;
        ys.push(y);
        expect(x - t.x >= 3 && t.x + t.w - x > 3 && y - t.y >= 3 && t.y + t.h - y > 3, `tile ${i} at ${x},${y}`).toBe(true);
      }
      return Math.max(...ys) - Math.min(...ys) + 1;
    });
    expect(Math.min(...tall)).toBeGreaterThan(24);
    expect(tall[0]).toBeGreaterThan(tall[1] * 2);
  });

  it('is full of numbers when all that are kept have come', () => {
    // (One more has no place: it is left off.)
    const at = painted(new Array(NUMBERS_KEPT + 1).fill(36));
    for (const t of view.tiles) expect(at(t.x + 4, t.y + 4)).toBe(RED);
    // Red beside red: a darker line keeps the small ones apart.
    const light = (hex: string) => [1, 3, 5].reduce((sum, i) => sum + parseInt(hex.slice(i, i + 2), 16), 0);
    for (const t of view.tiles.slice(1)) for (const x of [t.x, t.x + 1]) expect(light(at(x, t.y + 4))).toBeLessThan(light(RED) * 0.6);
    if (!view.end) expect([view.tiles.length, NUMBERS_ON_CRT]).toEqual([NUMBERS_KEPT, NUMBERS_KEPT]);
  });

  it('tells every pocket from every other, large and small', () => {
    const tile = (n: number, i: number): string => {
      const at = painted(new Array(i + 1).fill(n));
      const t = view.tiles[i];
      let out = '';
      for (let y = t.y; y < t.y + t.h; y++) for (let x = t.x; x < t.x + t.w; x++) out += at(x, y) === INK ? '#' : '.';
      return out;
    };
    for (const i of [0, 1]) {
      const all = Array.from({ length: 37 }, (_, n) => tile(n, i));
      for (let a = 0; a < 37; a++) for (let b = a + 1; b < 37; b++) {
        let differ = 0;
        for (let k = 0; k < all[a].length; k++) if (all[a][k] !== all[b][k]) differ += 1;
        expect(differ, `${a} and ${b}`).toBeGreaterThan(30);
      }
    }
    // Its zero is an open ring: a stroke across it reads as an 8 at a slant.
    const zero = painted([0]);
    for (let y = 30; y < 50; y++) expect(zero(view.tiles[0].w / 2, y)).toBe(GREEN);
  });

  it('leaves the places of numbers yet to come dark, and says what it is for before the first', () => {
    const at = painted([7, 20]);
    expect(view.tiles.map((t) => at(t.x + 4, t.y + 4)).slice(0, 3)).toEqual([RED, BLACK, '#05070A']);
    for (const t of view.tiles.slice(2)) {
      for (let y = t.y; y < t.y + t.h; y++) for (let x = t.x; x < t.x + t.w; x++) expect(at(x, y)).toBe('#05070A');
    }
    const none = painted([]);
    const words = new Set<string>();
    for (let y = 0; y < view.h; y++) for (let x = 0; x < view.w; x++) words.add(none(x, y));
    expect([...words].sort()).toEqual(['#05070A', '#8B93A3']); // LAST NUMBERS, and no tile
  });
});

describe('the piece in the table', () => {
  const overlaps = (a: FeltRect, b: FeltRect): boolean => a.x0 < b.x1 && a.x1 > b.x0 && a.z0 < b.z1 && a.z1 > b.z0;

  it('lies on clear felt: no betting box, the gear, the plaque or the wheel under it', async () => {
    const { fairPlaqueCentre, FAIR_PLAQUE_SIZE } = await import('./casinoTable3d');
    const c = ROULETTE_CRT;
    const { felt, regions, settings: g } = ROULETTE_LAYOUT;
    expect(c.x0 > felt.x0 && c.x1 < felt.x1 && c.z0 > felt.z0 && c.z1 < felt.z1).toBe(true);
    for (const rg of regions) for (const r of rg.rects) expect(overlaps(c, r), rg.id).toBe(false);
    const near = { x: Math.max(c.x0, Math.min(c.x1, g.x)), z: Math.max(c.z0, Math.min(c.z1, g.z)) };
    expect(Math.hypot(near.x - g.x, near.z - g.z)).toBeGreaterThan(g.r + 0.01);
    const p = fairPlaqueCentre(g, 'front');
    const { w, h } = FAIR_PLAQUE_SIZE;
    expect(overlaps(c, { x0: p.x - w / 2, x1: p.x + w / 2, z0: p.z - h / 2, z1: p.z + h / 2 })).toBe(false);
    const dx = Math.max(0, c.x0 - ROULETTE_WHEEL.x);
    const dz = Math.max(0, c.z0 - ROULETTE_WHEEL.z, ROULETTE_WHEEL.z - c.z1);
    expect(Math.hypot(dx, dz)).toBeGreaterThan(ROULETTE_WHEEL.r + 0.03);
  });

  let canvases: { width: number; height: number; screen: ReturnType<typeof pixels> }[] = [];
  beforeEach(() => {
    canvases = [];
    vi.stubGlobal('document', { createElement: () => {
      const screen = pixels();
      const ctx = new Proxy({} as Record<PropertyKey, unknown>, { get: (t, key) => (key in t ? t[key] : () => undefined) });
      const cv = { width: 0, height: 0, screen, getContext: (): unknown => (cv.width === W && cv.height === H ? screen.ctx : ctx) };
      canvases.push(cv);
      return cv;
    } });
    vi.stubGlobal('window', {});
  });
  afterEach(() => vi.unstubAllGlobals());

  /** A roulette table, its handle, the screen's face and picture. */
  function table() {
    const group = buildItemGroup({ id: 'roulette-crt', kind: 'roulette-table', pos: { x: 0, z: 0 }, rot: 0, movable: true });
    let h: CasinoTableVisualHandle | null = null;
    let face: THREE.Mesh | null = null;
    const cv = canvases.find((c) => c.width === W && c.height === H)!;
    group.traverse((o) => {
      if (o.userData.casinoTable) h = o.userData.casinoTable as CasinoTableVisualHandle;
      if (((o as THREE.Mesh).material as THREE.MeshBasicMaterial | undefined)?.map?.image === cv) face = o as THREE.Mesh;
    });
    return { group, h: h as unknown as CasinoTableVisualHandle, face: face as unknown as THREE.Mesh, screen: cv.screen };
  }

  it('looks up, and reads the right way up for a player at any side of the table', () => {
    const { group, h, face, screen } = table();
    h.setNumbers(NUMBERS);
    /** The color seen from above at a point of the table. */
    const over = (x: number, z: number): string => {
      const [hit] = new THREE.Raycaster(new THREE.Vector3(x, 2, z), new THREE.Vector3(0, -1, 0)).intersectObject(face);
      return screen.at(Math.floor(hit.uv!.x * W), Math.floor((1 - hit.uv!.y) * H));
    };
    const sides = [
      { toward: null, away: [0, 1], right: [-1, 0] }, // nobody: as from the near rail
      { toward: { x: 0, z: -1 }, away: [0, 1], right: [-1, 0] },
      { toward: { x: 1, z: 0 }, away: [-1, 0], right: [0, -1] },
      { toward: { x: 0, z: 1 }, away: [0, -1], right: [1, 0] },
      { toward: { x: -1, z: 0 }, away: [1, 0], right: [0, 1] },
      { toward: null, away: [0, 1], right: [-1, 0] },
    ];
    for (const { toward, away, right } of sides) {
      h.turnTo(toward);
      group.updateMatrixWorld(true);
      const { min, max } = new THREE.Box3().setFromObject(face);
      const view = VIEWS[toward !== null && toward.x !== 0 ? 1 : 0];
      const seen = view.tiles.map((t) => {
        // From the middle of the screen, in parts of its size: the tile's
        // color above its digits.
        const u = (t.x + t.w / 2) / view.w - 0.5;
        const v = 0.5 - (t.y + 4) / view.h;
        const part = (i: 0 | 1) => u * right[i] + v * away[i];
        return over((min.x + max.x) / 2 + part(0) * (max.x - min.x), (min.z + max.z) / 2 + part(1) * (max.z - min.z));
      });
      expect(seen, `toward ${JSON.stringify(toward)}`).toEqual(COLORS.slice(0, view.tiles.length));
    }
    // On the felt, inside its outline.
    const box = new THREE.Box3().setFromObject(face);
    expect(box.min.x).toBeGreaterThan(ROULETTE_CRT.x0);
    expect(box.max.x).toBeLessThan(ROULETTE_CRT.x1);
    expect(box.min.z).toBeGreaterThan(ROULETTE_CRT.z0);
    expect(box.max.z).toBeLessThan(ROULETTE_CRT.z1);
    expect(box.max.y - box.min.y).toBeLessThan(0.02);
  });

  it('is painted again only when the numbers change, or its player goes to an end or a long side', () => {
    const { h, screen } = table();
    const first = screen.fills();
    expect(first).toBeGreaterThan(20); // LAST NUMBERS
    h.setNumbers([]);
    expect(screen.fills()).toBe(first);
    h.setNumbers([7, 20]);
    const second = screen.fills();
    expect(second).toBeGreaterThan(first);
    expect(screen.at(4, 4)).toBe(RED);
    for (let i = 0; i < 5; i++) h.setNumbers([7, 20]);
    expect(screen.fills()).toBe(second);
    h.setNumbers([20, 7, 20]);
    expect(screen.fills()).toBeGreaterThan(second);
    expect(screen.at(4, 4)).toBe(BLACK);
    h.setNumbers([]);
    expect(screen.at(4, 4)).toBe('#05070A');

    let fills = screen.fills();
    for (const z of [1, -1]) h.turnTo({ x: 0, z });
    expect(screen.fills()).toBe(fills);
    h.turnTo({ x: 1, z: 0 });
    expect(screen.fills()).toBeGreaterThan(fills);
    fills = screen.fills();
    for (const x of [1, -1]) h.turnTo({ x, z: 0 });
    expect(screen.fills()).toBe(fills);
    h.turnTo(null);
    expect(screen.fills()).toBeGreaterThan(fills);
  });
});
