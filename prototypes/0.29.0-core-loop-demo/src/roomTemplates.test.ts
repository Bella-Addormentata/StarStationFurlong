/**
 * 🧩 Fitted placement — the beach party set generated INTO a room.
 *
 * placeFitting is reached through the party template's `layout`; these pin
 * the branches that decide whether a generated room stays usable: seeded
 * collisions (a set added to a furnished room fits around it), rigid-group
 * rollback (a pergola with a post missing is no pergola, and its boxes are
 * handed back), the two door-layout readings (defaults for an unseeded room,
 * none for an authoritative-empty one), the sea/raft coupling, and the
 * keep-clear ground + ADD passes for players and stand-points.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { standsIn } from './armsFloor';
import { tryCloneRules } from './cloneCost';
import { playBeforeClonesCost } from './cloneTestKit';
import { poseFromWall } from './doorLayout';
import { bindFloorPlan, roomHalfExtents, writeRoomDims } from './floorPlanDoc';
import { bindRobotDoc, readRobotConfig, writeRobotConfig } from './robotDoc';
import { bindDoorLayoutDoc, seedDoorLayoutEmpty, doorSetIsMarkedEmpty, writeDoorLayout, type DoorWall } from './doorLayoutDoc';
import { bindFurnitureDoc, subscribeFurniture, readAllFurniture, peerIdTag, writeFurnitureItem } from './furnitureDoc';
import { bindBoardDoc } from './boardDoc';
import { bindCratesDoc, crateOf, noteCrateCount, writeCrate } from './cratesDoc';
import { noOre, oreOf } from './ore';
import { computeReachable, worldToCol, worldToRow } from './pathfinding';
import { airNews } from './air';
import { modulePower } from './power';
import { asBay, settleBays, sidesOf, waysTo } from './racks';
import { machineOf } from './stationMachines';
import { bindWarehouseDoc, logsOf, noteLog } from './warehouseDoc';
import { bindModuleBuildDoc, readRoomBuilds, startModuleBuild } from './moduleBuildDoc';
import { apartSteps, moduleBill } from './moduleSize';
import { loadRoomInventory } from './roomInventory';
import { ROOM_TEMPLATES, placeFitting, templateItemsFor, overlayEnvelopeBoxes, roomOccupancy, addRoomTemplateItems, applyRoomTemplate, seedRoomTemplate, reconcileConcurrentAdds, exportCurrentRoomAsTemplate, type PlacementSpec } from './roomTemplates';
import { FURNITURE, FURNITURE_DEFS, rotXZ, buildObstacleList, roomDoorPoints, itemOccupancyBox, wallMountHungOver, poolWaterContains, poolBasinAt, type Box, type FurnitureItem } from './furniture';

const HALF = { halfX: 6, halfZ: 6 }; // the default 2×2 module
const party = ROOM_TEMPLATES.find((t) => t.id === 'party-2')!;
const layout = (seed: readonly Box[] = []): FurnitureItem[] => party.layout!(HALF, seed);
const overlaps = (a: Box, b: Box): boolean => a.x0 < b.x1 && a.x1 > b.x0 && a.z0 < b.z1 && a.z1 > b.z0;
const boxesOf = (items: FurnitureItem[]): Box[] => buildObstacleList(items);
const kinds = (items: FurnitureItem[]): string[] => items.map((i) => i.kind);

// (The sets come with their clone vats, as long as that is so.)
playBeforeClonesCost();
beforeEach(() => {
  bindFloorPlan(new Y.Doc());
  bindDoorLayoutDoc(new Y.Doc()); // unseeded ⇒ the four default doors
});

describe('seeded collisions', () => {
  it('fits around furniture already in the room instead of through it', () => {
    const fresh = layout();
    const cake = fresh.find((i) => i.kind === 'cake-table')!;
    expect(cake).toBeDefined();
    // Something already standing exactly where the cake would go.
    const seed: Box[] = [{ x0: cake.pos.x - 1.2, z0: cake.pos.z - 0.8, x1: cake.pos.x + 1.2, z1: cake.pos.z + 0.8 }];
    const fitted = layout(seed);
    for (const b of boxesOf(fitted)) for (const s of seed) expect(overlaps(b, s)).toBe(false);
    // The set still lands — nudged, not abandoned.
    expect(fitted.length).toBeGreaterThan(fresh.length * 0.7);
  });

  it('leaves the sea AND its raft out when the sea\'s corner is taken', () => {
    const fresh = layout();
    expect(kinds(fresh)).toContain('beach-sea');
    expect(kinds(fresh)).toContain('beach-raft');
    const raft = fresh.find((i) => i.kind === 'beach-raft')!;
    // Furniture sitting in the sea's corner, under the raft.
    const seed: Box[] = [{ x0: raft.pos.x - 1, z0: raft.pos.z - 1, x1: raft.pos.x + 1, z1: raft.pos.z + 1 }];
    const fitted = layout(seed);
    expect(kinds(fitted)).not.toContain('beach-sea');
    expect(kinds(fitted)).not.toContain('beach-raft'); // no raft beached on the floor
  });
});

describe('rigid groups', () => {
  it('drops the whole group when one member cannot land, and hands its boxes back', () => {
    // Two crates as a rigid pair, then a loose crate that wants the first
    // crate's spot. With the second crate blocked, the pair is out — and the
    // first crate's box must be handed back, or the loose crate could not land.
    const specs: PlacementSpec[] = [
      { kind: 'beach-crate', at: [0, 0], group: 'pair' },
      { kind: 'beach-crate', at: [0.3, 0], group: 'pair' }, // 1.8 m east
      { kind: 'beach-crate', at: [0, 0] },
    ];
    // Unblocked: the pair lands and takes (0,0); the loose crate, whose only
    // spot is (0,0) (every nudge of the centre IS the centre), does not.
    const noBlock = placeFitting(specs, 6, 6, 't');
    expect(noBlock).toHaveLength(2);

    const blockSecond: Box[] = [{ x0: 1.2, z0: -0.6, x1: 2.4, z1: 0.6 }];
    const blocked = placeFitting(specs, 6, 6, 't', blockSecond);
    expect(blocked).toHaveLength(1); // the pair is gone as a whole…
    expect(blocked[0].pos).toEqual({ x: 0, z: 0 }); // …and its first box was handed back
  });
});

describe('doors', () => {
  // The reserved lane: the 2 m opening plus a post each side, 0.8 m deep.
  const southLane: Box = { x0: -1.12, z0: 5.2, x1: 1.12, z1: 6 };

  it('keeps every default doorway and its approach lane clear', () => {
    expect(roomDoorPoints()).toHaveLength(4);
    for (const b of boxesOf(layout())) expect(overlaps(b, southLane)).toBe(false);
  });

  it('reserves nothing for a room whose owner removed every door', () => {
    // A crate that wants the middle of the south doorway's lane.
    // (0, 4.8): its 1 m box reaches z 5.3 — inside the wall margin, inside the lane.
    const wantsLane: PlacementSpec[] = [{ kind: 'beach-crate', at: [0, 0.8] }];
    // Under the four default doors the lane is reserved: the crate is nudged
    // away from it (or not placed at all).
    expect(roomDoorPoints()).toHaveLength(4);
    const withDoors = placeFitting(wantsLane, 6, 6, 't');
    for (const b of boxesOf(withDoors)) expect(overlaps(b, southLane)).toBe(false);
    // With an authoritative-EMPTY door set there is no door there to keep
    // clear: the same crate lands exactly where it asked.
    bindDoorLayoutDoc(new Y.Doc());
    seedDoorLayoutEmpty();
    expect(doorSetIsMarkedEmpty()).toBe(true);
    expect(roomDoorPoints()).toHaveLength(0);
    const noDoors = placeFitting(wantsLane, 6, 6, 't');
    expect(noDoors).toHaveLength(1);
    expect(noDoors[0].pos).toEqual({ x: 0, z: 4.8 });
    expect(boxesOf(noDoors).some((b) => overlaps(b, southLane))).toBe(true);
  });
});

describe('walkable overlays', () => {
  it('fits the dance floor by its whole 4 m pad — inside the walls, off the furniture', () => {
    const floor = layout().find((i) => i.kind === 'dance-floor')!;
    expect(floor).toBeDefined();
    expect(floor.pos.x + 2.05).toBeLessThanOrEqual(6 - 0.3);
    expect(floor.pos.z + 2.05).toBeLessThanOrEqual(6 - 0.3);
    // And nothing the set placed stands on it — the pad is kept clear while fitting.
    const pad: Box = { x0: floor.pos.x - 2.05, z0: floor.pos.z - 2.05, x1: floor.pos.x + 2.05, z1: floor.pos.z + 2.05 };
    for (const b of boxesOf(layout())) expect(overlaps(b, pad)).toBe(false);
  });
});

describe('keep-clear ground (+ ADD)', () => {
  it('lands nothing on a player or a stand-point boxed by the caller', () => {
    const fresh = layout();
    const cake = fresh.find((i) => i.kind === 'cake-table')!;
    expect(cake).toBeDefined();
    // A fox standing where the cake would go, and a stand-point mid-room.
    const keep: Box[] = [
      { x0: cake.pos.x - 0.5, z0: cake.pos.z - 0.5, x1: cake.pos.x + 0.5, z1: cake.pos.z + 0.5 },
      { x0: -0.44, z0: -0.44, x1: 0.44, z1: 0.44 },
    ];
    const fitted = layout(keep);
    for (const b of boxesOf(fitted)) for (const k of keep) expect(overlaps(b, k)).toBe(false);
  });
});

describe('the fitted set\'s terminal', () => {
  it('stands where its front is dry, even in a doorless room where the sea reaches the middle of the south wall', () => {
    bindDoorLayoutDoc(new Y.Doc());
    seedDoorLayoutEmpty();
    const items = templateItemsFor(party);
    const terminal = items.find((i) => i.kind === 'wall-computer')!;
    expect(terminal).toBeDefined();
    // On some wall's mount plane, its front 1 m into the room from there.
    const onWall = Math.abs(Math.abs(terminal.pos.x) - 5.97) < 0.01 || Math.abs(Math.abs(terminal.pos.z) - 5.97) < 0.01;
    expect(onWall).toBe(true);
    const front = { x: terminal.pos.x, z: terminal.pos.z };
    if (terminal.rot === 2) front.z -= 1.0; else if (terminal.rot === 0) front.z += 1.0; else if (terminal.rot === 3) front.x -= 1.0; else front.x += 1.0;
    const reach = 0.44;
    for (const b of buildObstacleList(items.filter((i) => i.kind !== 'wall-computer'))) {
      const inside = front.x > b.x0 - reach && front.x < b.x1 + reach && front.z > b.z0 - reach && front.z < b.z1 + reach;
      expect(inside).toBe(false);
    }
  });
});

describe('the default room', () => {
  it('ships the whole party — cake, banner, floor, speaker, gifts, bar, sea — in a 2×2 module', () => {
    const k = kinds(layout());
    for (const need of ['beach-sea', 'beach-raft', 'cake-table', 'birthday-banner', 'dance-floor', 'party-speaker', 'gift-box', 'tiki-bar-counter', 'tiki-back-bar', 'tiki-bar-stool']) {
      expect(k, `${need} missing from the default layout`).toContain(need);
    }
    // The speaker stands at the floor's end, off the pad.
    const floor = layout().find((i) => i.kind === 'dance-floor')!;
    const speaker = layout().find((i) => i.kind === 'party-speaker')!;
    const pad: Box = { x0: floor.pos.x - 2.05, z0: floor.pos.z - 2.05, x1: floor.pos.x + 2.05, z1: floor.pos.z + 2.05 };
    expect(overlaps(boxesOf([speaker])[0], pad)).toBe(false);
    expect(Math.hypot(speaker.pos.x - floor.pos.x, speaker.pos.z - floor.pos.z)).toBeLessThan(4);
  });
});

describe('what + ADD counts as occupied', () => {
  it('boxes a dance floor already in the room by its pad, and the set keeps off it', () => {
    const floor: FurnitureItem = { id: 'old-floor', kind: 'dance-floor', pos: { x: -2, z: 2 }, rot: 0, movable: true };
    expect(buildObstacleList([floor])).toHaveLength(0); // no footprint of its own…
    const pads = overlayEnvelopeBoxes([floor, { id: 'b', kind: 'beach-ball', pos: { x: 0, z: 0 }, rot: 0, movable: true }]);
    expect(pads).toHaveLength(1); // …but a 4.1 m pad for fitting
    expect(pads[0].x0).toBeCloseTo(-4.05, 6); expect(pads[0].x1).toBeCloseTo(0.05, 6);
    expect(pads[0].z0).toBeCloseTo(-0.05, 6); expect(pads[0].z1).toBeCloseTo(4.05, 6);
    const fitted = layout(pads);
    for (const b of boxesOf(fitted)) expect(overlaps(b, pads[0])).toBe(false);
    // A second floor, if it lands, lands off the first.
    const second = fitted.find((i) => i.kind === 'dance-floor');
    if (second) expect(overlaps(overlayEnvelopeBoxes([second])[0], pads[0])).toBe(false);
  });

  it('counts a wall-hung terminal by its slab, so a rose slot over it is taken', () => {
    const terminal: FurnitureItem = { id: 't', kind: 'wall-computer', pos: { x: 1, z: -5.97 }, rot: 0, movable: true };
    expect(buildObstacleList([terminal])).toHaveLength(0);
    const slab = itemOccupancyBox(terminal)!;
    expect(slab).toBeDefined();
    expect(slab.x0).toBeLessThan(1);
    expect(slab.x1).toBeGreaterThan(1);
    // The rose slot's band: 1 m of wall and the metre of floor before it.
    const band: Box = { x0: 0.5, x1: 1.5, z0: -6, z1: -5 };
    expect(overlaps(band, slab)).toBe(true);
    // Standing furniture still counts by its floor box; decoration by nothing.
    expect(itemOccupancyBox({ id: 'c', kind: 'beach-crate', pos: { x: 0, z: 0 }, rot: 0, movable: true })).toEqual(buildObstacleList([{ id: 'c', kind: 'beach-crate', pos: { x: 0, z: 0 }, rot: 0, movable: true }])[0]);
    expect(itemOccupancyBox({ id: 'b', kind: 'birthday-balloons', pos: { x: 0, z: 0 }, rot: 0, movable: true })).toBeNull();
  });
});

describe('+ ADD', () => {
  it('reports skipped pieces against what THIS room holds, and a second press lands fewer', () => {
    // An unseeded doc shows the default lobby (34 pieces) in a 2×2 room. The
    // World mirrors the doc's records into FURNITURE once it has any
    // (world.ts reconcileFurniture); here a bare mirror stands in for it.
    const before = [...FURNITURE];
    const unsubscribe = subscribeFurniture(() => {
      const recs = readAllFurniture();
      if (recs.size === 0) return;
      FURNITURE.splice(0, FURNITURE.length, ...[...recs].map(([id, r]) => ({ id, kind: r.kind, pos: { x: r.x, z: r.z }, rot: r.rot, movable: r.movable })));
    });
    bindFurnitureDoc(new Y.Doc());
    expect(FURNITURE.length).toBeGreaterThan(0);
    const occupied = roomOccupancy(FURNITURE);
    const first = addRoomTemplateItems('party-2')!;
    expect(first).not.toBeNull();
    // What landed is the set fitted around the lobby; what was skipped is
    // measured against the set fitted to THIS room when empty — never
    // against a 30 m room's fuller inventory.
    expect(first.placed).toBe(layout(occupied).length);
    expect(first.skipped).toBe(layout().length - first.placed);
    expect(first.skipped).toBeLessThan(party.layout!({ halfX: 15, halfZ: 15 }).length - first.placed);
    expect(FURNITURE.length).toBe(first.placed); // the doc's records now
    const second = addRoomTemplateItems('party-2')!;
    expect(second.placed).toBeLessThan(first.placed);
    expect(second.skipped).toBe(layout().length - second.placed);
    unsubscribe();
    FURNITURE.splice(0, FURNITURE.length, ...before);
  });
});

describe('one wall mount over another', () => {
  const item = (id: string, kind: FurnitureItem['kind'], x: number, z: number, rot: 0 | 1 | 2 | 3): FurnitureItem =>
    ({ id, kind, pos: { x, z }, rot, movable: true });
  const terminal = item('term', 'wall-computer', 1, -5.97, 0); // north wall

  it('finds the terminal under a rose hung on the same stretch of wall, and nothing a metre along', () => {
    expect(wallMountHungOver('climbing-rose', { x: 1.2, z: -5.97 }, 0, [terminal])?.id).toBe('term');
    expect(wallMountHungOver('climbing-rose', { x: 3, z: -5.97 }, 0, [terminal])).toBeNull();
    // …and the terminal cannot be re-hung inside a rose either.
    const rose = item('rose', 'climbing-rose', 1, -5.97, 0);
    expect(wallMountHungOver('wall-computer', { x: 1.3, z: -5.97 }, 0, [rose])?.id).toBe('rose');
    // Itself is not in its own way.
    expect(wallMountHungOver('wall-computer', { x: 1.3, z: -5.97 }, 0, [terminal], 'term')).toBeNull();
  });

  it('lets the two walls\' corner pieces meet, and shoulder-to-shoulder roses touch', () => {
    const northCorner = item('n', 'climbing-rose', -5.5, -5.97, 0);
    expect(wallMountHungOver('climbing-rose', { x: -5.97, z: -5.5 }, 1, [northCorner])).toBeNull();
    // ROSE WALLS hangs one per metre: slabs touching, not overlapping.
    expect(wallMountHungOver('climbing-rose', { x: -4.5, z: -5.97 }, 0, [northCorner])).toBeNull();
    // 🎉 A banner hangs over the screens and posters there, but not through another one, nor through the roses.
    const [poster, banner, rose] = [item('p', 'poster', 1, -5.97, 0), item('b', 'banner', 0, -5.97, 0), item('r', 'climbing-rose', 1, -5.97, 0)];
    expect([terminal, poster, banner, rose].map((other) => wallMountHungOver('banner', { x: 1, z: -5.97 }, 0, [other])?.id ?? null)).toEqual([null, null, 'b', 'r']);
    expect((['wall-computer', 'poster', 'climbing-rose'] as const).map((kind) => wallMountHungOver(kind, { x: 1, z: -5.97 }, 0, [banner])?.id ?? null)).toEqual([null, null, 'b']);
    // Floor furniture is not a wall mount: no slab, no verdict here.
    expect(wallMountHungOver('beach-crate', { x: 1, z: -5.5 }, 0, [terminal])).toBeNull();
  });
});

describe('the banner', () => {
  it('hangs over the cake WHERE THE CAKE LANDED, and not at all without a cake', () => {
    const fresh = layout();
    const cake = fresh.find((i) => i.kind === 'cake-table')!;
    expect(fresh.find((i) => i.kind === 'birthday-banner')!.pos).toEqual(cake.pos);
    // A crate on the cake's far corner: the cake takes its first nudge, and
    // the banner goes with it.
    const corner: Box[] = [{ x0: cake.pos.x + 0.78, z0: cake.pos.z - 0.52, x1: cake.pos.x + 1.1, z1: cake.pos.z - 0.02 }];
    const fitted = layout(corner);
    const moved = fitted.find((i) => i.kind === 'cake-table')!;
    expect(moved).toBeDefined();
    expect(moved.pos).not.toEqual(cake.pos);
    expect(fitted.find((i) => i.kind === 'birthday-banner')!.pos).toEqual(moved.pos);
    // …and so do the gifts, one each side of the cake as fitted.
    const gifts = fitted.filter((i) => i.kind === 'gift-box').map((g) => [+(g.pos.x - moved.pos.x).toFixed(2), +(g.pos.z - moved.pos.z).toFixed(2)]);
    expect(gifts).toEqual([[-1.6, 0.3], [1.6, 0.3]]);
    // The whole cake spot taken, nudges included: no cake, so no banner
    // hanging over whatever stands there, and no gifts beside nothing.
    const taken: Box[] = [{ x0: cake.pos.x - 1.2, z0: cake.pos.z - 0.8, x1: cake.pos.x + 1.2, z1: cake.pos.z + 0.8 }];
    const without = layout(taken);
    expect(kinds(without)).not.toContain('cake-table');
    expect(kinds(without)).not.toContain('birthday-banner');
    expect(kinds(without)).not.toContain('gift-box');
    // Likewise from the specs alone (every nudge of the centre is the centre).
    const specs: PlacementSpec[] = [{ kind: 'cake-table', at: [0, 0] }, { kind: 'birthday-banner', over: 'cake-table' }];
    expect(placeFitting(specs, 6, 6, 't', [{ x0: -2, z0: -2, x1: 2, z1: 2 }])).toHaveLength(0);
  });
});

const batchTags = (ids: string[]): string[] => [...new Set(ids.map((id) => id.slice(id.lastIndexOf('~') + 1)))];

describe('+ ADD from two peers', () => {
  it('mints ids the other peer cannot, so both sets survive the merge', () => {
    const a = new Y.Doc();
    const b = new Y.Doc();
    bindFurnitureDoc(a);
    const tagA = peerIdTag();
    expect(tagA).toBe(a.clientID.toString(36));
    addRoomTemplateItems('party-2');
    const idsA = [...readAllFurniture().keys()];
    expect(idsA.length).toBeGreaterThan(0);
    for (const id of idsA) expect(id.includes(`~${tagA}.`)).toBe(true);
    bindFurnitureDoc(b); // the other peer, same room, same press
    addRoomTemplateItems('party-2');
    const idsB = [...readAllFurniture().keys()];
    expect(idsB.length).toBe(idsA.length);
    expect(idsA.filter((id) => idsB.includes(id))).toEqual([]); // no id in common…
    Y.applyUpdate(a, Y.encodeStateAsUpdate(b)); // …so the merge keeps both sets whole
    expect(a.getMap('furniture').size).toBe(idsA.length + idsB.length);
    // …and the race is then SETTLED: the two presses fitted the same room and
    // landed on the same coordinates, so one batch — the same one on every
    // peer, by tag order — is removed.
    bindFurnitureDoc(a);
    const removed = reconcileConcurrentAdds();
    expect(removed.length).toBe(idsA.length);
    expect(a.getMap('furniture').size).toBe(idsA.length);
    const loser = [...batchTags(idsA), ...batchTags(idsB)].sort()[1];
    for (const id of removed) expect(id.endsWith(`~${loser}`)).toBe(true);
    expect(reconcileConcurrentAdds()).toEqual([]); // settled once
  });

  it('leaves two presses made one after the other alone: the second fitted around the first', () => {
    bindFurnitureDoc(new Y.Doc());
    const mirror = subscribeFurniture(() => {
      const recs = readAllFurniture();
      if (recs.size === 0) return;
      FURNITURE.splice(0, FURNITURE.length, ...[...recs].map(([id, r]) => ({ id, kind: r.kind, pos: { x: r.x, z: r.z }, rot: r.rot, movable: r.movable })));
    });
    const before = [...FURNITURE];
    const first = addRoomTemplateItems('party-2')!;
    const second = addRoomTemplateItems('party-2')!;
    expect(second.placed).toBeGreaterThan(0);
    expect(reconcileConcurrentAdds()).toEqual([]);
    expect(readAllFurniture().size).toBe(first.placed + second.placed);
    mirror();
    FURNITURE.splice(0, FURNITURE.length, ...before);
  });
});

describe('a fixed manifest in a small room', () => {
  it('keeps only what a 1×1 room can hold, and still hangs a terminal on its own wall', () => {
    writeRoomDims(1, 1); // 6 m square: 3 m half-extents
    const party1 = ROOM_TEMPLATES.find((t) => t.id === 'party-1')!;
    expect(party1.layout).toBeUndefined();
    const items = templateItemsFor(party1);
    expect(items.length).toBeGreaterThan(0);
    expect(items.length).toBeLessThan(party1.items.length);
    // Every centre inside the walls; every box at most the wall-flush
    // allowance past them (a cabinet against the wall is allowed that).
    for (const i of items) { expect(Math.abs(i.pos.x)).toBeLessThanOrEqual(3); expect(Math.abs(i.pos.z)).toBeLessThanOrEqual(3); }
    for (const b of boxesOf(items)) {
      expect(b.x0).toBeGreaterThanOrEqual(-3.6); expect(b.x1).toBeLessThanOrEqual(3.6);
      expect(b.z0).toBeGreaterThanOrEqual(-3.6); expect(b.z1).toBeLessThanOrEqual(3.6);
    }
    expect(kinds(items)).not.toContain('bar-corner'); // authored at x 5.24
    expect(kinds(items)).not.toContain('cake-table'); // authored at z −4.2
    expect(kinds(items)).not.toContain('dance-floor'); // a 4 m pad, judged whole: past the walls
    expect(kinds(items)).toContain('chandelier'); // the middle stays
    const terminal = items.find((i) => i.kind === 'wall-computer')!;
    expect(terminal).toBeDefined();
    expect(Math.abs(terminal.pos.z)).toBeCloseTo(2.97, 2); // this room's wall, not the 2×2's
    // In the 2×2 room the manifest is untouched.
    writeRoomDims(2, 2);
    expect(templateItemsFor(party1)).toHaveLength(party1.items.length);
  });
});

describe('a fixed manifest in a larger room', () => {
  const lobby = ROOM_TEMPLATES.find((t) => t.id === 'lobby-1')!;
  const at = (items: FurnitureItem[], id: string) => items.find((i) => i.id === id)!.pos;

  it('puts what stands at a wall against the real one, keeps the middle, and loses nothing', () => {
    writeRoomDims(2, 5); // 12 m wide, 30 m long: the ends are 9 m further out
    const items = templateItemsFor(lobby);
    expect(items.map((i) => i.id)).toEqual(lobby.items.map((i) => i.id));
    expect(at(items, 'sofa-back')).toEqual({ x: 0, z: -1.5 });
    expect(at(items, 'map-table')).toEqual({ x: 0, z: -14.3 });
    expect(at(items, 'bunk-bed')).toEqual({ x: 4.9, z: -2.9 }); // at a side wall, which stands where it did
    expect(at(items, 'clone-vat')).toEqual({ x: -5, z: -14 });
    expect(at(items, 'wall-computer')).toEqual({ x: 1.8, z: 14.97 });
  });

  it('spreads into both directions of a 30 m square, with no piece standing in another', () => {
    writeRoomDims(5, 5);
    const items = templateItemsFor(lobby);
    expect(at(items, 'clone-vat')).toEqual({ x: -14, z: -14 });
    expect(at(items, 'bar-corner').x).toBeCloseTo(14.24, 6);
    // Boxes that touched as drawn may touch still; none runs into a new one.
    const clashes = (list: readonly FurnitureItem[]) =>
      list.flatMap((a, i) => list.slice(i + 1).filter((b) => {
        const [p, q] = [itemOccupancyBox(a), itemOccupancyBox(b)];
        return p && q && overlaps(p, q);
      }).map((b) => `${a.id} ${b.id}`));
    const drawn = new Set(clashes(lobby.items));
    expect(clashes(items).filter((c) => !drawn.has(c))).toEqual([]);
  });

  it('fits a long narrow room by both rules at once', () => {
    writeRoomDims(1, 5);
    const items = templateItemsFor(lobby);
    for (const i of items) {
      expect(Math.abs(i.pos.x)).toBeLessThanOrEqual(3);
      expect(Math.abs(i.pos.z)).toBeLessThanOrEqual(15);
    }
    expect(at(items, 'map-table')).toEqual({ x: 0, z: -14.3 });
    expect(items.some((i) => i.id === 'clone-vat')).toBe(false); // drawn past this room's side wall
  });
});

describe('the dancer', () => {
  it('comes with the set: PLACE and + ADD each land a dock configured to dance', () => {
    expect(kinds(layout())).toContain('charging-dock');
    bindRobotDoc(new Y.Doc());
    bindFurnitureDoc(new Y.Doc());
    applyRoomTemplate('party-2');
    const placedDocks = [...readAllFurniture()].filter(([, r]) => r.kind === 'charging-dock').map(([id]) => id);
    expect(placedDocks).toHaveLength(1);
    expect(readRobotConfig(placedDocks[0])?.routine).toBe('dance');
    // + ADD writes ids of its own (the peer tag); its dock is configured too.
    bindRobotDoc(new Y.Doc());
    bindFurnitureDoc(new Y.Doc());
    addRoomTemplateItems('party-2');
    const addedDocks = [...readAllFurniture()].filter(([, r]) => r.kind === 'charging-dock').map(([id]) => id);
    expect(addedDocks).toHaveLength(1);
    expect(addedDocks[0]).not.toBe(placedDocks[0]);
    expect(readRobotConfig(addedDocks[0])?.routine).toBe('dance');
  });
});

describe('a room copied as a template', () => {
  it('leaves out what is somebody\'s: crates, sacks and mats', () => {
    bindFurnitureDoc(new Y.Doc());
    for (const [i, kind] of (['armchair-left', 'cargo-crate', 'gift-sack', 'swap-mat'] as const).entries()) writeFurnitureItem({ id: `it-${i}`, kind, pos: { x: i, z: 0 }, rot: 0, movable: true });
    const said = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    expect(exportCurrentRoomAsTemplate('mine')).toBe(1);
    said.mockRestore();
  });
});

describe('a layout replacing the room', () => {
  const MIN = 60_000;
  /** A room with these docks, their robots taking GARDEN apart, ten minutes
   *  into it as the set of furniture is changed. */
  const changedAfterTen = (...docks: string[]) => {
    const doc = new Y.Doc();
    bindFurnitureDoc(doc);
    bindRobotDoc(doc);
    bindModuleBuildDoc(doc);
    vi.useFakeTimers();
    vi.setSystemTime(100 * MIN);
    try {
      for (const id of docks) {
        writeFurnitureItem({ id, kind: 'charging-dock', pos: { x: 0, z: 0 }, rot: 0, movable: true });
        writeRobotConfig(id, { routine: 'build' });
      }
      const dims = { cols: 3, rows: 5 };
      startModuleBuild({
        kind: 'apart', roomId: 'room-b', name: 'GARDEN', dims, doorId: 'east', steps: apartSteps(dims), back: moduleBill(dims),
        pairing: { paired: true, connectedRoomAddress: 'ssf://room#room=room-b' },
      });
      vi.setSystemTime(110 * MIN);
      applyRoomTemplate('party-2');
      vi.setSystemTime(500 * MIN);
      return readRoomBuilds().builds[0];
    } finally {
      vi.useRealTimers();
    }
  };

  it('takes a dropped dock\'s robot off the job it was on, its work kept', () => {
    // Both robots worked ten minutes before their docks went, and nobody is
    // on the job any more.
    expect(changedAfterTen('d1', 'd2')).toMatchObject({ hours: 20, crew: [], state: 'robots' });
    expect(readRobotConfig('d1')).toBeNull();
    expect(readRobotConfig('d2')).toBeNull();
  });

  it('takes a dock\'s robot off the job when the layout gives its id to a piece of another kind, its work kept', () => {
    // The set's terminal takes the id this dock has.
    const id = templateItemsFor(party).find((i) => i.kind === 'wall-computer')!.id;
    expect(changedAfterTen(id)).toMatchObject({ hours: 10, crew: [] });
    expect(readAllFurniture().get(id)?.kind).toBe('wall-computer');
    expect(readRobotConfig(id)).toBeNull();
  });
});

describe('a layout replacing the room\'s boards', () => {
  it('takes a dropped board\'s notes and take-downs with it, and nothing else (#330 review)', () => {
    const doc = new Y.Doc();
    bindFurnitureDoc(doc);
    bindBoardDoc(doc);
    writeFurnitureItem({ id: 'cork-x', kind: 'corkboard', pos: { x: 0, z: 0 }, rot: 0, movable: true });
    doc.getMap('boardNotes').set('cork-x|' + 'a'.repeat(32), { v: 1 });
    doc.getMap('boardDown').set('cork-x|*', { v: 1 });
    // Notes of a board that is not in this room's furniture are not this
    // swap's to forget (the board trim's rules are).
    doc.getMap('boardNotes').set('elsewhere|' + 'b'.repeat(32), { v: 1 });
    applyRoomTemplate('party-2');
    expect(readAllFurniture().has('cork-x')).toBe(false);
    expect([...doc.getMap('boardNotes').keys()]).toEqual(['elsewhere|' + 'b'.repeat(32)]);
    expect(doc.getMap('boardDown').size).toBe(0);
  });
});

describe('🧬 a set of furniture and the clone vat', () => {
  beforeEach(() => {
    vi.stubGlobal('window', { __ssfRoomId: 'spa', dispatchEvent: () => true });
    vi.stubGlobal('CustomEvent', class { constructor(readonly type: string) {} });
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); } });
    bindFurnitureDoc(new Y.Doc());
  });
  afterEach(() => {
    tryCloneRules(false);
    FURNITURE.length = 0;
    vi.unstubAllGlobals();
  });
  const vats = (): string[] => [...readAllFurniture()].flatMap(([id, { kind }]) => (kind === 'clone-vat' ? [id] : []));

  it('brings one until clones take anything, and none from then on', () => {
    for (const apply of [applyRoomTemplate, seedRoomTemplate]) {
      tryCloneRules(false);
      bindFurnitureDoc(new Y.Doc());
      apply('lobby-1');
      expect(vats()).toEqual(['clone-vat']);
      tryCloneRules(true);
      bindFurnitureDoc(new Y.Doc());
      apply('lobby-1');
      expect(vats()).toEqual([]);
    }
  });

  it('has the one that was built here kept for the player, not lost', () => {
    const vat = { id: 'clone-site-1', kind: 'clone-vat', pos: { x: 0, z: 0 }, rot: 0, movable: true } as const;
    for (const costs of [false, true]) {
      tryCloneRules(costs);
      writeFurnitureItem(vat);
      FURNITURE.splice(0, FURNITURE.length, vat);
      applyRoomTemplate('party-2');
      expect([vats(), loadRoomInventory('spa').map(({ kind }) => kind)]).toEqual([[], costs ? ['clone-vat'] : []]);
    }
  });
});

describe('🏬 a layout replacing the room\'s racks', () => {
  it('has the crates leave them first, and takes their logs with it', () => {
    for (const apply of [applyRoomTemplate, seedRoomTemplate]) {
      const doc = new Y.Doc();
      bindFurnitureDoc(doc);
      bindCratesDoc(doc);
      bindWarehouseDoc(doc);
      const by = { key: 'bo-key', name: 'Bo' };
      writeFurnitureItem({ id: 'rack-x', kind: 'cargo-rack', pos: { x: 0, z: 0 }, rot: 0, movable: true });
      writeCrate('crate-a', { by, at: 1, opens: [] }, { id: 'crate-a', kind: 'cargo-crate', pos: { x: 0, z: 0 }, rot: 0, movable: true, bay: 'rack-x:2' });
      noteCrateCount('crate-a', 'p', { in: oreOf({ iron: 7 }), out: noOre() });
      noteLog('rack-x', { by, lines: [{ did: 'put', at: 1, crate: 'crate-a', no: 2, what: oreOf({ iron: 7 }), share: 0 }] });
      apply('party-2');
      expect([readAllFurniture().has('rack-x'), crateOf('crate-a')?.stands, logsOf('rack-x')]).toEqual([false, false, []]);
    }
  });
});

describe('🏬 a warehouse', () => {
  const warehouse = ROOM_TEMPLATES.find((t) => t.id === 'warehouse-1')!;
  /** Its racks in a module of so many squares, with doors in these walls. */
  function racks(dims: { cols: number; rows: number }, ...walls: DoorWall[]): { all: FurnitureItem[]; racks: FurnitureItem[] } {
    bindFloorPlan(new Y.Doc());
    bindDoorLayoutDoc(new Y.Doc());
    writeRoomDims(dims.cols, dims.rows);
    seedDoorLayoutEmpty();
    for (const wall of walls) writeDoorLayout({ id: wall, wall, lateral: 0, size: 'large' });
    const all = templateItemsFor(warehouse);
    return { all, racks: all.filter(({ kind }) => kind === 'cargo-rack') };
  }
  const racksOf = (): FurnitureItem[] => templateItemsFor(warehouse);
  const SQUARE = { cols: 2, rows: 2 };

  it('has 24 racks in a standard module, less those that would stand right before a door', () => {
    expect([racks(SQUARE).racks.length, racks(SQUARE, 'x-').racks.length, racks(SQUARE, 'x-', 'x+', 'y-', 'y+').racks.length]).toEqual([24, 24, 18]);
    expect([racks({ cols: 1, rows: 1 }), racks({ cols: 2, rows: 3 }), racks({ cols: 3, rows: 2 })].map((room) => room.racks.length)).toEqual([2, 32, 42]);
    // A door that is not in the middle of its wall has room before it, too.
    bindFloorPlan(new Y.Doc());
    bindDoorLayoutDoc(new Y.Doc());
    writeDoorLayout({ id: 'd', wall: 'x-', lateral: 2, size: 'large' });
    const spots = (items: FurnitureItem[]) => items.filter(({ kind }) => kind === 'cargo-rack').map(({ pos: { x, z } }) => `${x},${z}`);
    expect(spots(racksOf()).length).toBe(22);
  });

  it('stands on the squares of the floor, with aisles of about the same width in a room of any size', () => {
    const aisles = (rows: number): number[] => {
      const stand = racks({ cols: 2, rows }).racks;
      for (const { pos } of stand) expect([pos.x % 1, Math.abs(pos.z % 1)].map(Math.abs)).toEqual([0, 0.5]);
      const rowsAt = [...new Set(stand.map(({ pos }) => pos.z))].sort((a, b) => a - b);
      return rowsAt.slice(1).map((z, i) => z - rowsAt[i] - 1).filter((wide) => wide > 0);
    };
    expect([1, 2, 3, 4, 5].map(aisles)).toEqual([[4], [2, 2, 2], [3, 2, 3, 2], [2, 2, 2, 2, 2, 2], [2, 3, 2, 2, 2, 3, 2]]);
    // (What is listed of it is what a standard module with four doors gets.)
    expect(racks(SQUARE, 'x-', 'x+', 'y-', 'y+').all.map(({ kind }) => kind).sort()).toEqual(warehouse.items.map(({ kind }) => kind).sort());
  });

  it('has its racks back to back in rows, each with a side that a fox gets to from any door', () => {
    for (const dims of [SQUARE, { cols: 1, rows: 1 }, { cols: 2, rows: 3 }, { cols: 4, rows: 2 }]) {
      const walls = ['x-', 'x+', 'y-', 'y+'] as const;
      const { all, racks: stand } = racks(dims, ...walls);
      const boxes = boxesOf(all);
      boxes.forEach((a, i) => { for (const b of boxes.slice(i + 1)) expect(overlaps(a, b)).toBe(false); });
      const half = roomHalfExtents();
      for (const wall of walls) {
        const { front } = poseFromWall(wall, 0);
        const reachable = computeReachable(boxes, front.x, front.z);
        const isOpen = (at: { x: number; z: number }): boolean => Math.abs(at.x) < half.halfX && Math.abs(at.z) < half.halfZ
          && reachable[worldToRow(at.z)][worldToCol(at.x)] && !boxes.some((box) => standsIn(box, at));
        for (const { id, pos, rot } of stand) expect([id, sidesOf({ ...pos, rot }).some(isOpen)]).toEqual([id, true]);
        for (const other of walls) expect([dims, wall, other, isOpen(poseFromWall(other, 0).front)]).toEqual([dims, wall, other, true]);
      }
    }
  });

  it('comes with a wall computer and a pallet jack that one can get hold of', () => {
    const { all } = racks(SQUARE, 'x-');
    expect(all.filter(({ kind }) => kind !== 'cargo-rack').map(({ kind, pos }) => [kind, pos])).toEqual([['wall-computer', { x: 3.8, z: 5.97 }], ['pallet-jack', { x: 4.5, z: -3 }]]);
  });

  it('is fitted around what stands in a room already', () => {
    const { racks: free } = racks(SQUARE);
    const seed: Box[] = [{ x0: -5, z0: -3, x1: -1, z1: -1.2 }];
    const fitted = warehouse.layout!(HALF, seed).filter(({ kind }) => kind === 'cargo-rack');
    expect(free.length - fitted.length).toBe(4);
    for (const { pos } of fitted) expect(free.some((one) => one.pos.x === pos.x && one.pos.z === pos.z)).toBe(true);
  });
});

describe('🗄️ a data center', () => {
  const center = ROOM_TEMPLATES.find((t) => t.id === 'data-center-1')!;
  const SQUARE = { cols: 2, rows: 2 };
  const WALLS = ['x-', 'x+', 'y-', 'y+'] as const;
  /** What is in a module of so many squares, with doors in these walls. */
  function room(dims: { cols: number; rows: number }, ...walls: DoorWall[]): FurnitureItem[] {
    bindFloorPlan(new Y.Doc());
    bindDoorLayoutDoc(new Y.Doc());
    writeRoomDims(dims.cols, dims.rows);
    seedDoorLayoutEmpty();
    for (const wall of walls) writeDoorLayout({ id: wall, wall, lateral: 0, size: 'large' });
    return templateItemsFor(center);
  }
  const racksOf = (all: FurnitureItem[]): FurnitureItem[] => all.filter(({ kind }) => kind === 'machine-rack');
  const machinesOf = (all: FurnitureItem[]): FurnitureItem[] => all.filter(({ kind }) => machineOf(kind));

  it('has 40 racks in a standard module, less those that would stand right before a door', () => {
    expect([room(SQUARE), room(SQUARE, 'x-'), room(SQUARE, ...WALLS)].map((all) => racksOf(all).length)).toEqual([40, 40, 36]);
    expect([{ cols: 1, rows: 1 }, { cols: 2, rows: 3 }, { cols: 3, rows: 2 }].map((dims) => racksOf(room(dims)).length)).toEqual([2, 56, 70]);
    for (const { pos } of racksOf(room({ cols: 2, rows: 3 }))) expect([pos.x % 1, pos.z % 1].map(Math.abs)).toEqual([0.5, 0.5]);
    // (What is listed of it is what a standard module with four doors gets.)
    expect(room(SQUARE, ...WALLS).map(({ kind }) => kind).sort()).toEqual(center.items.map(({ kind }) => kind).sort());
    expect(center.items.map(({ kind }) => kind)).toEqual(expect.arrayContaining(['pallet-jack', 'wall-computer']));
  });

  it('has a fox get to the front of every rack, and to every door, from any of them', () => {
    for (const dims of [SQUARE, { cols: 1, rows: 1 }, { cols: 2, rows: 3 }, { cols: 4, rows: 2 }]) {
      const all = room(dims, ...WALLS);
      const boxes = boxesOf(all);
      boxes.forEach((a, i) => { for (const b of boxes.slice(i + 1)) expect(overlaps(a, b)).toBe(false); });
      const half = roomHalfExtents();
      for (const wall of WALLS) {
        const { front } = poseFromWall(wall, 0);
        const reachable = computeReachable(boxes, front.x, front.z);
        const isOpen = (at: { x: number; z: number }): boolean => Math.abs(at.x) < half.halfX && Math.abs(at.z) < half.halfZ
          && reachable[worldToRow(at.z)][worldToCol(at.x)] && !boxes.some((box) => standsIn(box, at));
        for (const { id, kind, pos, rot } of racksOf(all)) expect([id, waysTo(kind, { ...pos, rot }).every(isOpen)]).toEqual([id, true]);
        for (const other of WALLS) expect([dims, wall, other, isOpen(poseFromWall(other, 0).front)]).toEqual([dims, wall, other, true]);
      }
    }
  });

  it('comes with machines in some of its racks that have the power they need, and are of use together', () => {
    for (const dims of [SQUARE, { cols: 1, rows: 1 }, { cols: 1, rows: 2 }, { cols: 3, rows: 2 }]) {
      const all = room(dims, 'x-');
      const kinds = machinesOf(all).map(({ kind }) => kind);
      const news = airNews(dims, kinds, 0, 0);
      expect([dims, news.oxygen === news.scrubs]).toEqual([dims, true]);
      const { use, make } = modulePower(dims, all.map(({ kind }) => kind), 0);
      expect([dims, use < make]).toEqual([dims, true]);
      // They are where the records will have them, each in slots of its own.
      const settled = new Map(all.map(({ id, pos, ...item }) => [id, { ...item, ...pos }]));
      settleBays(settled);
      for (const { id, pos, bay, rot } of machinesOf(all)) expect(settled.get(id)).toMatchObject({ ...pos, rot, bay });
      // Small, medium and full ones: that is what one gets to see of it.
      if (dims !== SQUARE) continue;
      expect(new Set(kinds.map((kind) => machineOf(kind)!.size))).toEqual(new Set(['small', 'medium', 'full']));
      expect(news.oxygen).toBe(16);
      expect(kinds).toContain('fuel-cell-full');
    }
  });

  it('is written down with its machines in their racks, also as one that is added to what is in the room', () => {
    const inRacks = (): string[] => [...readAllFurniture()].filter(([, { bay }]) => bay !== undefined).map(([id, { bay }]) => {
      const { rack } = asBay(bay)!;
      return `${readAllFurniture().get(rack)?.kind} ${id.split('~')[1] === rack.split('~')[1]}`;
    });
    const many = machinesOf(room(SQUARE)).length;
    bindFurnitureDoc(new Y.Doc());
    applyRoomTemplate('data-center-1');
    expect(inRacks()).toEqual(Array(many).fill('machine-rack true'));
    bindFurnitureDoc(new Y.Doc());
    const sofa: FurnitureItem = { id: 'sofa', kind: 'sofa-back', pos: { x: 0, z: -5 }, rot: 0, movable: true };
    writeFurnitureItem(sofa);
    const before = FURNITURE.splice(0, FURNITURE.length, sofa);
    expect(addRoomTemplateItems('data-center-1')!.placed).toBeGreaterThan(40);
    FURNITURE.splice(0, FURNITURE.length, ...before);
    expect(inRacks()).toEqual(Array(many).fill('machine-rack true'));
    expect([...readAllFurniture().keys()].filter((id) => id !== 'sofa').every((id) => id.includes('~'))).toBe(true);
    // And the list of what is in a room says which machine is where.
    const said = vi.spyOn(console, 'log').mockImplementation(() => {});
    exportCurrentRoomAsTemplate();
    expect(String(said.mock.lastCall![0]).match(/"bay": "[^"]+:\d"/g)).toHaveLength(many);
    said.mockRestore();
  });

  it('leaves out a rack whose front would be shut by what stands in the room already', () => {
    room(SQUARE);
    // (A row of these has its fronts to −z, from −1.5 to 3.)
    const sofa: Box = { x0: -2, z0: 0.9, x1: 0, z1: 1.9 };
    const fitted = racksOf(center.layout!(HALF, [sofa]));
    const [free, now] = [racksOf(center.layout!(HALF)), fitted.map(({ pos: { x, z } }) => `${x},${z}`)];
    const gone = free.map(({ pos: { x, z } }) => `${x},${z}`).filter((at) => !now.includes(at));
    expect(gone.length).toBeGreaterThan(1);
    for (const at of gone) expect(at).toMatch(/^-?[\d.]+,2\.5$/);
  });
});

describe('a race is a matter of seconds', () => {
  const rec = (kind: string, x: number, z: number) => ({ kind, x, z, rot: 0, movable: true });
  it('never lets an old batch\'s leftovers settle a fresh press, and settles a pair made within the window', () => {
    const doc = new Y.Doc();
    bindFurnitureDoc(doc);
    const m = doc.getMap('furniture');
    const now = Date.now();
    const old = (now - 3_600_000).toString(36); // an hour ago, edited down to two pieces
    m.set(`p-cake-table-1~a.1.${old}`, rec('cake-table', 2.52, -4.68));
    m.set(`p-beach-ball-2~a.1.${old}`, rec('beach-ball', 1.8, 5.16));
    const fresh = (now - 2_000).toString(36); // a press just now, coinciding on both
    m.set(`p-cake-table-1~b.1.${fresh}`, rec('cake-table', 2.52, -4.68));
    m.set(`p-beach-ball-2~b.1.${fresh}`, rec('beach-ball', 1.8, 5.16));
    m.set(`p-gift-box-3~b.1.${fresh}`, rec('gift-box', 0.92, -4.38));
    expect(reconcileConcurrentAdds()).toEqual([]);
    expect(m.size).toBe(5);
    // The same coincidence from a press 4 s after the fresh one IS a race: the
    // later tag loses.
    const racing = (now - 1_000).toString(36);
    m.set(`p-cake-table-1~c.1.${racing}`, rec('cake-table', 2.52, -4.68));
    m.set(`p-beach-ball-2~c.1.${racing}`, rec('beach-ball', 1.8, 5.16));
    const removed = reconcileConcurrentAdds();
    expect(removed.sort()).toEqual([`p-beach-ball-2~c.1.${racing}`, `p-cake-table-1~c.1.${racing}`]);
    expect(m.size).toBe(5);
  });
});

describe('two pools', () => {
  const pool = (id: string, x: number, z: number): FurnitureItem => ({ id, kind: 'classic-pool', pos: { x, z }, rot: 0, movable: true });
  it('judges each point by its OWN pool, and a swimmer keeps the pool they are in', () => {
    const items = [pool('p1', -8, 0), pool('p2', 8, 0)];
    expect(poolWaterContains(items, -8, 0)).toBe(true);
    expect(poolWaterContains(items, 8, 0)).toBe(true); // the second pool was reported dry
    expect(poolWaterContains(items, 0, 0)).toBe(false);
    const b2 = poolBasinAt(items, 8, 0)!;
    expect(b2.x0).toBeGreaterThan(0); // the second pool's rectangle, not the first's
    expect(poolBasinAt(items, -8, 0)!.x1).toBeLessThan(0);
    // Out of the water: the nearest pool's.
    expect(poolBasinAt(items, 5, 0)!.x0).toBeGreaterThan(0);
    expect(poolBasinAt([], 0, 0)).toBeNull();
  });
});

describe('what + ADD keeps off', () => {
  it('includes the slab of a wall-hung terminal, so no hedge is generated over it', () => {
    const terminal: FurnitureItem = { id: 't', kind: 'wall-computer', pos: { x: -4.72, z: -5.97 }, rot: 0, movable: true };
    expect(buildObstacleList([terminal])).toHaveLength(0);
    const occ = roomOccupancy([terminal]);
    expect(occ).toHaveLength(1);
    // (🎉 There is room under a banner.)
    expect(roomOccupancy([{ ...terminal, kind: 'banner' }])).toEqual([]);
    expect(occ[0].x0).toBeLessThan(-4.72); expect(occ[0].x1).toBeGreaterThan(-4.72);
    // The hedge wants a plant at (-4.72, -5.72) — the slot the terminal hangs over.
    const fresh = layout();
    expect(fresh.some((i) => i.kind === 'jungle-plant' && Math.abs(i.pos.x + 4.72) < 0.01 && Math.abs(i.pos.z + 5.72) < 0.01)).toBe(true);
    const fitted = layout(occ);
    for (const b of boxesOf(fitted)) expect(overlaps(b, occ[0])).toBe(false);
  });
});

describe('📚 a library', () => {
  const library = ROOM_TEMPLATES.find((t) => t.id === 'library-1')!;
  const SQUARE = { cols: 2, rows: 2 };
  const WALLS = ['x-', 'x+', 'y-', 'y+'] as const;
  function room(dims: { cols: number; rows: number }, ...walls: DoorWall[]): FurnitureItem[] {
    bindFloorPlan(new Y.Doc());
    bindDoorLayoutDoc(new Y.Doc());
    writeRoomDims(dims.cols, dims.rows);
    seedDoorLayoutEmpty();
    for (const wall of walls) writeDoorLayout({ id: wall, wall, lateral: 0, size: 'large' });
    return templateItemsFor(library);
  }
  const count = (all: FurnitureItem[], ...kinds: string[]): number => all.filter(({ kind }) => kinds.includes(kind)).length;
  const SEATS = ['armchair-left', 'armchair-right'];

  it('has shelves, a desk with a printer, and somewhere to sit, as much as the room has space for', () => {
    const many = (dims: { cols: number; rows: number }, ...walls: DoorWall[]): number[] => {
      const all = room(dims, ...walls);
      return [count(all, 'bookshelf'), count(all, ...SEATS), count(all, 'computer-desk')];
    };
    expect([many(SQUARE), many(SQUARE, ...WALLS)]).toEqual([[20, 4, 1], [12, 4, 1]]);
    expect([many({ cols: 1, rows: 1 }), many({ cols: 1, rows: 2 }), many({ cols: 3, rows: 3 }), many({ cols: 4, rows: 2 })]).toEqual([[8, 2, 1], [14, 2, 1], [32, 16, 1], [32, 12, 1]]);
    expect(room(SQUARE, ...WALLS).map(({ kind }) => kind).sort()).toEqual(library.items.map(({ kind }) => kind).sort());
    expect(new Set(room({ cols: 3, rows: 3 }).map(({ id }) => id)).size).toBe(room({ cols: 3, rows: 3 }).length);
  });

  it('has a fox get to every shelf, armchair and desk, and to every door, from any of them', () => {
    for (const dims of [SQUARE, { cols: 1, rows: 1 }, { cols: 1, rows: 2 }, { cols: 2, rows: 3 }, { cols: 4, rows: 2 }]) {
      const all = room(dims, ...WALLS);
      const boxes = boxesOf(all);
      boxes.forEach((a, i) => { for (const b of boxes.slice(i + 1)) expect([dims, a, b, overlaps(a, b)]).toEqual([dims, a, b, false]); });
      const { halfX, halfZ } = roomHalfExtents();
      for (const wall of WALLS) {
        const { front } = poseFromWall(wall, 0);
        const reachable = computeReachable(boxes, front.x, front.z);
        const isOpen = (at: { x: number; z: number }): boolean => Math.abs(at.x) < halfX && Math.abs(at.z) < halfZ
          && reachable[worldToRow(at.z)][worldToCol(at.x)] && !boxes.some((box) => standsIn(box, at));
        for (const { id, kind, pos, rot } of all) {
          const { device, seats } = FURNITURE_DEFS[kind];
          if (kind === 'wall-computer') continue;
          for (const { x, z } of [...(device ? [device.front] : []), ...(seats ?? []).map((seat) => seat.front)].map((at) => rotXZ(at.x, at.z, rot))) {
            expect([dims, wall, id, isOpen({ x: pos.x + x, z: pos.z + z })]).toEqual([dims, wall, id, true]);
          }
        }
        for (const other of WALLS) expect([dims, wall, other, isOpen(poseFromWall(other, 0).front)]).toEqual([dims, wall, other, true]);
      }
    }
  });

  it('leaves out a shelf whose front would be shut by what stands in the room already', () => {
    const free = library.layout!(HALF, []);
    const sofa: Box = { x0: 2, z0: -4.9, x1: 4, z1: -3.9 };
    const fitted = library.layout!(HALF, [sofa]);
    const backRow = (all: FurnitureItem[]): number[] => all.filter(({ kind, pos }) => kind === 'bookshelf' && pos.z === -5.5).map(({ pos }) => pos.x);
    expect(backRow(free).filter((x) => !backRow(fitted).includes(x))).toEqual([2.5, 3.5]);
  });
});
