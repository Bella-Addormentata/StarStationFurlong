/**
 * 📦 `crates` map binding: the crates in this room (crates.ts).
 *
 *   `crate:<id>`       → what it says on it: whose it is, and who may open it
 *   `pack:<id>:<pack>` → all that the player with this pack ever put into it, and all
 *                        that they took out, and who that is
 *   `heard:<id>`       → 🗄️ what each of the others had put into a drawer when its owner last
 *                        heard of it
 *   `left:<berth>:<n>` → 🗄️ the `n`th turn at the drawer there is over: whoever had it left it,
 *                        or it was freed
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
 * and whoever claims it next has it in another.
 *
 * A pack has its own count too, and this one follows it (cratesHere.ts), so no two games
 * write to the same entry, and what one of a player's tabs wrote over the other's comes back.
 *
 * Rebinds per join from main.ts, like furnitureDoc.
 */

import * as Y from 'yjs';
import type { Cargo } from './cargo';
import {
  DRAWERS, MAX_CRATES, MOST_CRATED, asCrateCount, asCrateLabel, berthOf, bunkOf, inCrate, isCrate, isDrawer, isSack, mostCount, noCount,
} from './crates';
import type { Crate, CrateCount, CrateLabel } from './crates';
import type { FurnitureItem, FurnitureKind } from './furniture';
import { placedFurnitureIn, writeFurnitureItem } from './furnitureDoc';
import { getIdentityPub } from './keypair';
import { asOreCount, moreOre, noOre, oreTotal } from './ore';

/** (Nothing but a crate, 🎁 a sack or 🗄️ a drawer has an id like theirs: whoever puts one out
 *  again writes over whatever has that id.) */
const LABEL = /^crate:((?:crate|sack|drawer)-\w{1,16})$/;
const COUNT = /^pack:((?:crate|sack|drawer)-\w{1,16}):\w{1,16}$/;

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
  // 🗄️ Whose each drawer is: whoever claimed it first, in the turn that is on.
  const claimed = new Map<string, string>();
  for (const [id, { berth, turn }] of labels) if (isDrawer(id) && berth && !claimed.has(berth) && turn === turnAt(berth, doc)) claimed.set(berth, id);
  const stands = (id: string, { berth = '' }: CrateLabel): boolean => (isDrawer(id)
    ? claimed.get(berth) === id && hasBerth(berth, doc)
    : placedFurnitureIn(doc, id)?.kind === crateKind(id));
  const all = labels.map(([id, label]) => ({
    // (Nobody but whose it is ever opens a drawer.)
    id, label: isDrawer(id) ? { ...label, opens: [] } : label, ...inCrate(countsOf(id)), stands: stands(id, label),
  }));
  return { crates: all, countsOf };
}

/** What stands there for it: a crate, or 🎁 a sack. */
export const crateKind = (id: string): FurnitureKind => (isSack(id) ? 'gift-sack' : 'cargo-crate');

export const crateOf = (id: string): Crate | undefined => crates().find((crate) => crate.id === id);

/** Do as many crates stand here as there can be in one room? (🎁 There is no end to the sacks:
 *  one player has no more than one for another. 🗄️ Nor to the drawers, but for the beds.) */
export const isFullOfCrates = (): boolean => crates().filter(({ id, stands }) => stands && isCrate(id)).length >= MAX_CRATES;

/** 🗄️ Is there such a drawer? (Somebody may have taken its bunk bed away.) */
export const hasBerth = (berth: string, doc = boundDoc): boolean => doc !== null && placedFurnitureIn(doc, bunkOf(berth))?.kind === 'bunk-bed';

/** 🗄️ Which turn is on at that drawer: the first that nobody has ended. Whoever claims it now
 *  has it in this one… */
export function turnAt(berth: string, doc = boundDoc): number {
  let turn = 1;
  while (doc?.getMap('crates').has(`left:${berth}:${turn}`)) turn++;
  return turn;
}
/** …which is over as they leave it: for whoever claimed it in the same one, too, and was late,
 *  though nobody here may have heard of that yet. (All write the same there, so it can't be
 *  undone by whoever ends another in the same moment.) */
export function noteLeft({ berth, turn }: CrateLabel): void {
  if (docAlive()) boundDoc!.getMap('crates').set(`left:${berth}:${turn}`, true);
}

/** Whose a drawer under a bunk bed is, with what is in it; undefined: nobody has it. */
export const drawerAt = (berth: string): Crate | undefined => crates().find(({ id, label, stands }) => isDrawer(id) && stands && label.berth === berth);

/** The same for both of a bunk bed… */
export const drawersOf = (bunk: string): Array<Crate | undefined> => DRAWERS.map((no) => drawerAt(berthOf(bunk, no)));

/** …and those of them with something in it. */
export const fullDrawersOf = (bunk: string): Crate[] => drawersOf(bunk).filter((drawer) => drawer !== undefined).filter(({ ore }) => oreTotal(ore) > 0);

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
