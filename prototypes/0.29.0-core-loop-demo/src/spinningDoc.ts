/**
 * 🧵 `spinning` map binding: for each SPINNING MACHINE in the room, by its name in the layout, the recipe that is on its
 * screen (`needs:`), how far its valves are open (`co2:`, `hydrogen:`), what it spins (`run:`), and what it spun last
 * (`last:`). What players put into it is in a crate of its own (loadsDoc.ts).
 *
 * Rebinds per join from main.ts.
 */

import type * as Y from 'yjs';
import { NO_GAS, asSpin, type Gases, type Spin } from './spinning';
import { MOST_SPOOLS, asMix, type Gas, type Mix } from './yarn';

let boundDoc: Y.Doc | null = null;
const listeners = new Set<() => void>();
/** (Read anew only after something changed: it is asked for in every frame.) */
let read = new Map<string, unknown>();

export function bindSpinningDoc(doc: Y.Doc): void {
  boundDoc = doc;
  read = new Map();
  doc.getMap('spinning').observe(() => {
    read = new Map();
    for (const listener of [...listeners]) listener();
  });
}
const docAlive = (): boolean => boundDoc !== null && (boundDoc as { isDestroyed?: boolean }).isDestroyed !== true;
export function subscribeSpinning(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function said<T>(key: string, as: (value: unknown) => T): T {
  if (!docAlive()) return as(undefined);
  if (!read.has(key)) read.set(key, as(boundDoc!.getMap('spinning').get(key)));
  return read.get(key) as T;
}
function say(key: string, value: unknown): void {
  if (!docAlive()) return;
  const map = boundDoc!.getMap('spinning');
  if (value !== null) map.set(key, value);
  else if (map.has(key)) map.delete(key);
}

/** The recipe that is on its screen, or null for none. */
export const needsAt = (machine: string): Mix | null => said(`needs:${machine}`, asMix);
export const noteNeeds = (machine: string, needs: Mix | null): void => say(`needs:${machine}`, needs);

const asMeasures = (value: unknown): number => (Number.isInteger(value) && (value as number) > 0 && (value as number) <= MOST_SPOOLS ? (value as number) : 0);
export const gasAt = (machine: string): Gases => (docAlive() ? { co2: said(`co2:${machine}`, asMeasures), hydrogen: said(`hydrogen:${machine}`, asMeasures) } : NO_GAS);
export const noteGas = (machine: string, gas: Gas, measures: number): void => say(`${gas}:${machine}`, measures || null);

export const spinAt = (machine: string): Spin | null => said(`run:${machine}`, asSpin);
export const lastSpin = (machine: string): Spin | null => said(`last:${machine}`, asSpin);
export function noteSpin(machine: string, one: Spin): void {
  say(`run:${machine}`, one);
}
/** It is done with that. */
export function noteSpun(machine: string, one: Spin): void {
  say(`run:${machine}`, null);
  say(`last:${machine}`, one);
}
/** All that are at work, also those that are gone. */
export const spins = (): ReadonlyMap<string, Spin> => (docAlive() ? new Map([...boundDoc!.getMap('spinning').keys()].filter((key) => key.startsWith('run:')).flatMap((key): Array<[string, Spin]> => {
  const [machine, one] = [key.slice('run:'.length), said(key, asSpin)];
  return one ? [[machine, one]] : [];
})) : new Map());
