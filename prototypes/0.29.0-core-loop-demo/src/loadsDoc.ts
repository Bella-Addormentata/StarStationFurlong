/**
 * 🧺 `loads` map binding: what players have put into the SPINNING MACHINES (spinning.ts), KNITTING MACHINES (knitting.ts), ⚙️ LATHES and
 * MILLS (machining.ts) in the room, by hand. That is in a crate that stands nowhere, and is nobody's to put out for as long as the machine has it.
 *
 * What the crate is called goes by the machine, so that two who put something in at the same moment put it into the same one.
 * Once all of that is out again the machine has another: the map says which by now, by the machine's name in the layout.
 *
 * Rebinds per join from main.ts.
 */

import * as Y from 'yjs';
import { readAllFurniture } from './furnitureDoc';
import type { FurnitureKind } from './furniture';
import { hash53 } from './hash53';
import { METAL_MACHINES } from './machining';
import { buildRoomId } from './moduleBuildDoc';

let boundDoc: Y.Doc | null = null;
export function bindLoadsDoc(doc: Y.Doc): void {
  boundDoc = doc;
}
const docAlive = (): boolean => boundDoc !== null && (boundDoc as { isDestroyed?: boolean }).isDestroyed !== true;

const roundOf = (machine: string): number => {
  const round = docAlive() ? boundDoc!.getMap('loads').get(machine) : 0;
  return Number.isSafeInteger(round) && (round as number) > 0 ? (round as number) : 0;
};
const nameOf = (machine: string, round: number): string => `crate-${hash53(JSON.stringify([buildRoomId(), machine, round]))}`;

/** The crate that has all that is in this machine just now. */
export const loadOf = (machine: string): string => nameOf(machine, roundOf(machine));
/** Note that there is something in it (so that it is known of, should the machine be gone one day)… */
export function noteLoaded(machine: string): void {
  if (docAlive() && !boundDoc!.getMap('loads').has(machine)) boundDoc!.getMap('loads').set(machine, 0);
}
/** …and that from now on it has another crate. */
export function nextLoad(machine: string): void {
  if (docAlive()) boundDoc!.getMap('loads').set(machine, roundOf(machine) + 1);
}

const LOADED: ReadonlySet<FurnitureKind> = new Set<FurnitureKind>(['spinning-machine', 'knitting-machine', ...METAL_MACHINES]);
/** The crates of all the machines that stand here: they are nobody's to put out. */
export const loadsHere = (): ReadonlySet<string> => new Set([...readAllFurniture()].filter(([, { kind }]) => LOADED.has(kind)).map(([id]) => loadOf(id)));
/** The machines that something was put into, but that are gone: with that in it, for all that anybody knows. */
export const loadsLeft = (): string[] => (docAlive() ? [...boundDoc!.getMap('loads').keys()].filter((id) => !LOADED.has(readAllFurniture().get(id)?.kind as FurnitureKind)) : []);
