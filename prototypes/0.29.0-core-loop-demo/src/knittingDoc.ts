/**
 * 🧶 `knitting` map binding: what each KNITTING MACHINE in the room is knitting (knitting.ts), by the machine's name in the
 * layout. It is written once, as somebody begins, and is gone as the box is put down or it is called off: how far it is
 * follows from when it was begun, the same in every game.
 *
 * Beside that, under `yarns:` and its name, are the yarns that somebody has loaded it with, for whoever comes next, too.
 *
 * Rebinds per join from main.ts.
 */

import * as Y from 'yjs';
import { YARNS_AT_FIRST, asYarns, type Yarns } from './knit';
import { asKnitting, type Knitting } from './knitting';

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
/** What colours the yarns on a machine are. The same object for as long as nobody loads it with others. */
export const yarnsOn = (machine: string): Yarns => (docAlive() ? asYarns(boundDoc!.getMap('knitting').get(yarnsKey(machine))) : null) ?? YARNS_AT_FIRST;
export function loadYarns(machine: string, yarns: Yarns): void {
  if (docAlive()) boundDoc!.getMap('knitting').set(yarnsKey(machine), [...yarns]);
}

/** The boxes that are in a machine still: they are nobody's to put out. */
export const boxesInMachines = (): ReadonlySet<string> => new Set([...knittings().values()].map(({ box }) => box));
