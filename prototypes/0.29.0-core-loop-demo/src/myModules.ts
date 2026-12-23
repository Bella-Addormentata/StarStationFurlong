/**
 * 🏘️ The list of the player's modules, the same on every computer they play on
 * (owner, 2026-12-22: "What if a player has multiple computers they would like
 * to play the game on, how can they switch back and forth?").
 *
 * A computer learns that a module is the player's while they are in it
 * (deeds.ts), so each knew only the ones they had been in there. This list has
 * them all: what a module is called, the way in, the venture it belongs to,
 * and for one nobody has been in yet, what was picked for it. How it gets from
 * one computer to the next is in listTravel.ts.
 *
 * Of two entries on one module, whichever computers they are from, the one that
 * goes by the later change of the room's owner counts, in the order that the room
 * itself has them (ownerWrites.ts), and of two that go by the same one the later
 * entry. So no clock has a say in whose a module is, a new name from a computer
 * that has not heard of a hand-over does not undo it, and the list says what the
 * room does once all its copies have come together. A module that is no longer
 * theirs stays on the list as gone, or an older copy would bring it back.
 *
 * What an entry from a newer game says beside this is kept in it as it is: the
 * signed deed of a module, or the NFT that stands for it, can be added without
 * an older game on the player's other computer losing it.
 */
import { PASSING_MS, listNotes, type Travelling } from './listTravel';
import { isPick, type ModulePick } from './mintedModules';
import { compareWrites } from './ownerWrites';
import { NODES_MAX, playerList, saying, type Entry, type News } from './playerList';
import { momentAfter } from './sealedNotes';

export interface MyModule extends Entry {
  roomId: string;
  /** `own`: it is theirs. `building`: robots are at it, or nobody has been in
   *  it yet. `gone`: it is theirs no longer. */
  is: 'own' | 'building' | 'gone';
  /** What it is called; '' for one without a name of its own. */
  name: string;
  /** The way in: the room's key, beside the ids of the computers that keep it. */
  key?: string;
  /** The write of the room's owner that this goes by (ownerWrites.ts). Absent
   *  where nobody looked in the room for it: the module was taken apart, or known
   *  here before there was a list. */
  by?: string;
  /** The venture it is assigned to (deeds.ts). */
  venture?: { id: string; name: string; office?: boolean };
  /** What was picked for one nobody has been in: whoever walks in first
   *  furnishes it, on whichever computer that is. */
  pick?: ModulePick;
}

const isVenture = (v: unknown): v is NonNullable<MyModule['venture']> =>
  typeof (v as { id?: unknown } | null)?.id === 'string' && typeof (v as { name?: unknown }).name === 'string';

/** An entry as something written down has it; null for what is none. */
export function readModule(raw: unknown): MyModule | null {
  const { roomId, at, is, name, key, nodes, by, venture, pick, ...more } = (raw ?? {}) as Record<string, unknown>;
  if (typeof roomId !== 'string' || !roomId || !Number.isSafeInteger(at) || typeof is !== 'string') return null;
  const ids = Array.isArray(nodes) ? nodes.filter((id): id is string => typeof id === 'string') : [];
  return {
    roomId,
    at: at as number,
    is: is as MyModule['is'],
    name: typeof name === 'string' ? name : '',
    ...(typeof key === 'string' && key ? { key } : {}),
    ...(ids.length > 0 ? { nodes: ids.slice(0, NODES_MAX) } : {}),
    ...(typeof by === 'string' && by ? { by } : {}),
    ...(isVenture(venture) ? { venture } : {}),
    ...(isPick(pick) ? { pick } : {}),
    ...more,
  };
}

/** Which of two entries goes by the later change of the room's owner: above 0 for
 *  `a`, below 0 for `b`. A module that was taken apart is gone for good, and what
 *  nobody looked up in the room counts least. */
export function compareOwners(a: Pick<MyModule, 'is' | 'by'>, b: Pick<MyModule, 'is' | 'by'>): number {
  const [apartA, apartB] = [a, b].map(({ is, by }) => Number(is === 'gone' && !by));
  return apartA - apartB || compareWrites(a.by ?? '', b.by ?? '');
}

/** Which of two entries on one module counts; `a` where they are the same. Where
 *  both go by the same change, `own` counts over `gone`, for a copy of the room can
 *  lack the key of the owner it names, and both over `building`: somebody was in
 *  the module by then. */
function better(a: MyModule, b: MyModule): MyModule {
  const order = compareOwners(a, b);
  if (order !== 0) return order > 0 ? a : b;
  const [ofA, ofB] = [a, b].map((m) => [m.is, m.at, saying(m)]);
  const i = ofA.findIndex((of, nth) => of !== ofB[nth]);
  return i < 0 || ofA[i] > ofB[i] ? a : b;
}

// ── Kept on this computer ───────────────────────────────────────────────────

/** A computer that was off for longer than this may bring back a module that
 *  was given away meanwhile, until the player is in it again. */
const GONE_MS = 180 * 24 * 3_600_000;

const list = playerList<MyModule>({
  key: 'ssf-my-modules',
  max: 200,
  on: (m) => m.roomId,
  read: readModule,
  better,
  // One that is gone is spoken of for this long only.
  tells: (m, now) => m.is !== 'gone' || now - m.at < GONE_MS,
});

/** The list of the player `pub` as this computer has it, the latest word first. */
export const myModules = list.all;
/** What the list says of one module, or null. */
export const myModule = list.one;
/** Modules this computer knew of before they were on the list, each as of the
 *  time it did. */
export const addModules = list.add;
/** What another computer's list says comes into this one, or what several of them
 *  say, with a module more than once. Returns what is new by it. */
export const hearOfModules = list.hear;

/** From now on this is so. A way in that `said` does not name stays as the list
 *  has it, and so does the write it goes by. True when the list said something
 *  else, or nothing. */
export function sayOfModule(pub: string, said: Omit<MyModule, 'at'>, now: number): boolean {
  const known = myModule(pub, said.roomId, now);
  const { key = known?.key, nodes = known?.nodes, by = known?.by } = said;
  const next = readModule({ ...known, ...said, at: momentAfter(now, known?.at ?? 0), key, nodes, by });
  return next !== null && list.say(pub, next, now);
}

/** It is theirs no longer, by the write `by` of its owner. Nothing else the list
 *  said of it stays. One that is gone already may go by a later write now: another
 *  computer can have had it back in between. */
export function sayGone(pub: string, roomId: string, now: number, by?: string): boolean {
  const at = momentAfter(now, myModule(pub, roomId, now)?.at ?? 0);
  return list.say(pub, { roomId, at, is: 'gone', name: '', ...(by ? { by } : {}) }, now);
}

/** Something of a module that another computer said first. */
export type ModuleNews = News<MyModule>;

/** Does it say anything new of whose the module is? What it says beside that may
 *  be from before: two computers in one module that don't reach each other would
 *  go on taking its name back from one another. */
export const changedHands = ({ now, before }: ModuleNews): boolean => now.is !== before?.is || now.by !== before?.by;

/** The later word on a module counts, and it can be from a computer that had not
 *  heard who else keeps it: a new name, given there while the player was in the
 *  module here. The ways in that this computer knew are said again then, as part of
 *  that word and right after it, so that a later one still stands over both.
 *  Returns the news with them. */
export function sayWaysAgain(pub: string, news: readonly ModuleNews[], now: number): ModuleNews[] {
  const again: MyModule[] = [];
  const whole = news.map((one) => {
    const { now: heard, before } = one;
    const theirs = heard.is === 'own' || heard.is === 'building';
    if (!theirs || !before?.key || (heard.key ?? before.key) !== before.key) return one;
    const nodes = [...new Set([...(heard.nodes ?? []), ...(before.nodes ?? [])])].slice(0, NODES_MAX);
    if (heard.key && nodes.length === (heard.nodes ?? []).length) return one;
    const said = readModule({ ...heard, at: heard.at + 1, key: before.key, nodes });
    if (!said) return one;
    again.push(said);
    return { now: said, before };
  });
  if (again.length > 0) hearOfModules(pub, again, now);
  return whole;
}

/** The list on its way to the player's other computers. */
export const MODULES: Travelling<MyModule> = {
  notes: listNotes('my-modules'),
  homeMap: 'playerModules',
  read: readModule,
  all: myModules,
  hear: (pub, said, now) => sayWaysAgain(pub, hearOfModules(pub, said, now), now),
  forDht: (modules, now) => modules.filter((m) => m.is === 'own' || now - m.at < PASSING_MS),
};

/** For the phone: modules this computer did not know came over. */
export function arrivedLine(names: readonly string[]): string {
  const named = names.filter((name) => name);
  const shown = named.slice(0, named.length > 5 ? 4 : 5);
  if (names.length === 1) return `🏘️ ${shown[0] ?? 'A module of yours'} came over from your other computer. It is in MY ROOMS.`;
  const more = names.length - shown.length;
  const all = [...shown, ...(more > 0 ? [`${more} more`] : [])];
  const which = shown.length > 0 ? `: ${all.slice(0, -1).join(', ')} and ${all.at(-1)}` : '';
  return `🏘️ ${names.length} modules of yours came over from your other computers${which}. They are in MY ROOMS.`;
}
