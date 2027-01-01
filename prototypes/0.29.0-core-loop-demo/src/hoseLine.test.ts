/** 🪢 Where hoses go on the hulls of modules, how far they reach, and what is made of the words that others wrote of them (hoseLine.ts). */
import { describe, expect, it } from 'vitest';
import {
  CARRIES, FORGET_MS, HOSE_REACH, PORTS, STUB, asHoseRecord, asHoseWord, bareDoor, cleanHoses, doorHoseId, endOn, hangingOf, heldBack, hoseCurve, hoseNews, isBare, isForgotten, isLater, kindsOf, laterHoses, nextCarried, placed, portsOf,
  pumped, reaches, tipOf, type HoseOn, type HoseRecord, type HoseWord, type V3,
} from './hoseLine';
import { farFrom, hullBody } from './hullFitting';
import { computeOctagonProfile } from './hullSection';

const SMALL = { halfX: 3, halfZ: 3 };
const LONG = { halfX: 6, halfZ: 3 };
const hose = (id: string, at: number, more: Partial<HoseOn> = {}): HoseOn => ({ id, at, ends: [{ room: 'a', port: 0 }, { room: 'b', port: 1 }], carries: 'fuel', to: null, ...more });
const by = { key: 'ann-key', name: 'Ann' };

describe('the ports of a module', () => {
  it('are where the walls meet the roof, two near either end, and look outward', () => {
    for (const half of [SMALL, LONG, { halfX: 3, halfZ: 12 }]) {
      const ports = portsOf(half);
      expect(ports).toHaveLength(PORTS);
      const hull = hullBody(computeOctagonProfile(half));
      for (const port of ports) {
        expect(port.at.y).toBe(4);
        expect(Math.hypot(port.out.x, port.out.y, port.out.z)).toBeCloseTo(1);
        expect(farFrom(hull, port.at)).toBeLessThan(0.01);
        expect(farFrom(hull, tipOf(port))).toBeCloseTo(STUB, 1);
      }
      expect(new Set(ports.map(({ at }) => `${at.x} ${at.z}`)).size).toBe(PORTS);
    }
    expect(portsOf(LONG).map(({ at }) => [at.x, at.z])).toEqual([[-5.3, -3], [-5.3, 3], [5.3, -3], [5.3, 3]]);
  });
  it('leave the glass of a cupola alone', () => {
    const [whole, domed] = [portsOf(LONG), portsOf(LONG, ['x+'])];
    expect(domed[0]).toEqual(whole[0]);
    expect(domed[2].at.x).toBeLessThan(whole[2].at.x - 0.5);
  });
  it('are turned with a module that stands elsewhere', () => {
    const [port] = portsOf(SMALL);
    const there = placed(port, { x: 10, z: -4, rotY: Math.PI / 2 });
    expect([there.at.x, there.at.y, there.at.z].map((n) => Math.round(n * 100) / 100)).toEqual([10 - 2.3, 4, -4 + 3]);
    expect(there.out.z).toBeCloseTo(-port.out.x);
  });
});

describe('a hose', () => {
  const [near, far] = [placed(portsOf(SMALL)[1], { x: 0, z: 0, rotY: 0 }), (x: number) => placed(portsOf(SMALL)[0], { x, z: 0, rotY: 0 })];
  it('reaches from port to port, as far as it is long', () => {
    expect([reaches(near, far(12)), reaches(near, far(6 + HOSE_REACH)), reaches(near, far(6 + HOSE_REACH + 1))]).toEqual([true, true, false]);
  });
  it('holds back whoever has the end of it, and lets them go anywhere else', () => {
    const walk: { at: V3; v: V3 } = { at: { x: 25, y: 0, z: 0 }, v: { x: 2, y: 1, z: 0 } };
    expect([heldBack(walk, { x: 0, y: 0, z: 0 }), walk]).toEqual([true, { at: { x: 20, y: 0, z: 0 }, v: { x: 0, y: 1, z: 0 } }]);
    walk.v = { x: -2, y: 0, z: 0 };
    walk.at.x = 20.5;
    expect([heldBack(walk, { x: 0, y: 0, z: 0 }), walk.v.x, heldBack(walk, { x: 1, y: 0, z: 0 })]).toEqual([true, -2, false]);
  });
  it('lies clear of the hulls, also from the far side of the one to the far side of the other', () => {
    const poses = [{ x: 0, z: 0, rotY: 0 }, { x: 8, z: 0, rotY: 0 }];
    const hulls = poses.map((pose) => hullBody(computeOctagonProfile(SMALL), pose));
    const off = (p: V3): number => Math.min(...hulls.map((hull) => farFrom(hull, p)));
    for (const a of [0, 1, 2, 3]) {
      for (const b of [0, 1, 2, 3]) {
        const [from, to] = [placed(portsOf(SMALL)[a], poses[0]), placed(portsOf(SMALL)[b], poses[1])];
        const line = hoseCurve(from, to, off);
        expect([line[0], line.at(-1)]).toEqual([tipOf(from), tipOf(to)]);
        expect(Math.min(...line.map(off)), `${a} to ${b}`).toBeGreaterThan(0.02);
      }
    }
  });
  it('carries fuel, water and CO₂, or only one of them', () => {
    expect(CARRIES.map(({ kind }) => nextCarried(kind))).toEqual(['fuel', 'water', 'carbondioxide', 'all']);
    expect([kindsOf('all'), kindsOf('water')]).toEqual([['fuel', 'water', 'carbondioxide'], ['water']]);
  });
  it('sends all of that to a docked ship, and to a module that is joined for good only fuel, if it is for nothing else', () => {
    expect([pumped('all', false), pumped('water', false), pumped('all', true), pumped('water', true), pumped('fuel', true)]).toEqual([['fuel', 'water', 'carbondioxide'], ['water'], [], [], ['fuel']]);
  });
});

describe('the one along a tube', () => {
  const bare = bareDoor('a', 'b', 7);
  it('has one name, whichever of the two modules comes first', () => {
    expect(doorHoseId('a', 'b')).toBe(doorHoseId('b', 'a'));
    expect(new Set(['a', 'b', 'c', 'ab', ''].flatMap((one) => ['x', 'y', 'bc'].map((other) => doorHoseId(one, other)))).size).toBe(15);
    expect([asHoseWord(bare), isBare(bare), isBare({ id: 'hose-1', at: 1, off: true })]).toEqual([bare, true, false]);
  });
  it('is never forgotten to be missing, and comes before all that was taken off', () => {
    expect([isForgotten(bare, 7 + 2 * FORGET_MS), isForgotten({ id: 'hose-1', at: 7, off: true }, 8 + FORGET_MS)]).toEqual([false, true]);
    const off = Array.from({ length: 40 }, (_, i) => ({ id: `hose-${i}`, at: 100 + i, off: true as const }));
    expect(hoseNews([...off, bare])[0]).toEqual(bare);
    // (But for those of tubes that went to others before: there may be any number of them.)
    const before = Array.from({ length: 40 }, (_, i) => bareDoor('a', `was-${i}`, 100 + i));
    expect(hoseNews([...before, { ...hose('hose-1', 5), by: { key: 'ann', name: 'Ann' } } as HoseRecord, bare], new Set([bare.id])).slice(0, 2)).toEqual([bare, hose('hose-1', 5)]);
  });
});

describe('what others wrote of one', () => {
  it('is read where it makes sense', () => {
    const is = hose('hose-1', 5, { to: 1 });
    expect([asHoseWord(is), asHoseWord({ ...is, to: 7 }), asHoseWord({ id: 'hose-1', at: 9, off: true, more: 1 })]).toEqual([is, { ...is, to: null }, { id: 'hose-1', at: 9, off: true }]);
    for (const bad of [null, 'x', { ...is, id: '' }, { ...is, id: '<b>' }, { ...is, at: NaN }, { ...is, carries: 'tea' }, { ...is, ends: [is.ends[0]] }, { ...is, ends: [is.ends[0], { room: 'a', port: 2 }] }, { ...is, ends: [is.ends[0], { room: 'b', port: 4 }] }]) expect(asHoseWord(bad)).toBeNull();
    expect([asHoseRecord(is), asHoseRecord({ ...is, by })]).toEqual([null, { ...is, by }]);
    expect(cleanHoses([is, 3, { ...is, id: 'hose-2' }])).toHaveLength(2);
    expect(cleanHoses('x')).toEqual([]);
  });
  it('stands as it was said last, by whoever: so one that was taken off stays off', () => {
    const [a, b] = [hose('hose-1', 5), hose('hose-1', 7, { to: 0 })];
    const off: HoseWord = { id: 'hose-1', at: 8, off: true };
    expect([hangingOf([a], [b]), hangingOf([b], [a]), hangingOf<HoseWord>([a, b], [off])]).toEqual([[b], [b], []]);
    const [c, d] = [hose('hose-1', 5, { to: 0 }), hose('hose-1', 5, { to: 1 })];
    expect([isLater(a, undefined), isLater(a, a), isLater(c, d) !== isLater(d, c)]).toEqual([true, false, true]);
  });
  it('is of one hose for each port: the one that was fitted first', () => {
    const second = hose('hose-2', 9, { ends: [{ room: 'c', port: 0 }, { room: 'b', port: 1 }] });
    expect([hangingOf([second], [hose('hose-1', 5)]).map(({ id }) => id), hangingOf([second]).map(({ id }) => id)]).toEqual([['hose-1'], ['hose-2']]);
    expect([endOn(second, 'b'), endOn(second, 'c'), endOn(second, 'x')]).toEqual([1, 0, null]);
  });
  it('is the later of each, whichever of two copies of a module has that, and no hose comes back that was forgotten', () => {
    const [open, shut, off] = [hose('hose-1', 5, { to: 1 }), hose('hose-1', 6), { id: 'hose-1', at: 7, off: true } as const];
    const copies = (newer: HoseWord[] | undefined, older: HoseWord[] | undefined): HoseWord[] | undefined => laterHoses(newer, 100, older);
    expect([copies([open], [shut]), copies([shut], [open]), copies([shut], [off]), copies([off], [open])]).toEqual([[shut], [shut], [off], [off]]);
    // Of one that the newer copy has nothing of: fitted since, or gone for good.
    expect([copies([], [shut]), copies([open], [hose('hose-2', 101)])]).toEqual([[], [hose('hose-2', 101), open]]);
    // However often a list has the same one.
    expect([copies([off, open], [shut]), copies([open], [off, shut])]).toEqual([[off, open], [off]]);
    // And where there is no room for all, what came last in the newer one goes: words of tubes that are no more.
    const gone = Array.from({ length: 31 }, (_, i) => bareDoor('a', `was-${i}`, 10 + i));
    expect(copies([open, ...gone], [hose('hose-2', 101)])).toEqual([hose('hose-2', 101), open, ...gone.slice(0, 30)]);
    expect([copies(undefined, [shut]), copies([shut], undefined), copies(undefined, undefined)]).toEqual([[shut], [shut], undefined]);
  });
  it('goes on to the station without whose it is, those first that are on', () => {
    const all: HoseRecord[] = [{ id: 'hose-0', at: 99, off: true }, { ...hose('hose-1', 5), by }];
    expect(hoseNews(all)).toEqual([hose('hose-1', 5), all[0]]);
  });
});
