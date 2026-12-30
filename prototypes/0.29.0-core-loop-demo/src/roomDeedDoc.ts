/**
 * 🔏 The signed deed of a room (roomDeed.ts) in the room's data, and what this
 * game remembers of it.
 *
 * The lines lie in the map `deed` of the room's doc, each under its own id, so
 * of two that were written at once neither is lost. Whoever is in the room can
 * still delete them, or write over the plain line that names the owner. So
 * each game remembers the deeds it has seen, goes by them, and puts right what
 * somebody changed (deedMender).
 *
 * The plain line stays: it has the owner's player id, for their name and for
 * games from before deeds. It decides nothing in a room that has a deed, nor in
 * one that must have one (isMadeRoomId).
 */
import * as Y from 'yjs';
import { sha256 } from '@noble/hashes/sha256';
import { getIdentityPub, hasStoredIdentity, signIdentity, verifyIdentityStrict } from './keypair';
import type { TransferOffer } from './offerBytes';
import { legacyOwnerMarker } from './roomOwner';
import {
  deedLineId, firstDeedLine, fitsRoomKey, isDeedKey, isMadeRoomId, madeRoomId, nextDeedLine, offeredDeed, readDeed, readDeedLine, roomSalt, signDeedLine, toRemember,
  type CompanyWord, type Deed, type DeedDraft, type DeedLine, type DeedMemory,
} from './roomDeed';

/** Lines by their id. */
export const DEED_MAP = 'deed';

// ── What this game remembers ────────────────────────────────────────────────

const KEY = 'ssf-room-deeds'; // [{ room, lines, from, over, takenBack, id }, …], seen last at the end

/** Past it the ones seen longest ago go, but for the player's own. */
const ROOMS_MAX = 200;
/** As many letters of the lines of one deed, for some forty changes of hands: else
 *  the owners of one room could fill the storage of all who visit it. */
const DEED_MAX = 16_000;

interface Remembered extends DeedMemory {
  room: string;
  /** The player id its owner had here. */
  id: string;
}

/** What storage would not take (it is full, or off), for this session. */
let unsaved: Remembered[] | null = null;

/** How often any of it changed, also by the game in another window. */
let changes = 0;
globalThis.window?.addEventListener?.('storage', ({ key }) => {
  if (key === KEY || key === null) changes += 1;
});

function remembered(): Remembered[] {
  if (unsaved) return unsaved;
  try {
    const all: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(all) ? all.filter((r): r is Remembered => typeof r?.room === 'string' && typeof r.id === 'string' && Array.isArray(r.lines)) : [];
  } catch {
    return [];
  }
}

const keptOf = (roomId: string): Remembered | undefined => remembered().find((r) => r.room === roomId);

function remember(seen: Remembered): void {
  const all = [...remembered().filter((r) => r.room !== seen.room), seen];
  const me = hasStoredIdentity() ? getIdentityPub() : ''; // asking a newcomer who they are would mint their key
  for (let i = 0; all.length > ROOMS_MAX && i < all.length; ) {
    if (all[i].lines[all[i].lines.length - 1]?.to === me) i += 1;
    else all.splice(i, 1);
  }
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
    unsaved = null;
  } catch {
    unsaved = all;
  }
  changes += 1;
}

// ── Whose a room is ─────────────────────────────────────────────────────────

/** What the books of companies say of the rooms that are theirs. (Told by companyBooks.ts, which asks here
 *  whose a room is.) */
let word: CompanyWord | undefined;
export function setCompanyWord(given: CompanyWord): void {
  word = given;
  changes += 1;
}
/** Another line was signed in one of them, or it is later now. */
export const companyWordChanged = (): void => void (changes += 1);

/** The owner's key as the room's plain lines have it: `roomInfo.owner` names a
 *  player whose `players` entry holds the key. Never for the legacy marker,
 *  which names no player (#141). */
export function plainOwnerKey(doc: Y.Doc): string | undefined {
  const owner = doc.getMap('roomInfo').get('owner');
  if (typeof owner !== 'string' || legacyOwnerMarker(owner)) return undefined;
  return keyOf(doc, owner);
}

function keyOf(doc: Y.Doc, playerId: string): string | undefined {
  const key = (doc.getMap('players').get(playerId) as { keyB64?: unknown } | undefined)?.keyB64;
  return typeof key === 'string' && key.length > 0 ? key : undefined;
}

/** Signatures looked at before, so that a room's changes cost one look each. */
const verdicts = new Map<string, boolean>();
const VERDICTS_MAX = 20_000;

export function verifyOnce(pub: string, bytes: Uint8Array, sig: string): boolean {
  const key = `${pub}|${sig}|${sha256(bytes).join()}`;
  let ok = verdicts.get(key);
  if (ok === undefined) {
    ok = verifyIdentityStrict(pub, bytes, sig);
    if (verdicts.size >= VERDICTS_MAX) verdicts.delete(verdicts.keys().next().value as string);
    verdicts.set(key, ok);
  }
  return ok;
}

/** The deed of each doc as it was read last, and out of what: another doc of the
 *  room can have told this game more of it since. Not told by an observer: the
 *  casino asks before those of the map have had their turn. */
const reads = new WeakMap<Y.Doc, { roomId: string; plain?: string; lines: unknown[]; changes: number; deed: Deed | null }>();

/** The deed of the room this doc is of; null where it has none. */
export function deedIn(doc: Y.Doc, roomId: string): Deed | null {
  const lines = [...doc.getMap<unknown>(DEED_MAP).values()];
  const plain = plainOwnerKey(doc);
  const last = reads.get(doc);
  if (last?.roomId === roomId && last.plain === plain && last.changes === changes
    && last.lines.length === lines.length && lines.every((line, i) => Object.is(line, last.lines[i]))) return last.deed;
  const known = keptOf(roomId);
  const deed = believed(readDeed(roomId, lines, { known, plain, verify: verifyOnce, word }), known, plain);
  if (deed) {
    const id = plain !== undefined && deed.owner === plain ? String(doc.getMap('roomInfo').get('owner')) : known?.id ?? '';
    const seen: Remembered = { room: roomId, ...toRemember(deed, known?.from, DEED_MAX), id };
    deed.over = seen.over ?? deed.over; // the offers it forgets just now are over from now on
    if (JSON.stringify(seen) !== JSON.stringify(known)) remember(seen);
  }
  reads.set(doc, { roomId, plain, lines, changes, deed });
  return deed;
}

/** The deed of a room the player is not in, as this game remembers it. */
export function keptDeed(roomId: string): Deed | null {
  const known = keptOf(roomId);
  return known ? readDeed(roomId, [], { known, verify: verifyOnce, word }) : null;
}

/** Two ways into a room bring different keys, `roomKeyB64` and `other`. Is the
 *  first the room's own, as far as this game can tell: by the deed it remembers of
 *  the room (fitsRoomKey), or else by the room's id, which that of a module `me`
 *  made was worked out from? Null where neither says. */
export function keyByDeed(roomId: string, roomKeyB64: string | undefined, other: string, me: string): boolean | null {
  const deed = keptDeed(roomId);
  const fits = deed && fitsRoomKey(deed, roomKeyB64);
  if (fits !== null) return fits;
  const made = (key: string | undefined): boolean => !!key && madeRoomId(me, roomSalt(key)) === roomId;
  return made(roomKeyB64) || (made(other) ? false : null);
}

/** The one of `keys` that is proven to be the room's own (keyByDeed), if any is. */
export function provenKey(roomId: string, keys: readonly (string | undefined)[], me: string): string | undefined {
  return keys.find((key) => !!key && keyByDeed(roomId, key, '', me) === true);
}

/** Anybody could sign a first line for a room from before deeds. So where this
 *  game remembers none, one counts only if it leads to who the plain line names. */
function believed(deed: Deed | null, known: Remembered | undefined, plain: string | undefined): Deed | null {
  if (!deed || known || deed.lines[0].k === 'made') return deed;
  if (plain === undefined) return null;
  return deed.owner === plain || (deed.owner === null && deed.lines.some((line) => line.to === plain)) ? deed : null;
}

/** The docs whose data has come in: they had an owner on their plain line, or have
 *  the line that the owner has the room by. Where the plain line is missing then,
 *  somebody took it out. */
const filled = new WeakSet<Y.Doc>();

/** The key that has the room by its deed. Null: nobody that this game can tell.
 *  Undefined: the plain line decides, as before there were deeds, and also while
 *  the doc is empty yet. */
export function deedOwnerIn(doc: Y.Doc, roomId: string): string | null | undefined {
  const lines = doc.getMap(DEED_MAP);
  if (doc.getMap('roomInfo').has('owner')) filled.add(doc);
  else if (!filled.has(doc) && lines.size === 0) return undefined;
  const deed = deedIn(doc, roomId);
  if (deed && lines.has(deed.head)) filled.add(doc);
  if (!filled.has(doc)) return undefined;
  if (deed) return deed.owner;
  return isMadeRoomId(roomId) ? null : undefined;
}

/** The key that has the room: by its deed, or as its plain lines have it. */
export function ownerKeyIn(doc: Y.Doc, roomId: string): string | undefined {
  const signed = deedOwnerIn(doc, roomId);
  return signed === undefined ? plainOwnerKey(doc) : signed ?? undefined;
}

// ── Writing on it ───────────────────────────────────────────────────────────

/** Signs a line, writes it, and remembers it. */
function write(doc: Y.Doc, roomId: string, draft: DeedDraft): Deed | null {
  const line = signDeedLine(draft, signIdentity);
  doc.getMap(DEED_MAP).set(deedLineId(line), line);
  return deedIn(doc, roomId);
}

/** A room of the player's gets its first line, where it has none. Null where it
 *  is not theirs: made by another player, or with another one on its plain line. */
export function beginDeed(doc: Y.Doc, roomId: string, roomKeyB64?: string): Deed | null {
  const deed = deedIn(doc, roomId);
  if (deed) return deed;
  const me = getIdentityPub();
  const first = firstDeedLine(roomId, me, roomKeyB64);
  if (first.k === 'old' && (isMadeRoomId(roomId) || plainOwnerKey(doc) !== me)) return null;
  return write(doc, roomId, first);
}

/** The player gives their room to `to`. Is it theirs by its deed now? */
export function giveDeed(doc: Y.Doc, roomId: string, to: string, roomKeyB64?: string): boolean {
  const me = getIdentityPub();
  if (to === me || !isDeedKey(to)) return false;
  const deed = beginDeed(doc, roomId, roomKeyB64);
  return isOwn(deed, me) && write(doc, roomId, nextDeedLine(deed, { k: 'gave', to }, Date.now()))?.owner === to;
}

/** Is it theirs alone, and not a company's that they keep it for? */
const isOwn = (deed: Deed | null, key: string): deed is Deed => deed !== null && deed.owner === key && !deed.co;

/** 🚀 The player gives their room to a company, for good. Is it the company's by its deed now? */
export function bringToCompany(doc: Y.Doc, roomId: string, co: string, roomKeyB64?: string): boolean {
  const me = getIdentityPub();
  const deed = beginDeed(doc, roomId, roomKeyB64);
  return isOwn(deed, me) && isDeedKey(co) && write(doc, roomId, nextDeedLine(deed, { k: 'corp', to: me, co }, Date.now()))?.co?.id === co;
}

/** 🚀 …and takes over one of a company's, which its shareholders sold them by the question `ask`. Is it theirs
 *  now? */
export function takeFromCompany(doc: Y.Doc, roomId: string, ask: string, now = Date.now()): boolean {
  const deed = deedIn(doc, roomId);
  if (!deed?.co || !word) return false;
  const me = getIdentityPub();
  const draft = nextDeedLine(deed, { k: 'sold', to: me, ask }, now);
  // (Not a line that says nothing: it would lie there for good.)
  return !!word.sold(deed.co.id, deed.co.by, { ...draft, sig: '' }) && isOwn(write(doc, roomId, draft), me);
}

/** The player takes the owner's offer of a room. */
export function takeDeed(doc: Y.Doc, roomId: string, offer: TransferOffer): void {
  const deed = deedIn(doc, roomId) ?? (isMadeRoomId(roomId) ? null : offeredDeed(roomId, offer));
  if (isOwn(deed, offer.makerPub)) write(doc, roomId, nextDeedLine(deed, { k: 'took', to: getIdentityPub(), offer }, Date.now()));
}

/** An offer the player made of their room stands no longer. That is never dated
 *  before the offer, also where the clock was set back in between: a game goes by the
 *  time alone once it forgets the number (toRemember). */
export function endDeedOffer(doc: Y.Doc, roomId: string, { nonce, issuedAt }: TransferOffer, roomKeyB64?: string): void {
  const [deed, me] = [beginDeed(doc, roomId, roomKeyB64), getIdentityPub()];
  if (isOwn(deed, me)) write(doc, roomId, nextDeedLine(deed, { k: 'ends', to: me, nonce }, Math.max(Date.now(), issuedAt)));
}

/** When an offer of the player's room is made, for one made now: after the room
 *  came to them, though the clock of who gave it to them may be ahead, and after
 *  the ones that are over. */
export function deedOfferTime(roomId: string, now: number): number {
  return Math.max(now, (keptDeed(roomId)?.over ?? 0) + 1);
}

// ── Putting it right ────────────────────────────────────────────────────────

/** The player id that `key` goes by in this room: the one its owner had, else
 *  the one that has been here longest. */
function idOf(doc: Y.Doc, key: string, had: string | undefined): string | undefined {
  if (had && keyOf(doc, had) === key) return had;
  const joined = (raw: unknown): number => Number((raw as { joinedAt?: unknown }).joinedAt) || 0;
  return [...doc.getMap('players').entries()]
    .filter(([id]) => keyOf(doc, id) === key)
    .sort(([a, x], [b, y]) => joined(x) - joined(y) || (a < b ? -1 : 1))[0]?.[0];
}

/** Puts right what somebody took out of the deed, or wrote over the owner; null
 *  where the room says what its deed does. */
export function deedToMend(doc: Y.Doc, roomId: string): (() => void) | null {
  const deed = deedIn(doc, roomId);
  if (!deed) return null;
  const lines = doc.getMap<unknown>(DEED_MAP);
  const signed = deed.lines.filter((line) => line.sig !== '');
  const missing = signed.map((line): [string, DeedLine] => [deedLineId(line), line]).filter(([id, { sig }]) => {
    const there = readDeedLine(lines.get(id), roomId);
    return there?.sig !== sig || deedLineId(there) !== id;
  });
  const owner = wrongOwner(doc, roomId, deed);
  if (missing.length === 0 && owner === undefined) return null;
  return () => doc.transact(() => {
    for (const [id, line] of missing) lines.set(id, line);
    if (owner !== undefined) doc.getMap('roomInfo').set('owner', owner);
  });
}

/** The room the player is in is looked at with every change. The owner's game puts
 *  it right at once, and of the others whichever comes first; each time later than
 *  the time before, so that nobody makes a room's data grow for ever by going on at it. */
export function deedMender(doc: Y.Doc, roomId: string, ready: () => boolean): () => void {
  let wait = 1;
  let waiting = false;
  return () => {
    if (waiting || !ready() || !deedToMend(doc, roomId)) return;
    waiting = true;
    const mine = deedIn(doc, roomId)?.owner === getIdentityPub();
    setTimeout(() => {
      waiting = false;
      const mend = ready() ? deedToMend(doc, roomId) : null;
      if (!mend) return;
      wait *= 2;
      mend();
    }, Math.min(mine ? 500 * wait : (2_000 + Math.random() * 4_000) * wait, 60_000));
  };
}

/** The player id that belongs on the plain line, where another one is there. */
function wrongOwner(doc: Y.Doc, roomId: string, { owner, co }: Deed): string | undefined {
  const plain = plainOwnerKey(doc);
  if (owner === null || plain === owner) return undefined;
  // (Somebody else may keep it for the company by now. Others can tell.)
  if (co && word?.isUnread?.(co.id)) return undefined;
  // Another deed of the room holds as well, and other games go by that one. This
  // is between the two who signed them.
  const other = owner !== getIdentityPub() && plain !== undefined
    && readDeed(roomId, doc.getMap(DEED_MAP).values(), { plain, verify: verifyOnce, word })?.owner === plain;
  return other ? undefined : idOf(doc, owner, keptOf(roomId)?.id);
}
