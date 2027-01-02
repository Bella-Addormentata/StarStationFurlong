/** 🧬 Where clones come out: the tanks of a clone vat and of a quad vat, and the way out of each (vatSpots.ts). */
import { expect, it } from 'vitest';
import { FURNITURE_DEFS, itemAabb, type FurnitureItem, type FurnitureKind, type Rot } from './furniture';
import { VAT_EXIT_ALONG, vatFallbackRelease, vatFreeExitAlong, vatShutDoorReleaseAlong } from './vatGauge';
import { QUAD_HALF, QUAD_TANKS_AT, tankId, tankIds, tanksAmong, tanksOf, tanksOnceOf, vatOfTank } from './vatSpots';

const vat = (kind: FurnitureKind, rot: Rot = 0, x = 0, z = 0, id = 'v'): FurnitureItem => ({ id, kind, pos: { x, z }, rot, movable: true });
const ROOM = { boundX: 12, boundZ: 12 };
const R = 0.35;
const TURNS = [0, 1, 2, 3] as const;

it('a clone vat is its own tank, and a quad vat has four, each with its name', () => {
  expect([tankIds('v', 'clone-vat'), tankIds('v', 'quad-vat')]).toEqual([['v'], ['v#1', 'v#2', 'v#3', 'v#4']]);
  expect(tanksOf(vat('clone-vat', 1, 2, 3))).toEqual([{ id: 'v', item: 'v', x: 2, z: 3, facing: Math.PI / 2 }]);
  expect(tanksOf(vat('quad-vat')).map(({ id, x, z }) => [id, x, z])).toEqual(QUAD_TANKS_AT.map((x, i) => [`v#${i + 1}`, x, 0]));
  for (const id of ['v', 'quad-vat-dev-m1x#', 'a#5']) expect(vatOfTank(tankId(id))).toBe(id);
  for (const id of tankIds('clone-site#1-x', 'quad-vat')) expect(vatOfTank(id)).toBe('clone-site#1-x');
});

it('the four of a quad vat are taken first, and nothing else is a tank', () => {
  const items = [vat('clone-vat', 0, 8, 8, 'one'), vat('bunk-bed', 0, 0, 8, 'bed'), vat('quad-vat-site', 0, 0, 4, 'site'), vat('quad-vat')];
  expect(tanksAmong(items).map(({ id }) => id)).toEqual(['v#1', 'v#2', 'v#3', 'v#4', 'one']);
});

it('with a vat that is gone its tanks go, and not a vat that is called like one of them', () => {
  expect(tanksOnceOf('v', [vat('clone-vat', 0, 0, 0, 'w')])).toEqual(['v', 'v#1', 'v#2', 'v#3', 'v#4']);
  expect(tanksOnceOf('v', [vat('clone-vat', 0, 0, 0, 'v#2')])).toEqual(['v', 'v#1', 'v#3', 'v#4']);
  expect(tanksOnceOf('v#2', [vat('quad-vat')])).toContain('v#2');
});

it('they stand within its floor, whichever way it is turned', () => {
  expect(FURNITURE_DEFS['quad-vat'].footprint).toEqual({ w: 2 * QUAD_HALF, d: 2 });
  for (const rot of TURNS) {
    const item = vat('quad-vat', rot, 1, -2);
    const floor = itemAabb(item)!;
    for (const { x, z, facing } of tanksOf(item)) {
      expect([x - 1 >= floor.x0, x + 1 <= floor.x1, z - 1 >= floor.z0, z + 1 <= floor.z1]).toEqual([true, true, true, true]);
      // Its door is at the long side.
      expect(Math.abs(Math.sin(facing))).toBeCloseTo(rot % 2, 9);
    }
  }
});

it('a clone walks straight out of each, over the floor of its vat, and no further than what stands in front', () => {
  for (const rot of TURNS) for (const tank of tanksOf(vat('quad-vat', rot, 1, -2))) {
    const own = itemAabb(vat('quad-vat', rot, 1, -2))!;
    expect(vatFreeExitAlong(tank, tank.facing, [own], ROOM, R)).toBe(VAT_EXIT_ALONG);
    expect(vatShutDoorReleaseAlong(tank, tank.facing, [own], ROOM, R)).toBe(VAT_EXIT_ALONG);
    // The same floor of anything else is in its way.
    expect(vatFreeExitAlong(tank, tank.facing, [own, { ...own }], ROOM, R)).toBeNull();
    const [dx, dz] = [Math.round(Math.sin(tank.facing)), Math.round(Math.cos(tank.facing))];
    const before = { x0: tank.x + 1.6 * dx - 0.3, x1: tank.x + 1.6 * dx + 0.3, z0: tank.z + 1.6 * dz - 0.3, z1: tank.z + 1.6 * dz + 0.3 };
    expect(vatFreeExitAlong(tank, tank.facing, [own, before], ROOM, R)).toBeNull();
    const aside = vatFallbackRelease(tank, tank.facing, [own, before], ROOM, R)!;
    expect(aside.x <= own.x0 - R || aside.x >= own.x1 + R || aside.z <= own.z0 - R || aside.z >= own.z1 + R).toBe(true);
  }
});
