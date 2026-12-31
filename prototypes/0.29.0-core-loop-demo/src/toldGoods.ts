/**
 * 🏷️ What is on goods whose name is made out of that: rolls of fabric (rolls.ts), and books and pages (books.ts). They go from pack to
 * crate to pack as mere names, so what is on them has to go along beside that. Each room has a map in its doc with all that ever
 * were in it (`toldInRoom`), and each browser a list of those that its player has with them (`toldHere`).
 *
 * As the name is made out of it, nobody can write down another thing for one, and it doesn't matter who says so.
 *
 * Pinned by rollsDoc.test.ts, rollsKept.test.ts and booksTold.test.ts.
 */

import type * as Y from 'yjs';

export interface Told<K extends string> {
  isOne(kind: unknown): kind is K;
  /** What is on one, or null for what nobody has told this game of. */
  known(kind: K): object | null;
  /** Somebody has written down that this is what is on it. Whether it is. */
  learn(kind: unknown, value: unknown): boolean;
}

/** Those that other players have in their paws may be among the ones that lie nowhere: with a few of them a room is left alone, or
 *  one game would write down each second what another one takes out. */
const FEW = 20;

/** In a room's doc, under this name: `<kind>` → what is on it. Written by whoever brings one, and by all others who know it, if it
 *  isn't there yet: it says the same whoever writes it. `most`: so many a room keeps in any case. */
export function toldInRoom<K extends string>({ under, most, isOne, known, learn }: Told<K> & { under: string; most: number }) {
  const map = (doc: Y.Doc): Y.Map<unknown> => doc.getMap(under);
  return {
    /** Hear of all that this room knows of. */
    hear(doc: Y.Doc): void {
      for (const kind of map(doc).keys()) if (!isOne(kind) || !known(kind)) learn(kind, map(doc).get(kind));
    },
    /** This room is to know what is on these. */
    tell(doc: Y.Doc, kinds: readonly K[]): void {
      for (const kind of kinds) {
        const is = map(doc).has(kind) ? null : known(kind);
        if (is) map(doc).set(kind, is);
      }
    },
    /** It has more than `most`: forget those that are not `here`. (Who has one with them keeps that themselves.) */
    forget(doc: Y.Doc, here: readonly K[]): void {
      if (map(doc).size <= most) return;
      const inUse = new Set<string>(here);
      const nowhere = [...map(doc).keys()].filter((kind) => !inUse.has(kind));
      if (nowhere.length > FEW) for (const kind of nowhere) map(doc).delete(kind);
    },
  };
}

/** In this browser, under this key, beside the player's pack (orePack.ts): of what is in the pack, in a crate in their arms, or on its
 *  way back to a room that lost it. All of the browser's tabs share it, as they do the pack. `named`: the names among all else that is
 *  written down there, each in its quotes. */
export function toldHere<K extends string>({ key, most, named, known, learn }: Told<K> & { key: string; most: number; named: RegExp }) {
  /** What was stored when it was read last, and what it had of. */
  let seen: string | null = null;
  let had = new Set<string>();
  function hear(): void {
    let text: string | null = null;
    try {
      text = localStorage.getItem(key);
      if (text === seen) return;
      const all = (JSON.parse(text ?? '{}') ?? {}) as Record<string, unknown>;
      for (const [kind, is] of Object.entries(all)) learn(kind, is);
      had = new Set(Object.keys(all));
    } catch {
      // No storage, or not ours: none.
      had = new Set();
    }
    seen = text;
  }
  const namedIn = (text: string): K[] => (text.match(named) ?? []).map((one) => one.slice(1, -1) as K);
  return {
    /** The pack is about to be written down as this: keep what is on those in it, and first of all on those that the player has
     *  `withThem`. False if that can't be kept. */
    keep(text: string, withThem: () => string): boolean {
      const all = namedIn(text);
      if (all.length === 0) return true;
      hear();
      const kinds = [...new Set([...namedIn(withThem()), ...all])].filter((kind) => known(kind)).slice(0, most);
      if (kinds.every((kind) => had.has(kind))) return true;
      try {
        const now = JSON.stringify(Object.fromEntries(kinds.map((kind) => [kind, known(kind)])));
        localStorage.setItem(key, now);
        [seen, had] = [now, new Set(kinds)];
        return true;
      } catch {
        return false;
      }
    },
    /** The pack was read: this tab is to know of what another one has put into it, too. */
    hearOf(text: string): void {
      if (namedIn(text).some((kind) => !known(kind))) hear();
    },
  };
}
