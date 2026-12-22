/**
 * 🏘️ The list of the player's modules, the same on every computer they play on
 * (owner, 2026-12-22: "What if a player has multiple computers they would like
 * to play the game on, how can they switch back and forth?").
 *
 * A computer learns that a module is the player's while they are in it
 * (deeds.ts), so each knew only the ones they had been in there. This list has
 * them all: what a module is called, the way in, the venture it belongs to,
 * and for one nobody has been in yet, what was picked for it. How it gets from
 * one computer to the next is in myModulesTravel.ts.
 *
 * Every entry says when it was said, and since when the module is theirs or is
 * no longer. Of two entries on one module the later word on each of these counts,
 * whichever computer it is from: a new name from one that has not heard of a
 * hand-over does not undo it. So copies that each missed what another one heard
 * come out the same again, in any order. A module that is no longer theirs stays
 * on the list as gone, or an older copy would bring it back.
 *
 * What an entry from a newer game says beside this is kept in it as it is: the
 * signed deed of a module, or the NFT that stands for it, can be added without
 * an older game on the player's other computer losing it.
 */
import { isPick, type ModulePick } from './mintedModules';
import { momentAfter } from './sealedNotes';

export interface MyModule {
  roomId: string;
  /** When this was said, in ms ({@link momentAfter}). */
  at: number;
  /** `own`: it is theirs. `building`: robots are at it, or nobody has been in
   *  it yet. `gone`: it is theirs no longer. */
  is: 'own' | 'building' | 'gone';
  /** When it became that, where one of their computers saw it happen. */
  since?: number;
  /** What it is called; '' for one without a name of its own. */
  name: string;
  /** The way in: the room's key, and the ids of the computers that keep it. */
  key?: string;
  nodes?: string[];
  /** Which write of the room's owner this goes by (myModulesHere.ts
   *  ownerWrite). Absent where nobody looked in the room for it: the module was
   *  taken apart, or known here before there was a list. */
  by?: string;
  /** The venture it is assigned to (deeds.ts). */
  venture?: { id: string; name: string; office?: boolean };
  /** What was picked for one nobody has been in: whoever walks in first
   *  furnishes it, on whichever computer that is. */
  pick?: ModulePick;
}

/** The computers a way in names at most. */
export const NODES_MAX = 4;

const isVenture = (v: unknown): v is NonNullable<MyModule['venture']> =>
  typeof (v as { id?: unknown } | null)?.id === 'string' && typeof (v as { name?: unknown }).name === 'string';

/** An entry as something written down has it; null for what is none. */
export function readModule(raw: unknown): MyModule | null {
  const { roomId, at, is, since, name, key, nodes, by, venture, pick, ...more } = (raw ?? {}) as Record<string, unknown>;
  if (typeof roomId !== 'string' || !roomId || !Number.isSafeInteger(at) || typeof is !== 'string') return null;
  const ids = Array.isArray(nodes) ? nodes.filter((id): id is string => typeof id === 'string') : [];
  return {
    roomId,
    at: at as number,
    is: is as MyModule['is'],
    ...(Number.isSafeInteger(since) && (since as number) <= (at as number) ? { since: since as number } : {}),
    name: typeof name === 'string' ? name : '',
    ...(typeof key === 'string' && key ? { key } : {}),
    ...(ids.length > 0 ? { nodes: ids.slice(0, NODES_MAX) } : {}),
    ...(typeof by === 'string' && by ? { by } : {}),
    ...(isVenture(venture) ? { venture } : {}),
    ...(isPick(pick) ? { pick } : {}),
    ...more,
  };
}

/** What an entry says of whose the module is, and since when. */
const whose = ({ since = 0, is, by = '' }: MyModule): [number, string] => [since, `${by} ${is}`];
/** What it says beside that, and when it was said. */
const rest = ({ at, since: _since, is: _is, by: _by, ...more }: MyModule): [number, string] => [at, JSON.stringify(more)];

/** Which of two entries has the later word. Of two of the same moment every
 *  computer takes the same one. */
function later(a: MyModule, b: MyModule, word: typeof whose): MyModule {
  const [[whenA, saidA], [whenB, saidB]] = [word(a), word(b)];
  return whenA > whenB || (whenA === whenB && saidA >= saidB) ? a : b;
}

/** What two entries on one module come to: `a` itself where `b` adds nothing. */
function together(a: MyModule, b: MyModule): MyModule {
  const [{ is, since, by }, said] = [later(a, b, whose), later(a, b, rest)];
  const both = { ...said, is, since, by };
  return JSON.stringify(both) === JSON.stringify(said) ? said : readModule(both)!;
}

/** Do they say the same of it, whenever each did? */
const same = (a: MyModule, b: MyModule): boolean => a.is === b.is && a.by === b.by && rest(a)[1] === rest(b)[1];

// ── Kept on this computer ───────────────────────────────────────────────────

const KEY = 'ssf-my-modules';

/** Far more than anyone has; past it the ones spoken of longest ago go. */
const MODULES_MAX = 200;
/** A computer that was off for longer than this may bring back a module that
 *  was given away meanwhile, until the player is in it again. */
const GONE_MS = 180 * 24 * 3_600_000;

/** One that is gone is spoken of for this long only. */
const tells = (m: MyModule, now: number): boolean => m.is !== 'gone' || now - m.at < GONE_MS;

/** The list as every computer orders and trims it: the latest word first. */
function trimmed(list: readonly MyModule[], now: number): MyModule[] {
  return list
    .filter((m) => tells(m, now))
    .sort((a, b) => b.at - a.at || (a.roomId < b.roomId ? -1 : 1))
    .slice(0, MODULES_MAX);
}

/** The list on this computer, and the modules that another one said whose they
 *  are. */
interface Kept {
  pub: string;
  list: MyModule[];
  heard: string[];
}

/** What storage would not take (it is full, or off), for this session. */
let unsaved: Kept | null = null;

function read(pub: string, now: number): Kept {
  const none: Kept = { pub, list: [], heard: [] };
  if (unsaved) return unsaved.pub === pub ? { ...unsaved, list: trimmed(unsaved.list, now) } : none;
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Record<string, unknown> | null;
    if (raw?.pub !== pub || !Array.isArray(raw.list)) return none;
    const list = trimmed(raw.list.map(readModule).filter((m) => m !== null), now);
    return { pub, list, heard: Array.isArray(raw.heard) ? (raw.heard as string[]) : [] };
  } catch {
    return none;
  }
}

function write({ pub, list, heard }: Kept, now: number): void {
  const kept = { pub, list: trimmed(list, now), heard: heard.filter((id) => list.some((m) => m.roomId === id)) };
  try {
    localStorage.setItem(KEY, JSON.stringify({ v: 1, ...kept }));
    unsaved = null;
  } catch {
    unsaved = kept;
  }
}

/** `next` stands on the list from now on, said by this computer. */
function say(kept: Kept, next: MyModule, now: number): void {
  const { roomId } = next;
  write({ ...kept, list: [...kept.list.filter((m) => m.roomId !== roomId), next], heard: kept.heard.filter((id) => id !== roomId) }, now);
}

/** The list of the player `pub` as this computer has it, the latest word first. */
export function myModules(pub: string, now: number): MyModule[] {
  return read(pub, now).list;
}

/** What the list says of one module, or null. `elsewhere`: another computer said
 *  so, and nothing was said of it on this one since. */
export function myModule(pub: string, roomId: string, now: number): (MyModule & { elsewhere: boolean }) | null {
  const { list, heard } = read(pub, now);
  const module = list.find((m) => m.roomId === roomId);
  return module ? { ...module, elsewhere: heard.includes(roomId) } : null;
}

/** From now on this is so. A way in that `said` does not name stays as the list
 *  has it, and so does the write it goes by. True when the list said something
 *  else, or nothing. */
export function sayOfModule(pub: string, said: Omit<MyModule, 'at' | 'since'>, now: number): boolean {
  const kept = read(pub, now);
  const known = kept.list.find((m) => m.roomId === said.roomId);
  const at = momentAfter(now, known?.at ?? 0);
  const { key = known?.key, nodes = known?.nodes, by = known?.by } = said;
  // By another write it was somebody else's in between, for all this one knows.
  const still = !known || (known.is === said.is && (known.by ?? by) === by);
  const next = readModule({ ...known, ...said, at, since: still ? known?.since : at, key, nodes, by });
  if (!next || (known && same(next, known))) return false;
  say(kept, next, now);
  return true;
}

/** It is theirs no longer, by the write `by` of its owner. Nothing else the list
 *  said of it stays. */
export function sayGone(pub: string, roomId: string, now: number, by?: string): boolean {
  const kept = read(pub, now);
  const known = kept.list.find((m) => m.roomId === roomId);
  if (known?.is === 'gone') return false;
  const at = momentAfter(now, known?.at ?? 0);
  say(kept, { roomId, at, is: 'gone', since: at, name: '', ...(by ? { by } : {}) }, now);
  return true;
}

/** Modules this computer knew of before they were on the list, each as of the
 *  time it did. */
export function addModules(pub: string, known: readonly MyModule[], now: number): void {
  const kept = read(pub, now);
  const fresh = known.filter(({ roomId }) => !kept.list.some((m) => m.roomId === roomId));
  if (fresh.length > 0) write({ ...kept, list: [...kept.list, ...fresh] }, now);
}

/** Something of a module that another computer said first. */
export interface ModuleNews {
  now: MyModule;
  /** What this computer's list said of it. */
  before: MyModule | null;
}

/** Does it say anything new of whose the module is? What it says beside that may
 *  be from before: two computers in one module that don't reach each other would
 *  go on taking its name back from one another. */
export const changedHands = ({ now, before }: ModuleNews): boolean => now.is !== before?.is || now.by !== before?.by;

/** What another computer's list says comes into this one, or what several of them
 *  say, with a module more than once. Returns what is new by it. */
export function hearOfModules(pub: string, said: readonly MyModule[], now: number): ModuleNews[] {
  const kept = read(pub, now);
  const had = new Map(kept.list.map((m) => [m.roomId, m]));
  const have = new Map(had);
  for (const m of said) {
    const known = have.get(m.roomId);
    if (tells(m, now)) have.set(m.roomId, known ? together(known, m) : m);
  }
  const list = trimmed([...have.values()], now);
  const news = list.map((m) => ({ now: m, before: had.get(m.roomId) ?? null })).filter((one) => one.now !== one.before);
  if (news.length === 0) return [];
  const heard = news.filter(changedHands).map((one) => one.now.roomId);
  write({ pub, list, heard: [...new Set([...kept.heard, ...heard])] }, now);
  return news.filter((one) => !one.before || !same(one.now, one.before));
}

/** For the phone: modules this computer did not know came over. */
export function arrivedLine(names: readonly string[]): string {
  const named = names.filter((name) => name);
  const shown = named.slice(0, named.length > 5 ? 4 : 5);
  if (names.length === 1) return `🏘️ ${shown[0] ?? 'A module of yours'} came over from your other computer. It is in MY ROOMS.`;
  const more = names.length - shown.length;
  const all = [...shown, ...(more > 0 ? [`${more} more`] : [])];
  const which = shown.length > 0 ? `: ${all.slice(0, -1).join(', ')} and ${all.at(-1)}` : '';
  return `🏘️ ${names.length} modules of yours came over from your other computers${which}. They are in MY ROOMS.`;
}
