/**
 * 📦 `crates` map binding: the crates in this room (crates.ts).
 *
 *   `crate:<id>`       → what it says on it: whose it is, and who may open it
 *   `pack:<id>:<pack>` → all that the player with this pack ever put into it, and all
 *                        that they took out, and who that is; 🏬 and for how much of that a
 *                        room has had its share, or what they gave it (CrateCount `tally`)
 *   `heard:<id>`       → 🗄️ what each of the others had put into a drawer when its owner last
 *                        heard of it
 *   `left:<id>:<berth>:<n>:<at>` → 🗄️ what it said on a drawer that somebody claimed there in
 *                        the `n`th turn, as they left it or were made to
 *   `lets:<id>`        → 🧰 who may take out whatever is in a trunk, as who may edit the room
 *                        says. (What it says on that is the same whoever uses it first.)
 *   `things:<trunk>`   → 🧰 the tools and outfits in a trunk (items.ts)
 *   `took:<id>`, `there:<id>`
 *                      → 📮 who took a crate along from here that was sent somewhere, and who set
 *                        it down there, as far as anybody here knows
 *   `told:<id>`        → 📮 which of those its owner heard of last
 *
 * Where a crate stands is in the `furniture` map, under the same id, as for any other
 * piece (furnitureDoc.ts). One that has no place there was put away: by the room's owner,
 * or as a whole new set of furniture came in. What is in it stays in it, and it can be put
 * out again. So neither entry is ever taken out of here: a game that lost touch may
 * still put something into a crate that everybody else saw put away.
 *
 * 🗄️ A drawer has no place of its own: its label says under which bunk bed it is. Of two who
 * claimed the same one, without having heard of each other, whoever was first has it, and the
 * other's was put away. It stays away as the first leaves theirs, for that turn is over then,
 * and whoever claims it next has it in another. (Not as the other leaves it: the first may not
 * have heard of them at all.) 🧰 What is in a trunk has its label from the first use on, which
 * says in which one it is. 🏬 So has what the room got as its share, which is nowhere but here,
 * 📮 what a player earned in it, as far as they have not taken that yet, 🤝 and what a player puts
 * down to swap it: that is there whether the mat for it is or not.
 *
 * A pack has its own count too, and this one follows it (cratesHere.ts), so no two games
 * write to the same entry, and what one of a player's tabs wrote over the other's comes back.
 *
 * Rebinds per join from main.ts, like furnitureDoc.
 */

import * as Y from 'yjs';
import type { Cargo } from './cargo';
import {
  DRAWERS, MAX_CRATES, MOST_CRATED, asCrateCount, asCrateLabel, asNamed, asOpens, berthOf, boxOf, bunkOf, inCrate, isCan, isCrate, isDrawer, isFare, isFax, isMat,
  isBanner, isGuestBook, isPay, isPiece, isPlane, isPoster, isSack, isShare, isShared, isShelf, isSwap, isTill, isTrunk, moreCount, mostCount, noCount,
} from './crates';
import type { Crate, CrateCount, CrateLabel, Named } from './crates';
import { goesTo, wayOf } from './freight';
import type { FurnitureItem, FurnitureKind } from './furniture';
import { placedFurnitureIn, writeFurnitureItem } from './furnitureDoc';
import { canLoad, loadWithFare, withoutFluids } from './gasCan';
import { getPlayerName } from './identity';
import { getIdentityPub } from './keypair';
import { asOreCount, moreOre, noOre, oreOf, oreTotal, rollsIn, type MadeKind } from './ore';
import { booksIn, forgetBooks, hearBooksOf, tellBooksTo, tellOfBooksIn } from './booksTold';
import { RACK, asBay } from './racks';
import { forgetRolls, hearRollsOf, tellOfRollsIn, tellRollsTo } from './rollsDoc';
import { allOn, matOf, shared, sideOf } from './swaps';
import { dealsIn } from './swapsDoc';
import { SUIT_PARTS, partIn, type SuitPart } from './suit';
import { isMadeTool } from './tools';

/** (Nothing but a crate, 🛢️ a gas can, 🎁 a sack, 🗄️ a drawer, 🧰 a trunk's or 🏬 a room's share, 📮 what
 *  somebody earned, 🤝 a side of a swap, 🏷️ what others paid somebody, 🚕 the fare of a ride or 🖼️ a poster has an id like theirs: whoever puts
 *  one out again writes over whatever has that id. Games from before gas cans take no notice of those, nor those from before
 *  🏷️ of what was paid, 🚕 of fares, or 🖼️ of posters.) */
const LABEL = /^crate:((?:crate|can|sack|drawer|trunk|shelf|share|pay|swap|sale|fare|fax|poster)-\w{1,16})$/;
const COUNT = /^pack:((?:crate|can|sack|drawer|trunk|shelf|share|pay|swap|sale|fare|fax|poster)-\w{1,16}):\w{1,16}$/;
const LEFT = /^left:(drawer-\w{1,16}):/;
const TOOK = /^took:(.+)$/;
const claimOf = (id: string, { berth, turn }: Pick<CrateLabel, 'berth' | 'turn'>): string => `${id}:${berth}:${turn}`;
/** (By when it was claimed, too, so that no such entry is ever written over: a tab that had not
 *  heard of the claim may have written it down again, as of later. cratesHere.ts settleCrates) */
const leftKey = (id: string, label: CrateLabel): string => `left:${claimOf(id, label)}:${label.at}`;

/** What the records of a room say: all its crates, the oldest first, by crate what each pack
 *  put in and took out, with whose pack it is, 🗄️ and which turn is on at a drawer, with the one
 *  that has it, if any does. */
interface Records {
  crates: readonly Crate[];
  countsOf(id: string): ReadonlyArray<CrateCount & { by: unknown }>;
  turnAt(berth: string): { turn: number; id?: string };
}

let boundDoc: Y.Doc | null = null;
let visit = 0;
/** (Read once, for as long as nothing changes.) */
let seen: Records | null = null;
/** What somebody is changing in the room, or has changed and nobody was told of yet: another change that
 *  came out of the last one, say. For that long it is read anew each time. */
let changing: ReadonlySet<Y.Transaction> = new Set();
const listeners = new Set<(mine: boolean) => void>();

const isAlive = (doc: Y.Doc | null): doc is Y.Doc => doc !== null && (doc as { isDestroyed?: boolean }).isDestroyed !== true;
const docAlive = (): boolean => isAlive(boundDoc);
const recordsHere = (): Records | null => (!docAlive() ? null : changing.size > 0 ? recordsIn(boundDoc!) : (seen ??= recordsIn(boundDoc!)));

export function bindCratesDoc(doc: Y.Doc): void {
  boundDoc = doc;
  visit++;
  // (🧶 What a roll looks like may be known only after it is in a crate.)
  const maps = ['crates', 'furniture', 'swaps', 'rolls', 'books'].map((of) => doc.getMap(of));
  const open = new Set<Y.Transaction>();
  changing = open;
  doc.on('beforeTransaction', (change: Y.Transaction) => open.add(change));
  // Before anybody hears of a change, or who hears of it first would still read the old list.
  doc.on('beforeObserverCalls', (change: Y.Transaction) => {
    open.delete(change);
    if (maps.some((map) => (change.changed as ReadonlyMap<unknown, unknown>).has(map))) seen = null;
  });
  for (const map of maps) map.observe((_, { local }) => tell(local));
  seen = null;
  tell(false);
}

function tell(mine: boolean): void {
  for (const listener of [...listeners]) {
    try {
      listener(mine);
    } catch (err) {
      console.error('[crates] listener threw during doc notify:', err);
    }
  }
}

/** Told of every change to the crates, to where they stand, 🤝 and to what was swapped; `mine`:
 *  this game's own. */
export function subscribeCrates(listener: (mine: boolean) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Which room, or visit to one, these are the crates of: another number each time. */
export const cratesVisit = (): number => visit;

/** All crates in this room, the oldest first: the same list for as long as nothing changes. */
export const crates = (): readonly Crate[] => recordsHere()?.crates ?? [];

/** The older first. */
const byAge = ([a, { at }]: [string, CrateLabel], [b, { at: other }]: [string, CrateLabel]): number => at - other || (a < b ? -1 : 1);

function recordsIn(doc: Y.Doc): Records {
  hearRollsOf(doc);
  hearBooksOf(doc);
  const labels: Array<[string, CrateLabel]> = [];
  /** 🗄️ The drawers that somebody left, as they were then. */
  const left: Array<[string, CrateLabel]> = [];
  const counts = new Map<string, Array<CrateCount & { by: unknown }>>();
  const countsOf = (id: string) => counts.get(id) ?? counts.set(id, []).get(id)!;
  for (const [key, value] of doc.getMap('crates').entries()) {
    const labelled = LABEL.exec(key)?.[1];
    const label = labelled ? asCrateLabel(value) : null;
    if (label) labels.push([labelled!, label]);
    const counted = COUNT.exec(key)?.[1];
    const count = counted ? asCrateCount(value) : null;
    if (count) countsOf(counted!).push({ ...count, by: (value as { by?: unknown }).by });
    const gone = LEFT.exec(key)?.[1];
    const was = gone ? asCrateLabel(value) : null;
    if (was && key === leftKey(gone!, was)) left.push([gone!, was]);
  }
  labels.sort(byAge);
  // 🗄️ By drawer and turn, whoever claimed it first. It is theirs until they leave it, and then
  // the next turn is on.
  const over = new Set(left.map(([id, label]) => claimOf(id, label)));
  const first = new Map<string, string>();
  for (const [id, { berth, turn }] of [...labels.filter(([one]) => isDrawer(one)), ...left].sort(byAge)) {
    if (!first.has(`${berth}:${turn}`)) first.set(`${berth}:${turn}`, id);
  }
  const turnAt = (berth: string): { turn: number; id?: string } => {
    for (let turn = 1; ; turn++) {
      const id = first.get(`${berth}:${turn}`);
      if (!id || !over.has(claimOf(id, { berth, turn }))) return { turn, id };
    }
  };
  const stands = (id: string, { berth = '' }: CrateLabel): boolean => {
    if (isShare(id) || isPay(id) || isSwap(id) || isTill(id) || isFare(id) || isFax(id)) return true;
    if (isDrawer(id)) return turnAt(berth).id === id && hasBerth(berth, doc);
    const kind = placedFurnitureIn(doc, isPiece(id) ? id : bunkOf(berth))?.kind;
    // (✈️ Who plays an older version puts a paper plane out as any other sack.)
    return kind === crateKind(id) || (isPlane(id) && kind === 'gift-sack');
  };
  // (Nobody but whose it is ever opens a drawer.)
  const opens = (id: string, label: CrateLabel): CrateLabel['opens'] => (isDrawer(id) ? [] : isShared(id) ? asOpens(doc.getMap('crates').get(`lets:${id}`)) : label.opens);
  // 🤝 (What lies on a side of a mat goes by who did what there, and by what was swapped.)
  const deals = dealsIn(doc);
  const onSide = (id: string, owner: string): Pick<Crate, 'ore' | 'owes'> => {
    const [own, others] = [true, false].map((mine) => countsOf(id).filter(({ by }) => (by === owner) === mine).reduce<CrateCount>(moreCount, noCount()));
    return allOn(shared(own, deals.get(matOf(id))?.gave[sideOf(id)] ?? noOre(), others.out));
  };
  const all = labels.map(([id, label]) => ({
    id, label: { ...label, opens: opens(id, label) }, ...(isSwap(id) ? onSide(id, label.by.key) : inCrate(countsOf(id))), stands: stands(id, label),
  }));
  return { crates: all, countsOf, turnAt };
}

/** What stands there for it: a crate, 🛢️ a gas can, 🎁 a sack, 🧰 the trunk that it is in, 📚 the bookshelf, 🖼️ a poster, 🎉 a banner, 📒 a guest book, 🤝 or a mat. */
export const crateKind = (id: string): FurnitureKind =>
  (isCan(id) ? 'gas-can' : isPlane(id) ? 'paper-plane' : isSack(id) ? 'gift-sack' : isTrunk(id) ? 'storage-trunk' : isShelf(id) ? 'bookshelf' : isBanner(id) ? 'banner' : isGuestBook(id) ? 'guest-book' : isPoster(id) ? 'poster' : isMat(id) ? 'swap-mat' : 'cargo-crate');

export const crateOf = (id: string): Crate | undefined => crates().find((crate) => crate.id === id);

/** 🏬 Does this crate stand in a rack? */
function isInRack(id: string): boolean {
  const at = asBay(placedFurnitureIn(boundDoc!, id)?.bay);
  return at !== null && placedFurnitureIn(boundDoc!, at.rack)?.kind === RACK;
}

/** Do as many crates and 🛢️ gas cans stand on the floor here as there can be in one room? (🏬 There is
 *  no end to those in racks, but for the racks. 🎁 Nor to the sacks: one player has no more than one
 *  for another. 🗄️ Nor to the drawers and trunks, but for the furniture.) */
export const isFullOfCrates = (): boolean =>
  crates().filter(({ id, stands }) => stands && (isCan(id) || (isCrate(id) && !isInRack(id)))).length >= MAX_CRATES;

/** 🗄️ Is there such a drawer? (Somebody may have taken its bunk bed away.) */
export const hasBerth = (berth: string, doc = boundDoc): boolean => doc !== null && placedFurnitureIn(doc, bunkOf(berth))?.kind === 'bunk-bed';

/** 🗄️ In which turn whoever claims that drawer now has it… */
export const turnAt = (berth: string): number => recordsHere()?.turnAt(berth).turn ?? 1;
/** …and that this one was left. With that the turn is over for whoever claimed the same one in
 *  it, too, but was late, though nobody here may have heard of them yet. */
export function noteLeft({ id, label }: Crate): void {
  if (docAlive()) boundDoc!.getMap('crates').set(leftKey(id, label), label);
}

/** Whose a drawer under a bunk bed is, with what is in it; undefined: nobody has it. */
export const drawerAt = (berth: string): Crate | undefined => crates().find(({ id, label, stands }) => isDrawer(id) && stands && label.berth === berth);

/** The same for both of a bunk bed… */
export const drawersOf = (bunk: string): Array<Crate | undefined> => DRAWERS.map((no) => drawerAt(berthOf(bunk, no)));

/** …and those of them with something in it. */
export const fullDrawersOf = (bunk: string): Crate[] => drawersOf(bunk).filter((drawer) => drawer !== undefined).filter(({ ore }) => oreTotal(ore) > 0);

/** All that is in crates of any kind in this room's doc, the oldest first. */
export const cratesIn = (doc: Y.Doc | null): readonly Crate[] => (doc === boundDoc ? crates() : recordsIn(doc!).crates);

/** What is in all the crates of this room together, or of the one that is given, those put
 *  away too: they are aboard a ship like the rest. (🛢️ But for what goes into gas cans, which counts
 *  otherwise, 🚕 and for fares: out of one pack aboard and into another, neither of which counts. 📠 Nor does a ship get too heavy to fly by what others fax to it.) */
export const allInCrates = (doc = boundDoc): Cargo =>
  cratesIn(doc).reduce<Cargo>((sum, { id, ore }) => (isCan(id) || isFare(id) || isFax(id) ? sum : moreOre(sum, withoutFluids(ore))), noOre());

/** 🛢️ And the units that all that is in its gas cans counts as, 🏷️ with what somebody paid out of one. */
export const loadInCans = (doc = boundDoc): number => Math.min(MOST_CRATED, cratesIn(doc).reduce((sum, { id, ore }) => sum + (isCan(id) ? loadWithFare : canLoad)(ore), 0));

/** The units of all that, 🛢️ with what is in the cans. */
export const unitsInCrates = (doc = boundDoc): number => Math.min(MOST_CRATED, oreTotal(allInCrates(doc)) + loadInCans(doc));

/** Do this to the room in one go, so that nobody ever hears of half of it. */
export function atOnce(what: () => void): void {
  if (docAlive()) boundDoc!.transact(what);
}

/** What the room has down between one pack and a crate, or the room of that doc… */
export function crateCountOf(id: string, pack: string, doc = boundDoc): CrateCount {
  return (isAlive(doc) && asCrateCount(doc.getMap('crates').get(`pack:${id}:${pack}`))) || noCount();
}

/** …and note all there ever was, as this player's pack has it; written where the room has
 *  less. */
export function noteCrateCount(id: string, pack: string, all: CrateCount, doc = boundDoc): void {
  if (!isAlive(doc)) return;
  const was = crateCountOf(id, pack, doc);
  const is = mostCount(was, all);
  const sum = ({ in: into, out, tally = 0 }: CrateCount): number => oreTotal(into) + oreTotal(out) + tally;
  if (sum(is) <= sum(was)) return;
  doc.transact(() => {
    doc.getMap('crates').set(`pack:${id}:${pack}`, { ...is, by: getIdentityPub() });
    tellOfRollsIn(doc, is.in);
    tellOfBooksIn(doc, is.in);
  });
}
/** 🧶 The room is to know what is on all the rolls that are in its crates, 📖 and in the books, and on the one that the player has in
 *  hand, as far as this game does. */
export function tellOfMade(inHand: MadeKind | null = null): void {
  if (!docAlive()) return;
  const all = [...crates().map(({ ore }) => ore), ...(inHand ? [oreOf({ [inHand]: 1 })] : [])];
  const [rolls, books] = [rollsIn(...all), booksIn(...all)];
  boundDoc!.transact(() => {
    tellRollsTo(boundDoc!, rolls);
    forgetRolls(boundDoc!, rolls);
    tellBooksTo(boundDoc!, books);
    forgetBooks(boundDoc!, books);
  });
}

/** All that some players ever put into a crate, and all that they took out, whichever computer
 *  they were at: those whose keys are `who`. */
export function countBy(id: string, who: (key: unknown) => boolean): CrateCount {
  return (recordsHere()?.countsOf(id) ?? []).filter(({ by }) => who(by)).reduce<CrateCount>(moreCount, noCount());
}

/** What each player put into a crate and did not take out again themselves, by their keys. */
export function putBy(id: string): Map<string, Cargo> {
  const keys = (recordsHere()?.countsOf(id) ?? []).map(({ by }) => by).filter((by) => typeof by === 'string');
  return new Map(keys.map((key) => [key, inCrate([countBy(id, (by) => by === key)]).ore]));
}

/** 🗄️ What each of the others had put into a drawer as its owner last heard of it, by their keys
 *  (drawersHere.ts)… */
export function heardOf(id: string): Readonly<Record<string, Cargo>> {
  const noted = docAlive() ? boundDoc!.getMap('crates').get(`heard:${id}`) : undefined;
  return Object.fromEntries(Object.entries(noted ?? {}).flatMap(([key, value]) => {
    const ore = asOreCount(value, Number.MAX_SAFE_INTEGER);
    return ore ? [[key, ore]] : [];
  }));
}
/** …and that they heard of this. (Not on the label: whoever frees the drawer in the same moment
 *  writes that.) */
export function noteHeard(id: string, all: ReadonlyMap<string, Cargo>): void {
  if (docAlive()) boundDoc!.getMap('crates').set(`heard:${id}`, Object.fromEntries(all));
}

/** 🧰 Write down who may take out whatever is in a trunk, 📚 or on a bookshelf. */
export function noteLets(id: string, opens: CrateLabel['opens']): void {
  if (docAlive()) boundDoc!.getMap('crates').set(`lets:${id}`, opens);
}

/** 🧰 What the room has down of the tools and outfits in this trunk; undefined for nothing… */
export const thingsNoted = (piece: string): unknown => (docAlive() ? boundDoc!.getMap('crates').get(`things:${piece}`) : undefined);
/** …and write that down. */
export function noteThings(piece: string, things: ReadonlyArray<string | null>): void {
  if (docAlive()) boundDoc!.getMap('crates').set(`things:${piece}`, things);
}

/** 🔧 In which trunk here a crate lies, with a tool in it that a player made, or null. Its label says that, and it has no place of
 *  its own on the floor. If that trunk was put away, so was what lies in it. */
export function trunkWith({ id, label, ore, stands }: Crate): string | null {
  const box = !stands && isCrate(id) && label.berth && docAlive() ? boxOf({ label, ore }) : null;
  if (!label.berth || !isMadeTool(box?.kind) || box?.broken) return null;
  const trunk = bunkOf(label.berth);
  return placedFurnitureIn(boundDoc!, trunk)?.kind === 'storage-trunk' ? trunk : null;
}

/** 👩‍🚀 What hangs on this SUIT STAND, part by part, each still in its box as far as the records go: a crate that stands nowhere, and says on which
 *  stand it is. Of two that were hung in the same place by players who were out of touch it is the older one. */
export function partsOn(stand: string): ReadonlyMap<SuitPart, Crate> {
  const all = new Map<SuitPart, Crate>();
  if (!docAlive() || placedFurnitureIn(boundDoc!, stand)?.kind !== 'suit-stand') return all;
  for (const crate of crates()) {
    const { id, label: { berth }, stands } = crate;
    if (stands || !berth || !isCrate(id) || bunkOf(berth) !== stand) continue;
    const box = boxOf(crate);
    const part = box?.broken ? null : partIn(box);
    if (part && !all.has(part) && berth === berthOf(stand, SUIT_PARTS.indexOf(part))) all.set(part, crate);
  }
  return all;
}
/** The stand that a crate hangs on, or null. */
export function standWith({ id, label: { berth }, stands }: Crate): string | null {
  const stand = !stands && berth ? bunkOf(berth) : null;
  return stand !== null && [...partsOn(stand).values()].some((one) => one.id === id) ? stand : null;
}

/** 📮 What somebody did with a crate that was sent somewhere (freight.ts): they took it along from
 *  here, or set it down there. */
export type Freighted = 'took' | 'there';

/** What the room has down of one on the way that its label has it on. (Whoever sends it once more,
 *  or has another crate that is called the same, starts anew.) Each is a record of its own, as
 *  players who are out of touch may write them at the same time. */
function freightNote(what: Freighted | 'told', { id, label: { to } }: Pick<Crate, 'id' | 'label'>): { who?: unknown; last?: unknown } | null {
  const note = ((docAlive() && boundDoc!.getMap('crates').get(`${what}:${id}`)) || {}) as { who?: unknown; last?: unknown; at?: unknown };
  return to && note.at === to.at ? note : null;
}

/** 📮 Who did that with it, as far as the room knows, or null… */
export const whoFreighted = (what: Freighted, crate: Pick<Crate, 'id' | 'label'>): Named | null => asNamed(freightNote(what, crate)?.who);
/** …write that down, or that nobody did… */
export function noteFreighted(what: Freighted, { id, label: { to } }: Pick<Crate, 'id' | 'label'>, who: Named | null): void {
  if (!docAlive()) return;
  if (who && to) boundDoc!.getMap('crates').set(`${what}:${id}`, { who, at: to.at });
  else boundDoc!.getMap('crates').delete(`${what}:${id}`);
}
/** …and that this player took it along, if anybody sends it somewhere, but for its owner. (By what
 *  it says on it at this very moment: movesDoc.ts may have written that just now.) */
export function takeAlong(id: string): void {
  const label = docAlive() ? asCrateLabel(boundDoc!.getMap('crates').get(`crate:${id}`)) : null;
  if (!label || !goesTo(label)) return;
  const who: Named = { key: getIdentityPub(), name: getPlayerName() };
  noteFreighted('took', { id, label }, who.key === label.by.key ? null : who);
}

/** …and that it is here again, whatever it was called here before: nobody has it with them any more.
 *  (Whatever became of it in here after that, it would be on its way for good otherwise.) */
export function noteBack(label: CrateLabel, doc = boundDoc!): void {
  const [map, way] = [doc.getMap('crates'), wayOf(label)];
  for (const id of way ? [...map.keys()].flatMap((key) => TOOK.exec(key)?.[1] ?? []) : []) {
    const was = asCrateLabel(map.get(`crate:${id}`));
    if (was && wayOf(was) === way) for (const what of ['took', 'there', 'told']) map.delete(`${what}:${id}`);
  }
}

/** 📮 What its owner heard of that last, and the key of who did it; or null for nothing… */
export function toldFreight(crate: Pick<Crate, 'id' | 'label'>): { last: Freighted; who: string } | null {
  const { last, who } = freightNote('told', crate) ?? {};
  return (last === 'took' || last === 'there') && typeof who === 'string' ? { last, who } : null;
}
/** …and write that down. */
export function noteToldFreight({ id, label: { to } }: Pick<Crate, 'id' | 'label'>, last: Freighted, { key: who }: Named): void {
  if (docAlive() && to) boundDoc!.getMap('crates').set(`told:${id}`, { last, who, at: to.at });
}
/** 📮 Somebody took it along from here, and its owner has not heard yet that it got there. */
export const isOnItsWay = (crate: Crate): boolean => !crate.stands && whoFreighted('took', crate) !== null && toldFreight(crate)?.last !== 'there';

/** Write what it says on a crate, and where it stands if `item` says so, both at once. */
export function writeCrate(id: string, label: CrateLabel, item?: FurnitureItem): void {
  if (!docAlive()) return;
  boundDoc!.transact(() => {
    boundDoc!.getMap('crates').set(`crate:${id}`, label);
    if (item) writeFurnitureItem(item);
  });
}

/** 🚕 …or only what it says on one in the room of this doc, where it stands nowhere. */
export function writeLabel(id: string, label: CrateLabel, doc = boundDoc): void {
  if (isAlive(doc)) doc.getMap('crates').set(`crate:${id}`, label);
}

/** 🎁 Write down once more where one stands: whoever takes it away in the same moment, as they
 *  see nothing more in it, doesn't then. (A change beats a removal that had not heard of it.) */
export function standOn(id: string): void {
  const at = docAlive() ? placedFurnitureIn(boundDoc!, id) : null;
  if (at) writeFurnitureItem({ id, kind: at.kind, pos: { x: at.x, z: at.z }, rot: at.rot, movable: at.movable });
}
