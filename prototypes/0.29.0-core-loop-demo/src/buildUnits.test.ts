/** 🧑‍🚀 A module as parts that hands can fit, one by one (buildUnits.ts), beside what robots do. */
import { describe, expect, it } from 'vitest';
import { asFitted, fittedMs, fittedNeeds, isAllByHand, unitsNow, unitsOfSteps } from './buildUnits';
import { laborMsFor } from './labor';
import { billOf, laborJob, progressAt, reachFor, reachOf, readBuild, shareOut, totalHours, type DoorBuild, type Materials } from './moduleBuild';
import { apartSteps, buildSteps, moduleBill } from './moduleSize';
import { ROOM_TILE_MAX } from './floorPlanDoc';

const steps = buildSteps();
const units = unitsOfSteps(steps);
const all = units.map(({ no }) => no);
const inStep = (step: number): number[] => units.filter((unit) => unit.step === step).map(({ no }) => no);
const build = (over: Partial<DoorBuild> = {}): DoorBuild => ({
  kind: 'new', roomId: 'module-a', name: 'Lab', dims: { cols: 2, rows: 2 }, doorId: 'east', pairing: { paired: true, connectedRoomAddress: 'ssf://room#room=module-a' }, steps, startedAt: 1000, ...over,
});
const read = (fitted: number[], have = fittedNeeds(steps, fitted), robots: string[] = []) => readBuild(build({ fitted }), { have, work: [], robots: new Set(robots), now: 5000 });

describe('the parts of a module', () => {
  it('there is one for each beam, plate, blanket and pipe, and together they are all of the work', () => {
    for (const dims of [{ cols: 1, rows: 1 }, { cols: 2, rows: 2 }, { cols: ROOM_TILE_MAX, rows: ROOM_TILE_MAX }]) {
      const some = buildSteps(dims);
      const parts = unitsOfSteps(some);
      expect(parts.map(({ no }) => no)).toEqual(parts.map((_, i) => i));
      expect(fittedNeeds(some, parts.map(({ no }) => no))).toEqual(billOf(some));
      some.forEach(({ hours }, step) => expect(parts.filter((one) => one.step === step).reduce((sum, { ms }) => sum + ms, 0)).toBe(laborMsFor(hours)));
      expect(parts.every(({ ms }) => Number.isInteger(ms) && ms > 0)).toBe(true);
    }
    expect(unitsOfSteps(buildSteps({ cols: 1, rows: 1 })).length).toBeLessThan(40);
  });
  it('the materials of a step take turns', () => {
    const hull = units.filter(({ step }) => step === 2).slice(0, 8).map(({ kind }) => kind);
    expect(new Set(hull)).toEqual(new Set(['plate', 'insulation', 'copper']));
  });
  it('a job that needs nothing, or more than there can be, has none', () => {
    expect(unitsOfSteps(apartSteps({ cols: 2, rows: 2 }))).toEqual([]);
    expect(unitsOfSteps([{ hours: 1, needs: { beam: 1_000_000, plate: 0, insulation: 0, copper: 0 } }])).toEqual([]);
  });
  it('what any game wrote is read as parts that there are, each once', () => {
    expect(asFitted([3, 1, 3, -1, 2.5, 'x', null, units.length, 0], steps)).toEqual([0, 1, 3]);
    for (const bad of [null, 'abc', { 0: 1 }, Array(9999).fill(0)]) expect(asFitted(bad, steps)).toEqual([]);
  });
});

describe('what is next', () => {
  it('for hands alone it is the first step, then the one after it, until nothing is left', () => {
    let on: number[] = [];
    for (const step of [0, 1, 2, 3]) {
      const now = unitsNow(steps, on, 0);
      expect([now.step, now.open.map(({ no }) => no)]).toEqual([step, inStep(step)]);
      on = [...on, ...inStep(step)];
    }
    expect(unitsNow(steps, on, 0)).toMatchObject({ step: 4, open: [] });
  });
  it('the robots have done the first ones, but for those that players did, and are at the next', () => {
    const { ms } = units[0];
    const now = unitsNow(steps, [1, 5], 3.4 * ms, 2);
    expect([...now.on].sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 5]);
    expect(now.open.map(({ no }) => no)).toEqual(inStep(0).slice(7));
    // Once they stop, what they had begun is anybody's.
    expect(unitsNow(steps, [1, 5], 3.4 * ms).open[0].no).toBe(4);
  });
});

describe('a build with parts that players fitted', () => {
  it('is as far as those are, with no robot there', () => {
    const frame = read(inStep(0));
    expect([frame.state, frame.progress.step, frame.hours]).toEqual(['materials', 1, steps[0].hours]);
    expect(read(all).state).toBe('built');
    expect(read(all.slice(0, -1))).toMatchObject({ state: 'materials', progress: { step: 3 } });
  });
  it('leaves the robots what is left, and never more', () => {
    const half = inStep(0).slice(0, 8);
    expect(laborJob(build({ fitted: half }), totalHours(steps)).laborHours).toBeCloseTo(totalHours(steps) - steps[0].hours / 2, 9);
    expect(progressAt(steps, fittedMs(steps, half) / laborMsFor(1)).part).toBeCloseTo(0.5, 6);
  });
  it('is not done before all that it is made of is there', () => {
    // (The robots did their part of it with beams that are gone since.)
    const waiting = read(all, { ...moduleBill(), beam: 3 });
    expect([waiting.state, waiting.progress.step]).toEqual(['materials', 3]);
  });
  it('🤖 a part of a later step takes nothing from what the robots have done', () => {
    // They built the whole frame, and there is nothing for them to go on with. Then somebody brings one beam for the next step.
    const own = (fitted: number[] | undefined, have: Materials) => readBuild(build(fitted && { fitted }), {
      have, robots: new Set(['dock']), now: 9e9, work: [{ roomId: 'module-a', dockId: 'dock', startedAt: 1000, ms: laborMsFor(steps[0].hours), asOf: 5000, working: false }],
    });
    const first = steps[0].needs;
    const beam = units.find(({ step, kind }) => step === 1 && kind === 'beam')!;
    const before = own(undefined, first);
    const after = own([beam.no], { ...first, beam: first.beam + 1 });
    expect([before.hours, before.state]).toEqual([steps[0].hours, 'materials']);
    expect(after.hours).toBeCloseTo(steps[0].hours + beam.ms / laborMsFor(1), 6);
    expect(after.reach.short).toMatchObject({ beam: steps[1].needs.beam - 1, plate: steps[1].needs.plate });
    const { on, step } = unitsNow(steps, [beam.no], after.hours * laborMsFor(1) - beam.ms);
    expect([step, [...on].sort((a, b) => a - b)]).toEqual([1, [...inStep(0), beam.no]]);
  });
  it('🧱 what players did of a step is no work for the robots any more, and takes none of their materials', () => {
    // Half of the frame is fitted, and the beams for the other half are there: the robots can do all of that.
    const half = inStep(0).slice(0, 8);
    expect(reachFor(build({ fitted: half }), steps[0].needs)).toMatchObject({ hours: steps[0].hours, step: 1 });
    expect(reachFor(build({ fitted: half }), { ...steps[0].needs, beam: 12 }).hours).toBeCloseTo(steps[0].hours * 0.75, 6);
    expect(reachFor(build(), moduleBill())).toEqual(reachOf(steps, moduleBill()));
  });
  it('keeps what is on it, though an older one is short of that', () => {
    const [old, young] = [build(), build({ roomId: 'module-b', doorId: 'west', startedAt: 2000, fitted: [0, 1, 2] })];
    const shares = shareOut({ beam: 5, plate: 0, insulation: 0, copper: 0 }, [old, young]);
    expect([shares.get('module-a')!.beam, shares.get('module-b')!.beam]).toEqual([2, 3]);
  });
});

it('is all by hand where players fitted each of its parts, and no robot any', () => {
  expect([isAllByHand(build({ fitted: all })), isAllByHand(build({ fitted: all.slice(1) })), isAllByHand(build())]).toEqual([true, false, false]);
});
