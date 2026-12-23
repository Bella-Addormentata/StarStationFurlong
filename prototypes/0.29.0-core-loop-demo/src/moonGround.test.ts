// moonGround.ts tests: the moon is a whole ball without a hole in it, flat where
// a ship stands, lit from one side with shadows on it.

import * as THREE from 'three';
import { afterAll, describe, expect, it } from 'vitest';
import { computeOctagonProfile } from './hullSection';
import { buildMoonGround, buildPlanetInSky } from './moonGround';
import type { MoonGround } from './moonGround';
import { SUN } from './moonLight';
import { planetById } from './stations';

/** The ground under a ship with nothing on its hull, by the size of its room,
 *  and how low that hull goes, m. */
function under(width: number, length: number): { ground: MoonGround; lowest: number } {
  const profile = computeOctagonProfile({ halfX: width / 2, halfZ: length / 2 });
  const lowest = Math.min(...profile.outline.map(({ y }) => y));
  return { ground: buildMoonGround(profile, lowest), lowest };
}
const { ground } = under(12, 12);
afterAll(() => ground.dispose());
const dustOf = ({ group }: MoonGround) => group.children[0] as THREE.Mesh;

/** Every facet: its corners, its middle, the way it faces and how bright it is. */
function* facets(of: MoonGround) {
  const { position, color } = dustOf(of).geometry.attributes as Record<string, THREE.BufferAttribute>;
  const facet = new THREE.Triangle();
  for (let i = 0; i < position.count; i += 3) {
    facet.setFromAttributeAndIndices(position, i, i + 1, i + 2);
    yield { corners: [facet.a, facet.b, facet.c], middle: facet.getMidpoint(new THREE.Vector3()), normal: facet.getNormal(new THREE.Vector3()), bright: color.getX(i) };
  }
}
/** How bright the ground is about a place, m. */
function brightAt(x: number, z: number, within = 1.5): number {
  const near = [...facets(ground)].filter(({ middle, normal }) => Math.hypot(middle.x - x, middle.z - z) < within && middle.y > -50 && normal.y > 0.8);
  return near.reduce((sum, { bright }) => sum + bright, 0) / near.length;
}

describe('the ground of the moon', () => {
  it('is a closed skin that faces out, boulders and all', () => {
    const key = (p: THREE.Vector3): string => p.toArray().map((n) => Math.round(n * 500)).join();
    const edges = new Map<string, number>();
    let volume = 0;
    for (const { corners: [a, b, c] } of facets(ground)) {
      volume += a.dot(new THREE.Vector3().crossVectors(b, c)) / 6;
      for (const [from, to] of [[a, b], [b, c], [c, a]]) edges.set(`${key(from)}>${key(to)}`, (edges.get(`${key(from)}>${key(to)}`) ?? 0) + 1);
    }
    // Each edge is run along once each way, by the two facets that share it.
    const odd = [...edges].filter(([edge, n]) => n !== edges.get(edge.split('>').reverse().join('>')));
    expect(odd).toEqual([]);
    expect(volume / ((4 / 3) * Math.PI * 1500 ** 3)).toBeCloseTo(1, 1);
  });

  it.each([[12, 12], [12, 24], [24, 12], [24, 24]])('is flat under a ship of %i by %i metres, which stands on its feet well clear of it', (width, length) => {
    const { ground: here, lowest } = under(width, length);
    expect(here.depth + lowest).toBeCloseTo(1.7, 6);
    for (const [x, z] of [[0, 0], [width / 2, 0], [0, length / 2], [width / 2, length / 2]]) {
      expect(here.highest(x, z, 0.5)).toBeGreaterThan(-here.depth - 0.4);
      expect(here.highest(x, z, 0.5)).toBeLessThan(-here.depth + 0.4);
    }
    const { min, max } = new THREE.Box3().setFromObject(here.legs);
    expect(min.y).toBeCloseTo(-here.depth, 1);
    expect(max.y).toBeLessThan(0);
    here.unfold(0);
    expect(here.legs.visible).toBe(false);
    here.unfold(0.5);
    expect([here.legs.visible, here.legs.scale.y]).toEqual([true, 0.5]);
    here.dispose();
  });

  it('is as high as it says round the edge of a rock', () => {
    // Out where the rocks stand.
    const [x, z, radius] = [30, -34, 9];
    dustOf(ground).updateMatrixWorld();
    const down = new THREE.Raycaster();
    const heights = Array.from({ length: 24 }, (_, k) => (k * Math.PI) / 12).map((turn) => {
      down.set(new THREE.Vector3(x + radius * Math.cos(turn), 60, z + radius * Math.sin(turn)), new THREE.Vector3(0, -1, 0));
      return down.intersectObject(dustOf(ground))[0].point.y;
    });
    expect(Math.abs(ground.highest(x, z, radius) - Math.max(...heights))).toBeLessThan(0.8);
  });

  it('is dark in the shadow of the ship and of what stands on it, and nowhere else', () => {
    const rock = { at: { x: 30, y: -ground.depth, z: -30 }, radius: 8 };
    const behind = (at: { x: number; z: number }, away: number) => [at.x - SUN.x * away, at.z - SUN.z * away] as const;
    ground.shade([]);
    const [open, ship] = [brightAt(...behind(rock.at, 11)), brightAt(...behind({ x: 0, z: 0 }, 6))];
    expect(ship).toBeLessThan(0.3 * brightAt(...behind({ x: 0, z: 0 }, -14)));
    ground.shade([rock]);
    expect(brightAt(...behind(rock.at, 11))).toBeLessThan(0.3 * open);
    expect(brightAt(...behind(rock.at, -14))).toBeGreaterThan(0.5 * open);
    // Lit anew each time, not darkened again.
    ground.shade([]);
    expect(brightAt(...behind(rock.at, 11))).toBe(open);
  });
});

describe('the planet in the sky', () => {
  it('is over the horizon, nearer than the stars, bright on the side of the sun', () => {
    const planet = buildPlanetInSky(planetById('planet-sovereign'));
    const { x, y, z } = planet.position;
    expect(y).toBeGreaterThan(40);
    expect(Math.hypot(x, y, z)).toBeLessThan(280);
    const { position, color } = (planet.children[0] as THREE.Mesh).geometry.attributes as Record<string, THREE.BufferAttribute>;
    const light = (facing: number): number => {
      const at = Array.from({ length: position.count }, (_, i) => i)
        .filter((i) => facing * new THREE.Vector3().fromBufferAttribute(position, i).normalize().dot(SUN) > 0.7);
      return at.reduce((sum, i) => sum + color.getY(i), 0) / at.length;
    };
    expect(light(1)).toBeGreaterThan(8 * light(-1));
  });
});
