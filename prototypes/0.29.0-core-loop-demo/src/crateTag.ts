/**
 * 🏷️ What a printed label says that somebody stuck on a crate of theirs (signs.ts): it is on the crate then (crates.ts CrateLabel), for everybody to
 * read, and no longer a thing of its own.
 *
 * Pure: no DOM, no docs. Pinned by signs.test.ts.
 */

import { peerName } from './peerName';
import { INKS, type DyeId } from './yarn';

export interface TagWords {
  /** What is in there, or whatever else its owner wants to say, in big letters… */
  title: string;
  /** …and in small ones. */
  line?: string;
  ink: DyeId;
}
export const MAX_TAG = 16;
export const MAX_TAG_LINE = 30;

/** Out of a record; null for anything that makes no sense. */
export function asTagWords(value: unknown): TagWords | null {
  const { title, line, ink } = (value ?? {}) as Partial<Record<keyof TagWords, unknown>>;
  const [big, small, inked] = [peerName(title, MAX_TAG, ''), peerName(line, MAX_TAG_LINE, ''), INKS.find((one) => one === ink)];
  return big && inked ? { title: big, ...(small && { line: small }), ink: inked } : null;
}
