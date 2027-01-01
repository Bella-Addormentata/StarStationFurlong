/**
 * 📇 The player's business cards (cards.ts): their own, as they make it with TYPE and as this browser keeps it, and those that they were given.
 *
 * Pinned by cards.test.ts.
 */

import { isPages, type PageKind } from './bookKinds';
import { printIn } from './books';
import { MAX_CARD_LINE, MAX_TRADE, asCard, toSign, type BusinessCard } from './cards';
import { noteContact } from './contacts';
import { me } from './cratesHere';
import { keepDraft, keptDraft, keptWords } from './keptDraft';
import { getIdentityPub, signIdentity } from './keypair';
import { printsIn } from './ore';
import { readPack, turnInto, withPack } from './orePack';
import { INKS } from './posters';
import { UNSIGNED, isSignedBy } from './signed';

const KEY = 'ssf-bizcard';

export type CardDraft = Pick<BusinessCard, 'ink'> & { title: string; line: string };
export const NEW_CARD: CardDraft = { title: '', line: '', ink: 'black' };

export function cardDraft(): CardDraft {
  const { title, line, ink } = keptDraft<CardDraft>(KEY);
  return { title: keptWords(title, MAX_TRADE), line: keptWords(line, MAX_CARD_LINE), ink: INKS.find((one) => one === ink) ?? NEW_CARD.ink };
}
export const keepCard = (draft: CardDraft): boolean => keepDraft(KEY, draft);

let last: { of: string; is: BusinessCard | null } | null = null;
/** It as it would be printed now. */
export function cardNow(draft = cardDraft()): BusinessCard | null {
  const plain = { ...draft, what: 'bizcard', by: me(), sig: UNSIGNED };
  const of = JSON.stringify(plain);
  if (last?.of !== of) {
    // (As everybody reads it: that is what is signed.)
    const is = asCard(plain);
    last = { of, is: is && { ...is, sig: signIdentity(toSign(is)) } };
  }
  return last!.is;
}

export const isTheirs = (card: BusinessCard): boolean => isSignedBy(card.by, toSign(card), card.sig);

export function cardIn(kind: PageKind): BusinessCard | null {
  const print = printIn(kind);
  return print?.what === 'bizcard' ? print : null;
}
/** Those in the player's pack. */
export const ownCards = (): PageKind[] => printsIn(readPack()).filter(isPages).filter((kind) => cardIn(kind) !== null);

/** Whose card that is is one of the player's contacts from now on. False if it isn't theirs at all. */
export function addFromCard(kind: PageKind): boolean {
  const card = cardIn(kind);
  if (!card || !isTheirs(card) || card.by.key === getIdentityPub()) return false;
  noteContact(card.by.key, card.by.name);
  return true;
}
/** One is of no more use once they are. */
export const throwCard = (kind: PageKind): Promise<boolean> => withPack(() => cardIn(kind) !== null && turnInto({ [kind]: 1 }, {}));
