/**
 * ↔️ A room whose module is made longer or shorter: what goes with the end
 * cap, where everything in the room comes to, and what is in the way.
 */
import { describe, expect, it } from 'vitest';
import type { DoorLayoutRecord, DoorWall } from './doorLayoutDoc';
import { moduleHalves } from './doorMatch';
import { TILE_SIZE, type RoomDims } from './floorPlanDoc';
import type { FurnitureKind, Rot } from './furniture';
import type { FurnitureRecord } from './furnitureDoc';
import type { HullTank } from './hullTank';
import { inTheWay, newMiddle, withLength, type RoomLayout } from './moduleLength';
import { endWallsOf, lengthOf, lengthened } from './moduleSize';
import type { WindowLayoutRecord } from './windowLayoutDoc';

const piece = (kind: FurnitureKind, x: number, z: number, rot: Rot = 0): FurnitureRecord => ({ kind, x, z, rot, movable: true });
const door = (id: string, wall: DoorWall, lateral = 0): DoorLayoutRecord => ({ id, wall, lateral, size: 'large', placed: true });
const pane = (id: string, along: number): WindowLayoutRecord => ({ id, surface: 'wall-pos', along, across: 2, w: 3, h: 1.8, r: 0.4 });

const room = (dims: RoomDims, over: {
  furniture?: Record<string, FurnitureRecord>; doors?: DoorLayoutRecord[]; windows?: WindowLayoutRecord[];
} & Pick<Partial<RoomLayout>, 'outside' | 'cupolas' | 'robots'> = {}): RoomLayout => ({
  dims,
  furniture: new Map(Object.entries(over.furniture ?? {})),
  doors: new Map((over.doors ?? []).map((d) => [d.id, d])),
  windows: new Map((over.windows ?? []).map((w) => [w.id, w])),
  outside: over.outside ?? [],
  cupolas: over.cupolas ?? [],
  robots: over.robots ?? new Map(),
});

const nameOf = (id: string) => `DOOR ${id}`;
const SQUARE = { cols: 2, rows: 2 };
const LONG = { cols: 2, rows: 3 };
const LONGER = { cols: 2, rows: 4 };

describe('where everything comes to', () => {
  const full = room(SQUARE, {
    furniture: {
      stool: piece('charging-dock', 1.5, 0.5),
      shelf: piece('lamp-table', 3.5, 5.5), // against the end
      near: piece('lamp-table', 3.5, 4.5), // one tile off it
      poster: piece('birthday-banner', 2, 5), // no footprint, a metre off the wall
      tree: piece('cherry-tree', 2, 4.5),
      board: piece('corkboard', 1, 5.97, 2), // on the end wall
      other: piece('corkboard', 1, -5.97, 0), // on the far one
      side: piece('corkboard', 5.97, 4, 3), // on a long wall, near the end
      engine: piece('engine-block', 3, 6.5, 0), // on the hull, at the end
      tank: piece('fuel-tank', 6.5, 4, 1), // …and on its side
    },
    doors: [door('a', 'y+', 2), door('b', 'y-'), door('c', 'x+', -3)],
    windows: [pane('w1', 2)],
    outside: [{ side: 'ridge', across: 6, long: 10, along: 1 }],
    robots: new Map([
      ['stool', { routine: 'custom', script: [{ kind: 'goto', x: 1, z: 5 }, { kind: 'say', text: 'hi' }] }],
      ['idle', { routine: 'idle' }],
    ]),
  });

  it('leaves what stays where it is, seen from the far end, and takes the rest out with the end cap', () => {
    const { room: next, shift, withCap } = withLength(full, 'y+', LONG);
    expect(shift).toEqual({ x: 0, z: -3 });
    expect([...withCap].sort()).toEqual(['board', 'engine', 'poster', 'shelf']);
    const at = (id: string) => { const f = next.furniture.get(id)!; return [f.x, f.z]; };
    expect(at('stool')).toEqual([1.5, -2.5]);
    expect(at('near')).toEqual([3.5, 1.5]);
    expect(at('tree')).toEqual([2, 1.5]);
    expect(at('other')).toEqual([1, -8.97]);
    expect(at('side')).toEqual([5.97, 1]);
    expect(at('tank')).toEqual([6.5, 1]);
    // The end wall stood at 6 and stands at 9.
    expect(at('shelf')).toEqual([3.5, 8.5]);
    expect(at('board')).toEqual([1, 8.97]);
    expect(at('engine')).toEqual([3, 9.5]);
    expect(at('poster')).toEqual([2, 8]);
  });

  it('moves doors, windows and the tanks outside along the long walls, and no door on the ends', () => {
    const { room: next } = withLength(full, 'y+', LONG);
    expect([...next.doors.values()].map((d) => [d.id, d.wall, d.lateral])).toEqual([['a', 'y+', 2], ['b', 'y-', 0], ['c', 'x+', -6]]);
    expect(next.windows.get('w1')!.along).toBe(-1);
    expect(next.outside).toEqual([{ side: 'ridge', across: 6, long: 10, along: -2 }]);
  });

  it("moves the places a robot's script walks to, and keeps them on the floor", () => {
    const { room: next } = withLength(full, 'y+', LONG);
    expect(next.robots.get('stool')!.script).toEqual([{ kind: 'goto', x: 1, z: 2 }, { kind: 'say', text: 'hi' }]);
    expect(next.robots.get('idle')).toEqual({ routine: 'idle' });
    const back = withLength({ ...next, dims: LONGER, robots: new Map([['d', { routine: 'custom', script: [{ kind: 'goto', x: 1, z: 11 }] }]]) }, 'y+', LONG);
    // 11 is 14 now, and the floor ends at 8.5.
    expect(back.room.robots.get('d')!.script).toEqual([{ kind: 'goto', x: 1, z: 8.5 }]);
  });

  it('is undone by the way back', () => {
    const out = withLength(full, 'y+', LONGER).room;
    const back = withLength(out, 'y+', SQUARE).room;
    expect(back).toEqual(full);
  });

  it('keeps every distance to the far end, or to the end cap, at every end and size', () => {
    for (const dims of [SQUARE, { cols: 1, rows: 3 }, { cols: 4, rows: 2 }, { cols: 5, rows: 1 }]) {
      for (const end of endWallsOf(dims)) {
        for (const rings of [-2, -1, 1, 2, 3]) {
          const to = lengthened(dims, rings);
          if (!to) continue;
          const [axis, out] = [end[0] === 'x' ? 'x' : 'z', end[1] === '+' ? 1 : -1] as const;
          const half = (d: RoomDims) => (lengthOf(d) * TILE_SIZE) / 2;
          const spot = (v: number, w: number) => (axis === 'x' ? { x: v, z: w } : { x: w, z: v });
          const place = (v: number) => { const { x, z } = spot(v, 0.5); return piece('lamp-table', x, z); };
          const before = room(dims, { furniture: { cap: place(out * (half(dims) - 0.5)), far: place(-out * (half(dims) - 0.5)) } });
          const { room: after, withCap } = withLength(before, end, to);
          expect([...withCap]).toEqual(['cap']);
          expect(after.furniture.get('cap')![axis]).toBe(out * (half(to) - 0.5));
          expect(after.furniture.get('far')![axis]).toBe(-out * (half(to) - 0.5));
          // The module's middle, from where it was: half of what it grew.
          expect(newMiddle(dims, end, to)[axis]).toBe(out * rings * 3 || 0);
          expect(moduleHalves(to)).toEqual({ halfX: to.cols * 3, halfZ: to.rows * 3 });
        }
      }
    }
  });

  it('has a piece left past the end inside again when it grows there', () => {
    const { room: next, withCap } = withLength(room(SQUARE, { furniture: { left: piece('lamp-table', 3.5, 7.5) } }), 'y+', LONG);
    expect(withCap.size).toBe(0);
    expect(next.furniture.get('left')).toMatchObject({ x: 3.5, z: 4.5 });
  });

  it('a pool stays in its floor, however near the end', () => {
    const { withCap } = withLength(room(LONG, { furniture: { pool: piece('lazy-pool', 0, 6) } }), 'y+', LONGER);
    expect(withCap.size).toBe(0);
  });
});

describe('🏬 crates in a rack', () => {
  // (They stand where the racks have them: a bay is half a metre to either side.)
  const crate = (rack: string, no: number, x: number, z: number, rot: Rot = 0): FurnitureRecord => ({ ...piece('cargo-crate', x, z, rot), bay: `${rack}:${no}` });
  const furniture = {
    cap: piece('cargo-rack', 3, 5.5), 'on-cap': crate('cap', 0, 3.5, 5.5), upper: crate('cap', 2, 3.5, 5.5),
    // One end of this is at the wall, and one that stands across it is a metre off.
    across: piece('cargo-rack', -4.5, 5, 1), wall: crate('across', 1, -4.5, 5.5, 1), in: crate('across', 0, -4.5, 4.5, 1),
    off: piece('cargo-rack', 0.5, 4, 1), near: crate('off', 1, 0.5, 4.5, 1),
  };

  it('go where that goes, and stay in it', () => {
    const { room: next, withCap } = withLength(room(SQUARE, { furniture }), 'y+', LONG);
    expect([...withCap].sort()).toEqual(['across', 'cap', 'in', 'on-cap', 'upper', 'wall']);
    const was = new Map(Object.entries(furniture));
    for (const [id, { bay, z }] of next.furniture) expect([id, bay, z - was.get(id)!.z]).toEqual([id, was.get(id)!.bay, withCap.has(id) ? 3 : -3]);
  });

  it('are in the way with that, and not each by itself', () => {
    const longer = room(LONG, { furniture: { rack: piece('cargo-rack', 0, 3.5), a: crate('rack', 0, 0.5, 3.5), b: crate('rack', 3, -0.5, 3.5) } });
    expect(inTheWay(longer, 'y+', SQUARE, nameOf)).toBe('rack is in the part that would go: move it first');
    // A crate with a place that is out of reach comes along with its rack, too.
    expect(inTheWay(room(LONG, { furniture: { rack: piece('cargo-rack', 0, 2.5), a: crate('rack', 0, 0.5, 2.5) } }), 'y+', SQUARE, nameOf)).toBeNull();
    // One that says so of a rack which is not there is a crate on the floor.
    const { bay: _, ...onFloor } = crate('gone', 0, 0.5, 3.5);
    expect(inTheWay(room(LONG, { furniture: { a: onFloor } }), 'y+', SQUARE, nameOf)).toContain('a is in the part');
  });

  it('🗄️ go along as machines do in theirs, whose front has to stay open', () => {
    const ask = (furniture: Record<string, FurnitureRecord>) => inTheWay(room(LONG, { furniture }), 'y+', SQUARE, nameOf);
    const cell: FurnitureRecord = { ...piece('fuel-cell', 0, 8.5), bay: 'rack:0' };
    const rack = (rot: Rot): FurnitureRecord => piece('machine-rack', 0, 8.5, rot);
    expect([...withLength(room(SQUARE, { furniture: { rack: piece('machine-rack', 0, 5.5), cell: { ...cell, z: 5.5 } } }), 'y+', LONG).withCap].sort()).toEqual(['cell', 'rack']);
    const near = piece('lamp-table', 0, 1);
    expect([ask({ rack: rack(0), cell }), ask({ rack: rack(0), cell, near })]).toEqual([null, 'nobody could get to rack any more: move it first']);
  });

  it('can still be got to from one side of it', () => {
    /** 6 m come out before the end wall at 9, and it stands at 6 then. */
    const ask = (furniture: Record<string, FurnitureRecord>, over: Parameters<typeof room>[1] = {}, end: DoorWall = 'y+') => inTheWay(room(LONG, { furniture, ...over }), end, SQUARE, nameOf);
    const rack = piece('cargo-rack', 0, 8.5);
    const no = 'nobody could get to rack any more: move it first';
    // What stays comes nearer to the only side of it that is open.
    const near = (z: number) => ask({ rack, a: crate('rack', 0, 0.5, 8.5), lamp: piece('lamp-table', 0, z) });
    expect([near(0), near(0.5), near(1), near(1.5)]).toEqual([null, null, no, no]);
    expect(near(2)).toBe('lamp stands where rack would come to: move it first');
    // (A fox stands in the middle of it: beside that there is room.)
    expect([ask({ rack, left: piece('cargo-rack', -1, 1, 1) }), ask({ rack, left: piece('cargo-rack', -0.5, 1, 1) })]).toEqual([null, no]);
    // One that stays has its side to the end shut by what comes along with that, and the other one, too.
    const stays = piece('cargo-rack', 0, 1.5);
    const row = piece('lamp-table', 0, 8.5);
    expect([ask({ rack: stays, row }), ask({ rack: stays, row, lamp: piece('lamp-table', 0, 0) })]).toEqual([null, no]);
    // Or it has a wall there: it goes by how it is turned.
    expect([ask({ rack: piece('cargo-rack', 4.5, 1.5, 1), lamp: piece('lamp-table', 3, 8.5) }), ask({ rack: piece('cargo-rack', 4.5, 1.5, 1), lamp: piece('lamp-table', 3, 1.5) })]).toEqual([null, null]);
    expect(ask({ rack: piece('cargo-rack', 5.5, 1.5, 1), lamp: piece('lamp-table', 4, 8.5), next: piece('lamp-table', 4, 0) })).toBeNull();
    expect(ask({ rack: piece('cargo-rack', 5.5, 2, 1), lamp: piece('lamp-table', 4, 8.5) })).toBe(no);
    // …or the glass of a cupola, which is nearer to it then.
    const corner = { rack: piece('cargo-rack', 4.5, 1), lamp: piece('lamp-table', 4.5, -0.5) };
    expect([ask(corner), ask(corner, { cupolas: ['y+'] })]).toEqual([null, no]);
    // One that nobody can get to already is not what keeps the module from it.
    expect(ask({ rack: piece('cargo-rack', 0, 0), before: piece('lamp-table', 0, -1.5), behind: piece('lamp-table', 0, 1.5) })).toBeNull();
    // 🎉 A banner is seen from further off as well, and hangs over what stands there, but from somewhere it has to be.
    const hangs = piece('banner', 0, 8.97, 2);
    const row2 = (...z: number[]) => Object.fromEntries(z.flatMap((at) => [-1, 0, 1].map((x) => [`t${x}${at}`, piece('lamp-table', x, at)])));
    expect([ask({ hangs }), ask({ hangs, ...row2(2) }), ask({ hangs, ...row2(-1.5, -0.5, 0.5, 1.5, 2.5) })]).toEqual([null, null, 'nobody could get to hangs any more: move it first']);
    // Nothing but these asks for that.
    expect(ask({ sofa: piece('sofa-back', 0, 8.5), lamp: piece('lamp-table', 0, 1.5) })).toBeNull();
  });
});

describe('what is in the way', () => {
  const ask = (r: RoomLayout, end: DoorWall, to: RoomDims) => inTheWay(r, end, to, nameOf);

  it('nothing in an empty room, longer or shorter', () => {
    expect(ask(room(LONG), 'y+', LONGER)).toBeNull();
    expect(ask(room(LONG), 'y-', SQUARE)).toBeNull();
  });

  it('water cut to the room, either way', () => {
    const sea = room(LONG, { furniture: { sea: piece('beach-sea', 0, 0) } });
    expect(ask(sea, 'y+', LONGER)).toBe('sea is cut to the size of this room: take it out first');
    expect(ask(sea, 'y+', SQUARE)).toContain('take it out first');
  });

  it('what stands, hangs or opens in the part that goes', () => {
    // LONG runs from -9 to 9; the last ring at y+ is what is past 3.
    const only = (over: Parameters<typeof room>[1]) => ask(room(LONG, over), 'y+', SQUARE);
    expect(only({ furniture: { table: piece('lamp-table', 0.5, 2.5) } })).toBeNull();
    expect(only({ furniture: { table: piece('lamp-table', 0.5, 3.5) } })).toBe('table is in the part that would go: move it first');
    // A rug keeps its middle a metre off the walls.
    expect(only({ furniture: { rug: piece('rug-back', 0, 2) } })).toBeNull();
    expect(only({ furniture: { rug: piece('rug-back', 0, 2.5) } })).toContain('rug is in the part');
    expect(only({ furniture: { board: piece('corkboard', 5.97, 4, 3) } })).toContain('board is in the part');
    expect(only({ furniture: { tank: piece('fuel-tank', 6.5, 2.5, 1) } })).toContain('tank is in the part');
    expect(only({ furniture: { tank: piece('fuel-tank', 6.5, 1, 1) } })).toBeNull();
    // A door keeps two metres to the corner, a window stays on its strip.
    expect(only({ doors: [door('c', 'x-', 1)] })).toBeNull();
    expect(only({ doors: [door('c', 'x-', 2)] })).toBe('DOOR c is in the part that would go: move it first');
    expect(only({ windows: [pane('w', 1)] })).toBeNull();
    expect(only({ windows: [pane('w', 2)] })).toBe('a window is in the part that would go: move it first');
    expect(only({
      furniture: { rug: piece('rug-back', 0, 5), table: piece('lamp-table', 0.5, 5.5) }, doors: [door('c', 'x-', 7)], windows: [pane('w', 5), pane('v', -5)],
    })).toBe('DOOR c, a window and 2 more are in the part that would go: move them first');
    // The other end keeps its things.
    expect(ask(room(LONG, { furniture: { table: piece('lamp-table', 0.5, 5.5) } }), 'y-', SQUARE)).toBeNull();
  });

  it("the end's cupola takes its glass along", () => {
    const glass = (over: Parameters<typeof room>[1]) => ask(room(LONG, { cupolas: ['y+'], ...over }), 'y+', SQUARE);
    expect(glass({})).toBeNull();
    // Its corners are cut off over the last two metres.
    expect(glass({ furniture: { table: piece('lamp-table', 5.5, 2.5) } })).toContain('table is in the part');
    expect(glass({ furniture: { table: piece('lamp-table', 0.5, 2.5) } })).toBeNull();
    expect(glass({ doors: [door('c', 'x-', 0)] })).toContain('DOOR c is in the part');
    expect(glass({ doors: [door('c', 'x-', -1)] })).toBeNull();
    expect(glass({ windows: [pane('w', 0)] })).toContain('a window is in the part');
    // One at the far end is as far away as ever.
    expect(ask(room(LONG, { cupolas: ['y-'], windows: [pane('w', -5)] }), 'y+', SQUARE)).toBeNull();
  });

  it('a fuel tank outside that reaches into it', () => {
    const tank = (long: number, along: number, side: HullTank['side'] = 'ridge') => ({ side, across: 3, long, along });
    const only = (outside: HullTank[], over: Parameters<typeof room>[1] = {}) => ask(room(LONG, { outside, ...over }), 'y+', SQUARE);
    expect(only([tank(12, -3)])).toBeNull();
    expect(only([tank(12, -2.5)])).toBe('a fuel tank outside reaches into the part that would go: take it off first');
    expect(only([tank(18, 0), tank(12, -3, 'floor'), tank(6, 6, 'roof-neg')], { furniture: { table: piece('lamp-table', 0.5, 3.5) } }))
      .toBe('2 fuel tanks outside reach into the part that would go: take them off first');
    // The cap brings its cupola's taper along, which takes no tank.
    expect(only([tank(12, -3)], { cupolas: ['y+'] })).toContain('a fuel tank outside');
    expect(only([tank(8, -5)], { cupolas: ['y+'] })).toBeNull();
    // The other end can go, and any length may be added.
    expect(ask(room(LONG, { outside: [tank(12, 3)] }), 'y-', SQUARE)).toBeNull();
    expect(ask(room(LONG, { outside: [tank(18, 0)] }), 'y+', LONGER)).toBeNull();
  });

  it('what stays and what comes along with the end cap', () => {
    const cap = (stays: FurnitureRecord, comes: FurnitureRecord, doors: DoorLayoutRecord[] = []) =>
      ask(room(LONG, { furniture: { stays, comes }, doors }), 'y+', SQUARE);
    // A shelf along the end, and a table just short of where the end comes to.
    expect(cap(piece('lamp-table', 0.5, 2.5), piece('lamp-table', 0.5, 8.5))).toBe('stays stands where comes would come to: move it first');
    expect(cap(piece('lamp-table', 1.5, 2.5), piece('lamp-table', 0.5, 8.5))).toBeNull();
    // A board on the end wall is read from in front of it.
    expect(cap(piece('lamp-table', 0.5, 2.5), piece('corkboard', 0.5, 8.97, 2))).toContain('stays stands where comes would come to');
    expect(cap(piece('lamp-table', 4.5, 2.5), piece('corkboard', 0.5, 8.97, 2))).toBeNull();
    // A door on a long wall, and one on the end.
    expect(cap(piece('lamp-table', -4.5, -4.5), piece('sofa-back', 5.5, 7.5, 1), [door('c', 'x+', 1)])).toBe('comes would be in the way of DOOR c: move it first');
    expect(cap(piece('lamp-table', -4.5, -4.5), piece('lamp-table', 5.5, 8.5), [door('c', 'x+', 1)])).toBeNull();
    expect(cap(piece('lamp-table', 0.5, 2.5), piece('lamp-table', 4.5, 8.5), [door('a', 'y+', 0)])).toBe('stays would be in the way of DOOR a: move it first');
    expect(cap(piece('lamp-table', 3.5, 2.5), piece('lamp-table', 4.5, 8.5), [door('a', 'y+', 0)])).toBeNull();
    // What was in a door's way before the cap came off is not its doing.
    expect(ask(room(LONG, { furniture: { near: piece('lamp-table', 5.5, 0.5) }, doors: [door('c', 'x+', 0)] }), 'y+', SQUARE)).toBeNull();
  });

  it('nothing of that when the module grows', () => {
    const full = room(SQUARE, {
      furniture: { stays: piece('lamp-table', 0.5, 4.5), comes: piece('lamp-table', 0.5, 5.5), rug: piece('rug-back', 0, 4), board: piece('corkboard', 5.97, 4, 3) },
      doors: [door('a', 'y+', 2), door('c', 'x+', 4)],
      windows: [pane('w', 4)],
    });
    for (const end of ['y+', 'y-'] as const) expect(ask(full, end, LONGER)).toBeNull();
  });
});
