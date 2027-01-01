/**
 * 🧬 What a player carries stays in the room that they beam out of, from the day on that a clone
 * takes anything (cloneCost.ts), and waits for them there.
 *
 * Dorkmo (2026-12-26): "cloning should only be the player, they cant transport the inventory
 * they are carrying".
 *
 * What is in their pack goes into a crate beside them that only they can open (cratesHere.ts
 * leavePack), and what they have in their arms, or on their pallet jack, is set down there. What
 * can't stand there waits all the same: the crate is one that was put away, and the other thing
 * is on a list in their pack (orePack.ts `waits`). 🧵 So are all their clothes, those that they
 * have on, too (closetHere.ts). The PACK page gives all of it back when they
 * are in that room again, and needs no floor for that (packApp.ts). On the official station
 * nothing of it stands on the floor, which would soon be full. But a crate that is sent somewhere
 * does, for others to take it on (freight.ts).
 *
 * That is the last thing they do in the room, so that the others there see it, and it is undone if
 * the trip fails. Where the game starts somewhere else than they left off, because they want it to,
 * the room that they were in isn't open. Only their pack has it down then, and the room hears of
 * it on their next visit (cratesHere.ts settleCrates).
 *
 * Pinned by leftBehind.test.ts.
 */

import { JACK, cargo } from './arms';
import type { Carried } from './arms';
import { hasArms } from './armsTab';
import { jackHere, letGo, pickUp, setDown } from './armsHere';
import type { Around } from './armsHere';
import { inCrate, noCount } from './crates';
import type { Crate } from './crates';
import { crateOf, crates, cratesVisit } from './cratesDoc';
import { inTurn, leavePack, mayTakeBack, me, newName, takeBack } from './cratesHere';
import type { FindSpot } from './cratesHere';
import { goesTo } from './freight';
import { buildRoomId } from './moduleBuildDoc';
import { moreOre, noOre, oreTotal } from './ore';
import type { OreCount } from './ore';
import { MAX_CLOTHES, closet, cratedAll, fetchCloset, forgetLeft, holdJack, inArms, leaveArms, leaveCloset, moveCrated, readPack, fetchLeft, waiting, withPack } from './orePack';
import type { CrateBook, Waiting } from './orePack';

/** What stays in a room, or stayed there. */
export interface Things {
  /** Out of the player's pack… */
  ore: OreCount;
  /** …and out of their arms, or off their pallet jack. (The jack itself is no loss: there is
   *  always another one.) */
  held: readonly Carried[];
  /** 🧵 …and how many of their clothes, if any. */
  clothes?: number;
}
const nothing = (): Things => ({ ore: noOre(), held: [] });
export const isNothing = ({ ore, held, clothes = 0 }: Things): boolean => oreTotal(ore) === 0 && held.length === 0 && clothes === 0;
const clothed = (clothes: number): Pick<Things, 'clothes'> => (clothes > 0 ? { clothes } : {});
const together = (a: Things, b: Things): Things => ({ ore: moreOre(a.ore, b.ore), held: [...a.held, ...b.held], ...clothed((a.clothes ?? 0) + (b.clothes ?? 0)) });

/** What the player has with them now. `arms`: those are with this tab of theirs (armsTab.ts). */
export function carriedNow(arms = hasArms()): Things {
  const what = arms ? cargo(inArms()) : null;
  return { ore: readPack(), held: what ? [what] : [], ...clothed(closet().all.length) };
}

/** What stayed in this room, and how it comes back out of it. */
export interface Stayed extends Things {
  room: string;
  /** The crate that the ore is in. */
  crate?: string;
  /** What the thing is called that was set down… */
  down?: string;
  /** …or which it is on the list. */
  waits?: number;
  /** The pallet jack that they had, if it isn't on the list with that. */
  jack?: Carried;
  /** 🧵 Which their clothes are on the list. */
  dress?: readonly number[];
}

/** What the game knows of the room that they leave. */
export interface Leaving {
  /** A free spot beside the player, and the room as it is for them (armsHere.ts). */
  find: FindSpot;
  around: Around;
  /** The room is one of the official station. */
  official: boolean;
}

/** The player beams out of this room, and all that they carry stays. (In no room that lasts they
 *  keep it.) */
export async function leaveThings(leaving: Leaving): Promise<Stayed> {
  const room = buildRoomId();
  if (room === '') return { room, ...nothing() };
  // (The arms first: a crate that has come where it goes may pay them something for it.)
  const held = await leaveHeld(room, leaving);
  const put = await inTurn(() => leavePack(leaving.official ? null : leaving.find));
  told = cratesVisit();
  const ore = put === 'coming' ? await withPack(() => leaveOre(room)) : put !== null && put !== 'unsaved' && { ore: put.ore, crate: put.id };
  return { ...held, ...ore, ...(await withPack(() => leaveClothes(room))) };
}

async function leaveHeld(room: string, { find, around, official }: Leaving): Promise<Stayed> {
  const held = hasArms() ? inArms() : null;
  const what = cargo(held);
  if (!held) return { room, ...nothing() };
  const stands = what && (!official || (what.crate && goesTo(what.crate.label))) ? await setDown(find, around) : null;
  const down = typeof stands === 'object' ? stands?.id : undefined;
  if (what && down === undefined) return withPack(() => putBy(room));
  const jack = held.kind === JACK ? { kind: held.kind, id: held.id, room: held.room } : undefined;
  if (jack) await letGo(find);
  return { room, ore: noOre(), held: what ? [what] : [], ...(down !== undefined && { down }), ...(jack && { jack }) };
}

/** What is in their arms goes on the list, inside withPack. */
function putBy(room: string): Stayed {
  const what = cargo(leaveArms(room));
  return { room, ore: noOre(), held: what ? [what] : [], ...(what && { waits: waiting().at(-1)!.n }) };
}

/** What is in the pack stays in a room that isn't open, inside withPack. */
function leaveOre(room: string, now = Date.now()): Pick<Stayed, 'ore' | 'crate'> {
  const [ore, id] = [readPack(), newName()];
  const moved = oreTotal(ore) > 0 && moveCrated({ id, label: { by: me(), at: now, opens: [], left: true } }, room, 'in', ore, noCount);
  return moved ? { ore, crate: id } : { ore: noOre() };
}

/** 🧵 And all of their clothes go on the list, inside withPack. */
function leaveClothes(room: string): Pick<Stayed, 'clothes' | 'dress'> {
  const dress = leaveCloset(room);
  return dress.length > 0 ? { clothes: dress.length, dress } : {};
}

/** The game starts in another room than the one that the player was in when they left off, because
 *  they want it to: all that they had with them stays in that. */
export function leaveIn(room: string): Promise<Stayed> {
  return withPack(() => {
    const held = hasArms() ? inArms() : null;
    if (held && !cargo(held)) holdJack(null);
    return { ...(cargo(held) ? putBy(room) : { room, ...nothing() }), ...leaveOre(room), ...leaveClothes(room) };
  });
}

/** The trip came to nothing: the player is still in the room, or in it again, and has all of it
 *  back. */
export async function takeAgain({ ore, crate, down, waits, jack, dress }: Stayed, around: Around): Promise<void> {
  told = cratesVisit();
  if (dress) await withPack(() => fetchCloset(dress));
  if (crate !== undefined) await takeBack(crate, ore);
  if (waits !== undefined) await withPack(() => fetchLeft(waits));
  if (jack) {
    const stands = jackHere();
    if (stands === null || typeof await pickUp(stands, around) === 'string') await withPack(() => holdJack(jack));
  }
  if (down !== undefined) await pickUp(down, around);
}

/** Why they don't have it in their arms again: those are with another tab, or full, somebody else
 *  was faster, or their pack can't be kept. */
export type NotFetched = 'elsewhere' | 'full' | 'gone' | 'unsaved';

/** They take something off the list again, in the room where it waits. Null, or why not. */
export function fetchWaiting(n: number): Promise<NotFetched | null> {
  return withPack(() => {
    if (!hasArms()) return 'elsewhere';
    if (inArms()) return 'full';
    if (!waitingHere().some((one) => one.n === n)) return 'gone';
    return fetchLeft(n) ? null : 'unsaved';
  });
}

/** 🧵 And all of their clothes that wait here are with them again, as many as they can have. Null once any are, or why not. */
export function fetchClothes(): Promise<'clothes' | 'gone' | 'unsaved' | null> {
  return withPack(() => {
    const these = waitingHere().flatMap(({ n, worn }) => (worn === undefined ? [] : [n]));
    if (these.length === 0) return 'gone';
    if (closet().all.length >= MAX_CLOTHES) return 'clothes';
    return fetchCloset(these) ? null : 'unsaved';
  });
}

/** What was in their arms, and waits for them in this room, 🧵 and their clothes. */
export const waitingHere = (): Waiting[] => waiting().filter(({ room }) => room === buildRoomId());

const waits = ({ what, worn }: Waiting): Things => (worn === undefined ? { ore: noOre(), held: [cargo(what) ?? what] } : { ...nothing(), clothes: 1 });
const inCrates = (of: readonly Crate[]): Things => of.filter(mayTakeBack).reduce((sum, { ore }) => together(sum, { ore, held: [] }), nothing());
/** A crate that the player left something in, as their pack has it. */
const asLeft = (id: string, { label, in: into, out }: CrateBook): Crate => ({ id, label, ...inCrate([{ in: into, out }]), stands: false });

/** What waits for the player in other rooms, by room, as far as this computer knows. */
export function leftElsewhere(): Map<string, Things> {
  const all = new Map<string, Things>();
  const add = (room: string, things: Things): void => {
    if (room !== buildRoomId() && !isNothing(things)) all.set(room, together(all.get(room) ?? nothing(), things));
  };
  for (const [id, book] of cratedAll().crates) if (book.label.left) add(book.room, inCrates([asLeft(id, book)]));
  for (const one of waiting()) add(one.room, waits(one));
  return all;
}

/** The visit on which they were told what waits for them in the room, or left it there. */
let told = -1;

/** What waits for them in this room, once each visit, or null: looked at once a second (main.ts
 *  tellWhatIsNew). What they took out of there at another computer of theirs is forgotten then. */
export function tendLeft(): Things | null {
  for (const [id, book] of cratedAll().crates) {
    const crate = book.label.left && book.room === buildRoomId() ? crateOf(id) : undefined;
    if (crate && !mayTakeBack(crate) && mayTakeBack(asLeft(id, book))) void withPack(() => forgetLeft(id));
  }
  if (told === cratesVisit()) return null;
  told = cratesVisit();
  const things = waitingHere().map(waits).reduce(together, inCrates(crates()));
  return isNothing(things) ? null : things;
}
