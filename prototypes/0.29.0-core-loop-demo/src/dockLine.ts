/**
 * 🔌 The robots at a charging dock stand in line before it (Dorkmo 2026-12-29:
 * "lets have them stand front to back, each next robot standing directly behind
 * the first", and "perhaps the first robot could put their hand up on to a bar
 * on the wall to connect to the charger").
 *
 * The first faces the charger with a hand up on its bar. Each next one stands
 * right behind the one in front with a hand on that one's shoulder, and charges
 * through it. Who comes to charge joins at the back; who goes leaves a gap that
 * those behind close up.
 *
 * Every game works this out for itself, like all of the robots' walking. The
 * room's doc only says which robots belong to a dock (robotDoc.ts robotsAt).
 *
 * Pure: no scene, no docs. poolWaiter.ts is the robot, world.ts puts the two
 * together. Pinned by dockLine.test.ts.
 */

import { segmentFree, type XZ } from './robotSpace';

/** The bar on the charger: how high, how far ahead of the middle of the robot
 *  that has a hand on it, and how far to either side of that it goes, m. */
export const DOCK_BAR = { y: 2.6, out: 0.44, half: 0.46 } as const;

/** From one robot in line to the next, m, and to the one behind a hopper that is on its back. */
export const LINE_SPACING = 0.75;
export const HOPPER_SPACING = 1.05;
/** A robot on its way to the line has its place in it from this near on, m. */
const JOIN_RANGE = 1.2;
/** …and one that leaves has it until it is this far out of it. */
const CLEAR_RANGE = 0.65;
/** How far to the side a robot steps out of the line, m. */
const STEP_ASIDE = 0.95;
/** How far the line may turn from one robot to the next, where it can't go straight on. */
const TURNS = [0, Math.PI / 4, -Math.PI / 4, Math.PI / 2, -Math.PI / 2];
/** Most places tried for one line. */
const MAX_TRIES = 300;
/** As many as one dock takes (robotDoc.ts MAX_AT_DOCK). */
const MOST = 8;

export interface DockPose extends XZ {
  id: string;
  /** Quarter turns. The charger is at the dock's own -z, so the line goes along +z. */
  rot: number;
}

/** What the floor of the room allows. */
export interface LineFloor {
  /** Can a robot stand and charge here, out of everybody's way? */
  stand(x: number, z: number): boolean;
  /** Is there floor here to walk over? */
  walk(x: number, z: number): boolean;
}

/** A place to charge at. */
export interface Berth extends XZ {
  faceAngle: number;
  /** Does a robot here reach the bar, or the robot in front? */
  linked: boolean;
  /** Where to come from, so as not to walk through those in front. */
  via: XZ | null;
  /** Where to step out of the line to. */
  aside: XZ[];
}

const turned = ({ x, z }: XZ, a: number): XZ => ({ x: x * Math.cos(a) + z * Math.sin(a), z: z * Math.cos(a) - x * Math.sin(a) });
const along = (from: XZ, dir: XZ, far: number): XZ => ({ x: from.x + dir.x * far, z: from.z + dir.z * far });
const apart = (a: XZ, b: XZ): number => Math.hypot(a.x - b.x, a.z - b.z);

/** Out into the room from the charger. */
export const lineWay = (rot: number): XZ => turned({ x: 0, z: 1 }, (rot * Math.PI) / 2);

/** The spots of a line, from the charger on: straight on where the floor allows
 *  it, and round a corner where not. Fewer than `count` where it has no room. */
function walkLine(dock: DockPose, count: number, gaps: readonly number[], floor: LineFloor): Array<XZ & { way: XZ }> {
  const first = { x: dock.x, z: dock.z, way: lineWay(dock.rot) };
  let best = [first];
  let tries = 0;
  const on = (line: Array<XZ & { way: XZ }>): boolean => {
    if (line.length > best.length) best = line;
    if (line.length >= count) return true;
    const last = line[line.length - 1];
    const spacing = gaps[line.length - 1] ?? LINE_SPACING;
    // Of two turns, the one towards the middle of the room first.
    const ways = TURNS.map((a) => turned(last.way, a)).map((way, i) => ({ way, by: Math.ceil(i / 2), in: way.x * last.x + way.z * last.z }));
    for (const { way } of ways.sort((a, b) => a.by - b.by || a.in - b.in)) {
      if (++tries > MAX_TRIES) return false;
      const next = { ...along(last, way, spacing), way };
      if (!floor.stand(next.x, next.z) || !segmentFree(last, next, (x, z) => floor.walk(x, z))) continue;
      if (line.some((spot, i) => apart(spot, next) < (gaps[i] ?? LINE_SPACING) * 0.95)) continue;
      if (on([...line, next])) return true;
    }
    return false;
  };
  on(best);
  return best;
}

/** Floor near the dock for the robots that the line has no room for: this far from it, and from each other. */
function waitingSpots(dock: DockPose, count: number, taken: readonly XZ[], floor: LineFloor, clear = LINE_SPACING * 0.95): XZ[] {
  const spots: XZ[] = [];
  for (let far = 1; far <= 4 && spots.length < count; far += 0.75) {
    for (let i = 0; i < 12 && spots.length < count; i++) {
      const spot = along(dock, turned(lineWay(dock.rot), (i % 2 ? -1 : 1) * Math.ceil(i / 2) * (Math.PI / 6)), far);
      if (floor.stand(spot.x, spot.z) && [...taken, ...spots].every((other) => apart(other, spot) >= clear)) spots.push(spot);
    }
  }
  return spots;
}

/** Where `count` robots charge at this dock: those in line first, and then those
 *  that wait near it without a hand on anything. `gaps`: how far behind each of
 *  them the next one stands, where that is not LINE_SPACING. */
export function dockBerths(dock: DockPose, count: number, gaps: readonly number[], floor: LineFloor): Berth[] {
  // One more than there are robots: where the last one comes from.
  const line = walkLine(dock, count + 1, gaps, floor);
  const berths = line.slice(0, count).map((spot, i): Berth => {
    const front = i > 0 ? line[i - 1] : along(spot, spot.way, -1);
    const side = turned(spot.way, Math.PI / 2);
    return {
      x: spot.x, z: spot.z, linked: true,
      faceAngle: Math.atan2(front.x - spot.x, front.z - spot.z),
      via: line[i + 1] ? { x: line[i + 1].x, z: line[i + 1].z } : null,
      aside: [1, -1].map((s) => along(spot, side, s * STEP_ASIDE)).filter((to) => segmentFree(spot, to, (x, z) => floor.walk(x, z))),
    };
  });
  const wait = waitingSpots(dock, count - berths.length, line, floor);
  for (const { x, z } of wait) {
    berths.push({ x, z, linked: false, faceAngle: Math.atan2(dock.x - x, dock.z - z), via: null, aside: [] });
  }
  return berths;
}

/** So far from the line stands what a dock builds, for those who step out of the line, m. */
const SITE_CLEAR = 1.25;

/** 🔧 Where this dock puts a robot together (robotSite.ts): out of the way of all who charge here, however many
 *  they get to be, or at least of the `robots` there are, the one that it builds among them; with floor for the
 *  posts, `half` to either side. Null where there is none. */
export function siteSpot(dock: DockPose, robots: number, half: number, floor: LineFloor): XZ | null {
  const side = turned(lineWay(dock.rot), Math.PI / 2);
  const open: LineFloor = {
    ...floor,
    stand: (x, z) => floor.stand(x, z) && [half, -half].every((far) => floor.walk(x + side.x * far, z + side.z * far)),
  };
  for (const most of [MOST, robots]) {
    // (A few may line up another way than many do, where the floor is narrow.)
    const all = Array.from({ length: most }, (_, i) => dockBerths(dock, i + 1, [], floor)).flat();
    const [spot] = waitingSpots(dock, 1, all, open, SITE_CLEAR);
    if (spot) return spot;
  }
  return null;
}

/** What to have a hand on: a point for one arm, and one for the other. */
export type Holds = readonly [right: XYZ, left: XYZ];
export type XYZ = XZ & { y: number };

/** The robot as its line sees it (poolWaiter.ts). */
export interface LineRobot {
  getPosition(): XZ;
  /** Is it at its dock, or on its way there? */
  isDocking(): boolean;
  /** Does it stand at its berth, turned the right way? */
  isInPlace(): boolean;
  /** Has it its hand on what it was given to hold? */
  isHolding(): boolean;
  /** Has it a hopper on its back? */
  hasHopper(): boolean;
  /** A robot that serves drinks: is it out among the guests, or at its dock? Null for any other. */
  serving(): 'out' | 'in' | null;
  /** Its shoulders, or what is over them. */
  shoulders(): Holds;
  /** Where it charges, and whether somebody stands right behind it there. */
  setDock(berth: Berth | null, someoneBehind?: boolean): void;
  /** What to have a hand on now, whether that has power, and how many are in front. */
  setLink(holds: Holds | null, live: boolean, nth: number): void;
  /** May it leave its dock for a guest who comes near? */
  setMayWake(may: boolean): void;
}

interface Line {
  dock: DockPose;
  /** Who belongs here (robotDoc.ts robotsAt), and who stands in line, or is about to, front to back. */
  robots: readonly string[];
  order: string[];
  berths: Berth[];
}

/** The lines at the docks of a room. */
export class DockLines {
  private lines = new Map<string, Line>();
  private floor: LineFloor | null = null;

  /** These docks have these robots now. One that is new here starts out in line. */
  set(docks: readonly DockPose[], at: ReadonlyMap<string, readonly string[]>): void {
    this.lines = new Map(docks.map((dock) => {
      const was = this.lines.get(dock.id);
      const robots = at.get(dock.id) ?? [];
      const order = (was?.order ?? []).filter((id) => robots.includes(id));
      return [dock.id, { dock, robots, order, berths: was?.berths ?? [] }];
    }));
  }

  /** Put a robot in line at once: it starts out there. */
  begin(robotId: string): void {
    const line = [...this.lines.values()].find(({ robots }) => robots.includes(robotId));
    if (line && !line.order.includes(robotId)) line.order.push(robotId);
  }

  /** Find the floor for each line: now and then, and when the room has changed. */
  layOut(floor: LineFloor, robots: ReadonlyMap<string, LineRobot>): void {
    this.floor = floor;
    for (const line of this.lines.values()) this.layOutLine(line, robots);
  }

  private layOutLine(line: Line, robots: ReadonlyMap<string, LineRobot>): void {
    if (this.floor) line.berths = dockBerths(line.dock, Math.max(1, line.robots.length), gapsOf(line, robots), this.floor);
  }

  /** Has the line at this dock the floor for so many more? */
  takes(dockId: string, more: number, floor: LineFloor, robots: ReadonlyMap<string, LineRobot>): boolean {
    const line = this.lines.get(dockId);
    return !!line && dockBerths(line.dock, line.robots.length + more, gapsOf(line, robots), floor).every(({ linked }) => linked);
  }

  /** Where this robot charges now, or would. */
  berthOf(robotId: string): Berth | null {
    const line = [...this.lines.values()].find(({ robots }) => robots.includes(robotId));
    if (!line) return null;
    const nth = line.order.indexOf(robotId);
    return berthAt(line, nth < 0 ? line.order.length : nth);
  }

  /** How many of a dock's robots its line has the floor for. */
  room(dockId: string): number {
    return this.lines.get(dockId)?.berths.filter(({ linked }) => linked).length ?? 0;
  }

  /** Those who stand still in line: nobody walks through them on the way to a guest. */
  standing(robots: ReadonlyMap<string, LineRobot>): XZ[] {
    return [...this.lines.values()].flatMap(({ order }) => order.flatMap((id) => {
      const robot = robots.get(id);
      return robot?.isInPlace() ? [robot.getPosition()] : [];
    }));
  }

  /** Once a frame, before the robots move. */
  step(robots: ReadonlyMap<string, LineRobot>): void {
    for (const line of this.lines.values()) this.stepLine(line, robots);
  }

  private stepLine(line: Line, robots: ReadonlyMap<string, LineRobot>): void {
    const here = line.robots.filter((id) => robots.has(id));
    const was = gapsOf(line, robots).join();
    // Whoever has gone is out of the line once out of the way.
    line.order = line.order.filter((id, nth) => {
      const robot = robots.get(id);
      return robot && (robot.isDocking() || apart(robot.getPosition(), berthAt(line, nth)) < CLEAR_RANGE);
    });
    // Whoever has come joins at the back.
    for (const id of here) {
      if (line.order.includes(id)) continue;
      const robot = robots.get(id)!;
      if (robot.isDocking() && apart(robot.getPosition(), berthAt(line, line.order.length)) < JOIN_RANGE) line.order.push(id);
    }

    if (gapsOf(line, robots).join() !== was) this.layOutLine(line, robots);

    // One of those who share a dock looks after the guests, the others charge:
    // the line would fall apart as somebody comes to look at it. The first in
    // line has charged the longest, and goes next.
    const out = here.some((id) => robots.get(id)!.serving() === 'out');
    const next = [...line.order, ...here].find((id) => robots.get(id)!.serving() === 'in');

    let live = true;
    let holds: Holds | null = barHolds(line.dock);
    for (const id of here) {
      const robot = robots.get(id)!;
      robot.setMayWake(here.length === 1 || robot.serving() === 'out' || (!out && id === next));
      if (!line.order.includes(id)) {
        robot.setDock(berthAt(line, line.order.length));
        robot.setLink(null, false, 0);
      }
    }
    for (const [nth, id] of line.order.entries()) {
      const robot = robots.get(id)!;
      const berth = berthAt(line, nth);
      robot.setDock(berth, nth < line.order.length - 1);
      robot.setLink(berth.linked ? holds : null, live, nth);
      live = live && robot.isHolding();
      holds = robot.isInPlace() ? robot.shoulders() : null;
    }
  }
}

/** A hopper on somebody's back keeps the next one further off. */
const gapsOf = ({ order }: Line, robots: ReadonlyMap<string, LineRobot>): number[] =>
  order.map((id) => (robots.get(id)?.hasHopper() ? HOPPER_SPACING : LINE_SPACING));

const berthAt = ({ berths, dock }: Line, nth: number): Berth =>
  berths[Math.min(nth, berths.length - 1)] ?? { x: dock.x, z: dock.z, faceAngle: (dock.rot * Math.PI) / 2 + Math.PI, linked: true, via: null, aside: [] };

/** The two places on the bar right before the shoulders of the first robot. */
function barHolds(dock: DockPose): Holds {
  const [right, left] = [-1, 1].map((side) => {
    const at = turned({ x: side * 0.36, z: -DOCK_BAR.out }, (dock.rot * Math.PI) / 2);
    return { x: dock.x + at.x, y: DOCK_BAR.y, z: dock.z + at.z };
  });
  return [right, left];
}
