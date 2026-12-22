/**
 * 📝🧭 The note of where a player was last, for their other computers (owner,
 * 2026-12-22: "What if a player has multiple computers they would like to play
 * the game on, how can they switch back and forth?").
 *
 * A player's backup can be loaded on several computers, and each goes back to
 * the room it was last in itself (lastRoom.ts). The note says where the player
 * was on the others: when, in which room, and the way in. It lies in two
 * places, and no server is one of them (lastRoomKeeper.ts asks and writes):
 *
 *  - on the BitTorrent Mainline DHT, where the game's node looks up other
 *    computers already (ssf-p2p-node/src/dht_note.rs). The DHT keeps an item
 *    for about two hours after it was last written, so the note is there when
 *    the game that wrote it has been closed;
 *  - in the player's home, for as long as a computer that keeps a copy of that
 *    room is on: another one of theirs, or one of a friend who has visited.
 *
 * Every computer of the player's opens it, and nobody else can: what seals it
 * is worked out from the player's own key (keypair.ts identitySecret), and so
 * is where it lies on the DHT. Whoever holds it otherwise, a DHT node or a
 * visitor of the home, has a value of one fixed length. On the DHT it lies
 * under a key that names no player and is another one every hour, so its nodes
 * cannot follow anyone from day to day either.
 */
import * as ed from '@noble/ed25519';
import { hmac } from '@noble/hashes/hmac';
import { sha512 } from '@noble/hashes/sha512';
import type * as Y from 'yjs';
import { identitySecret } from './keypair';
import { collectMemberHints, mergeMemberHints, routeHint } from './network/roomCap';
import type { RoomBootstrap, RoomMemberHint } from './network/protocol';
import { homePass, readLast, type BackupLast, type HomePass } from './playerBackup';

/** When the player was where ({@link momentAfter}), and the way in. */
export interface LastRoomNote extends BackupLast {
  /** The install that says so (identity.ts getPlayerId). */
  from: string;
}

/** An item as the node takes and gives it (dht_note.rs `WireNote`): the key it
 *  lies under and its signature in hex, the sealed value in base64. */
export interface DhtNote {
  k: string;
  seq: number;
  sig: string;
  v: string;
}

/** The sealed value's length: a DHT node may refuse one over 996 bytes. */
const SEALED = 992;
const IV = 12;
/** Beside the IV and AES-GCM's own 16 bytes. */
const ROOM_FOR_TEXT = SEALED - IV - 16;

const HOUR_MS = 3_600_000;
/** Two computers' clocks may be this far apart around the turn of an hour. */
const CLOCK_SLACK_MS = 600_000;

const text = new TextEncoder();
const bs = (bytes: Uint8Array): BufferSource => bytes as Uint8Array<ArrayBuffer>;

export function hourOf(ms: number): number {
  return Math.floor(ms / HOUR_MS);
}

/** The hours a note that still lies on the DHT can be from, the newest first. */
export function hoursToRead(now: number): number[] {
  const hour = hourOf(now);
  return [...(hourOf(now + CLOCK_SLACK_MS) > hour ? [hour + 1] : []), hour, hour - 1, hour - 2];
}

/** The moment a new note gets: now, and after every note this computer knows
 *  of, so that one from a computer whose clock runs fast does not stand above
 *  all that comes later. */
export function momentAfter(now: number, known: number): number {
  return Math.max(Math.floor(now), known + 1);
}

/** The one that says where the player was last. */
export function newestNote(notes: readonly (LastRoomNote | null | undefined)[]): LastRoomNote | null {
  let newest: LastRoomNote | null = null;
  for (const note of notes) {
    if (note && (!newest || note.at > newest.at || (note.at === newest.at && note.from > newest.from))) newest = note;
  }
  return newest;
}

/** The way into a room for a note: the room's key, and the routes to the
 *  computers that keep it. No contact cards: they would take the room of two
 *  computers each. `self` is this computer's node: it is off as a rule when
 *  the note is read, so another one that keeps the room leads. */
export function notePass(boot: RoomBootstrap, self: string | null | undefined): HomePass | null {
  const hints = mergeMemberHints(collectMemberHints(boot)).map(routeHint);
  const own = hints.filter((h) => h.irohNodeId === self);
  const others = hints.filter((h) => h.irohNodeId !== self);
  const { roomId, roomKeyB64 } = boot;
  const memberHints = [...others.slice(0, 1), ...own, ...others.slice(1)];
  return homePass({ roomId, roomKeyB64, wtUrl: '', certHashesB64: [], memberHints });
}

function encode({ at, from, name, pass }: LastRoomNote): Uint8Array {
  return text.encode(JSON.stringify({ v: 1, at, from, name, pass }));
}

/** The note as it fits: the last computers named lose their addresses first
 *  (the node looks one up by its id too), and are then left out. */
function fitted(note: LastRoomNote): Uint8Array | null {
  let hints: RoomMemberHint[] = [...(note.pass.memberHints ?? [])];
  let name = note.name;
  for (;;) {
    const { memberHints: _all, ...pass } = note.pass;
    const bytes = encode({ ...note, name, pass: { ...pass, ...(hints.length ? { memberHints: hints } : {}) } });
    if (bytes.length <= ROOM_FOR_TEXT) return bytes;
    const wordy = hints.map((h) => Object.keys(h).length > 1).lastIndexOf(true);
    if (wordy > 0) hints = hints.map((h, i) => (i === wordy ? { irohNodeId: h.irohNodeId } : h));
    else if (hints.length > 1) hints = hints.slice(0, -1);
    else if (wordy === 0) hints = [{ irohNodeId: hints[0].irohNodeId }];
    else if (name) name = '';
    else return null;
  }
}

/** A note as something written down has it; null for what is none. */
export function readNote(raw: unknown): LastRoomNote | null {
  const last = readLast(raw);
  const from = (raw as { from?: unknown } | null)?.from;
  return last && typeof from === 'string' && from && from.length <= 64 ? { from, ...last } : null;
}

const ABOUT = text.encode('ssf-last-room-note:v1');

/** Each place has a secret of its own: a note copied to another opens nothing
 *  there. */
const sealKey = (place: string): Uint8Array => identitySecret(`last-room-note:seal:${place}`);
/** …and the DHT, which finds an item by the key it is signed with, one more. */
const signKey = (place: string): Uint8Array => identitySecret(`last-room-note:sign:${place}`);
const onDht = (hour: number): string => `dht:${hour}`;
const atHome = (roomId: string): string => `home:${roomId}`;

async function cipher(use: 'encrypt' | 'decrypt', place: string, iv: Uint8Array, bytes: Uint8Array): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', bs(sealKey(place)), 'AES-GCM', false, [use]);
  return new Uint8Array(await crypto.subtle[use]({ name: 'AES-GCM', iv: bs(iv), additionalData: bs(ABOUT) }, key, bs(bytes)));
}

/** Null for a note with no way in short enough to write down. */
async function seal(note: LastRoomNote, place: string): Promise<Uint8Array | null> {
  const written = fitted(note);
  if (!written) return null;
  const plain = new Uint8Array(ROOM_FOR_TEXT).fill(0x20); // JSON may end on spaces
  plain.set(written);
  // Another text has another IV, with no need to count or to remember any.
  const iv = hmac(sha512, sealKey(place), plain).slice(0, IV);
  return ed.etc.concatBytes(iv, await cipher('encrypt', place, iv, plain));
}

/** The seal says that the player wrote it. Null for anything else. */
async function open(sealed: string, place: string): Promise<LastRoomNote | null> {
  try {
    const value = Uint8Array.from(atob(sealed), (c) => c.charCodeAt(0));
    if (value.length !== SEALED) return null;
    const plain = await cipher('decrypt', place, value.subarray(0, IV), value.subarray(IV));
    const raw = JSON.parse(new TextDecoder().decode(plain)) as { v?: unknown };
    return raw.v === 1 ? readNote(raw) : null;
  } catch {
    return null;
  }
}

const b64 = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes));
const hex = (bytes: Uint8Array): string => ed.etc.bytesToHex(bytes);

/** The key this player's note of `hour` lies under. */
export function noteKey(hour: number): string {
  return hex(ed.getPublicKey(signKey(onDht(hour))));
}

/** The item that leaves `note` on the DHT during `hour`. The same note gives
 *  the same item, which a DHT node that has it only keeps for longer. */
export async function sealForDht(note: LastRoomNote, hour: number): Promise<DhtNote | null> {
  const value = await seal(note, onDht(hour));
  if (!value) return null;
  const seq = note.at;
  const signed = ed.etc.concatBytes(text.encode(`3:seqi${seq}e1:v${value.length}:`), value); // BEP 44
  return { k: noteKey(hour), seq, sig: hex(ed.sign(signed, signKey(onDht(hour)))), v: b64(value) };
}

/** The note in an item found under this player's key of `hour`. */
export function openFromDht(item: Pick<DhtNote, 'v'>, hour: number): Promise<LastRoomNote | null> {
  return open(item.v, onDht(hour));
}

/** The room-doc map of the player's home that the notes lie in: one of each
 *  computer the player plays on. */
export const HOME_NOTES_MAP = 'lastRooms';
/** A home takes no more of them than this, of all its players together. */
const HOME_NOTES_MAX = 64;
/** One that was not written again for this many days is cleared, by whoever
 *  leaves the next one: its computer is no longer played on. */
const HOME_NOTE_DAYS = 60;
const dayOf = (ms: number): number => Math.floor(ms / (24 * HOUR_MS));

/** A note as it lies in the home. The day is all that anybody can read. */
interface HomeNote {
  day: number;
  sealed: string;
}

const homeNote = (raw: unknown): HomeNote | null => {
  const { day, sealed } = (raw ?? {}) as Partial<HomeNote>;
  return typeof day === 'number' && typeof sealed === 'string' ? { day, sealed } : null;
};

/** A name for `what` that only this player's computers can tell is theirs. */
const tag = (what: string): string => hex(identitySecret(`last-room-note:tag:${what}`).slice(0, 8));

/** Leave `note` in the home `doc`, in this computer's own place. */
export async function leaveAtHome(doc: Y.Doc, roomId: string, note: LastRoomNote, now: number): Promise<void> {
  const value = await seal(note, atHome(roomId));
  if (!value) return;
  const notes = doc.getMap<unknown>(HOME_NOTES_MAP);
  const own = `${tag('player')}${tag(`install:${note.from}`)}`;
  const day = dayOf(now);
  doc.transact(() => {
    for (const [key, raw] of [...notes.entries()]) {
      const kept = homeNote(raw);
      if (!kept || Math.abs(kept.day - day) > HOME_NOTE_DAYS) notes.delete(key);
    }
    if (notes.has(own) || notes.size < HOME_NOTES_MAX) notes.set(own, { day, sealed: b64(value) } satisfies HomeNote);
  });
}

/** What the player's computers left in the home `doc`. */
export async function readAtHome(doc: Y.Doc, roomId: string): Promise<LastRoomNote[]> {
  const player = tag('player');
  const mine = [...doc.getMap<unknown>(HOME_NOTES_MAP).entries()].filter(([key]) => key.startsWith(player));
  const opened = await Promise.all(
    mine.slice(0, HOME_NOTES_MAX).map(([, raw]) => open(homeNote(raw)?.sealed ?? '', atHome(roomId))),
  );
  return opened.filter((note) => note !== null);
}
