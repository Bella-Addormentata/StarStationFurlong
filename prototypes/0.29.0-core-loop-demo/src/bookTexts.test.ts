/**
 * 📖 What is in the skill books to be read (bookTexts.ts): it has numbers in it that others set, so whoever changes one of those is told of it
 * here.
 */
import { expect, it } from 'vitest';
import { recipeFor } from './benchRecipes';
import { VOLUMES, type VolumeNo } from './books';
import { linesOf, readAt, typedOf } from './bookTexts';
import { PARTS, partInfo, slipOf } from './machining';
import { ROBOT } from './recipes';
import { METAL_TEACHES, SKILLS, brokenIn100, goodFor, oneMoreIn100, quickly, repairOf, type Skill } from './skills';
import { LAYERS } from './suitLayers';
import { brokenWith, strayWith, timesWith } from './tools';

const all = SKILLS.flatMap(({ skill }) => VOLUMES.map(({ vol }) => ({ skill, vol })));
const says = (skill: Skill, vol: VolumeNo, words: RegExp): void => expect(linesOf({ skill, vol }).join(' ')).toMatch(words);

it('there are three lines in each, all different, and none is too long for a bar on the screen', () => {
  for (const which of all) {
    expect(linesOf(which)).toHaveLength(3);
    for (const line of linesOf(which)) expect([line.length > 30 && line.length < 125, line.endsWith('.')], line).toEqual([true, true]);
  }
  expect(new Set(all.flatMap(linesOf)).size).toBe(48);
});

it('METALWORK is as they say', () => {
  says('metalwork', 1, /beams and insulation blankets\. .* up to level 40\..*At level 25 about one piece in 20 /);
  says('metalwork', 2, /Past level 40 .* up to 70\./);
  expect(METAL_TEACHES).toEqual({ beam: 40, insulation: 40, plate: 70, copper: 70 });
  expect([goodFor('metalwork', 25), goodFor('metalwork', 100)]).toEqual([expect.stringContaining('one piece in 20 '), expect.stringContaining('one piece in 5 ')]);
  says('metalwork', 3, /nozzle teaches up to 70, and a gas cylinder up to 80\. An engine bell takes three blocks, and counts as much as two nozzles/);
  expect([partInfo('nozzle').teaches, partInfo('cylinder').teaches, partInfo('bell').takes, partInfo('bell').pieces]).toEqual([70, 80, 3, 12]);
  expect(PARTS.filter(({ part, of }) => part !== 'bell' && of === 'block').every(({ pieces }) => pieces === 6)).toBe(true);
  expect(slipOf(30, new Set(['gauge'])) / slipOf(30, new Set())).toBe(0.5);
  says('metalwork', 4, /Only engine bells, valves and neck rings .* cuts two valves out of a single block\. Engines take four .*every fifth piece/);
  expect(PARTS.filter(({ teaches }) => teaches === 100).map(({ part }) => part).sort()).toEqual(['bell', 'ring', 'valve']);
  expect([partInfo('valve').takes, partInfo('valve').gives, recipeFor('main-engine')!.also!.valve]).toEqual([1, 2, 4]);
});

it('ASSEMBLY is as they say', () => {
  expect(['cargo-rack', 'machine-rack', 'storage-trunk', 'charging-dock'].map((kind) => recipeFor(kind)!.level)).toEqual([0, 0, 0, 0]);
  expect([recipeFor('storage-trunk')!.bare, recipeFor('charging-dock')!.teaches]).toEqual([true, 50]);
  const [gauge, driver] = [new Set(['gauge']), new Set(['driver'])];
  expect([brokenWith(gauge, 40), timesWith(driver, 'wrench'), quickly(3, 100)]).toEqual([20, 2 / 3, 2]);
  expect(['driver', 'gauge', 'shears'].map((kind) => recipeFor(kind)!.at)).toEqual([['workbench'], ['workbench'], ['workbench']]);
  expect([recipeFor('workshop')!, recipeFor('main-engine')!].map(({ level }) => [brokenIn100(level, 49), brokenIn100(level, 50)])).toEqual([[1, 0], [1, 0]]);
  expect(repairOf(recipeFor('workshop')!.needs, 50, 50)).toEqual({ beam: 0, plate: 0, insulation: 0, copper: 1 });
  expect([ROBOT.teaches, recipeFor('ore-cutter')!.teaches, recipeFor('workshop')!.teaches]).toEqual([70, 90, 100]);
  expect([recipeFor('life-pack')!.level, recipeFor('thruster-pack')!.level, recipeFor('airlock-hatch')!.teaches]).toEqual([70, 80, 100]);
  const sum = (kind: string): number => Object.values(recipeFor(kind)!.needs).reduce((all_, n) => all_ + n, 0);
  expect(sum('airlock-hatch')).toBe(sum('workshop'));
});

it('TAILORING is as they say', () => {
  says('tailoring', 3, /At level 50 your scissors go astray 45% less/);
  expect([goodFor('tailoring', 50), strayWith(new Set(['shears'])), Object.keys(LAYERS).length, LAYERS.pressure.stretchy]).toEqual(['Your scissors go astray 45% less.', 0.5, 3, 0.9]);
});

it('ELECTRONICS is as they say', () => {
  const [motor, board, life, thruster] = ['motor', 'board', 'life-pack', 'thruster-pack'].map((kind) => recipeFor(kind)!);
  expect([motor.needs, board.needs, motor.gives, board.gives]).toEqual([{ beam: 2, plate: 0, insulation: 0, copper: 4 }, { beam: 0, plate: 0, insulation: 2, copper: 2 }, 2, 2]);
  expect([timesWith(new Set(['multitool']), 'scanner'), oneMoreIn100(2, 50), oneMoreIn100(2, 100), quickly(4, 75)]).toEqual([1.5, 20, 40, 3]);
  expect([motor.teaches, board.teaches]).toEqual([70, 100]);
  expect([life.also, thruster.also]).toEqual([expect.objectContaining({ motor: 2, board: 2 }), expect.objectContaining({ motor: 0, board: 2 })]);
});

it('appears letter by letter, and is read line by line', () => {
  const book = { what: 'skill', skill: 'metalwork', vol: 2, title: 'Hot “metal”' } as const;
  const whole = typedOf(book, 1);
  expect(whole.split('\n').slice(0, 4)).toEqual(['Hot “metal”', 'METALWORK, VOLUME 2: LEVELS 25 TO 50', '', `1. ${linesOf(book)[0]}`]);
  expect([typedOf(book, 0), typedOf(book, -1), typedOf(book, 2) === whole, whole.startsWith(typedOf(book, 0.4))]).toEqual(['', '', true, true]);
  expect(typedOf(book, 0.5).length).toBeCloseTo(whole.length / 2, -1);
  expect([0, 0.34, 0.99, 1, 7].map((part) => linesOf(book).indexOf(readAt(book, part)))).toEqual([0, 1, 2, 2, 2]);
});
