/**
 * 🧭🖥️ The last room, on every computer the player plays on (owner, 2026-12-22:
 * "The player should always load at their last known location", and "What if a
 * player has multiple computers they would like to play the game on, how can
 * they switch back and forth?").
 *
 * Each computer keeps the room it was last in, and when (lastRoom.ts). The
 * newest one counts on all of them: a game leaves a note of it when the player
 * comes into a room, and looks for a newer one as it starts (lastRoomNote.ts
 * says what is in a note and where it lies).
 *
 *  - While a game runs it reads the DHT again every {@link ROUND_MS}, and when
 *    the player comes back to it, and writes the newest note there is, another
 *    computer's too. So the DHT has it for as long as one of the player's
 *    computers is on, and about two hours more.
 *  - After that the player's home may still have it, from a computer that keeps
 *    a copy of the home. The start asks there too.
 *  - A player with one computer has none of this. It begins when they copy
 *    their backup, or load it. (Another install under their key in a room's
 *    player list is no sign of one: anybody can write that there.) From then
 *    on notes go out, and a start looks for others' beside everything else.
 *    What it waits for is in {@link waitsForOthers}.
 */
import type * as Y from 'yjs';
import { lastRoomAt, putLastRoomAt } from './lastRoom';
import { newestNote, noteKey, openFromDht, readNote, sealForDht, type LastRoomNote } from './lastRoomNote';
import { storageOf } from './playersHere';
import type { RoomSession } from './roomSession';
import { hourOf, hoursToRead, momentAfter, readDhtItems, writeDhtItem } from './sealedNotes';

// ── What this computer knows of the player's others ─────────────────────────

const KEY = 'ssf-other-computers';

export interface OtherComputers {
  /** When the player last copied their backup here, in ms; 0: they did not. */
  copied: number;
  /** When one was last heard of, in ms. 0: none was, there may be one. */
  heard: number;
  /** The newest note of theirs. */
  note: LastRoomNote | null;
}

/** Null for a player who plays on this computer alone, as far as it knows. */
export function otherComputers(pub: string): OtherComputers | null {
  try {
    const raw = JSON.parse(storageOf(pub).getItem(KEY) ?? 'null') as Record<string, unknown> | null;
    if (raw?.pub !== pub) return null;
    const { copied, heard, note } = raw;
    return { copied: typeof copied === 'number' ? copied : 0, heard: typeof heard === 'number' ? heard : 0, note: readNote(note) };
  } catch {
    return null;
  }
}

function put(pub: string, others: OtherComputers): void {
  try {
    storageOf(pub).setItem(KEY, JSON.stringify({ v: 1, pub, ...others }));
  } catch {
    /* privacy mode: each computer goes by itself */
  }
}

const NONE: OtherComputers = { copied: 0, heard: 0, note: null };

/** The player copied their backup here now, and may load it on another
 *  computer; or loaded it here now, so there is another one for certain. True
 *  when this computer knew of none. */
export function expectOthers(pub: string, since: { copied: number } | { heard: number }): boolean {
  const known = otherComputers(pub);
  put(pub, { ...(known ?? NONE), ...since });
  return !known;
}

/** A note of another computer came in. */
export function hearNote(pub: string, note: LastRoomNote): void {
  const known = otherComputers(pub) ?? NONE;
  put(pub, { ...known, heard: Math.max(known.heard, note.at), note: newestNote([known.note, note]) });
}

/** Notes of the player's came in. Those of this computer, `me` in its rooms, come
 *  back too, and say nothing new. But where another player's game came between
 *  (playersHere.ts), it doesn't know any more when this one was last here. */
export function hearNotes(pub: string, me: string, notes: readonly LastRoomNote[]): void {
  for (const note of notes) if (note.from !== me || note.at > lastRoomAt()) hearNote(pub, note);
}

/** A computer that was not heard of for this long is not waited for, nor one
 *  that was not heard of at all this long after the backup was copied. */
const WAIT_FOR_MS = 30 * 24 * 3_600_000;

/** What a start waits for: `all` that the others left; the answer of the `dht`
 *  alone, which takes seconds, while a copied backup is all that speaks of one,
 *  for it may just be kept in a safe place; or `nothing`. */
export type WaitsFor = 'all' | 'dht' | 'nothing';

export function waitsForOthers(pub: string, now: number): WaitsFor {
  const { copied, heard } = otherComputers(pub) ?? NONE;
  if (now - heard < WAIT_FOR_MS) return 'all';
  return now - copied < WAIT_FOR_MS ? 'dht' : 'nothing';
}

// ── On the DHT ──────────────────────────────────────────────────────────────

/** The notes of the player's that the DHT holds for the newest hour that has
 *  any: a game leaves the newest one it knows of, so an earlier hour has none
 *  that is newer. `heard` gets those of every hour, each as it comes in. */
export async function readDhtNotes(origin: string, now: number, heard: (notes: readonly LastRoomNote[]) => void): Promise<LastRoomNote[]> {
  const ofHour = async (hour: number): Promise<LastRoomNote[]> => {
    const { items } = await readDhtItems(origin, noteKey(hour));
    const notes = (await Promise.all(items.map((item) => openFromDht(item, hour)))).filter((note) => note !== null);
    if (notes.length > 0) heard(notes);
    return notes;
  };
  for (const notes of hoursToRead(now).map(ofHour)) if ((await notes).length > 0) return notes;
  return [];
}

/** Leave `note` on the DHT, under this hour's key. */
export async function writeDhtNote(origin: string, note: LastRoomNote, now: number): Promise<void> {
  const item = await sealForDht(note, hourOf(now));
  if (item) await writeDhtItem(origin, item);
}

// ── The start ───────────────────────────────────────────────────────────────

/** How long a start waits for this computer's node, which may be starting
 *  beside it. */
export const NODE_WAIT_MS = 20_000;
/** …then for the DHT, whose lookups took 1 to 4 s when measured. */
export const DHT_WAIT_MS = 12_000;
/** …and where the DHT has no note for the home: another computer that keeps it
 *  has to be found and to answer. */
export const HOME_WAIT_MS = 8_000;

export interface LookDeps {
  waitsFor: WaitsFor;
  /** Settles once this computer's node answers. */
  node(): Promise<void>;
  /** Ask the DHT. True when it has a note, this computer's own included: that
   *  is the newest there is, and the home is not waited for. */
  dht(): Promise<boolean>;
  /** Ask the home. False when no copy of it can be read: nothing more comes
   *  from there then. */
  home(): Promise<boolean>;
  now(): number;
}

/** Look for where the player was last. Both places are asked, whatever the start
 *  waits for. The answer says whether the loading screen should still wait. */
export function lookForLastRoom({ waitsFor, node, dht, home, now }: LookDeps): () => boolean {
  let since = now();
  let asked = false;
  let onDht: boolean | null = null;
  let mayBeAtHome = true;
  void node().then(() => {
    since = now();
    asked = true;
    void dht().catch(() => false).then((found) => { onDht = found; });
    void home().catch(() => false).then((read) => { mayBeAtHome = read; });
  });
  return () => {
    if (waitsFor === 'nothing') return false;
    const waited = now() - since;
    if (!asked) return waited < NODE_WAIT_MS;
    if (onDht === null) return waited < DHT_WAIT_MS;
    return waitsFor === 'all' && !onDht && mayBeAtHome && waited < HOME_WAIT_MS;
  };
}

// ── While the game runs ─────────────────────────────────────────────────────

/** How long the player is in a room before a note of it goes out: a walk
 *  through a station does not write one of every module. */
const SETTLE_MS = 3_000;
/** The DHT may drop an item after two hours, and asks for it to be written
 *  again every hour. */
export const ROUND_MS = 20 * 60_000;
/** Nothing pressed for this long: the player may have been at another
 *  computer. */
const AWAY_MS = 5 * 60_000;

export interface KeeperDeps {
  pub(): string;
  /** This install (identity.ts getPlayerId). */
  me(): string;
  /** The room the player is in and the way into it; null where that can't be
   *  told now. */
  here(): Promise<Pick<LastRoomNote, 'name' | 'pass'> | null>;
  /** Once it answers, what the DHT has is known here (hearNote). */
  readDht(): Promise<unknown>;
  writeDht(note: LastRoomNote): Promise<void>;
  /** What puts this note in its place in the home, which can take long to
   *  answer. Null where the home can't be reached now. */
  placeAtHome(note: LastRoomNote): Promise<(() => void) | null>;
  now(): number;
}

export interface LastRoomKeeper {
  /** The player is in this room, and the loading screen is gone. Said again of
   *  the same one, it is no new visit: a computer they left on may join it
   *  again by itself. */
  entered(roomId: string): void;
  /** They pressed or clicked something. */
  used(): void;
  /** The page closes. */
  left(): void;
  /** Another player takes over this computer: nothing more is written of the
   *  one who was in the room, until somebody is in one again. */
  stop(): void;
}

export function createLastRoomKeeper(deps: KeeperDeps): LastRoomKeeper {
  let settling: ReturnType<typeof setTimeout> | undefined;
  let rounds: ReturnType<typeof setInterval> | undefined;
  /** The room the player is in; '' before they are in one. */
  let room = '';
  /** How often that changed: back in the same room is another visit. */
  let visits = 0;
  /** When they last used the game, by this computer's clock… */
  let lastUse = 0;
  /** …and the moment a note gives for it, after all notes known at the time
   *  (momentAfter). One that comes in afterwards and is later still counts:
   *  they may have gone on to that computer. */
  let moment = 0;
  /** The moment the home was told of last. */
  let atHome = 0;
  /** They may have been at another computer since the DHT was read last. */
  let unread = false;

  /** The newest note of another computer, by its time. */
  const theirs = (): number => otherComputers(deps.pub())?.note?.at ?? 0;
  /** The player was in this room at least until they last used the game. */
  const stayed = (): void => {
    if (room && moment > lastRoomAt()) putLastRoomAt(moment);
  };
  /** This computer's own note. Null on the way to another room as well: the way
   *  into that one may be the answer already, while the time is still that of
   *  the room they left, and nobody knows yet whether the new one opens. */
  const own = async (): Promise<LastRoomNote | null> => {
    const here = await deps.here();
    return here && here.pass.roomId === room ? { at: lastRoomAt(), from: deps.me(), ...here } : null;
  };
  /** The home was not told of this note, and it is still this computer's newest. */
  const due = (note: LastRoomNote): boolean => room !== '' && note.at > atHome && note.at >= lastRoomAt();
  /** This computer's own note goes to the home, which can take long to answer:
   *  they may have walked on by then, into the home itself even, where the next
   *  note is written at once. This one must not take its place. */
  const tellHome = async (note: LastRoomNote): Promise<void> => {
    const write = due(note) && (await deps.placeAtHome(note));
    if (!write || !due(note)) return;
    write();
    atHome = note.at;
  };
  /** The newest note goes to the DHT, and this computer's own to the home. */
  const tell = async (): Promise<void> => {
    if (!otherComputers(deps.pub())) return;
    const visit = visits;
    if (unread) {
      unread = false;
      await deps.readDht();
    }
    stayed();
    const mine = await own();
    // They walked on meanwhile, or came back by now: that visit has its own turn,
    // once they have stayed for a moment.
    if (visits !== visit) return;
    const newest = newestNote([mine, otherComputers(deps.pub())?.note]);
    const left = await Promise.allSettled([newest && deps.writeDht(newest), mine && tellHome(mine)]);
    for (const one of left) if (one.status === 'rejected') console.warn('The note of the last room was not left:', one.reason);
  };
  const tellSoon = (): void => {
    clearTimeout(settling);
    settling = setTimeout(() => void tell(), SETTLE_MS);
  };
  const round = (): void => {
    unread = true;
    void tell();
  };
  const stop = (): void => {
    clearTimeout(settling);
    clearInterval(rounds);
    room = '';
    visits++;
    atHome = 0;
  };
  return {
    entered: (roomId) => {
      if (roomId === room) {
        stayed();
      } else {
        room = roomId;
        visits++;
        lastUse = deps.now();
        // After the note of the room before it too, or this one could have the
        // same time, and the DHT keeps the first it got of two such.
        moment = momentAfter(lastUse, Math.max(theirs(), lastRoomAt()));
        putLastRoomAt(moment);
      }
      clearInterval(rounds);
      rounds = setInterval(round, ROUND_MS);
      tellSoon();
    },
    used: () => {
      const away = deps.now() - lastUse > AWAY_MS;
      lastUse = deps.now();
      if (!room) return;
      const known = theirs();
      moment = momentAfter(lastUse, known);
      // Another computer's note is the newest there is, and they are here now,
      // whatever that computer's clock says.
      const behind = known > lastRoomAt();
      if (behind) stayed();
      if (!away && !behind) return;
      unread = true;
      tellSoon();
    },
    left: stayed,
    stop,
  };
}

// ── The line to the home ────────────────────────────────────────────────────

/** How long a line stays up after it was last asked for: as the computers that
 *  keep the home are linked, each takes what was written and says what it has. */
const LINE_MS = 60_000;

export interface HomeLineDeps {
  /** The home's own doc, while the player is in it and its state is here. */
  live(roomId: string): Y.Doc | null;
  /** A background session to the home (roomSession.ts). */
  open(roomId: string): Promise<RoomSession | null>;
}

/** The doc of the player's home, wherever they are; null while no computer
 *  that keeps it answers. */
export function createHomeLine({ live, open }: HomeLineDeps): (roomId: string) => Promise<Y.Doc | null> {
  let line: { roomId: string; session: Promise<RoomSession | null>; end: ReturnType<typeof setTimeout> } | null = null;
  const hangUp = (): void => {
    if (!line) return;
    clearTimeout(line.end);
    void line.session.then((session) => session?.close());
    line = null;
  };
  return async (roomId) => {
    const here = live(roomId);
    if (here) return here;
    const kept = line?.roomId === roomId ? await line.session : null;
    if (!kept || kept.closed) {
      hangUp();
      const mine = { roomId, session: open(roomId), end: setTimeout(hangUp, LINE_MS) };
      line = mine;
      // The node behind it started anew: what this copy says is old from then on.
      void mine.session.then((session) => session?.lost).then(() => { if (line === mine) hangUp(); });
    } else if (line) {
      clearTimeout(line.end);
      line.end = setTimeout(hangUp, LINE_MS);
    }
    return (await line?.session)?.doc ?? null;
  };
}
