// benchRecipes.ts tests: what can be made at a bench, that each of it fits into its box, and what it is made out of.

import { describe, expect, it } from 'vitest';
import { ARMS_UNITS, isLiftable } from './arms';
import { BENCH_RECIPES, benchSteps, boxedName, isBench, lackingFor, recipeFor, recipesAt, sourceFor, sumOf, unitsOfParts } from './benchRecipes';
import { CRATE_LIMIT } from './crates';
import { FURNITURE_DEFS } from './furniture';
import { isMadeTool } from './tools';
import { STEP_WORDS, billOf, isBuildSteps, noMaterials, totalHours, type Materials } from './moduleBuild';

const mats = (more: Partial<Materials>): Materials => ({ ...noMaterials(), ...more });

describe('what is made at a bench', () => {
  it('is machines that there are, each once, whose boxes a fox can carry', () => {
    expect(new Set(BENCH_RECIPES.map(({ makes }) => makes)).size).toBe(BENCH_RECIPES.length);
    for (const recipe of BENCH_RECIPES) {
      expect([recipe.makes, isMadeTool(recipe.makes) || !!FURNITURE_DEFS[recipe.makes], /^an? [a-z ]+$/.test(recipe.name), recipe.at.length > 0]).toEqual([recipe.makes, true, true, true]);
      expect(unitsOfParts(recipe.needs)).toBeGreaterThan(0);
      expect(unitsOfParts(recipe.needs)).toBeLessThanOrEqual(ARMS_UNITS);
      expect([recipeFor(recipe.makes), boxedName(recipe.makes)]).toEqual([recipe, recipe.name]);
    }
    expect(ARMS_UNITS).toBeLessThan(CRATE_LIMIT);
    expect([recipeFor('sofa-back'), boxedName('sofa-back'), boxedName('toString')]).toEqual([undefined, 'a machine', 'a machine']);
  });

  it('starts at the workshop, which makes the workbench that makes all of it, a workshop too', () => {
    expect(recipesAt('workshop').map(({ makes }) => makes)).toEqual(['workbench']);
    expect(recipesAt('workbench')).toEqual(BENCH_RECIPES);
    expect(recipesAt('workbench').map(({ makes }) => makes)).toContain('workshop');
    expect([isBench('workbench'), isBench('workshop'), isBench('ore-cutter'), isBench(undefined)]).toEqual([true, true, false, false]);
    expect(isLiftable('workbench')).toBe(true);
  });

  it('takes work in as many steps as have words, and nothing on the way: that is in the box', () => {
    for (const recipe of BENCH_RECIPES) {
      const steps = benchSteps(recipe);
      expect([steps.length, totalHours(steps), billOf(steps), isBuildSteps(steps)]).toEqual([STEP_WORDS.make.length, recipe.hours, noMaterials(), true]);
    }
  });

  it('is made out of the room’s materials if that is enough, or else out of the player’s own crates, never out of both', () => {
    const recipe = recipeFor('workbench')!;
    expect(recipe.needs).toEqual(mats({ beam: 4, plate: 2 }));
    const [some, all] = [mats({ beam: 4, plate: 1, copper: 9 }), mats({ beam: 4, plate: 2 })];
    expect([lackingFor(recipe, some), lackingFor(recipe, all)]).toEqual([mats({ plate: 1 }), noMaterials()]);
    expect([
      sourceFor(recipe, { room: all, crates: all }), sourceFor(recipe, { room: some, crates: all }), sourceFor(recipe, { room: null, crates: all }),
      sourceFor(recipe, { room: some, crates: some }), sourceFor(recipe, { room: null, crates: some }),
    ]).toEqual(['room', 'crates', 'crates', null, null]);
    expect([sumOf([some, all]), sumOf([])]).toEqual([mats({ beam: 8, plate: 3, copper: 9 }), noMaterials()]);
  });
});
