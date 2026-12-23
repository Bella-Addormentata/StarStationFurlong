/**
 * 🧍🧍 A computer that more than one player plays on. What it keeps of their
 * modules goes by their keys (deeds.ts, mintedModules.ts). A few things do not:
 * the contacts, the passes in MY ROOMS, the offers they made, the list that takes
 * all of that to their other computers (myThings.ts), and what the rooms know them
 * as here, which their chips lie under (identity.ts). They belong to the player
 * who is on this computer. Where another one loads a backup, they are put away
 * under the key of the one who leaves, until that one is back.
 *
 * A new computer begins with a newcomer, until the player loads their backup on
 * it. Whom they met by then, and what they won, is theirs from then on.
 *
 * All of it is read once and kept in memory while the game runs. So the change
 * itself waits for the next start, which comes right after a backup is loaded.
 */
import { getIdentityPub, hasStoredIdentity } from './keypair';

const THINGS = ['ssf-contacts', 'ssf-room-passes', 'ssf-offers-made', 'ssf-my-things', 'ssf-player-id'];
/** Whose they are: the player's public key. Absent where nobody took over yet. */
const OWNER = 'ssf-things-of';
const putAway = (key: string, pub: string): string => `${key}@${pub}`;

/** Are the things on this computer those of the player `pub`? Not between the
 *  moment they load a backup over somebody else's game and the next start. */
export function thingsAreOf(pub: string): boolean {
  try {
    return (localStorage.getItem(OWNER) ?? pub) === pub;
  } catch {
    return true; // privacy mode: nothing outlives the page
  }
}

function copy(from: string, to: string): void {
  const kept = localStorage.getItem(from);
  if (kept !== null) localStorage.setItem(to, kept);
}

function move(from: string, to: string): void {
  copy(from, to);
  localStorage.removeItem(from);
}

/** The player `next` takes over from the one who `leaves`, null for nobody yet.
 *  `newcomer`: nothing says that the one who leaves could be back. */
export function takesOver(next: string, leaves: string | null, newcomer: boolean): void {
  // What is here can still be of one who left before them.
  if (leaves && !thingsAreOf(leaves)) return;
  try {
    localStorage.setItem(OWNER, leaves && !newcomer ? leaves : next);
    // (Older games copied a backup and kept no word of it.)
    if (leaves && newcomer) for (const key of THINGS) copy(key, putAway(key, leaves));
  } catch {
    /* privacy mode, or full */
  }
}

/** At the start, before any of it is read: what is here is the player's own, and
 *  what they had here when somebody took over is back. Where storage is full in
 *  the middle of it, the next start goes on from there. */
export function settlePlayer(): void {
  try {
    if (!hasStoredIdentity()) return;
    const pub = getIdentityPub();
    const of = localStorage.getItem(OWNER) ?? pub;
    if (of !== pub) for (const key of THINGS) move(key, putAway(key, of));
    localStorage.setItem(OWNER, pub);
    for (const key of THINGS) move(putAway(key, pub), key);
  } catch {
    /* privacy mode, or full */
  }
}
