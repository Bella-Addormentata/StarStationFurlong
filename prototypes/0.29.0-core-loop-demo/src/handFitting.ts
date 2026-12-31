/**
 * 🧑‍🏭 Building a module by hand, out in space: what somebody takes out of the crates in the airlock, which part of the module each goes into, and
 * how long it takes to weld it on. Dorkmo, 2026-12-31: "fly back and forth to the airlock to grab the next piece of the new module and then click
 * the ghosted part to install the next part? Perhaps we could have a small hand held welder?"
 *
 * One carries a few parts at a time, and flies the slower for it. Each is held on in two places. The hand welder is quick at that; without one it
 * takes bolts, and those take three times as long. So does a steel beam, a hull plate or a copper pipe as it comes out of the workshop, which has
 * to be cut and bent on the spot; 📜 what a SHEET ROLLER and a PIPE BENDER make of them fits.
 *
 * Pure. Pinned by handFitting.test.ts.
 */

import type { BuildUnit } from './buildUnits';
import type { CargoKind } from './cargo';
import { FITTERS, goesAs, isMadeToFit, type FitKind } from './fitKinds';
import { asEnd, type HoseEnd } from './hoseLine';
import type { MaterialKind } from './moduleBuild';
import { quickly } from './skills';

/** So many parts at a time. */
export const MOST_PARTS = 4;
/** A part in somebody's paws, with the crate that it is out of. */
export interface InHand { kind: FitKind; crate: string }
/** What a crate has of a kind. */
export interface InStock extends InHand { units: number }

/** Which part of the module each that they have goes into next: the first of its material that nobody has fitted, or null while there is none. */
export function placesFor(open: readonly BuildUnit[], has: ReadonlyArray<{ kind: CargoKind }>): Array<BuildUnit | null> {
  const left = [...open];
  return has.map(({ kind }) => {
    const i = left.findIndex((unit) => unit.kind === goesAs(kind));
    return i < 0 ? null : left.splice(i, 1)[0];
  });
}

/** What of a material goes onto a module, the best first: what was made to fit it. */
export const fittersOf = (kind: MaterialKind): readonly FitKind[] => FITTERS[kind];

/**
 * What to take next, `next` being all parts that are still to be fitted, in order: as many as they can carry, with what they `has` already. What
 * the `others` have with them is theirs, though it is still in its crate by the records, and so are the places that it goes into.
 */
export function toTake(next: readonly BuildUnit[], stock: readonly InStock[], has: readonly InHand[], others: readonly CargoKind[] = []): InHand[] {
  const left = new Map(stock.map((one) => [`${one.crate} ${one.kind}`, one.units]));
  const isOut = ({ crate, kind }: InHand): void => void left.set(`${crate} ${kind}`, (left.get(`${crate} ${kind}`) ?? 0) - 1);
  has.forEach(isOut);
  const spare = (kind: FitKind): number => stock.reduce((sum, one) => sum + (one.kind === kind ? left.get(`${one.crate} ${one.kind}`)! : 0), 0) - others.filter((one) => one === kind).length;
  const taken: InHand[] = [];
  const going = new Set(placesFor(next, [...has, ...others.map((kind) => ({ kind }))]).flatMap((unit) => (unit ? [unit.no] : [])));
  for (const { no, kind } of next) {
    if (has.length + taken.length >= MOST_PARTS) break;
    if (going.has(no)) continue;
    const found = fittersOf(kind).filter((fits) => spare(fits) > 0).flatMap((fits) => stock.filter((one) => one.kind === fits && left.get(`${one.crate} ${one.kind}`)! > 0))[0];
    if (!found) continue;
    const one = { kind: found.kind, crate: found.crate };
    isOut(one);
    taken.push(one);
  }
  return taken;
}

/** How hard the thrusters push somebody who carries so many, 1 with none. */
export const pushWith = (parts: number): number => 1 / (1 + 0.12 * parts);

/** In so many places each part is held on. */
export const SPOTS = 2;
const EACH_S = 2;
const LONGER = 2;
/** How long each of them takes, s, for somebody with so much ASSEMBLY. */
export const spotSeconds = (kind: CargoKind, welder: boolean, level: number): number =>
  quickly(EACH_S * (1 + (isMadeToFit(kind) ? 0 : LONGER) + (welder ? 0 : LONGER)), level);

/** A part that is held in its place, and how far each of its spots is, 0 to 1. */
export interface Fitting {
  no: number;
  part: InHand;
  /** How long each spot takes, s. */
  each: number;
  done: number[];
}
export const fitting = (no: number, part: InHand, each: number, spots = SPOTS): Fitting => ({ no, part, each, done: Array.from({ length: spots }, () => 0) });
export const nextSpot = ({ done }: Fitting): number => done.findIndex((one) => one < 1);
export const isHeld = (one: Fitting): boolean => nextSpot(one) < 0;
/** They work on one of its spots for so long. True once that is done. */
export function workAt(one: Fitting, spot: number, dt: number): boolean {
  const before = one.done[spot];
  if (before === undefined || before >= 1) return false;
  one.done[spot] = Math.min(1, before + dt / one.each);
  return one.done[spot] >= 1;
}

/** What the others in the room are told of it: what one carries, and the part that they are fitting, with the job, and with the hand welder or bolts.
 *  🪢 And the hose that they have with them (hoseOutside.ts), with the port that its other end is on. */
export interface FitSaid { kinds: FitKind[]; at?: { job: string; no: number; welds?: true }; hose?: { from?: HoseEnd } }
const TEXT = 300;
/** …as it is read: anybody may have written that. */
export function asFitSaid(raw: unknown): FitSaid | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { kinds, at, hose } = raw as { kinds?: unknown; at?: unknown; hose?: unknown };
  if (!Array.isArray(kinds) || kinds.length > MOST_PARTS) return null;
  const known = kinds.filter((kind): kind is FitKind => typeof kind === 'string' && goesAs(kind as CargoKind) !== undefined);
  const { job, no, welds } = (typeof at === 'object' && at !== null ? at : {}) as { job?: unknown; no?: unknown; welds?: unknown };
  const isAt = typeof job === 'string' && job.length > 0 && job.length <= TEXT && typeof no === 'number' && Number.isInteger(no) && no >= 0;
  const isHose = typeof hose === 'object' && hose !== null;
  const from = isHose ? asEnd((hose as { from?: unknown }).from) : null;
  return known.length > 0 || isAt || isHose ? { kinds: known, ...(isAt && { at: { job, no, ...(welds === true && { welds }) } }), ...(isHose && { hose: from ? { from } : {} }) } : null;
}
