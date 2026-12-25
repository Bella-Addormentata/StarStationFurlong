/**
 * ✋ One player may have the game open in several tabs of a browser, and those share one pack.
 * Only one of them has the player's arms: the one that they look at. If two tabs moved the same
 * piece, and one of them had lost touch with the room, that one could come back with what it
 * did long ago, and have the last word.
 *
 * So a tab passes the arms on once the player looks at another one, but not before the room it
 * is in has all that it did there for good (armsHere.ts isSettled). Or it is closed: what nobody
 * had heard of by then is gone with it, and the next one does it again (settleMoves there).
 *
 * Which one has them is a lock of the browser's. Where there are none, every tab has them.
 *
 * Pinned by armsTab.test.ts.
 */

const LOCK = 'ssf-arms';

const locksHere = (): LockManager | undefined => (globalThis.navigator as Navigator | undefined)?.locks;
const lookedAt = (): boolean => globalThis.document?.visibilityState !== 'hidden';

/** Gives them away, while this tab has them. */
let give: (() => void) | null = null;
/** It has asked for them, or is not allowed to ask. */
let asked = false;
let refused = false;
const listeners = new Set<() => void>();

/** Does this tab have the player's arms? */
export const hasArms = (): boolean => give !== null || refused || !locksHere();

/** Told whenever this tab gets them or gives them away. */
export function subscribeArms(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function tell(): void {
  for (const listener of listeners) listener();
}

/** Looked at once a second, and as the player comes to this tab or leaves it (armsUI.ts).
 *  `settled`: is there nothing that this tab did with them, and its room may not have? */
export function tendArms(settled: boolean): void {
  if (give) {
    if (settled && !lookedAt()) give();
    return;
  }
  if (asked || hasArms() || !lookedAt()) return;
  asked = true;
  locksHere()!.request(LOCK, () => new Promise<void>((done) => {
    give = () => {
      [give, asked] = [null, false];
      done();
      tell();
    };
    // (The player may look at yet another tab by the time that it gets them.)
    if (lookedAt()) tell();
    else give();
  })).catch(() => {
    // (Not in a page that may not ask for one.)
    refused = true;
    tell();
  });
}
