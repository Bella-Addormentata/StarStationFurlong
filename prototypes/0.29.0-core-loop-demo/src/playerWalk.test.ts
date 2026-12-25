/**
 * 🧍 A player's walk round the furniture, start to finish: the real Player
 * sent to a door or a seat, in the rooms the game furnishes itself.
 *
 * Routes used to be planned over the grid's free cells alone, but a player is
 * held 0.38 m off every box. In a new player's home the way to the south and
 * the west door led so close past the first armchair that the walk pushed at
 * it for good, and about a third of the walks there ended like that somewhere.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import * as Y from 'yjs';
import { stubDom } from './computedCrapsUiKit';
import type { DoorTarget } from './doors';
import { poseFromWall } from './doorLayout';
import { bindDoorLayoutDoc, writeDoorLayout, type DoorWall } from './doorLayoutDoc';
import { bindFloorPlan } from './floorPlanDoc';
import { DEFAULT_LOBBY_FURNITURE, FURNITURE, type FurnitureItem } from './furniture';
import { OBSTACLES, PLAYER_R, playerFitsAt, rebuildObstacles, type Box } from './obstacles';
import type { InputManager } from './input';
import {
  canWalkTo, nearestStand, planWalk, rebakeWalkableGrid, walkable, walkCanEndAt, worldToCol, worldToRow,
} from './pathfinding';
import { ROOM_TEMPLATES, templateItemsFor } from './roomTemplates';
import { rebuildSeats, SEATS, type Seat } from './seats';

type Spot = { x: number; z: number };
const WALLS: DoorWall[] = ['x-', 'x+', 'y-', 'y+'];
/** Frames a second: a fast screen, the usual, and two slow computers. */
const RATES = [144, 60, 30, 12];
const IDLE = { getMoveDirection: () => new THREE.Vector3() } as unknown as InputManager;

let player: import('./player').Player;
let body: ReturnType<typeof stubDom>;

beforeAll(async () => {
  body = stubDom();
  const makeElement = document.createElement.bind(document);
  // The face is painted on a canvas: any 2D call will do.
  const paint = new Proxy({}, { get: () => () => ({ addColorStop: () => {} }), set: () => true });
  Object.assign(document, {
    getElementById: () => null,
    createElement: (tag: string) => Object.assign(makeElement(tag), tag === 'canvas' ? { getContext: () => paint } : {}),
  });
  const { Player } = await import('./player');
  player = new Player(new THREE.Scene());
});
beforeEach(() => {
  bindFloorPlan(new Y.Doc()); // the default 12 × 12 m room
  bindDoorLayoutDoc(new Y.Doc());
});
afterEach(() => vi.useRealTimers());

function furnish(items: readonly FurnitureItem[]): void {
  FURNITURE.splice(0, FURNITURE.length, ...items.map((i) => ({ ...i })));
  rebuildObstacles();
  rebakeWalkableGrid();
  rebuildSeats();
}

/** Bare boxes on the floor, for a layout of its own. */
function block(...boxes: Box[]): void {
  furnish([]);
  OBSTACLES.push(...boxes);
  rebakeWalkableGrid();
}

function doorAt(wall: DoorWall): DoorTarget {
  const pose = poseFromWall(wall, 0);
  return { id: 'south', enabled: true, front: nearestStand(pose.front.x, pose.front.z, 1.6)!, through: pose.through, faceAngle: pose.faceAngle };
}

function standAt({ x, z }: Spot): void {
  (player as unknown as { _giveUpWalk(): void })._giveUpWalk();
  player.mesh.position.set(x, 0, z);
}

/** Send the player off and let time pass until `there`, a minute at most. */
function walks(go: () => void, there: () => boolean, fps = 60): boolean {
  go();
  for (let i = 0; i < 60 * fps && !there(); i++) player.update(1 / fps, IDLE);
  return there();
}

function walksToDoor(from: Spot, door: DoorTarget, fps?: number): boolean {
  let asked = false;
  standAt(from);
  return walks(() => player.navigateToDoor(door, {
    requestOpen: () => { asked = true; return false; }, // it stays shut: this walk ends here
    requestClose: () => {}, onThrough: () => {},
  }), () => asked, fps);
}

function walksToFloor(from: Spot, to: Spot, fps?: number): boolean {
  standAt(from);
  return walks(() => player.navigateTo(to.x, to.z),
    () => Math.hypot(player.mesh.position.x - to.x, player.mesh.position.z - to.z) < 0.4, fps);
}

describe('a new player\'s home', () => {
  const OUT_OF_THE_VAT = { x: -5, z: -2.9 };
  beforeEach(() => furnish(DEFAULT_LOBBY_FURNITURE));

  for (const fps of RATES) {
    it(`lets them walk from the vat to every door, and from door to door, at ${fps} frames a second`, () => {
      const doors = WALLS.map(doorAt);
      for (const [i, door] of doors.entries()) {
        for (const from of [OUT_OF_THE_VAT, ...doors.map((d) => d.front)]) {
          if (from !== door.front) expect(walksToDoor(from, door, fps), `${from.x},${from.z} to ${WALLS[i]}`).toBe(true);
        }
      }
    });
  }

  it('lets them walk to every seat, from every door and every other seat\'s front', () => {
    const fronts = [OUT_OF_THE_VAT, ...WALLS.map((w) => doorAt(w).front), ...SEATS.map((s) => s.front)];
    expect(SEATS.length).toBeGreaterThan(12);
    for (const seat of SEATS) for (const from of fronts) {
      standAt(from);
      let sat = false;
      // Where they would sit down, somebody just has.
      player.seatGate = () => { sat = true; return null; };
      expect(walks(() => player.navigateToSeat(seat), () => sat), `${from.x},${from.z} to ${seat.id}`).toBe(true);
      player.seatGate = null;
    }
  });
});

describe('a room set', () => {
  for (const template of ROOM_TEMPLATES) {
    it(`${template.name}: where a player can walk from one door to another, they get there`, () => {
      WALLS.forEach((wall, i) => writeDoorLayout({ id: `d:${i}`, wall, lateral: 0, size: 'large' }));
      furnish(templateItemsFor(template));
      const doors = WALLS.map(doorAt);
      let ways = 0;
      for (const door of doors) for (const { front } of doors) {
        if (front === door.front || !canWalkTo(front, door.front)) continue;
        ways++;
        expect(walksToDoor(front, door), `${front.x},${front.z} to ${door.front.x},${door.front.z}`).toBe(true);
      }
      // PARTY 2 shuts its west and its north door in with furniture.
      expect(ways).toBe(template.id === 'party-2' ? 2 : 12);
    });
  }
});

describe('a walk past furniture', () => {
  const A = { x: 0.25, z: 3.25 };
  const B = { x: 0.25, z: -3.25 };
  const free = (at: Spot): boolean => walkable[worldToRow(at.z)][worldToCol(at.x)];

  it('goes round, not through a gap that is too narrow for the body', () => {
    // Half a metre, and the middle of a grid cell in it; the way round is at the east wall.
    block({ x0: -6, z0: -1, x1: 0, z1: 1 }, { x0: 0.5, z0: -1, x1: 4, z1: 1 });
    expect(free({ x: 0.25, z: 0 })).toBe(true);
    expect(canWalkTo(A, B)).toBe(true);
    for (const fps of RATES) expect(walksToFloor(A, B, fps), `${fps}`).toBe(true);
  });

  it('takes a gap the body fits, wherever it lies on the grid', () => {
    // 0.9 m, its middle on the line between two cells: at neither's centre does the body fit.
    block({ x0: -6, z0: -1, x1: -0.45, z1: 1 }, { x0: 0.45, z0: -1, x1: 6, z1: 1 });
    expect(playerFitsAt(-0.25, 0) || playerFitsAt(0.25, 0)).toBe(false);
    expect(playerFitsAt(0, 0)).toBe(true);
    for (const fps of RATES) expect(walksToFloor(A, B, fps), `${fps}`).toBe(true);
  });

  it('takes a gap just as wide as the body', () => {
    // Its middle is the edge of the cells on both sides.
    block({ x0: -6, z0: -1, x1: -PLAYER_R, z1: 1 }, { x0: PLAYER_R, z0: -1, x1: 6, z1: 1 });
    expect(canWalkTo(A, B)).toBe(true);
    for (const fps of RATES) expect(walksToFloor(A, B, fps), `${fps}`).toBe(true);
  });

  it('reaches a spot in a cell that furniture parts in two, from its own side', () => {
    // Two corners meet over the cell. Off its middle a player is pushed to the
    // north-east side of them; this walk stays on the south-west side.
    block({ x0: -6, z0: -6, x1: -0.03, z1: -0.03 }, { x0: 0.53, z0: 0.53, x1: 6, z1: 6 });
    const from = { x: -3, z: 3 };
    const to = { x: 0.1, z: 0.4 };
    expect(canWalkTo(from, to)).toBe(true);
    expect(canWalkTo({ x: 3, z: -3 }, to)).toBe(false);
    expect(walksToDoor(from, { ...doorAt('x-'), front: to })).toBe(true);
    expect(walksToFloor(from, to)).toBe(true);
  });

  it('goes to the middle of the cell that is clicked on, as before', () => {
    block();
    standAt(A);
    expect(walks(() => player.navigateTo(-2.1, 1.9), () => player.isStandingIdle() && player.mesh.position.x < 0)).toBe(true);
    expect([player.mesh.position.x, player.mesh.position.z]).toEqual([-2.25, 1.75]);
  });

  it('leaves the corner of the room', () => {
    block();
    // Flush against the south and the east wall: the edge of the walkable floor.
    expect(walksToFloor({ x: 5.5, z: 5.5 }, B)).toBe(true);
    expect(walksToFloor({ x: -5.5, z: -5.5 }, A)).toBe(true);
  });

  it('has no way to the other side of a wall of furniture', () => {
    block({ x0: -6, z0: -1, x1: 6, z1: 1 });
    // Right behind it: a walk can end there, but none leads there.
    const behind = { x: 0.25, z: -1.25 };
    expect(walkCanEndAt(behind.x, behind.z)).toBe(true);
    expect(planWalk(A, behind)).toEqual([]);
    expect(canWalkTo(A, behind)).toBe(false);
    expect(canWalkTo(B, behind)).toBe(true);
  });

  it('has no way to a spot too near furniture to stand at', () => {
    block({ x0: -6, z0: -1, x1: 0, z1: 1 });
    // Beside the box, in a free cell: the body is held off it at x 0.38.
    const beside = { x: 0.1, z: 0.25 };
    expect(free(beside)).toBe(true);
    expect(canWalkTo({ x: 1.25, z: 2.25 }, beside)).toBe(false);
    expect(canWalkTo({ x: 0.45, z: 0.25 }, beside)).toBe(false); // in that cell already
    expect(canWalkTo({ x: 1.25, z: 2.25 }, { x: 0.4, z: 0.25 })).toBe(true);
  });

  it('stops where there is no way on, and says so', () => {
    vi.useFakeTimers();
    block({ x0: -6, z0: -1, x1: 0, z1: 1 }, { x0: 0.5, z0: -1, x1: 6, z1: 1 });
    expect(free({ x: 0.25, z: 0 })).toBe(true);
    expect(canWalkTo(A, B)).toBe(false);
    standAt(A);
    const hints = () => body.children.filter((c) => c.id === 'hud-hint').flatMap((c) => c.texts);
    const before = hints().length;
    let stopped = 0;
    player.navigateTo(B.x, B.z);
    for (let i = 0; i < 60 * 10; i++) {
      player.update(1 / 60, IDLE);
      if (!stopped && player.isStandingIdle()) stopped = i / 60;
    }
    expect(stopped).toBeGreaterThan(1);
    expect(stopped).toBeLessThan(5);
    expect(hints().slice(before)).toEqual(["Can't reach that spot."]);
    expect(player.mesh.position.z).toBeCloseTo(1.38, 1); // as near as it gets
  });

  it('ends as what they walk up to is moved or taken away, or 🗄️ what that is a part of', () => {
    furnish([]);
    const going = (id: string, moved?: string): boolean => {
      standAt({ x: 0, z: 4 });
      let arrived = false;
      const at = { id, kind: 'bunkDrawer' as const, front: { x: 0, z: -4 }, faceAngle: 0, eye: new THREE.Vector3(), anchor: new THREE.Vector3() };
      player.navigateToDevice(at, { onArrived: () => { arrived = true; }, requestRelease: () => {} });
      for (let i = 0; i < 30; i++) player.update(1 / 60, IDLE);
      player.onObstaclesChanged(moved);
      walks(() => {}, () => arrived);
      player.releaseDevice();
      return arrived;
    };
    expect([going('bunk/1'), going('bunk/1', 'bunk'), going('bunk', 'bunk'), going('bunk/1', 'bunk-2'), going('bunk/1', 'bun')]).toEqual([true, false, false, true, true]);
  });

  it('does not begin once they have stood up, if what they would walk to was moved or taken away meanwhile', () => {
    furnish([]);
    const seat = (id: string, z: number): Seat => ({
      id, clickBox: { x0: 0, x1: 0, z0: 0, z1: 0 }, front: { x: 0, z }, sit: { x: 0, z: z + 0.5 }, faceAngle: 0, sitY: 0, lie: false, swim: false, dive: false, firstPerson: false,
    });
    const at = { id: 'bunk/1', kind: 'bunkDrawer' as const, front: { x: 0, z: -4 }, faceAngle: 0, eye: new THREE.Vector3(), anchor: new THREE.Vector3() };
    const idle = (): boolean => !player.isSeated() && player.isStandingIdle();
    /** Up from the bed for its drawer, or for a chair: do they get there? */
    const next = (to: 'drawer' | 'chair', moved?: string): boolean => {
      standAt({ x: 0, z: 4 });
      expect(walks(() => player.navigateToSeat(seat('bunk:0', 3)), () => player.isSeated())).toBe(true);
      let arrived = false;
      if (to === 'drawer') player.navigateToDevice(at, { onArrived: () => { arrived = true; }, requestRelease: () => {} });
      else player.navigateToSeat(seat('chair:0', -4));
      player.update(1 / 60, IDLE);
      expect(player.isSeated()).toBe(false);
      player.onObstaclesChanged(moved);
      walks(() => {}, () => arrived || player.isSeated() || idle());
      arrived ||= player.isSeated();
      player.releaseDevice();
      player.evictFromSeat();
      expect(walks(() => {}, idle)).toBe(true);
      return arrived;
    };
    expect([next('drawer'), next('drawer', 'bunk'), next('drawer', 'bun'), next('drawer', 'chair')]).toEqual([true, false, true, true]);
    expect([next('chair'), next('chair', 'chair'), next('chair', 'chai'), next('chair', 'bunk')]).toEqual([true, false, true, true]);
  });

  it('gives a new walk its own time, however long the last one was held', () => {
    block({ x0: -6, z0: -1, x1: 0, z1: 1 }, { x0: 0.5, z0: -1, x1: 6, z1: 1 });
    for (const held of [1.5, 1.7, 1.9, 1.98]) {
      standAt({ x: 0.25, z: 1.38 }); // right at the gap
      player.navigateTo(B.x, B.z);
      for (let i = 0; i < held * 144; i++) player.update(1 / 144, IDLE);
      expect(player.isStandingIdle()).toBe(false); // still at it
      expect(walks(() => player.navigateTo(A.x, A.z), () => player.mesh.position.z > 3, 144), `${held} s`).toBe(true);
    }
  });
});

describe('coming in by a door', () => {
  const door = (): DoorTarget => ({ id: 'south', enabled: true, ...poseFromWall('y+', 0) });
  /** Sends the player in from the tube. What they are put in place with when
   *  they are in, a blocked door's onInside, is a beam (World.putInside). */
  function comesIn(): { asked: string[] } {
    const asked: string[] = [];
    player.enterFromDoor(door(), {
      requestOpen: (opened) => { opened(); return true; },
      requestClose: () => { asked.push('close'); },
      onThrough: () => {},
      onInside: () => { asked.push('inside'); player.beamTo(3, 3); },
    });
    return { asked };
  }
  beforeEach(() => furnish([]));

  it('says so once the player is in, who can then be put elsewhere', () => {
    const { asked } = comesIn();
    expect(walks(() => {}, () => player.getDoorPhase() === 'NONE')).toBe(true);
    expect(asked).toEqual(['close', 'inside']);
    expect(player.getPosition()).toMatchObject({ x: 3, z: 3 });
  });

  it('only shuts the door behind a player who is beamed away on the way in', () => {
    const { asked } = comesIn();
    player.update(1 / 60, IDLE);
    expect(player.getDoorPhase()).toBe('ARRIVE');
    player.beamTo(-2, 1);
    expect(asked).toEqual(['close']);
    expect(player.getPosition()).toMatchObject({ x: -2, z: 1 });
    expect(player.getDoorPhase()).toBe('NONE');
  });
});
