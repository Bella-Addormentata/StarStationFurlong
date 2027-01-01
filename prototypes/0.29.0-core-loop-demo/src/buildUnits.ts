/**
 * 🧑‍🚀 The parts of a module, one by one, as players fit them by hand outside (Dorkmo, 2026-12-31: "Perhaps we could let players get in a space
 * suit and assemble modules by hand instead of having to have an expensive and rare robot. A ghosted part could be displayed where the next part
 * need to be installed").
 *
 * A step of a building job (moduleBuild.ts) takes so many beams, plates, blankets and pipes, and so many hours. Here it is as many parts, one for
 * each of those, and each is an even share of the hours: whoever fits one has that much of the work done, without a robot. The robots do theirs
 * from the first part on, and what players fitted is left out. So both may be at the same module, and nobody does what another has done.
 *
 * Which part is which goes by its number alone, the same in every game: `fitted` is a list of those.
 *
 * Pure: no DOM, no docs. Pinned by buildUnits.test.ts.
 */

import { laborMsFor } from './labor';
import type { BuildStepCost, MaterialKind, Materials } from './moduleBuild';

export interface BuildUnit {
  /** Its number, from 0, over all the steps. */
  no: number;
  step: number;
  /** What it is made of… */
  kind: MaterialKind;
  /** …and the how manieth of those it is in its step, from 0, of so many. */
  nth: number;
  of: number;
  /** The robot work that it saves, in whole ms (labor.ts). */
  ms: number;
}

const KINDS: readonly MaterialKind[] = ['insulation', 'beam', 'plate', 'copper'];
/** When it is the turn of one in its step, from 0 to 1. (A blanket goes on before the plate over it.) */
const turnOf = ({ kind, nth, of }: Pick<BuildUnit, 'kind' | 'nth' | 'of'>): number => (nth + (kind === 'insulation' ? -0.5 : 0.5)) / of;
/** The largest module there is takes under 1000. A record that says more is no work for hands. */
const MOST = 4096;

type Needs = readonly Pick<BuildStepCost, 'hours' | 'needs'>[];
const known = new WeakMap<Needs, readonly BuildUnit[]>();

/** All the parts of a job, in the order they go on: within a step its materials take turns, as evenly as they are used up. */
export function unitsOfSteps(steps: Needs): readonly BuildUnit[] {
  const had = known.get(steps);
  if (had) return had;
  const units: BuildUnit[] = [];
  if (steps.reduce((sum, { needs }) => KINDS.reduce((n, kind) => n + needs[kind], sum), 0) <= MOST) {
    steps.forEach(({ hours, needs }, step) => {
      const mine = KINDS.flatMap((kind) => Array.from({ length: needs[kind] }, (_, nth) => ({ kind, nth, of: needs[kind] })))
        .sort((a, b) => turnOf(a) - turnOf(b) || KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind));
      const by = (i: number): number => Math.round((i * laborMsFor(hours)) / mine.length);
      mine.forEach((unit, i) => units.push({ ...unit, no: units.length, step, ms: by(i + 1) - by(i) }));
    });
  }
  known.set(steps, units);
  return units;
}

/** A list of parts out of a record that any game may have written: the ones that there are, each once, in order. */
export function asFitted(v: unknown, steps: Needs): number[] {
  if (!Array.isArray(v) || v.length > MOST) return [];
  const { length } = unitsOfSteps(steps);
  return [...new Set(v.filter((no): no is number => Number.isInteger(no) && no >= 0 && no < length))].sort((a, b) => a - b);
}

/** Did players fit every part of it, and robots none? */
export const isAllByHand = ({ steps, fitted = [] }: { steps: Needs; fitted?: readonly number[] }): boolean => fitted.length > 0 && fitted.length >= unitsOfSteps(steps).length;

/** The robot work that these save, ms. */
export const fittedMs = (steps: Needs, fitted: readonly number[]): number => fitted.reduce((sum, no) => sum + (unitsOfSteps(steps)[no]?.ms ?? 0), 0);

/** What they are made of. */
export function fittedNeeds(steps: Needs, fitted: readonly number[]): Materials {
  const out: Materials = { beam: 0, plate: 0, insulation: 0, copper: 0 };
  for (const no of fitted) {
    const unit = unitsOfSteps(steps)[no];
    if (unit) out[unit.kind] += 1;
  }
  return out;
}

/** How a job stands, part by part. */
export interface UnitsNow {
  /** The parts that are on, by their numbers: players fitted them, or the robots' work has come as far. */
  on: ReadonlySet<number>;
  /** The step that is next for hands; as many as there are when nothing is left… */
  step: number;
  /** …and its parts that a player may fit now, in order. */
  open: readonly BuildUnit[];
  /** Those that the robots at work have in hand, each with how far it is, 0 to 1. */
  busy: ReadonlyArray<{ no: number; done: number }>;
}

/**
 * That, of a job with so many ms of the robots' work done. Theirs goes to the parts that nobody fitted, from the first on. `crew`: so many
 * robots are at work just now, and each has one of the next parts in its hands.
 */
export function unitsNow(steps: Needs, fitted: readonly number[], robotMs: number, crew = 0): UnitsNow {
  const on = new Set(fitted);
  let left = robotMs + 0.5;
  let step = steps.length;
  const open: BuildUnit[] = [];
  const next: BuildUnit[] = [];
  for (const unit of unitsOfSteps(steps)) {
    if (unit.step > step) break;
    if (on.has(unit.no)) continue;
    if (step === steps.length && left >= unit.ms) {
      left -= unit.ms;
      on.add(unit.no);
      continue;
    }
    // (Half done by a robot that has gone since: whoever fits it does so from the start.)
    step = unit.step;
    if (next.length < crew) next.push(unit);
    else open.push(unit);
  }
  // (Each has its own, begun one after the other: the last one goes on as the first of the rest is done.)
  const share = next.length > 0 ? Math.min(1, left / Math.max(1, next[0].ms)) : 0;
  return { on, step, open, busy: next.map(({ no }, i) => ({ no, done: Math.max(0, (share + crew - 1 - i) / crew) })) };
}
