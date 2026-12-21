/**
 * 🖥🔐 The flight computer at a helm (Dorkmo 2026-12-20: "can we allow for
 * the addition of one of the CRT computers with furlong-dos on to the flight
 * deck desk … and then can we add an optional PIN code for the computer to
 * allow anyone with the PIN to access the computer and then take control of
 * the flight controls and ship").
 *
 * A room-doc `flightComputer` Y.Map, a sibling of deskGearDoc:
 *  - `<helm id>|crt` → { itemId, on, t }: a CRT stands on that helm console.
 *    The room's owner puts it there or takes it off (the injected owner
 *    check, canEditRoom in practice). A helm with no record has none, so
 *    every helm placed before this needs no migration.
 *  - `pin` → { salt, hash, iter, t }: the room's flight computer PIN, when
 *    the owner has set one. Only a salted PBKDF2 hash is kept: everyone in
 *    the room holds the doc, so the PIN itself is never written.
 *
 * Today only the room's owner flies its ship (main.ts isLocalHelmCommander).
 * A player who types the PIN at a flight computer is lent the owner's helm
 * rights (pilotGranted) until they log out, the room changes, the owner
 * changes or takes away the PIN (a grant names the PIN it was given for), or
 * no helm in the room carries a CRT any more.
 *
 * As with every room-doc write and every helm gate today, an honest client
 * keeps to this; nothing in the doc enforces it, and a 4 to 8 digit PIN can
 * be guessed from its hash by someone patient enough. It is a lock for a
 * game's flight deck, not for anything that matters: never a real PIN.
 *
 * Rebinds per join at the main.ts seam. Reads cross the peer trust boundary
 * and every record is shape-checked.
 */

import * as Y from 'yjs';

/** A PIN is 4 to 8 digits. */
export const PIN_MIN = 4;
export const PIN_MAX = 8;
/** PBKDF2 rounds for a new PIN (a record names its own). */
export const PIN_ITERATIONS = 150_000;
/** Wrong PINs in a row before the keypad waits, and how long it waits. */
export const PIN_TRIES = 5;
export const PIN_WAIT_MS = 30_000;

const PIN_KEY = 'pin';
const SALT_BYTES = 16;
const HASH_BITS = 256;

export interface PinRecord {
  /** base64 */
  salt: string;
  /** base64 */
  hash: string;
  iter: number;
  t: number;
}

let boundDoc: Y.Doc | null = null;
let map: Y.Map<unknown> | null = null;
let boundRoom: string | null = null;
let unobserve: (() => void) | null = null;
const listeners = new Set<() => void>();
/** Offline is your own room, as in the room editor. */
let ownerCheck: () => boolean = () => true;

/** Does this helm console still stand in the room (main.ts asks FURNITURE)?
 *  A CRT record left by a helm taken away counts for nothing. */
let helmPresent: (itemId: string) => boolean = () => true;
/** This player's grant: the room and the PIN (its salt) it was given for. */
let grant: { room: string | null; salt: string } | null = null;
/** Counts room sessions (each bind, each leave): a PIN set or typed while
 *  one was hashing lands in the session it began in or nowhere. */
let session = 0;
/** Wrong PINs in a row, and until when the keypad waits. */
let misses = 0;
let waitUntil = 0;

function notify(): void {
  for (const listener of [...listeners]) {
    try {
      listener();
    } catch (err) {
      console.error('[flightComputer] listener threw during doc notify:', err);
    }
  }
}

/** Bind the room's doc: a new session, so any grant ends here (coming back
 *  into the same room means typing the PIN again). */
export function bindFlightComputerDoc(doc: Y.Doc, roomId: string | null = null): void {
  unobserve?.();
  boundDoc = doc;
  const m = doc.getMap<unknown>('flightComputer');
  map = m;
  session += 1;
  grant = null;
  if (boundRoom !== roomId) {
    misses = 0;
    waitUntil = 0;
  }
  boundRoom = roomId;
  const onChange = () => {
    revokeStaleGrant();
    notify();
  };
  m.observe(onChange);
  unobserve = () => m.unobserve(onChange);
  notify();
}

/** The player left the room (main.ts leaveRoomNow): the grant ends, and a
 *  PIN still hashing lands nowhere. */
export function endFlightComputerSession(): void {
  session += 1;
  if (!grant) return;
  grant = null;
  notify();
}

/** How main.ts tells whether a helm console still stands in the room. */
export function setHelmPresenceCheck(predicate: (itemId: string) => boolean): void {
  helmPresent = predicate;
}

function helmStands(itemId: string): boolean {
  try {
    return helmPresent(itemId) === true;
  } catch {
    return false;
  }
}

/** Called when a CRT or the PIN changes (or a grant begins or ends). */
export function subscribeFlightComputer(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Who owns the room's computers (main.ts installs canEditRoom). */
export function setFlightComputerOwnerCheck(predicate: () => boolean): void {
  ownerCheck = predicate;
}

/** Is the local player the room's owner (they never need the PIN)? */
export function ownsFlightComputer(): boolean {
  try {
    return ownerCheck() === true;
  } catch {
    return false;
  }
}

function docAlive(): boolean {
  return boundDoc !== null && !(boundDoc as { isDestroyed?: boolean }).isDestroyed && map !== null;
}

/** Offline from the start (no node, no room joined): a document of this
 *  visit's own, as the room editor works offline. Joining binds the room's. */
function ensureDoc(): boolean {
  if (boundDoc === null) bindFlightComputerDoc(new Y.Doc());
  return docAlive();
}

export function crtKey(itemId: string): string {
  return `${itemId}|crt`;
}

/** Does a CRT stand on this helm console? */
export function helmHasCrt(itemId: string): boolean {
  if (!docAlive() || !itemId) return false;
  const rec = map!.get(crtKey(itemId));
  if (typeof rec !== 'object' || rec === null) return false;
  const r = rec as { itemId?: unknown; on?: unknown };
  return r.itemId === itemId && r.on === true;
}

/** Put a CRT on this helm, or take it off. Why not, or null when done. */
export function setHelmCrt(itemId: string, on: boolean): string | null {
  if (!ownsFlightComputer()) return 'ONLY THE ROOM OWNER CAN DO THAT.';
  if (!itemId) return 'NO HELM HERE.';
  if (!ensureDoc()) return 'NOT IN A ROOM.';
  boundDoc!.transact(() => {
    map!.set(crtKey(itemId), { itemId, on, t: Date.now() });
  });
  return null;
}

const B64 = /^[A-Za-z0-9+/]+={0,2}$/;
/** The shortest salt a record may carry (this game writes SALT_BYTES). */
const MIN_SALT_BYTES = 8;

/** How many bytes a base64 string decodes to, or null if it doesn't. */
function b64Bytes(s: string): number | null {
  try {
    return atob(s).length;
  } catch {
    return null;
  }
}

/** The room's PIN record, if one is set and well formed. */
export function readPinRecord(): PinRecord | null {
  if (!docAlive()) return null;
  const rec = map!.get(PIN_KEY);
  if (typeof rec !== 'object' || rec === null) return null;
  const r = rec as Partial<Record<keyof PinRecord, unknown>>;
  if (typeof r.salt !== 'string' || typeof r.hash !== 'string') return null;
  // Sizes first: a peer's megabyte string is refused before any scan of it
  // (every helm asks pinIsSet each frame).
  if (r.salt.length > 64 || r.hash.length > 128) return null;
  if (!B64.test(r.salt) || !B64.test(r.hash)) return null;
  // Bytes a PIN check could use: a salt it can decode, and a hash the size
  // of PBKDF2's result. Anything else would lock visitors out of a login no
  // PIN can open, so it reads as no PIN at all.
  const saltBytes = b64Bytes(r.salt);
  if (saltBytes === null || saltBytes < MIN_SALT_BYTES || b64Bytes(r.hash) !== HASH_BITS / 8) return null;
  // A peer can't make this game spin for minutes on a PIN check.
  if (typeof r.iter !== 'number' || !Number.isInteger(r.iter) || r.iter < 1_000 || r.iter > 1_000_000) return null;
  // A time a Date can hold (±8.64e15 ms), else none: LOCK prints it.
  const t = typeof r.t === 'number' && Number.isFinite(r.t) && Math.abs(r.t) <= 8.64e15 ? r.t : 0;
  // The hash as hashPin writes it (padded), so a record that left its
  // padding off still matches the right PIN.
  return { salt: r.salt, hash: toB64(fromB64(r.hash)), iter: r.iter, t };
}

/** Is a PIN set on this room's flight computers? */
export function pinIsSet(): boolean {
  return readPinRecord() !== null;
}

/** Is `pin` the shape of a PIN (4 to 8 digits)? */
export function pinShapeOk(pin: string): boolean {
  return new RegExp(`^[0-9]{${PIN_MIN},${PIN_MAX}}$`).test(pin);
}

function toB64(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

function fromB64(s: string): Uint8Array {
  const raw = atob(s);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

/** PBKDF2-SHA256 of `pin` with `salt`, base64. */
export async function hashPin(pin: string, salt: Uint8Array, iter: number): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new Error('no WebCrypto here');
  const key = await subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations: iter }, key, HASH_BITS);
  return toB64(new Uint8Array(bits));
}

/** Set (or change) the room's PIN. Why not, or null when set. Every grant
 *  given for the old PIN ends, the owner's own aside (they need none). */
export async function setFlightPin(pin: string, iter = PIN_ITERATIONS): Promise<string | null> {
  if (!ownsFlightComputer()) return 'ONLY THE ROOM OWNER CAN SET THE PIN.';
  if (!pinShapeOk(pin)) return `A PIN IS ${PIN_MIN} TO ${PIN_MAX} DIGITS.`;
  if (!ensureDoc()) return 'NOT IN A ROOM.';
  // The room this PIN is for: hashing takes a moment, and a room joined or
  // left meanwhile must not receive it.
  const doc = boundDoc!;
  const m = map!;
  const began = session;
  const salt = new Uint8Array(SALT_BYTES);
  globalThis.crypto.getRandomValues(salt);
  let hash: string;
  try {
    hash = await hashPin(pin, salt, iter);
  } catch {
    return 'THIS COMPUTER CANNOT HASH A PIN.';
  }
  if (session !== began || boundDoc !== doc || !docAlive()) return 'THE ROOM CHANGED. TRY AGAIN.';
  if (!ownsFlightComputer()) return 'ONLY THE ROOM OWNER CAN SET THE PIN.';
  const rec: PinRecord = { salt: toB64(salt), hash, iter, t: Date.now() };
  doc.transact(() => {
    m.set(PIN_KEY, rec);
  });
  return null;
}

/** Take the PIN away: only the owner flies again. */
export function clearFlightPin(): string | null {
  if (!ownsFlightComputer()) return 'ONLY THE ROOM OWNER CAN REMOVE THE PIN.';
  if (!ensureDoc()) return 'NOT IN A ROOM.';
  boundDoc!.transact(() => {
    map!.delete(PIN_KEY);
  });
  grant = null;
  return null;
}

/** How long the keypad still waits after too many wrong PINs (ms, 0: none). */
export function pinWaitLeft(now = Date.now()): number {
  return Math.max(0, waitUntil - now);
}

export type PinAnswer = { ok: true } | { ok: false; why: string };

/** Try `pin`: right, and this player is lent the owner's helm rights. */
export async function enterFlightPin(pin: string, now = Date.now()): Promise<PinAnswer> {
  const wait = pinWaitLeft(now);
  if (wait > 0) return { ok: false, why: `TOO MANY TRIES. WAIT ${Math.ceil(wait / 1000)} S.` };
  const rec = readPinRecord();
  if (!rec) return { ok: false, why: 'NO PIN IS SET.' };
  if (!pinShapeOk(pin)) return miss(now);
  const began = session;
  let hash: string;
  try {
    hash = await hashPin(pin, fromB64(rec.salt), rec.iter);
  } catch {
    return { ok: false, why: 'THIS COMPUTER CANNOT CHECK A PIN.' };
  }
  // The room, or the PIN, may have changed while it was being hashed.
  if (session !== began) return { ok: false, why: 'THE ROOM CHANGED. TRY AGAIN.' };
  if (readPinRecord()?.salt !== rec.salt) return { ok: false, why: 'THE PIN JUST CHANGED. TRY AGAIN.' };
  if (hash !== rec.hash) return miss(now);
  misses = 0;
  grant = { room: boundRoom, salt: rec.salt };
  notify();
  return { ok: true };
}

function miss(now: number): PinAnswer {
  misses += 1;
  if (misses >= PIN_TRIES) {
    misses = 0;
    waitUntil = now + PIN_WAIT_MS;
    return { ok: false, why: `ACCESS DENIED. WAIT ${Math.round(PIN_WAIT_MS / 1000)} S.` };
  }
  return { ok: false, why: 'ACCESS DENIED.' };
}

/** Is a CRT on any helm still standing in this room? */
export function anyHelmCrt(): boolean {
  if (!docAlive()) return false;
  for (const key of map!.keys()) {
    if (!key.endsWith('|crt')) continue;
    const id = key.slice(0, -4);
    if (helmHasCrt(id) && helmStands(id)) return true;
  }
  return false;
}

/** End a grant whose PIN changed or went, or whose room has no flight
 *  computer left: for good, so a PIN or CRT put back asks for the PIN again. */
function revokeStaleGrant(): boolean {
  if (!grant) return false;
  const rec = readPinRecord();
  if (rec && rec.salt === grant.salt && grant.room === boundRoom && anyHelmCrt()) return false;
  grant = null;
  return true;
}

/** Has this player been lent the helm by the PIN (for the PIN set now, while
 *  a flight computer stands in the room)? */
export function pilotGranted(): boolean {
  // A helm taken away changes no flightComputer record, so look here too.
  revokeStaleGrant();
  return grant !== null;
}

/** Log out: the lent helm rights end. */
export function logOutFlightComputer(): void {
  if (!grant) return;
  grant = null;
  notify();
}

/** May this player use the flight computer now: no PIN set, the owner, or
 *  the PIN typed. */
export function flightComputerOpen(): boolean {
  return !pinIsSet() || ownsFlightComputer() || pilotGranted();
}

/** Tests: forget the doc, the owner check, the grant and the listeners. */
export function resetFlightComputerForTest(): void {
  unobserve?.();
  unobserve = null;
  boundDoc = null;
  map = null;
  boundRoom = null;
  listeners.clear();
  ownerCheck = () => true;
  helmPresent = () => true;
  grant = null;
  misses = 0;
  waitUntil = 0;
}
