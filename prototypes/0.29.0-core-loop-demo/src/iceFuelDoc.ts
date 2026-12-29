/**
 * 🧊⛽ `iceFuel` map binding — the fuel that was made of ice for this module's
 * tanks (iceFuel.ts).
 *
 *   `pack:<pack>`       → all the fuel ever made here of ice out of that player's pack
 *   `pack:<pack>.water` → 💧 …and that this player made of the water in the tanks
 *
 * It is a meter of the tanks that adds (shipDoc.ts FuelDrawMeter): the level is
 * never written to put it in. So ice from two players at once both counts, and so
 * does ice beside a DEPART from another game.
 *
 * It counts the fuel and not the ice, so that a version that makes more or less
 * of the ice changes nothing about what is in the tanks. A player's own pack
 * keeps the count of what it brought where, and `pack:` follows it
 * (iceFuelHere.ts), as with the water (waterDoc.ts). 💧 So does what its player made
 * of the water, which is written together with how much water that was.
 *
 * Rebinds per join from main.ts, right after shipDoc, whose tanks it fills.
 */

import type * as Y from 'yjs';
import { FUEL_METER_MAX, setFuelDrawMeter } from './shipDoc';

const METER = 'ice';
/** Nobody ever brings as much. */
const MAX_FUEL = 1e9;

const isFuel = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n > 0 && n <= MAX_FUEL;

let boundDoc: Y.Doc | null = null;
let made: number | null = null;
const listeners = new Set<() => void>();

const docAlive = (): boolean => boundDoc !== null && (boundDoc as { isDestroyed?: boolean }).isDestroyed !== true;

export function bindIceFuelDoc(doc: Y.Doc): void {
  boundDoc = doc;
  made = null;
  doc.getMap('iceFuel').observe(() => {
    if (boundDoc !== doc) return;
    made = null;
    for (const listener of [...listeners]) listener();
  });
  setFuelDrawMeter(METER, {
    adds: true,
    read: iceFuelMade,
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  });
}

/** All the fuel ever made of ice here. */
export function iceFuelMade(): number {
  if (!docAlive()) return 0;
  made ??= iceFuelMadeIn(boundDoc!);
  return made;
}

/** …in the module that this is a copy of. Every entry is walked: these maps are in
 *  another order in another game, so a walk that left off somewhere would leave
 *  out somebody else's ice there. */
export function iceFuelMadeIn(doc: Y.Doc): number {
  let all = 0;
  for (const [key, fuel] of doc.getMap('iceFuel').entries()) {
    if (key.startsWith('pack:') && isFuel(fuel)) all += fuel;
  }
  // (More than a meter reads would count as none.)
  return Math.min(all, FUEL_METER_MAX);
}

/** How much of it the module has down for one pack. */
export function iceFuelOf(pack: string): number {
  const fuel = docAlive() ? boundDoc!.getMap('iceFuel').get(`pack:${pack}`) : 0;
  return isFuel(fuel) ? fuel : 0;
}

/** Note all the fuel ever made here of the ice out of one pack, as the pack has
 *  it: written when the module has it down as less. */
export function noteIceFuel(pack: string, fuel: number): void {
  if (docAlive() && fuel > iceFuelOf(pack)) boundDoc!.getMap('iceFuel').set(`pack:${pack}`, fuel);
}
