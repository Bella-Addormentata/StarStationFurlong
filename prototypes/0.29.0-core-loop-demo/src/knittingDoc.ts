/**
 * 🧶 `knitting` map binding: what each KNITTING MACHINE in the room is knitting (knitting.ts), by the machine's name in the
 * layout. It is written once, as somebody begins, and is gone as the box is put down or it is called off: how far it is
 * follows from when it was begun, the same in every game.
 *
 * Beside that, under `yarns:` and its name, is which yarn is on each of its four places. (How much of it there is goes by what
 * was put on it: loadsDoc.ts.)
 *
 * Rebinds per join from main.ts.
 */

import * as Y from 'yjs';
import { NO_YARNS, YARNS, type Loaded } from './knit';
import { asKnitting, type Knitting } from './knitting';
import { isYarn } from './yarn';

let boundDoc: Y.Doc | null = null;
let all: ReadonlyMap<string, Knitting> | null = null;

export function bindKnittingDoc(doc: Y.Doc): void {
  boundDoc = doc;
  all = null;
  doc.getMap('knitting').observe(() => { all = null; });
}
const docAlive = (): boolean => boundDoc !== null && (boundDoc as { isDestroyed?: boolean }).isDestroyed !== true;

/** What is being knitted in this room, by the machine. The same object for as long as nothing changes. */
export function knittings(): ReadonlyMap<string, Knitting> {
  if (!docAlive()) return new Map();
  return (all ??= new Map([...boundDoc!.getMap('knitting').entries()].flatMap(([machine, value]): Array<[string, Knitting]> => {
    const one = asKnitting(value);
    return one ? [[machine, one]] : [];
  })));
}
export const knittingAt = (machine: string): Knitting | null => knittings().get(machine) ?? null;

export function noteKnitting(machine: string, one: Knitting | null): void {
  if (!docAlive()) return;
  if (one) boundDoc!.getMap('knitting').set(machine, one);
  else boundDoc!.getMap('knitting').delete(machine);
}

const yarnsKey = (machine: string): string => `yarns:${machine}`;
/** Which yarn was put on each of its places last. */
export function placesOn(machine: string): Loaded {
  const four = docAlive() ? boundDoc!.getMap('knitting').get(yarnsKey(machine)) : null;
  return Array.isArray(four) && four.length === YARNS ? four.map((one) => (isYarn(one) ? one : null)) as unknown as Loaded : NO_YARNS;
}
export function notePlaces(machine: string, places: Loaded): void {
  if (docAlive()) boundDoc!.getMap('knitting').set(yarnsKey(machine), [...places]);
}

/** The boxes that are in a machine still: they are nobody's to put out. */
export const boxesInMachines = (): ReadonlySet<string> => new Set([...knittings().values()].map(({ box }) => box));
