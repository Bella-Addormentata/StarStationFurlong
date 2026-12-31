/**
 * 👥🔑 What goes along with the player beside their modules (myModules.ts), the
 * same on every computer they play on (owner, 2026-12-23: "Contacts and chips on
 * every computer"): their contacts, the keys to friends' rooms, the offers they
 * made, and which computers are theirs, since a room counts their chips by
 * computer (chipsFollow.ts). How it gets from one to the next is in
 * listTravel.ts, and how each brings what it keeps itself in line with it in
 * myThingsHere.ts.
 *
 * What the player said last of a thing counts, on whichever computer that was.
 * What they did away with stays on the list as gone, or an older copy would bring
 * it back. Only their word takes a thing away: that a computer lacks one says
 * nothing.
 *
 * What an entry from a newer game says beside this is kept in it as it is, and so
 * is an entry on something that this game knows nothing of.
 */
import { PASSING_MS, listNotes, type Travelling } from './listTravel';
import type { TransferOffer } from './offerBytes';
import { NODES_MAX, playerList, saying, type Entry, type News } from './playerList';
import { momentAfter } from './sealedNotes';

/** What an entry is on: a contact by their key, a room by its id, an offer by its
 *  nonce, one of the player's computers by what the rooms know them as there
 *  (identity.ts `getPlayerId`), 📈 what they made on that one, for their
 *  skills (skillsHere.ts), and 📖 a volume on one of these that they have read
 *  (booksRead.ts). */
export type Kind = 'contact' | 'room' | 'offer' | 'computer' | 'skills' | 'book';
export const thingId = (kind: Kind, id: string): string => `${kind}:${id}`;

/** A name on the list is no longer than this, but for one in a whole card. */
export const NAME_MAX = 60;

/** A contact's own card, beside the key (contacts.ts). */
export interface CardOnList {
  issuedAt: number;
  /** What they say in it that they are called. */
  name?: string;
  /** Not on the DHT, where there is no room for the rest of it: there `nodes`
   *  has the way to them. */
  sig?: string;
  hints?: unknown;
  discoverable?: boolean;
}

export interface Thing extends Entry {
  thing: string;
  /** The player did away with it. */
  gone?: true;
  /** What a room is called: '' for one without a name of its own. Or a contact,
   *  where their card does not say so. */
  name?: string;
  friend?: boolean;
  card?: CardOnList;
  /** The way into a room, beside the computers that keep it. */
  key?: string;
  offer?: TransferOffer;
  /** 📈 How many pieces of each skill (skillsHere.ts reads that). */
  pieces?: unknown;
  /** 📖 Up to which level the book went (booksRead.ts reads that). */
  to?: unknown;
}

const isCard = (v: unknown): v is CardOnList => Number.isFinite((v as { issuedAt?: unknown } | null)?.issuedAt);
const isOffer = (v: unknown): v is TransferOffer => typeof (v as { nonce?: unknown } | null)?.nonce === 'string';

/** An entry as something written down has it; null for what is none. */
export function readThing(raw: unknown): Thing | null {
  const { thing, at, gone, name, friend, nodes, card, key, offer, ...more } = (raw ?? {}) as Record<string, unknown>;
  if (typeof thing !== 'string' || !thing || !Number.isSafeInteger(at)) return null;
  const ids = Array.isArray(nodes) ? nodes.filter((id): id is string => typeof id === 'string') : [];
  return {
    thing,
    at: at as number,
    ...(gone === true ? { gone } : {}),
    ...(typeof name === 'string' ? { name } : {}),
    ...(typeof friend === 'boolean' ? { friend } : {}),
    ...(ids.length > 0 ? { nodes: ids.slice(0, NODES_MAX) } : {}),
    ...(isCard(card) ? { card } : {}),
    ...(typeof key === 'string' && key ? { key } : {}),
    ...(isOffer(offer) ? { offer } : {}),
    ...more,
  };
}

/** Is `b` a newer card than `a`, or more of the same one? */
function newerCard(a: CardOnList | undefined, b: CardOnList | undefined): boolean {
  if (!a || !b) return b !== undefined;
  return b.issuedAt !== a.issuedAt ? b.issuedAt > a.issuedAt : JSON.stringify(b).length > JSON.stringify(a).length;
}

/** The later word counts. The card in it is the contact's own word, and older or
 *  newer than the other's by itself: whichever of the player's computers was given
 *  the newer one, it counts, with the way to them that is in it. 📖 And whoever has
 *  read a volume up to one level has read it, also where another of their computers
 *  says later that they read a copy that went less far. */
function better(a: Thing, b: Thing): Thing {
  const [later, earlier] = b.at > a.at || (b.at === a.at && saying(b) > saying(a)) ? [b, a] : [a, b];
  if (!later.gone && typeof later.to === 'number' && typeof earlier.to === 'number' && earlier.to > later.to && earlier.to <= 100) return readThing({ ...later, to: earlier.to })!;
  if (later.gone || !newerCard(later.card, earlier.card)) return later;
  return readThing({ ...later, card: earlier.card, nodes: earlier.nodes })!; // in the order that every list has it
}

// ── Kept on this computer ───────────────────────────────────────────────────

/** A computer that was off for longer than this may bring back what the player
 *  did away with meanwhile. */
const GONE_MS = 180 * 24 * 3_600_000;

/** An offer of shares that ran out is over. One of a module is spoken of until the
 *  module's deed says that it is (offers.ts `standByOffers`). */
const ranOut = ({ offer }: Thing, now: number): boolean => offer?.asset?.kind === 'shares' && now >= offer.expiresAt;

const list = playerList<Thing>({
  key: 'ssf-my-things',
  max: 500,
  on: ({ thing }) => thing,
  read: readThing,
  better,
  tells: (t, now) => (t.gone ? now - t.at < GONE_MS : !ranOut(t, now)),
});

/** The list of the player `pub` as this computer has it, the latest word first. */
export const myThings = list.all;
/** What the list says of one thing, or null. */
export const myThing = list.one;
/** What this computer had of theirs before it was on the list, each as of the time
 *  it did. */
export const addThings = list.add;
/** What another computer's list says comes into this one. Returns what is new by
 *  it. */
export const hearOfThings = list.hear;

export type ThingNews = News<Thing>;

/** This is the player's word on a thing from now on; what they do not speak of
 *  stays as the list has it. True when it said something else, or nothing. */
export function sayThing(pub: string, said: Omit<Thing, 'at'>, now: number): boolean {
  const known = myThing(pub, said.thing, now);
  const next = readThing({ ...(known?.gone ? {} : known), ...said, at: momentAfter(now, known?.at ?? 0) });
  return next !== null && list.say(pub, next, now);
}

/** They did away with it. */
export function sayThingGone(pub: string, thing: string, now: number): boolean {
  return list.say(pub, { thing, at: momentAfter(now, myThing(pub, thing, now)?.at ?? 0), gone: true }, now);
}

const COMPUTER = thingId('computer', '');
const SKILLS = thingId('skills', '');

/** What the rooms know the player as on each of their computers. */
export const myComputers = (pub: string, now: number): string[] =>
  myThings(pub, now).filter(({ thing }) => thing.startsWith(COMPUTER)).map(({ thing }) => thing.slice(COMPUTER.length));

/** The list on its way to the player's other computers. */
export const THINGS: Travelling<Thing> = {
  notes: listNotes('my-things'),
  homeMap: 'playerThings',
  read: readThing,
  all: myThings,
  hear: hearOfThings,
  // With their cards, two contacts would fill an item: the home has those. The
  // player's computers go first, or a long list could have no room left for them.
  forDht: (things, now) => {
    const told = things
      .filter((t) => !t.gone || now - t.at < PASSING_MS)
      .map((t) => (t.card ? { ...t, card: { issuedAt: t.card.issuedAt, name: t.card.name?.slice(0, NAME_MAX) } } : t));
    // (📈 Those say next to nothing, too.)
    const isComputer = ({ thing }: Thing): boolean => thing.startsWith(COMPUTER) || thing.startsWith(SKILLS);
    return [...told.filter(isComputer), ...told.filter((t) => !isComputer(t))];
  },
};
