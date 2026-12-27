/**
 * 🏢 ventures — peer-written record hardening (#143)
 *
 * `ventureRecord()` is both the read boundary AND the ingest point: a hostile
 * peer writes the `venture` map directly, bypassing writeVentureLink /
 * refreshVentureLink entirely. These cases drive it the same way — direct map
 * writes, no helpers — so they exercise the path an attacker actually takes.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import {
  bindVentures,
  detachOfficeRecord,
  isVentureShareholder,
  refreshVentureLink,
  removeVentureLink,
  upsertVentureLedger,
  ventureIn,
  ventureLedger,
  ventureRecord,
  writeVentureLink,
  type VentureLedgerEntry,
} from './ventures';

/** vitest runs in node here, so the ledger's localStorage needs a shim. */
const store = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => { store.set(k, v); },
  removeItem: (k: string) => { store.delete(k); },
  clear: () => { store.clear(); },
};

const ATTACKER = 'AAAAattackerpub';
const OWNER = 'BBBBrealownerpub';
const HOUR = 60 * 60 * 1000;

let doc: Y.Doc;

beforeEach(() => {
  doc = new Y.Doc();
  bindVentures(doc);
  store.clear();
});

/** Write the venture map directly, as a modified peer would. */
function plant(rec: Record<string, unknown>): void {
  doc.getMap('venture').set('v', rec);
}

function link(snapshotAt: number, shares: Record<string, number>): Record<string, unknown> {
  return {
    id: 'v1', name: 'Acme', foundedAt: 0, founderPub: '', founderName: '',
    totalShares: 100, shares, holderNames: {},
    officeRoomId: 'module-office', snapshotAt,
  };
}

function ledgerEntry(capSeenAt: number, shares: Record<string, number>): VentureLedgerEntry {
  return {
    id: 'v1', name: 'Acme', officeRoomId: 'module-office',
    myShares: 100, totalShares: 100, lastSeenAt: Date.now(),
    shares, holderNames: {}, capSeenAt,
  };
}

describe('snapshotAt bounds (#143)', () => {
  it('refuses a record stamped far beyond our clock', () => {
    plant(link(8.64e15, { [ATTACKER]: 100 }));
    expect(ventureRecord()).toBeNull();
  });

  it('grants no owner-equivalence from a refused record', () => {
    plant(link(8.64e15, { [ATTACKER]: 100 }));
    // Without this, isLocalPlayerRoomOwner's third branch fires for the attacker.
    expect(isVentureShareholder(ATTACKER)).toBe(false);
  });

  it('accepts an ordinary stamp', () => {
    plant(link(Date.now() - 60_000, { [OWNER]: 100 }));
    expect(ventureRecord()?.shares).toEqual({ [OWNER]: 100 });
  });

  it('reads the record of another room by the same rules', () => {
    const other = new Y.Doc();
    expect(ventureIn(other)).toBeNull();
    other.getMap('venture').set('v', link(Date.now() - 60_000, { [OWNER]: 40 }));
    expect(ventureIn(other)?.shares).toEqual({ [OWNER]: 40 });
    expect([isVentureShareholder(OWNER, ventureIn(other)), isVentureShareholder(OWNER), isVentureShareholder('nobody', ventureIn(other))]).toEqual([true, false, false]);
    other.getMap('venture').set('v', link(Date.now() + 365 * 86_400_000, { [OWNER]: 40 }));
    expect(ventureIn(other)).toBeNull();
  });

  it('tolerates honest clock skew inside the window', () => {
    plant(link(Date.now() + HOUR, { [OWNER]: 100 }));
    expect(ventureRecord()).not.toBeNull();
  });

  it('refuses just outside the window', () => {
    plant(link(Date.now() + 7 * HOUR, { [OWNER]: 100 }));
    expect(ventureRecord()).toBeNull();
  });

  it('leaves an office record (no snapshotAt) unaffected by the bound', () => {
    plant({
      id: 'v1', name: 'Acme', foundedAt: 0, founderPub: '', founderName: '',
      totalShares: 100, shares: { [OWNER]: 100 }, holderNames: {},
    });
    expect(ventureRecord()).not.toBeNull();
    expect(ventureRecord()?.snapshotAt).toBeUndefined();
  });
});

describe('the refresh path is no longer pinnable (#143)', () => {
  it('a refused record reads as unchartered, so writeVentureLink is the repair path', () => {
    plant(link(8.64e15, { [ATTACKER]: 100 }));
    expect(ventureRecord()).toBeNull();
    // refresh cannot repair it — its own guard needs a readable link first...
    expect(refreshVentureLink(ledgerEntry(Date.now(), { [OWNER]: 100 }))).toBe(false);
    // ...but the room now reads as unchartered, so the write path is open.
    expect(writeVentureLink(ledgerEntry(Date.now(), { [OWNER]: 100 }))).toBe(true);
    expect(ventureRecord()?.shares).toEqual({ [OWNER]: 100 });
  });

  it('still refuses a genuinely older refresh against a valid link', () => {
    plant(link(Date.now(), { [OWNER]: 100 }));
    expect(refreshVentureLink(ledgerEntry(Date.now() - 60_000, { [ATTACKER]: 100 }))).toBe(false);
    expect(ventureRecord()?.shares).toEqual({ [OWNER]: 100 });
  });

  it('accepts a newer refresh against a valid link', () => {
    plant(link(Date.now() - 60_000, { [ATTACKER]: 100 }));
    expect(refreshVentureLink(ledgerEntry(Date.now(), { [OWNER]: 100 }))).toBe(true);
    expect(ventureRecord()?.shares).toEqual({ [OWNER]: 100 });
  });
});

describe('a planted office record has a repair path (#142)', () => {
  /** The attack: an office record is a venture record with NO snapshotAt. */
  function plantOffice(shares: Record<string, number>): void {
    plant({
      id: 'v1', name: 'Acme', foundedAt: 0, founderPub: ATTACKER,
      founderName: 'attacker', totalShares: 100, shares, holderNames: {},
      officeRoomId: 'module-office',
    });
  }

  it('is exactly what removeVentureLink refuses — the hole #142 reported', () => {
    plantOffice({ [ATTACKER]: 100 });
    expect(ventureRecord()).not.toBeNull();
    // This is the pre-fix state: the only detach path bails on an office
    // record, so the planted one could not be removed through the UI at all.
    expect(removeVentureLink()).toBe(false);
    expect(ventureRecord()).not.toBeNull();
  });

  it('detachOfficeRecord removes it', () => {
    plantOffice({ [ATTACKER]: 100 });
    expect(detachOfficeRecord()).toBe(true);
    expect(ventureRecord()).toBeNull();
  });

  it('clears the owner-equivalence the planted record was granting', () => {
    plantOffice({ [ATTACKER]: 100 });
    // The whole point of the attack: isLocalPlayerRoomOwner's venture branch.
    expect(isVentureShareholder(ATTACKER)).toBe(true);
    detachOfficeRecord();
    expect(isVentureShareholder(ATTACKER)).toBe(false);
  });

  it('is ungated — any peer may call it, by design', () => {
    // No identity is passed in and none is consulted. Stated as a test so the
    // day someone adds a gate, this fails and they have to read why (#142).
    plantOffice({ [OWNER]: 100 });
    expect(detachOfficeRecord()).toBe(true);
  });

  it('refuses a property LINK — those keep removeVentureLink and its gate', () => {
    plant(link(Date.now(), { [OWNER]: 100 }));
    expect(detachOfficeRecord()).toBe(false);
    expect(ventureRecord()).not.toBeNull();
    expect(removeVentureLink()).toBe(true);   // ...the link path still works
    expect(ventureRecord()).toBeNull();
  });

  it('is a no-op on an unchartered room', () => {
    expect(detachOfficeRecord()).toBe(false);
  });

  it('also drops the venture from the personal ledger', () => {
    // Deleting only the doc record left the fabricated venture in the victim's
    // VENTURES list. syncVentureLedgerFromCurrentRoom cannot clean up after the
    // fact — it returns early once ventureRecord() is null (main.ts:2810).
    upsertVentureLedger(ledgerEntry(Date.now(), { [OWNER]: 100 }));
    expect(ventureLedger().some((e) => e.id === 'v1')).toBe(true);

    plantOffice({ [OWNER]: 100 });
    expect(detachOfficeRecord()).toBe(true);
    expect(ventureLedger().some((e) => e.id === 'v1')).toBe(false);
  });

  it('kills the ADD THIS MODULE path that re-propagates a forged cap table', () => {
    // The stale entry was not merely cosmetic: `add-property` reads it
    // (main.ts: `ventureLedger().find(...)`) and writeVentureLink would stamp
    // the forged cap table into a room the victim genuinely owns.
    upsertVentureLedger(ledgerEntry(Date.now(), { [ATTACKER]: 100 }));
    plantOffice({ [ATTACKER]: 100 });
    detachOfficeRecord();

    const stale = ventureLedger().find((e) => e.id === 'v1');
    expect(stale).toBeUndefined();  // nothing left for add-property to find
  });

  it('leaves OTHER ventures in the ledger alone', () => {
    upsertVentureLedger(ledgerEntry(Date.now(), { [OWNER]: 100 }));
    upsertVentureLedger({ ...ledgerEntry(Date.now(), { [OWNER]: 50 }), id: 'v2', name: 'Other' });

    plantOffice({ [OWNER]: 100 });
    detachOfficeRecord();

    const ids = ventureLedger().map((e) => e.id);
    expect(ids).not.toContain('v1');
    expect(ids).toContain('v2');
  });

  it('a property LINK detach does NOT touch the ledger', () => {
    // removeVentureLink casts one module out of a venture you remain part of —
    // dropping the ledger entry there would erase a venture you still hold.
    upsertVentureLedger(ledgerEntry(Date.now(), { [OWNER]: 100 }));
    plant(link(Date.now(), { [OWNER]: 100 }));
    expect(removeVentureLink()).toBe(true);
    expect(ventureLedger().some((e) => e.id === 'v1')).toBe(true);
  });
});

describe('a ledger poisoned before the upgrade self-heals (#143)', () => {
  it('drops an impossible capSeenAt while keeping the venture', () => {
    upsertVentureLedger(ledgerEntry(8.64e15, { [ATTACKER]: 100 }));
    const [entry] = ventureLedger();
    expect(entry).toBeDefined();
    expect(entry.id).toBe('v1');            // the venture is real...
    expect(entry.capSeenAt).toBe(0);        // ...only its freshness claim was not
  });

  it('leaves an ordinary stamp untouched', () => {
    const now = Date.now();
    upsertVentureLedger(ledgerEntry(now, { [OWNER]: 100 }));
    expect(ventureLedger()[0].capSeenAt).toBe(now);
  });

  it('a zeroed stamp loses to any honest office visit', () => {
    upsertVentureLedger(ledgerEntry(8.64e15, { [ATTACKER]: 100 }));
    const prior = ventureLedger()[0];
    // This is the comparison syncVentureLedgerFromCurrentRoom makes at the
    // office (main.ts:2786). Before the fix, prior.capSeenAt beat every
    // Date.now() forever and the forged cap table was preserved.
    expect((prior.capSeenAt ?? 0) > Date.now()).toBe(false);
  });
});
