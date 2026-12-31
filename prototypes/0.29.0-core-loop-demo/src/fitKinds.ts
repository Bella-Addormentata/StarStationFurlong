/**
 * 🧩 What is fitted to a module by hand (handFitHere.ts): a beam, a plate, a blanket or a pipe, 📜 or what players make of those on a SHEET ROLLER
 * or a PIPE BENDER (machining.ts), each in the place of one of them.
 *
 * Pure. Pinned by handFitting.test.ts.
 */

import { CARGO, type CargoKind, type PartKind } from './cargo';
import type { FormedPart } from './machining';
import type { MaterialKind } from './moduleBuild';

/** Which made part goes where so much of a building material does. Insulation is used as it comes. */
export const FORMED_OF: Readonly<Partial<Record<MaterialKind, FormedPart>>> = { beam: 'squaretube', plate: 'panel', copper: 'roundtube' };
/** What can be fitted, as crates have it. */
export type FitKind = PartKind | FormedPart;

const RAW = new Map(CARGO.flatMap(({ kind, part }): Array<[CargoKind, MaterialKind]> => (part ? [[kind, part]] : [])));
const MADE = new Map(Object.entries(FORMED_OF).map(([part, kind]) => [kind as CargoKind, part as MaterialKind]));

/** For which building material it counts on a module, or undefined if it is nothing for that. */
export const goesAs = (kind: CargoKind): MaterialKind | undefined => RAW.get(kind) ?? MADE.get(kind);
/** Is it one that was made to fit? (The others have to be cut and bent on the spot.) */
export const isMadeToFit = (kind: CargoKind): boolean => MADE.has(kind) || kind === 'insulation';

const fitters = (of: MaterialKind): FitKind[] => [...(FORMED_OF[of] ? [FORMED_OF[of]] : []), ...[...RAW].filter(([, part]) => part === of).map(([kind]) => kind as FitKind)];
/** All that go in the place of a building material, the best first. */
export const FITTERS: Readonly<Record<MaterialKind, readonly FitKind[]>> = { beam: fitters('beam'), plate: fitters('plate'), insulation: fitters('insulation'), copper: fitters('copper') };
