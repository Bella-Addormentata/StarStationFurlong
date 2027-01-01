/**
 * 📦 What a player does with the crates in this room (crates.ts): puts one down, puts ore
 * out of their pack into it and takes it out again, says who else may open it, and takes
 * it away once it is empty. 🧱 And puts building materials of the room's into it, which is
 * for who may edit the room, or takes them out of it for the room, which is for who may open
 * the crate. So a crate that is taken somewhere else in between brings them there.
 *
 * 🛢️ What goes in and out of a gas can is not in here, as none of it is ever in a pack
 * (gasCanHere.ts); but who has one, who may open it, where it stands and where it is sent is
 * the same as for a crate.
 *
 * What moves is written in the player's pack first, the ore and the count at once (orePack.ts
 * moveCrated), and the room's records follow: right after, or on the next visit, should this
 * one be cut off in between (settleCrates). Nothing is done on a copy of the room from before
 * ('coming'). The same goes for 🎁 a sack (sacksHere.ts), 🗄️ a drawer (drawersHere.ts) and
 * 🧰 a trunk (trunksHere.ts). 🏬 Of what goes into a crate in a rack the room may get a share
 * (warehouseHere.ts). 🚀 A player can also make one of theirs a company's: who may open it then, and
 * how much they may take out, is in companyStores.ts.
 *
 * Pinned by cratesHere.test.ts, and with several games by cratesRandom.test.ts.
 */

import { isBook } from './bookKinds';
import { CARGO, asCargo, isGadget, partsIn, unitsOf } from './cargo';
import type { Cargo, CargoKind } from './cargo';
import { isIn, type Company } from './companyBook';
import { companyBook } from './companyBooks';
import { allowanceOf, companysLabel, managesIt, noteInStores, noteTaken } from './companyStores';
import { CRATE_LIMIT, MOST_POSTERS, asNamed, boxOf, inCrate, isCan, isCrate, isDrawer, isLeftBy, isPiece, isPlane, isPile, isPoster, isSack, isShare, isShared, isShelf, isSwap, limitOf, mayOpen, mayTake, moreCount, opened, shareIdOf } from './crates';
import type { Crate, CrateCount, CrateLabel, Named, Place } from './crates';
import { atOnce, countBy, crateCountOf, crateKind, crateOf, crates, cratesVisit, isFullOfCrates, isOnItsWay, noteCrateCount, standWith, trunkWith, writeCrate } from './cratesDoc';
import { roomStateHere } from './croupier';
import { endOf, goesTo, priced, sent } from './freight';
import type { FurnitureItem, Rot } from './furniture';
import { deleteFurnitureItem, furnitureDocSize, readAllFurniture } from './furnitureDoc';
import { getPlayerName } from './identity';
import { getIdentityPub } from './keypair';
import { RUG } from './knit';
import { boxesInMachines } from './knittingDoc';
import { loadsHere } from './loadsDoc';
import { rollsOnBenches } from './sewingDoc';
import { eachKind, noMaterials } from './moduleBuild';
import type { Materials } from './moduleBuild';
import { boxesInWork, buildDoc, buildRoomId, cratedLeft, cratedParts, noteCratedParts, noteFittedParts, noteMade, readRoomBuilds } from './moduleBuildDoc';
import { eachOre, leastOre, lessOre, moreOre, noOre, oreTotal, madeIn } from './ore';
import type { OreCount } from './ore';
import { MOST_PLANES } from './planes';
import { cratedAll, fittedFor, madeFor, moveCrated, noteOver, packRoom, readPack, withPack } from './orePack';
import type { Along } from './orePack';
import { bayWith } from './racksHere';
import { isRoll } from './rollKinds';
import { matOf, twinOf } from './swaps';
import { noteMade as noteSwap } from './swapsDoc';
import { noteTaps, tapsOf } from './tapsDoc';
import { alongIn, alongOut, dueHere, goesAway, mayUse, noteAtRack, noteGiven } from './warehouseHere';
import { cansOf, meltedOf, noteMelted, noteTook, tookOf } from './waterDoc';

/** How much was moved; or why nothing was: the room is still on its way, or the pack can't
 *  be kept. */
export type Moved = number | 'coming' | 'unsaved';

export function me(): Named {
  const is = { key: getIdentityPub(), name: getPlayerName() };
  // (As every game reads it: so the name that is signed is the one that is on the thing.)
  return asNamed(is) ?? is;
}

/** What this player is at a crate for. */
export interface AtCrate {
  /** Units that the ship around it can still carry; no end to them where it is no ship. */
  left(): number;
  /** May they edit the room, and so take of its building materials? */
  editsRoom(): boolean;
  /** What they put in since they came to it: moveCargo keeps it. */
  back: Cargo;
}

/** What there is to put into a crate: the ore in the player's pack, and what the room has of
 *  building materials that no build here will use, for who may edit it. And how many of those
 *  it `takes` out of one. Both are as many as it can still note (moduleBuildDoc.ts
 *  cratedLeft): what is `stuck` would go in, too, but for that. */
export interface AtHand {
  pack: OreCount;
  spare: Materials;
  stuck: Materials;
  takes: Materials;
}

export function atHand({ editsRoom }: Pick<AtCrate, 'editsRoom'>): AtHand {
  const { used, back: takes } = cratedLeft(cratedAll().pack);
  const own = editsRoom() ? readRoomBuilds().spare : noMaterials();
  const spare = eachKind((k) => Math.min(own[k], used[k]));
  return { pack: readPack(), spare, stuck: eachKind((k) => own[k] - spare[k]), takes };
}

/** 🧰 What the player themselves put into it, at whatever time, and did not take out again. */
export const ownIn = (id: string): Cargo => inCrate([countBy(id, (by) => by === getIdentityPub())]).ore;

/** What of it the player may take out: all there is, or what they put in themselves; that is
 *  as much as they did since they came to it, `back`, 🧰 but ever in a trunk and 📚 on a bookshelf, which are the
 *  room's. 🚀 And of a company's as much as its managers let them in a day. */
export const forMe = (crate: Crate, back = noOre()): Cargo => mayTake(crate, getIdentityPub(), isShared(crate.id) ? ownIn(crate.id) : back, allowanceOf(crate).left);

/** How many units of one kind can go into a crate, or out of it. (What makes up for some that
 *  were taken twice take no room in it, nor aboard the ship; and a ship carries its own
 *  building materials already. Those go into nothing but a crate. 🏬 And into one in a rack
 *  nothing goes of whoever may not use that, 🛢️ nothing of a pack into a gas can, 🛠️ and nothing
 *  into the box of a machine, or out of it. 🔌 Motors and control boards stay where they are, until something is made of them,
 *  or they are sold. 🖼️ A poster is hung up and taken down: postersHere.ts.) */
export function movable(crate: Crate, way: 'in' | 'out', kind: CargoKind, at: AtCrate, { pack, spare, takes } = atHand(at)): number {
  if (isCan(crate.id) || isPoster(crate.id) || boxOf(crate) || isGadget(kind)) return 0;
  // 🧶 (Nothing but rolls goes on a pile of those.)
  if (way === 'in' && isPile(crate) && !isRoll(kind)) return 0;
  // 📚 (And nothing but books on a shelf for them.)
  if (way === 'in' && isShelf(crate.id) && !isBook(kind)) return 0;
  const part = partOf(kind);
  if (way === 'out') return Math.min(unitsOf(forMe(crate, at.back), kind), part ? takes[part] : packRoom(pack));
  if (part && !isCrate(crate.id)) return 0;
  if (bayWith(crate.id) && !mayUse(at.editsRoom())) return 0;
  const room = Math.max(0, Math.min(limitOf(crate) - oreTotal(crate.ore), part ? Infinity : at.left()));
  return Math.min(part ? spare[part] : unitsOf(pack, kind), unitsOf(crate.owes, kind) + room);
}

const partOf = (kind: CargoKind): keyof Materials | undefined => CARGO.find((one) => one.kind === kind)?.part;

/** The room's word for what of its materials one pack's player put into crates here and took
 *  out of them, counted as in a crate, 🛢️ and the same for its tanks and gas cans. */
export function knownParts(pack: string): CrateCount {
  const { used, back } = cratedParts(pack);
  const water = (units: number): Cargo => ({ ...noOre(), water: units });
  return [tapsOf(pack), { in: water(tookOf(cansOf(pack))), out: water(meltedOf(cansOf(pack))) }].reduce(moreCount, { in: asCargo(used), out: asCargo(back) });
}

export function noteParts(pack: string, all: CrateCount): void {
  noteCratedParts(pack, { used: partsIn(all.in), back: partsIn(all.out) });
  noteTaps(pack, all);
  noteTook(cansOf(pack), all.in.water ?? 0);
  noteMelted(cansOf(pack), all.out.water ?? 0);
}

/** Do this once it is this tab's turn at the pack, and ask all there is to ask only then: another
 *  tab may have been first. 'coming' where the room is still on its way, or the player has left
 *  it since: who comes back has to go to the crate again. */
export async function inTurn<T>(what: () => T): Promise<T | 'coming'> {
  const here = cratesVisit();
  return withPack(() => {
    if (cratesVisit() !== here || !roomStateHere()) return 'coming';
    settleCrates();
    return what();
  });
}

/** Move them, `most` at most, as many as that comes to when it is this tab's turn. `still`: does
 *  the player want it even then, if it is so many units, 🏬 and so many of those for the room? */
export async function moveCargo(
  id: string, way: 'in' | 'out', kind: CargoKind, most: number, at: AtCrate, still = (_units: number, _due: number): boolean => true,
): Promise<Moved> {
  return inTurn((): Moved => {
    const crate = crateOf(id);
    const units = crate?.stands ? Math.min(movable(crate, way, kind, at), most) : 0;
    if (!crate || units < 1) return 0;
    const cargo: Cargo = { ...noOre(), [kind]: units };
    const bay = bayWith(id);
    const due = bay && way === 'in' ? dueHere(crate, cargo, at.editsRoom()) : null;
    const share = due?.ore ?? noOre();
    if (!still(units, oreTotal(share))) return 0;
    const along = !isCrate(id) ? undefined : way === 'in' ? alongIn(crate, cargo, due) : alongOut(id, cargo);
    const also = (): void => {
      if (bay) noteAtRack(bay, { did: way, crate: id, what: cargo, share: oreTotal(share) });
      noteInStores(crate, way, way === 'in' ? lessOre(cargo, share) : cargo);
      // 📚 (Everybody at a bookshelf can see who took which book along.)
      if (isShelf(id)) noteAtRack({ rack: id, no: 0 }, { did: way, crate: id, what: cargo });
      // 🧶 (Of a pile nothing is left without the last roll.)
      if (way === 'out' && isPile(crate) && oreTotal(crate.ore) === units) deleteFurnitureItem(id);
    };
    if (!writeMove(crate, way, cargo, { parts: !!partOf(kind), along, also })) return 'unsaved';
    if (way === 'out') noteTaken(crate, units - Math.min(units, unitsOf(at.back, kind)));
    at.back = way === 'in' ? moreOre(at.back, lessOre(cargo, share)) : lessOre(at.back, cargo);
    return units;
  });
}

/** Write down what goes into a crate or comes out of it, inside inTurn: in the pack first, 🏬 with
 *  what is counted `along`, and then in the room, all at once with whatever `also` writes there.
 *  `parts`: they are building materials of the room's. False when the pack can't be kept: then
 *  none of it. */
export function writeMove(
  crate: Pick<Crate, 'id' | 'label'>, way: 'in' | 'out', cargo: Cargo, { parts = false, along, also }: { parts?: boolean; along?: Along; also?: () => void } = {},
): boolean {
  const moved = moveCrated(crate, buildRoomId(), way, cargo, (pack) => crateCountOf(crate.id, pack), parts ? knownParts : undefined, along);
  if (!moved) return false;
  atOnce(() => {
    also?.();
    noteCrateCount(crate.id, moved.pack, moved.all);
    noteGiven(moved.pack, moved.gave);
    if (moved.parts) noteParts(moved.pack, moved.parts);
  });
  return true;
}

/** Of all this as much as there is room for, one kind after the other. */
export function thatFits(cargo: Cargo, room: number): OreCount {
  let left = room;
  return eachOre((kind) => {
    const units = Math.min(cargo[kind], left);
    left -= units;
    return units;
  }, madeIn(cargo));
}

/** What came out of a sack, 🗄️ a drawer, 🧰 a trunk or 🏬 the room's share, and what is still in
 *  there. */
export interface OutOf {
  took: Cargo;
  rest: Cargo;
}

/** Take out all that is for the player and fits into the pack, if they `may`, with whatever
 *  `also` writes in the room then. No more than `only`, if that is given. */
export async function takeAll(
  id: string, may: (crate: Crate) => boolean, also: (rest: Cargo) => void = () => {}, only?: OreCount,
): Promise<OutOf | 'coming' | 'unsaved'> {
  return inTurn(() => {
    const crate = crateOf(id);
    if (!crate || !may(crate)) return { took: noOre(), rest: noOre() };
    const all = isShare(id) ? crate.ore : forMe(crate);
    const took = thatFits(only ? leastOre(all, only) : all, packRoom());
    const rest = lessOre(crate.ore, took);
    return writeMove(crate, 'out', took, { also: () => also(rest) }) ? { took, rest } : 'unsaved';
  });
}

/** 🏬 Take out what the room got as its share, as much as fits into the pack. That is for who may
 *  edit it. */
export const takeShare = (editsRoom: () => boolean): Promise<OutOf | 'coming' | 'unsaved'> => takeAll(shareIdOf(buildRoomId()), editsRoom);

/** 🏭 What was made for this room of the ore in the player's pack is in the room's stock:
 *  right after a press at the workshop (workshopSession.ts), and with what is in crates. Never
 *  on a copy of the room from before. */
export function settleMade(): void {
  const made = madeFor(buildRoomId());
  if (made && roomStateHere()) noteMade(made.pack, made.all);
}

/** The room's records have all that this player ever put into the crates here and took out:
 *  looked at once a second (main.ts tendBuilds), and before anything more goes in or is made,
 *  as another tab of theirs may have filled up the ship by then. One that the room never
 *  heard of, as this player's game was cut off, or that it lost, is written down again as
 *  put away, with what they put in it and took out. (🗄️ A drawer is where it was, unless
 *  somebody has claimed that one since. 🤝 And a mat has both of its sides again, though their
 *  pack may know of one alone.) */
export function settleCrates(now = Date.now()): void {
  if (!roomStateHere()) return;
  settleMade();
  const [{ pack, crates: mine, parts }, room] = [cratedAll(), buildRoomId()];
  const here = new Set(crates().map(({ id }) => id));
  atOnce(() => {
    for (const [id, { room: of, label, made: swapped, ...all }] of mine) {
      const lost = !here.has(id) && room !== '' && of === room && (isShare(id) || isSwap(id) || oreTotal(lessOre(all.in, all.out)) + oreTotal(lessOre(all.out, all.in)) > 0);
      if (lost) writeCrate(id, isDrawer(id) ? { ...label, at: now } : label);
      if (!lost && !here.has(id)) continue;
      noteCrateCount(id, pack, all);
      const twin = isSwap(id) ? twinOf(id, label) : null;
      if (twin && !here.has(twin.id)) writeCrate(twin.id, twin.label);
      for (const [by, round] of Object.entries(swapped ?? {})) noteSwap(matOf(id), by, round);
    }
    const own = parts.get(room);
    if (own) noteParts(pack, own);
    // 🧑‍🚀 What they fitted by hand to modules that are built here, maybe from outside another one, as this one was out of reach.
    const fits = room === '' ? null : fittedFor(room);
    if (fits) noteFittedParts(buildDoc(), pack, fits.fits, null, now);
  });
}

/** Where a crate could stand: near the player (spawnSpot.ts), 🏬 or in the bay of a rack
 *  (racksHere.ts). Null for nowhere. */
export type FindSpot = (item: FurnitureItem) => { x: number; z: number; rot?: Rot; bay?: string } | null;

/** Why a crate is not put out: the room is still on its way, nobody has come to furnish it
 *  yet, it has as many as it can take, or there is no floor left for one. */
export type NotOut = 'coming' | 'bare' | 'many' | 'no floor';

/** Put a crate down, 🛢️ or a gas can: an empty one of the player's own that was put away, or a new
 *  one. Its id. (📮 One that somebody took along is not to be forgotten before they hear of it.) */
export const newCrate = (find: FindSpot, now = Date.now(), of: 'crate' | 'can' = 'crate'): { id: string } | NotOut =>
  putOut(freeCrate(of), { by: me(), at: now, opens: [] }, find);

/** …✈️ or the id for a paper plane: what is in a room's records stays there for good, so an empty one is used again. */
export function freeCrate(of: 'crate' | 'can' | 'sack-plane_' = 'crate'): string {
  const isOne = of === 'can' ? isCan : of === 'crate' ? isCrate : isPlane;
  const again = crates().find((crate) => isOne(crate.id) && !crate.stands && isMine(crate) && oreTotal(crate.ore) + oreTotal(crate.owes) === 0 && !isOnItsWay(crate));
  return again?.id ?? newName(of);
}
export const newName = (of: 'crate' | 'can' | 'fax' | 'sack-plane_' | 'poster' | 'poster-wide_' | 'poster-book_' = 'crate'): string => `${of}${of.endsWith('_') ? '' : '-'}${Math.random().toString(36).slice(2, 12)}`;

/** 🧬 All that is in the pack stays here, inside inTurn: in a crate that only the player can open,
 *  one that they left here before if there is room in it, or else a new one. Where there is no
 *  floor for that, or with no `find`, it is one that was put away. Null for an empty pack. */
export function leavePack(find: FindSpot | null, now = Date.now()): { id: string; ore: OreCount } | 'unsaved' | null {
  const ore = readPack();
  const units = oreTotal(ore);
  if (units === 0) return null;
  const hasRoom = ({ ore: has, owes, label }: Crate): boolean => oreTotal(has) + units <= CRATE_LIMIT && oreTotal(owes) === 0 && label.opens.length === 0;
  const again = crates().find((crate) => mayTakeBack(crate) && hasRoom(crate));
  const id = again?.id ?? freeCrate();
  const label: CrateLabel = again?.label ?? { by: me(), at: now, opens: [], left: true };
  if (!writeMove({ id, label }, 'in', ore)) return 'unsaved';
  if (!again && (!find || typeof putOut(id, label, find) === 'string')) writeCrate(id, label);
  return { id, ore };
}

/** Is it something that the player left here as they beamed out? */
export const mayTakeBack = (crate: Crate): boolean => isLeftBy(crate, getIdentityPub());

/** …which they take back into their pack from wherever they are here, as much as fits, or `only`
 *  so much of it. The crate goes with it once there is nothing more in it. */
export async function takeBack(id: string, only?: OreCount): Promise<OutOf | 'coming' | 'unsaved'> {
  const out = await takeAll(id, mayTakeBack, undefined, only);
  if (typeof out !== 'string' && oreTotal(out.took) > 0) takeAway(id, false);
  return out;
}

/** Put a crate out again that was put away with something in it. */
export function putOutAgain(id: string, find: FindSpot): { id: string } | NotOut {
  const crate = crateOf(id);
  if (!crate) return 'coming';
  // (🔧 A tool that was in a trunk is out of that for good.)
  const { berth: _, ...label } = crate.label;
  return putOut(id, isCrate(id) ? label : crate.label, find);
}

/** Put one down that has this on it. */
export function putOut(id: string, label: CrateLabel, find: FindSpot): { id: string } | NotOut {
  const item = whereToStand(id, find);
  if (typeof item === 'string') return item;
  writeCrate(id, label, item);
  return { id };
}

/** Where a crate, 🛢️ a gas can, 🎁 a sack or 🤝 a mat that is called this would stand, 🖼️ or a poster hang. */
export function whereToStand(id: string, find: FindSpot): FurnitureItem | NotOut {
  if (!roomStateHere()) return 'coming';
  // (It would never get any furniture of its own, with a crate in it.)
  if (furnitureDocSize() === 0) return 'bare';
  const item: FurnitureItem = { id, kind: crateKind(id), pos: { x: 0, z: 0 }, rot: 0, movable: true };
  const spot = find(item);
  if ((isCrate(id) || isCan(id)) && spot?.bay === undefined && isFullOfCrates()) return 'many';
  if (isPoster(id) && crates().filter((one) => one.stands && isPoster(one.id)).length >= MOST_POSTERS) return 'many';
  if (isPlane(id) && crates().filter((one) => one.stands && isPlane(one.id) && one.id !== id).length >= MOST_PLANES) return 'many';
  return spot ? { ...item, pos: { x: spot.x, z: spot.z }, rot: spot.rot ?? 0, ...(spot.bay !== undefined && { bay: spot.bay }) } : 'no floor';
}

/** Is it this player's to say who opens it? */
export const isMine = ({ label }: Crate): boolean => label.by.key === getIdentityPub();

/** Who else may open the player's own crate: nobody, everybody, or one more player, or one
 *  fewer (crates.ts opened). */
export function letOpen(id: string, who: 'nobody' | 'all' | Named): void {
  const crate = crateOf(id);
  if (crate && isMine(crate) && roomStateHere()) writeCrate(id, { ...crate.label, opens: opened(crate.label.opens, who) });
}

/** 🚀 The player makes their own crate the company's, with all that is in it. They can't take that back.
 *  False where it isn't theirs to give, or not to that one. */
export async function giveToCompany(id: string, co: string, now = Date.now()): Promise<boolean | 'coming' | 'unsaved'> {
  return inTurn(() => {
    const [crate, company] = [crateOf(id), companyBook(co)];
    if (!crate || !canGive(crate) || !company || !isIn(company, getIdentityPub())) return false;
    return makeOver(crate, company, now) ? true : 'unsaved';
  });
}
const canGive = (crate: Crate): boolean => crate.stands && isCrate(crate.id) && isMine(crate) && !boxOf(crate);
/** False when the pack can't be kept. */
function makeOver(crate: Crate, company: Company, now: number): boolean {
  callOff(crate);
  const [{ id }, label] = [crate, companysLabel(company, now, crate.label.tag)];
  // (Their pack is to know it as well, or it would be theirs again should this room lose its records.)
  return writeMove({ id, label }, 'out', noOre(), { also: () => writeCrate(id, label) });
}

/** 🚀 The player's own crates here with nothing but this in them, as few as hold so many units of it; and how many
 *  they hold together, which is fewer where there aren't enough. */
export function cratesToPay(good: string, units: number): { crates: Crate[]; units: number } {
  const all = crates().filter((crate) => canGive(crate) && oreTotal(crate.ore) > 0 && oreTotal(crate.ore) === unitsOf(crate.ore, good as CargoKind))
    .sort((a, b) => oreTotal(b.ore) - oreTotal(a.ore));
  const [paying, holds]: [Crate[], () => number] = [[], () => paying.reduce((sum, { ore }) => sum + oreTotal(ore), 0)];
  while (holds() < units && all.length) paying.push(all.shift()!);
  // The last one can be the smallest that is enough.
  const last = paying.pop();
  if (last) paying.push(all.reverse().find(({ ore }) => holds() + oreTotal(ore) >= units) ?? last);
  return { crates: paying, units: holds() };
}

/** 🚀 They pay a company with those, for something that they get at once: `get` says whether they did. Why it
 *  didn't come to that, or null. */
export async function payCompany(co: string, good: string, units: number, get: () => boolean, now = Date.now()): Promise<string | null> {
  const done = await inTurn((): string | null => {
    const [company, pay] = [companyBook(co), cratesToPay(good, units)];
    if (!company || pay.units < units) return 'There is not enough in your crates here.';
    let why: string | null = null;
    atOnce(() => {
      if (!get()) why = 'It is not yours to take any more.';
      else if (!pay.crates.every((crate) => makeOver(crate, company, now))) why = 'This browser keeps nothing any more, so not all of it was paid.';
    });
    return why;
  });
  return done === 'coming' ? 'Not everything in this room has loaded yet. Try again in a moment.' : done;
}

/** 📮 Send the player's own crate there, for anybody who goes there to take it along, or, with
 *  null, no longer (freight.ts). */
export function sendTo(id: string, place: Place | null, now = Date.now()): void {
  const crate = crateOf(id);
  if (!crate?.stands || !isMine(crate) || !roomStateHere() || goesTo(crate.label)?.room === place?.room) return;
  callOff(crate);
  writeCrate(id, sent(crate.label, place, now));
}

/** 📮 That is over which it was sent on, as whose it is wants something else with it, there or on the
 *  way. (They would read for good where somebody took it along from before that it is on its way,
 *  otherwise.) */
function callOff({ label }: Crate): void {
  if (label.to) void withPack(() => noteOver([endOf(label, label.came ?? me())]));
}

/** 📮 And let whoever takes it there have so much of what is in it. */
export function payFor(id: string, pays: OreCount): void {
  const crate = crateOf(id);
  if (crate?.stands && isMine(crate) && roomStateHere() && goesTo(crate.label) && !boxOf(crate)) writeCrate(id, priced(crate.label, pays));
}

/** May the player take the crate itself away? An empty one: whose it is, 🚀 or who manages the company
 *  that it is of, and who may edit the room. */
export const mayTakeAway = (crate: Crate, editsRoom: boolean): boolean => crate.stands && oreTotal(crate.ore) === 0 && (isMine(crate) || managesIt(crate) || editsRoom);

export function takeAway(id: string, editsRoom: boolean): void {
  const crate = crateOf(id);
  if (!crate || !roomStateHere() || !mayTakeAway(crate, editsRoom)) return;
  if (isMine(crate)) callOff(crate);
  goesAway(id);
  deleteFurnitureItem(id);
}

/** 🧶 Is it a roll of fabric that lies here as a rug? Then it is a part of the room, and is rolled up by who may edit that. */
export const isRug = (id: string): boolean => readAllFurniture().get(id)?.kind === RUG;

/** May the player put out a crate that was put away with something in it, or owing it? Who
 *  may open it, and who may edit the room. (🎁 A sack that only owes something comes out by
 *  itself, as more is given in it. 🗄️ A drawer is claimed anew: drawersHere.ts. 🛠️ And a box that
 *  something is being made in is at the bench, 🔧 a tool in the trunk, 👩‍🚀 a part of a space suit on its stand, 🧺 and what was put into a machine in there.) */
export const mayPutOut = (crate: Crate, editsRoom: boolean): boolean =>
  !crate.stands && isPiece(crate.id) && oreTotal(crate.ore) + (isSack(crate.id) ? 0 : oreTotal(crate.owes)) > 0 && (mayOpen(crate.label, getIdentityPub()) || managesIt(crate) || editsRoom)
  && !boxesInWork().has(crate.id) && !boxesInMachines().has(crate.id) && !loadsHere().has(crate.id) && !rollsOnBenches().has(crate.id) && trunkWith(crate) === null && standWith(crate) === null && (editsRoom || !isRug(crate.id));

/** The crates here that the player was told of, 🎁 and the sacks with how much was ever put in
 *  them by then, on which visit. */
let told = { visit: -1, of: new Map<string, number>() };

/** Those that stand here with something in them and the player's name on them, beside
 *  their own, 📮 or their own that somebody brought here: each crate once a visit, 🎁 and a sack
 *  whenever more was put in for them. */
export function leftForMe(): Crate[] {
  if (!roomStateHere()) return [];
  if (told.visit !== cratesVisit()) told = { visit: cratesVisit(), of: new Map() };
  const key = getIdentityPub();
  const isForThem = (crate: Crate): boolean => (isMine(crate) ? crate.label.came !== undefined : crate.label.opens !== 'all' && mayOpen(crate.label, key));
  const theirs = crates().filter((crate) => crate.stands && isPiece(crate.id) && oreTotal(crate.ore) > 0 && isForThem(crate) && crate.label.came?.key !== key);
  // (However much of it they took out in between.)
  const put = (id: string): number => (isSack(id) ? oreTotal(countBy(id, (by) => by !== key).in) : 1);
  const fresh = theirs.filter(({ id }) => put(id) > (told.of.get(id) ?? 0));
  for (const { id } of fresh) told.of.set(id, put(id));
  return fresh;
}
