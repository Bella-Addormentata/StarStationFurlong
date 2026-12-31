/**
 * 🧺 What is in a SPINNING MACHINE, or on a KNITTING MACHINE, for how it looks (spinnerBuild.ts, knitBuild.ts). loadsHere.ts
 * says that: the shapes of things know nothing of the docs of a room.
 */

import type { Cargo } from './cargo';
import { noOre } from './ore';

let read: (machine: string) => Cargo = noOre;
export function setLoadReader(reader: (machine: string) => Cargo): void {
  read = reader;
}

/** All that is in a machine. */
export const inMachine = (machine: string): Cargo => read(machine);
