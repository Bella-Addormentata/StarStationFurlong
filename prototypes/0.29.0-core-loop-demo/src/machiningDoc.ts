/**
 * ⚙️ `machining` map binding: for each LATHE and MILL in the room, by its name in the layout, which part it is set up for (`part:`), what
 * somebody is making at it (`job:`), and how far that is (`stage:`), which is written again each time that they lift the tool. The metal
 * blocks for it are in a crate of its own (loadsDoc.ts).
 *
 * Rebinds per join from main.ts.
 */

import type * as Y from 'yjs';
import { NEW_STAGE, asMetalJob, asMetalStage, isMetalPart, type MetalJob, type MetalPart, type MetalStage } from './machining';

let boundDoc: Y.Doc | null = null;
/** (Read anew only after something changed: it is asked for in every frame.) */
let read = new Map<string, unknown>();

export function bindMachiningDoc(doc: Y.Doc): void {
  boundDoc = doc;
  read = new Map();
  doc.getMap('machining').observe(() => { read = new Map(); });
}
const docAlive = (): boolean => boundDoc !== null && (boundDoc as { isDestroyed?: boolean }).isDestroyed !== true;

function said<T>(key: string, as: (value: unknown) => T): T {
  if (!docAlive()) return as(undefined);
  if (!read.has(key)) read.set(key, as(boundDoc!.getMap('machining').get(key)));
  return read.get(key) as T;
}
function say(key: string, value: unknown): void {
  if (!docAlive()) return;
  const map = boundDoc!.getMap('machining');
  if (value !== null) map.set(key, value);
  else if (map.has(key)) map.delete(key);
}

export const setUpFor = (machine: string): MetalPart | null => said(`part:${machine}`, (value) => (isMetalPart(value) ? value : null));
export const noteSetUp = (machine: string, part: MetalPart): void => say(`part:${machine}`, part);

export interface OnMetal { job: MetalJob; stage: MetalStage }
export const metalJobAt = (machine: string): MetalJob | null => said(`job:${machine}`, asMetalJob);
/** The same objects for as long as nothing changes. */
export function metalAt(machine: string): OnMetal | null {
  const job = metalJobAt(machine);
  return job && { job, stage: said(`stage:${machine}`, asMetalStage) };
}
export function noteMetalJob(machine: string, job: MetalJob | null): void {
  say(`stage:${machine}`, job && NEW_STAGE);
  say(`job:${machine}`, job);
}
export const noteMetalStage = (machine: string, stage: MetalStage): void => say(`stage:${machine}`, stage);

/** The machines that somebody makes something at, also those that are gone. */
export const metalAtWork = (): string[] => (docAlive() ? [...boundDoc!.getMap('machining').keys()].filter((key) => key.startsWith('job:')).map((key) => key.slice('job:'.length)).filter((machine) => metalJobAt(machine)) : []);
