// rackFloor.ts tests: where a fox stands at a rack, before it or behind, from where it sees what
// is in it, and which of its bays a fox means that looks at it.

import * as THREE from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

vi.mock('./identity', () => ({ getPlayerId: () => 'Ann', getPlayerName: () => 'Ann' }));
vi.mock('./keypair', () => ({ getIdentityPub: () => 'ann-key' }));

import { farFrom, inBox, pieceBox } from './armsFloor';
import { bindCratesDoc } from './cratesDoc';
import { bindDoorLayoutDoc } from './doorLayoutDoc';
import { bindFloorPlan } from './floorPlanDoc';
import { FURNITURE, rotXZ, viewsOf } from './furniture';
import type { FurnitureItem, FurnitureKind, Rot } from './furniture';
import { bindFurnitureDoc, readAllFurniture, writeFurnitureItem } from './furnitureDoc';
import { rebuildObstacles } from './obstacles';
import { canWalkTo, rebakeWalkableGrid, walkCanEndAt } from './pathfinding';
import { bannerFront, bayView, baysAhead, inRackAt, neededFor, pieceInBay, rackView } from './rackFloor';
import { BAYS, SHELF, bayHigh, bayLeft, bayOf } from './racks';
import { rebuildSeats } from './seats';

const ROTS = [0, 1, 2, 3] as const;
const SIDES = [-1, 1] as const;
const piece = (id: string, kind: FurnitureKind, x: number, z: number, rot: Rot = 0, bay?: string): FurnitureItem =>
  ({ id, kind, pos: { x, z }, rot, movable: true, ...(bay !== undefined && { bay }) });
const rack = (x = 0, z = 0, rot: Rot = 0, id = 'rack'): FurnitureItem => piece(id, 'cargo-rack', x, z, rot);
const crate = (no: number, of = 'rack'): FurnitureItem => piece(`crate-${of}${no}`, 'cargo-crate', 5, 5, 0, bayOf(of, no));

/** The room with these in it, and nothing else, as the layout has them. */
function furnish(...items: FurnitureItem[]): void {
  const doc = new Y.Doc();
  bindFurnitureDoc(doc);
  bindCratesDoc(doc);
  items.forEach(writeFurnitureItem);
  FURNITURE.splice(0, FURNITURE.length, ...[...readAllFurniture()].map(([id, { kind, x, z, rot, bay }]) => piece(id, kind, x, z, rot, bay)));
  rebuildObstacles();
  rebakeWalkableGrid();
  rebuildSeats();
}
const find = (id: string): FurnitureItem => FURNITURE.find((item) => item.id === id)!;
/** A spot as the rack has it that isn't turned: +x is to the left of whoever stands at −z. */
const at = ({ pos, rot }: FurnitureItem, x: number, z: number): { x: number; z: number } => {
  const p = rotXZ(x, z, rot);
  return { x: pos.x + p.x, z: pos.z + p.z };
};
const seen = ({ pos, rot }: FurnitureItem, { x, z }: { x: number; z: number }): { x: number; z: number } => rotXZ(x - pos.x, z - pos.z, ((4 - rot) % 4) as Rot);

beforeEach(() => {
  bindFloorPlan(new Y.Doc()); // 12 × 12 m
  bindDoorLayoutDoc(new Y.Doc());
});

describe('where a fox stands', () => {
  it('for a crate in a bay: before that, on the side with the shorter way, and sees in between the shelves', () => {
    for (const rot of ROTS) {
      const of = rack(0.5, -0.5, rot);
      furnish(of, ...BAYS.map((no) => crate(no)));
      for (const no of BAYS) {
        for (const side of SIDES) {
          const it_ = find(`crate-rack${no}`);
          const from = at(of, 0.3, side * 3);
          const view = bayView(it_, from)!;
          const told = `rot ${rot}, bay ${no}, side ${side}`;
          expect([walkCanEndAt(view.front.x, view.front.z), canWalkTo(from, view.front), farFrom(view.front, pieceBox(it_)) < 0.96], told).toEqual([true, true, true]);
          const [fox, eye, to] = [view.front, view.eye, view.anchor].map((p) => seen(of, p));
          expect([Math.sign(fox.z), Math.sign(eye.z), Math.abs(fox.x - bayLeft(no)) < 0.7], told).toEqual([side, side, true]);
          // The fox looks at it…
          const [dx, dz] = [it_.pos.x - view.front.x, it_.pos.z - view.front.z];
          expect((Math.sin(view.faceAngle) * dx + Math.cos(view.faceAngle) * dz) / Math.hypot(dx, dz), told).toBeCloseTo(1, 6);
          // …and is seen past: what it looks at is the crate, to the right on the screen, as the
          // panel is to the left.
          expect(Math.abs(to.x - bayLeft(no)), told).toBeLessThan(0.45);
          expect(side * (eye.x - bayLeft(no)), told).toBeLessThan(-0.3);
          // Where the way of that goes past the edge of the rack is over this shelf, and under the
          // next.
          const part = (0.5 - Math.abs(to.z)) / (Math.abs(eye.z) - Math.abs(to.z));
          const high = view.anchor.y + (view.eye.y - view.anchor.y) * part;
          expect([view.eye.y > view.anchor.y, high > bayHigh(no) + 0.6, high < bayHigh(no) + SHELF.each - 0.1], told).toEqual([true, true, true]);
        }
      }
    }
  });

  it('for the rack: before it or behind it, and all of it is before the eye', () => {
    for (const rot of ROTS) {
      const of = rack(0.5, -0.5, rot);
      furnish(of);
      for (const side of SIDES) {
        const from = at(of, -0.4, side * 3.5);
        const view = rackView(of, from)!;
        const [fox, eye] = [view.front, view.eye].map((p) => seen(of, p));
        const told = `rot ${rot}, side ${side}`;
        expect([Math.sign(fox.z), Math.sign(eye.z), Math.abs(fox.x) < 1, canWalkTo(from, view.front)], told).toEqual([side, side, true, true]);
        expect(Math.abs(eye.z), told).toBeGreaterThan(2.5);
        expect(view.eye.y, told).toBeGreaterThan(bayHigh(2));
      }
    }
  });

  it('behind it where a wall is before it, and never looks from outside the room', () => {
    // Its front is to the wall.
    const of = rack(0, -5.5);
    furnish(of, crate(2));
    for (const view of [rackView(of, { x: 0, z: 3 })!, bayView(find('crate-rack2'), { x: 4, z: -5 })!]) expect([view.front.z > -5, view.eye.z > -5]).toEqual([true, true]);
    // It stands across the room's end, with a way round it, and only just.
    const other = rack(-3, 4.5, 0, 'other');
    furnish(other, crate(1, 'other'));
    const view = bayView(find('crate-other1'), { x: -3.4, z: 5.6 })!;
    expect([view.front.z > 5, view.eye.z > 5, view.eye.z < 6]).toEqual([true, true, true]);
  });

  /** All that stands in the room as boxes, `tall`, with the names of the pieces. */
  const drawn = (tall = 2): Map<string, THREE.Object3D> => new Map(FURNITURE.map((item) => {
    const { x0, z0, x1, z1 } = pieceBox(item);
    const box = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, tall, z1 - z0), new THREE.MeshBasicMaterial());
    box.position.set((x0 + x1) / 2, tall / 2, (z0 + z1) / 2);
    const group = new THREE.Group().add(box);
    group.updateMatrixWorld(true);
    return [item.id, group];
  }));
  /** How far to the side of what one looks at the eye is, and that of the middle of the rack, of the way out: where on the screen it is. */
  const onScreen = (of: FurnitureItem, { eye, anchor }: { eye: THREE.Vector3; anchor: THREE.Vector3 }): number[] => {
    const [from, to] = [eye, anchor].map((p) => seen(of, p));
    return [from.x / Math.abs(from.z), to.x / Math.abs(from.z), (eye.y - anchor.y) / Math.abs(from.z)];
  };

  it('from nearer in an aisle, before the rack at one’s back, and with the rack in the same place on the screen', () => {
    for (const rot of ROTS) {
      const of = rack(0, 0, rot);
      const from = at(of, 0, -1);
      const opposite = (z: number): FurnitureItem => rack(at(of, 0, z).x, at(of, 0, z).z, rot, 'other');
      furnish(of, ...BAYS.map((no) => crate(no)));
      const bay = (no: number): THREE.Vector3 => bayView(find(`crate-rack${no}`), from, drawn())!.eye;
      const [free, low, high] = [rackView(of, from, drawn())!, bay(0), bay(2)];
      // What stands in it, and itself, is not in the way.
      expect([free, low, high]).toEqual([rackView(of, from), ...[0, 2].map((no) => bayView(find(`crate-rack${no}`), from)!.eye)]);
      for (const wide of [2, 1.5]) {
        // (Its middle is half a metre further off than its edge, which is as far from this one's.)
        furnish(of, opposite(-1 - wide), ...BAYS.map((no) => crate(no)), ...BAYS.map((no) => crate(no, 'other')));
        const told = `rot ${rot}, ${wide} m`;
        const view = rackView(of, from, drawn())!;
        const out = -seen(of, view.eye).z;
        expect([out < 0.5 + wide - 0.25, out > 0.5 + wide - 0.4, view.front], told).toEqual([true, true, free.front]);
        for (const [i, part] of onScreen(of, view).entries()) expect(part, told).toBeCloseTo(onScreen(of, free)[i], 6);
        expect(view.anchor.y, told).toBe(free.anchor.y);
      }
      // At a crate one is nearer anyway: only in a narrow aisle does that change, and at one up
      // there one looks over the other rack.
      expect([bay(0).distanceTo(low) > 0.2, bay(2).distanceTo(high)], `rot ${rot}`).toEqual([true, 0]);
      furnish(of, opposite(-3), crate(0));
      expect(bay(0).distanceTo(low), `rot ${rot}`).toBe(0);
      // (Nor does one have one's nose against what is right behind one.)
      furnish(of, opposite(-3.7));
      const close = -seen(of, rackView(of, from, drawn())!.eye).z;
      expect([close < 2.95, close > 2.8], `rot ${rot}`).toEqual([true, true]);
      // Over something low one sees well enough, and what stands right before the rack is no
      // reason to look at it from in between.
      furnish(of, opposite(-3));
      expect(rackView(of, from, drawn(0.8))).toEqual(free);
      furnish(of, piece('close', 'cargo-crate', at(of, 0.6, -1.02).x, at(of, 0.6, -1.02).z, rot));
      expect(rackView(of, at(of, -0.5, -1.2), drawn())!.eye).toEqual(free.eye);
    }
  });

  it('from nearer before a wall, too', () => {
    const of = rack(0, 4);
    furnish(of);
    const [free, close] = [rackView(of, { x: 0, z: 2 })!, rackView(of, { x: 0, z: 5.2 })!];
    expect([close.eye.z, close.anchor.y]).toEqual([6 - 0.2, free.anchor.y]);
    const [as, now] = [onScreen(of, free), onScreen(of, close)];
    expect([now[0], now[1], now[2]].map((n) => Math.round(n * 1e6))).toEqual([-as[0], -as[1], as[2]].map((n) => Math.round(n * 1e6)));
  });

  it('at one end of it if other racks leave nothing else, or nowhere', () => {
    const [before, behind] = [rack(0, -1, 0, 'before'), rack(0, 1, 0, 'behind')];
    furnish(rack(), before, behind, crate(0), crate(1));
    const left = bayView(find('crate-rack0'), { x: 4, z: 0 })!;
    expect([left.front.x > 1, Math.abs(left.front.z) < 0.6]).toEqual([true, true]);
    // All round it is something.
    furnish(rack(), before, behind, crate(0), rack(1.5, 0, 1, 'left'), rack(-1.5, 0, 1, 'right'));
    expect([bayView(find('crate-rack0'), { x: 4, z: 0 }), rackView(find('rack'), { x: 4, z: 0 })]).toEqual([null, null]);
  });
});

describe('the bays before a fox', () => {
  /** What it reaches from there, as it looks this way: both as the rack has it. */
  const reached = (of: FurnitureItem, x: number, z: number, [dx, dz]: [number, number]): Array<string | number> => {
    const way = rotXZ(dx, dz, of.rot);
    return baysAhead(at(of, x, z), Math.atan2(way.x, way.z)).map(({ rack: id, no }) => (id === of.id ? no : bayOf(id, no)));
  };

  it('begin with the one that it looks at, and the lower of two', () => {
    for (const rot of ROTS) {
      const of = rack(0.5, -0.5, rot);
      furnish(of);
      for (const side of SIDES) {
        const ahead: [number, number] = [0, -side];
        expect(reached(of, 0.6, side * 1.4, ahead), `${rot} ${side}`).toEqual([0, 2, 1, 3]);
        expect(reached(of, -0.6, side * 1.4, ahead), `${rot} ${side}`).toEqual([1, 3, 0, 2]);
        // It stands before one half, and looks at the other.
        expect(reached(of, 0.6, side * 1.4, [-1, -side]), `${rot} ${side}`).toEqual([1, 3, 0, 2]);
      }
    }
  });

  it('are none that something is in', () => {
    const of = rack();
    furnish(of, crate(0), crate(3));
    expect(reached(of, 0.6, -1.4, [0, 1])).toEqual([2, 1]);
    furnish(of, ...BAYS.map((no) => crate(no)));
    expect(reached(of, 0.6, -1.4, [0, 1])).toEqual([]);
  });

  it('are none for a fox that is too far away, or beside the rack, or looks elsewhere', () => {
    const of = rack();
    furnish(of);
    for (const [x, z, way] of [
      [0, -2.1, [0, 1]], [0, 2.1, [0, -1]], [1.6, -1.2, [0, 1]], [2, 0, [-1, 0]], [0, -1.4, [0, -1]], [0, -1.4, [1, 0.3]], [0, 0, [0, 1]],
      [1.39, -0.3, [0, 1]],
    ] as Array<[number, number, [number, number]]>) expect(reached(of, x, z, way), `${x} ${z} ${way}`).toEqual([]);
    expect(reached(of, 0, -1.85, [0, 1])).toHaveLength(4);
    expect(reached(of, 1.35, -1.2, [0, 1])).toHaveLength(4);
  });

  it('are those of the nearer of two that stand back to back, and then of the other', () => {
    const [of, behind] = [rack(), rack(0, 1, 0, 'behind')];
    furnish(behind, of);
    expect(reached(of, 0.7, -0.9, [0, 1]).slice(0, 2)).toEqual([0, 2]);
    expect(reached(of, 0.7, 1.9, [0, -1]).slice(0, 2)).toEqual(['behind:0', 'behind:2']);
    furnish(behind, of, ...BAYS.map((no) => crate(no)));
    expect(reached(of, 0.7, -0.9, [0, 1])).toEqual(['behind:0', 'behind:2', 'behind:1', 'behind:3']);
  });

  it('are those of both, between two racks', () => {
    const [of, other] = [rack(0, 0), rack(2, 0, 0, 'other')];
    furnish(other, of);
    expect(reached(of, 0.9, -1.4, [0, 1])).toEqual([0, 2, 'other:1', 'other:3', 1, 3, 'other:0', 'other:2']);
    expect(reached(of, 1.2, -1.4, [0, 1])).toEqual(['other:1', 'other:3', 0, 2, 'other:0', 'other:2', 1, 3]);
  });
});

it('🎉 before a banner a fox stands as near as it gets to, and not where there is only a hole between the furniture', () => {
  const hangs = piece('hangs', 'banner', -5.97, 0, 1);
  const views = viewsOf(hangs.pos, hangs.rot);
  const from = { x: 3, z: 0 };
  furnish(hangs);
  expect(bannerFront(hangs, from)).toEqual(views[0]);
  // A table on the best place: one of those beside it.
  furnish(hangs, piece('table', 'lamp-table', views[0].x, views[0].z));
  const beside = bannerFront(hangs, from)!;
  expect([Math.hypot(beside.x - views[0].x, beside.z - views[0].z) > 0.5, canWalkTo(from, beside), walkCanEndAt(beside.x, beside.z)]).toEqual([true, true, true]);
  // The nearest places are free, but shut in by a row of racks from one wall to the other: then it is before those.
  const row = [-5, -3, -1, 1, 3, 5].map((z, i) => piece(`row${i}`, 'cargo-rack', views[0].x + 1.2, z, 1));
  furnish(hangs, ...row);
  const over = bannerFront(hangs, from)!;
  expect([walkCanEndAt(views[0].x, views[0].z), canWalkTo(from, views[0]), over.x > views[0].x + 1.2, canWalkTo(from, over)]).toEqual([true, false, true, true]);
  // And nowhere, if all of that is full.
  furnish(hangs, ...row, ...[-3, -1, 1, 3].flatMap((z) => [-3, -2, -1, 0].map((x) => piece(`full${z}${x}`, 'cargo-rack', x, z, 1))));
  expect(bannerFront(hangs, from)).toBeNull();
});

describe('where a fox has to be able to get to', () => {
  it('is one side of a rack or the other, and nowhere else for what is in it', () => {
    const near = (a: { x: number; z: number }) => (b: { x: number; z: number }): boolean => Math.hypot(a.x - b.x, a.z - b.z) < 1e-6;
    for (const rot of ROTS) {
      const of = rack(1, -1, rot);
      furnish(of, crate(0), piece('table', 'game-table', -4, 4));
      const [before, behind] = [at(of, 0, -1.05), at(of, 0, 1.05)];
      // (Either will do, as long as it gets to one of them now: what shuts the other may go.)
      for (const reached of [() => true, near(before), near(behind)]) {
        const all = neededFor('rack', before, reached);
        expect([all.length, near(before)(all[0]), near(behind)(all[0].or![0])], `rot ${rot}`).toEqual([1, true, true]);
      }
      expect(neededFor('rack', before, () => false)).toEqual([]);
      // Where it can stand on neither, it is where it gets to the rack now, and only there.
      expect(neededFor('rack', { x: 2.4, z: -1 }, near({ x: 2.4, z: -1 }))).toEqual([{ x: 2.4, z: -1 }]);
      expect(neededFor('crate-rack0', before, () => true)).toEqual([]);
      // It takes room to stand there, and not only a way past it.
      furnish(of, ...[-1.55 - 0.38, 1.55 + 0.38].map((z, i) => ({ ...rack(0, 0, rot, `wall${i}`), pos: at(of, 0, z) })));
      expect(neededFor('rack', { x: 9, z: 9 }, near(before)), `rot ${rot}`).toEqual([]);
      furnish(of, ...[-1.55 - 0.45, 1.55 + 0.38].map((z, i) => ({ ...rack(0, 0, rot, `wall${i}`), pos: at(of, 0, z) })));
      expect([neededFor('rack', before, near(before)).length, neededFor('rack', { x: 9, z: 9 }, near(behind))], `rot ${rot}`).toEqual([1, []]);
    }
    // 🎉 And one of those that a banner is seen from.
    const hangs = piece('hangs', 'banner', -5.97, 0, 1);
    const views = viewsOf(hangs.pos, hangs.rot);
    furnish(hangs, piece('table', 'lamp-table', views[0].x, views[0].z));
    expect([neededFor('hangs', views[0], () => true), neededFor('hangs', views[0], near(views[6])).length, neededFor('hangs', views[1], near(views[0]))]).toEqual([[{ ...views[0], or: views.slice(1) }], 1, []]);
    // Everything else has the one place that it had.
    expect([neededFor('table', { x: 1, z: 2 }, () => true), neededFor('table', { x: 1, z: 2 }, () => false), neededFor('nothing', { x: 1, z: 2 }, () => true)]).toEqual([[{ x: 1, z: 2 }], [], [{ x: 1, z: 2 }]]);
  });
});

describe('a crate in a bay', () => {
  it('stands where the rack has that, as long as it is free', () => {
    const of = rack(3, 2, 1);
    furnish(of, crate(1));
    expect([2, 3].map((no) => pieceInBay(`rack:${no}`))).toEqual([piece('rack', 'cargo-crate', 3, 1.5, 1, 'rack:2'), piece('rack', 'cargo-crate', 3, 2.5, 1, 'rack:3')]);
    for (const bay of ['rack:1', 'rack:4', 'gone:0', 'nonsense']) expect(pieceInBay(bay), bay).toBeUndefined();
  });

  it('goes where the rack goes', () => {
    furnish(rack(0, 0, 0), crate(1), crate(2), rack(4, 4, 0, 'other'), crate(0, 'other'), piece('crate-x', 'cargo-crate', 2, 2));
    const there = inRackAt('rack', { x: 1, z: -2, rot: 2 });
    expect(there.map(({ item, place }) => [item.id, place])).toEqual([['crate-rack1', { x: 1.5, z: -2, rot: 2 }], ['crate-rack2', { x: 0.5, z: -2, rot: 2 }]]);
    // (Which says nothing about where it is now.)
    expect(there[0].item.pos).toEqual({ x: -0.5, z: 0 });
    expect(inBox({ x: 1.5, z: -2 }, pieceBox(rack(1, -2, 2)))).toBe(true);
  });
});

describe('🗄️ a rack for machines', () => {
  const slots = (x = 0, z = 0, rot: Rot = 0, id = 'rack'): FurnitureItem => piece(id, 'machine-rack', x, z, rot);
  const inSlot = (kind: FurnitureKind, no: number, of = 'rack'): FurnitureItem => piece(`${kind}-${no}`, kind, 5, 5, 0, bayOf(of, no));

  it('is looked at from its front only, and so is a machine in it, whichever way the fox comes', () => {
    for (const rot of ROTS) {
      const of = slots(0.5, -0.5, rot);
      furnish(of, inSlot('electrolysis-small', 0), inSlot('electrolysis-machine', 2));
      for (const side of SIDES) {
        const from = at(of, 0.3, side * 3);
        for (const view of [rackView(of, from)!, bayView(find('electrolysis-small-0'), from)!, bayView(find('electrolysis-machine-2'), from)!]) {
          const [fox, eye, to] = [view.front, view.eye, view.anchor].map((p) => seen(of, p));
          const told = `rot ${rot}, side ${side}`;
          expect([fox.z < -0.5, eye.z < -1, Math.abs(fox.x) < 0.7, canWalkTo(from, view.front)], told).toEqual([true, true, true, true]);
          // (It is to the right on the screen, as the panel is to the left.)
          expect([to.x > 0.1, to.x < 0.7], told).toEqual([true, true]);
        }
      }
    }
    // One sees a machine higher up from higher up.
    furnish(slots(), inSlot('electrolysis-small', 0), inSlot('electrolysis-small', 3));
    const [low, high] = [0, 3].map((no) => bayView(find(`electrolysis-small-${no}`), { x: 0, z: -3 })!);
    expect([high.anchor.y - low.anchor.y > 1, high.eye.y > low.eye.y]).toEqual([true, true]);
  });

  it('can’t be got at if its front is shut, however open it is behind', () => {
    const of = slots(0, -5.4);
    furnish(of);
    expect([rackView(of, { x: 0, z: 0 }), rackView(slots(0, -5.4, 2), { x: 0, z: 0 })!.front.z > -5]).toEqual([null, true]);
  });

  it('has a fox put in what it has from the front, where there is room for that', () => {
    const of = slots();
    furnish(of, inSlot('fuel-cell-small', 1));
    const ahead = (kind: FurnitureKind, side = -1): number[] => baysAhead(at(of, 0.2, side * 1.3), side < 0 ? 0 : Math.PI, kind).map(({ no }) => no);
    expect([ahead('scrubber-small'), ahead('air-scrubber'), ahead('scrubber-full'), ahead('cargo-crate')]).toEqual([[0, 2, 3], [2], [], []]);
    expect(ahead('scrubber-small', 1)).toEqual([]);
    // And a crate goes in none of its slots, nor a machine in a rack for crates.
    furnish(rack());
    expect([ahead('scrubber-small'), ahead('cargo-crate').length]).toEqual([[], 4]);
  });

  it('has its machine where it stands, in the slots that are free', () => {
    furnish(slots(3, 2, 1), inSlot('fuel-cell-small', 1));
    expect([0, 1, 2].map((no) => pieceInBay(`rack:${no}`, 'air-scrubber'))).toEqual([undefined, undefined, piece('rack', 'air-scrubber', 3, 2, 1, 'rack:2')]);
    expect([pieceInBay('rack:3', 'air-scrubber'), pieceInBay('rack:3', 'scrubber-small')?.bay, pieceInBay('rack:2')]).toEqual([undefined, 'rack:3', undefined]);
    // It goes where the rack goes.
    expect(inRackAt('rack', { x: 1, z: -2, rot: 2 }).map(({ item, place }) => [item.id, place])).toEqual([['fuel-cell-small-1', { x: 1, z: -2, rot: 2 }]]);
  });

  it('has to stay open at its front, while what is behind it doesn’t matter', () => {
    const of = slots(1, -1, 1);
    furnish(of);
    const front = at(of, 0, -1.05);
    const all = neededFor('rack', front, () => true);
    expect([all.length, Math.hypot(all[0].x - front.x, all[0].z - front.z) < 1e-6, all[0].or]).toEqual([1, true, undefined]);
  });
});
