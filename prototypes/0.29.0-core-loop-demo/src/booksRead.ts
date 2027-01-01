/**
 * 📖 Which skill books the player has read (books.ts): what they make counts twice from then on, for as long as their level is among
 * those that one of them is for (skills.ts learnt). And how far they are with those that they have begun.
 *
 * (📒 A recipe book leaves something else behind: recipesHere.ts. 📔 And of a story it is kept at which page they are: storiesRead.ts.)
 *
 * It is kept for each player who plays in this browser, and what they have read is on the list that goes along with them to their
 * other computers (myThings.ts), an entry for each volume.
 *
 * Pinned by booksRead.test.ts.
 */

import { isBook, type BookKind } from './bookKinds';
import { VOLUMES, kindOfPrint, volumeOf, type Book, type SkillBook, type TaughtBook, type VolumeNo } from './books';
import { getIdentityPub } from './keypair';
import { myThings, thingId } from './myThings';
import { storageOf } from './playersHere';
import { hasThing } from './recipesHere';
import { SKILLS, type Levels, type Skill } from './skills';
import { bookmarkIn } from './storiesRead';

const KEY = 'ssf-books-read';
/** Books that somebody has begun and not read to the end: the last so many. */
const MOST_BEGUN = 40;

interface Kept {
  /** `metalwork:2` → the level up to which the best such book that they read goes. */
  read: Record<string, number>;
  /** How long they were at a book that they have not read to its end, ms, the last first. */
  begun: Array<[BookKind, number]>;
}

const volumeKey = ({ skill, vol }: Pick<SkillBook, 'skill' | 'vol'>): string => `${skill}:${vol}`;
/** A level that a book of that volume may go up to; null for anything else. */
function asRead(key: string, to: unknown): { skill: Skill; vol: VolumeNo; to: number } | null {
  const [skill, vol] = [SKILLS.find((one) => key.startsWith(`${one.skill}:`))?.skill, VOLUMES.find((one) => key.endsWith(`:${one.vol}`))];
  return skill && vol && key === volumeKey({ skill, vol: vol.vol }) && Number.isInteger(to) && (to as number) > vol.from && (to as number) <= vol.to ? { skill, vol: vol.vol, to: to as number } : null;
}

function own(pub: string): Kept {
  try {
    const { read, begun } = (JSON.parse(storageOf(pub).getItem(KEY) ?? 'null') ?? {}) as { read?: unknown; begun?: unknown };
    return {
      read: Object.fromEntries(Object.entries((read ?? {}) as object).filter(([key, to]) => asRead(key, to))),
      begun: (Array.isArray(begun) ? begun : []).filter((one): one is [BookKind, number] => Array.isArray(one) && isBook(one[0]) && Number.isFinite(one[1]) && one[1] > 0).slice(0, MOST_BEGUN),
    };
  } catch {
    return { read: {}, begun: [] };
  }
}
function keep(pub: string, kept: Kept): boolean {
  try {
    storageOf(pub).setItem(KEY, JSON.stringify(kept));
    return true;
  } catch (err) {
    console.warn('[books] could not be kept:', err);
    return false;
  }
}

const ENTRY = 'book:';
/** Up to which level they have read each volume, here or on another of their computers. */
function allRead(pub: string, now: number): Map<string, number> {
  const all = new Map(Object.entries(own(pub).read));
  for (const { thing, gone, to } of myThings(pub, now)) {
    if (gone || !thing.startsWith(ENTRY)) continue;
    const key = thing.slice(ENTRY.length);
    if (asRead(key, to)) all.set(key, Math.max(all.get(key) ?? 0, to as number));
  }
  return all;
}

/** The levels of a skill at which what they make counts twice. */
export function levelsRead(skill: Skill, now = Date.now()): Levels[] {
  const all = allRead(getIdentityPub(), now);
  return VOLUMES.flatMap(({ vol, from }) => {
    const to = all.get(volumeKey({ skill, vol }));
    return to === undefined ? [] : [[from, to] as const];
  });
}
/** Have they read that, or one that goes further? 📒 Or can they make all that is in it? 📔 Or were they at its last page? */
export const hasRead = (book: Book, now = Date.now()): boolean =>
  (book.what === 'skill' ? (allRead(getIdentityPub(), now).get(volumeKey(book)) ?? 0) >= book.to : book.what === 'recipes' ? book.things.every(hasThing) : bookmarkIn(kindOfPrint(book) as BookKind)?.read === true);

/** What this computer has to say of that on the list. */
export const readHere = (pub = getIdentityPub()): Array<{ thing: string; to: number }> =>
  Object.entries(own(pub).read).map(([key, to]) => ({ thing: `${thingId('book', key)}`, to }));

const listeners = new Set<(said: { thing: string; to: number }) => void>();
/** They have read a book that is new to them: for the list of their other computers. */
export function onBookRead(listener: (said: { thing: string; to: number }) => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** They have read it to its end. */
export function noteRead(kind: BookKind, book: TaughtBook, now = Date.now()): void {
  const pub = getIdentityPub();
  if (book.what !== 'skill') {
    const { read, begun } = own(pub);
    keep(pub, { read, begun: begun.filter(([one]) => one !== kind) });
    return;
  }
  const [{ read, begun }, key, before] = [own(pub), volumeKey(book), allRead(pub, now).get(volumeKey(book)) ?? 0];
  keep(pub, { read: { ...read, [key]: Math.max(before, book.to) }, begun: begun.filter(([one]) => one !== kind) });
  if (book.to > before) for (const listener of [...listeners]) listener({ thing: thingId('book', key), to: book.to });
}

/** How long they have been at it, ms. */
export const msRead = (kind: BookKind): number => own(getIdentityPub()).begun.find(([one]) => one === kind)?.[1] ?? 0;
export function noteMsRead(kind: BookKind, ms: number): boolean {
  const pub = getIdentityPub();
  const { read, begun } = own(pub);
  return keep(pub, { read, begun: [[kind, Math.round(ms)] as [BookKind, number], ...begun.filter(([one]) => one !== kind)].slice(0, MOST_BEGUN) });
}

/** "from 25 to 50", of the volume that a player at that level is in, or null if they have read none for it. */
export function twiceAt(skill: Skill, level: number, now = Date.now()): { vol: VolumeNo; to: number } | null {
  const vol = VOLUMES.find(({ from, to }) => level >= from && level < to)?.vol;
  const found = vol && levelsRead(skill, now).find(([from]) => from === volumeOf(vol).from);
  return vol && found && level < found[1] ? { vol, to: found[1] } : null;
}
