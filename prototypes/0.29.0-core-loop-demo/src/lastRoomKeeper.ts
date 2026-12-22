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
 *  - A player with one computer has none of this. It begins when a backup is
 *    copied, or another install under the player's key turns up in a room:
 *    notes go out from then on, and a start looks for others' beside
 *    everything else. It waits for them only once another computer was heard
 *    of ({@link waitsForOthers}).
 */
import type * as Y from 'yjs';
import { lastRoomAt, putLastRoomAt } from './lastRoom';
import {
  hourOf, hoursToRead, momentAfter, newestNote, noteKey, openFromDht, readNote, sealForDht, type LastRoomNote,
} from './lastRoomNote';
import type { RoomSession } from './roomSession';

// ── What this computer knows of the player's others ─────────────────────────

const KEY = 'ssf-other-computers';

export interface OtherComputers {
  /** When one was last heard of, in ms. 0: none was, there may be one. */
  heard: number;
  /** The newest note of theirs. */
  note: LastRoomNote | null;
}

/** Null for a player who plays on this computer alone, as far as it knows. */
export function otherComputers(pub: string): OtherComputers | null {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Record<string, unknown> | null;
    if (raw?.pub !== pub) return null;
    return { heard: typeof raw.heard === 'number' ? raw.heard : 0, note: readNote(raw.note) };
  } catch {
    return null;
  }
}

function put(pub: string, others: OtherComputers): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ v: 1, pub, ...others }));
  } catch {
    /* privacy mode: each computer goes by itself */
  }
}

/** The player may play on others too: they copied their backup, say. `heard` is
 *  now where they do for certain. True when this computer knew of none. */
export function expectOthers(pub: string, heard = 0): boolean {
  const known = otherComputers(pub);
  if (!known || heard > known.heard) put(pub, { heard, note: known?.note ?? null });
  return !known;
}

/** A note of another computer came in. */
export function hearNote(pub: string, note: LastRoomNote): void {
  const known = otherComputers(pub);
  put(pub, { heard: Math.max(known?.heard ?? 0, note.at), note: newestNote([known?.note, note]) });
}

/** A computer that was not heard of for this long is not waited for. */
const WAIT_FOR_MS = 30 * 24 * 3_600_000;

/** Whether a start waits for what the others say. */
export function waitsForOthers(pub: string, now: number): boolean {
  const others = otherComputers(pub);
  return others !== null && now - others.heard < WAIT_FOR_MS;
}

// ── The two requests to this computer's node (dht_note.rs) ──────────────────

/** Longer than the node itself waits for the DHT. */
const READ_MS = 20_000;

/** Every note of the player's that the DHT still holds. */
export async function readDhtNotes(origin: string, now: number): Promise<LastRoomNote[]> {
  const ofHour = async (hour: number): Promise<(LastRoomNote | null)[]> => {
    const res = await fetch(`${origin}/api/dht/note?k=${noteKey(hour)}`, { redirect: 'error', signal: AbortSignal.timeout(READ_MS) });
    const { notes } = (await res.json()) as { notes?: unknown };
    if (!Array.isArray(notes)) return [];
    return Promise.all(notes.map((item: { v?: unknown }) => openFromDht({ v: String(item?.v) }, hour)));
  };
  const read = await Promise.all(hoursToRead(now).map((hour) => ofHour(hour).catch(() => [])));
  return read.flat().filter((note) => note !== null);
}

/** Leave `note` on the DHT, under this hour's key. */
export async function writeDhtNote(origin: string, note: LastRoomNote, now: number): Promise<void> {
  const item = await sealForDht(note, hourOf(now));
  if (item) await fetch(`${origin}/api/dht/note`, { method: 'POST', body: JSON.stringify(item), redirect: 'error' });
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

/** Look for where the player was last. The answer says whether the loading
 *  screen should still wait. */
export function lookForLastRoom({ node, dht, home, now }: LookDeps): () => boolean {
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
    const waited = now() - since;
    if (!asked) return waited < NODE_WAIT_MS;
    if (onDht === null) return waited < DHT_WAIT_MS;
    return !onDht && mayBeAtHome && waited < HOME_WAIT_MS;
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
  readDht(): Promise<LastRoomNote[]>;
  writeDht(note: LastRoomNote): Promise<void>;
  leaveAtHome(note: LastRoomNote): Promise<void>;
  heard(notes: readonly LastRoomNote[]): void;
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
}

export function createLastRoomKeeper(deps: KeeperDeps): LastRoomKeeper {
  let settling: ReturnType<typeof setTimeout> | undefined;
  let rounds: ReturnType<typeof setInterval> | undefined;
  let room = '';
  let lastUse = 0;
  /** The player was in this room at least until they last used the game. */
  const stayed = (): boolean => {
    if (rounds === undefined || lastUse <= lastRoomAt()) return false;
    putLastRoomAt(lastUse);
    return true;
  };
  const own = async (): Promise<LastRoomNote | null> => {
    const here = await deps.here();
    return here && { at: lastRoomAt(), from: deps.me(), ...here };
  };
  const leave = async (onDht: LastRoomNote | null, atHome: LastRoomNote | null): Promise<void> => {
    const left = await Promise.allSettled([onDht && deps.writeDht(onDht), atHome && deps.leaveAtHome(atHome)]);
    for (const one of left) if (one.status === 'rejected') console.warn('The note of the last room was not left:', one.reason);
  };
  const note = async (): Promise<void> => {
    if (!otherComputers(deps.pub())) return;
    const mine = await own();
    await leave(mine, mine);
  };
  const round = async (): Promise<void> => {
    if (!otherComputers(deps.pub())) return;
    deps.heard(await deps.readDht());
    const played = stayed();
    const mine = await own();
    await leave(newestNote([mine, otherComputers(deps.pub())?.note]), played ? mine : null);
  };
  return {
    entered: (roomId) => {
      if (roomId === room) {
        stayed();
      } else {
        room = roomId;
        lastUse = deps.now();
        putLastRoomAt(momentAfter(lastUse, otherComputers(deps.pub())?.note?.at ?? 0));
      }
      clearTimeout(settling);
      clearInterval(rounds);
      settling = setTimeout(() => void note(), SETTLE_MS);
      rounds = setInterval(() => void round(), ROUND_MS);
    },
    used: () => {
      const away = deps.now() - lastUse > AWAY_MS;
      lastUse = deps.now();
      if (!away || rounds === undefined) return;
      clearTimeout(settling);
      settling = setTimeout(() => void round(), SETTLE_MS);
    },
    left: () => void stayed(),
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
      line = { roomId, session: open(roomId), end: setTimeout(hangUp, LINE_MS) };
    } else if (line) {
      clearTimeout(line.end);
      line.end = setTimeout(hangUp, LINE_MS);
    }
    return (await line?.session)?.doc ?? null;
  };
}
