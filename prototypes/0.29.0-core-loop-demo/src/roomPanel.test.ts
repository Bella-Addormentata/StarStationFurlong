/**
 * 🖥️ The room's control panel (the way into EDIT ROOM) moves by itself when
 * something blocks it, furniture may block a door, and who comes in by a
 * blocked door is put in front of the panel (Dorkmo, 2026-12-22).
 */
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// editMode reads the URL flags off `window` at import time and pulls in the
// device-focus controller, which listens on it.
vi.hoisted(() => {
  const g = globalThis as unknown as { window?: unknown };
  g.window ??= { location: { search: '' }, addEventListener() {}, removeEventListener() {} };
});
vi.mock('./deviceFocus', () => ({ isDeviceFocusActive: () => false, deviceFocus: {} }));

import * as Y from 'yjs';
import { DEVICES, rebuildDevices } from './devices';
import { DOORS } from './doors';
import { bindDoorLayoutDoc, writeDoorLayout, type DoorWall } from './doorLayoutDoc';
import { poseFromWall } from './doorLayout';
import {
  MODULE_COMPUTER_ID, forgetRoomPanels, roomEdit, setEditWorldProvider, setRoomEditPermission, settleRoomPanels, validateDoorPlacement, validatePlacement,
} from './editMode';
import { bindFloorPlan, insideRoomWalk, writeCupolaWalls } from './floorPlanDoc';
import { DEFAULT_LOBBY_FURNITURE, FURNITURE, type FurnitureItem, type FurnitureKind, type Rot } from './furniture';
import {
  bindFurnitureDoc, deleteFurnitureItem, migrateDefaultLayout, readAllFurniture, replaceAllFurniture, subscribeFurniture,
} from './furnitureDoc';
import { PLAYER_R, rebuildObstacles } from './obstacles';
import { doorwayOf, floorFrom, insideBlockedDoor, walkInEnd, wallStops } from './panelSpot';
import { canWalkTo, rebakeWalkableGrid } from './pathfinding';
import { ROOM_TEMPLATES, templateItemsFor } from './roomTemplates';
import { rebuildSeats } from './seats';

type Spot = { x: number; z: number };
const piece = (id: string, kind: FurnitureKind, x: number, z: number, rot: Rot = 0): FurnitureItem =>
  ({ id, kind, pos: { x, z }, rot, movable: true });
const chair = (id: string, x: number, z: number) => piece(id, 'armchair-left', x, z); // 1 × 1 m
const PANEL = piece('room-computer', 'wall-computer', 1.8, 5.97, 2);

let me: Spot;
let throughDoor: string | null;
const world = {
  isPlayerActive: () => true,
  getPlayer: () => ({ getPosition: () => ({ ...me, y: 0 }), getSeatedSeatId: () => null, getActiveDoorId: () => throughDoor }),
  rehang: (item: FurnitureItem, pos: Spot, rot: Rot) => {
    item.pos = { x: pos.x, z: pos.z };
    item.rot = rot;
    rebuildDevices();
  },
};
/** Put these in the room, on screen and in its doc. */
function furnish(...items: FurnitureItem[]): void {
  FURNITURE.splice(0, FURNITURE.length, ...items.map((i) => ({ ...i, pos: { ...i.pos } })));
  replaceAllFurniture(FURNITURE);
  rebuildObstacles();
  rebakeWalkableGrid();
  rebuildSeats();
  rebuildDevices();
}
const doors = (...walls: DoorWall[]) => walls.forEach((wall, i) => writeDoorLayout({ id: `d:${i}`, wall, lateral: 0, size: 'large' }));
const panel = () => FURNITURE.find((i) => i.kind === 'wall-computer')!;
const front = () => DEVICES.find((d) => d.kind === 'roomTerminal')!.front;
/** Three sofas (3 × 1 m) and a chair in a row: a wall across the room at this z. */
const row = (z: number) => [-4.5, -1.5, 1.5, 4.5].map((x, i) => piece(`row-${i}`, 'sofa-back', x, z));

beforeEach(() => {
  bindFloorPlan(new Y.Doc());
  bindDoorLayoutDoc(new Y.Doc());
  bindFurnitureDoc(new Y.Doc());
  doors('x-');
  setRoomEditPermission(() => ({ ok: true }));
  setEditWorldProvider(() => world as never);
  me = { x: 0, z: 0 };
  throughDoor = null;
  forgetRoomPanels();
});

describe('the floor a player can get to', () => {
  const across = (gap: number) => [{ x0: -6, z0: -0.5, x1: -gap / 2, z1: 0.5 }, { x0: gap / 2, z0: -0.5, x1: 6, z1: 0.5 }];

  it('leads through a gap as wide as the body, not through a narrower one', () => {
    expect(floorFrom(across(0.8), { x: 0, z: 3 })!.has({ x: 0, z: -3 })).toBe(true);
    expect(floorFrom(across(0.76), { x: 0, z: 3 })!.has({ x: 0, z: -3 })).toBe(true);
    expect(floorFrom(across(0.75), { x: 0, z: 3 })!.has({ x: 0, z: -3 })).toBe(false);
    expect(floorFrom(across(0.7), { x: 0, z: 3 })!.has({ x: 0, z: -3 })).toBe(false);
    expect(floorFrom(across(0.7), { x: 0, z: 3 })!.has({ x: 2, z: 2 })).toBe(true);
  });

  it('is no floor right beside furniture, where the body is held off', () => {
    const floor = floorFrom([{ x0: -1, z0: -1, x1: 1, z1: 1 }], { x: 3, z: 3 })!;
    expect(floor.has({ x: 1.3, z: 0 })).toBe(false);
    expect(floor.has({ x: 1.38, z: 0 })).toBe(true);
  });

  it('goes right up to the slanted walls of a cupola, and past furniture that leaves a way there', () => {
    writeCupolaWalls(['y+']);
    const room = floorFrom([], { x: 0, z: 0 })!;
    for (let x = 3; x <= 5.5; x += 0.1) {
      for (let z = 3; z <= 5.5; z += 0.1) expect(room.has({ x, z }), `${x},${z}`).toBe(insideRoomWalk(x, z));
    }
    // A long box that leaves only the way along the slanted wall, narrowest at its south side.
    let wall = 5.5;
    while (!insideRoomWalk(wall, 4.1 + PLAYER_R)) wall -= 0.001;
    const box = (gap: number) => [{ x0: -6, z0: 3.9, x1: wall - PLAYER_R - gap, z1: 4.1 }];
    expect(floorFrom(box(0.02), { x: 0, z: 0 })!.has({ x: 0, z: 5 })).toBe(true);
    expect(floorFrom(box(-0.02), { x: 0, z: 0 })!.has({ x: 0, z: 5 })).toBe(false);
  });

  it('starts beside a piece the player stands in, and nowhere out in a door tube', () => {
    expect(floorFrom([{ x0: -0.5, z0: -0.5, x1: 0.5, z1: 0.5 }], { x: 0, z: 0 })!.has({ x: 3, z: 3 })).toBe(true);
    expect(floorFrom([], { x: -8, z: 0 })).toBeNull();
  });
});

describe('a blocked control panel', () => {
  it('moves to the nearest free place, in the room and in its doc, and says so', () => {
    furnish(PANEL, chair('chair', 2, 5));
    expect(settleRoomPanels()).toBe("The room's control panel moved along the wall, out of the way.");
    expect(panel().pos.z).toBe(5.97);
    expect(Math.abs(panel().pos.x - 1.8)).toBeLessThan(2);
    expect(canWalkTo(me, front())).toBe(true);
    expect(readAllFurniture().get(PANEL.id)).toMatchObject({ x: panel().pos.x, z: panel().pos.z, rot: panel().rot });
    expect(settleRoomPanels()).toBe('');
  });

  it('stays where it is while a player can use it', () => {
    furnish(PANEL, chair('chair', 3.5, 5.5));
    expect(settleRoomPanels()).toBe('');
    expect(panel().pos).toEqual(PANEL.pos);
  });

  it('moves to the side of the room the player is on', () => {
    furnish(PANEL, ...row(3));
    expect(settleRoomPanels()).toMatch(/^The room's control panel moved to the (west|east) wall/);
    expect(canWalkTo(me, front())).toBe(true);
  });

  it('gets out from under a door', () => {
    furnish(PANEL);
    writeDoorLayout({ id: 'd:new', wall: 'y+', lateral: 2, size: 'large' });
    expect(settleRoomPanels()).toMatch(/^The room's control panel moved/);
    expect(panel().rot !== 2 || Math.abs(panel().pos.x - 2) > 1.5).toBe(true);
  });

  it('gets out from behind a door post', () => {
    furnish({ ...PANEL, pos: { x: 1.5, z: 5.97 } });
    expect(settleRoomPanels()).toBe('');
    writeDoorLayout({ id: 'd:new', wall: 'y+', lateral: 0, size: 'large' }); // its post goes to 1.3, the panel from 1.05
    expect(settleRoomPanels()).toMatch(/^The room's control panel moved/);
  });

  it('gets out from under a rose curtain', () => {
    furnish(PANEL, piece('rose', 'climbing-rose', 1.8, 5.97, 2));
    expect(settleRoomPanels()).toMatch(/^The room's control panel moved along/);
  });

  it('says so where no wall has room for it, and leaves it', () => {
    // The player is shut in, in the middle of the room.
    furnish(PANEL, ...[-2, 2].flatMap((z) => [-1.5, 1.5].map((x) => piece(`a${x}${z}`, 'sofa-back', x, z))),
      ...[-3.5, 3.5].map((x) => piece(`b${x}`, 'sofa-back', x, 0, 1)));
    expect(settleRoomPanels()).toMatch(/no wall has room for it/);
    expect(panel().pos).toEqual(PANEL.pos);
    expect(settleRoomPanels()).toBe(''); // once
  });

  it('is left to those who may edit the room', () => {
    setRoomEditPermission(() => ({ ok: false, reason: 'not yours' }));
    furnish(PANEL, chair('chair', 2, 5));
    expect(settleRoomPanels()).toBe('');
    expect(panel().pos).toEqual(PANEL.pos);
  });

  it('is not moved back and forth by two players on either side of the furniture', () => {
    furnish(PANEL, ...row(3));
    settleRoomPanels();
    // The other player's game hangs it on their side: only the panel changes.
    furnish({ ...panel(), pos: { ...PANEL.pos }, rot: PANEL.rot }, ...row(3));
    expect(settleRoomPanels()).toBe('');
    expect(panel().pos).toEqual(PANEL.pos);
  });

  it('moves to the owner\'s side when they come back on the other side of the furniture', () => {
    furnish(PANEL, ...row(3));
    settleRoomPanels();
    expect(panel().pos.z).toBeLessThan(3);
    me = { x: 0, z: 5 };
    expect(settleRoomPanels()).toBe('');
    forgetRoomPanels(); // another room, and back
    expect(settleRoomPanels()).toMatch(/^The room's control panel moved/);
    expect(canWalkTo(me, front())).toBe(true);
  });

  it('moves where another piece came in the place of one, under its name', () => {
    furnish(PANEL, piece('x', 'armchair-left', 1.8, 3.5, 1));
    expect(settleRoomPanels()).toBe('');
    furnish(PANEL, piece('x', 'sofa-back', 1.8, 3.5, 1));
    expect(canWalkTo(me, front())).toBe(false);
    expect(settleRoomPanels()).toMatch(/^The room's control panel moved/);
  });

  it('moves again where only the panel changed, back to where something blocks it', () => {
    furnish(PANEL, chair('chair', 2, 5));
    settleRoomPanels();
    const moved = { ...panel().pos };
    furnish(PANEL, chair('chair', 2, 5)); // the same room set, put down once more
    expect(settleRoomPanels()).toMatch(/^The room's control panel moved/);
    expect(panel().pos).toEqual(moved);
  });

  it('waits until the player is in the room, and the room on screen is what its doc holds', () => {
    furnish(PANEL, chair('chair', 2, 5));
    me = { x: -8, z: 0 };
    expect(settleRoomPanels()).toBeNull();
    me = { x: 0, z: 0 };
    FURNITURE.pop();
    expect(settleRoomPanels()).toBeNull();
    expect(panel().pos).toEqual(PANEL.pos);
  });

  it('waits for a player who is still coming in by a door', () => {
    furnish(PANEL, chair('chair', 2, 5));
    throughDoor = 'd:0';
    expect(settleRoomPanels()).toBeNull();
    expect(panel().pos).toEqual(PANEL.pos);
  });
});

// The player's game puts on screen what the doc holds (World.reconcileFurniture).
const shown = () => {
  const records = readAllFurniture();
  FURNITURE.splice(0, FURNITURE.length, ...[...records].map(([id, r]) => piece(id, r.kind, r.x, r.z, r.rot)));
  rebuildDevices();
};

describe('a module without a computer (Dorkmo, 2026-12-24: "Every module has a module computer mounted on the wall by default")', () => {
  let stop: () => void;
  beforeEach(() => { stop = subscribeFurniture(shown); });
  afterEach(() => stop());

  it('gets one, on the south wall where the room sets have theirs, for everybody in it', () => {
    furnish(chair('chair', 0, 2));
    expect(settleRoomPanels()).toBe('This module had no computer. One hangs on the south wall now.');
    expect(readAllFurniture().get(MODULE_COMPUTER_ID)).toMatchObject({ kind: 'wall-computer', x: 2, z: 5.97, rot: 2, movable: true });
    expect(panel().id).toBe(MODULE_COMPUTER_ID);
    expect(canWalkTo(me, front())).toBe(true);
    expect(settleRoomPanels()).toBe('');
    expect(readAllFurniture().size).toBe(2);
  });

  it('gets it where a player can walk up to it, clear of doors and furniture', () => {
    doors('y+');
    furnish(...row(3));
    expect(settleRoomPanels()).toMatch(/^This module had no computer\. One hangs on the (west|east|north) wall now\.$/);
    expect(canWalkTo(me, front())).toBe(true);
    expect(settleRoomPanels()).toBe('');
  });

  it('gets it again where it went while somebody was there', () => {
    furnish(PANEL, chair('chair', 0, 2));
    expect(settleRoomPanels()).toBe('');
    deleteFurnitureItem(PANEL.id);
    expect(settleRoomPanels()).toMatch(/^This module had no computer/);
    expect(panel().id).toBe(MODULE_COMPUTER_ID);
  });

  it('gets it from a player who may edit the room, and not before it is furnished', () => {
    setRoomEditPermission(() => ({ ok: false, reason: 'not yours' }));
    furnish(chair('chair', 0, 2));
    expect(settleRoomPanels()).toBe('');
    expect(readAllFurniture().size).toBe(1);
    setRoomEditPermission(() => ({ ok: true }));
    replaceAllFurniture([]); // its maker's first visit furnishes it: that goes by the empty layout
    expect(settleRoomPanels()).toBe('');
    expect(readAllFurniture().size).toBe(0);
  });

  it('says so once where no wall has room for one, and hangs it when there is room', () => {
    const shutIn = [...[-2, 2].flatMap((z) => [-1.5, 1.5].map((x) => piece(`a${x}${z}`, 'sofa-back', x, z))),
      ...[-3.5, 3.5].map((x) => piece(`b${x}`, 'sofa-back', x, 0, 1))];
    furnish(...shutIn);
    expect(settleRoomPanels()).toMatch(/no wall has room for one/);
    expect(settleRoomPanels()).toBe('');
    furnish(...shutIn.slice(1));
    expect(settleRoomPanels()).toMatch(/^This module had no computer/);
  });

  it('is none of those built now: every room set brings one, and just one', () => {
    for (const set of ROOM_TEMPLATES) {
      expect(templateItemsFor(set).filter((i) => i.kind === 'wall-computer').length, set.name).toBe(1);
    }
    expect(DEFAULT_LOBBY_FURNITURE.filter((i) => i.kind === 'wall-computer').length).toBe(1);
  });

  it('keeps the one it has: the game takes none out, and an old lobby put in order gets no second', () => {
    expect(readFileSync(new URL('./main.ts', import.meta.url), 'utf8')).not.toMatch(/deleteFurnitureItem\(["']wall-computer["']\)/);
    furnish(PANEL, chair('chair', 0, 2));
    migrateDefaultLayout();
    expect([...readAllFurniture().values()].filter((r) => r.kind === 'wall-computer')).toHaveLength(1);
  });
});

describe('coming in by a blocked door', () => {
  const door = (wall: DoorWall) => poseFromWall(wall, 0);
  const terminal = () => DEVICES.find((d) => d.kind === 'roomTerminal');
  // Three sofas round the west door, a wall between it and the room.
  const pocket = [piece('p1', 'sofa-back', -4.5, -2), piece('p2', 'sofa-back', -4.5, 2), piece('p3', 'sofa-back', -2.5, 0, 1)];

  it('puts the player in front of the control panel', () => {
    furnish(PANEL, ...pocket, chair('p4', -2.5, -2), chair('p5', -2.5, 2));
    expect(insideBlockedDoor(door('x-'), terminal())).toEqual(front());
  });

  it('puts them near the panel where that is blocked too, and the panel then makes way', () => {
    furnish(PANEL, ...pocket, chair('p4', -2.5, -2), chair('p5', -2.5, 2), chair('p6', 2, 5));
    me = insideBlockedDoor(door('x-'), terminal())!;
    expect(Math.hypot(me.x - front().x, me.z - front().z)).toBeLessThan(1.5);
    expect(settleRoomPanels()).toMatch(/^The room's control panel moved/);
    expect(canWalkTo(me, front())).toBe(true);
  });

  it('lets them walk in where there is a way, and where it is the panel that is shut in', () => {
    furnish(PANEL, piece('p3', 'sofa-back', -2.5, 0, 1));
    expect(insideBlockedDoor(door('x-'), terminal())).toBeNull();
    furnish(PANEL, ...row(3));
    expect(insideBlockedDoor(door('x-'), terminal())).toBeNull();
  });

  it('puts them in the middle of a room without a panel', () => {
    furnish(...pocket, chair('p4', -2.5, -2), chair('p5', -2.5, 2));
    expect(insideBlockedDoor(door('x-'), undefined)).toEqual({ x: 0, z: 0 });
    furnish();
    expect(insideBlockedDoor(door('x-'), undefined)).toBeNull();
  });

  it('starts in the doorway, half a metre inside the wall', () => {
    expect(doorwayOf(door('x-'))).toEqual({ x: -5.5, z: 0 });
    expect(doorwayOf(door('y+'))).toEqual({ x: 0, z: 5.5 });
  });

  it('ends the walk in at the front of the door, or in the doorway where furniture stands there', () => {
    furnish(PANEL);
    expect(walkInEnd(door('x-'))).toEqual({ x: -4.5, z: 0 });
    furnish(PANEL, chair('chair', -4.5, 0)); // there is a way round it
    expect(insideBlockedDoor(door('x-'), terminal())).toBeNull();
    expect(walkInEnd(door('x-'))).toEqual({ x: -5.5, z: 0 });
    expect(canWalkTo(walkInEnd(door('x-')), front())).toBe(true);
  });

  it.each(['x-', 'x+', 'y-', 'y+'] as const)('leaves them where they can use the panel, in every room set by the %s door', (wall) => {
    for (const others of [[], ['x-', 'x+', 'y-', 'y+'].filter((w) => w !== wall) as DoorWall[]]) {
      bindDoorLayoutDoc(new Y.Doc());
      doors(wall, ...others);
      for (const [id, items] of [['default', DEFAULT_LOBBY_FURNITURE] as const, ...ROOM_TEMPLATES.map((t) => [t.id, templateItemsFor(t)] as const)]) {
        furnish(...items);
        me = insideBlockedDoor(door(wall), terminal()) ?? walkInEnd(door(wall));
        const said = settleRoomPanels();
        expect(canWalkTo(me, front()), `${id}: ${said}`).toBe(true);
      }
    }
  });
});

describe('a piece put down in edit mode', () => {
  const at = (item: FurnitureItem, more: Partial<Parameters<typeof validatePlacement>[3]> = {}) =>
    validatePlacement(item, item.pos, item.rot, { playerPositions: [me], floodFrom: me, requiredReachable: [], panelMakesWay: true, ...more });

  it('may stand where it blocks the control panel', () => {
    furnish(PANEL);
    expect(at(chair('chair', 2.5, 5.5))).toEqual({ ok: true }); // under it
    expect(at(chair('chair', 1.5, 4.5))).toEqual({ ok: true }); // in front of it
    expect(at(chair('chair', 2.5, 5.5), { panelMakesWay: false }).ok).toBe(false);
  });

  it('may be a rose curtain hung over the control panel', () => {
    furnish(PANEL);
    expect(at(piece('rose', 'climbing-rose', 1.8, 5.97, 2))).toEqual({ ok: true });
    expect(at(piece('rose', 'climbing-rose', 1.8, 5.97, 2), { panelMakesWay: false }).ok).toBe(false);
  });

  it('may not where the panel would have nowhere to go', () => {
    // Chairs all along the walls, but for the panel's own place.
    const along = Array.from({ length: 12 }, (_, i) => i - 5.5);
    furnish(PANEL, ...along.flatMap((a) => [chair(`w${a}`, -5.5, a), chair(`e${a}`, 5.5, a), chair(`n${a}`, a, -5.5),
      ...(Math.abs(a - 1.8) > 1.2 ? [chair(`s${a}`, a, 5.5)] : [])]));
    const last = piece('last', 'sofa-back', 2, 4.5);
    expect(at(last)).toEqual({ ok: false, reason: "the room's control panel would have nowhere to go" });
    // One that has nowhere to go already doesn't stop the next piece.
    furnish(...FURNITURE, last);
    expect(at(chair('next', -2.5, -2.5))).toEqual({ ok: true });
  });

  it('may not take the last place of a panel that something else came to block meanwhile', () => {
    const along = Array.from({ length: 12 }, (_, i) => i - 5.5);
    // Two places are left, the panel's own and one on the north wall.
    furnish(PANEL, ...along.flatMap((a) => [chair(`w${a}`, -5.5, a), chair(`e${a}`, 5.5, a),
      ...(Math.abs(a) > 1.2 ? [chair(`n${a}`, a, -5.5)] : []), ...(Math.abs(a - 1.8) > 1.2 ? [chair(`s${a}`, a, 5.5)] : [])]),
      piece('theirs', 'sofa-back', 2, 4.5));
    expect(at(piece('last', 'sofa-back', 0, -4.5))).toEqual({ ok: false, reason: "the room's control panel would have nowhere to go" });
  });

  it('may block a door; what else is in reach stays so', () => {
    const lobby = DEFAULT_LOBBY_FURNITURE.map((i) => ({ ...i }));
    furnish(...lobby);
    me = { x: -3, z: 3.5 };
    const kept = (roomEdit as unknown as { collectRequiredReachable(id: string, from: Spot): Spot[] }).collectRequiredReachable('chair', me);
    expect(kept.length).toBeGreaterThan(5);
    for (const d of DOORS) expect(kept).not.toContainEqual({ x: d.front.x, z: d.front.z });
    expect(kept).not.toContainEqual(front());
  });

  it('is told where a control panel in hand can be hung: where a player can walk up to it', () => {
    furnish(PANEL, ...row(3));
    expect(at({ ...PANEL }).ok).toBe(false);
    expect(at({ ...PANEL, pos: { x: -5.97, z: -3 }, rot: 1 })).toEqual({ ok: true });
  });
});

describe('a door put on the wall the control panel hangs on', () => {
  it('may go right over it: the panel makes way', () => {
    furnish(PANEL);
    for (const lateral of [2, 3]) expect(validateDoorPlacement('y+', lateral)).toEqual({ ok: true });
    writeDoorLayout({ id: 'd:new', wall: 'y+', lateral: 2, size: 'large' });
    expect(settleRoomPanels()).toMatch(/^The room's control panel moved/);
    expect(Math.abs(panel().pos.x - 2) >= 1.75 || panel().rot !== 2).toBe(true);
  });

  it('may not where the panel would have nowhere to go', () => {
    const along = Array.from({ length: 12 }, (_, i) => i - 5.5);
    furnish(PANEL, ...along.flatMap((a) => [chair(`w${a}`, -5.5, a), chair(`e${a}`, 5.5, a), chair(`n${a}`, a, -5.5),
      ...(Math.abs(a - 2) > 2 ? [chair(`s${a}`, a, 5.5)] : [])]));
    expect(settleRoomPanels()).toBe('');
    expect(validateDoorPlacement('y+', 2)).toEqual({ ok: false, reason: 'blocked by room-computer' });
  });
});

it('knows every stop on the four walls once', () => {
  const stops = wallStops('wall-computer');
  expect(new Set(stops.map((s) => s.rot)).size).toBe(4);
  expect(new Set(stops.map((s) => `${s.rot} ${s.x} ${s.z}`)).size).toBe(stops.length);
  expect(stops.length).toBeGreaterThan(60);
});
