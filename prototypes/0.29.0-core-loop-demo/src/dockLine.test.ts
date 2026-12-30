/**
 * 🔌 The line at a charging dock (dockLine.ts), and the real robots in it
 * (poolWaiter.ts): front to back, the first with a hand on the charger's bar,
 * each other with a hand on the shoulder of the one in front.
 */
import * as THREE from 'three';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { DOCK_BAR, DockLines, HOPPER_SPACING, LINE_SPACING, dockBerths, siteSpot, type DockPose, type LineFloor } from './dockLine';
import { FURNITURE } from './furniture';
import { rebuildObstacles } from './obstacles';
import { rebakeWalkableGrid } from './pathfinding';
import { PoolWaiter } from './poolWaiter';
import { oreOf } from './ore';

const DOCK: DockPose = { id: 'd1', x: 0, z: -3, rot: 0 };
/** A bare room 12 m long and wide, with whatever is in the way. */
const floor = (blocked: (x: number, z: number) => boolean = () => false): LineFloor => {
  const free = (x: number, z: number): boolean => Math.abs(x) <= 5.5 && Math.abs(z) <= 5.5 && !blocked(x, z);
  return { stand: free, walk: free };
};
const at = (list: ReadonlyArray<{ x: number; z: number }>): number[][] => list.map(({ x, z }) => [Math.round(x * 100) / 100 + 0, Math.round(z * 100) / 100 + 0]);

describe('the places in line', () => {
  it('go straight out from the charger, each facing the one in front', () => {
    const berths = dockBerths(DOCK, 3, [], floor());
    expect(at(berths)).toEqual([[0, -3], [0, -2.25], [0, -1.5]]);
    for (const { faceAngle, linked } of berths) expect([Math.cos(faceAngle), linked]).toEqual([-1, true]);
    expect(at([berths[2].via!])).toEqual([[0, -0.75]]);
    const east = dockBerths({ ...DOCK, rot: 1 }, 2, [], floor());
    expect(at(east)).toEqual([[0, -3], [0.75, -3]]);
    expect(Math.sin(east[1].faceAngle)).toBeCloseTo(-1);
  });

  it('go round what is in the way, each within an arm of the one in front', () => {
    const berths = dockBerths(DOCK, 6, [], floor((_, z) => z > -1.2));
    expect(berths).toHaveLength(6);
    for (const [i, berth] of berths.entries()) {
      expect(berth.linked && berth.z <= -1.2).toBe(true);
      if (i === 0) continue;
      const front = berths[i - 1];
      expect(Math.hypot(berth.x - front.x, berth.z - front.z)).toBeCloseTo(LINE_SPACING);
      expect(Math.atan2(front.x - berth.x, front.z - berth.z)).toBeCloseTo(berth.faceAngle);
      for (const other of berths.slice(0, i - 1)) expect(Math.hypot(berth.x - other.x, berth.z - other.z)).toBeGreaterThan(0.7);
    }
  });

  it('leave the others waiting near by where the line has no room for all', () => {
    // Shut in by a wall with a gap that nobody lines up through.
    const berths = dockBerths(DOCK, 4, [], floor((x, z) => Math.abs(x) < 0.9 && z > -2 && z < -1.7 || Math.abs(Math.abs(x) - 0.6) < 0.2 && z < -1.7));
    expect(berths.map(({ linked }) => linked)).toEqual([true, true, false, false]);
    expect(new Set(berths.map(({ x, z }) => `${x},${z}`)).size).toBe(4);
  });
});

describe('🔧 where a dock puts a robot together', () => {
  const HALF = 0.68;
  const nearest = (spot: { x: number; z: number }, robots: number, over: LineFloor): number =>
    Math.min(...dockBerths(DOCK, robots, [], over).map((berth) => Math.hypot(berth.x - spot.x, berth.z - spot.z)));

  it('is near it and beside the line, however long that gets, on floor for the posts too', () => {
    for (const [rot, blocked] of [[0, () => false], [0, (_: number, z: number) => z > -0.5], [1, (x: number) => x > 2]] as Array<[0 | 1, (x: number, z: number) => boolean]>) {
      const over = floor(blocked);
      const dock: DockPose = { ...DOCK, rot };
      const spot = siteSpot(dock, 0, HALF, over)!;
      for (let robots = 1; robots <= 9; robots++) {
        const line = dockBerths(dock, robots, [], over).filter(({ linked }) => linked);
        expect(Math.min(...line.map((berth) => Math.hypot(berth.x - spot.x, berth.z - spot.z))), `${rot}: ${robots}`).toBeGreaterThan(1.2);
      }
      expect(Math.hypot(spot.x - dock.x, spot.z - dock.z)).toBeLessThan(4.1);
      const side = rot === 0 ? { x: HALF, z: 0 } : { x: 0, z: HALF };
      expect([over.stand(spot.x, spot.z), over.walk(spot.x + side.x, spot.z + side.z), over.walk(spot.x - side.x, spot.z - side.z)]).toEqual([true, true, true]);
    }
  });

  it('is out of the way of everybody who charges or waits there, whatever else the room has', () => {
    let seed = 7;
    const some = (from: number, to: number): number => from + ((seed = (seed * 16807) % 2147483647) / 2147483647) * (to - from);
    let found = 0;
    for (let room = 0; room < 80; room++) {
      const things = Array.from({ length: 7 }, () => ({ x: some(-5, 5), z: some(-5, 5), w: some(0.3, 1.3), d: some(0.3, 1.3) }));
      const over = floor((x, z) => things.some((thing) => Math.abs(x - thing.x) < thing.w && Math.abs(z - thing.z) < thing.d));
      const robots = 1 + (room % 5);
      const spot = siteSpot(DOCK, robots, HALF, over);
      if (!spot) continue;
      found++;
      for (let there = 1; there <= robots; there++) expect(nearest(spot, there, over), `room ${room}: ${there} of ${robots}`).toBeGreaterThan(1.2);
    }
    expect(found).toBeGreaterThan(40);
  });

  it('makes do with room for the robots there are, and is nowhere if there is none', () => {
    // The floor is a lane along the wall: a line of nine takes it all, but not one of two.
    const lane = floor((_, z) => z > -1.9);
    const spot = siteSpot({ ...DOCK, x: -5, rot: 1 }, 1, HALF, lane);
    expect(spot && nearest(spot, 1, lane)).toBeGreaterThan(1.2);
    expect(siteSpot(DOCK, 1, HALF, floor((x, z) => Math.abs(x) > 0.5 || z > -2))).toBeNull();
  });
});

const ROOM = [...FURNITURE];
afterAll(() => {
  FURNITURE.splice(0, FURNITURE.length, ...ROOM);
  rebuildObstacles();
  rebakeWalkableGrid();
});

describe('the robots in it', () => {
  const DT = 1 / 30;
  let robots: Map<string, PoolWaiter>;
  let lines: DockLines;
  const here = (id: string): number[] => at([robots.get(id)!.getPosition()])[0];
  const run = (secs: number, fox: { x: number; z: number } | null = null): void => {
    const player = fox && { mesh: { position: new THREE.Vector3(fox.x, 0, fox.z) }, isSwimming: () => false, getSeatedSeatId: () => 'seat' };
    for (let t = 0; t < secs; t += DT) {
      lines.step(robots);
      const inLine = lines.standing(robots);
      for (const bot of robots.values()) {
        bot.setInLine(inLine);
        bot.update(DT, player as never);
      }
    }
  };
  const settle = (dock: DockPose, ids: readonly string[]): void => {
    lines.set([dock], new Map([[dock.id, ids]]));
    lines.layOut(floor(), robots);
    for (const id of ids) {
      if (robots.has(id)) continue;
      lines.begin(id);
      robots.set(id, new PoolWaiter(new THREE.Scene(), [[-3, 3], [3, 3]], lines.berthOf(id)!));
    }
    for (const [nth, id] of ids.entries()) robots.get(id)!.setHome(dock.x, dock.z, nth);
  };
  /** Where a robot's hand is. */
  const hand = (id: string): THREE.Vector3 => {
    const bot = robots.get(id)! as unknown as { group: THREE.Group; reachWith: 'R' | 'L'; hands: Record<string, { side: number; elbow: THREE.Group }> };
    bot.group.updateMatrixWorld(true);
    const { side, elbow } = bot.hands[bot.reachWith];
    return elbow.localToWorld(new THREE.Vector3(side * -0.05, -0.03, 0.2));
  };

  beforeEach(() => {
    FURNITURE.splice(0, FURNITURE.length);
    rebuildObstacles();
    rebakeWalkableGrid();
    robots = new Map();
    lines = new DockLines();
  });

  it('have a hand up on the bar, and on the shoulder of the one in front', () => {
    settle(DOCK, ['a', 'b', 'c']);
    for (const bot of robots.values()) bot.setRoutine('idle');
    run(3);
    expect(['a', 'b', 'c'].map(here)).toEqual([[0, -3], [0, -2.25], [0, -1.5]]);
    expect([...robots.values()].every((bot) => bot.isHolding())).toBe(true);
    expect(hand('a').y).toBeCloseTo(DOCK_BAR.y, 1);
    expect(hand('a').z).toBeCloseTo(DOCK.z - DOCK_BAR.out, 1);
    for (const [id, front] of [['b', 'a'], ['c', 'b']]) {
      const shoulders = robots.get(front)!.shoulders().map(({ x, y, z }) => new THREE.Vector3(x, y, z).distanceTo(hand(id)));
      expect(Math.min(...shoulders)).toBeLessThan(0.05);
    }
  });

  it('close up as the first one goes, and it comes back to the end of the line', () => {
    settle(DOCK, ['a', 'b', 'c']);
    for (const bot of robots.values()) bot.setRoutine('idle');
    run(2);
    robots.get('a')!.setRoutine('custom');
    robots.get('a')!.setScript([{ kind: 'goto', x: 3.25, z: 3.25 }, { kind: 'wait', secs: 60 }]);
    let nearest = Infinity;
    for (let t = 0; t < 8; t += DT) {
      run(DT / 2);
      const { x, z } = robots.get('a')!.getPosition();
      for (const id of ['b', 'c']) {
        const other = robots.get(id)!.getPosition();
        nearest = Math.min(nearest, Math.hypot(other.x - x, other.z - z));
      }
    }
    expect(nearest, 'it steps out of the line, not through it').toBeGreaterThan(0.6);
    expect([here('b'), here('c')]).toEqual([[0, -3], [0, -2.25]]);
    expect(robots.get('b')!.isHolding() && robots.get('c')!.isHolding()).toBe(true);
    robots.get('a')!.setRoutine('idle');
    run(12);
    expect([here('b'), here('c'), here('a')]).toEqual([[0, -3], [0, -2.25], [0, -1.5]]);
    expect(robots.get('a')!.isHolding()).toBe(true);
  });

  it('send one at a time to a guest who comes to look, the longest there first', () => {
    settle(DOCK, ['a', 'b', 'c']);
    run(16); // the first goes on its rounds as the room is new, and comes back
    const inLine = (): string[] => [...robots.keys()].filter((id) => robots.get(id)!.serving() === 'in');
    run(12);
    expect(inLine()).toHaveLength(3);
    run(6, { x: 2, z: -2 });
    expect(inLine()).toHaveLength(2);
  });

  it('leave more room behind a hopper full of ore, and only there', () => {
    settle(DOCK, ['a', 'b', 'c']);
    for (const bot of robots.values()) bot.setRoutine('idle');
    robots.get('a')!.setRoutine('dig');
    robots.get('a')!.setMining(true, oreOf({ iron: 5 }));
    lines.layOut(floor(), robots);
    run(4);
    expect([here('b'), here('c')]).toEqual([[0, -3 + HOPPER_SPACING], [0, -3 + HOPPER_SPACING + LINE_SPACING]]);
    for (const [id, front] of [['b', 'a'], ['c', 'b']]) {
      const holds = robots.get(front)!.shoulders().map(({ x, y, z }) => new THREE.Vector3(x, y, z).distanceTo(hand(id)));
      expect(Math.min(...holds)).toBeLessThan(0.05);
    }
  });

  it('has the floor for so many more, or not', () => {
    settle(DOCK, ['a', 'b']);
    const short = floor((x, z) => Math.abs(x) > 0.5 || z > -0.8);
    expect([1, 2, 3].map((more) => lines.takes('d1', more, floor(), robots))).toEqual([true, true, true]);
    expect([1, 2].map((more) => lines.takes('d1', more, short, robots))).toEqual([true, false]);
    expect(lines.takes('d2', 1, floor(), robots)).toBe(false);
  });

  it('walk over to a dock that they are moved to', () => {
    settle(DOCK, ['a']);
    robots.get('a')!.setRoutine('idle');
    run(1);
    const other: DockPose = { id: 'd2', x: 3, z: 0, rot: 3 };
    settle(other, ['b', 'a']);
    robots.get('b')!.setRoutine('idle');
    run(12);
    expect([here('b'), here('a')]).toEqual([[3, 0], [2.25, 0]]);
    expect(robots.get('a')!.isHolding()).toBe(true);
  });
});
