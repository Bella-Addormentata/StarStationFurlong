// swapMatBuild.ts tests: a mat has a half for each of two players, the right way up for whoever
// stands at it, with lumps of what lies there, and is green where somebody says OK.

import * as THREE from 'three';
import { beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { LUMPS } from './backpack';
import { PAPER } from './bookKinds';
import { CARD, kindOfPrint } from './books';
import { disposeItemGroup } from './furniture';
import type { BuildCtx } from './furniture';
import { KNITS } from './knitTestKit';
import { noOre, oreInfo, oreOf } from './ore';
import { colorsOf, rollOf } from './rolls';
import { buildSwapMat, showMat } from './swapMatBuild';
import { MAT } from './swaps';
import { plain, yarnLook } from './yarn';

/** What is painted: words with where they are on the canvas and whether they are upside down, and
 *  the colour of the field at a spot, by what was filled last there. */
let words: Array<{ text: string; x: number; y: number; turned: boolean }> = [];
let fields: Array<{ color: string; x0: number; y0: number; x1: number; y1: number }> = [];
beforeAll(() => {
  let now = { x: 0, y: 0, turned: false };
  const kept: Array<typeof now> = [];
  const at = (x: number, y: number) => (now.turned ? { x: now.x - x, y: now.y - y } : { x: now.x + x, y: now.y + y });
  const c2d = {
    font: '', fillStyle: '',
    save: () => { kept.push({ ...now }); }, restore: () => { now = kept.pop()!; },
    translate: (x: number, y: number) => { now = { ...now, ...at(x, y) }; },
    rotate: (by: number) => { now = { ...now, turned: now.turned !== (Math.abs(by - Math.PI) < 1e-9) }; },
    fillRect(x: number, y: number, w: number, h: number) {
      const [one, other] = [at(x, y), at(x + w, y + h)];
      fields.push({ color: this.fillStyle, x0: Math.min(one.x, other.x), x1: Math.max(one.x, other.x), y0: Math.min(one.y, other.y), y1: Math.max(one.y, other.y) });
    },
    measureText(text: string) { return { width: text.length * Number(/(\d+)px/.exec(this.font)![1]) * 0.6 }; },
    fillText: (text: string, x: number, y: number) => { words.push({ text, ...at(x, y), turned: now.turned }); },
    strokeRect() {}, beginPath() {}, lineTo() {}, closePath() {}, fill() {},
  };
  vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => c2d }) });
});
beforeEach(() => { [words, fields] = [[], []]; });

function build(): THREE.Group {
  const group = new THREE.Group();
  buildSwapMat({
    itemId: 'mat-a',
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
const [ann, bo] = [{ key: 'ann-key', name: 'Ann' }, { key: 'bo-key', name: 'Bo' }];
const on = (a = noOre(), b = noOre(), ok = { a: false, b: false }) => ({ of: { a: ann, b: bo }, ore: { a, b }, ok });
type Part = THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
const top = (group: THREE.Group): Part => (group.children as Part[]).find(({ material }) => material.map)!;
/** The heap at the front, which is the side of `a`, and the other. */
const heaps = (group: THREE.Group): THREE.InstancedMesh[] =>
  group.children.filter((o): o is THREE.InstancedMesh => o instanceof THREE.InstancedMesh).sort((one, other) => one.position.z - other.position.z);

/** How far they really reach. */
function lumpsBox(heap: THREE.InstancedMesh): THREE.Box3 {
  heap.updateMatrixWorld();
  const [box, at, own] = [new THREE.Box3(), heap.geometry.getAttribute('position'), new THREE.Matrix4()];
  for (let i = 0; i < heap.count; i++) {
    heap.getMatrixAt(i, own);
    for (let v = 0; v < at.count; v++) box.expandByPoint(new THREE.Vector3().fromBufferAttribute(at, v).applyMatrix4(own).applyMatrix4(heap.matrixWorld));
  }
  return box;
}

it('has lumps of what lies on either side, more the more that is, and none for nothing', () => {
  const group = build();
  const [front, back] = heaps(group);
  expect([front.count, back.count, front.position.z, back.position.z]).toEqual([0, 0, expect.any(Number), -front.position.z]);
  showMat(group, on(oreOf({ iron: 3 }), oreOf({ ice: 50 })));
  const color = new THREE.Color();
  front.getColorAt(0, color);
  expect([front.count > 0, front.count < LUMPS, color.getHex(), back.count]).toEqual([true, true, oreInfo('iron').color, LUMPS]);
  showMat(group, null);
  expect([front.count, back.count]).toEqual([0, 0]);
  // They lie on it, each on its own half.
  showMat(group, on(oreOf({ iron: 50 }), oreOf({ ice: 50 })));
  for (const heap of heaps(group)) {
    const box = lumpsBox(heap);
    expect([box.min.y > 0 && box.min.y < 0.03, box.max.x < MAT.w / 2, box.min.x > -MAT.w / 2, box.min.z * box.max.z > 0, Math.max(-box.min.z, box.max.z) < MAT.d / 2]).toEqual(Array(5).fill(true));
  }
});

it('has a roll of fabric, a spool of yarn and a book lie there as what they are, and not as lumps', () => {
  const group = build();
  const [roll, yarn] = [rollOf(KNITS[1]), plain('rust')];
  showMat(group, on({ ...noOre(), [roll]: 1 }, { ...oreOf({ iron: 5 }), [yarn]: 45 }));
  const [front, back] = heaps(group);
  const shown = (heap: THREE.InstancedMesh): number[][] => (heap.children as THREE.InstancedMesh[]).filter(({ count }) => count > 0).map((part) => {
    const color = new THREE.Color();
    part.getColorAt(0, color);
    return [part.count, color.getHex()];
  });
  // The roll is one of its yarns with bands of the next, and a tube looks out of it.
  expect([front.count, shown(front).length]).toEqual([0, 3]);
  expect(shown(front).map(([, color]) => color)).toEqual(expect.arrayContaining(colorsOf(roll).slice(0, 2)));
  expect([back.count > 0, back.count + shown(back)[0][0], shown(back)[0][1]]).toEqual([true, LUMPS, yarnLook(yarn).color]);
  // 📖 Leaves in a cover, and paper that has none.
  const book = kindOfPrint({ what: 'skill', skill: 'assembly', vol: 1, to: 25, title: 'Racks', by: { key: 'ann-key', name: 'Ann' }, cover: 'card' });
  showMat(group, on({ ...noOre(), [book]: 1 }, { ...noOre(), [PAPER]: 2 }));
  expect([front, back].map((heap) => [heap.count, shown(heap).map(([many]) => many)])).toEqual([[0, [1, 1]], [0, [1]]]);
  expect(shown(front).map(([, color]) => color)).toContain(CARD.assembly);
  showMat(group, null);
  expect([...shown(front), ...shown(back)]).toEqual([]);
  let gone = 0;
  for (const heap of [front, back]) for (const part of heap.children as THREE.InstancedMesh[]) part.addEventListener('dispose', () => { gone += 1; });
  disposeItemGroup(group);
  expect(gone).toBe(16);
});

it('hides no name behind a few lumps, seen from the other end', () => {
  const group = build();
  const few = { ...on(oreOf({ iron: 10 }), oreOf({ ice: 10 })) };
  showMat(group, few);
  const canvas = top(group).material.map!.image as { width: number; height: number };
  group.updateMatrixWorld(true);
  for (const [name, end] of [['ANN', 1], ['BO', -1]] as const) {
    const { x, y } = words.find(({ text }) => text === name)!;
    // Behind the fox at the end of the other, and over its shoulder (swapMatFloor.ts matView).
    const eye = new THREE.Vector3(-0.6 * end, 2.2, 3.1 * end);
    for (const aside of [-30, 0, 30]) {
      const at = new THREE.Vector3(((x + aside) / canvas.width - 0.5) * MAT.w, 0.032, (y / canvas.height - 0.5) * MAT.d);
      const ray = new THREE.Raycaster(eye, at.clone().sub(eye).normalize(), 0, eye.distanceTo(at) - 0.01);
      expect(ray.intersectObjects(heaps(group)).length, `${name}, ${aside} px aside`).toBe(0);
    }
  }
});

it('says whose side each is to whoever stands at it, and turns green where they say OK', () => {
  const group = build();
  const drawn = (): number => top(group).material.map!.version;
  const before = drawn();
  showMat(group, on());
  const canvas = top(group).material.map!.image as { width: number; height: number };
  // The far edge of the canvas is at the front, where `a` stands, and reads it the other way up.
  const { geometry } = top(group);
  const [at, uv] = [geometry.getAttribute('position'), geometry.getAttribute('uv')];
  const far = Array.from({ length: at.count }, (_, i) => i).filter((i) => uv.getY(i) === 1);
  expect(far.map((i) => at.getZ(i))).toEqual(far.map(() => expect.closeTo(-MAT.d / 2, 5)));
  expect(words.map(({ text, x, y, turned }) => [text, x === canvas.width / 2, y < canvas.height / 2, turned])).toEqual([['ANN', true, true, true], ['BO', true, false, false]]);
  expect(drawn()).toBeGreaterThan(before);
  /** What is painted there. */
  const field = (y: number): string => fields.filter(({ x0, x1, y0, y1 }) => x0 < 40 && x1 > 40 && y0 < y && y1 > y).at(-1)!.color;
  const [annField, boField] = [field(200), field(canvas.height - 200)];
  expect(annField).not.toBe(boField);
  // Nothing is painted again for a change of what lies there.
  words = [];
  showMat(group, on(oreOf({ iron: 9 })));
  expect(words).toEqual([]);
  showMat(group, on(oreOf({ iron: 9 }), oreOf({ ice: 1 }), { a: true, b: false }));
  expect(words.map(({ text, turned }) => [text, turned])).toEqual([['ANN', true], ['SAYS OK', true], ['BO', false]]);
  expect([field(200) === annField, field(canvas.height - 200)]).toEqual([false, boField]);
  // Nobody knows whose it is: then nothing is written on it.
  words = [];
  showMat(group, null);
  expect(words.map(({ text }) => text).join('')).toBe('');
});

it('lies flat on the floor, over a rug, and is as big as it says', () => {
  const box = new THREE.Box3().setFromObject(build());
  const size = box.getSize(new THREE.Vector3());
  expect([size.x, size.z, box.min.y]).toEqual([expect.closeTo(MAT.w, 5), expect.closeTo(MAT.d, 5), expect.closeTo(0, 5)]);
  expect([top(build()).position.y > 0.022, top(build()).position.y < 0.05]).toEqual([true, true]);
});

it('lets go of all it is made of', () => {
  const group = build();
  const gone = new Set<unknown>();
  const parts = group.children as Part[];
  const made = parts.flatMap((part) => [part.geometry, ...(part instanceof THREE.InstancedMesh ? [part] : [])]) as THREE.EventDispatcher<{ dispose: object }>[];
  for (const one of made) one.addEventListener('dispose', () => gone.add(one));
  disposeItemGroup(group);
  expect(made.filter((one) => !gone.has(one))).toEqual([]);
});
