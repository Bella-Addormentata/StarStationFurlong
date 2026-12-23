// ringRocks3d.ts tests: what a rock is coloured after, and a stone for every
// crystal of every ore in it.

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ORES } from './ore';
import type { OreKind } from './ore';
import { CRYSTALS, rocksOfDay } from './ringRocks';
import { buildRock, heatColor, mainOre } from './ringRocks3d';

describe('a rock, drawn', () => {
  it('looks like the ore it has the most of', () => {
    const of = (...seams: Array<[OreKind, number]>) => mainOre({ seams: seams.map(([ore, units], i) => ({ id: `0:${i}`, ore, units, course: [] })) });
    expect(of(['iron', 9], ['silica', 12], ['copper', 8])).toBe('silica');
    expect(of(['copper', 7], ['iron', 12], ['copper', 6])).toBe('copper');
    expect(of(['silica', 8], ['iron', 8])).toBe('iron');
  });

  it('has a stone for every crystal, each ore its own kind', () => {
    // The first rock ever that is mostly copper.
    const rock = rocksOfDay(20_812)[2];
    const units = ORES.map(({ kind }) => rock.seams.filter((s) => s.ore === kind).reduce((n, s) => n + s.units, 0));
    expect(units).toEqual([12, 12, 33]);
    const model = buildRock(rock);
    const stones = model.group.children.filter((o) => o.name === 'ringStones') as THREE.InstancedMesh[];
    expect(stones.map((mesh) => mesh.count)).toEqual(units.map((n) => n * CRYSTALS * 3));
    expect(new Set(stones.map((mesh) => mesh.geometry.type)).size).toBe(ORES.length);
    // Cold, they are of three colours too.
    expect(new Set(ORES.map(({ kind }) => heatColor(kind, 0).getHex())).size).toBe(ORES.length);
    model.dispose();
  });
});
