/**
 * 💧 What pools take, and how a station's modules share the water (water.ts).
 */
import { afterEach, describe, expect, it } from 'vitest';
import { tryCloneRules } from './cloneCost';
import { playBeforeClonesCost } from './cloneTestKit';
import { cleanWater, iceToFill, shareWater, type WaterNews } from './water';

playBeforeClonesCost();
afterEach(() => tryCloneRules(false));

const module = (roomId: string, brought: number, ...pools: Array<[needs: number, at: number]>): { roomId: string; water: WaterNews } => (
  { roomId, water: { brought, pools: pools.map(([needs, at]) => ({ needs, at })) } });

it('a pool takes thirty ice and a hot tub four; a river has its water, and a sofa none', () => {
  expect((['lazy-pool', 'classic-pool', 'hot-tub', 'classic-hot-tub', 'beach-river', 'infinity-pool', 'sofa-front'] as const).map(iceToFill)).toEqual([30, 30, 4, 4, 0, 0, 0]);
  expect(iceToFill('constructor' as never)).toBe(0);
  expect(iceToFill('plant-rack')).toBe(1);
});

it('🧬 a clone vat takes five from the day on that a clone takes anything, and none before', () => {
  expect(iceToFill('clone-vat')).toBe(0);
  tryCloneRules(true);
  expect(iceToFill('clone-vat')).toBe(5);
  expect(iceToFill('quad-vat')).toBe(4); // (the water of a clone in each tank)
});

describe('the water of a module', () => {
  it('fills the pool that was put in first, and then the next', () => {
    const at = (brought: number) => shareWater([module('hub', brought, [30, 100], [4, 200])], 'hub');
    expect(at(0)).toEqual({ modules: 1, brought: 0, needs: 34, lacks: 34, left: 0, tanks: 0, room: 34, forClones: 0, own: 0, elsewhere: [], has: [0, 0], wants: [30, 34] });
    expect(at(12)).toMatchObject({ lacks: 22, left: 0, has: [12, 0], wants: [18, 22] });
    expect(at(32)).toMatchObject({ lacks: 2, left: 0, has: [30, 2], wants: [0, 2] });
    expect(at(40)).toMatchObject({ lacks: 0, left: 6, has: [30, 4] });
  });

  it('waits where there is no pool', () => {
    expect(shareWater([module('hub', 7)], 'hub')).toEqual({ modules: 1, brought: 7, needs: 0, lacks: 0, left: 7, tanks: 0, room: 0, forClones: 7, own: 7, elsewhere: [], has: [], wants: [] });
  });
});

describe('the water tanks', () => {
  /** With a pool that takes 30. */
  const spa = (brought: number, more: Partial<WaterNews> = {}) => ({ roomId: 'spa', water: { ...module('spa', brought, [30, 100]).water, ...more } });
  const side = { roomId: 'side', water: { brought: 0, pools: [], tanks: 20 } };

  it('take what no pool needs, and say how much ice can melt till all is full', () => {
    const at = (brought: number) => shareWater([spa(brought, { tanks: 80 })], 'spa');
    expect(at(0)).toMatchObject({ lacks: 30, left: 0, tanks: 80, room: 110 });
    expect(at(12)).toMatchObject({ has: [12], lacks: 18, left: 0, room: 98 });
    expect(at(75)).toMatchObject({ has: [30], lacks: 0, left: 45, room: 35 });
    expect(at(110)).toMatchObject({ left: 80, room: 0 });
    // One was taken off that was full: what was in it is there all the same.
    expect(at(130)).toMatchObject({ left: 100, tanks: 80, room: 0 });
  });

  it('are those of all the modules together', () => {
    for (const id of ['spa', 'side']) expect(shareWater([spa(75, { tanks: 80 }), side], id)).toMatchObject({ left: 45, tanks: 100, room: 55 });
  });

  it('give out in each module what went in there, as far as no pool needs it, and say where the rest of it can be had', () => {
    const [lab, gym] = [{ ...module('lab', 12), name: 'Lab' }, module('gym', 1)];
    const at = (of: ReadonlyArray<Parameters<typeof shareWater>[0][number]>, id: string) => {
      const { left, own, elsewhere } = shareWater(of, id);
      return [left, own, elsewhere];
    };
    expect(at([spa(40), lab, side], 'spa')).toEqual([22, 22, []]);
    expect(at([spa(40), lab, side], 'lab')).toEqual([22, 12, ['Module']]);
    expect(at([spa(40), lab, side, gym], 'side')).toEqual([23, 0, ['Module', 'Lab', 'Module']]);
    expect(at([spa(5), lab, side], 'lab')).toEqual([0, 0, []]);
    // Whichever of them it is taken out of, they are as they were when they part.
    expect(at([lab], 'lab')).toEqual([12, 12, []]);
  });

  it('have a module that owes some take it from what is there in all', () => {
    const lab = { roomId: 'lab', water: { brought: 0, owes: 25, pools: [] } };
    expect(shareWater([spa(50), lab], 'spa')).toMatchObject({ brought: 25, has: [25], wants: [5], lacks: 5, left: 0, room: 5 });
    expect(shareWater([spa(80), lab, side], 'spa')).toMatchObject({ brought: 55, has: [30], left: 25, tanks: 20, room: 0, own: 25, elsewhere: [] });
    expect(shareWater([spa(80), lab, side], 'lab')).toMatchObject({ left: 25, own: 0, elsewhere: ['Module'] });
  });

  it('that were emptied by two at once have the next ice made good first', () => {
    const twice = { roomId: 'spa', water: { brought: 0, owes: 7, tanks: 20, pools: [{ needs: 30, at: 1 }] } };
    expect(shareWater([twice], 'spa')).toEqual({ modules: 1, brought: 0, needs: 30, lacks: 37, left: 0, tanks: 20, room: 57, forClones: 0, own: 0, elsewhere: [], has: [0], wants: [37] });
    expect(shareWater([twice, module('lab', 7)], 'spa')).toMatchObject({ brought: 0, lacks: 30, room: 50, has: [0], wants: [30] });
    expect(shareWater([twice, module('lab', 8)], 'spa')).toMatchObject({ brought: 1, has: [1] });
  });
});

describe('the water of a station', () => {
  const lab = module('lab', 30);
  const spa = module('spa', 5, [30, 100], [4, 300]);

  it('is for the pools of all its modules, whichever it was brought to', () => {
    expect(shareWater([lab, spa], 'spa')).toEqual({ modules: 2, brought: 35, needs: 34, lacks: 0, left: 1, tanks: 0, room: 0, forClones: 35, own: 1, elsewhere: [], has: [30, 4], wants: [0, 0] });
    expect(shareWater([lab, spa], 'lab')).toEqual({ modules: 2, brought: 35, needs: 34, lacks: 0, left: 1, tanks: 0, room: 0, forClones: 35, own: 1, elsewhere: [], has: [], wants: [] });
  });

  it('goes to the oldest pool first, so that a new one takes nothing out of it, and it is the same seen from anywhere', () => {
    const gym = module('gym', 0, [30, 200]);
    const all = [lab, spa, gym];
    for (const order of [all, [...all].reverse()]) {
      expect(shareWater(order, 'spa').has).toEqual([30, 0]);
      expect(shareWater(order, 'gym')).toMatchObject({ has: [5], wants: [25] });
    }
  });

  it('goes to plants before any pool, wherever they stand, and however late they come', () => {
    const green = { roomId: 'green', water: { brought: 0, pools: [{ needs: 1, at: 500, first: true as const }, { needs: 1, at: 400, first: true as const }] } };
    expect(shareWater([lab, spa, green], 'green')).toMatchObject({ has: [1, 1], wants: [0, 0] });
    expect(shareWater([lab, spa, green], 'spa')).toMatchObject({ has: [30, 3], lacks: 1 });
    // The older rack first.
    expect(shareWater([module('lab', 1), spa, green], 'green').wants).toEqual([0, 0]);
    expect(shareWater([{ ...green, water: { ...green.water, brought: 1 } }], 'green')).toMatchObject({ has: [0, 1], wants: [1, 0] });
  });

  it('🧬 goes to clone vats after the plants and before any pool, and clones may use all that no plant holds', () => {
    const vats = { roomId: 'vats', water: { brought: 0, pools: [{ needs: 5, at: 900, vat: true as const }, { needs: 5, at: 800, vat: true as const }, { needs: 1, at: 999, first: true as const }] } };
    expect(shareWater([lab, spa, vats], 'vats')).toMatchObject({ has: [5, 5, 1], forClones: 34 });
    expect(shareWater([lab, spa, vats], 'spa')).toMatchObject({ has: [24, 0], forClones: 34 });
    // The older vat first, and none of what the plants hold.
    expect(shareWater([module('lab', 7), vats], 'vats')).toMatchObject({ has: [1, 5, 1], wants: [4, 0, 0], forClones: 6 });
    expect(shareWater([module('lab', 1), vats], 'vats').forClones).toBe(0);
    expect(shareWater([vats], 'vats').forClones).toBe(0);
    // Nor what two took out at once.
    expect(shareWater([module('lab', 9), { roomId: 'b', water: { brought: 0, owes: 3, pools: [] } }], 'lab').forClones).toBe(6);
  });

  it('two put in at the same moment are told apart alike in every game', () => {
    const [a, b] = [module('a', 10, [30, 100]), module('b', 0, [30, 100])];
    for (const order of [[a, b], [b, a]]) expect([shareWater(order, 'a').has, shareWater(order, 'b').has]).toEqual([[10], [0]]);
  });
});

it('takes no word that makes no sense', () => {
  const good = { brought: 3, pools: [{ needs: 30, at: 5 }] };
  expect(cleanWater({ ...good, more: 1 })).toEqual(good);
  for (const bad of [null, 3, {}, { brought: -1, pools: [] }, { brought: 1.5, pools: [] }, { brought: 3 }, { brought: 1e9, pools: [] }]) expect(cleanWater(bad)).toBeUndefined();
  expect(cleanWater({ brought: 3, pools: [null, { needs: 'x', at: 1 }, { needs: 4, at: -1 }, good.pools[0]] })).toEqual(good);
  const rack = { needs: 1, at: 5, first: true };
  expect(cleanWater({ brought: 0, pools: [rack, { ...rack, first: 'yes' }] })!.pools).toEqual([rack, { needs: 1, at: 5 }]);
  const vat = { needs: 5, at: 5, vat: true };
  expect(cleanWater({ brought: 0, pools: [vat, { ...vat, vat: 1 }] })!.pools).toEqual([vat, { needs: 5, at: 5 }]);
  expect(cleanWater({ brought: 0, pools: Array(900).fill(good.pools[0]) })!.pools).toHaveLength(500);
  expect(cleanWater({ ...good, owes: 4, tanks: 80 })).toEqual({ ...good, owes: 4, tanks: 80 });
  for (const no of [0, -1, 1.5, '4', null, 1e9, NaN]) expect(cleanWater({ ...good, owes: no, tanks: no })).toStrictEqual(good);
  // (All that ever was, so there may be more of it than a module ever has.)
  expect(cleanWater({ ...good, lent: { lab: 4e6, hub: -1, den: '3', ['x'.repeat(200)]: 5 } })).toStrictEqual({ ...good, lent: { lab: 4e6 } });
  for (const no of [null, 4, 'lab']) expect(cleanWater({ ...good, lent: no })).toStrictEqual(good);
  // (Of a list without an end, no more than there can be modules is read at all.)
  let read = 0;
  const long = Object.defineProperties({}, Object.fromEntries(Array.from({ length: 5000 }, (_, i) => [`m${i}`, { enumerable: true, get: () => { read++; return i % 2; } }])));
  expect(Object.keys(cleanWater({ ...good, lent: long })!.lent!)).toHaveLength(32);
  expect(read).toBe(64);
});
