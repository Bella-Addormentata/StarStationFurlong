/**
 * 🧍🧍 A computer that more than one player plays on. What it keeps of their
 * modules goes by their keys (deeds.ts, mintedModules.ts). The rest of what is
 * theirs is kept for each of them apart: the contacts, the passes in MY ROOMS, the
 * offers they made, that they have other computers (lastRoomKeeper.ts), the lists
 * that go to these (playerList.ts), and what the rooms know them as here, which
 * their chips lie under (identity.ts).
 * Those of the player who was here first are in storage as they always were, and
 * those of another one beside them, under that one's key. So nothing has to be
 * moved when a backup is loaded, and a window that is still open with the player
 * from before goes on writing down what is theirs.
 *
 * A new computer begins with a newcomer, until the player loads their backup on
 * it. Whom they met by then, and what they won, is theirs from then on.
 */
import { getIdentityPub, hasStoredIdentity } from './keypair';

/** Whose the things are that lie in storage as they always did: a public key.
 *  Absent where nobody was named yet: they are those of whoever is here. */
const OWNER = 'ssf-things-of';
const owner = (): string | null => localStorage.getItem(OWNER);
const beside = (name: string, pub: string): string => `${name}@${pub}`;

/** Where the player's id on this computer is (identity.ts). */
export const PLAYER_ID = 'ssf-player-id';

/** Null before anybody is here: asking mints nobody a key. */
const playerHere = (): string | null => (hasStoredIdentity() ? getIdentityPub() : null);

/** Storage as it is for the player `pub`, or for the one who is here now: where
 *  that is nobody yet, for the first one who is. It stays theirs when another one
 *  takes over, like what the game has in memory by then. */
export function storageOf(pub = playerHere()): Pick<Storage, 'getItem' | 'setItem'> {
  const own = (name: string): string => {
    pub ??= playerHere();
    return pub === null || (owner() ?? pub) === pub ? name : beside(name, pub);
  };
  return {
    getItem: (name) => localStorage.getItem(own(name)),
    setItem: (name, value) => localStorage.setItem(own(name), value),
  };
}

/** With every start: where nobody is named yet, the things here are the player's
 *  who is here. That is written down now, since storage can be full by the time
 *  another one takes over. */
export function nameOwner(): void {
  try {
    if (owner() === null && hasStoredIdentity()) localStorage.setItem(OWNER, getIdentityPub());
  } catch {
    /* privacy mode, or full already */
  }
}

let over = false;
/** Another player took over just now, and the game starts again for them in a
 *  moment. What it has in memory is still that of the one who leaves. */
export const takenOver = (): boolean => over;

/** The player `next` takes over from the one who `leaves`, null for nobody yet.
 *  `newcomer`: nothing says that the one who leaves could be back. What they had
 *  here goes along with `next` then, who was never here before. */
export function takesOver(next: string, leaves: string | null, newcomer: boolean): void {
  over = true;
  try {
    const was = owner() ?? leaves ?? next;
    const along = newcomer && was === leaves && localStorage.getItem(beside(PLAYER_ID, next)) === null;
    const is = along ? next : was;
    if (owner() !== is) localStorage.setItem(OWNER, is);
    if (!along) return;
    // They could be back all the same: older games copied a backup and kept no word
    // of it. Their id is the next one's now, with the chips that lie under it, so
    // they get a new one then.
    for (const name of ['ssf-contacts', 'ssf-room-passes', 'ssf-offers-made']) {
      const kept = localStorage.getItem(name);
      if (kept !== null) localStorage.setItem(beside(name, was), kept);
    }
  } catch {
    /* privacy mode, or full */
  }
}

/** In another window, what the player of this one had here went along with the
 *  `next` one. This window would go on under an id that is not theirs any more. */
export function onGoneAlong(startAgain: () => void): void {
  window.addEventListener('storage', ({ key, oldValue, newValue: next }) => {
    const here = playerHere();
    if (key !== OWNER || next === null || next === here || (oldValue ?? here) !== here) return;
    over = true;
    startAgain();
  });
}
