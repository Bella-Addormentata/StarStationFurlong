/**
 * 🪢 `hoses` map binding: the hoses that players in space suits fitted to the ports of this module (hoseLine.ts).
 *
 *   `<id>`      → where its two ends are, what goes through it, which way, and whose it is; or that it was taken off, or that the tube to another
 *                 module has none along it yet
 *   `flow:<id>` → how often something went through it: only so that others see that somebody is at it (hoseFlow.ts)
 *
 * The module at its other end has the same in its own records, and whoever changes something tells both (hosesHere.ts). Where one of them could
 * not be told, whoever has both on the line next puts that right (hoseFlow.ts): what was said last stands.
 *
 * Rebinds per join from main.ts. Pinned by hosesHere.test.ts.
 */

import type * as Y from 'yjs';
import { readAllDoorsFrom } from './doorsDoc';
import { roomOf } from './ferryDoc';
import { asHoseRecord, doorHoseId, endOn, hangingOf, hoseNews, isForgotten, isLater, isOff, type Hose, type HoseRecord, type HoseWord } from './hoseLine';

/** Beside it is written down each time that something went through it (hoseFlow.ts), by this name. */
export const strokeKey = (id: string): string => `flow:${id}`;
/** More than there ever are in one. */
const MOST_READ = 256;

let boundDoc: Y.Doc | null = null;
const listeners = new Set<() => void>();
const isAlive = (doc: Y.Doc | null): doc is Y.Doc => doc !== null && (doc as { isDestroyed?: boolean }).isDestroyed !== true;

export function bindHosesDoc(doc: Y.Doc): void {
  boundDoc = doc;
  doc.getMap('hoses').observe(() => {
    if (boundDoc !== doc) return;
    for (const listener of [...listeners]) listener();
  });
}
/** Told of every change to those of this module. */
export function subscribeHoses(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** All that the module of this doc has down, those that were taken off among it. */
export function hoseRecordsIn(doc: Y.Doc | null = boundDoc): HoseRecord[] {
  if (!isAlive(doc)) return [];
  const all: HoseRecord[] = [];
  let read = 0;
  for (const [id, value] of doc.getMap('hoses')) {
    if (++read > MOST_READ) break;
    const record = asHoseRecord(value);
    if (record?.id === id) all.push(record);
  }
  return all;
}
/** What the station hears of them: `room` is what the module is called. */
export function hoseNewsIn(doc: Y.Doc, room: string): HoseWord[] {
  const beside = [...readAllDoorsFrom(doc).values()].flatMap((door) => {
    const to = door.paired ? roomOf(door.connectedRoomAddress) : '';
    return to ? [doorHoseId(room, to)] : [];
  });
  // (That one of these isn't there is read by its name, however much else is down.)
  const bare = new Map(beside.flatMap((id) => {
    const record = asHoseRecord(doc.getMap('hoses').get(id));
    return record?.id === id ? [[id, record] as const] : [];
  }));
  return hoseNews([...bare.values(), ...hoseRecordsIn(doc).filter(({ id }) => !bare.has(id))], new Set(beside));
}
/** Those that are on it: `room` is what it is called. */
export const hosesOn = (room: string, doc: Y.Doc | null = boundDoc): Hose[] => hangingOf(hoseRecordsIn(doc)).filter((hose) => endOn(hose, room) !== null);

/** Write these down there, each of which it has no later word of; and forget what was taken off long ago. */
export function noteHoses(doc: Y.Doc | null, records: readonly HoseRecord[], now = Date.now()): void {
  if (!isAlive(doc) || records.length === 0) return;
  const has = new Map(hoseRecordsIn(doc).map((one) => [one.id, one]));
  // (Whatever the clocks say: one that is still on there comes off.)
  const news = records.filter((one) => isLater(one, has.get(one.id)) && !(isForgotten(one, now) && !has.has(one.id)));
  if (news.length === 0) return;
  doc.transact(() => {
    const map = doc.getMap('hoses');
    for (const one of news) {
      map.set(one.id, one);
      if (isOff(one)) map.delete(strokeKey(one.id));
    }
    for (const [id, one] of has) if (isForgotten(one, now)) map.delete(id);
  });
}
