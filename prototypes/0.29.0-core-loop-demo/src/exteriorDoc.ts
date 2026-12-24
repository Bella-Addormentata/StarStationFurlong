/**
 * 🧲 Exterior attachments sync (#65 exterior view)
 *
 * What is mounted on the outside of the module by the construction robots:
 * 🛢️ fuel tanks (issue 500, hullTank.ts) and ☀️ solar panels (hullPanel.ts).
 * One room-doc Y.Map `exterior`, one key to a side of the hull, whichever of
 * the two is there, so that two players' games never put one of each on it:
 * `tank:<side>`, as v0.58.0 has it, which reads the tanks and leaves the rest
 * alone. The robots put them there and take them off (moduleBuildDoc.ts
 * finishModuleBuild).
 *
 * The first solar panels of the game were in this map too, in four roof slots
 * ('0' to '3'). No hull has shown them since it is an octagon, and nothing
 * reads them any more.
 */

import * as Y from 'yjs';
import { placeNow, withMeasure } from './floorPlanDoc';
import { isPanel } from './hullFitting';
import { isHullPanel, type HullPanel } from './hullPanel';
import { SURFACES, type HullSurface } from './hullSection';
import { fromKept, isHullTank, toKept, type HullTank } from './hullTank';
import { isMaterials, type Materials } from './moduleBuild';
import { movedWindow } from './roomShift';

let boundDoc: Y.Doc | null = null;
let exteriorMap: Y.Map<unknown> | null = null;
const listeners = new Set<() => void>();

function notify(): void {
  for (const l of [...listeners]) {
    try { l(); } catch (e) { console.error('[exterior] listener threw:', e); }
  }
}

export function bindExteriorDoc(doc: Y.Doc): void {
  boundDoc = doc;
  exteriorMap = doc.getMap('exterior');
  exteriorMap.observe(() => notify());
  notify();
}

export function subscribeExterior(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function docAlive(): boolean {
  return boundDoc !== null && !(boundDoc as { isDestroyed?: boolean }).isDestroyed && exteriorMap !== null;
}

/** What is kept with each of them: what it was built of, and by which job.
 *  The materials are out of the room's for as long as the record is here, and
 *  back when it is not (moduleBuildDoc.ts counts it so): whatever two players
 *  do to a side before they hear of each other, what is there in the end is
 *  paid for, and nothing else. */
interface Paid {
  took: Materials;
  /** The job that put it there (moduleBuild.ts jobIdOf). */
  job: string;
}

export type MountedTank = HullTank & Paid;
export type MountedPanel = HullPanel & Paid;
export type Mounted = MountedTank | MountedPanel;

const sideKey = (side: HullSurface) => `tank:${side}`;
const MAX_JOB = 256;

/** Shape guard: one of them as a peer wrote it. */
function isMounted(v: unknown): v is Mounted {
  if (!isHullTank(v) && !isHullPanel(v)) return false;
  const { took, job } = v as Partial<Mounted>;
  return isMaterials(took) && typeof job === 'string' && job.length <= MAX_JOB;
}

/** The tanks and panels on the module of any room's doc, in the order of its
 *  sides. */
export function fittingsIn(doc: Y.Doc): Mounted[] {
  const map = doc.getMap('exterior');
  return SURFACES.flatMap((side) => {
    const kept = fromKept(map.get(sideKey(side)));
    return isMounted(kept) && kept.side === side ? [placeNow(doc, kept, movedWindow)] : [];
  });
}

/** The fuel tanks alone. */
export const tanksIn = (doc: Y.Doc): MountedTank[] => fittingsIn(doc).filter((f): f is MountedTank => !isPanel(f));

/** The tanks and panels on this room's module… */
export function readFittings(): Mounted[] {
  return docAlive() ? fittingsIn(boundDoc!) : [];
}

/** …its fuel tanks… */
export const readHullTanks = (): MountedTank[] => (docAlive() ? tanksIn(boundDoc!) : []);

/** …and its solar panels. */
export const readHullPanels = (): MountedPanel[] => readFittings().filter((f): f is MountedPanel => isPanel(f));

export function putOnHull(doc: Y.Doc, mounted: Mounted): void {
  doc.getMap('exterior').set(sideKey(mounted.side), withMeasure(doc, isPanel(mounted) ? mounted : toKept(mounted)));
}

/** Take this one off its side, and no other one that is there by now. */
export function takeOffHull(doc: Y.Doc, { side, job }: Pick<Mounted, 'side' | 'job'>): void {
  const map = doc.getMap('exterior');
  const kept = fromKept(map.get(sideKey(side)));
  if (isMounted(kept) && kept.job === job) map.delete(sideKey(side));
}
