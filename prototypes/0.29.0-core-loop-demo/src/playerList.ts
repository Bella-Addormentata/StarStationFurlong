/**
 * 📋 A list that goes along with the player to every computer they play on, as
 * each of them keeps it: their modules (myModules.ts), and their contacts, keys
 * and offers (myThings.ts). How it gets from one computer to the next is in
 * listTravel.ts.
 *
 * There is one entry on each thing. Which of two counts, or what both say taken
 * together, is for each list to tell ({@link ListRules.better}). Where that does
 * not depend on the order they are heard in, all of the player's computers come
 * to the same list.
 */
import { storageOf } from './playersHere';

export interface Entry {
  /** When this was said, in ms (sealedNotes.ts `momentAfter`). */
  at: number;
  /** The ids of the computers it is reached by. */
  nodes?: string[];
}

/** The computers a way to somewhere names at most. */
export const NODES_MAX = 4;

export interface ListRules<E extends Entry> {
  /** Where this computer keeps the list. */
  key: string;
  /** Far more than anyone has; past it the ones spoken of longest ago go. */
  max: number;
  /** What an entry is on. */
  on(entry: E): string;
  /** An entry as something written down has it; null for what is none. */
  read(raw: unknown): E | null;
  /** Of two entries on one thing, the one that counts, or what they say
   *  together; `a` itself where `b` adds nothing to it. */
  better(a: E, b: E): E;
  /** Is this still spoken of? */
  tells(entry: E, now: number): boolean;
}

/** Something that another computer said first. */
export interface News<E> {
  now: E;
  /** What this computer's list said of it. */
  before: E | null;
}

export interface PlayerList<E extends Entry> {
  /** The list of the player `pub` as this computer has it, the latest word first. */
  all(pub: string, now: number): E[];
  /** What it says of one thing, or null. */
  one(pub: string, on: string, now: number): E | null;
  /** This is so from now on. False where the list says no more by it than it did
   *  already. */
  say(pub: string, next: E, now: number): boolean;
  /** What this computer knew of before it was on the list, each as of the time
   *  it did. */
  add(pub: string, known: readonly E[], now: number): void;
  /** What another computer's list says comes into this one, or what several of
   *  them say, with a thing more than once. Returns what is new by it. */
  hear(pub: string, said: readonly E[], now: number): News<E>[];
}

/** Whether two entries say the same, whenever that was. */
export const saying = ({ at: _at, ...said }: Entry): string => JSON.stringify(said);

export function playerList<E extends Entry>({ key, max, on, read, better, tells }: ListRules<E>): PlayerList<E> {
  /** The list as every computer orders and trims it. */
  const trimmed = (list: readonly E[], now: number): E[] =>
    list
      .filter((entry) => tells(entry, now))
      .sort((a, b) => b.at - a.at || (on(a) < on(b) ? -1 : 1))
      .slice(0, max);

  /** What storage would not take (it is full, or off), for this session. */
  let unsaved: { pub: string; list: E[] } | null = null;

  const all = (pub: string, now: number): E[] => {
    if (unsaved) return unsaved.pub === pub ? trimmed(unsaved.list, now) : [];
    try {
      const raw = JSON.parse(storageOf(pub).getItem(key) ?? 'null') as { pub?: unknown; list?: unknown } | null;
      if (raw?.pub !== pub || !Array.isArray(raw.list)) return [];
      return trimmed(raw.list.map(read).filter((entry) => entry !== null), now);
    } catch {
      return [];
    }
  };
  const write = (pub: string, list: readonly E[], now: number): void => {
    const kept = { pub, list: trimmed(list, now) };
    try {
      storageOf(pub).setItem(key, JSON.stringify({ v: 1, ...kept }));
      unsaved = null;
    } catch {
      unsaved = kept;
    }
  };

  return {
    all,
    one: (pub, what, now) => all(pub, now).find((entry) => on(entry) === what) ?? null,
    say(pub, next, now) {
      const list = all(pub, now);
      const known = list.find((entry) => on(entry) === on(next));
      const counts = known ? better(known, next) : next;
      if (known && saying(counts) === saying(known)) return false;
      write(pub, [...list.filter((entry) => entry !== known), counts], now);
      return true;
    },
    add(pub, known, now) {
      const list = all(pub, now);
      const listed = new Set(list.map(on));
      const fresh = known.filter((entry) => !listed.has(on(entry)));
      if (fresh.length > 0) write(pub, [...list, ...fresh], now);
    },
    hear(pub, said, now) {
      const had = new Map(all(pub, now).map((entry) => [on(entry), entry]));
      const have = new Map(had);
      for (const entry of said) if (tells(entry, now)) have.set(on(entry), better(have.get(on(entry)) ?? entry, entry));
      const list = trimmed([...have.values()], now);
      const news = list.map((entry) => ({ now: entry, before: had.get(on(entry)) ?? null })).filter((one) => one.now !== one.before);
      if (news.length === 0) return [];
      write(pub, list, now);
      return news.filter((one) => !one.before || saying(one.now) !== saying(one.before));
    },
  };
}
