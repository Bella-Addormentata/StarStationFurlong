/**
 * ✂️ `sewing` map binding: what lies on each SEWING BENCH in the room (sewing.ts), by the bench's name in the layout, and
 * under another name how far that is, which is written again with each piece that is cut and each seam.
 *
 * Rebinds per join from main.ts.
 */

import * as Y from 'yjs';
import { asSewing, asStage, type Sewing, type Stage } from './sewing';

export interface OnBench { sewing: Sewing; stage: Stage }

let boundDoc: Y.Doc | null = null;
let all: ReadonlyMap<string, OnBench> | null = null;
const STAGE = 'stage:';

export function bindSewingDoc(doc: Y.Doc): void {
  boundDoc = doc;
  all = null;
  doc.getMap('sewing').observe(() => { all = null; });
}
const docAlive = (): boolean => boundDoc !== null && (boundDoc as { isDestroyed?: boolean }).isDestroyed !== true;

/** What is on the benches of this room. The same object for as long as nothing changes. */
export function sewings(): ReadonlyMap<string, OnBench> {
  if (!docAlive()) return new Map();
  const map = boundDoc!.getMap('sewing');
  return (all ??= new Map([...map.entries()].flatMap(([bench, value]): Array<[string, OnBench]> => {
    const sewing = bench.startsWith(STAGE) ? null : asSewing(value);
    return sewing ? [[bench, { sewing, stage: asStage(map.get(STAGE + bench), sewing) }]] : [];
  })));
}
export const sewingAt = (bench: string): OnBench | null => sewings().get(bench) ?? null;

export function noteSewing(bench: string, one: Sewing | null): void {
  if (!docAlive()) return;
  const map = boundDoc!.getMap('sewing');
  map.delete(STAGE + bench);
  if (one) map.set(bench, one);
  else map.delete(bench);
}
export function noteStage(bench: string, stage: Stage): void {
  if (docAlive()) boundDoc!.getMap('sewing').set(STAGE + bench, stage);
}

/** The rolls that lie on a bench: they are nobody's to put out. */
export const rollsOnBenches = (): ReadonlySet<string> => new Set([...sewings().values()].map(({ sewing }) => sewing.roll));

/** ⚙️ What a FABRIC CUTTER in this room is at, and on which bench that is. */
export function cuttingAt(cutter: string): { bench: string; on: OnBench } | null {
  for (const [bench, on] of sewings()) if (on.stage.cutter?.id === cutter) return { bench, on };
  return null;
}
