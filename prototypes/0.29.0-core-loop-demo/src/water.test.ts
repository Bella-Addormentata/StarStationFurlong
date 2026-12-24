/**
 * 💧 What pools take, and how a station's modules share the water (water.ts).
 */
import { describe, expect, it } from 'vitest';
import { cleanWater, iceToFill, shareWater, type WaterNews } from './water';

const module = (roomId: string, brought: number, ...pools: Array<[needs: number, at: number]>): { roomId: string; water: WaterNews } => (
  { roomId, water: { brought, pools: pools.map(([needs, at]) => ({ needs, at })) } });

it('a pool takes thirty ice and a hot tub four; a river has its water, and a sofa none', () => {
  expect((['lazy-pool', 'classic-pool', 'hot-tub', 'classic-hot-tub', 'beach-river', 'infinity-pool', 'sofa-front'] as const).map(iceToFill)).toEqual([30, 30, 4, 4, 0, 0, 0]);
  expect(iceToFill('constructor' as never)).toBe(0);
  expect(iceToFill('plant-rack')).toBe(1);
});

describe('the water of a module', () => {
  it('fills the pool that was put in first, and then the next', () => {
    const at = (brought: number) => shareWater([module('hub', brought, [30, 100], [4, 200])], 'hub');
    expect(at(0)).toEqual({ modules: 1, brought: 0, needs: 34, lacks: 34, left: 0, has: [0, 0], wants: [30, 34] });
    expect(at(12)).toMatchObject({ lacks: 22, left: 0, has: [12, 0], wants: [18, 22] });
    expect(at(32)).toMatchObject({ lacks: 2, left: 0, has: [30, 2], wants: [0, 2] });
    expect(at(40)).toMatchObject({ lacks: 0, left: 6, has: [30, 4] });
  });

  it('waits where there is no pool', () => {
    expect(shareWater([module('hub', 7)], 'hub')).toEqual({ modules: 1, brought: 7, needs: 0, lacks: 0, left: 7, has: [], wants: [] });
  });
});

describe('the water of a station', () => {
  const lab = module('lab', 30);
  const spa = module('spa', 5, [30, 100], [4, 300]);

  it('is for the pools of all its modules, whichever it was brought to', () => {
    expect(shareWater([lab, spa], 'spa')).toEqual({ modules: 2, brought: 35, needs: 34, lacks: 0, left: 1, has: [30, 4], wants: [0, 0] });
    expect(shareWater([lab, spa], 'lab')).toEqual({ modules: 2, brought: 35, needs: 34, lacks: 0, left: 1, has: [], wants: [] });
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
  expect(cleanWater({ brought: 0, pools: Array(900).fill(good.pools[0]) })!.pools).toHaveLength(500);
});
