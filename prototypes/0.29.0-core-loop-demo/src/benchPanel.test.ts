// benchPanel.ts tests: what a bench says of what can be made there, of what is on the way, and of a machine in its box.

import { describe, expect, it } from 'vitest';
import { benchPanelHtml, boxPart, makeRefusal, unpackRefusal, withHands, type BenchState } from './benchPanel';
import { GROUPS, alsoCargo, benchSteps, recipeFor, recipesAt } from './benchRecipes';
import { NO_GADGETS } from './cargo';
import { jobIdOf, noMaterials, progressAt, reachOf, type MakeBuild, type Materials, type ModuleBuild } from './moduleBuild';

const mats = (more: Partial<Materials>): Materials => ({ ...noMaterials(), ...more });
const T0 = 1_000_000;
/** Somebody is making one of these, and has got so far with it, in minutes of one player's work. */
function job(makes: string, hours: number, over: Partial<ModuleBuild<MakeBuild>> = {}, by = { key: 'ann-key', name: 'Ann <3' }): ModuleBuild<MakeBuild> {
  const recipe = recipeFor(makes)!;
  const steps = benchSteps(recipe);
  const record: MakeBuild = { kind: 'make', roomId: 'home', name: recipe.name, dims: { cols: 1, rows: 1 }, steps, startedAt: T0, bench: 'bench', box: `crate-${by.key}`, makes, parts: recipe.needs, by };
  return { record, state: 'working', crew: [], progress: progressAt(steps, hours), have: noMaterials(), reach: reachOf(steps, noMaterials()), hours, since: { at: T0, hours }, ...over };
}
const at = (over: Partial<BenchState> = {}): BenchState => ({
  bench: 'workbench', own: null, others: [], helps: null, at: { room: mats({ beam: 4, plate: 2 }), crates: noMaterials(), gadgets: NO_GADGETS }, robots: 0, blocked: () => null, sure: false, skill: { level: 60, way: 0.5 }, tools: new Set(['wrench', 'scanner', 'multitool']), made: null, refused: '', group: 'bench', ...over,
});
const words = (over?: Partial<BenchState>): string => benchPanelHtml(at(over)).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
/** What can be pressed, but for the groups to pick from. */
const buttons = (over?: Partial<BenchState>): string[] => [...benchPanelHtml(at(over)).matchAll(/data-press="([^"]*)"/g)].map(([, what]) => what).filter((what) => !what.startsWith('group:'));
/** The same with all the groups, one after the other. */
const allButtons = (over: Partial<BenchState> = {}): string[] => [...new Set(GROUPS.flatMap(({ group }) => buttons({ ...over, group })))];

describe('what can be made at a bench', () => {
  it('is on it with what it takes, how long that is, and a button where there is enough', () => {
    expect(words({ group: 'store' })).toMatch(/^🛠️ WORKBENCH 📈 YOUR ASSEMBLY 60 It is made of this room’s building materials, or of those in crates of your own here\. STORAGE BENCHES AND MACHINES AIR AND POWER ENGINES AND TANKS SPACEWALKS TOOLS 🏬 CARGO RACK · 2 min .* 🧰 TRUNK · 3 min With a hex wrench, /);
    expect(words()).toContain('🛠️ WORKBENCH · 4 min Makes machines out of building materials. 🔩 4/4 steel beams');
    expect(words()).toContain('CHARGING DOCK · 4 min Builds robots, and charges them. 🔩 2/2 steel beams');
    expect(words()).toMatch(/ORE CUTTER · 7 min .* 0\/1 insulation blanket .* 0\/6 copper pipes/);
    expect([allButtons(), buttons()]).toEqual([['make:cargo-rack', 'make:machine-rack', 'make:bookshelf', 'make:workbench', 'make:shears'], ['make:workbench']]);
    expect(allButtons({ at: { room: mats({ beam: 3 }), crates: noMaterials(), gadgets: NO_GADGETS } })).toEqual([]);
    // 📈 Who is good at it is done sooner, and nothing of theirs comes out broken. A beginner's may.
    expect(words({ skill: { level: 0, way: 0.4 } })).toMatch(/^🛠️ WORKBENCH 📈 YOUR ASSEMBLY 0 It grows with what you make\. .* ORE CUTTER · 8 min Digs .* 40 in 100 come out broken as you make them now, and none from ASSEMBLY 40 on\./);
    expect([words().includes('come out broken as'), words({ skill: { level: 39, way: 0 } }).match(/\d+ in 100/g)]).toEqual([false, ['1 in 100', '1 in 100', '11 in 100']]);
    // The workshop makes the first workbench.
    expect([words({ bench: 'workshop' }).slice(0, 23), buttons({ bench: 'workshop' })]).toEqual(['🏭 MADE AT THE WORKSHOP', ['make:workbench']]);
  });

  it('🔧 takes a tool, and says what those in the trunk are good for', () => {
    const plenty = { room: mats({ beam: 50, plate: 50, insulation: 9, copper: 50 }), crates: noMaterials(), gadgets: NO_GADGETS };
    const has = (...tools: string[]) => ({ at: plenty, skill: { level: 0, way: 0 }, tools: new Set(tools) });
    // Without any there is a trunk to make, and at the workshop all of it.
    expect(words(has())).toContain('There is no tool in this room, and all but a trunk takes a hex wrench.');
    const missing = GROUPS.flatMap(({ group }) => words({ ...has(), group }).match(/It takes a hex wrench\./g) ?? []).length;
    expect([allButtons(has()), missing > recipesAt('workbench').length / 2, buttons({ ...has(), bench: 'workshop' })]).toEqual([['make:storage-trunk'], true, ['make:workbench']]);
    expect([words({ ...has(), bench: 'workshop' }).includes('🔧'), words(has('wrench')).includes('POWERED DRIVER in')]).toEqual([false, false]);
    expect(words(has('multitool'))).toMatch(/There is no hex wrench here\. The multitool does it as well, but takes half as long again\. .* ORE CUTTER · 12 min /);
    const best = words(has('driver', 'gauge'));
    expect([best.includes('With the POWERED DRIVER in the trunk it is done a third sooner.'), best.includes('only half as many come out broken.'), /ORE CUTTER · 6 min .* 20 in 100 come out broken as you make them now, and none from ASSEMBLY 40 on/.test(best)]).toEqual([true, true, true]);
    expect(allButtons(has('driver')).length).toBe(recipesAt('workbench').filter(({ also }) => !also).length);
    expect(words({ made: { name: 'a powered driver', broken: false, tool: true } })).toContain('✅ A powered driver is in its box beside the bench. Step up to that to put it in the trunk, for everybody here.');
    expect(words({ made: { name: 'a thruster', broken: false, outside: true } })).toContain('Step up to that to fit it to the outside here, or to carry it to the module that it is for.');
  });

  it('comes out of one’s own crates where the room has too little, or is not theirs', () => {
    const crates = mats({ beam: 4 });
    expect([words({ at: { room: mats({ beam: 1 }), crates, gadgets: NO_GADGETS }, group: 'store' }).includes('MAKE IT, OUT OF YOUR CRATES'), buttons({ at: { room: mats({ beam: 1 }), crates, gadgets: NO_GADGETS }, group: 'store' })]).toEqual([true, ['make:cargo-rack']]);
    const guest = words({ at: { room: null, crates, gadgets: NO_GADGETS }, group: 'store' });
    expect([guest.includes('It is made of the building materials in your own crates here.'), guest.includes('MAKE IT'), guest.includes('OUT OF')]).toEqual([true, true, false]);
    expect(words({ at: { room: null, crates: noMaterials(), gadgets: NO_GADGETS } })).toContain('This room is not yours, so bring your own building materials: put a crate of yours down here, from the PACK page of your phone.');
  });

  it('🔌 takes motors and control boards out of crates of one’s own, for the harder ones', () => {
    const room = mats({ beam: 50, plate: 50, insulation: 50, copper: 50 });
    const some = (motor: number, board: number): Partial<BenchState> => ({ group: 'station', at: { room, crates: noMaterials(), gadgets: { motor, board } } });
    expect(words(some(1, 1))).toMatch(/AIR SCRUBBER · 4 min Takes the carbon out of the air of 2 players\. .* 1\/1 motor 📟 1\/1 control board MAKE IT/);
    // (Said once, not at each of the ten.)
    const hint = 'Motors and control boards come out of crates of your own in this room. An ELECTRONICS BENCH makes them, or somebody sells some on the MARKET.';
    expect([words(some(0, 1)).split(hint).length, words(some(4, 4)).includes(hint), words({ group: 'store' }).includes(hint)]).toEqual([2, false, false]);
    expect([buttons(some(0, 0)), buttons(some(1, 1)), buttons(some(4, 4)).length]).toEqual([[], ['make:plant-rack', 'make:electrolysis-small', 'make:scrubber-small', 'make:fuel-cell-small'], 10]);
  });

  it('🔌 is motors and control boards at an ELECTRONICS BENCH, which takes a hull scanner and has a skill of its own', () => {
    const room = { at: { room: mats({ beam: 2, copper: 4 }), crates: noMaterials(), gadgets: NO_GADGETS } };
    const here = (over: Partial<BenchState> = {}): string => words({ bench: 'electronics-bench', ...room, ...over });
    expect(here({ skill: { level: 0, way: 0 } })).toMatch(/^🔌 ELECTRONICS BENCH 📈 YOUR ELECTRONICS 0 It grows with what you make\. The better you are, the quicker you are done, and the more often one more comes out\. It is made of this room’s .* ⚙️ TWO MOTORS · 4 min .* MAKE IT 📟 TWO CONTROL BOARDS · 5 min /);
    expect(here({ skill: { level: 50, way: 0 } })).toMatch(/TWO MOTORS · 4 min .* In 20 of 100 tries one more comes out/);
    expect([buttons({ bench: 'electronics-bench', ...room }), buttons({ bench: 'electronics-bench', ...room, tools: new Set() }), buttons({ bench: 'electronics-bench', ...room, tools: new Set(['multitool']) })]).toEqual([['make:motor'], [], ['make:motor']]);
    expect(here({ tools: new Set() })).toMatch(/There is no tool in this room, and this takes a hull scanner\. .* It takes a hull scanner\./);
    expect(here({ tools: new Set(['multitool', 'driver']) })).toMatch(/There is no hull scanner here\. The multitool does it as well, but takes half as long again\. It is made/);
    expect([here().includes('STORAGE'), here({ made: { name: '3 motors are', broken: false, loose: true } }).includes('✅ 3 motors are in a crate of yours here. A WORKBENCH in this room')]).toEqual([false, true]);
    expect(makeRefusal('no tool', 'electronics-bench')).toBe('There is no hull scanner in this room any more.');
  });

  it('says why nothing was begun, and what was made last', () => {
    expect(words({ refused: makeRefusal('lacks', 'workbench') })).toContain('There is not enough to make it of any more.');
    expect(words({ made: { name: 'an ore cutter', broken: false } })).toContain('✅ An ore cutter is in its box beside the bench.');
    expect(words({ made: { name: 'an ore cutter', broken: true } })).toContain('⚠️ An ore cutter came out broken. Step up to its box beside the bench to repair it.');
  });
});

describe('what is being made', () => {
  it('has its steps, how long it is with whoever is at it, and a way to call it off, pressed twice', () => {
    const own = job('workbench', 2);
    expect(words({ own })).toMatch(/^🛠️ WORKBENCH YOU ARE MAKING A WORKBENCH · 50% ✓ CUT TO SIZE done ▸ PUT TOGETHER 50% · INTO ITS BOX 🔨 You are at work on it: 2 min to go, for as long as you stay here\. A robot in this room that is set to Construction helps you/);
    expect(words({ own: { ...own, crew: ['dock'] }, robots: 1 })).toContain('at work on it with a robot: 1 min to go, for as long as you stay here. You can leave it to them, too.');
    expect([words({ own: { ...own, hands: 1 } }).includes('at work on it: 2 min'), words({ own: { ...own, hands: 2 } }).includes('at work on it with another player: 1 min to go'), words({ own: { ...job('ore-cutter', 0), hands: 3, crew: ['dock'] }, robots: 1 }).includes('at work on it with 2 other players and a robot: 2 min to go')]).toEqual([true, true, true]);
    expect(words({ own, robots: 2 })).toContain('The robots here are busy with something older.');
    expect([buttons({ own }), words({ own, sure: true }).includes('PRESS AGAIN: THE WORK IS LOST, THE MATERIALS COME BACK IN A CRATE')]).toEqual([['off'], true]);
    const done = job('workbench', 4, { state: 'built' });
    expect([words({ own: done }).includes('Its box is on its way to the floor.'), words({ own: done, blocked: () => 'there is no free floor near the bench' }).includes('Its box can’t be put down yet: there is no free floor near the bench.')]).toEqual([true, true]);
  });

  it('is seen of others, who get a hand, unless one has something of one’s own to do', () => {
    const others = [job('ore-cutter', 4, {}, { key: 'bo-key', name: 'Bo <3' })];
    const id = jobIdOf(others[0].record);
    expect(words({ others })).toMatch(/^🛠️ WORKBENCH Bo &lt;3 makes an ore cutter here, 50%\. LEND A HAND/);
    expect([buttons({ others })[0], buttons({ others, helps: id })[0], words({ others, helps: id }).includes('You lend a hand. STOP HELPING')]).toEqual([`help:${id}`, 'help:', true]);
    expect(buttons({ others, own: job('workbench', 1) })).toEqual(['off']);
    expect(words({ others: [{ ...others[0], state: 'built' }] })).not.toContain('LEND A HAND');
  });

  it('is further on by what the player did since the room was told, and no further than done', () => {
    const own = job('workbench', 1);
    expect([withHands(own, 60_000).hours, withHands(own, 60_000).progress.step, withHands(own, 99 * 60_000).hours, withHands(own, 0)]).toEqual([2, 1, 4, own]);
    const built = job('workbench', 4, { state: 'built' });
    expect(withHands(built, 5)).toBe(built);
  });
});

describe('a machine in its box', () => {
  const box = { kind: 'workbench', parts: recipeFor('workbench')!.needs };
  const says = (over: Partial<Parameters<typeof boxPart>[1]> = {}, what = box): string => boxPart(what, { why: null, open: true, sure: false, ...over }).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

  it('is unpacked, or taken apart, pressed twice', () => {
    expect(says()).toBe('🛠️ A workbench , in its box. It is made of 4 steel beams and 2 hull plates, and weighs as much. UNPACK IT HERE TAKE IT APART');
    // 🚀 An engine goes outside, and its box says what it is good for.
    expect(says({}, { kind: 'thruster', parts: recipeFor('thruster')!.needs })).toMatch(/Outside a module of a station.*🚀 FIT IT TO THE OUTSIDE HERE TAKE IT APART$/);
    expect(says({ sure: true })).toContain('PRESS AGAIN: ONLY ITS MATERIALS ARE LEFT THEN');
    // 🔌 With what else is in it.
    const { needs: parts, also } = recipeFor('scrubber-small')!;
    expect(boxPart({ kind: 'scrubber-small', parts, goods: alsoCargo(also!) }, { why: null, open: true, sure: false })).toContain('It is made of 2 steel beams, 1 hull plate, 2 insulation blankets, 1 motor and 1 control board, and weighs as much.');
  });

  it('📈 is repaired first, if it came out broken: with a pipe by who is good at it', () => {
    const broken = { ...box, broken: true as const };
    const at = { room: mats({ beam: 1, plate: 1 }), crates: noMaterials(), gadgets: NO_GADGETS };
    const beginner = { needs: mats({ beam: 1, plate: 1 }), at, asks: 40, level: 3 };
    expect(says({ why: 'broken', repair: beginner }, broken)).toBe('🛠️ A workbench , in its box. It is made of 4 steel beams and 2 hull plates, and weighs as much. ⚠️ It came out broken, and does nothing until it is repaired. That always works. To repair it takes: 🔩 1/1 steel beam 🛡️ 1/1 hull plate REPAIR IT Somebody with ASSEMBLY 40 or more repairs it with a single copper pipe. Yours is 3. TAKE IT APART');
    expect(says({ why: 'broken', repair: beginner, sure: true }, broken)).toMatch(/PRESS AGAIN: ALL COMES BACK BUT 1 STEEL BEAM AND 1 HULL PLATE$/);
    const crates = mats({ copper: 1 });
    expect(says({ why: 'broken', repair: { ...beginner, needs: crates, at: { ...at, crates, gadgets: NO_GADGETS }, level: 40 } }, broken)).toContain('REPAIR IT, OUT OF YOUR CRATES With your ASSEMBLY 40 a single pipe will do.');
    expect(says({ why: 'broken', repair: { ...beginner, at: { room: null, crates: noMaterials(), gadgets: NO_GADGETS } } }, broken)).toContain('Bring that in a crate of your own, and put it down here.');
    // Who may not open it hears what it is, and what would help.
    expect(says({ why: 'shut', open: false, repair: beginner }, broken)).toMatch(/until it is repaired\. That always works\. Somebody with ASSEMBLY 40/);
  });

  it('says why it stays shut', () => {
    expect(says({ why: 'not yours' })).toMatch(/It can only be unpacked where you may change the room\. Carry it to a module of yours\. TAKE IT APART$/);
    expect(says({ why: 'shut', open: false })).toMatch(/and weighs as much\.$/);
    expect(says({ why: 'unknown' }, { ...box, kind: 'time-machine' })).toMatch(/^🛠️ A machine , in its box\..*Only a newer version of the game knows what is in it\./);
    expect([unpackRefusal('route'), unpackRefusal('route', true)]).toEqual(['The route of this module lets no such thing come aboard now.', 'The route of this ship lets no such thing come aboard now.']);
  });
});
