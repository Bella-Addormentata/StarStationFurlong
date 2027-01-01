// oreRocks.ts tests: every game works out the same rocks from the day alone,
// what a day holds, and rocks a ship can sit among.

import { describe, expect, it } from 'vitest';
import { moduleBill } from './moduleSize';
import { RARE, isRare } from './ore';
import {
  CO2_ICE_DAY, CRYSTALS, RARE_DAY, ROCK_DAY_MS, ROCKS_A_DAY, SEAM_UNITS_MAX, SEAM_UNITS_MIN, STRETCH_M, STRETCH_POINTS, crystalsOf, dot, nextRare, nextRocksAt, rareOn, rockDay,
  rocksOfDay, seamOn, seamsOfDay, stretchOf, surfaceAt, tumbleAt,
} from './oreRocks';
import type { OreRock } from './oreRocks';
import type { DigSite } from './stations';

/** The 24th of December 2026. */
const LAST_BEFORE_COPPER = 20_811;
/** The 27th. */
const FIRST_ICE = 20_814;
const DAYS = [0, 1, 20_810, LAST_BEFORE_COPPER, LAST_BEFORE_COPPER + 1, FIRST_ICE, CO2_ICE_DAY, 25_000];
const SITES: DigSite[] = ['ring', 'moon'];
const total = (seams: ReturnType<typeof seamsOfDay>): number => seams.reduce((n, s) => n + s.units, 0);
/** At the Ring. */
const common = (seams: ReturnType<typeof seamsOfDay>): ReturnType<typeof seamsOfDay> => seams.filter((s) => !isRare(s.ore));
const yieldIn = (day: number, site: DigSite, ore: string): number => total(seamsOfDay(day, site).filter((s) => s.ore === ore));
const yieldOf = (day: number, ore: string): number => yieldIn(day, 'ring', ore);
const inThem = (day: number, site: DigSite): string[] => (
  rocksOfDay(day, site).map((r) => `${r.name}: ${r.seams.map((s) => `${s.ore} ${s.units}`).join(', ')}`)
);

describe("the day's rocks", () => {
  it.each(SITES)('are the same however often they are asked for, and new the next day: %s', (site) => {
    for (const day of DAYS) expect(rocksOfDay(day, site)).toEqual(rocksOfDay(day, site));
    expect(inThem(20_810, site)).not.toEqual(inThem(20_811, site));
  });

  it.each(SITES)('are told of without their shapes, with the same ore in them: %s', (site) => {
    for (const day of DAYS) {
      const rocks = rocksOfDay(day, site);
      expect(seamsOfDay(day, site)).toEqual(rocks.flatMap((r) => r.seams).map(({ id, ore, units }) => ({ id, ore, units })));
      for (const r of rocks) for (const s of r.seams) expect(seamOn(day, s.id)).toEqual({ ore: s.ore, rock: r.name });
    }
  });

  it('go by numbers that no two places share, so that one record holds what was dug at both', () => {
    expect(rocksOfDay(20_812, 'ring').map((r) => r.index)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(rocksOfDay(20_812, 'moon').map((r) => r.index)).toEqual([10, 11, 12, 13, 14, 15]);
    expect(rocksOfDay(20_812, 'moon')[2].seams[1].id).toBe('12:1');
    for (const id of ['9:9', '6:0', '16:0', '', 'x']) expect(seamOn(20_812, id)).toBeUndefined();
  });

  it('are pinned: every version of the game has to find the same ones', () => {
    // Changing how the lots are drawn changes the rocks for whoever updates
    // first: two friends aboard one ship would see two different fields.
    expect(inThem(20_810, 'ring')).toMatchInlineSnapshot(`
      [
        "Sad Turtle: iron 11, silica 9, iron 12, iron 9, iron 10",
        "Goose Egg: silica 11, silica 11, silica 10, silica 10, iron 12",
        "Sleepy Whale: iron 12, silica 8, iron 12, iron 12, silica 6",
        "Snoring Bear: silica 6, iron 10, iron 7, silica 11, iron 11",
        "Grumpy Uncle: silica 10, iron 7, iron 6, iron 7, iron 7",
        "Stale Loaf: iron 11, iron 6, iron 7, iron 6, silica 11",
      ]
    `);
    expect(inThem(LAST_BEFORE_COPPER, 'ring')).toMatchInlineSnapshot(`
      [
        "Tin Mitten: iron 9, silica 12, iron 7, iron 8, iron 12",
        "The Anvil: iron 9, iron 10, iron 6, silica 8, iron 8",
        "The Dumpling: silica 7, silica 12, silica 6, silica 9, iron 10",
        "Sad Turtle: silica 11, silica 6, iron 10, iron 12, iron 10",
        "Big Potato: iron 10, iron 12, silica 10, iron 11, silica 6",
        "The Pillow: iron 11, iron 12, iron 11, iron 12, silica 11",
      ]
    `);
    expect(inThem(LAST_BEFORE_COPPER + 1, 'ring')).toMatchInlineSnapshot(`
      [
        "Wonky Donut: silica 9, iron 6, iron 12, iron 11, iron 12",
        "Old Mule: silica 12, iron 12, iron 12, iron 7, iron 10",
        "Cold Shoulder: copper 10, copper 12, iron 12, copper 11, silica 12",
        "Rusty Kettle: iron 10, iron 9, iron 7, silica 8, silica 7",
        "Big Potato: iron 6, silica 10, silica 6, copper 8, silica 11",
        "Bent Spoon: iron 8, copper 11, silica 11, iron 7, iron 7",
      ]
    `);
    expect(inThem(LAST_BEFORE_COPPER + 1, 'moon')).toMatchInlineSnapshot(`
      [
        "The Igloo: anorthite 12, anorthite 9, anorthite 7",
        "The Bathtub: anorthite 11, anorthite 8, anorthite 12",
        "Salt Cellar: anorthite 10, anorthite 11, anorthite 12, anorthite 11, anorthite 9",
        "Powder Wig: anorthite 10, anorthite 10, anorthite 6, anorthite 11, anorthite 8",
        "Milk Churn: anorthite 11, anorthite 6, anorthite 7, anorthite 7",
        "White Elephant: anorthite 7, anorthite 12, anorthite 6, anorthite 12",
      ]
    `);
  });

  it('have two of ice at the Ring besides from the 27th of December 2026 on, and the others are as they would be without', () => {
    expect(rockDay(Date.UTC(2026, 11, 27))).toBe(FIRST_ICE);
    expect(inThem(FIRST_ICE - 1, 'ring').join()).not.toContain('ice');
    expect(inThem(FIRST_ICE, 'moon').join()).not.toContain('ice');
    // (The six as v0.59.0 has them.)
    expect(inThem(FIRST_ICE, 'ring')).toMatchInlineSnapshot(`
      [
        "Half a Ham: copper 8, silica 10, iron 10, copper 7, copper 6",
        "Bent Spoon: silica 7, iron 6, iron 10, silica 10, iron 7",
        "Sad Turtle: copper 8, silica 9, iron 8, iron 7, iron 12",
        "Stale Loaf: silica 10, silica 6, copper 12, iron 10, silica 6",
        "The Pillow: silica 9, iron 10, iron 6, iron 12, iron 10",
        "Burnt Biscuit: iron 6, silica 7, iron 7, iron 10, iron 12",
        "Lost Mitten: ice 8, ice 10, ice 7, ice 10",
        "The Popsicle: ice 11, ice 9, ice 12",
      ]
    `);
    const days = 3653;
    let ice = 0;
    for (let day = FIRST_ICE; day < FIRST_ICE + days; day++) {
      const seams = seamsOfDay(day, 'ring').filter((s) => /^[67]:/.test(s.id) && s.ore !== 'dryice');
      expect(seams.map((s) => s.ore)).toEqual(Array(7).fill('ice'));
      expect(seamsOfDay(day, 'ring').filter((s) => s.ore === 'ice')).toEqual(seams);
      // A pool takes 30.
      expect(yieldOf(day, 'ice')).toBeGreaterThan(40);
      ice += yieldOf(day, 'ice');
    }
    expect(ice / days).toBeGreaterThan(60);
    expect(ice / days).toBeLessThan(66);
  });

  it('have CO₂ ice in those from the 4th of January 2027 on, and all else is as it would be without', () => {
    expect(rockDay(Date.UTC(2027, 0, 4))).toBe(CO2_ICE_DAY);
    for (const [day, site] of [[CO2_ICE_DAY - 1, 'ring'], [CO2_ICE_DAY, 'moon']] as const) expect(yieldIn(day, site, 'dryice')).toBe(0);
    // (The six, the ice and its rocks as v0.64.0 has them.)
    expect(inThem(CO2_ICE_DAY, 'ring')).toMatchInlineSnapshot(`
      [
        "Half a Ham: iron 8, iron 10, iron 10, iron 9, silica 9",
        "Big Potato: copper 7, iron 7, iron 11, iron 7, silica 7",
        "Broken Tooth: iron 11, silica 10, copper 10, copper 6, copper 7",
        "Sleepy Whale: copper 8, silica 11, silica 12, iron 8, silica 6",
        "The Pillow: silica 11, silica 12, iron 6, iron 11, iron 11",
        "Tin Mitten: iron 11, iron 6, iron 9, silica 6, iron 6",
        "Ice Cream Van: ice 12, ice 8, ice 6, ice 11, dryice 11",
        "Cold Feet: ice 6, ice 7, ice 10, dryice 10, dryice 8",
      ]
    `);
    const days = 3653;
    let units = 0;
    for (let day = CO2_ICE_DAY; day < CO2_ICE_DAY + days; day++) {
      const icy = seamsOfDay(day, 'ring').filter((s) => /^[67]:/.test(s.id));
      expect(icy.map((s) => s.id)).toEqual([6, 7].flatMap((rock) => [0, 1, 2, 3, 4].map((seam) => `${rock}:${seam}`)));
      expect(icy.filter((s) => s.ore === 'dryice').map((s) => s.id).sort().join()).toMatch(/^(6:4,7:3,7:4|6:3,6:4,7:4)$/);
      units += yieldOf(day, 'dryice');
    }
    expect(units / days).toBeGreaterThan(26);
    expect(units / days).toBeLessThan(28);
  });

  it('begin at midnight UTC', () => {
    const noon = Date.UTC(2026, 11, 22, 12);
    expect(rockDay(noon)).toBe(noon / ROCK_DAY_MS - 0.5);
    expect(nextRocksAt(noon)).toBe(Date.UTC(2026, 11, 23));
    expect(rockDay(nextRocksAt(noon))).toBe(rockDay(noon) + 1);
    expect(rockDay(nextRocksAt(noon) - 1)).toBe(rockDay(noon));
  });

  it.each([['ring', [5, 5, 5, 5, 5, 5]], ['moon', [3, 3, 4, 4, 5, 5]]] as const)('hold so many seams, of whole units, under ids of their own: %s %o', (site, many) => {
    for (const day of DAYS) {
      const rocks = rocksOfDay(day, site).filter((r) => r.seams[0].ore !== 'ice');
      expect(rocks).toHaveLength(ROCKS_A_DAY);
      expect(new Set(rocks.map((r) => r.name)).size).toBe(ROCKS_A_DAY);
      expect(rocks.map((r) => r.seams.length).sort()).toEqual(many);
      const seams = rocks.flatMap((r) => r.seams);
      expect(new Set(seams.map((s) => s.id)).size).toBe(seams.length);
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
    let [iron, silica] = [0, 0];
    for (let day = 20_780; day < 20_860; day++) {
      const [i, s] = [yieldOf(day, 'iron'), yieldOf(day, 'silica')];
      expect(i).toBeGreaterThan(2 * bill.beam);
      expect(s).toBeGreaterThan(3 * bill.insulation);
      iron += i;
      silica += s;
    }
    expect(iron / silica).toBeGreaterThan(1.5);
    expect(iron / silica).toBeLessThan(2.3);
  });

  it("have copper ore from Christmas 2026 on: the scarcest, but no day for ten years has less than a module's pipes take", () => {
    expect(rockDay(Date.UTC(2026, 11, 25))).toBe(LAST_BEFORE_COPPER + 1);
    for (let day = LAST_BEFORE_COPPER - 30; day <= LAST_BEFORE_COPPER; day++) expect(yieldOf(day, 'copper')).toBe(0);
    const pipes = 2 * moduleBill().copper;
    const days = 3653;
    let copper = 0;
    for (let day = LAST_BEFORE_COPPER + 1; day <= LAST_BEFORE_COPPER + days; day++) {
      const units = yieldOf(day, 'copper');
      expect(units).toBeGreaterThanOrEqual(pipes);
      expect(units).toBeLessThan(yieldOf(day, 'silica'));
      copper += units;
    }
    expect(copper / days).toBeGreaterThan(1.2 * pipes);
    expect(copper / days).toBeLessThan(1.6 * pipes);
  });

  it("have most of a day's copper in one rock", () => {
    for (let day = LAST_BEFORE_COPPER + 1; day <= LAST_BEFORE_COPPER + 100; day++) {
      const rocks = seamsOfDay(day, 'ring').filter((s) => s.ore === 'copper').map((s) => s.id.split(':')[0]);
      expect([...new Set(rocks)].map((rock) => rocks.filter((r) => r === rock).length).sort()).toEqual([1, 1, 3]);
    }
  });

  it("are all of anorthite on the moon, enough on any day for the plates of a module and a half, and of two and a bit on most", () => {
    const plates = 3 * moduleBill().plate;
    const days = 3653;
    let units = 0;
    for (let day = LAST_BEFORE_COPPER; day < LAST_BEFORE_COPPER + days; day++) {
      const seams = common(seamsOfDay(day, 'moon'));
      expect(new Set(seams.map((s) => s.ore))).toEqual(new Set(['anorthite']));
      expect(total(seams)).toBeGreaterThan(1.5 * plates);
      units += total(seams);
    }
    expect(units / days / plates).toBeGreaterThan(2.1);
    expect(units / days / plates).toBeLessThan(2.4);
  });

  it('have a rare one among them one day a week, and each of the three kinds once in three weeks', () => {
    expect(rockDay(Date.UTC(2027, 0, 1))).toBe(RARE_DAY);
    for (let day = RARE_DAY - 60; day < RARE_DAY; day++) expect(rareOn(day)).toBeNull();
    const weekdays = new Set<number>();
    for (let first = RARE_DAY; first < RARE_DAY + 21 * 100; first += 21) {
      const found = Array.from({ length: 21 }, (_, i) => first + i).filter((day) => rareOn(day));
      expect(found.map((day) => Math.floor((day - first) / 7))).toEqual([0, 1, 2]);
      expect(new Set(found.map((day) => rareOn(day)!.ore)).size).toBe(3);
      for (const day of found) {
        weekdays.add(day % 7);
        const { ore, site } = rareOn(day)!;
        expect(site).toBe(RARE.find(({ kind }) => kind === ore)!.site);
        for (const at of SITES) {
          const there = seamsOfDay(day, at).filter((s) => isRare(s.ore));
          expect(there.map((s) => [s.id, s.ore])).toEqual(at !== site ? [] : [0, 1].map((seam) => [`${site === 'ring' ? 8 : 16}:${seam}`, ore]));
          for (const s of there) expect(s.units >= 3 && s.units <= 6).toBe(true);
          if (at === site) expect(seamOn(day, there[0].id)).toEqual({ ore, rock: rocksOfDay(day, site).at(-1)!.name });
        }
      }
    }
    // (Not always on the same day of the week: whoever plays on Saturdays only gets some, too.)
    expect(weekdays.size).toBe(7);
  });

  it('have the others as they would be without that', () => {
    const [ring, moon] = [nextRare(RARE_DAY, 'gold').day, nextRare(RARE_DAY, 'willemite').day];
    expect(inThem(ring, 'ring')).toHaveLength(9);
    expect(inThem(moon, 'moon')).toHaveLength(7);
    // Pinned, as all of them are.
    const calendar: string[] = [];
    for (let day = RARE_DAY; calendar.length < 6; day++) {
      const rare = nextRare(day);
      day = rare.day;
      calendar.push(`${new Date(day * ROCK_DAY_MS).toISOString().slice(0, 10)} ${rare.site}: ${inThem(day, rare.site).at(-1)}`);
    }
    expect(calendar).toEqual([
      '2027-01-05 moon: Crown Jewel: willemite 5, willemite 3',
      '2027-01-13 ring: The Heirloom: cobalt 6, cobalt 5',
      '2027-01-19 ring: Crown Jewel: gold 3, gold 6',
      '2027-01-22 moon: Magpie Nest: willemite 6, willemite 4',
      '2027-02-01 ring: Fairy Ring: gold 4, gold 6',
      '2027-02-06 ring: Dragon Egg: cobalt 4, cobalt 5',
    ]);
  });

  it('are found by whoever looks for the next rare one: today is one of the days', () => {
    const { day, ore } = nextRare(0);
    expect(day).toBeGreaterThanOrEqual(RARE_DAY);
    expect(nextRare(day)).toEqual({ day, ...rareOn(day)! });
    expect(nextRare(day + 1).day).toBeGreaterThan(day);
    expect(nextRare(day + 1, ore).day - day).toBeGreaterThan(7);
    expect(nextRare(day + 1, ore).day - day).toBeLessThan(42);
  });
});

describe('a rock', () => {
  // (Two months, so rare ones are among them.)
  const fieldsAt = (site: DigSite): OreRock[][] => Array.from({ length: 60 }, (_, i) => rocksOfDay(20_810 + i, site));
  const [atRing, onMoon] = SITES.map(fieldsAt);
  const fields = [...atRing, ...onMoon];
  const rocks = fields.flat();
  /** How far its surface lies from its centre, all the way round. */
  const surfaces = new Map(rocks.map((rock) => [rock.index + rock.name + rock.phase, Array.from({ length: 200 }, (_, i) => {
    const y = 1 - (2 * i + 1) / 200;
    const a = i * 2.399963;
    const r = Math.sqrt(1 - y * y);
    return surfaceAt(rock, { x: r * Math.cos(a), y, z: r * Math.sin(a) });
  })]));
  const surfaceOf = (rock: OreRock): number[] => surfaces.get(rock.index + rock.name + rock.phase)!;

  it('has a surface all the way round, near its size', () => {
    for (const rock of rocks) {
      expect(Math.min(...surfaceOf(rock))).toBeGreaterThan(rock.radius * 0.6);
      expect(Math.max(...surfaceOf(rock))).toBeLessThan(rock.radius * 1.45);
    }
  });

  it('has seams that wind over it in even steps and keep apart', () => {
    // One look at the farthest off of each seam, not one at each point: they
    // are so many that the looks alone took seconds.
    const farthest = (offs: number[]): number => offs.reduce((most, off) => Math.max(most, Math.abs(off)), 0);
    for (const rock of rocks) {
      for (const seam of rock.seams) {
        expect(farthest(seam.course.map((p) => Math.hypot(p.x, p.y, p.z) - 1))).toBeCloseTo(0, 9);
        const steps = seam.course.slice(1).map((p, i) => Math.acos(Math.min(1, dot(p, seam.course[i]))) * rock.radius);
        expect(farthest(steps.map((step) => step - STRETCH_M / STRETCH_POINTS))).toBeCloseTo(0, 4);
        const [first, second] = [stretchOf(seam, 0), stretchOf(seam, 1)];
        expect(first).toHaveLength(STRETCH_POINTS + 1);
        expect(second[0]).toBe(first[STRETCH_POINTS]);
        expect(stretchOf(seam, seam.units - 1).at(-1)).toBe(seam.course.at(-1));
      }
      // The nearer two points on a ball are, the greater their product.
      let nearest = -1;
      for (const [i, a] of rock.seams.entries()) {
        for (const b of rock.seams.slice(i + 1)) {
          for (const p of a.course) for (const q of b.course) nearest = Math.max(nearest, dot(p, q));
        }
      }
      expect(Math.acos(Math.min(1, nearest)) * rock.radius).toBeGreaterThan(0.9);
    }
  });

  it('has its crystals in even steps from one end of a seam to the other', () => {
    for (const rock of [...atRing[0], ...onMoon[0]]) {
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

  it('stands clear of the ship and of the others, out of the room view', () => {
    // The room view: 14 m high, on a 16:9 screen, seen from (22, 26, 22) or
    // that turned by 45° steps (isoSurroundings.ts, cameraRig.ts).
    const [halfW, halfH] = [(7 * 16) / 9, 7];
    const down = Math.asin(26 / Math.hypot(22, 26, 22));
    // The ground of the moon is so far down from the floor of a ship that size.
    const GROUND = 5.2;
    for (const field of [...atRing, ...onMoon.map((f) => f.map((r) => ({ ...r, at: { ...r.at, y: r.at.y - GROUND } })))]) {
      for (const [i, a] of field.entries()) {
        const reach = Math.max(...surfaceOf(a)) + 0.2;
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
          expect(Math.hypot(a.at.x - b.at.x, a.at.y - b.at.y, a.at.z - b.at.z)).toBeGreaterThan(reach + Math.max(...surfaceOf(b)));
        }
      }
    }
  });

  it('lies still on the moon, sunk in the ground to about its middle, with every seam above that', () => {
    for (const rock of onMoon.flat()) {
      expect([rock.turnS, rock.axis]).toEqual([Infinity, { x: 0, y: 1, z: 0 }]);
      expect(tumbleAt(rock, 0)).toBe(tumbleAt(rock, 1.8e12));
      expect(Math.abs(rock.at.y)).toBeLessThan(0.11 * rock.radius);
      for (const { course } of rock.seams) {
        for (const p of course) expect(rock.at.y + surfaceAt(rock, p) * p.y).toBeGreaterThan(0.5);
      }
    }
  });

  it('tumbles on the clock at the Ring, so every game has the same side in view', () => {
    const [rock] = rocks;
    const now = Date.UTC(2026, 11, 22, 23);
    const turn = Math.abs(rock.turnS) * 1000;
    const angle = (ms: number) => tumbleAt(rock, ms);
    expect(Math.cos(angle(now + turn) - angle(now))).toBeCloseTo(1, 6);
    expect(Math.cos(angle(now + turn / 2) - angle(now))).toBeCloseTo(-1, 6);
  });
});
