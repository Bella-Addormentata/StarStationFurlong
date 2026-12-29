/**
 * 🚀 Companies as they were written into rooms before they had a signed book (companyBook.ts): one plain
 * record in the map `venture` of a room's doc (issue #68), which any share in it once opened the room by.
 *
 * Anybody in a room could write one, with whatever names and shares they liked (#142). So such a record
 * opens nothing any more. It is only read, so that whoever founded the company can sign its book out of it
 * (companyView.ts) and everybody keeps their shares.
 */

import type * as Y from 'yjs';
import { storageOf } from './playersHere';

export interface VentureRecord {
  id: string;
  name: string;
  founderPub: string;
  /** Whose the shares are, by their keys, and what those are called. */
  shares: Record<string, number>;
  holderNames: Record<string, string>;
  /** Its first room, where it was founded and its shares were given away. The other rooms only had a copy. */
  isOffice: boolean;
}

let map: Y.Map<unknown> | null = null;
const listeners = new Set<() => void>();

export function bindVentures(doc: Y.Doc): void {
  map = doc.getMap('venture');
  const tell = (): void => {
    for (const listener of [...listeners]) {
      try {
        listener();
      } catch (e) {
        console.error('[ventures] listener threw:', e);
      }
    }
  };
  map.observe(tell);
  tell();
}
export function subscribeVentures(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
const mapHere = (): Y.Map<unknown> | null => ((map?.doc as { isDestroyed?: boolean } | null | undefined)?.isDestroyed ? null : map);

/** The one in the room the player is in, if there is one that can be read. */
export function ventureRecord(): VentureRecord | null {
  const raw = mapHere()?.get('v') as (Partial<Record<keyof VentureRecord, unknown>> & { snapshotAt?: unknown }) | undefined;
  if (!raw || typeof raw.id !== 'string' || !raw.id || typeof raw.name !== 'string' || typeof raw.founderPub !== 'string') return null;
  if (typeof raw.shares !== 'object' || raw.shares === null) return null;
  const names = typeof raw.holderNames === 'object' && raw.holderNames !== null ? Object.entries(raw.holderNames) : [];
  return {
    id: raw.id,
    name: raw.name || 'Unnamed Venture',
    founderPub: raw.founderPub,
    shares: Object.fromEntries(Object.entries(raw.shares).filter(([key, shares]) => key && Number.isSafeInteger(shares) && (shares as number) > 0)),
    holderNames: Object.fromEntries(names.filter(([, name]) => typeof name === 'string')) as Record<string, string>,
    isOffice: raw.snapshotAt === undefined,
  };
}

/** Take it out of the room: its book is signed, or the room's owner has no use for it. */
export function removeVenture(): void {
  mapHere()?.delete('v');
}

// ── The ones the player had shares in, as their computer remembers them ──────

export interface OldStake {
  id: string;
  name: string;
  officeRoomId: string;
  myShares: number;
}
const KEY = 'ssf-venture-ledger';
const storage = storageOf();

export function oldStakes(): OldStake[] {
  try {
    const all: unknown = JSON.parse(storage.getItem(KEY) ?? '[]');
    if (!Array.isArray(all)) return [];
    return all.filter((one): one is OldStake => typeof one?.id === 'string' && typeof one.name === 'string' && typeof one.officeRoomId === 'string' && one.myShares > 0);
  } catch {
    return [];
  }
}
export function forgetStake(id: string): void {
  try {
    storage.setItem(KEY, JSON.stringify(oldStakes().filter((one) => one.id !== id)));
  } catch {
    /* it stays on the list */
  }
}
