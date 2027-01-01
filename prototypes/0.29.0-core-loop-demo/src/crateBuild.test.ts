// crateBuild.ts tests: a crate stands within its tile, shows all that is in it, one thing a
// unit, and says whose it is.

import * as THREE from 'three';
import { beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { SomeCargo } from './cargo';
import { buildCrate, showCrate } from './crateBuild';
import { CRATE_LIMIT } from './crates';
import type { Crate } from './crates';
import { disposeItemGroup } from './furniture';
import type { BuildCtx } from './furniture';
import { KNITS } from './knitTestKit';
import { MATERIAL_LOOKS } from './materialShapes';
import { noOre, oreInfo, oreOf } from './ore';
import { colorsOf, rollOf } from './rolls';
import { CARD, kindOfPrint } from './books';
import { plain, spun, yarnLook } from './yarn';

/** What is written on the plate, with the size of each line, and what colour it is. */
let written: string[] = [];
const c2d: Record<string, unknown> = {
  font: '', fillRect: () => { ground = c2d.fillStyle; }, strokeRect: () => {},
  putImageData: () => {}, drawImage: () => {}, beginPath: () => {}, arc: () => {}, fill: () => {}, stroke: () => {},
  measureText: (text: string) => ({ width: text.length * 0.6 * Number(/(\d+)px/.exec(c2d.font as string)![1]) }),
  fillText: (text: string) => { written.push(`${text} ${/\d+px/.exec(c2d.font as string)![0]}`); },
};
let ground: unknown;
beforeAll(() => {
  vi.stubGlobal('ImageData', class { constructor(readonly data: Uint8ClampedArray, readonly width: number) {} });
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
    attach: (part: THREE.Object3D) => { group.add(part); },
  } as unknown as BuildCtx);
  return group;
}
const crate = (cargo: SomeCargo, opens: Crate['label']['opens'] = []): Crate =>
  ({ id: 'crate-a', label: { by: { key: 'ann-key', name: 'Ann' }, at: 1, opens }, ore: { ...noOre(), ...cargo }, owes: noOre(), stands: true });

type Many = THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
const piles = (group: THREE.Group): Many[] => group.children.filter((o): o is Many => o instanceof THREE.InstancedMesh);
/** Each thing in it: its colour, which is another for each kind, and where it lies. */
const things = (group: THREE.Group): Array<{ color: number; box: THREE.Box3 }> => piles(group).flatMap((many) => Array.from({ length: many.count }, (_, i) => {
  const [at, color] = [new THREE.Matrix4(), new THREE.Color(1, 1, 1)];
  many.getMatrixAt(i, at);
  if (many.instanceColor) many.getColorAt(i, color);
  return { color: color.multiply(many.material.color).getHex(), box: new THREE.Box3().setFromBufferAttribute(many.geometry.clone().applyMatrix4(at).getAttribute('position') as THREE.BufferAttribute) };
}));
const colors = (group: THREE.Group): number[] => things(group).map(({ color }) => color);
const [IRON, ICE] = [oreInfo('iron').color, oreInfo('ice').color];
const [BEAM, PLATE, BLANKET, PIPE] = (['beam', 'plate', 'insulation', 'copper'] as const).map((kind) => MATERIAL_LOOKS[kind].skin[0]);

it('stands on the floor within its tile, however full, with what is in it between its sides', () => {
  const group = build();
  const all = new THREE.Box3().setFromObject(group, true);
  expect(all.min.y).toBeCloseTo(0);
  expect(Math.max(-all.min.x, all.max.x, -all.min.z, all.max.z)).toBeLessThanOrEqual(0.5);
  for (const kind of ['iron', 'beam', 'plate', 'insulation', 'pipe', 'motor', 'board', plain('ochre')]) {
    showCrate(group, crate({ [kind]: 50 }));
    expect(things(group)).toHaveLength(CRATE_LIMIT * (kind === plain('ochre') ? 2 : 1)); // (a spool has cardboard in it)
    const heap = things(group).reduce((sum, { box }) => sum.union(box), new THREE.Box3());
    expect(Math.max(-heap.min.x, heap.max.x, -heap.min.z, heap.max.z), kind).toBeLessThan(0.43 - 0.035);
    expect(heap.min.y, kind).toBeGreaterThan(0.08); // (in its floor, but not through it)
    expect([heap.max.y > 0.62, heap.max.y < 0.72], kind).toEqual([true, true]); // (over its rim)
    for (const many of piles(group)) expect(many.boundingBox!.containsBox(heap), kind).toBe(true);
  }
});

it('has a lump in it for each unit of ore, in the colour of its kind', () => {
  const group = build();
  expect(colors(group)).toEqual([]);
  showCrate(group, crate({ iron: 3, ice: 1 }));
  expect(colors(group).sort()).toEqual([IRON, IRON, IRON, ICE].sort());
  showCrate(group, crate({ iron: 50 }));
  expect(colors(group)).toEqual(Array.from({ length: 50 }, () => IRON));
  // Two who put something in while out of touch can make it more than it holds.
  showCrate(group, crate({ iron: 70 }));
  expect(colors(group)).toHaveLength(50);
  showCrate(group, undefined);
  expect(colors(group)).toEqual([]);
});

it('has building materials in it as what they are, stacked at its left end, and the ore beside them', () => {
  const group = build();
  const made = [BEAM, PLATE, BLANKET, PIPE];
  expect(new Set([IRON, ICE, ...made]).size).toBe(6);
  showCrate(group, crate({ iron: 5, beam: 12, plate: 9, insulation: 7, pipe: 6 }));
  const middles = (color: number): number[] => things(group).filter((one) => one.color === color).map(({ box }) => (box.min.x + box.max.x) / 2);
  expect([...made, IRON].map((color) => middles(color).length)).toEqual([12, 9, 7, 6, 5]);
  // (Left as one stands before it: its front is at −z.)
  for (const [a, b] of [[BEAM, PLATE], [PLATE, BLANKET], [BLANKET, PIPE], [PIPE, IRON]]) expect(Math.min(...middles(a))).toBeGreaterThan(Math.max(...middles(b)) - 0.03);
  // From the floor up, and a few of them in the middle, away from its sides.
  expect(Math.max(...things(group).map(({ box }) => box.min.y))).toBeLessThan(0.45);
  showCrate(group, crate({ beam: 3, iron: 1 }));
  for (const { box: { min, max } } of things(group)) expect([Math.max(-min.x, max.x, -min.z, max.z) < 0.23, max.y < 0.35]).toEqual([true, true]);
  // More than it holds, and more than makes sense.
  showCrate(group, crate({ iron: 30, beam: 30 }));
  expect([middles(BEAM).length, middles(IRON).length]).toEqual([30, 20]);
  showCrate(group, crate({ iron: 1, beam: 9e15, pipe: 9e15 }));
  expect(colors(group)).toEqual(Array.from({ length: 50 }, () => BEAM));
});

it('has spools of yarn in it, each in its colour, and those of a tweed with bands of the other one', () => {
  const group = build();
  const tweed = spun({ cotton: 8, iron: 2, copper: 2 })!.yarn;
  expect(yarnLook(tweed).fleck).toBeDefined();
  showCrate(group, crate({ iron: 2, [plain('ochre')]: 3, [tweed]: 2 }));
  const all = colors(group);
  const [ochre, body, fleck] = [yarnLook(plain('ochre')).color, yarnLook(tweed).color, yarnLook(tweed).fleck!.color];
  expect([ochre, body, fleck, IRON].map((color) => all.filter((one) => one === color).length)).toEqual([3, 2, 2, 2]);
  expect(all).toHaveLength(9 + 5); // (and the cardboard in each)
});

it('🧶 has rolls of fabric in it, each in its colour, with bands of another one if there is one', () => {
  const group = build();
  const [solid, , isle] = KNITS.map(rollOf);
  showCrate(group, crate({ [solid]: 2, [isle]: 3 }));
  const all = colors(group);
  const of = (color: number): number => all.filter((one) => one === color).length;
  const [main, band] = colorsOf(isle);
  // (The first of both is the same white, and one of a single yarn has no bands.)
  expect([colorsOf(solid), of(main), of(band)]).toEqual([[main], 5, 3]);
  expect(all).toHaveLength(5 + 3 + 5); // (and the cardboard in each)
});

it('📖 has books in it, each in the colour of its cover, and paper', () => {
  const group = build();
  const book = kindOfPrint({ what: 'skill', skill: 'assembly', vol: 1, to: 25, title: 'Screws', by: { key: 'ann-key', name: 'Ann' }, cover: 'card' });
  showCrate(group, crate({ [book]: 3, pageblank: 2 }));
  const all = colors(group);
  expect([all.length, all.filter((one) => one === CARD.assembly).length]).toEqual([3 + 3 + 2, 3]); // (and the pages in each)
});

it('🧶 a pile is no crate, but rolls in a cradle', () => {
  const group = build();
  const big = (): THREE.Mesh[] => group.children.filter((o): o is THREE.Mesh => o instanceof THREE.Mesh && !(o instanceof THREE.InstancedMesh) && o.scale.x > 0.5);
  const before = big();
  const [solid, , isle] = KNITS.map(rollOf);
  const pile = crate({ [solid]: 2, [isle]: 3 });
  showCrate(group, { ...pile, label: { ...pile.label, pile: true } });
  const parts = big();
  expect([parts.length, parts.some((part) => before.includes(part)), colors(group)]).toEqual([2, false, []]);
  group.updateMatrixWorld(true);
  const all = parts.reduce((box, part) => box.union(new THREE.Box3().setFromObject(part)), new THREE.Box3());
  expect([all.min.y > -0.001, all.max.y < 0.8, Math.max(-all.min.x, all.max.x, -all.min.z, all.max.z) < 0.5]).toEqual([true, true, true]);
  // With something else in it, or none, it is a crate again.
  showCrate(group, { ...crate({ [solid]: 2, iron: 1 }), label: { ...pile.label, pile: true } });
  expect([big(), colors(group).length]).toEqual([before, 1 + 2 * 2]);
});

it('is drawn anew when something else is in it, and seen and clicked wherever it lies, though it was empty at first', () => {
  const group = build();
  const down = new THREE.Raycaster(new THREE.Vector3(0.273, 3, -0.273), new THREE.Vector3(0, -1, 0));
  const view = new THREE.Frustum().setFromProjectionMatrix(new THREE.PerspectiveCamera(60, 1, 0.1, 100).projectionMatrix);
  group.updateMatrixWorld(true);
  const versions = (): number[] => piles(group).flatMap(({ instanceMatrix, instanceColor }) => [instanceMatrix.version, ...(instanceColor ? [instanceColor.version] : [])]);
  const before = versions();
  expect(before).toHaveLength(31);
  expect(down.intersectObjects(piles(group))).toEqual([]);
  for (const many of piles(group)) view.intersectsObject(many);
  showCrate(group, crate({ iron: 25, beam: 25 }));
  expect(versions().every((version, i) => version > before[i])).toBe(true);
  expect(down.intersectObjects(piles(group)).length).toBeGreaterThan(0);
  group.position.set(5 * Math.tan(Math.PI / 6) + 0.3, -0.4, -5); // (just in the picture, with its one side)
  group.updateMatrixWorld(true);
  for (const many of piles(group)) expect(view.intersectsObject(many)).toBe(true);
});

it('leaves nothing behind once it is gone', () => {
  const group = build();
  const gone = vi.fn();
  for (const many of piles(group)) many.addEventListener('dispose', gone);
  disposeItemGroup(group);
  expect(gone).toHaveBeenCalledTimes(25);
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

it('📮 has another plate as long as it is on its way, with where it goes on it', () => {
  const group = build();
  const plain = crate({});
  showCrate(group, plain);
  const dark = ground;
  written = [];
  const to = { station: 'moon', room: 'moon-dock', name: 'Ann', at: 9 };
  showCrate(group, { ...plain, label: { ...plain.label, to } });
  expect(written).toEqual(['ANN 46px', 'FROM ANN 32px']);
  expect(ground).not.toBe(dark);
  // (Painted anew, though it might say the same.)
  written = [];
  showCrate(group, { ...plain, label: { ...plain.label, to, came: { key: 'bo-key', name: 'Bo' } } });
  expect([written, ground]).toEqual([['ANN 46px'], dark]);
  // What it pays is on there too, as long as there is that much in it.
  const pays = (iron: number): string => {
    written = [];
    showCrate(group, { ...crate({ iron }), label: { ...plain.label, to, pays: oreOf({ iron: 5 }) } });
    return written[1].replace(/ \d+px$/, '');
  };
  expect([pays(9), pays(2), pays(0)]).toEqual(['FROM ANN, PAYS 5 IRON ORE', 'FROM ANN, PAYS 2 IRON ORE', 'FROM ANN']);
});

it('🛠️ has a lid on it as the box of a machine, and nothing loose in it to be seen', () => {
  const group = build();
  const top = (): number => {
    group.updateMatrixWorld(true);
    return Math.max(...group.children.filter((part) => part.scale.x > 0.5 && !(part instanceof THREE.InstancedMesh)).map((part) => new THREE.Box3().setFromObject(part, true).max.y));
  };
  const open = top();
  const parts = { beam: 4, plate: 2, insulation: 0, copper: 0 };
  const box = crate({ beam: 4, plate: 2 });
  showCrate(group, { ...box, label: { ...box.label, holds: { kind: 'workbench', parts } } });
  expect([things(group), top() > open + 0.03]).toEqual([[], true]);
  expect(written.map((line) => line.replace(/ \d+px$/, ''))).toEqual(expect.arrayContaining(['WORKBENCH', 'BY ANN']));
  const all = new THREE.Box3().setFromObject(group, true);
  expect(Math.max(-all.min.x, all.max.x, -all.min.z, all.max.z)).toBeLessThanOrEqual(0.5);
  // 📈 Of one that came out broken it lies askew, and sparks fly.
  const sparks = (): number => group.children.filter((part) => part instanceof THREE.Mesh && part.geometry instanceof THREE.OctahedronGeometry && part.scale.x > 0.5).length;
  const straight = top();
  expect(sparks()).toBe(0);
  written.length = 0;
  showCrate(group, { ...box, label: { ...box.label, holds: { kind: 'workbench', parts, broken: true } } });
  expect([top() > straight + 0.03, sparks(), things(group)]).toEqual([true, 5, []]);
  expect(written.map((line) => line.replace(/ \d+px$/, ''))).toEqual(expect.arrayContaining(['WORKBENCH', 'BROKEN, BY ANN']));
  const wide = new THREE.Box3().setFromObject(group, true);
  expect(Math.max(-wide.min.x, wide.max.x, -wide.min.z, wide.max.z)).toBeLessThanOrEqual(0.56);
  // Repaired, it is as any other's. Taken apart it is open again.
  showCrate(group, { ...box, label: { ...box.label, holds: { kind: 'workbench', parts } } });
  expect([top(), sparks()]).toEqual([straight, 0]);
  showCrate(group, box);
  expect([things(group).length, top()]).toEqual([6, open]);
});

it('🏷️ has the label that its owner stuck on it under its plate, and none on any other', () => {
  const group = build();
  const sheets = () => group.children.filter((part): part is THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial> => part instanceof THREE.Mesh && part.geometry.getAttribute('position').count === 8);
  const boxes = (): THREE.Box3[] => sheets().map((part) => new THREE.Box3().setFromObject(part)).filter((box) => box.getSize(new THREE.Vector3()).x > 0.1);
  showCrate(group, crate({ iron: 1 }));
  const [[plate], none] = [boxes(), boxes().length];
  const label = { by: { key: 'ann-key', name: 'Ann' }, at: 1, opens: [], tag: { title: 'Copper', ink: 'black' } } as Crate['label'];
  showCrate(group, { ...crate({ iron: 1 }), label });
  const [higher, tag] = boxes().sort((a, b) => b.min.y - a.min.y);
  expect([none, boxes().length, higher.min.y > plate.min.y, higher.min.y >= tag.max.y, tag.min.y > 0.13, higher.max.y < 0.62]).toEqual([1, 2, true, true, true, true]);
  const roll = rollOf(KNITS[0]);
  showCrate(group, { ...crate({ [roll]: 2 }), label: { ...label, pile: true } });
  expect(boxes()).toEqual([]);
  showCrate(group, crate({ iron: 1 }));
  expect([boxes().length, boxes()[0].min.y]).toEqual([1, plate.min.y]);
});
