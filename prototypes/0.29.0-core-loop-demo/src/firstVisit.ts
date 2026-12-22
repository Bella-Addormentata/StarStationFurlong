/**
 * 🥇 Two first visits to one new module.
 *
 * Whoever walks into a module first writes what it starts with: its owner, its
 * name, its door and its furniture (main.ts joinRoomAtEpoch). Every computer of
 * the player's knows what was picked for it (myModules.ts), so on two that have
 * not heard of each other yet both can make that visit, days apart.
 *
 * Of two values that were set without knowing of each other, Yjs keeps the one
 * of the writer with the higher number, and with it all that was set over it
 * since. So a first visit is written under a number that goes down with time:
 * the earlier visit counts, and what the player changed in the module after it
 * stays.
 */
import type * as Y from 'yjs';

const START = Date.UTC(2026, 0, 1);
/** Two visits less than this apart come out in either order. */
const STEP_MS = 10 * 60_000;
/** Two in one step get another number each, but for one time in this many. */
const IN_A_STEP = 1024;
const STEPS = 2 ** 32 / IN_A_STEP; // 79 years

/** The number a first visit is written under. */
export function firstVisitWriter(now: number, random: () => number = Math.random): number {
  const step = Math.min(Math.max(Math.floor((now - START) / STEP_MS), 0), STEPS - 1);
  return (STEPS - 1 - step) * IN_A_STEP + Math.floor(random() * IN_A_STEP);
}

/** Do `write` as the writer of that number. */
export function asWriter(doc: Y.Doc, writer: number, write: () => void): void {
  const own = doc.clientID;
  doc.clientID = writer;
  try {
    write();
  } finally {
    doc.clientID = own;
  }
}
