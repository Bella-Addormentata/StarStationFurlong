/**
 * 🧶 What is on the rolls of fabric that the player has with them (rolls.ts), as this browser keeps it beside their pack
 * (orePack.ts): in the pack, in a crate in their arms, or on its way back to a room that lost it. All of the browser's tabs share
 * it, as they do the pack.
 *
 * Pinned by rollsKept.test.ts.
 */

import type { RollKind } from './rollKinds';
import { knitOn, learnRoll } from './rolls';

const KEY = 'ssf-rolls';
/** Most of them that are kept: some 200 KB. As many as a pack holds are among them in any case. */
const MOST = 120;

/** What was stored when it was read last. */
let seen: string | null = null;

/** Hear of all that is kept there. */
function hear(): Set<string> {
  let text: string | null = null;
  try {
    text = localStorage.getItem(KEY);
    const all = (JSON.parse(text ?? '{}') ?? {}) as Record<string, unknown>;
    if (text !== seen) for (const [kind, knit] of Object.entries(all)) learnRoll(kind, knit);
    seen = text;
    return new Set(Object.keys(all));
  } catch {
    // No storage, or not ours: none.
    seen = text;
    return new Set();
  }
}

/** All the rolls that something names. */
const named = (text: string): RollKind[] => (text.match(/"roll[a-z]{12}"/g) ?? []).map((one) => one.slice(1, -1) as RollKind);

/** The pack is about to be written down as this: keep what is on the rolls in it, and first of all on those that the player has
 *  `withThem`. False if that can't be kept. */
export function keepRolls(text: string, withThem: () => string): boolean {
  if (!text.includes('"roll')) return true;
  const had = hear();
  const kinds = [...new Set([...named(withThem()), ...named(text)])].filter((kind) => knitOn(kind)).slice(0, MOST);
  if (kinds.every((kind) => had.has(kind))) return true;
  try {
    localStorage.setItem(KEY, (seen = JSON.stringify(Object.fromEntries(kinds.map((kind) => [kind, knitOn(kind)])))));
    return true;
  } catch {
    return false;
  }
}

/** The pack was read: this tab is to know of what another one has put into it, too. */
export function hearOfRolls(text: string): void {
  if (named(text).some((kind) => !knitOn(kind))) hear();
}
