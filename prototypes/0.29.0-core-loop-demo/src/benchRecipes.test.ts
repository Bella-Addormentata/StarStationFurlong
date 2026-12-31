// benchRecipes.ts tests: what can be made at a bench, that each of it fits into its box, and what it is made out of.

import { describe, expect, it } from 'vitest';
import { ARMS_UNITS, isLiftable } from './arms';
import { BENCH_RECIPES, GROUPS, allOf, asksFor, benchSteps, boxedName, gadgetPiles, hangsOutside, isBench, lackingFor, pieceMade, recipeFor, recipesAt, skillAt, skillFor, sourceFor, sumOf, unitsOfParts } from './benchRecipes';
import { NO_GADGETS, isGadget } from './cargo';
import { CRATE_LIMIT } from './crates';
import { FURNITURE_DEFS } from './furniture';
import { oreTotal } from './ore';
import { JOBS, SIZES, machineFor } from './stationMachines';
import { isMadeTool } from './tools';
import { isSuitGear } from './suit';
import { STEP_WORDS, billOf, isBuildSteps, noMaterials, totalHours, type Materials } from './moduleBuild';

const mats = (more: Partial<Materials>): Materials => ({ ...noMaterials(), ...more });

describe('what is made at a bench', () => {
  it('is machines that there are, each once, whose boxes a fox can carry', () => {
    expect(new Set(BENCH_RECIPES.map(({ makes }) => makes)).size).toBe(BENCH_RECIPES.length);
    for (const recipe of BENCH_RECIPES) {
      const { makes, name, at } = recipe;
      expect([makes, isMadeTool(makes) || isGadget(makes) || isSuitGear(makes) || !!FURNITURE_DEFS[makes], (recipe.gives ?? 1) > 1 ? /^two [a-z ]+s$/.test(name) : /^an? [a-z -]+$/.test(name), at.length > 0, isGadget(makes)]).toEqual([makes, true, true, true, recipe.gives !== undefined]);
      expect(unitsOfParts(recipe.needs)).toBeGreaterThan(0);
      expect(oreTotal(allOf(recipe))).toBeLessThanOrEqual(ARMS_UNITS);
      expect([recipeFor(recipe.makes), boxedName(recipe.makes)]).toEqual([recipe, recipe.name]);
    }
    expect(ARMS_UNITS).toBeLessThan(CRATE_LIMIT);
    expect([recipeFor('sofa-back'), boxedName('sofa-back'), boxedName('toString')]).toEqual([undefined, 'a machine', 'a machine']);
  });

  it('starts at the workshop, which makes the workbench that makes all of it, a workshop too', () => {
    expect(recipesAt('workshop').map(({ makes }) => makes)).toEqual(['workbench', 'block']);
    expect(recipesAt('workbench')).toEqual(BENCH_RECIPES.filter(({ makes }) => !isGadget(makes) || makes === 'hose'));
    expect(recipesAt('workbench').map(({ makes }) => makes)).toContain('workshop');
    expect([isBench('workbench'), isBench('workshop'), isBench('electronics-bench'), isBench('ore-cutter'), isBench(undefined)]).toEqual([true, true, true, false, false]);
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
    const gadgets = NO_GADGETS;
    const [some, all] = [mats({ beam: 4, plate: 1, copper: 9 }), mats({ beam: 4, plate: 2 })];
    expect([lackingFor(recipe, some), lackingFor(recipe, all)]).toEqual([mats({ plate: 1 }), noMaterials()]);
    expect([
      sourceFor(recipe, { room: all, crates: all, gadgets }), sourceFor(recipe, { room: some, crates: all, gadgets }), sourceFor(recipe, { room: null, crates: all, gadgets }),
      sourceFor(recipe, { room: some, crates: some, gadgets }), sourceFor(recipe, { room: null, crates: some, gadgets }),
    ]).toEqual(['room', 'crates', 'crates', null, null]);
    expect([sumOf([some, all]), sumOf([])]).toEqual([mats({ beam: 8, plate: 3, copper: 9 }), noMaterials()]);
  });

  it('🔌 has motors and control boards out of a bench of their own, two at a time, for the machines that a station runs on', () => {
    expect(recipesAt('electronics-bench').map(({ makes, gives }) => [makes, gives])).toEqual([['motor', 2], ['board', 2]]);
    const takeThem = BENCH_RECIPES.filter(({ also }) => also);
    expect(takeThem.map(({ makes }) => makes).sort()).toEqual([...JOBS.flatMap((job) => SIZES.map((size) => machineFor(job, size).kind)), 'plant-rack', 'lathe', 'mill', 'sheet-roller', 'pipe-bender', 'thruster', 'main-engine', 'fuel-tank', 'airlock-hatch', 'helmet', 'life-pack', 'thruster-pack', 'welder', 'hose'].sort());
    // Nothing that could be made before there were any takes one, or a player might not get to the first of them.
    for (const makes of ['workbench', 'workshop', 'storage-trunk', 'charging-dock', 'electronics-bench']) expect([makes, recipeFor(makes)!.also]).toEqual([makes, undefined]);
    const [small, full] = ['scrubber-small', 'scrubber-full'].map((kind) => recipeFor(kind)!);
    expect([small.needs, small.also, full.needs, full.also]).toEqual([mats({ beam: 2, plate: 1, insulation: 2 }), { motor: 1, board: 1 }, mats({ beam: 8, plate: 4, insulation: 8 }), { motor: 3, board: 2 }]);
    expect([small.name, full.name, full.does]).toEqual(['a small air scrubber', 'a full-size air scrubber', 'Takes the carbon out of the air of 8 players. It takes all 4 slots of a machine rack, or stands on the floor.']);
    expect([recipeFor('electrolysis-machine')!.name, gadgetPiles({ motor: 1, board: 2 }), gadgetPiles(NO_GADGETS)]).toEqual(['an electrolysis machine', ['1 motor', '2 control boards'], []]);
    expect([pieceMade('motor'), pieceMade('driver'), pieceMade('fuel-cell')]).toEqual([undefined, undefined, 'fuel-cell']);
    // Whoever has too few of them can't begin, however much else there is.
    const room = mats({ beam: 50, plate: 50, insulation: 50, copper: 50 });
    const at = (motor: number, board: number) => sourceFor(small, { room, crates: noMaterials(), gadgets: { motor, board } });
    expect([at(1, 1), at(0, 9), at(9, 0), at(5, 5), sourceFor(small, { room: null, crates: room, gadgets: { motor: 1, board: 1 } })]).toEqual(['room', null, null, 'room', 'crates']);
  });

  it('🚀 has engines that hang outside, and nothing else does', () => {
    const made = BENCH_RECIPES.flatMap(({ makes }) => pieceMade(makes) ?? []);
    expect(made.filter((kind) => FURNITURE_DEFS[kind].mount === 'exterior-wall')).toEqual(['thruster', 'main-engine']);
    expect(made.filter(hangsOutside)).toEqual(['thruster', 'main-engine']);
    expect([hangsOutside('fuel-tank'), hangsOutside('driver'), hangsOutside('toString')]).toEqual([false, false, false]);
    // A thruster is no engine: it steers a station, and flies nothing.
    expect(['thruster', 'main-engine', 'fuel-tank'].map((kind) => FURNITURE_DEFS[pieceMade(kind)!].functions)).toEqual([['thruster'], ['engine'], ['fuelTank']]);
  });

  it('🔧 takes a tool, 📈 and teaches a skill, by which bench it is', () => {
    expect([asksFor('workbench', {}), asksFor('workbench', { bare: true }), asksFor('workshop', {}), asksFor('electronics-bench', {})]).toEqual(['wrench', null, null, 'scanner']);
    expect([skillFor('motor'), skillFor('board'), skillFor('fuel-cell'), skillAt('electronics-bench'), skillAt('workbench')]).toEqual(['electronics', 'electronics', 'assembly', 'electronics', 'assembly']);
    // Every one of them is shown with others of its sort.
    expect(new Set(BENCH_RECIPES.map(({ group }) => group))).toEqual(new Set(GROUPS.map(({ group }) => group)));
  });
});
