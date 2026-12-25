// crateBuild.ts tests: a crate stands within its tile, shows what is in it, a lump a unit,
// and says whose it is.

import * as THREE from 'three';
import { beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { buildCrate, showCrate } from './crateBuild';
import { CRATE_LIMIT } from './crates';
import type { Crate } from './crates';
import type { BuildCtx } from './furniture';
import { noOre, oreInfo, oreOf } from './ore';

/** What is written on the plate, with the size of each line. */
let written: string[] = [];
beforeAll(() => {
  const c2d: Record<string, unknown> = {
    font: '', fillRect: () => {}, strokeRect: () => {},
    measureText: (text: string) => ({ width: text.length * 0.6 * Number(/(\d+)px/.exec(c2d.font as string)![1]) }),
    fillText: (text: string) => { written.push(`${text} ${/\d+px/.exec(c2d.font as string)![0]}`); },
  };
  vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => c2d }) });
});
beforeEach(() => { written = []; });

function build(): THREE.Group {
  const group = new THREE.Group();
  buildCrate({
    itemId: 'crate-a',
    m: (color: number, roughness = 0.5, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness }),
    place: (geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(x, y, z);
      group.add(mesh);
      return mesh;
    },
  } as unknown as BuildCtx);
  return group;
}
const crate = (ore: Parameters<typeof oreOf>[0], opens: Crate['label']['opens'] = []): Crate =>
  ({ id: 'crate-a', label: { by: { key: 'ann-key', name: 'Ann' }, at: 1, opens }, ore: oreOf(ore), owes: noOre(), stands: true });
const oreIn = (group: THREE.Group): THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial> =>
  group.children.find((o) => ((o as THREE.Mesh).material as THREE.MeshStandardMaterial).vertexColors) as never;
/** The colours of the lumps that show, one after the other. */
function lumps(group: THREE.Group): number[] {
  const { geometry } = oreIn(group);
  const [color, each] = [geometry.getAttribute('color'), geometry.getAttribute('position').count / CRATE_LIMIT];
  const shown = geometry.drawRange.count / each;
  expect(Number.isInteger(shown)).toBe(true);
  return Array.from({ length: shown }, (_, i) => new THREE.Color().fromBufferAttribute(color as THREE.BufferAttribute, i * each).getHex());
}

it('stands on the floor within its tile, however full, with the lumps between its sides', () => {
  const group = build();
  showCrate(group, crate({ iron: 50 }));
  const all = new THREE.Box3().setFromObject(group, true);
  expect(all.min.y).toBeCloseTo(0);
  expect(Math.max(-all.min.x, all.max.x, -all.min.z, all.max.z)).toBeLessThanOrEqual(0.5);
  const heap = new THREE.Box3().setFromObject(oreIn(group), true);
  expect(Math.max(-heap.min.x, heap.max.x, -heap.min.z, heap.max.z)).toBeLessThan(0.43 - 0.035);
  expect(heap.min.y).toBeGreaterThan(0.08); // (in its floor, but not through it)
});

it('has a lump in it for each unit, in the colour of its kind', () => {
  const group = build();
  expect(lumps(group)).toEqual([]);
  const { version } = oreIn(group).geometry.getAttribute('color') as THREE.BufferAttribute;
  showCrate(group, crate({ iron: 3, ice: 1 }));
  expect((oreIn(group).geometry.getAttribute('color') as THREE.BufferAttribute).version).toBe(version + 1);
  const [iron, ice] = [oreInfo('iron').color, oreInfo('ice').color];
  expect(lumps(group).sort()).toEqual([iron, iron, iron, ice].sort());
  showCrate(group, crate({ iron: 50 }));
  expect(lumps(group)).toEqual(Array.from({ length: 50 }, () => iron));
  // Two who put something in while out of touch can make it more than it holds.
  showCrate(group, crate({ iron: 70 }));
  expect(lumps(group)).toHaveLength(50);
  showCrate(group, undefined);
  expect(lumps(group)).toEqual([]);
});

it('says whose it is and for whom, long names smaller, and is painted again only for something new', () => {
  const group = build();
  const plate = group.children.map((o) => ((o as THREE.Mesh).material as THREE.MeshBasicMaterial).map).find((map) => map)!;
  const { version } = plate;
  showCrate(group, crate({ iron: 3 }));
  expect(written).toEqual(['ANN 46px']);
  showCrate(group, crate({ iron: 4 }));
  expect([written.length, plate.version]).toEqual([1, version + 1]);
  written = [];
  showCrate(group, crate({}, [{ key: 'bo-key', name: 'Bartholomew of the Hub' }]));
  expect(written[0]).toBe('ANN 46px');
  const [, size] = /^FOR BARTHOLOMEW OF THE HUB (\d+)px$/.exec(written[1])!;
  expect(26 * 0.6 * Number(size)).toBeLessThanOrEqual(320 - 36);
  written = [];
  showCrate(group, undefined);
  expect(written).toEqual([' 46px']);
});
