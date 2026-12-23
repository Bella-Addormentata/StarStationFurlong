/**
 * 🏘️✉️ How the list of the player's modules (myModules.ts) gets from one of
 * their computers to the next: the same two ways as the note of their last room
 * (lastRoomNote.ts), and sealed like it, so that nobody else can read it.
 *
 *  - On the DHT, which keeps it for about two hours after a game last wrote it.
 *    Three to five modules fit in one item there, so a longer list is cut in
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
import { hearOfModules, myModules, readModule, sayWaysAgain, type ModuleNews, type MyModule } from './myModules';
import {
  DHT_SEALED, SEAL_ADDS, b64, dayOf, hourOf, hoursToRead, momentAfter, noteKind, readDhtItems, roomNote, writeDhtItem,
  type DhtWrite, type RoomNote,
} from './sealedNotes';

/** A list can have 200 modules (myModules.ts), of far less than 3 KB each. In
 *  characters, sealed. */
const LONGEST = 1_000_000;
const LIST = noteKind('my-modules', 'ssf-my-modules:v1', LONGEST);
const text = new TextEncoder();

// ── On the DHT ──────────────────────────────────────────────────────────────

/** Parts a list is cut in at most: some 30 modules. */
const PARTS_MAX = 8;
/** What is gone, and what was going to be built, is spoken of there for this
 *  long. The home has it for longer. */
const PASSING_MS = 30 * 24 * 3_600_000;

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

/** One part: the computers named in it, each once, and the modules, which name a
 *  computer by its place among those. */
function writePart(modules: readonly MyModule[], others?: Others): string {
  const ids = [...new Set(modules.flatMap((m) => m.nodes ?? []))];
  const m = modules.map(({ nodes, ...rest }) => (nodes ? { ...rest, on: nodes.map((id) => ids.indexOf(id)) } : rest));
  return JSON.stringify({ v: 1, ...others, ids, m });
}

function readPart(raw: unknown): (Others & { modules: MyModule[] }) | null {
  const { v, parts, name, ids, m } = (raw ?? {}) as Record<string, unknown>;
  if (v !== 1 || !Array.isArray(ids) || !Array.isArray(m)) return null;
  const modules = m.map((one) => {
    const { on, ...rest } = (one ?? {}) as Record<string, unknown>;
    return readModule(Array.isArray(on) ? { ...rest, nodes: on.map((i: number) => ids[i] as unknown) } : rest);
  });
  return { parts: Math.min(Number(parts) || 1, PARTS_MAX), name: String(name), modules: modules.filter((one) => one !== null) };
}

/** The list in parts that fit in an item each. A module that no item could take
 *  stays out: the home has it. */
export function inParts(list: readonly MyModule[]): { first: string; others: string[]; name: string } {
  const most: Others = { parts: PARTS_MAX, name: LIST.tag('') };
  const fits = (modules: readonly MyModule[], others?: Others): boolean =>
    text.encode(writePart(modules, others)).length <= DHT_SEALED - SEAL_ADDS;
  const fitting = list.filter((module) => fits([module], most));
  if (fits(fitting)) return { first: writePart(fitting), others: [], name: '' };
  const parts: MyModule[][] = [[]];
  for (const module of fitting) {
    if (!fits([...parts.at(-1)!, module], parts.length === 1 ? most : undefined)) parts.push([]);
    parts.at(-1)!.push(module);
  }
  const others = parts.slice(1, PARTS_MAX).map((modules) => writePart(modules));
  const name = LIST.tag(others.join('\n'));
  return { first: writePart(parts[0], { parts: 1 + others.length, name }), others, name };
}

/** What lies there under the keys of one hour, and the versions of it. */
type OfHour = Pick<OnDht, 'modules' | 'versions'>;

async function readHour(origin: string, hour: number): Promise<OfHour> {
  const place = onDht(hour);
  const { items, whole } = await readDhtItems(origin, LIST.dhtKey(place));
  const firsts = (await Promise.all(items.map(async ({ v }) => readPart(await LIST.open(place, v))))).filter((part) => part !== null);
  const named = new Set(firsts.flatMap(({ parts, name }) => Array.from({ length: parts - 1 }, (_, i) => further(hour, name, i + 1))));
  const others = await Promise.all([...named].map(async (there) => {
    const [item] = (await readDhtItems(origin, LIST.dhtKey(there))).items;
    return item ? readPart(await LIST.open(there, item.v)) : null;
  }));
  return {
    modules: [...firsts, ...others].flatMap((part) => part?.modules ?? []),
    versions: whole && others.every((part) => part !== null) ? items.map(({ seq }) => seq) : null,
  };
}

export interface OnDht {
  modules: MyModule[];
  /** The versions of the list under this hour's keys: one, or none yet, or more
   *  where not all of the DHT's nodes hold the same. Null where there may be more
   *  of it than came in: then nothing is written over it. */
  versions: number[] | null;
  /** All there is came in, for the hours before too. */
  whole: boolean;
}

/** What the player's computers left on the DHT in the hours it keeps. */
export async function readOnDht(origin: string, now: number): Promise<OnDht> {
  const hours = hoursToRead(now);
  const read = await Promise.all(hours.map((hour) => readHour(origin, hour)));
  return {
    modules: read.flatMap(({ modules }) => modules),
    versions: read[hours.indexOf(hourOf(now))].versions,
    whole: read.every(({ versions }) => versions !== null),
  };
}

/** Leave the list there under this hour's keys, in place of the `versions` that
 *  were read. `refused` where most nodes hold another one by now. */
export async function writeOnDht(origin: string, list: readonly MyModule[], now: number, versions: readonly number[]): Promise<DhtWrite> {
  const { first, others, name } = inParts(list.filter((m) => m.is === 'own' || now - m.at < PASSING_MS));
  const hour = hourOf(now);
  const [latest = 0, ...earlier] = [...new Set(versions)].sort((a, b) => b - a);
  // All of them are sealed before the first goes out: another player, with another
  // key, may be on this computer by then.
  const [head, ...rest] = await Promise.all([
    LIST.dhtItem(onDht(hour), momentAfter(now, latest), text.encode(first)),
    ...others.map((written, i) => LIST.dhtItem(further(hour, name, i + 1), 1, text.encode(written))),
  ]);
  // The first part names the others, so it goes out once they are there. The list
  // that was read stands until then.
  const sent = await Promise.all(rest.map((item) => writeDhtItem(origin, item)));
  if (sent.some((one) => one !== 'stored')) return 'lost';
  const written = await writeDhtItem(origin, head, latest);
  // A node that holds an earlier version refused it, and so did one that holds a
  // list nobody has read yet: that one stays.
  let last = written;
  for (const version of earlier) if (last !== 'lost') last = await writeDhtItem(origin, head, version);
  return written;
}

// ── In the home ─────────────────────────────────────────────────────────────

/** The room-doc map of the player's home that the list lies in, under a name that
 *  comes from whose it is and from what it says. So there is one of each player
 *  whose home it is, or more where their computers wrote before they saw each
 *  other's. */
export const HOME_LISTS_MAP = 'playerModules';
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

export interface InHome {
  modules: MyModule[];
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
export async function readInHome(doc: Y.Doc, roomId: string): Promise<InHome> {
  const player = LIST.tag('player');
  const own = [...doc.getMap<unknown>(HOME_LISTS_MAP).entries()].filter(([name]) => name.startsWith(player));
  const read: InHome = { modules: [], names: [], whole: own.length <= OWN_MAX };
  for (const [name, raw] of own.slice(0, OWN_MAX)) {
    if (LIST.tag('player') !== player) break; // none of these opens for another one, who is on this computer by now
    const said = await LIST.open(atHome(roomId), roomNote(raw)?.sealed ?? '');
    const { v, m } = (said ?? {}) as Record<string, unknown>;
    if (said !== null && (v !== 1 || !Array.isArray(m))) continue; // a newer game's
    if (Array.isArray(m)) read.modules.push(...m.map(readModule).filter((one) => one !== null));
    read.names.push(name);
  }
  return read;
}

/** Leave the list in the home `doc`, in place of what was read there, by its
 *  `names`. One that came in since has another name, and stays to be read, like
 *  any that there was no time for. Nothing is written where the list lies there
 *  already, nor once another player is on this computer: they would take the lists
 *  away and leave one that nobody finds. True where it was written. */
export async function leaveInHome(doc: Y.Doc, roomId: string, list: readonly MyModule[], now: number, names: readonly string[]): Promise<boolean> {
  const written = text.encode(JSON.stringify({ v: 1, m: list }));
  const length = Math.ceil((written.length + SEAL_ADDS) / LENGTH_STEP) * LENGTH_STEP;
  const player = LIST.tag('player');
  const sealed = b64(await LIST.seal(atHome(roomId), written, length));
  if (LIST.tag('player') !== player) return false;
  if (sealed.length > LONGEST) return false; // none of their computers would open it
  const own = `${player}${LIST.tag(sealed)}`;
  const lists = doc.getMap<unknown>(HOME_LISTS_MAP);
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

export interface ExchangeDeps {
  pub(): string;
  /** The player has other computers, as far as this one knows. */
  hasOthers(): boolean;
  /** What this computer knows of the player's modules goes on its list. */
  notice(): void;
  /** Where this computer's node answers; null while it does not. */
  node(): string | null;
  /** The player's home; null while no computer that keeps it answers. */
  home(): Promise<{ roomId: string; doc: Y.Doc } | null>;
  /** Another computer said this first. */
  learned(news: readonly ModuleNews[]): void;
  now(): number;
}

export interface ModuleExchange {
  /** Read what the others left, and leave the list, in a moment. */
  soon(): void;
  /** The same, unless this was done for the player since the page was opened. */
  once(): void;
  /** Another player takes over this computer. */
  stop(): void;
}

export function createModuleExchange(deps: ExchangeDeps): ModuleExchange {
  let settling: ReturnType<typeof setTimeout> | undefined;
  let done = false;
  let running = false;
  let again = false;
  /** How often in a row the DHT did not answer to the end, or take the list. */
  let cut = 0;
  const watched = new WeakSet<Y.Doc>();

  /** Take in what was read, and give back the list to leave. Null once another
   *  player is on this computer. */
  const takeIn = (pub: string, modules: readonly MyModule[]): MyModule[] | null => {
    if (deps.pub() !== pub) return null;
    const news = hearOfModules(pub, modules, deps.now());
    if (news.length > 0) {
      sayWaysAgain(pub, news, deps.now());
      deps.learned(news);
      again = true; // the other way may have had its turn by now
    }
    return myModules(pub, deps.now());
  };
  /** False where the DHT has to be asked again later. */
  const byDht = async (pub: string): Promise<boolean> => {
    const origin = deps.node();
    if (!origin) return true;
    for (let tries = 0; tries < TRIES; tries++) {
      const now = deps.now();
      const { modules, versions, whole } = await readOnDht(origin, now);
      const list = takeIn(pub, modules);
      if (!list) return true;
      if (!versions || list.length === 0) return whole;
      const written = await writeOnDht(origin, list, now, versions);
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
      doc.getMap(HOME_LISTS_MAP).observe((_event, { local }) => { if (!local) soon(); });
    }
    const { modules, names, whole } = await readInHome(doc, roomId);
    const list = takeIn(pub, modules);
    const written = list && (await leaveInHome(doc, roomId, list, deps.now(), names));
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
      for (const way of ways) if (way.status === 'rejected') console.warn('The list of modules did not get through:', way.reason);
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
