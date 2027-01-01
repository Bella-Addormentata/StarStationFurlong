/**
 * ✋ What a player does with their arms in this room (arms.ts): picks a small piece up, and
 * sets it down again, here or in another. 🛒 With a pallet jack in hand it is a big one, or a
 * full crate, that is lifted and set down.
 *
 * Either is written in the pack first (orePack.ts movePiece), and the room's records follow:
 * right after, or on the next visit, should this one be cut off in between (settleMoves).
 * Until the room has it for good the pack can't forget it (confirmMoves). Nothing is done on
 * a copy of the room from before ('coming').
 *
 * Pinned by armsHere.test.ts, and with several games by armsRandom.test.ts.
 */

import { isBench } from './benchRecipes';
import { ARMS_UNITS, JACK, cargo, isLight, isLiftable, isOwned } from './arms';
import type { Carried, Move } from './arms';
import { managesIt, noteInStores } from './companyStores';
import { hasArms } from './armsTab';
import { mayOpen } from './crates';
import type { Crate, Place } from './crates';
import { crateCountOf, crateOf, fullDrawersOf, isFullOfCrates, noteCrateCount, partsOn } from './cratesDoc';
import { me, settleCrates } from './cratesHere';
import type { FindSpot } from './cratesHere';
import { roomStateHere } from './croupier';
import { broughtBy, goesTo, isBrought, lifted, mayCarry, paysTo } from './freight';
import type { FurnitureKind } from './furniture';
import { furnitureDocSize, readAllFurniture } from './furnitureDoc';
import type { FurnitureRecord } from './furnitureDoc';
import { loadWithFare } from './gasCan';
import { getIdentityPub } from './keypair';
import { RUG } from './knit';
import { isLoaded } from './loadsHere';
import { knittingAt } from './knittingDoc';
import { metalJobAt } from './machiningDoc';
import { spinAt } from './spinningDoc';
import { cuttingAt, sewingAt } from './sewingDoc';
import { buildRoomId, makeBuilds } from './moduleBuildDoc';
import { doMoves, isDone, lastMove, moveOfOthers, writersOf } from './movesDoc';
import { lessOre, noOre, oreTotal } from './ore';
import type { OreCount } from './ore';
import { forgetMoves, holdJack, inArms, movePiece, movesMade, withPack } from './orePack';
import type { KnownOfPiece } from './orePack';
import { payAlong } from './payHere';
import { ON_WALLS } from './postersHere';
import { asBay, rackFor } from './racks';
import { bayWith, inRack } from './racksHere';
import { oreIn, quoteOf } from './warehouse';
import { alongIn, alongOut, dueHere, mayUse, noteAtRack, noteGiven, shareFor, unsettled } from './warehouseHere';
import type { Due } from './warehouseHere';

/** What the game knows of this room beside its records. */
export interface Around {
  /** May the player edit it? */
  editsRoom(): boolean;
  /** Does anybody sit on this piece? */
  inUse(id: string): boolean;
  /** Can this one not go: does the route of the ship that it is aboard need it ('route'), or
   *  does it hang on the outside of the hull ('fixed')? */
  kept(id: string): 'route' | 'fixed' | null;
  /** Does that route let no piece of this kind come aboard now? */
  barred(kind: FurnitureKind): boolean;
  /** Units that the ship around it can still carry; no end to them where it is no ship. */
  left(): number;
  /** 📮 Is it in this station, `isNow`: whatever it was a moment ago (freightHere.ts)? */
  isAt(place: Place, isNow?: boolean): boolean;
}

/** What of that matters for picking something up. */
type Lifting = Omit<Around, 'left' | 'isAt'>;

/** Why a piece stays where it is: the room is still on its way, nobody has furnished it yet,
 *  another tab has the player's arms, or those are full, or their jack is loaded, or it is a
 *  second one, somebody else has it by now, it is nothing that anybody moves, or too big for
 *  one's arms, or a crate that is too heavy for those, or not theirs to open, the room is not
 *  theirs to change, there is something in a drawer under it, or in the rack that it is, 🛠️ or
 *  something is being made at it (benchHere.ts), 🧵 or is in it (loadsHere.ts), something has to stay in the room, somebody sits on it, the ship's route needs it, or the
 *  pack can't be kept. */
export type Stays = 'coming' | 'bare' | 'elsewhere' | 'full' | 'loaded' | 'second' | 'gone' | 'fixed' | 'big' | 'heavy' | 'shut' | 'not yours' | 'drawers' | 'crates' | 'making' | 'filled' | 'last' | 'in use' | 'route' | 'unsaved';

/** 🛒 The pallet jack that the player has by the handle, or null. */
export function jackInHand(held = inArms()): Carried | null {
  return held?.kind === JACK ? held : null;
}

/** Why nothing at all can be picked up here just now, or null. */
export function whyNothing(): Stays | null {
  if (!roomStateHere() || buildRoomId() === '') return 'coming';
  // (It would never get any furniture of its own, with something else written in it.)
  if (furnitureDocSize() === 0) return 'bare';
  if (!hasArms()) return 'elsewhere';
  const held = inArms();
  return !held ? null : !jackInHand(held) ? 'full' : held.load ? 'loaded' : null;
}

/** Something has to stay in every room, as each game takes one with nothing in it for one that
 *  nobody has furnished yet: the computer on the wall, that nobody can take away, or else the
 *  same piece for everybody, and no crate, can, sack, paper plane, mat, rug of fabric, poster, banner, guest book or jack, as those are put away, too. (Whoever
 *  takes one of the last two may not have heard yet that somebody took the other.) */
function hasToStay(id: string, all: ReadonlyMap<string, FurnitureRecord>): boolean {
  if ([...all.values()].some(({ kind }) => kind === 'wall-computer')) return false;
  const furniture = [...all].filter(([, { kind }]) => !['cargo-crate', 'gas-can', 'gift-sack', 'paper-plane', 'swap-mat', RUG, JACK, ...ON_WALLS].includes(kind)).map(([other]) => other).sort();
  return furniture.length === 0 || furniture[0] === id;
}

/** Why this piece stays where it is, or null. A crate, 🛢️ or a gas can, is taken by who may open
 *  it, 📮 and by anybody if it is sent somewhere (freight.ts), 🚀 a company's by who manages that
 *  (companyStores.ts), a jack by anybody, and the rest of the furniture by who may edit the room. */
function whyThisStays(id: string, all: ReadonlyMap<string, FurnitureRecord>, { editsRoom, inUse, kept }: Lifting, jack: boolean): Stays | null {
  const piece = all.get(id);
  if (!piece) return 'gone';
  if (piece.kind === JACK) {
    if (jack) return 'second';
  } else if (!piece.movable || !isLiftable(piece.kind)) return 'fixed';
  else if (!jack && !isLight(piece.kind)) return 'big';
  else if (isOwned(piece.kind)) {
    const crate = crateOf(id);
    if (!crate || !(mayCarry(crate.label, getIdentityPub()) || managesIt(crate))) return 'shut';
    if (!jack && oreTotal(crate.ore) > ARMS_UNITS) return 'heavy';
  } else if (!editsRoom()) return 'not yours';
  else if (piece.kind === 'bunk-bed' && fullDrawersOf(id).length > 0) return 'drawers';
  else if (inRack(id).size > 0) return 'crates';
  else if ((isBench(piece.kind) && makeBuilds(id).length > 0) || spinAt(id) || knittingAt(id) || sewingAt(id) || cuttingAt(id) || metalJobAt(id)) return 'making';
  else if (isLoaded(id) || partsOn(id).size > 0) return 'filled';
  if (hasToStay(id, all)) return 'last';
  return inUse(id) ? 'in use' : kept(id);
}

export const whyStays = (id: string, around: Lifting): Stays | null =>
  whyNothing() ?? whyThisStays(id, readAllFurniture(), around, jackInHand() !== null);

/** The pieces that the player can pick up here, or why there are none for them. */
export function toPickUp(around: Lifting): string[] | Stays {
  const why = whyNothing();
  if (why) return why;
  const jack = jackInHand() !== null;
  const all = readAllFurniture();
  const free = [...all.keys()].filter((id) => !whyThisStays(id, all, around, jack));
  return free.length > 0 || around.editsRoom() || ![...all.values()].some(({ kind }) => (jack ? isLiftable : isLight)(kind)) ? free : 'not yours';
}

/** Have the room's records follow a move that the pack has, with whatever `also` writes there. */
function follow(moved: ReturnType<typeof movePiece>, also: () => void): boolean {
  if (!moved) return false;
  const { pack, move, all, gave } = moved;
  doMoves(pack, [move], () => {
    if (all) noteCrateCount(move.id, pack, all);
    noteGiven(pack, gave);
    also();
  });
  return true;
}

/** What the room has down of a piece and a pack. */
const known = (id: string) => (pack: string): KnownOfPiece => ({ last: lastMove(pack), after: moveOfOthers(id, pack), count: crateCountOf(id, pack) });

/** Pick it up. What the player has in their arms then, or why it stays where it is. `still`: do
 *  they want it even now? */
export async function pickUp(id: string, around: Around, still = (): boolean => true): Promise<Carried | Stays> {
  const room = buildRoomId();
  // (All is asked once it is its turn: another tab may have been first, or the player have
  // gone to another room, or off to something else.)
  return withPack((): Carried | Stays => {
    if (buildRoomId() !== room || !still()) return 'gone';
    settleMoves();
    const why = whyStays(id, around);
    if (why) return why;
    const { kind } = readAllFurniture().get(id)!;
    const crate = isOwned(kind) ? crateOf(id)! : null;
    const settled = crate ? oreIn(crate.ore) - unsettled(id) : 0;
    const what: Carried = { kind, id, room, ...(crate && { crate: { label: lifted(crate.label, getIdentityPub()), ore: crate.ore } }), ...(settled > 0 && { settled }) };
    const bay = bayWith(id);
    const also = (): void => {
      if (crate && bay) noteAtRack(bay, { did: 'took', crate: id, what: crate.ore });
      if (crate) noteInStores(crate, 'took', crate.ore);
    };
    return follow(movePiece(what, { room, id }, known(id), crate ? alongOut(id, crate.ore) : undefined), also) ? what : 'unsaved';
  });
}

/** Why it stays in the arms: the room is still on its way, or not furnished yet, the arms are
 *  empty, or another tab has them, the room is not the player's to furnish, the ship's route
 *  lets no such thing aboard, the room has as many crates on its floor as it can take, 🏬 or its
 *  racks are not for the player, or it gets a share there, which isn't theirs to give, or the ship
 *  can't carry what is in this one, there is no floor left, or the pack can't be kept. */
export type NotDown = 'coming' | 'bare' | 'empty' | 'elsewhere' | 'not yours' | 'route' | 'many' | 'racks' | 'share' | 'load' | 'no floor' | 'unsaved';

/** Why it can't be set down in this room, wherever there is floor, 🏬 or in a rack, or, where it
 *  isn't known yet which it will be, for some reason that holds for both; or null if it can. */
export function whyNotDown({ editsRoom, barred, left }: Pick<Around, 'editsRoom' | 'barred' | 'left'>, what = cargo(inArms()), to: 'floor' | 'rack' | 'either' = 'floor'): NotDown | null {
  if (!roomStateHere() || buildRoomId() === '') return 'coming';
  if (furnitureDocSize() === 0) return 'bare';
  if (!what) return 'empty';
  if (!hasArms()) return 'elsewhere';
  if (!what.crate) return !editsRoom() ? 'not yours' : barred(what.kind) ? 'route' : null;
  if (to === 'floor' && isFullOfCrates()) return 'many';
  const no = to === 'rack' && whyNoRack({ id: what.id, label: what.crate.label }, editsRoom());
  if (no) return no;
  // (One that was picked up here was aboard already: the robots may have filled up what it
  // left free, and there has to be a way to get rid of it.)
  return what.room === buildRoomId() || (what.kind === 'gas-can' ? loadWithFare : oreTotal)(what.crate.ore) <= left() ? null : 'load';
}

/** 🏬 Why this crate can't be put in a rack here by the player, or null. */
const whyNoRack = (crate: Pick<Crate, 'id' | 'label'>, editsRoom: boolean): 'racks' | 'share' | null =>
  (!mayUse(editsRoom) ? 'racks' : shareFor(editsRoom) > 0 && !mayOpen(crate.label, getIdentityPub()) && !managesIt(crate) ? 'share' : null);

/** What was set down, what it is called there, 📮 whether it has arrived with that, and what the
 *  player `got` for bringing it, and the `rest` that their pack had no room for. */
export interface Down {
  id: string;
  what: Carried;
  came: boolean;
  got: OreCount;
  rest: OreCount;
}

/** Set it down. What that was; or why it stays in the arms. */
export async function setDown(find: FindSpot, around: Around): Promise<Down | NotDown> {
  const room = buildRoomId();
  return withPack((): Down | NotDown => {
    if (buildRoomId() !== room) return 'coming';
    settleMoves();
    const what = cargo(inArms());
    // (Whether that is in a rack is known once there is a spot.)
    const why = whyNotDown(around, what, 'either');
    if (why || !what) return why ?? 'empty';
    // (📮 From here on it goes by how things are now, also what `find` compares.)
    const to = what.crate && goesTo(what.crate.label);
    if (to) around.isAt(to, true);
    return down(what, find, room, around);
  });
}

/** Where it stood before it is the same piece again, unless something has its name by now. */
const isAgain = ({ room, id }: Carried): boolean => room === buildRoomId() && !readAllFurniture().has(id);

/** 🏬 For how many units in a crate that the player has with them this room has had its share. */
const settledHere = (what: Carried | null): number => (what?.room === buildRoomId() ? what.settled ?? 0 : 0);

/** 📮 What the player gets of what is in it as they set it down here, where it goes; null: this is
 *  not where it goes. */
export function payOf(what: Carried | null, { isAt }: Pick<Around, 'isAt'>): OreCount | null {
  const to = what?.crate && goesTo(what.crate.label);
  return to && isAt(to) ? paysTo(what.crate!, getIdentityPub()) : null;
}

/** 🏬 What the room gets of what is in it then, if they put it in a rack here. */
export const dueOf = (what: Carried | null, around: Pick<Around, 'editsRoom' | 'isAt'>): Due =>
  dueHere(crateOf(what?.id ?? '') ?? { owes: noOre() }, lessOre(what?.crate?.ore ?? noOre(), payOf(what, around) ?? noOre()), around.editsRoom(), settledHere(what));

/** 🏬 And all that they are told of that, with which crate it is and what is in it (warehouse.ts
 *  quoteOf), 📮 and what they get. 🗄️ Of a machine only which it is; '' for anything else: that goes
 *  in none. */
export function quoteFor(what: Carried | null, around: Pick<Around, 'editsRoom' | 'isAt'>): string {
  if (!what || !rackFor(what.kind)) return '';
  if (!what.crate) return what.id;
  return quoteOf([what.id, ...Object.entries(what.crate.ore).flat(), oreTotal(payOf(what, around) ?? noOre())].join('.'), oreTotal(dueOf(what, around).ore), shareFor(around.editsRoom()));
}

/** Write this down where there is floor for it: what is in the player's arms, or on their jack,
 *  or that itself. */
function down(what: Carried, find: FindSpot, room: string, around: Pick<Around, 'editsRoom' | 'isAt'>): Down | 'many' | 'racks' | 'share' | 'no floor' | 'unsaved' {
  const { kind, crate } = what;
  const id = isAgain(what) ? what.id : `${kind === 'cargo-crate' ? 'crate' : kind === 'gas-can' ? 'can' : kind}-${newName()}`;
  const spot = find({ id, kind, pos: { x: 0, z: 0 }, rot: 0, movable: true });
  const bay = crate && asBay(spot?.bay);
  if (crate && !bay && isFullOfCrates()) return 'many';
  if (!spot) return 'no floor';
  const no = crate && bay && whyNoRack({ id: what.id, label: crate.label }, around.editsRoom());
  if (no) return no;
  const pay = payOf(what, around);
  const label = crate && (pay ? broughtBy(crate.label, me(), pay) : crate.label);
  const put: Move['put'] = { kind, x: spot.x, z: spot.z, rot: spot.rot ?? 0, ...(label && { label }), ...(spot.bay !== undefined && { bay: spot.bay }) };
  const due = crate && bay ? dueOf(what, around) : null;
  const paid = pay && oreTotal(pay) > 0 ? payAlong(pay) : null;
  const along = crate && alongIn(crateOf(id) ?? { id, owes: noOre() }, crate.ore, due, settledHere(what));
  const also = (): void => {
    if (crate && bay && due) noteAtRack(bay, { did: 'put', crate: id, what: lessOre(crate.ore, pay ?? noOre()), share: oreTotal(due.ore) });
    if (crate) noteInStores({ id, label: crate.label }, 'put', lessOre(crate.ore, due?.ore ?? noOre()));
  };
  if (!follow(movePiece(null, { room, id, put }, known(id), along && { ...along, gives: [...along.gives ?? [], ...(paid ? [paid.along] : [])] }), also)) return 'unsaved';
  return { id, what, came: !!label && isBrought(label), got: paid?.got ?? noOre(), rest: paid?.rest ?? noOre() };
}

const newName = (): string => Math.random().toString(36).slice(2, 12);

/** 🛒 The pallet jack that stands in this room, or null. */
export const jackHere = (): string | null => [...readAllFurniture()].find(([, { kind }]) => kind === JACK)?.[0] ?? null;

/** 🛒 The player gets a pallet jack, out of nowhere. Null, or why not. */
export async function getJack(): Promise<'elsewhere' | 'full' | 'loaded' | 'unsaved' | null> {
  return withPack(() => {
    const held = inArms();
    if (!hasArms()) return 'elsewhere';
    if (held) return held.load ? 'loaded' : 'full';
    return holdJack({ kind: JACK, id: `${JACK}-${newName()}`, room: buildRoomId() || 'nowhere' }) ? null : 'unsaved';
  });
}

/** 🛒 The player lets go of their pallet jack. It stands in this room from then on, for
 *  everybody; but where there is one already, or no floor for it, or nothing can be written
 *  down, it is put away: there is always another. */
export async function letGo(find: FindSpot): Promise<'stands' | 'away' | 'elsewhere' | 'loaded' | 'unsaved'> {
  const room = buildRoomId();
  return withPack(() => {
    const jack = jackInHand();
    if (!jack) return 'away';
    if (!hasArms()) return 'elsewhere';
    if (jack.load) return 'loaded';
    if (buildRoomId() === room && !whyNothing()) {
      settleMoves();
      if (!jackHere() && typeof down(jack, find, room, { editsRoom: () => false, isAt: () => false }) !== 'string') return 'stands';
    }
    return holdJack(null) ? 'away' : 'unsaved';
  });
}

/** What this player moved in this room, by whether its records have it. That is for the tab
 *  that has their arms. */
function movesHere(done: boolean): { pack: string; moves: Move[] } {
  const { pack, moves } = movesMade();
  const room = buildRoomId();
  return { pack, moves: hasArms() ? moves.filter((move) => move.room === room && isDone(pack, move) === done) : [] };
}

/** Whatever this player picked up and set down in this room is done in its records: looked
 *  at once a second (main.ts tendBuilds), and before they move anything else. */
export function settleMoves(): void {
  if (!roomStateHere()) return;
  const { pack, moves } = movesHere(false);
  doMoves(pack, moves, settleCrates);
  settleCrates();
}

/** Is there nothing that this tab did in the room it is in, and that may not have it for good?
 *  (Of what it did in one that the player has left, nobody hears from this tab any more.) */
export const isSettled = (): boolean => movesMade().moves.every(({ room }) => room !== buildRoomId());

/** Whoever keeps the room is asked that often at most, ms. */
const ASK_MS = 5_000;
let asked = { at: -Infinity, still: false };

/** What this player moved in this room is no more in their pack once the room has it for good.
 *  `kept`: does whoever keeps the room have all that this game wrote in it, and all that it
 *  has of these other clients? (A tab that is closed by now may have done it.) Looked at once
 *  a second, too. */
export async function confirmMoves(kept: (others: readonly number[]) => Promise<boolean>, now = Date.now()): Promise<void> {
  if (!roomStateHere() || asked.still || Math.abs(now - asked.at) < ASK_MS) return;
  const { moves } = movesHere(true);
  if (moves.length === 0) return;
  asked = { at: now, still: true };
  try {
    if (!await kept(writersOf(moves)).catch(() => false)) return;
    // (The answer comes with all that the room has, and that may have undone one of them.)
    await withPack(() => { forgetMoves(movesHere(true).moves.filter(({ n }) => moves.some((move) => move.n === n))); });
  } finally {
    asked.still = false;
  }
}
