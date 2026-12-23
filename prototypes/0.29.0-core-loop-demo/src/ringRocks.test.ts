// ringRocks.ts tests: every game works out the same rocks from the day alone,
// what a day holds, and rocks a ship can sit among.

import { describe, expect, it } from 'vitest';
import { moduleBill } from './moduleSize';
import {
  CRYSTALS, RING_DAY_MS, ROCKS_A_DAY, SEAM_UNITS_MAX, SEAM_UNITS_MIN, STRETCH_M, STRETCH_POINTS, crystalsOf, dot, nextRocksAt, ringDay,
  rockNameOf, rocksOfDay, seamsOfDay, stretchOf, surfaceAt, tumbleAt,
} from './ringRocks';

const DAYS = [0, 1, 20_809, 20_810, 20_811, 25_000];
const yieldOf = (day: number, ore: string): number =>
  rocksOfDay(day).flatMap((r) => r.seams).filter((s) => s.ore === ore).reduce((n, s) => n + s.units, 0);

describe("the day's rocks", () => {
  it('are the same however often they are asked for, and new the next day', () => {
    for (const day of DAYS) expect(rocksOfDay(day)).toEqual(rocksOfDay(day));
    const amounts = (day: number) => rocksOfDay(day).map((r) => r.seams.map((s) => `${s.ore}${s.units}`).join());
    expect(amounts(20_810)).not.toEqual(amounts(20_811));
  });

  it('are told of without their shapes, with the same ore in them', () => {
    for (const day of DAYS) {
      const rocks = rocksOfDay(day);
      expect(seamsOfDay(day)).toEqual(rocks.flatMap((r) => r.seams).map(({ id, ore, units }) => ({ id, ore, units })));
      for (const r of rocks) for (const s of r.seams) expect(rockNameOf(day, s.id)).toBe(r.name);
      expect(rockNameOf(day, '9:9')).toBe('');
    }
  });

  it('are pinned: every version of the game has to find the same ones', () => {
    // Changing how the lots are drawn changes the rocks for whoever updates
    // first: two friends aboard one ship would see two different fields.
    expect(rocksOfDay(20_810).map((r) => [r.name, ...r.seams.map((s) => `${s.ore} ${s.units}`)])).toMatchInlineSnapshot(`
      [
        [
          "Sad Turtle",
          "iron 11",
          "silica 9",
          "iron 12",
          "iron 9",
          "iron 10",
        ],
        [
          "Goose Egg",
          "silica 11",
          "silica 11",
          "silica 10",
          "silica 10",
          "iron 12",
        ],
        [
          "Sleepy Whale",
          "iron 12",
          "silica 8",
          "iron 12",
          "iron 12",
          "silica 6",
        ],
        [
          "Snoring Bear",
          "silica 6",
          "iron 10",
          "iron 7",
          "silica 11",
          "iron 11",
        ],
        [
          "Grumpy Uncle",
          "silica 10",
          "iron 7",
          "iron 6",
          "iron 7",
          "iron 7",
        ],
        [
          "Stale Loaf",
          "iron 11",
          "iron 6",
          "iron 7",
          "iron 6",
          "silica 11",
        ],
      ]
    `);
  });

  it('begin at midnight UTC', () => {
    const noon = Date.UTC(2026, 11, 22, 12);
    expect(ringDay(noon)).toBe(noon / RING_DAY_MS - 0.5);
    expect(nextRocksAt(noon)).toBe(Date.UTC(2026, 11, 23));
    expect(ringDay(nextRocksAt(noon))).toBe(ringDay(noon) + 1);
    expect(ringDay(nextRocksAt(noon) - 1)).toBe(ringDay(noon));
  });

  it('hold five seams each, of whole units, under ids of their own', () => {
    for (const day of DAYS) {
      const rocks = rocksOfDay(day);
      expect(rocks).toHaveLength(ROCKS_A_DAY);
      expect(new Set(rocks.map((r) => r.name)).size).toBe(ROCKS_A_DAY);
      const seams = rocks.flatMap((r) => r.seams);
      expect(new Set(seams.map((s) => s.id)).size).toBe(ROCKS_A_DAY * 5);
      for (const s of seams) {
        expect(Number.isInteger(s.units)).toBe(true);
        expect(s.units).toBeGreaterThanOrEqual(SEAM_UNITS_MIN);
        expect(s.units).toBeLessThanOrEqual(SEAM_UNITS_MAX);
        expect(s.course).toHaveLength(s.units * STRETCH_POINTS + 1);
      }
    }
  });

  it("hold more than a module's beams and blankets take, about twice as much iron ore as silica", () => {
    const bill = moduleBill();
    const needs = { iron: 2 * bill.beam, silica: 3 * bill.insulation };
    let iron = 0;
    let silica = 0;
    for (let day = 20_800; day < 20_860; day++) {
      const [i, s] = [yieldOf(day, 'iron'), yieldOf(day, 'silica')];
      expect(i).toBeGreaterThan(needs.iron);
      expect(s).toBeGreaterThan(needs.silica);
      iron += i;
      silica += s;
    }
    expect(iron / silica).toBeGreaterThan(1.5);
    expect(iron / silica).toBeLessThan(2.3);
  });
});

describe('a rock', () => {
  const fields = Array.from({ length: 60 }, (_, i) => rocksOfDay(20_800 + i));
  const rocks = fields.flat();
  /** The farthest its surface may lie from its centre, by its size. */
  const REACH = 1.45;

  it('has a surface all the way round, near its size', () => {
    for (const rock of rocks) {
      for (let i = 0; i < 200; i++) {
        const y = 1 - (2 * i + 1) / 200;
        const a = i * 2.399963;
        const r = Math.sqrt(1 - y * y);
        const at = surfaceAt(rock, { x: r * Math.cos(a), y, z: r * Math.sin(a) });
        expect(at).toBeGreaterThan(rock.radius * 0.6);
        expect(at).toBeLessThan(rock.radius * REACH);
      }
    }
  });

  it('has seams that wind over it in even steps and keep apart', () => {
    for (const rock of rocks) {
      for (const seam of rock.seams) {
        for (const [i, p] of seam.course.entries()) {
          expect(Math.hypot(p.x, p.y, p.z)).toBeCloseTo(1, 9);
          if (i > 0) expect(Math.acos(Math.min(1, dot(p, seam.course[i - 1]))) * rock.radius).toBeCloseTo(STRETCH_M / STRETCH_POINTS, 4);
        }
        const [first, second] = [stretchOf(seam, 0), stretchOf(seam, 1)];
        expect(first).toHaveLength(STRETCH_POINTS + 1);
        expect(second[0]).toBe(first[STRETCH_POINTS]);
        expect(stretchOf(seam, seam.units - 1).at(-1)).toBe(seam.course.at(-1));
      }
      let nearest = Infinity;
      for (const [i, a] of rock.seams.entries()) {
        for (const b of rock.seams.slice(i + 1)) {
          for (const p of a.course) for (const q of b.course) nearest = Math.min(nearest, Math.acos(Math.min(1, dot(p, q))) * rock.radius);
        }
      }
      expect(nearest).toBeGreaterThan(0.9);
    }
  });

  it('has its crystals in even steps from one end of a seam to the other', () => {
    for (const rock of fields[0]) {
      for (const seam of rock.seams) {
        const all = Array.from({ length: seam.units }, (_, unit) => crystalsOf(seam, unit)).flat();
        expect(all).toHaveLength(seam.units * CRYSTALS);
        for (const [i, p] of all.entries()) {
          expect(Math.hypot(p.x, p.y, p.z)).toBeCloseTo(1, 9);
          const before = i === 0 ? seam.course[0] : all[i - 1];
          const step = Math.acos(Math.min(1, dot(p, before))) * rock.radius;
          expect(step).toBeCloseTo((STRETCH_M / CRYSTALS) * (i === 0 ? 0.5 : 1), 1);
        }
      }
    }
  });

  it('floats clear of the ship and of the others, out of the room view', () => {
    // The room view: 14 m high, on a 16:9 screen, seen from (22, 26, 22) or
    // that turned by 45° steps (isoSurroundings.ts, cameraRig.ts).
    const [halfW, halfH] = [(7 * 16) / 9, 7];
    const down = Math.asin(26 / Math.hypot(22, 26, 22));
    for (const field of fields) {
      for (const [i, a] of field.entries()) {
        const reach = a.radius * REACH;
        // Past the widest module's corner (24 × 24 m), whichever way it lies.
        expect(Math.hypot(a.at.x, a.at.z) - reach).toBeGreaterThan(17);
        for (let turn = 0; turn < 8; turn++) {
          const yaw = ((turn + 1) * Math.PI) / 4;
          const near = a.at.x * Math.cos(yaw) + a.at.z * Math.sin(yaw);
          const u = Math.abs(a.at.z * Math.cos(yaw) - a.at.x * Math.sin(yaw));
          const v = Math.abs(a.at.y * Math.cos(down) - near * Math.sin(down));
          expect(Math.hypot(Math.max(0, u - halfW), Math.max(0, v - halfH))).toBeGreaterThan(reach);
        }
        for (const b of field.slice(i + 1)) {
          expect(Math.hypot(a.at.x - b.at.x, a.at.y - b.at.y, a.at.z - b.at.z)).toBeGreaterThan(reach + b.radius * REACH);
        }
      }
    }
  });

  it('tumbles on the clock, so every game has the same side in view', () => {
    const [rock] = rocks;
    const now = Date.UTC(2026, 11, 22, 23);
    const turn = Math.abs(rock.turnS) * 1000;
    const angle = (ms: number) => tumbleAt(rock, ms);
    expect(Math.cos(angle(now + turn) - angle(now))).toBeCloseTo(1, 6);
    expect(Math.cos(angle(now + turn / 2) - angle(now))).toBeCloseTo(-1, 6);
  });
});
