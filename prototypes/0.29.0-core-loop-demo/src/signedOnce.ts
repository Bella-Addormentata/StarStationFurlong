/**
 * ✍️ The signatures of what is in a shared map, each checked once, a few ms at a time: for records that
 * anybody can write into (stallDoc.ts, marketBoard.ts, guestsDoc.ts). What isn't signed as it says is taken out of the
 * map, so whoever comes in next doesn't have to look at it, however much of it somebody has put there.
 *
 * Pinned by the tests of these.
 */

import type * as Y from 'yjs';
import { fastStrictCheck, verifyIdentityStrict } from './keypair';

/** Is this `key`'s signature on it? */
export async function isSignedBy(key: string, bytes: Uint8Array, sig: string): Promise<boolean> {
  return (await fastStrictCheck(key, bytes, sig)) ?? verifyIdentityStrict(key, bytes, sig);
}

export interface SignedOnce<T extends object> {
  /** What is under this key, once its signature was checked, and holds; null until then. */
  at(key: string, raw: unknown): T | null;
  /** Is some of it still to be checked? */
  isBusy(): boolean;
  /** This one is known to hold: it is put into the map, as it is, by this game. */
  known(one: T): void;
}

/** The page is let go on after so long, ms. */
const SLICE_MS = 8;

export function signedOnce<T extends object>({ map, read, isGood, found, done }: {
  /** The map as it is now, if there is one. */
  map: () => Y.Map<unknown> | null;
  /** What is under a key, if it makes sense at all. */
  read: (key: string, raw: unknown) => T | null;
  isGood: (one: T, key: string) => Promise<boolean>;
  /** This one holds. With this each is checked that was ever in the map, also if somebody has taken it out meanwhile. */
  found?: (key: string, one: T) => void;
  /** Some were checked. */
  done?: () => void;
}): SignedOnce<T> {
  /** What was found of each, which is never changed: what it is, null for nothing, or 'soon' until it
   *  is checked. */
  const checked = new WeakMap<object, T | 'soon' | null>();
  const waiting: Array<{ key: string; raw: object }> = [];
  let isChecking = false;

  async function checkAll(): Promise<void> {
    if (isChecking) return;
    isChecking = true;
    let since = performance.now();
    for (let next = waiting.shift(); next; next = waiting.shift()) {
      const { key, raw } = next;
      // (It may be another map by now, or something else in its place.)
      const isThere = (): boolean => map()?.get(key) === raw;
      if (!isThere() && !(found && map())) {
        checked.delete(raw);
        continue;
      }
      const one = read(key, raw);
      const good = one !== null && (await isGood(one, key).catch(() => false));
      checked.set(raw, good ? one : null);
      if (good) found?.(key, one);
      else if (isThere()) map()!.delete(key);
      if (performance.now() - since > SLICE_MS) {
        await new Promise((go) => setTimeout(go, 0));
        since = performance.now();
      }
    }
    isChecking = false;
    done?.();
  }

  return {
    at(key, raw) {
      if (!raw || typeof raw !== 'object') return null;
      const known = checked.get(raw);
      if (known === undefined) {
        checked.set(raw, 'soon');
        waiting.push({ key, raw });
        void checkAll();
      }
      return known === 'soon' || !known ? null : known;
    },
    isBusy: () => isChecking,
    known: (one) => void checked.set(one, one),
  };
}
