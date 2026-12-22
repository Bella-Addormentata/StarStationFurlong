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
 * Every computer of the player's opens it, and nobody else can (sealedNotes.ts).
 * Whoever holds it otherwise, a DHT node or a visitor of the home, has a value
 * of one fixed length.
 */
import type * as Y from 'yjs';
import { collectMemberHints, mergeMemberHints, routeHint } from './network/roomCap';
import type { RoomBootstrap, RoomMemberHint } from './network/protocol';
import { homePass, readLast, type BackupLast, type HomePass } from './playerBackup';
import { DHT_SEALED, SEAL_ADDS, b64, noteKind, type DhtNote } from './sealedNotes';

/** When the player was where ({@link momentAfter}), and the way in. */
export interface LastRoomNote extends BackupLast {
  /** The install that says so (identity.ts getPlayerId). */
  from: string;
}

const ROOM_FOR_TEXT = DHT_SEALED - SEAL_ADDS;

const text = new TextEncoder();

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

const NOTE = noteKind('last-room-note', 'ssf-last-room-note:v1');
const onDht = (hour: number): string => `dht:${hour}`;
const atHome = (roomId: string): string => `home:${roomId}`;

/** Null for a note with no way in short enough to write down. */
async function seal(note: LastRoomNote, place: string): Promise<Uint8Array | null> {
  const written = fitted(note);
  return written && NOTE.seal(place, written, DHT_SEALED);
}

async function open(sealed: string, place: string): Promise<LastRoomNote | null> {
  const raw = (await NOTE.open(place, sealed)) as { v?: unknown } | null;
  return raw?.v === 1 ? readNote(raw) : null;
}

/** The key this player's note of `hour` lies under. */
export function noteKey(hour: number): string {
  return NOTE.dhtKey(onDht(hour));
}

/** The item that leaves `note` on the DHT during `hour`. The same note gives
 *  the same item, which a DHT node that has it only keeps for longer. */
export async function sealForDht(note: LastRoomNote, hour: number): Promise<DhtNote | null> {
  const value = await seal(note, onDht(hour));
  return value && NOTE.dhtItem(onDht(hour), note.at, value);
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
const dayOf = (ms: number): number => Math.floor(ms / (24 * 3_600_000));

/** A note as it lies in the home. The day is all that anybody can read. */
interface HomeNote {
  day: number;
  sealed: string;
}

const homeNote = (raw: unknown): HomeNote | null => {
  const { day, sealed } = (raw ?? {}) as Partial<HomeNote>;
  return typeof day === 'number' && typeof sealed === 'string' ? { day, sealed } : null;
};

/** What puts `note` in this computer's own place in the home `doc`: it is sealed
 *  by then, and written in one step. Null for a note that is too long. */
export async function placeAtHome(doc: Y.Doc, roomId: string, note: LastRoomNote, now: number): Promise<(() => void) | null> {
  const value = await seal(note, atHome(roomId));
  if (!value) return null;
  const notes = doc.getMap<unknown>(HOME_NOTES_MAP);
  const own = `${NOTE.tag('player')}${NOTE.tag(`install:${note.from}`)}`;
  const day = dayOf(now);
  return () => doc.transact(() => {
    for (const [key, raw] of [...notes.entries()]) {
      const kept = homeNote(raw);
      if (!kept || Math.abs(kept.day - day) > HOME_NOTE_DAYS) notes.delete(key);
    }
    if (notes.has(own) || notes.size < HOME_NOTES_MAX) notes.set(own, { day, sealed: b64(value) } satisfies HomeNote);
  });
}

/** What the player's computers left in the home `doc`. */
export async function readAtHome(doc: Y.Doc, roomId: string): Promise<LastRoomNote[]> {
  const player = NOTE.tag('player');
  const mine = [...doc.getMap<unknown>(HOME_NOTES_MAP).entries()].filter(([key]) => key.startsWith(player));
  const opened = await Promise.all(
    mine.slice(0, HOME_NOTES_MAX).map(([, raw]) => open(homeNote(raw)?.sealed ?? '', atHome(roomId))),
  );
  return opened.filter((note) => note !== null);
}
