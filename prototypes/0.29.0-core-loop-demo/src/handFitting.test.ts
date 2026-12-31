/** 🧑‍🏭 Which parts are taken for a module, where they go, and how long they take to weld on. */
import { expect, it } from 'vitest';
import { unitsNow, unitsOfSteps, type BuildUnit } from './buildUnits';
import { FITTERS, goesAs, isMadeToFit } from './fitKinds';
import { MOST_PARTS, asFitSaid, fitting, isHeld, nextSpot, placesFor, pushWith, spotSeconds, toTake, workAt, type InStock } from './handFitting';
import { buildSteps } from './moduleSize';

const steps = buildSteps({ cols: 1, rows: 1 });
const units = unitsOfSteps(steps);
const nos = (list: ReadonlyArray<BuildUnit | null>): Array<number | null> => list.map((unit) => unit && unit.no);
const stock = (...all: Array<[string, InStock['kind'], number]>): InStock[] => all.map(([crate, kind, units]) => ({ crate, kind, units }));

it('🧩 knows what goes in the place of what, the made part first', () => {
  expect(FITTERS).toEqual({ beam: ['squaretube', 'beam'], plate: ['panel', 'plate'], insulation: ['insulation'], copper: ['roundtube', 'pipe'] });
  for (const [material, kinds] of Object.entries(FITTERS)) for (const kind of kinds) expect(goesAs(kind)).toBe(material);
  expect((['squaretube', 'panel', 'roundtube', 'insulation', 'beam', 'plate', 'pipe'] as const).map(isMadeToFit)).toEqual([true, true, true, true, false, false, false]);
  expect(goesAs('block')).toBeUndefined();
});

it('👻 each part that one has goes into the next place for it, and no two into the same', () => {
  const { open } = unitsNow(steps, units.filter(({ step }) => step === 0).map(({ no }) => no), 0);
  const [beams, plates] = (['beam', 'plate'] as const).map((kind) => open.filter((unit) => unit.kind === kind).map(({ no }) => no));
  expect(nos(placesFor(open, [{ kind: 'panel' }, { kind: 'squaretube' }, { kind: 'plate' }, { kind: 'roundtube' }]))).toEqual([plates[0], beams[0], plates[1], null]);
  expect(nos(placesFor([], [{ kind: 'panel' }]))).toEqual([null]);
});

it('🫳 takes what comes next, made parts first, and no more than there is or than one can carry', () => {
  const all = stock(['a', 'beam', 9], ['b', 'squaretube', 2], ['c', 'plate', 9], ['c', 'panel', 1], ['d', 'insulation', 9]);
  const first = toTake(units, all, []);
  // Five beams come first: the two made ones, and then others.
  expect(first).toEqual([{ kind: 'squaretube', crate: 'b' }, { kind: 'squaretube', crate: 'b' }, { kind: 'beam', crate: 'a' }, { kind: 'beam', crate: 'a' }]);
  expect(toTake(units, all, first)).toEqual([]);
  // With three of those on the way already: one more goes with them.
  expect(toTake(units, all, first.slice(0, 3))).toEqual([{ kind: 'beam', crate: 'a' }]);
  // What isn't there is passed over, and what comes later is taken in its place.
  const lacks = toTake(units, stock(['c', 'panel', 2]), []);
  expect(lacks).toEqual([{ kind: 'panel', crate: 'c' }, { kind: 'panel', crate: 'c' }]);
  expect(toTake(units, stock(['c', 'panel', 2]), lacks)).toEqual([]);
  expect(toTake([], all, [])).toEqual([]);
  expect(MOST_PARTS).toBe(4);
});

it('🤝 leaves what the others have with them, and brings what comes after that', () => {
  // Five beams, and then others: somebody has three on the way, and one more is all that there is.
  const all = stock(['a', 'squaretube', 4], ['b', 'panel', 9]);
  const theirs = ['squaretube', 'squaretube', 'squaretube'] as const;
  expect(toTake(units, all, [], theirs).map(({ kind }) => kind)).toEqual(['squaretube', 'panel', 'panel', 'panel']);
  // Of a kind that is in many crates it is only the sum that counts.
  expect(toTake(units, stock(['a', 'squaretube', 2], ['b', 'squaretube', 2]), [], theirs)).toHaveLength(1);
  expect(toTake(units, stock(['a', 'squaretube', 3]), [], theirs)).toEqual([]);
});

it('🪶 is slower to push the more there is', () => {
  expect(pushWith(0)).toBe(1);
  expect([1, 2, 3, 4].map(pushWith).every((push, i, all) => push < 1 && push > 0.5 && (i === 0 || push < all[i - 1]))).toBe(true);
});

it('🔥 is welded on in two places, three times as long without the welder or with a part that has to be cut to fit', () => {
  const quick = spotSeconds('panel', true, 0);
  expect([spotSeconds('panel', false, 0) / quick, spotSeconds('plate', true, 0) / quick, spotSeconds('plate', false, 0) / quick, spotSeconds('insulation', true, 0) / quick]).toEqual([3, 3, 5, 1]);
  expect(spotSeconds('panel', true, 100)).toBeCloseTo((quick * 2) / 3);
  const one = fitting(7, { kind: 'panel', crate: 'a' }, quick);
  expect([nextSpot(one), isHeld(one)]).toEqual([0, false]);
  expect([workAt(one, 0, quick / 2), workAt(one, 0, quick), workAt(one, 0, 1), nextSpot(one), isHeld(one)]).toEqual([false, true, false, 1, false]);
  expect([workAt(one, 1, 99), nextSpot(one), isHeld(one), workAt(one, 5, 1)]).toEqual([true, -1, true, false]);
});

it('📡 reads what the others say of it, and nothing else', () => {
  const said = { kinds: ['panel', 'beam'], at: { job: 'a job', no: 3 } };
  expect(asFitSaid(JSON.parse(JSON.stringify(said)))).toEqual(said);
  expect(asFitSaid({ kinds: [], at: said.at })).toEqual({ kinds: [], at: said.at });
  expect(asFitSaid({ kinds: ['panel', 'gold', 7], at: { job: 'x', no: -1 } })).toEqual({ kinds: ['panel'] });
  for (const bad of [null, 'x', {}, { kinds: [] }, { kinds: 'panel' }, { kinds: Array(5).fill('panel') }]) expect(asFitSaid(bad)).toBeNull();
  // 🪢 A hose, with its other end on a port, or not.
  const hose = { from: { room: 'module-a', port: 2 } };
  expect([asFitSaid({ kinds: [], hose }), asFitSaid({ kinds: [], hose: {} }), asFitSaid({ kinds: [], hose: { from: { room: 'module-a', port: 9 } } }), asFitSaid({ kinds: [], hose: 1 })])
    .toEqual([{ kinds: [], hose }, { kinds: [], hose: {} }, { kinds: [], hose: {} }, null]);
});
