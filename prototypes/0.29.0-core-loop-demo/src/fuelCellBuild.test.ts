// fuelCellBuild.ts tests: the fuel cell fits its tile, says what the station's
// hydrogen does, and glows while it makes power.

import * as THREE from 'three';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PropAnimHandle } from './devices';
import { buildFuelCell } from './fuelCellBuild';
import type { BuildCtx } from './furniture';
import { setGridHere } from './powerState';
import type { GridHydrogen, GridPower } from './stationPower';

const written: string[] = [];
beforeAll(() => {
  const c2d = new Proxy({}, { get: (_, key) => (key === 'fillText' ? (text: string) => written.push(text) : () => {}), set: () => true });
  vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => c2d }) });
});

let group: THREE.Group;
let anim: PropAnimHandle;
beforeEach(() => {
  setGridHere(null);
  group = new THREE.Group();
  buildFuelCell({
    itemId: 'f',
    m: (color: number) => new THREE.MeshStandardMaterial({ color }),
    flat: (color: number) => new THREE.MeshBasicMaterial({ color }),
    place: (geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number, ry = 0) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(x, y, z);
      mesh.rotation.y = ry;
      group.add(mesh);
      return mesh;
    },
  } as unknown as BuildCtx);
  group.traverse((o) => { anim = (o.userData.propAnim as PropAnimHandle | undefined) ?? anim; });
  written.length = 0;
});
afterEach(() => setGridHere(null));

const grid = (hydrogen?: Partial<GridHydrogen>): GridPower => ({
  modules: [], use: 0, make: 0, shore: [], comes: 0, short: 0,
  ...(hydrogen && { hydrogen: { rooms: [], held: 4200, hold: 10_000, gives: 0, most: 10_000, takes: 0, rate: 0, tanks: [], ...hydrogen } }),
});
/** All its light together. */
const glow = (): number => {
  let sum = 0;
  group.traverse((o) => {
    if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshBasicMaterial && !o.material.map) sum += o.material.color.r + o.material.color.g + o.material.color.b;
  });
  return sum;
};

describe('the fuel cell', () => {
  it('stands within its tile, on the floor', () => {
    const box = new THREE.Box3().setFromObject(group, true);
    for (const side of [-box.min.x, box.max.x, -box.min.z, box.max.z]) expect(side).toBeLessThanOrEqual(0.5);
    expect(box.min.y).toBeCloseTo(0);
    expect(box.max.y).toBeLessThan(1.8);
  });

  it('says nothing of the hydrogen before the station\'s power is known', () => {
    setGridHere(grid({ hold: 0, held: 0 }));
    anim.update(0.1);
    written.length = 0;
    setGridHere(null);
    anim.update(0.1);
    expect(written).toEqual(['FUEL CELL', 'STANDS BY', 'HYDROGEN', '', '']);
  });

  it("says how much the station has, and what becomes of it, only when that changes", () => {
    setGridHere(grid({ gives: 5000, rate: -5000 }));
    anim.update(0.1);
    expect(written).toEqual(['FUEL CELL', 'MAKES POWER', 'HYDROGEN 42%', 'Gives 5 kW', 'Empty in 50 min']);
    setGridHere(grid({ gives: 5000, rate: -5000, held: 4199 }));
    anim.update(0.1);
    expect(written).toHaveLength(5);
    setGridHere(grid({ hold: 0, held: 0 }));
    anim.update(0.1);
    expect(written.slice(5)).toEqual(['FUEL CELL', 'STANDS BY', 'NO HYDROGEN TANK', 'No hydrogen', 'An electrolysis machine makes it']);
  });

  it('glows while it makes power, and goes out after', () => {
    const idle = glow();
    setGridHere(grid({ gives: 5000, rate: -5000 }));
    for (let i = 0; i < 20; i++) anim.update(0.1);
    expect(glow()).toBeGreaterThan(idle * 1.5);
    setGridHere(grid());
    for (let i = 0; i < 20; i++) anim.update(0.1);
    expect(glow()).toBeCloseTo(idle, 5);
  });
});
