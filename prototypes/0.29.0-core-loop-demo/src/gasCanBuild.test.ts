// gasCanBuild.ts tests: a gas can stands within its tile, and shows what is in it, how much of that,
// and whose it is.

import * as THREE from 'three';
import { beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { Cargo } from './cargo';
import type { CrateLabel } from './crates';
import { FURNITURE_DEFS, disposeItemGroup } from './furniture';
import type { BuildCtx } from './furniture';
import { FLUIDS } from './gasCan';
import { buildGasCan, showCan } from './gasCanBuild';
import { noOre } from './ore';

/** What is written on the plate, and on what ground. */
let written: string[] = [];
let ground: unknown;
let painted = 0;
const c2d: Record<string, unknown> = {
  font: '', fillRect: () => { ground = c2d.fillStyle; painted++; }, strokeRect: () => {}, beginPath: () => {}, moveTo: () => {}, lineTo: () => {}, stroke: () => {},
  createLinearGradient: () => ({ addColorStop: () => {} }),
  measureText: (text: string) => ({ width: text.length * 20 }),
  fillText: (text: string) => { if (text) written.push(text); },
};
beforeAll(() => {
  vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => c2d }) });
});
beforeEach(() => { written = []; });

function build(itemId = 'can-a'): THREE.Group {
  const group = new THREE.Group();
  buildGasCan({
    itemId,
    m: (color: number, roughness = 0.5, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness }),
    flat: (color: number) => new THREE.MeshBasicMaterial({ color }),
    place: (geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(x, y, z);
      group.add(mesh);
      return mesh;
    },
  } as unknown as BuildCtx);
  group.updateMatrixWorld(true);
  return group;
}
const can = (inside: Partial<Cargo> = {}, more: Partial<CrateLabel> = {}): Parameters<typeof showCan>[1] =>
  ({ label: { by: { key: 'ann-key', name: 'Ann' }, at: 1, opens: [], ...more }, ore: { ...noOre(), ...inside } });
type Part = THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
const parts = (group: THREE.Group): Array<{ part: Part; box: THREE.Box3 }> => (group.children as Part[]).map((part) => ({ part, box: new THREE.Box3().setFromObject(part, true) }));
/** The stripe round it is as wide as the cylinder and a few centimeters high; the needle is its smallest part. */
const stripe = (group: THREE.Group): Part => parts(group).find(({ box }) => box.max.x - box.min.x > 0.6 && box.max.y - box.min.y < 0.1)!.part;
const needle = (group: THREE.Group): Part => parts(group).reduce((a, b) => (a.box.getSize(new THREE.Vector3()).length() < b.box.getSize(new THREE.Vector3()).length() ? a : b)).part;

it('stands on the floor within its tile, as tall as a machine rack', () => {
  const all = new THREE.Box3().setFromObject(build(), true);
  expect(all.min.y).toBeCloseTo(0, 2);
  expect(Math.max(-all.min.x, all.max.x, -all.min.z, all.max.z)).toBeLessThanOrEqual(0.5);
  expect([all.max.y > 1.85, all.max.y < 1.95]).toEqual([true, true]);
  expect(FURNITURE_DEFS['gas-can'].footprint).toEqual(FURNITURE_DEFS['machine-rack'].footprint);
});

it('costs no more to draw than a room full of them can be', () => {
  const group = build();
  const corners = parts(group).reduce((sum, { part: { geometry } }) => sum + (geometry.index ?? geometry.getAttribute('position')).count, 0);
  expect([corners / 3 < 6500, group.children.length]).toEqual([true, 6]);
  // Their paint is one of a few pictures that they share.
  painted = 0;
  const maps = new Set(Array.from({ length: 24 }, (_, i) => build(`can-${i}`)).flatMap((one) => parts(one).map(({ part }) => part.material.map).filter((map) => map?.userData.sharedCache)));
  expect([maps.size, painted < 3 * 80 + 24 * 2]).toEqual([4, true]);
});

it('has the color of what is in it round it, and a needle that says how much', () => {
  const group = build();
  const color = (): string => `#${stripe(group).material.color.getHexString()}`;
  const turned = (): number => Math.round((needle(group).rotation.z * 180) / Math.PI) + 0;
  const [empty, left] = [color(), turned()];
  expect(left).toBe(-135);
  for (const { kind, css, holds } of FLUIDS) {
    showCan(group, can({ [kind]: holds / 2 }));
    expect([color(), turned()], kind).toEqual([css, 0]);
  }
  // Two who filled it while out of touch can have put more in than it holds.
  showCan(group, can({ hydrogen: 1400 }));
  expect(turned()).toBe(135);
  showCan(group, undefined);
  expect([color(), turned()]).toEqual([empty, left]);
  expect(new Set([empty, ...FLUIDS.map(({ css }) => css)]).size).toBe(5);
});

it('says whose it is on its plate, and is painted again only for something new', () => {
  const group = build();
  const plate = parts(group).map(({ part }) => part.material.map).find((map) => map && !map.userData.sharedCache)!;
  const { version } = plate;
  showCan(group, can({ hydrogen: 1000 }));
  expect(written).toEqual(['1,000 HYDROGEN', 'ANN']);
  const dark = ground;
  showCan(group, can({ hydrogen: 1000 }));
  expect([written.length, plate.version]).toEqual([2, version + 1]);
  // 📮 One that is sent somewhere has a yellow one.
  showCan(group, can({ hydrogen: 1000 }, { to: { station: 'moon', room: 'moon-dock', name: 'Moon base', at: 9 } }));
  expect([written.slice(2), ground === dark, plate.version]).toEqual([['TO MOON BASE', '1,000 HYDROGEN, FROM ANN'], false, version + 2]);
  // (One that nobody says anything of has none.)
  showCan(group, undefined);
  expect([written.length, ground, plate.version]).toEqual([4, dark, version + 3]);
});

it('leaves nothing behind once it is gone but the paint, which others still have', () => {
  const group = build();
  const gone = vi.fn();
  for (const { part } of parts(group)) {
    part.geometry.addEventListener('dispose', gone);
    part.material.addEventListener('dispose', gone);
    part.material.map?.addEventListener('dispose', gone);
  }
  disposeItemGroup(group);
  expect(gone).toHaveBeenCalledTimes(2 * 6 + 1);
});
