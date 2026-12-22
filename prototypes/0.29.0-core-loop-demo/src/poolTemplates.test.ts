/**
 * 🏊 #80: a pool template comes with its pool, whatever doors the room has.
 *
 * The pool decks are drawn with their water running up to the west wall, the
 * wall a new module's one door is usually in. These pin what a room gets
 * there: the pool and its deck a little further east, a way on foot from
 * every door to every other, the same blocked floor for everyone in the room,
 * and dry land under a swimmer climbing out by that door.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { bindFloorPlan } from './floorPlanDoc';
import { bindDoorLayoutDoc, writeDoorLayout, type DoorWall } from './doorLayoutDoc';
import { poseFromWall } from './doorLayout';
import {
  DEFAULT_LOBBY_FURNITURE, FURNITURE, POOL_DECK_SLIDE, authoredFootprint, isPoolKind, itemAabb,
  poolBasinOf, poolWaterContains, type FurnitureItem,
} from './furniture';
import { playerFitsAt, rebuildObstacles } from './obstacles';
import { findPath, nearestStand, rebakeWalkableGrid, walkCanEndAt, worldToCol, worldToRow } from './pathfinding';
import { ROOM_TEMPLATES, templateItemsFor } from './roomTemplates';
import { rebuildSeats, SEATS } from './seats';

type Door = [wall: DoorWall, lateral: number];
const DOOR_SETS: Record<string, Door[]> = {
  'the one door of a new module': [['x-', 0]],
  'a west door near the corner': [['x-', -4]],
  'a west door by the pool\'s corner': [['x-', 3]],
  'two west doors': [['x-', -3], ['x-', 2]],
  'a door in every wall': [['x-', 0], ['x+', 0], ['y-', 0], ['y+', 0]],
  'an east door': [['x+', 0]],
  'a north and a south door': [['y-', 0], ['y+', 0]],
};

/** Furnish the room, as placing the set would, and derive what is walked. */
function furnish(items: FurnitureItem[]): FurnitureItem[] {
  FURNITURE.splice(0, FURNITURE.length, ...items);
  rebuildObstacles();
  rebakeWalkableGrid();
  rebuildSeats();
  return items;
}

function room(templateId: string, doors: Door[]): FurnitureItem[] {
  bindDoorLayoutDoc(new Y.Doc());
  doors.forEach(([wall, lateral], i) => writeDoorLayout({ id: `d:${i}`, wall, lateral, size: 'large' }));
  return furnish(templateItemsFor(ROOM_TEMPLATES.find((t) => t.id === templateId)!));
}

const poolOf = (items: FurnitureItem[]): FurnitureItem => items.find((i) => isPoolKind(i.kind))!;

beforeEach(() => bindFloorPlan(new Y.Doc())); // the default 12 × 12 m room

for (const id of ['pool-1', 'pool-2']) {
  describe(`${ROOM_TEMPLATES.find((t) => t.id === id)!.name}`, () => {
    for (const [name, doors] of Object.entries(DOOR_SETS)) {
      it(`has its pool with ${name}, and a way on foot from each door round the water`, () => {
        const items = room(id, doors);
        const pool = poolOf(items);
        expect(pool).toBeDefined();
        expect(pool.pos.x).toBe(doors.some(([wall]) => wall === 'x-') ? POOL_DECK_SLIDE : 0);
        expect(pool.pos.x + 5.2).toBeLessThan(6); // the tiled deck ends inside the wall

        const stands = doors.map(([wall, lateral]) => {
          const { front } = poseFromWall(wall, lateral);
          const at = nearestStand(front.x, front.z, 1.6);
          expect(at, `${wall} ${lateral}`).not.toBeNull();
          expect(playerFitsAt(at!.x, at!.z)).toBe(true);
          expect(poolWaterContains(FURNITURE, at!.x, at!.z)).toBe(false);
          return at!;
        });
        // …to the deck on both sides of the water, along floor they can walk.
        for (const s of stands) for (const deck of [{ x: 0.75, z: 4.25 }, { x: 0.75, z: -4.25 }]) {
          const path = findPath(worldToRow(s.z), worldToCol(s.x), worldToRow(deck.z), worldToCol(deck.x));
          expect(path.length).toBeGreaterThan(0);
          for (const p of path) {
            expect(walkCanEndAt(p.x, p.z), `wedged at ${p.x},${p.z}`).toBe(true);
            expect(poolWaterContains(FURNITURE, p.x, p.z), `on the water at ${p.x},${p.z}`).toBe(false);
          }
        }
      });
    }

    it('blocks the same floor for a visitor, who has only its place in the room', () => {
      for (const doors of [DOOR_SETS['the one door of a new module'], DOOR_SETS['an east door']]) {
        for (const item of room(id, doors)) {
          const { footprintOverride, ...record } = item;
          expect(authoredFootprint(item.id, item.pos.x, item.pos.z, item.rot), item.id).toEqual(footprintOverride);
          const seen = authoredFootprint(record.id, record.pos.x, record.pos.z, record.rot);
          expect(seen ?? itemAabb(record)).toEqual(itemAabb(item));
        }
      }
    });

    it('keeps the hot tub where it was on the deck', () => {
      const drawn = room(id, DOOR_SETS['an east door']);
      const moved = room(id, DOOR_SETS['the one door of a new module']);
      const tub = (items: FurnitureItem[]) => items.find((i) => /hot-tub$/.test(i.kind))!;
      expect(tub(moved).pos.x - poolOf(moved).pos.x).toBeCloseTo(tub(drawn).pos.x - poolOf(drawn).pos.x, 9);
      expect(tub(moved).pos.z).toBe(tub(drawn).pos.z);
    });

    it('can be sat in, lain on and jumped into from every place meant for it', () => {
      for (const doors of [DOOR_SETS['the one door of a new module'], DOOR_SETS['an east door']]) {
        room(id, doors);
        expect(SEATS.length).toBeGreaterThan(12);
        for (const s of SEATS) expect(walkCanEndAt(s.front.x, s.front.z), s.id).toBe(true);
      }
    });

    it('lets a swimmer out to a west door on dry land', () => {
      const pool = poolOf(room(id, DOOR_SETS['the one door of a new module']));
      const { exit } = poolBasinOf(pool);
      expect(playerFitsAt(exit.x0, 0)).toBe(true);
      expect(poolWaterContains(FURNITURE, exit.x0, 0)).toBe(false);
      // As drawn, the water ends at the wall: there is nowhere to climb out to.
      const drawn = poolBasinOf(poolOf(room(id, DOOR_SETS['an east door'])));
      expect(drawn.exit.x0).toBe(-4.6);
    });
  });
}

describe('where a walk can end', () => {
  it('is never a seat\'s front that the furniture round it holds a player off', () => {
    // The lobby's back sofa: two of its three places had the walker push at
    // the furniture in front of them for good.
    bindDoorLayoutDoc(new Y.Doc());
    furnish(DEFAULT_LOBBY_FURNITURE.map((i) => ({ ...i })));
    const sofa = SEATS.filter((s) => s.id.startsWith('sofa-back:'));
    expect(sofa).toHaveLength(3);
    for (const s of sofa) expect(walkCanEndAt(s.front.x, s.front.z), s.id).toBe(true);
  });

  it('stands beside a door whose own front is too close to a piece, not at it', () => {
    bindDoorLayoutDoc(new Y.Doc());
    // An armchair's edge 0.2 m past the east door's front: free floor in the
    // walk grid, and yet no room there for a player.
    furnish([{ id: 'chair', kind: 'armchair-left', pos: { x: 3.8, z: 0 }, rot: 0, movable: true }]);
    const box = itemAabb(FURNITURE[0])!;
    const front = poseFromWall('x+', 0).front;
    expect(front.x).toBeGreaterThan(box.x1);
    expect(walkCanEndAt(front.x, front.z)).toBe(false);
    const at = nearestStand(front.x, front.z, 1.6)!;
    expect(playerFitsAt(at.x, at.z)).toBe(true);
    expect(Math.hypot(at.x - front.x, at.z - front.z)).toBeLessThan(1);
  });

  it('is nowhere when furniture covers the whole doorway', () => {
    bindDoorLayoutDoc(new Y.Doc());
    const items: FurnitureItem[] = [];
    for (let x = 2.5; x <= 5.5; x++) for (let z = -3; z <= 3; z++) {
      items.push({ id: `c${x},${z}`, kind: 'beach-crate', pos: { x, z }, rot: 0, movable: true });
    }
    furnish(items);
    expect(nearestStand(4.5, 0, 1.6)).toBeNull();
  });
});
