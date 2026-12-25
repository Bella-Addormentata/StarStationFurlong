/**
 * 📦 `crates` map binding: the crates in this room (crates.ts).
 *
 *   `crate:<id>`       → what it says on it: whose it is, and who may open it
 *   `pack:<id>:<pack>` → all that the player with this pack ever put into it, and all
 *                        that they took out, and who that is
 *
 * Where a crate stands is in the `furniture` map, under the same id, as for any other
 * piece (furnitureDoc.ts). One that has no place there was put away: by the room's owner,
 * or as a whole new set of furniture came in. What is in it stays in it, and it can be put
 * out again. So neither entry is ever taken out of here: a game that lost touch may
 * still put something into a crate that everybody else saw put away.
 *
 * A pack has its own count too, and this one follows it (cratesHere.ts), so no two games
 * write to the same entry, and what one of a player's tabs wrote over the other's comes back.
 *
 * Rebinds per join from main.ts, like furnitureDoc.
 */

import * as Y from 'yjs';
import type { Cargo } from './cargo';
import { MAX_CRATES, MOST_CRATED, asCrateCount, asCrateLabel, inCrate, isSack, mostCount, noCount } from './crates';
import type { Crate, CrateCount, CrateLabel } from './crates';
import type { FurnitureItem, FurnitureKind } from './furniture';
import { placedFurnitureIn, writeFurnitureItem } from './furnitureDoc';
import { getIdentityPub } from './keypair';
import { moreOre, noOre, oreTotal } from './ore';

/** (Nothing but a crate, or 🎁 a sack, has an id like theirs: whoever puts one out again
 *  writes over whatever has that id.) */
const LABEL = /^crate:((?:crate|sack)-\w{1,16})$/;
const COUNT = /^pack:((?:crate|sack)-\w{1,16}):\w{1,16}$/;

/** What the records of a room say: all its crates, the oldest first, and by crate what each
 *  pack put in and took out, with whose pack it is. */
interface Records {
  crates: readonly Crate[];
  countsOf(id: string): ReadonlyArray<CrateCount & { by: unknown }>;
}

let boundDoc: Y.Doc | null = null;
let visit = 0;
/** (Read once, for as long as nothing changes.) */
let seen: Records | null = null;
const listeners = new Set<(mine: boolean) => void>();

const docAlive = (): boolean => boundDoc !== null && (boundDoc as { isDestroyed?: boolean }).isDestroyed !== true;
const recordsHere = (): Records | null => (docAlive() ? (seen ??= recordsIn(boundDoc!)) : null);

export function bindCratesDoc(doc: Y.Doc): void {
  boundDoc = doc;
  visit++;
  const maps = ['crates', 'furniture'].map((of) => doc.getMap(of));
  // Before anybody hears of a change, or who hears of it first would still read the old list.
  doc.on('beforeObserverCalls', ({ changed }: Y.Transaction) => { if (maps.some((map) => (changed as ReadonlyMap<unknown, unknown>).has(map))) seen = null; });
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

/** Told of every change to the crates and to where they stand; `mine`: this game's own. */
export function subscribeCrates(listener: (mine: boolean) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Which room, or visit to one, these are the crates of: another number each time. */
export const cratesVisit = (): number => visit;

/** All crates in this room, the oldest first: the same list for as long as nothing changes. */
export const crates = (): readonly Crate[] => recordsHere()?.crates ?? [];

function recordsIn(doc: Y.Doc): Records {
  const labels: Array<[string, CrateLabel]> = [];
  const counts = new Map<string, Array<CrateCount & { by: unknown }>>();
  const countsOf = (id: string) => counts.get(id) ?? counts.set(id, []).get(id)!;
  for (const [key, value] of doc.getMap('crates').entries()) {
    const labelled = LABEL.exec(key)?.[1];
    const label = labelled ? asCrateLabel(value) : null;
    if (label) labels.push([labelled!, label]);
    const counted = COUNT.exec(key)?.[1];
    const count = counted ? asCrateCount(value) : null;
    if (count) countsOf(counted!).push({ ...count, by: (value as { by?: unknown }).by });
  }
  labels.sort(([a, { at }], [b, { at: other }]) => at - other || (a < b ? -1 : 1));
  const all = labels.map(([id, label]) => ({
    id, label, ...inCrate(countsOf(id)), stands: placedFurnitureIn(doc, id)?.kind === crateKind(id),
  }));
  return { crates: all, countsOf };
}

/** What stands there for it: a crate, or 🎁 a sack. */
export const crateKind = (id: string): FurnitureKind => (isSack(id) ? 'gift-sack' : 'cargo-crate');

export const crateOf = (id: string): Crate | undefined => crates().find((crate) => crate.id === id);

/** Do as many crates stand here as there can be in one room? (🎁 There is no end to the sacks:
 *  one player has no more than one for another.) */
export const isFullOfCrates = (): boolean => crates().filter(({ id, stands }) => stands && !isSack(id)).length >= MAX_CRATES;

/** What is in all the crates of this room together, or of the one that is given, those put
 *  away too: they are aboard a ship like the rest. */
export const allInCrates = (doc = boundDoc): Cargo =>
  (doc === boundDoc ? crates() : recordsIn(doc!).crates).reduce<Cargo>((sum, { ore }) => moreOre(sum, ore), noOre());

/** The units of all that. */
export const unitsInCrates = (doc = boundDoc): number => Math.min(MOST_CRATED, oreTotal(allInCrates(doc)));

/** Do this to the room in one go, so that nobody ever hears of half of it. */
export function atOnce(what: () => void): void {
  if (docAlive()) boundDoc!.transact(what);
}

/** What the room has down between one pack and a crate… */
export function crateCountOf(id: string, pack: string): CrateCount {
  return (docAlive() && asCrateCount(boundDoc!.getMap('crates').get(`pack:${id}:${pack}`))) || noCount();
}

/** …and note all there ever was, as this player's pack has it; written where the room has
 *  less. */
export function noteCrateCount(id: string, pack: string, all: CrateCount): void {
  if (!docAlive()) return;
  const was = crateCountOf(id, pack);
  const is = mostCount(was, all);
  if (oreTotal(is.in) + oreTotal(is.out) > oreTotal(was.in) + oreTotal(was.out)) boundDoc!.getMap('crates').set(`pack:${id}:${pack}`, { ...is, by: getIdentityPub() });
}

/** All that some players ever put into a crate, and all that they took out, whichever computer
 *  they were at: those whose keys are `who`. */
export function countBy(id: string, who: (key: unknown) => boolean): CrateCount {
  const theirs = (recordsHere()?.countsOf(id) ?? []).filter(({ by }) => who(by));
  return theirs.reduce<CrateCount>((sum, count) => ({ in: moreOre(sum.in, count.in), out: moreOre(sum.out, count.out) }), noCount());
}

/** Write what it says on a crate, and where it stands if `item` says so, both at once. */
export function writeCrate(id: string, label: CrateLabel, item?: FurnitureItem): void {
  if (!docAlive()) return;
  boundDoc!.transact(() => {
    boundDoc!.getMap('crates').set(`crate:${id}`, label);
    if (item) writeFurnitureItem(item);
  });
}

/** 🎁 Write down once more where one stands: whoever takes it away in the same moment, as they
 *  see nothing more in it, doesn't then. (A change beats a removal that had not heard of it.) */
export function standOn(id: string): void {
  const at = docAlive() ? placedFurnitureIn(boundDoc!, id) : null;
  if (at) writeFurnitureItem({ id, kind: at.kind, pos: { x: at.x, z: at.z }, rot: at.rot, movable: at.movable });
}
