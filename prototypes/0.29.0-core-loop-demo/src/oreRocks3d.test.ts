// oreRocks3d.ts tests: what a rock is coloured after, a stone for every crystal
// of every ore in it, and where it stands.

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { SUN } from './moonLight';
import { DUG, RARE } from './ore';
import type { DugKind } from './ore';
import { CO2_ICE_DAY, CRYSTALS, nextRare, rocksOfDay } from './oreRocks';
import { buildRock, heatColor, mainOre } from './oreRocks3d';

describe('a rock, drawn', () => {
  it('looks like the ore it has the most of', () => {
    const of = (...seams: Array<[DugKind, number]>) => mainOre({ seams: seams.map(([ore, units], i) => ({ id: `0:${i}`, ore, units, course: [] })) });
    expect(of(['iron', 9], ['silica', 12], ['copper', 8])).toBe('silica');
    expect(of(['copper', 7], ['iron', 12], ['copper', 6])).toBe('copper');
    expect(of(['silica', 8], ['iron', 8])).toBe('iron');
  });

  it('has a stone for every crystal, each ore its own kind', () => {
    // The first rock ever that is mostly copper, one on the moon, the first of ice, the first with CO₂ ice, and the first of each rare kind.
    const rare = RARE.map(({ kind, site }) => {
      const rock = rocksOfDay(nextRare(0, kind).day, site).at(-1)!;
      return [rock, DUG.map((one) => (one.kind === kind ? rock.seams.reduce((n, s) => n + s.units, 0) : 0))] as const;
    });
    const kinds = [
      [rocksOfDay(20_812, 'ring')[2], [12, 12, 33, 0, 0, 0, 0, 0, 0]], [rocksOfDay(20_812, 'moon')[0], [0, 0, 0, 28, 0, 0, 0, 0, 0]],
      [rocksOfDay(20_814, 'ring')[6], [0, 0, 0, 0, 35, 0, 0, 0, 0]],
      [rocksOfDay(CO2_ICE_DAY, 'ring')[6], [0, 0, 0, 0, 37, 11, 0, 0, 0]], ...rare,
    ] as const;
    const shapes = kinds.flatMap(([rock, units]) => {
      expect(DUG.map(({ kind }) => rock.seams.filter((s) => s.ore === kind).reduce((n, s) => n + s.units, 0))).toEqual(units);
      const model = buildRock(rock);
      const stones = model.group.children.filter((o) => o.name === 'oreStones') as THREE.InstancedMesh[];
      expect(stones.map((mesh) => mesh.count)).toEqual(units.filter((n) => n > 0).map((n) => n * CRYSTALS * 3));
      model.dispose();
      return stones.map(({ geometry }) => {
        geometry.computeBoundingBox();
        return `${geometry.type} ${geometry.boundingBox!.getSize(new THREE.Vector3()).toArray().map((n) => n.toFixed(1)).join()}`;
      });
    });
    expect(new Set(shapes).size).toBe(DUG.length);
    // Cold, each is of a colour of its own too.
    expect(new Set(DUG.map(({ kind }) => heatColor(kind, 0).getHex())).size).toBe(DUG.length);
  });

  it('turns where it drifts at the Ring, and lies as it is on the moon, with the sun on one side of it', () => {
    const at = { x: 3, y: 4, z: 5 };
    const [drifting, lying] = (['ring', 'moon'] as const).map((site) => buildRock(rocksOfDay(20_812, site)[0]));
    const turns = [drifting, lying].map((model) => [0, 60_000].map((now) => {
      model.pose(now, at);
      expect(model.group.position).toMatchObject(at);
      return model.group.quaternion.toArray();
    }));
    expect(turns[0][0]).not.toEqual(turns[0][1]);
    expect(turns[1][0]).toEqual(turns[1][1]);
    /** How bright the facets are that face the sun, and those that face away. */
    const brightness = (facing: number): number => {
      const { position, color } = lying.body.geometry.attributes;
      const facet = new THREE.Triangle();
      const normal = new THREE.Vector3();
      let [sum, n] = [0, 0];
      for (let i = 0; i < position.count; i += 3) {
        facet.setFromAttributeAndIndices(position as THREE.BufferAttribute, i, i + 1, i + 2).getNormal(normal);
        if (normal.applyQuaternion(lying.group.quaternion).dot(SUN) * facing < 0.7) continue;
        sum += color.getX(i);
        n += 1;
      }
      return sum / n;
    };
    expect(brightness(1)).toBeGreaterThan(5 * brightness(-1));
    for (const model of [drifting, lying]) model.dispose();
  });
});
