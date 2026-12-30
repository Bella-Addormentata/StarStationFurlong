/**
 * 🧶 The knits that the player has drawn with KNIT-CAD (crtKnitApp.ts), as this browser keeps them: a knitting
 * machine makes any of these.
 *
 * Pinned by knitsHere.test.ts.
 */

import { asKnit, type Knit } from './knit';

const KEY = 'ssf-knits';
/** Most that are kept: some 60 KB. */
export const MOST_KNITS = 40;

export interface Kept {
  id: string;
  /** When it was kept last, ms. */
  at: number;
  knit: Knit;
}

const asKept = (value: unknown): Kept | null => {
  const { id, at, knit } = (value ?? {}) as Partial<Record<keyof Kept, unknown>>;
  const is = asKnit(knit);
  return typeof id === 'string' && /^[\w-]{1,40}$/.test(id) && Number.isFinite(at) && is ? { id, at: at as number, knit: is } : null;
};

/** All of them, the last first. */
export function keptKnits(): Kept[] {
  try {
    const all: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return (Array.isArray(all) ? all : []).map(asKept).filter((one) => one !== null).sort((a, b) => b.at - a.at);
  } catch {
    return [];
  }
}

const listeners = new Set<() => void>();
export function subscribeKnits(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function write(all: readonly Kept[]): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    return false;
  }
  for (const listener of listeners) listener();
  return true;
}

/** Keep one, in the place of the one that has this `id` already. Its id, or why it can't be: there are as many as there
 *  can be, or this browser keeps nothing. */
export function keepKnit(knit: Knit, id: string | null, now = Date.now()): { id: string } | 'many' | 'unsaved' {
  const rest = keptKnits().filter((one) => one.id !== id);
  if (rest.length >= MOST_KNITS) return 'many';
  const own = id ?? `k${now.toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
  return write([{ id: own, at: now, knit }, ...rest]) ? { id: own } : 'unsaved';
}

export const dropKnit = (id: string): boolean => write(keptKnits().filter((one) => one.id !== id));
