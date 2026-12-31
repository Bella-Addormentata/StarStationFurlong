/**
 * 📁 What a player has drawn with a program of the desk computer, as this browser keeps it: knits (knitsHere.ts), and
 * garments (cutsHere.ts).
 *
 * Pinned by knitsHere.test.ts and cutsHere.test.ts.
 */

import type { Named } from './crates';

/** One of them: what it is called here, when it was kept last, in ms, and the drawing, under a name of its own. */
export type Kept<F extends string, T> = { id: string; at: number } & Readonly<Record<F, T>>;
/** Why one can't be kept: there are as many as there can be, or this browser keeps nothing. */
export type NotKept = 'many' | 'unsaved';

export interface Drawings<F extends string, T> {
  /** All of them, the last first. */
  all(): Array<Kept<F, T>>;
  /** Keep one, in the place of the one that has this `id` already. */
  keep(what: T, id: string | null, now?: number): { id: string } | NotKept;
  drop(id: string): boolean;
  subscribe(listener: () => void): () => void;
}

/** 📒 Keep what the player has drawn, in the place of the one with this `id`. What somebody else drew came out of their recipe book
 *  (recipesHere.ts): it stays theirs for as long as it is the same drawing, whatever it is called here, and what the player makes of it is
 *  another one beside it. `keyOf`: the same for two that are the same. */
export function keepDrawn<F extends string, T extends { readonly by: Named }>(
  { all, keep }: Drawings<F, T>, field: F, keyOf: (what: T) => string, what: T, id: string | null, now = Date.now(),
): { id: string } | NotKept {
  const theirs = all().filter((one) => one[field].by.key !== what.by.key);
  const same = theirs.find((one) => keyOf(one[field]) === keyOf(what));
  if (same) return keep({ ...what, by: same[field].by }, same.id, now);
  return keep(what, theirs.some((one) => one.id === id) ? null : id, now);
}

/** They are under `key` in localStorage, `most` of them; `as` is what is sure to be one. */
export function createDrawings<F extends string, T>({ key, field, most, as }: { key: string; field: F; most: number; as(value: unknown): T | null }): Drawings<F, T> {
  const listeners = new Set<() => void>();
  const asKept = (value: unknown): Kept<F, T> | null => {
    const { id, at, [field as string]: what } = (value ?? {}) as Record<string, unknown>;
    const is = as(what);
    return typeof id === 'string' && /^[\w-]{1,40}$/.test(id) && Number.isFinite(at) && is ? { id, at, [field]: is } as unknown as Kept<F, T> : null;
  };
  /** What was stored when it was read last, and what that is: it is asked for again and again. */
  let seen: { text: string; all: ReadonlyArray<Kept<F, T>> } | null = null;
  function all(): Array<Kept<F, T>> {
    try {
      const text = localStorage.getItem(key) ?? '[]';
      if (seen?.text !== text) {
        const had: unknown = JSON.parse(text);
        seen = { text, all: (Array.isArray(had) ? had : []).map(asKept).filter((one) => one !== null).sort((a, b) => b.at - a.at) };
      }
      return [...seen.all];
    } catch {
      return [];
    }
  }
  function write(now: ReadonlyArray<Kept<F, T>>): boolean {
    try {
      localStorage.setItem(key, JSON.stringify(now));
    } catch {
      return false;
    }
    for (const listener of listeners) listener();
    return true;
  }
  return {
    all,
    keep(what, id, now = Date.now()) {
      const rest = all().filter((one) => one.id !== id);
      if (rest.length >= most) return 'many';
      const own = id ?? `k${now.toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
      return write([{ id: own, at: now, [field]: what } as unknown as Kept<F, T>, ...rest]) ? { id: own } : 'unsaved';
    },
    drop: (id) => write(all().filter((one) => one.id !== id)),
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}
