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
 * itself. Then it leaves the list as it has it now. So the list of another
 * computer is never written over by one that has not seen it, and all of them
 * come to the same.
 *
 * A player with one computer has none of this (lastRoomKeeper.ts
 * `otherComputers`).
 */
import type * as Y from 'yjs';
import { hearOfModules, myModules, readModule, type ModuleNews, type MyModule } from './myModules';
import {
  DHT_SEALED, SEAL_ADDS, b64, dayOf, hourOf, hoursToRead, momentAfter, noteKind, readDhtItems, roomNote, writeDhtItem,
  type RoomNote,
} from './sealedNotes';

const LIST = noteKind('my-modules', 'ssf-my-modules:v1');
const text = new TextEncoder();

// ── On the DHT ──────────────────────────────────────────────────────────────

/** Parts a list is cut in at most: some 30 modules. */
const PARTS_MAX = 8;
/** What is gone, and what was going to be built, is spoken of there for this
 *  long. The home has it for longer. */
const PASSING_MS = 30 * 24 * 3_600_000;

const onDht = (hour: number, part: number): string => `dht:${hour}:${part}`;

/** One part: how many there are, the computers named in it, each once, and the
 *  modules, which name a computer by its place among those. */
function writePart(parts: number, modules: readonly MyModule[]): Uint8Array {
  const ids = [...new Set(modules.flatMap((m) => m.nodes ?? []))];
  const m = modules.map(({ nodes, ...rest }) => (nodes ? { ...rest, on: nodes.map((id) => ids.indexOf(id)) } : rest));
  return text.encode(JSON.stringify({ v: 1, parts, ids, m }));
}

function readPart(raw: unknown): { parts: number; modules: MyModule[] } | null {
  const { v, parts, ids, m } = (raw ?? {}) as Record<string, unknown>;
  if (v !== 1 || !Array.isArray(ids) || !Array.isArray(m)) return null;
  const modules = m.map((one) => {
    const { on, ...rest } = (one ?? {}) as Record<string, unknown>;
    return readModule(Array.isArray(on) ? { ...rest, nodes: on.map((i: number) => ids[i] as unknown) } : rest);
  });
  return { parts: Math.min(Number(parts) || 1, PARTS_MAX), modules: modules.filter((one) => one !== null) };
}

/** The list in parts that fit in an item each. A module that no item could take
 *  stays out: the home has it. */
export function inParts(list: readonly MyModule[]): Uint8Array[] {
  const fits = (modules: readonly MyModule[]): boolean => writePart(PARTS_MAX, modules).length <= DHT_SEALED - SEAL_ADDS;
  const parts: MyModule[][] = [];
  for (const module of list) {
    const last = parts.at(-1);
    if (last && fits([...last, module])) last.push(module);
    else if (fits([module])) parts.push([module]);
  }
  const kept = parts.slice(0, PARTS_MAX);
  return kept.map((modules) => writePart(kept.length, modules));
}

/** What the DHT has of the list under the keys of one hour, and the version
 *  each part of it is at. No versions: it did not answer to the end, and may
 *  hold a later one than came in. */
async function readHour(origin: string, hour: number): Promise<{ modules: MyModule[]; versions: number[] | null }> {
  const modules: MyModule[] = [];
  const versions: number[] = [];
  for (let part = 0, parts = 1; part < parts; part++) {
    const place = onDht(hour, part);
    const { items, whole } = await readDhtItems(origin, LIST.dhtKey(place));
    versions.push(Math.max(0, ...items.map((item) => item.seq)));
    for (const item of items) {
      const read = readPart(await LIST.open(place, item.v));
      if (!read) continue;
      modules.push(...read.modules);
      if (part === 0) parts = Math.max(parts, read.parts);
    }
    if (!whole) return { modules, versions: null };
  }
  return { modules, versions };
}

export interface OnDht {
  modules: MyModule[];
  /** The version each part under this hour's keys is at. Null where that could
   *  not be told: then nothing is written over it. */
  versions: number[] | null;
}

/** What the player's computers left on the DHT in the hours it keeps. */
export async function readOnDht(origin: string, now: number): Promise<OnDht> {
  const hours = hoursToRead(now);
  const read = await Promise.all(hours.map((hour) => readHour(origin, hour)));
  return { modules: read.flatMap((one) => one.modules), versions: read[hours.indexOf(hourOf(now))].versions };
}

/** Leave the list there, under this hour's keys. */
export async function writeOnDht(origin: string, list: readonly MyModule[], now: number, versions: readonly number[]): Promise<void> {
  const parts = inParts(list.filter((m) => m.is === 'own' || now - m.at < PASSING_MS));
  // All of them are sealed before the first goes out: another player, with another
  // key, may be on this computer by then.
  const items = await Promise.all(
    parts.map((written, part) => LIST.dhtItem(onDht(hourOf(now), part), momentAfter(now, versions[part] ?? 0), written)),
  );
  for (const item of items) await writeDhtItem(origin, item);
}

// ── In the home ─────────────────────────────────────────────────────────────

/** The room-doc map of the player's home that the list lies in: one of each
 *  player whose home it is. */
export const HOME_LISTS_MAP = 'playerModules';
/** A home takes no more of them than this; the one that was renewed longest ago
 *  makes room. */
const LISTS_MAX = 64;
/** Who looks at the room's doc sees the length of a list by this measure only. */
const LENGTH_STEP = 1024;
const RENEW_DAYS = 30;

const atHome = (roomId: string): string => `home:${roomId}`;

/** What lies in the home `doc` for the player: their modules, and how they are
 *  written there. */
export async function readInHome(doc: Y.Doc, roomId: string): Promise<{ modules: MyModule[]; sealed?: string }> {
  const sealed = roomNote(doc.getMap(HOME_LISTS_MAP).get(LIST.tag('player')))?.sealed;
  const raw = (sealed ? await LIST.open(atHome(roomId), sealed) : null) as { v?: unknown; m?: unknown } | null;
  const modules = raw?.v === 1 && Array.isArray(raw.m) ? raw.m.map(readModule).filter((m) => m !== null) : [];
  return { modules, sealed };
}

/** Leave the list in the home `doc`, where it is not what lies there already.
 *  `read` is what it was read from: a word of another computer that came in
 *  since is not written over, and is taken in first, next time. */
export async function leaveInHome(doc: Y.Doc, roomId: string, list: readonly MyModule[], now: number, read?: string): Promise<void> {
  const own = LIST.tag('player');
  const written = text.encode(JSON.stringify({ v: 1, m: list }));
  const length = Math.ceil((written.length + SEAL_ADDS) / LENGTH_STEP) * LENGTH_STEP;
  const sealed = b64(await LIST.seal(atHome(roomId), written, length));
  const lists = doc.getMap<unknown>(HOME_LISTS_MAP);
  const day = dayOf(now);
  const there = roomNote(lists.get(own));
  if (there?.sealed !== read) return;
  if (there?.sealed === sealed && day - there.day < RENEW_DAYS) return;
  doc.transact(() => {
    const others = [...lists.entries()].filter(([key]) => key !== own).map(([key, raw]) => ({ key, day: roomNote(raw)?.day ?? 0 }));
    others.sort((a, b) => b.day - a.day);
    for (const { key } of others.slice(LISTS_MAX - 1)) lists.delete(key);
    lists.set(own, { day, sealed } satisfies RoomNote);
  });
}

// ── While the game runs ─────────────────────────────────────────────────────

/** A change goes out this long after it, together with what follows it at once. */
const SETTLE_MS = 3_000;
/** The DHT did not answer to the end, so nothing was left there: it is asked
 *  again after this long, and then after twice as long each time… */
const ASK_AGAIN_MS = 30_000;
/** …so many times. By then the next round comes (lastRoomKeeper.ts). */
const ASK_AGAIN = 5;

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
  /** How often in a row the DHT did not answer to the end. */
  let cut = 0;
  const watched = new WeakSet<Y.Doc>();

  /** Take in what was read, and give back the list to leave. Null once another
   *  player is on this computer. */
  const takeIn = (pub: string, modules: readonly MyModule[]): MyModule[] | null => {
    if (deps.pub() !== pub) return null;
    const news = hearOfModules(pub, modules, deps.now());
    if (news.length > 0) {
      deps.learned(news);
      again = true; // the other way may have had its turn by now
    }
    return myModules(pub, deps.now());
  };
  /** False where the DHT did not answer to the end. */
  const byDht = async (pub: string): Promise<boolean> => {
    const origin = deps.node();
    if (!origin) return true;
    const now = deps.now();
    const { modules, versions } = await readOnDht(origin, now);
    const list = takeIn(pub, modules);
    if (list && versions) await writeOnDht(origin, list, now, versions);
    return versions !== null;
  };
  const byHome = async (pub: string): Promise<void> => {
    const home = await deps.home();
    if (!home) return;
    const { doc, roomId } = home;
    if (!watched.has(doc)) {
      watched.add(doc);
      doc.getMap(HOME_LISTS_MAP).observe((_event, { local }) => { if (!local) soon(); });
    }
    const { modules, sealed } = await readInHome(doc, roomId);
    const list = takeIn(pub, modules);
    if (list) await leaveInHome(doc, roomId, list, deps.now(), sealed);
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
      cut = dht.status === 'fulfilled' && !dht.value ? cut + 1 : 0;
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
    },
  };
}
