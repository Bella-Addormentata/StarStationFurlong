/**
 * ☀️ Exterior attachments sync (#65 exterior view)
 *
 * Items mounted OUTSIDE the module hull — v1: solar panels in four roof
 * slots. One room-doc Y.Map `exterior`, keyed by slot ('0'..'3'), records
 * `{ kind: 'solar' }`. Same discipline as furnitureDoc: rebind per join,
 * owner-gated writes (UI side), shape-checked reads, observers drive the
 * exterior-view rebuild. More kinds (antennas, dishes, radiators) later.
 *
 * 🎨 The same map holds the module's HULL SKIN under the key `skin` (a
 * hullSkin.ts id). It is not a roof slot, so readExterior and an older build
 * never see it. No record: the module wears DEFAULT_HULL_SKIN.
 */

import * as Y from 'yjs';
import { DEFAULT_HULL_SKIN, isHullSkinId, type HullSkinId } from './hullSkin';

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

/** 🎨 The hull skin's key in the `exterior` map (beside the roof slots). */
const SKIN_KEY = 'skin';

/** 🎨 The skin this module wears: its record, else the default. A malformed
 *  or unknown value (a peer's junk, or a newer build's skin) reads as the
 *  default too. */
export function readHullSkin(): HullSkinId {
  if (!docAlive()) return DEFAULT_HULL_SKIN;
  const v = exteriorMap!.get(SKIN_KEY);
  return isHullSkinId(v) ? v : DEFAULT_HULL_SKIN;
}

/** 🎨 Owner UI (EDIT HULL): paint the hull. Stored even when it is the
 *  default, so the choice stands if the default ever changes. */
export function writeHullSkin(skin: HullSkinId): void {
  if (!docAlive() || !isHullSkinId(skin)) return;
  boundDoc!.transact(() => {
    exteriorMap!.set(SKIN_KEY, skin);
  });
}
