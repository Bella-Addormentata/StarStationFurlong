/**
 * ✉️ The player's letters (letters.ts): the one that they write with TYPE, as this browser keeps it for each player, what it is as it comes out of
 * the printer, and those in their pack. One that is for them they can open there. One for somebody else they give to them, or put into a crate that
 * only those can open, and send that where they are (freightHere.ts).
 *
 * Pinned by letters.test.ts.
 */

import { isPages, type PageKind } from './bookKinds';
import { printIn } from './books';
import { asNamed, type CrateLabel, type Named } from './crates';
import { writeCrate } from './cratesDoc';
import { inTurn, me, newName, whereToStand, writeMove, type FindSpot } from './cratesHere';
import { getIdentityPub, openedByIdentity, signIdentity, verifyIdentity } from './keypair';
import { MAX_LETTER, MOST_ROWS, asLetter, sealedFor, textOf, toSign, writtenIn, type Letter, type Opened } from './letters';
import { buildRoomId } from './moduleBuildDoc';
import { noOre, printsIn } from './ore';
import { readPack } from './orePack';
import { rockDay } from './oreRocks';
import { peerText } from './peerName';
import { storageOf } from './playersHere';
import type { NotHung } from './postersHere';
import { sealTo } from './sealTo';

const KEY = 'ssf-letter';

export interface LetterDraft { to: Named | null; text: string }
export const NO_LETTER: LetterDraft = { to: null, text: '' };

export function letterDraft(): LetterDraft {
  try {
    const { to, text } = (JSON.parse(storageOf().getItem(KEY) ?? 'null') ?? {}) as Partial<Record<keyof LetterDraft, unknown>>;
    return { to: asNamed(to), text: typeof text === 'string' ? text.slice(0, MAX_LETTER) : '' };
  } catch {
    return NO_LETTER;
  }
}
/** False if it could not be kept. */
export function keepLetter(draft: LetterDraft): boolean {
  try {
    storageOf().setItem(KEY, JSON.stringify(draft));
    return true;
  } catch {
    return false;
  }
}

let last: { of: string; is: Letter | null } | null = null;
/** It sealed, as it would be printed now; null for as long as nothing is on it, or it is for nobody. */
export function letterNow(draft = letterDraft(), now = Date.now()): Letter | null {
  const [by, day, text] = [me(), rockDay(now), peerText(draft.text, MAX_LETTER, MOST_ROWS)];
  const of = JSON.stringify([by, draft.to, day, text]);
  // (To seal it takes a moment, and comes out in another way each time.)
  if (last?.of !== of) {
    const [to, written] = [draft.to, { text, day }];
    const sealed = to && text ? sealTo(to.key, textOf(written, signIdentity(toSign(by.key, to.key, written))), sealedFor(by.key)) : null;
    last = { of, is: asLetter({ what: 'letter', to, sealed, by }) };
  }
  return last!.is;
}

const opened = new Map<PageKind, Opened | null>();
/** What is in one that is for the player; null if it is not, or can't be opened. */
export function openLetter(kind: PageKind): Opened | null {
  const letter = letterIn(kind);
  if (!letter || letter.to.key !== getIdentityPub()) return null;
  if (!opened.has(kind)) {
    const { by, to, sealed } = letter;
    opened.set(kind, writtenIn(openedByIdentity(sealed, sealedFor(by.key)), (written, sig) => verifyIdentity(by.key, toSign(by.key, to.key, written), sig)));
  }
  return opened.get(kind)!;
}

export function letterIn(kind: PageKind): Letter | null {
  const print = printIn(kind);
  return print?.what === 'letter' ? print : null;
}
/** Those in the player's pack. */
export const ownLetters = (): PageKind[] => printsIn(readPack()).filter(isPages).filter((kind) => letterIn(kind) !== null);

/** Put it into a new crate beside the player that only the two of them can open. `left`: units that the ship around them can still carry. What the
 *  crate is called, or why there is none. */
export const crateFor = (kind: PageKind, find: FindSpot, left: () => number, now = Date.now()): Promise<{ id: string } | NotHung> => inTurn(() => {
  const letter = letterIn(kind);
  if (buildRoomId() === '') return 'coming';
  if (!letter || (readPack()[kind] ?? 0) < 1) return 'gone';
  if (left() < 1) return 'heavy';
  const id = newName('crate');
  const item = whereToStand(id, find);
  if (typeof item === 'string') return item;
  const label: CrateLabel = { by: me(), at: now, opens: letter.to.key === getIdentityPub() ? [] : [letter.to] };
  return writeMove({ id, label }, 'in', { ...noOre(), [kind]: 1 }, { also: () => writeCrate(id, label, item) }) ? { id } : 'unsaved';
});
