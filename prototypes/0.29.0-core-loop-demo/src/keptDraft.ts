/**
 * ✏️ What the player is making with TYPE on the desk computer, as this browser keeps it for each player: it is there again the next time.
 *
 * Pinned by diplomas.test.ts.
 */

import { storageOf } from './playersHere';

/** All that was kept under that name, whatever it may be; nothing if that is no record. */
export function keptDraft<T extends object>(key: string): Partial<Record<keyof T, unknown>> {
  try {
    const kept = JSON.parse(storageOf().getItem(key) ?? 'null') as unknown;
    return typeof kept === 'object' && kept !== null ? kept : {};
  } catch {
    return {};
  }
}
/** False if it could not be kept. */
export function keepDraft(key: string, draft: object): boolean {
  try {
    storageOf().setItem(key, JSON.stringify(draft));
    return true;
  } catch {
    return false;
  }
}
/** Words as the player left them, no more than so many letters. */
export const keptWords = (value: unknown, most: number): string => (typeof value === 'string' ? [...value.slice(0, 4 * most)].slice(0, most).join('') : '');
