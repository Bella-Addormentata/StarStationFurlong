// tools.ts tests: what the tools in a room's trunk do for whoever makes something there.

import { describe, expect, it } from 'vitest';
import { BENCH_RECIPES, asksFor, pieceMade, recipeFor } from './benchRecipes';
import { asThings, getItemDef, thingsOf } from './items';
import { MADE_TOOLS, NO_TOOLS, brokenWith, helpWords, isMadeTool, strayWith, timesWith } from './tools';

const has = (...tools: string[]): Set<string> => new Set(tools);
/** What is in every trunk from the start. */
const first = new Set(thingsOf(asThings(undefined), 'tool').map(({ def }) => def.id));

describe('🔧 what a tool is good for', () => {
  it('is how long the work takes: the multitool stands in for the wrench, the driver is quicker than that', () => {
    expect([timesWith(first, 'wrench'), timesWith(has('multitool'), 'wrench'), timesWith(has('driver'), 'wrench'), timesWith(has('scanner', 'gauge', 'shears'), 'wrench'), timesWith(NO_TOOLS, 'wrench')])
      .toEqual([1, 1.5, 2 / 3, null, null]);
    // Of any tool that is missing, one that comes later too. But the driver is no more than a wrench.
    expect([timesWith(first, 'iron'), timesWith(has('driver'), 'iron'), timesWith(has('driver', 'multitool'), 'iron'), timesWith(has('iron', 'multitool'), 'iron')]).toEqual([1.5, null, 1.5, 1]);
    // What takes no tool is quicker with a driver, too.
    expect([timesWith(NO_TOOLS, null), timesWith(first, null), timesWith(has('driver'), null)]).toEqual([1, 1, 2 / 3]);
  });

  it('is that half as much comes out broken, and that scissors go half as far astray', () => {
    expect([40, 11, 1, 0].map((n) => [brokenWith(first, n), brokenWith(has('gauge'), n)])).toEqual([[40, 20], [11, 6], [1, 1], [0, 0]]);
    expect([strayWith(first), strayWith(has('shears'))]).toEqual([1, 0.5]);
    expect([helpWords(first), helpWords(has('driver', 'gauge', 'shears')).length]).toEqual([[], 2]);
  });
});

describe('🔧 the tools that players make', () => {
  it('are each made at a bench, known by a name and by what they do, and in no trunk at first', () => {
    for (const tool of MADE_TOOLS) {
      const def = getItemDef(tool)!;
      expect([def.kind, typeof def.does, first.has(tool), recipeFor(tool)?.icon, pieceMade(tool), isMadeTool(tool)]).toEqual(['tool', 'string', false, def.icon, undefined, true]);
    }
    expect(BENCH_RECIPES.map(({ makes }) => makes).filter(isMadeTool)).toEqual([...MADE_TOOLS]);
    expect([isMadeTool('wrench'), isMadeTool(undefined), pieceMade('ore-cutter'), pieceMade('sofa')]).toEqual([false, false, 'ore-cutter', undefined]);
  });

  it('leave nobody held up: a trunk is made without any tool, and the workshop needs none', () => {
    expect(BENCH_RECIPES.filter((recipe) => asksFor('workbench', recipe) === null).map(({ makes }) => makes)).toEqual(['storage-trunk']);
    expect(asksFor('workshop', recipeFor('workbench')!)).toBeNull();
    // (Every trunk has a wrench in it from the start.)
    expect(first.has('wrench')).toBe(true);
  });
});
