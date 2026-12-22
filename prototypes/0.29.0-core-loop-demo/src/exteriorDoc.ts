/**
 * ☀️ Exterior attachments sync (#65 exterior view)
 *
 * Items mounted OUTSIDE the module hull — v1: solar panels in four roof
 * slots. One room-doc Y.Map `exterior`, keyed by slot ('0'..'3'), records
 * `{ kind: 'solar' }`. Same discipline as furnitureDoc: rebind per join,
 * owner-gated writes (UI side), shape-checked reads, observers drive the
 * exterior-view rebuild. More kinds (antennas, dishes, radiators) later.
 *
 * 🛢️ The same map has the fuel tanks on the hull (issue 500, hullTank.ts), one
 * key to a side: `tank:<side>`. The construction robots put them there and
 * take them off (moduleBuildDoc.ts finishModuleBuild).
 */

import * as Y from 'yjs';
import { placeNow, withMeasure } from './floorPlanDoc';
import { SURFACES, type HullSurface } from './hullSection';
import { isHullTank, type HullTank } from './hullTank';
import { isMaterials, type Materials } from './moduleBuild';
import { movedWindow } from './roomShift';

export type ExteriorKind = 'solar';
export const EXTERIOR_SLOTS = ['0', '1', '2', '3'] as const;

export interface ExteriorRecord {
  kind: ExteriorKind;
}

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

function isRecord(v: unknown): v is ExteriorRecord {
  return !!v && typeof v === 'object' && (v as ExteriorRecord).kind === 'solar';
}

/** Snapshot slot → record (malformed entries skipped). */
export function readExterior(): Map<string, ExteriorRecord> {
  const out = new Map<string, ExteriorRecord>();
  if (!docAlive()) return out;
  for (const slot of EXTERIOR_SLOTS) {
    const v = exteriorMap!.get(slot);
    if (isRecord(v)) out.set(slot, v);
  }
  return out;
}

/** First empty roof slot, or null when full. */
export function nextFreeExteriorSlot(): string | null {
  const taken = readExterior();
  for (const slot of EXTERIOR_SLOTS) if (!taken.has(slot)) return slot;
  return null;
}

/** Owner UI: mount an item (record) or clear a slot (null). */
export function writeExteriorSlot(slot: string, record: ExteriorRecord | null): void {
  if (!docAlive() || !(EXTERIOR_SLOTS as readonly string[]).includes(slot)) return;
  boundDoc!.transact(() => {
    if (record) exteriorMap!.set(slot, record);
    else exteriorMap!.delete(slot);
  });
}

// ── 🛢️ Fuel tanks ───────────────────────────────────────────────────────────

/** A tank on the hull, and what it was built of. That is out of the room's
 *  materials for as long as the record is here, and back when it is not
 *  (moduleBuildDoc.ts counts it so): whatever two players do to a side before
 *  they hear of each other, the tank that is there in the end is paid for, and
 *  no other. */
export interface MountedTank extends HullTank {
  took: Materials;
  /** The job that put it there (moduleBuild.ts jobIdOf). */
  job: string;
}

const tankKey = (side: HullSurface) => `tank:${side}`;
const MAX_JOB = 256;

/** Shape guard: a tank as a peer wrote it. */
function isMountedTank(v: unknown): v is MountedTank {
  if (!isHullTank(v)) return false;
  const { took, job } = v as Partial<MountedTank>;
  return isMaterials(took) && typeof job === 'string' && job.length <= MAX_JOB;
}

/** The fuel tanks on the module of any room's doc, in the order of its sides. */
export function tanksIn(doc: Y.Doc): MountedTank[] {
  const map = doc.getMap('exterior');
  return SURFACES.flatMap((side) => {
    const kept = map.get(tankKey(side));
    return isMountedTank(kept) && kept.side === side ? [placeNow(doc, kept, movedWindow)] : [];
  });
}

/** The fuel tanks on this room's module. */
export function readHullTanks(): MountedTank[] {
  return docAlive() ? tanksIn(boundDoc!) : [];
}

export function putTankIn(doc: Y.Doc, tank: MountedTank): void {
  doc.getMap('exterior').set(tankKey(tank.side), withMeasure(doc, tank));
}

/** Take this tank off its side, and no other one that is there by now. */
export function dropTankIn(doc: Y.Doc, { side, job }: Pick<MountedTank, 'side' | 'job'>): void {
  const map = doc.getMap('exterior');
  const kept = map.get(tankKey(side));
  if (isMountedTank(kept) && kept.job === job) map.delete(tankKey(side));
}
