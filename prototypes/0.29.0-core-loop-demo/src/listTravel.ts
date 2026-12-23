/**
 * 📋✉️ How a list that goes along with the player (playerList.ts) gets from one
 * of their computers to the next: the same two ways as the note of their last
 * room (lastRoomNote.ts), and sealed like it, so that nobody else can read it.
 *
 *  - On the DHT, which keeps it for about two hours after a game last wrote it.
 *    Three to five entries fit in one item there, so a longer list is cut in
 *    parts, the latest word first.
 *  - In the player's home, the whole of it, for as long as a computer that
 *    keeps a copy of that room is on: another one of theirs, or a friend's.
 *
 * A computer first reads what lies there and takes in what it did not know
 * itself. Then it leaves the list as it has it now, in place of what it read and
 * of nothing else. So the list of another computer never goes before it was seen,
 * and all of them come to the same.
 *
 * A player with one computer has none of this (lastRoomKeeper.ts
 * `otherComputers`).
 */
import type * as Y from 'yjs';
import type { Entry, News } from './playerList';
import {
  DHT_SEALED, SEAL_ADDS, b64, dayOf, hourOf, hoursToRead, momentAfter, noteKind, readDhtItems, roomNote, writeDhtItem,
  type DhtWrite, type NoteKind, type RoomNote,
} from './sealedNotes';

/** A list as what carries it sees it. */
export interface Travelling<E extends Entry> {
  notes: NoteKind;
  /** The room-doc map of the player's home that it lies in, under a name that
   *  comes from whose it is and from what it says. So there is one of each player
   *  whose home it is, or more where their computers wrote before they saw each
   *  other's. */
  homeMap: string;
  read(raw: unknown): E | null;
  /** The list as this computer has it, the latest word first. */
  all(pub: string, now: number): E[];
  /** Take in what the list of another one says. Returns what is new by it. */
  hear(pub: string, said: readonly E[], now: number): News<E>[];
  /** What of it goes on the DHT, which has less room for it than the home. */
  forDht(list: readonly E[], now: number): E[];
}

/** In characters, sealed. No list gets near that (playerList.ts `max`). */
const LONGEST = 1_000_000;
/** What the notes of one list are sealed by, apart from every other one's. */
export const listNotes = (name: string): NoteKind => noteKind(name, `ssf-${name}:v1`, LONGEST);
/** What is over, or did not come to be yet, is spoken of on the DHT for this
 *  long. The home has it for longer. */
export const PASSING_MS = 30 * 24 * 3_600_000;
const text = new TextEncoder();

// ── On the DHT ──────────────────────────────────────────────────────────────

/** Parts a list is cut in at most: some 60 entries. */
const PARTS_MAX = 16;
/** So many of all the lists' requests are with this computer's node at a time. A
 *  browser has six lines to it, and the note of the last room goes ahead. */
const AT_ONCE = 4;
let underWay = 0;
const waiting: (() => void)[] = [];

async function inTurn<T>(request: () => Promise<T>): Promise<T> {
  if (underWay < AT_ONCE) underWay++;
  else await new Promise<void>((go) => waiting.push(go)); // in place of one that is done
  try {
    return await request();
  } finally {
    const next = waiting.shift();
    if (next) next();
    else underWay--;
  }
}

/** Where the first part of a list lies. Every computer writes there. */
const onDht = (hour: number): string => `dht:${hour}`;
/** Where another part of it lies. `name` comes from what is in these parts, so
 *  whoever has the first part of one list never finds those of another. */
const further = (hour: number, name: string, part: number): string => `dht:${hour}:${name}:${part}`;

/** What the first part says of the others. */
interface Others {
  parts: number;
  name: string;
}

/** One part: the computers named in it, each once, and the entries, which name a
 *  computer by its place among those. */
function writePart(entries: readonly Entry[], others?: Others): string {
  const ids = [...new Set(entries.flatMap((entry) => entry.nodes ?? []))];
  const m = entries.map(({ nodes, ...rest }) => (nodes ? { ...rest, on: nodes.map((id) => ids.indexOf(id)) } : rest));
  return JSON.stringify({ v: 1, ...others, ids, m });
}

type Part<E> = Others & { entries: E[] };

function readPart<E extends Entry>(list: Travelling<E>, raw: unknown): Part<E> | null {
  const { v, parts, name, ids, m } = (raw ?? {}) as Record<string, unknown>;
  if (v !== 1 || !Array.isArray(ids) || !Array.isArray(m)) return null;
  const entries = m.map((one) => {
    const { on, ...rest } = (one ?? {}) as Record<string, unknown>;
    return list.read(Array.isArray(on) ? { ...rest, nodes: on.map((i: number) => ids[i] as unknown) } : rest);
  });
  return { parts: Math.min(Number(parts) || 1, PARTS_MAX), name: String(name), entries: entries.filter((one) => one !== null) };
}

/** The entries in parts that fit in an item each. One that no item could take
 *  stays out: the home has it. */
export function inParts<E extends Entry>({ notes }: Travelling<E>, entries: readonly E[]): { first: string; others: string[]; name: string } {
  const most: Others = { parts: PARTS_MAX, name: notes.tag('') };
  const fits = (some: readonly E[], others?: Others): boolean =>
    text.encode(writePart(some, others)).length <= DHT_SEALED - SEAL_ADDS;
  const fitting = entries.filter((entry) => fits([entry], most));
  if (fits(fitting)) return { first: writePart(fitting), others: [], name: '' };
  const parts: E[][] = [[]];
  for (const entry of fitting) {
    if (!fits([...parts.at(-1)!, entry], parts.length === 1 ? most : undefined)) parts.push([]);
    parts.at(-1)!.push(entry);
  }
  const others = parts.slice(1, PARTS_MAX).map((some) => writePart(some));
  const name = notes.tag(others.join('\n'));
  return { first: writePart(parts[0], { parts: 1 + others.length, name }), others, name };
}

/** The first parts that lie there under the keys of one hour, and their versions:
 *  null where there may be more of them. */
interface OfHour<E> {
  firsts: Part<E>[];
  versions: number[] | null;
}
/** The further parts that were asked for, by the name they have in common. */
type Asked<E> = Map<string, Promise<(Part<E> | null)[]>>;

/** Everything there of one hour. The further parts of it are in `asked` then. */
async function readHour<E extends Entry>(list: Travelling<E>, origin: string, hour: number, asked: Asked<E>): Promise<OfHour<E>> {
  const { notes } = list;
  const place = onDht(hour);
  const { items, whole } = await inTurn(() => readDhtItems(origin, notes.dhtKey(place)));
  const firsts = (await Promise.all(items.map(async ({ v }) => readPart(list, await notes.open(place, v))))).filter((part) => part !== null);
  const readFurther = async (there: string): Promise<Part<E> | null> => {
    const [item] = (await inTurn(() => readDhtItems(origin, notes.dhtKey(there)))).items;
    return item ? readPart(list, await notes.open(there, item.v)) : null;
  };
  await Promise.all(firsts.map(({ parts, name }) => {
    // The same name, the same parts, whichever hour they lie under. One that is
    // gone, or did not come in, under the keys of another hour can lie under these.
    const known = asked.get(name) ?? Promise.resolve(Array.from({ length: parts - 1 }, () => null));
    const read = known.then((found) => Promise.all(found.map((part, i) => part ?? readFurther(further(hour, name, i + 1)))));
    asked.set(name, read);
    return read;
  }));
  return { firsts, versions: whole ? items.map(({ seq }) => seq) : null };
}

export interface OnDht<E> {
  entries: E[];
  /** The versions of the list under this hour's keys: one, or none yet, or more
   *  where not all of the DHT's nodes hold the same. Null where there may be more
   *  of it than came in: then nothing is written over it. */
  versions: number[] | null;
  /** All there is came in, for the hours before too. */
  whole: boolean;
}

/** What the player's computers left on the DHT in the hours it keeps. */
export async function readOnDht<E extends Entry>(list: Travelling<E>, origin: string, now: number): Promise<OnDht<E>> {
  const hours = hoursToRead(now);
  const asked: Asked<E> = new Map();
  const read = await Promise.all(hours.map((hour) => readHour(list, origin, hour, asked)));
  const others = new Map(await Promise.all([...asked].map(async ([name, parts]) => [name, await parts] as const)));
  const whole = ({ firsts, versions }: OfHour<E>): boolean =>
    versions !== null && firsts.every(({ name }) => others.get(name)!.every((part) => part !== null));
  const thisHour = read[hours.indexOf(hourOf(now))];
  return {
    entries: [...read.flatMap(({ firsts }) => firsts), ...[...others.values()].flat()].flatMap((part) => part?.entries ?? []),
    versions: whole(thisHour) ? thisHour.versions : null,
    whole: read.every(whole),
  };
}

/** Leave the list there under this hour's keys, in place of the `versions` that
 *  were read. `refused` where most nodes hold another one by now. */
export async function writeOnDht<E extends Entry>(
  list: Travelling<E>, origin: string, entries: readonly E[], now: number, versions: readonly number[],
): Promise<DhtWrite> {
  const { notes } = list;
  const { first, others, name } = inParts(list, list.forDht(entries, now));
  const hour = hourOf(now);
  const [latest = 0, ...earlier] = [...new Set(versions)].sort((a, b) => b - a);
  // All of them are sealed before the first goes out: another player, with another
  // key, may be on this computer by then.
  const [head, ...rest] = await Promise.all([
    notes.dhtItem(onDht(hour), momentAfter(now, latest), text.encode(first)),
    ...others.map((written, i) => notes.dhtItem(further(hour, name, i + 1), 1, text.encode(written))),
  ]);
  // The first part names the others, so it goes out once they are there. The list
  // that was read stands until then.
  const sent = await Promise.all(rest.map((item) => inTurn(() => writeDhtItem(origin, item))));
  if (sent.some((one) => one !== 'stored')) return 'lost';
  const written = await inTurn(() => writeDhtItem(origin, head, latest));
  // A node that holds an earlier version refused it, and so did one that holds a
  // list nobody has read yet: that one stays.
  let last = written;
  for (const version of earlier) if (last !== 'lost') last = await inTurn(() => writeDhtItem(origin, head, version));
  return written;
}

// ── In the home ─────────────────────────────────────────────────────────────

/** So many of the player's own are read at a time, and the others once these are
 *  one. Each of their computers leaves one at most. */
const OWN_MAX = 16;
/** A home takes no more of other players' than this; the one that was renewed
 *  longest ago makes room. */
const LISTS_MAX = 64;
/** Who looks at the room's doc sees the length of a list by this measure only. */
const LENGTH_STEP = 1024;
const RENEW_DAYS = 30;

const atHome = (roomId: string): string => `home:${roomId}`;

export interface InHome<E> {
  entries: E[];
  /** What the player's list takes the place of. */
  names: string[];
  /** Nothing else lies there under their name. */
  whole: boolean;
}

/** What lies in the home `doc` for the player. Whoever has a pass to the home can
 *  leave anything there, so what may be a list is opened one after the other, and
 *  never without end. What does not open is none, though it has the player's name:
 *  it goes with the ones that were read, or it could keep the others from ever
 *  being found. */
export async function readInHome<E extends Entry>({ notes, homeMap, read: readEntry }: Travelling<E>, doc: Y.Doc, roomId: string): Promise<InHome<E>> {
  const player = notes.tag('player');
  const own = [...doc.getMap<unknown>(homeMap).entries()].filter(([name]) => name.startsWith(player));
  const read: InHome<E> = { entries: [], names: [], whole: own.length <= OWN_MAX };
  for (const [name, raw] of own.slice(0, OWN_MAX)) {
    if (notes.tag('player') !== player) break; // none of these opens for another one, who is on this computer by now
    const said = await notes.open(atHome(roomId), roomNote(raw)?.sealed ?? '');
    const { v, m } = (said ?? {}) as Record<string, unknown>;
    if (said !== null && (v !== 1 || !Array.isArray(m))) continue; // a newer game's
    if (Array.isArray(m)) read.entries.push(...m.map(readEntry).filter((one) => one !== null));
    read.names.push(name);
  }
  return read;
}

/** Leave the list in the home `doc`, in place of what was read there, by its
 *  `names`. One that came in since has another name, and stays to be read, like
 *  any that there was no time for. Nothing is written where the list lies there
 *  already, nor once another player is on this computer: they would take the lists
 *  away and leave one that nobody finds. True where it was written. */
export async function leaveInHome<E extends Entry>(
  { notes, homeMap }: Travelling<E>, doc: Y.Doc, roomId: string, entries: readonly E[], now: number, names: readonly string[],
): Promise<boolean> {
  const written = text.encode(JSON.stringify({ v: 1, m: entries }));
  const length = Math.ceil((written.length + SEAL_ADDS) / LENGTH_STEP) * LENGTH_STEP;
  const player = notes.tag('player');
  const sealed = b64(await notes.seal(atHome(roomId), written, length));
  if (notes.tag('player') !== player) return false;
  if (sealed.length > LONGEST) return false; // none of their computers would open it
  const own = `${player}${notes.tag(sealed)}`;
  const lists = doc.getMap<unknown>(homeMap);
  const day = dayOf(now);
  const there = roomNote(lists.get(own));
  if (there?.sealed === sealed && day - there.day < RENEW_DAYS && names.every((name) => name === own)) return false;
  doc.transact(() => {
    for (const name of names) lists.delete(name);
    const others = [...lists.entries()].filter(([name]) => !name.startsWith(player));
    const byDay = others.map(([name, raw]) => ({ name, day: roomNote(raw)?.day ?? 0 })).sort((a, b) => b.day - a.day);
    for (const { name } of byDay.slice(LISTS_MAX - 1)) lists.delete(name);
    lists.set(own, { day, sealed } satisfies RoomNote);
  });
  return true;
}

// ── While the game runs ─────────────────────────────────────────────────────

/** A change goes out this long after it, together with what follows it at once. */
const SETTLE_MS = 3_000;
/** The DHT did not answer to the end, or did not take the list: it is asked again
 *  after this long, and then after twice as long each time… */
const ASK_AGAIN_MS = 30_000;
/** …so many times. By then the next round comes (lastRoomKeeper.ts). */
const ASK_AGAIN = 5;
/** So often it is read and written at once, where another computer wrote in
 *  between each time. */
const TRIES = 3;

export interface ExchangeDeps<E> {
  pub(): string;
  /** The player has other computers, as far as this one knows. */
  hasOthers(): boolean;
  /** What this computer knows by itself goes on its list. */
  notice(): void;
  /** Where this computer's node answers; null while it does not. */
  node(): string | null;
  /** The player's home; null while no computer that keeps it answers. */
  home(): Promise<{ roomId: string; doc: Y.Doc } | null>;
  /** Another computer said this first. */
  learned(news: readonly News<E>[]): void;
  now(): number;
}

export interface ListExchange {
  /** Read what the others left, and leave the list, in a moment. */
  soon(): void;
  /** The same, unless this was done for the player since the page was opened. */
  once(): void;
  /** Another player takes over this computer. */
  stop(): void;
}

export function createListExchange<E extends Entry>(list: Travelling<E>, deps: ExchangeDeps<E>): ListExchange {
  let settling: ReturnType<typeof setTimeout> | undefined;
  let done = false;
  let running = false;
  let again = false;
  /** How often in a row the DHT did not answer to the end, or take the list. */
  let cut = 0;
  const watched = new WeakSet<Y.Doc>();

  /** Take in what was read, and give back the list to leave. Null once another
   *  player is on this computer. */
  const takeIn = (pub: string, read: readonly E[]): E[] | null => {
    if (deps.pub() !== pub) return null;
    const news = list.hear(pub, read, deps.now());
    if (news.length > 0) {
      deps.learned(news);
      again = true; // the other way may have had its turn by now
    }
    return list.all(pub, deps.now());
  };
  /** False where the DHT has to be asked again later. */
  const byDht = async (pub: string): Promise<boolean> => {
    const origin = deps.node();
    if (!origin) return true;
    for (let tries = 0; tries < TRIES; tries++) {
      const now = deps.now();
      const { entries, versions, whole } = await readOnDht(list, origin, now);
      const left = takeIn(pub, entries);
      if (!left) return true;
      if (!versions || left.length === 0) return whole;
      const written = await writeOnDht(list, origin, left, now, versions);
      if (written !== 'refused') return whole && written === 'stored';
    }
    return false;
  };
  const byHome = async (pub: string): Promise<void> => {
    const home = await deps.home();
    if (!home) return;
    const { doc, roomId } = home;
    if (!watched.has(doc)) {
      watched.add(doc);
      doc.getMap(list.homeMap).observe((_event, { local }) => { if (!local) soon(); });
    }
    const { entries, names, whole } = await readInHome(list, doc, roomId);
    const left = takeIn(pub, entries);
    const written = left && (await leaveInHome(list, doc, roomId, left, deps.now(), names));
    // The rest of them, or once more: the player may have left their home while the
    // list was being sealed, and that copy of its data with it.
    if (written && (!whole || (await deps.home())?.doc !== doc)) again = true;
  };
  const exchange = async (): Promise<void> => {
    if (!deps.hasOthers()) return;
    if (running) {
      again = true;
      return;
    }
    running = true;
    done = true;
    try {
      deps.notice();
      const pub = deps.pub();
      const ways = await Promise.allSettled([byDht(pub), byHome(pub)]);
      for (const way of ways) if (way.status === 'rejected') console.warn(`A list of the player's (${list.homeMap}) did not get through:`, way.reason);
      const [dht] = ways;
      cut = dht.status === 'fulfilled' && dht.value ? 0 : cut + 1;
    } finally {
      running = false;
      if (again) soon();
      else if (cut > 0 && cut <= ASK_AGAIN && settling === undefined) after(ASK_AGAIN_MS * 2 ** (cut - 1));
      again = false;
    }
  };
  const after = (ms: number): void => {
    clearTimeout(settling);
    settling = setTimeout(() => {
      settling = undefined;
      void exchange();
    }, ms);
  };
  const soon = (): void => after(SETTLE_MS);
  return {
    soon,
    once: () => { if (!done) soon(); },
    stop: () => {
      clearTimeout(settling);
      settling = undefined;
      done = false;
      cut = 0;
    },
  };
}
