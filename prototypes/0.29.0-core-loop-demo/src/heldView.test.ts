/**
 * ✋ What a fox has in its arms: the piece itself, before its chest, over its head or under
 * its arm, for as long as it stands or walks; and nothing is left of it afterwards.
 */
import * as THREE from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { isLiftable, isLight, type Held } from './arms';
import { FURNITURE_DEFS, disposeItemGroup } from './furniture';
import type { FurnitureKind, Rot } from './furniture';
import type { SomeCargo } from './cargo';
import { FLUIDS } from './gasCan';
import { KNITS } from './knitTestKit';
import { noOre, oreOf } from './ore';
import { rollOf } from './rolls';

/** A canvas whose 2-D context draws nothing. */
function fakeCanvas() {
  const ctx = new Proxy({} as Record<PropertyKey, unknown>, {
    get: (target, key) => {
      if (key in target) return target[key];
      if (key === 'measureText') return () => ({ width: 40 });
      if (key === 'createLinearGradient' || key === 'createRadialGradient') return () => ({ addColorStop: () => undefined });
      if (key === 'getImageData') return () => ({ data: new Uint8ClampedArray(4) });
      return () => undefined;
    },
    set: (target, key, value) => { target[key] = value; return true; },
  });
  return { width: 0, height: 0, style: {}, getContext: () => ctx };
}
vi.stubGlobal('document', { createElement: fakeCanvas });
vi.stubGlobal('window', { location: { search: '' } });
const { VoxelCharacter } = await import('./voxelCharacter');
const { buildHeld, buildPiece, buildRoll, frontToFox, lengthwise } = await import('./heldView');
const { isAlong } = await import('./jackFloor');

let clock = 0;
beforeEach(() => {
  clock = 5000;
  vi.spyOn(performance, 'now').mockImplementation(() => clock);
});

const KINDS = (Object.keys(FURNITURE_DEFS) as FurnitureKind[]).filter(isLight);
const label = { by: { key: 'k', name: 'Ann' }, at: 1, opens: 'all' as const };
const held = (kind: FurnitureKind, turn?: Rot): Held => ({ kind, ...(turn && { turn }), ...(kind === 'cargo-crate' && { crate: { label, ore: oreOf({ iron: 9 }) } }) });
const meshes = (view: THREE.Object3D): THREE.Mesh[] => {
  const all: THREE.Mesh[] = [];
  view.updateMatrixWorld(true);
  view.traverse((part) => { if (part instanceof THREE.Mesh) all.push(part); });
  return all;
};
const box = (view: THREE.Object3D): THREE.Box3 => new THREE.Box3().setFromObject(view);

describe('a piece in the arms', () => {
  it.each(KINDS)('%s: is off the floor, before the fox and not in it, however it is turned', (kind) => {
    for (const turn of [0, 1, 2, 3] as const) {
      const view = buildHeld(held(kind, turn));
      const parts = meshes(view.group);
      expect(parts.length).toBeGreaterThan(0);
      expect(box(view.group).min.y).toBeGreaterThan(0.3);
      // (Of flowers and balloons there is less to be seen than there is of the pane they are on.)
      const belly = new THREE.Box3(new THREE.Vector3(-0.35, 0.5, -0.3), new THREE.Vector3(0.35, 1.2, 0.3));
      if (!/bouquet|balloons/.test(kind)) expect(parts.filter((part) => box(part).intersectsBox(belly))).toEqual([]);
      // No light of its own, and a click goes to what is behind it.
      view.group.traverse((part) => expect(part).not.toBeInstanceOf(THREE.Light));
      expect(new THREE.Raycaster(new THREE.Vector3(0, 1, 9), new THREE.Vector3(0, 0, -1)).intersectObject(view.group)).toEqual([]);
      const paws = view.arms.filter((pose) => pose !== null);
      expect(paws.length).toBe(kind === 'surfboard' && turn % 2 === 0 ? 1 : 2);
      view.dispose();
    }
  });

  it('is not before its face, unless it is taller than that', () => {
    const low = KINDS.filter((kind) => kind !== 'surfboard').map((kind) => [kind, box(buildHeld(held(kind)).group)] as const).filter(([, { min, max }]) => max.y - min.y < 1.09);
    expect(low.length).toBeGreaterThan(10);
    for (const [kind, { min, max }] of low) expect([kind, min.y >= 0.349, max.y <= 1.451]).toEqual([kind, true, true]);
  });

  it('has its pole at the belly and its shade over the ears, if it is a parasol', () => {
    for (const kind of ['parasol', 'tiki-parasol'] as const) {
      const parts = meshes(buildHeld(held(kind)).group).map(box);
      const pole = parts.filter(({ min }) => min.y < 1.4);
      expect(Math.min(...pole.map(({ min }) => min.z))).toBeCloseTo(0.37, 2);
      const head = new THREE.Box3(new THREE.Vector3(-0.35, 1.45, -0.4), new THREE.Vector3(0.35, 2.55, 0.35));
      expect(parts.filter((part) => part.intersectsBox(head))).toEqual([]);
      // Yet a paw is on the pole: that is no further up than the paws are.
      expect(Math.min(...pole.map(({ min }) => min.y))).toBeLessThan(1.1);
    }
  });

  it('is held close if it is a bunch of flowers, and with spread arms if it is a chair', () => {
    const [flowers, chair] = (['rose-bouquet', 'armchair-left'] as const).map((kind) => buildHeld(held(kind)));
    expect(flowers.group.children[0].position.z).toBeCloseTo(0.82, 2);
    expect([flowers.arms[0]!.z, flowers.arms[1]!.z]).toEqual([expect.closeTo(0.42, 1), expect.closeTo(-0.42, 1)]);
    expect([chair.arms[0]!.z, chair.arms[1]!.z]).toEqual([expect.closeTo(-0.45, 1), expect.closeTo(0.45, 1)]);
  });

  it('turns by a quarter to the left, seen from above', () => {
    const [from, to] = [0, 1].map((turn) => buildHeld(held('armchair-left', turn as Rot)).group.children[0].rotation.y);
    expect(to - from).toBeCloseTo(Math.PI / 2, 6);
  });

  it('has its nose ahead, to one side, back, or to the other, if it is a long board', () => {
    for (const [turn, ...way] of [[0, 0, 1], [1, 1, 0], [2, 0, -1], [3, -1, 0]] as const) {
      const view = buildHeld(held('surfboard', turn));
      const [body, nose] = meshes(view.group).map((part) => box(part).getCenter(new THREE.Vector3()));
      const to = nose.sub(body).normalize();
      expect([turn, to.x, to.z]).toEqual([turn, expect.closeTo(way[0], 1), expect.closeTo(way[1], 1)]);
      // Across the fox it is before both paws.
      if (turn % 2) expect(box(view.group).min.z).toBeGreaterThan(0.5);
    }
  });

  it('has its front to the fox at first', () => {
    for (const kind of KINDS) {
      const { seats, device } = FURNITURE_DEFS[kind];
      if (!seats?.length && !device) continue;
      const front = seats?.[0]?.faceAngle ?? Math.atan2(device!.front.x, device!.front.z);
      const faces = front + (frontToFox(kind) * Math.PI) / 2;
      expect([kind, Math.cos(faces)]).toEqual([kind, expect.closeTo(-1, 6)]);
    }
  });

  it('lies along the forks of a pallet jack at first, with its front to the fox if that is how it is long', () => {
    for (const kind of (Object.keys(FURNITURE_DEFS) as FurnitureKind[]).filter(isLiftable)) {
      const [turn, front] = [lengthwise(kind), frontToFox(kind)];
      expect([kind, isAlong(kind, turn), isAlong(kind, front) ? turn === front : (turn - front + 4) % 4 === 1]).toEqual([kind, true, true]);
    }
  });

  it('shows what is in a crate', () => {
    const shown = [oreOf({ iron: 3 }), { ...oreOf({ iron: 5 }), beam: 15 }].map((ore) => (
      meshes(buildHeld({ kind: 'cargo-crate', crate: { label, ore } }).group).flatMap((part) => (part instanceof THREE.InstancedMesh && part.count > 0 ? part.count : []))));
    expect(shown).toEqual([[3], [5, 15]]);
  });

  it('🛢️ shows what is in a gas can', () => {
    const has = (inside: SomeCargo): string[] => meshes(buildPiece({ kind: 'gas-can', crate: { label, ore: { ...noOre(), ...inside } } }).piece)
      .map(({ material }) => `#${(material as THREE.MeshStandardMaterial).color.getHexString()}`);
    for (const { kind, css } of FLUIDS) expect([has({}).includes(css), has({ [kind]: 5 }).includes(css)], kind).toEqual([false, true]);
  });

  it('lets go of all it is made of', () => {
    for (const held_ of [true, false]) {
      const view = held_ ? buildHeld(held('party-speaker')) : buildPiece(held('party-speaker'));
      const group = 'group' in view ? view.group : view.piece;
      new THREE.Group().add(group);
      const geometries = new Set(meshes(group).map(({ geometry }) => geometry));
      let gone = 0;
      for (const geometry of geometries) geometry.addEventListener('dispose', () => { gone++; });
      view.dispose();
      expect([gone, group.parent]).toEqual([geometries.size, null]);
    }
  });

  it('takes no light along, and lets go of that as well', () => {
    const gone = vi.spyOn(THREE.PointLight.prototype, 'dispose');
    const view = buildHeld(held('lamp-table'));
    expect(gone).not.toHaveBeenCalled();
    view.dispose();
    expect(gone).toHaveBeenCalledOnce();
    gone.mockRestore();
  });

  it('is on the floor as in a room, turned as it is said, if somebody else puts it on something', () => {
    for (const turn of [0, 1, 2, 3] as const) {
      const { piece } = buildPiece({ kind: 'sofa-back', turn });
      const { min, max } = box(piece);
      expect([Math.abs(min.y) < 0.02, (max.x - min.x > max.z - min.z) === (turn % 2 === 0)]).toEqual([true, true]);
      piece.traverse((part) => expect(part).not.toBeInstanceOf(THREE.Light));
    }
  });
});

it('lets go of the pictures on it, but for those that others of its kind have too, and stops what it listens to', () => {
  const [own, shared] = [new THREE.Texture(), new THREE.Texture()];
  shared.userData.sharedCache = true;
  const gone: string[] = [];
  for (const [name, map] of [['own', own], ['shared', shared]] as const) map.addEventListener('dispose', () => gone.push(name));
  const group = new THREE.Group();
  for (const map of [own, own, shared]) group.add(new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial({ map })));
  Object.assign(group.children[1].userData, { disposeNotes: () => gone.push('notes'), told: () => gone.push('told') });
  disposeItemGroup(group);
  expect(gone).toEqual(['notes', 'own']);
});

describe('the fox that holds it', () => {
  type Rig = InstanceType<typeof VoxelCharacter>;
  const parts = (fox: Rig) => fox as unknown as { leftArm: THREE.Group; rightArm: THREE.Group; torso: THREE.Group };
  const rig = () => {
    const fox = new VoxelCharacter(new THREE.Scene());
    const run = (seconds: number, state: Parameters<Rig['setState']>[0] = 'idle'): void => {
      fox.setState(state, 0);
      for (let t = 0; t < seconds; t += 0.05) {
        clock += 50;
        fox.update();
      }
    };
    run(1);
    return { fox, run, ...parts(fox) };
  };

  it('has both paws at it, standing and walking, and lets them hang again after it', () => {
    const { fox, run, leftArm, rightArm } = rig();
    const hung = [leftArm.rotation.z, rightArm.rotation.z];
    const view = buildHeld(held('armchair-left'));
    fox.hold(view);
    for (const state of ['idle', 'walk'] as const) {
      run(1, state);
      expect(view.group.visible).toBe(true);
      for (const [i, arm] of [leftArm, rightArm].entries()) expect([arm.rotation.x, arm.rotation.z]).toEqual([expect.closeTo(view.arms[i]!.x, 1), expect.closeTo(view.arms[i]!.z, 1)]);
    }
    fox.hold(null);
    expect([view.group.parent, leftArm.rotation.z, rightArm.rotation.z]).toEqual([null, ...hung]);
    run(1);
    expect(leftArm.rotation.x).toBeGreaterThan(-0.3);
  });

  it('swings the arm that has nothing to hold', () => {
    const { fox, run, leftArm, rightArm } = rig();
    fox.hold(buildHeld(held('surfboard')));
    const swing = new Set<string>();
    for (let i = 0; i < 20; i++) {
      run(0.05, 'walk');
      swing.add(leftArm.rotation.x.toFixed(1));
    }
    expect(swing.size).toBeGreaterThan(3);
    expect(rightArm.rotation.x).toBeCloseTo(0, 1);
  });

  it('lets the arm hang again that it does not need any more once it turned what it has', () => {
    const { fox, run, leftArm, rightArm } = rig();
    const hung = [leftArm.rotation.z, rightArm.rotation.z];
    const [over, under] = [buildHeld(held('surfboard', 1)), buildHeld(held('surfboard'))];
    fox.hold(over);
    run(1);
    expect([leftArm, rightArm].map((arm) => arm.rotation.z)).toEqual(over.arms.map((pose) => expect.closeTo(pose!.z, 1)));
    fox.hold(under);
    run(1, 'walk');
    expect([leftArm.rotation.z, rightArm.rotation.z]).toEqual([expect.closeTo(hung[0], 1), expect.closeTo(under.arms[1]!.z, 1)]);
    fox.hold(null);
    expect([leftArm.rotation.z, rightArm.rotation.z]).toEqual(hung);
  });

  it('has what is on the floor beside it there, whatever its body does, and swings the arm that it does not need for it', () => {
    const { fox, run, leftArm, rightArm, torso } = rig();
    const hung = [leftArm.rotation.z, rightArm.rotation.z];
    const group = new THREE.Group();
    const jack = { group, onFloor: true, arms: [null, { x: 0.6, z: 0.3 }] as [null, { x: number; z: number }] | [{ x: number; z: number }, null], dispose: vi.fn() };
    fox.hold(jack);
    expect([group.parent === fox.masterGroup, torso.children.includes(group)]).toEqual([true, false]);
    run(1, 'walk');
    expect([rightArm.rotation.x, rightArm.rotation.z, leftArm.rotation.z]).toEqual([expect.closeTo(0.6, 1), expect.closeTo(0.3, 1), expect.closeTo(hung[0], 1)]);
    // It pulls with the other one from now on, and the one that had it hangs again.
    jack.arms = [{ x: 0.6, z: -0.3 }, null];
    fox.hold(jack);
    run(1, 'walk');
    expect([leftArm.rotation.z, rightArm.rotation.z]).toEqual([expect.closeTo(-0.3, 1), expect.closeTo(hung[1], 1)]);
    expect(jack.dispose).not.toHaveBeenCalled();
    fox.hold(null);
    expect(jack.dispose).toHaveBeenCalledOnce();
    expect([leftArm.rotation.z, rightArm.rotation.z]).toEqual(hung);
  });

  it('has something else in its arms from one moment to the next', () => {
    const { fox, run, leftArm, torso } = rig();
    const hung = leftArm.rotation.z;
    const [first, then] = [buildHeld(held('armchair-left')), buildHeld(held('gift-box'))];
    const all = torso.children.length;
    fox.hold(first);
    run(0.5);
    fox.hold(then);
    expect([first.group.parent, then.group.parent === torso, torso.children.length]).toEqual([null, true, all + 1]);
    fox.hold(null);
    expect([torso.children.length, leftArm.rotation.z]).toEqual([all, hung]);
    fox.hold(null);
    expect(leftArm.rotation.z).toBe(hung);
  });

  it('is not seen with it where it sits, lies or swims', () => {
    const { fox, run } = rig();
    const view = buildHeld(held('gift-box'));
    fox.hold(view);
    for (const state of ['sit_chair', 'sleep', 'swim'] as const) {
      run(0.1, state);
      expect([state, view.group.visible]).toEqual([state, false]);
      run(0.1);
      expect(view.group.visible).toBe(true);
    }
  });

  it('keeps a phone at its ear, and has no snack in its paw meanwhile', () => {
    const { fox, run, leftArm, rightArm } = rig();
    fox.setPhoneToEar(true);
    run(1);
    const at = rightArm.rotation.x;
    const view = buildHeld(held('gift-box'));
    fox.hold(view);
    run(1);
    expect(rightArm.rotation.x).toBeCloseTo(at, 1);
    expect(leftArm.rotation.x).toBeCloseTo(view.arms[0]!.x, 1);
    fox.setPhoneToEar(false);
    const empty = rightArm.children.length;
    fox.eat('basil');
    run(0.5);
    const snack = rightArm.children.slice(empty);
    expect(snack.map(({ visible }) => visible)).toEqual(snack.map(() => false));
  });
});

it('🧶 a roll of fabric lies across both arms, before the fox, and leaves nothing behind', () => {
  vi.stubGlobal('ImageData', class { constructor(readonly data: Uint8ClampedArray, readonly width: number) {} });
  const { group, arms, dispose } = buildRoll(rollOf(KNITS[2]));
  const { min, max } = box(group);
  expect([min.y > 0.9, max.y < 1.3, min.z > 0.37, max.x - min.x > 0.7, Math.abs(min.x + max.x) < 0.01]).toEqual([true, true, true, true, true]);
  expect([arms.length, new THREE.Raycaster(new THREE.Vector3(0, 2, (min.z + max.z) / 2), new THREE.Vector3(0, -1, 0)).intersectObject(group)]).toEqual([2, []]);
  const gone = vi.fn();
  for (const mesh of meshes(group)) mesh.geometry.addEventListener('dispose', gone);
  new THREE.Group().add(group);
  dispose();
  expect([gone.mock.calls.length, group.parent]).toEqual([1, null]);
});
