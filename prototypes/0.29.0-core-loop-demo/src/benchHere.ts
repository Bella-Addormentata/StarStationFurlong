/**
 * 🛠️ What a player makes at a bench in this room (benchRecipes.ts), and what they unpack here.
 *
 * What it takes is put into its box as they begin: a crate of the player's own that stands nowhere
 * yet (crates.ts). It comes out of the room's building materials, for who may edit the room, or out of
 * their own crates that stand here, which is how anybody works at a bench that is not theirs. From
 * then on it is a job (moduleBuild.ts MakeBuild) that needs nothing but work: the player's own, for as
 * long as they are at the bench, and that of any robot here that is set to Construction. So whatever
 * comes in between, all that went in is in a crate, once.
 *
 * As it is done, by whoever is in the room, the box is put down beside the bench, and says what is in
 * it (boxOf). It goes wherever a crate goes. Unpacked, where the player may edit the room, what it was
 * made of is used up and the machine stands there; taken apart, it is a crate with that in it again.
 *
 * 🔧 A tool goes from its box into the trunk of a room, whoever's that is, and helps everybody there from then on (tools.ts).
 *
 * 🔌 Motors and control boards come out of the player's own crates here, as they are nowhere else, and are in the box of a
 * machine along with the rest. Those that somebody makes at an ELECTRONICS BENCH are in no box: as they are done, they are in the
 * crate instead of what they were made of. Whoever's game sees to that writes the same down, so it is so once.
 *
 * 📈 What a beginner makes may come out broken (skills.ts). Then it stays in its box until somebody repairs
 * it, anywhere: out of the same materials as something is made of.
 *
 * Pinned by benchHere.test.ts.
 */

import type { FurnitureItem, FurnitureKind } from './furniture';
import type { Around } from './armsHere';
import { settleMoves } from './armsHere';
import type { ToRepair } from './benchPanel';
import { allOf, alsoCargo, asksFor, benchSteps, boxedName, hangsOutside, isBench, looseWords, pieceMade, recipeFor, recipesAt, skillFor, sourceFor, sumOf, unitsOfParts, type AtBench, type BenchKind } from './benchRecipes';
import { GADGETS, asCargo, gadgetsIn, isGadget, partsIn, unitsWords, type Cargo } from './cargo';
import { managesIt } from './companyStores';
import { CRATE_LIMIT, berthOf, boxOf, isCrate, madeOf, mayOpen, type Crate, type CrateLabel } from './crates';
import { atOnce, crateCountOf, crateOf, crates, noteCrateCount, partsOn, standWith, trunkWith, writeCrate } from './cratesDoc';
import { atHand, inTurn, isMine, me, newName, sendTo, takeAway, whereToStand, writeMove, type FindSpot, type NotOut } from './cratesHere';
import { roomStateHere } from './croupier';
import { goesTo } from './freight';
import { readRoomDims } from './floorPlanDoc';
import { deleteFurnitureItem, readAllFurniture, writeFurnitureItem } from './furnitureDoc';
import { getIdentityPub } from './keypair';
import { FABRIC, RUG } from './knit';
import { jobIdOf, type MakeBuild, type Materials } from './moduleBuild';
import { buildRoomId, cancelModuleBuild, finishModuleBuild, makeBuilds, readRoomBuilds, repairHere, startMakeBuild, workByHand } from './moduleBuildDoc';
import { doMoves, lastMove, moveOfOthers } from './movesDoc';
import { leastOre, lessOre, moreOre, noOre, oreTotal } from './ore';
import { exchange, unpackBox, type KnownOfPiece, type Leg } from './orePack';
import { bayWith } from './racksHere';
import { ROBOT } from './recipes';
import { countBuilt, isBroken } from './robotDoc';
import { lostOf, piecesIn, repairOf, type Skill } from './skills';
import { begun, learn, skillLevel, skillLine } from './skillsHere';
import { PART_NAMES, SUIT_PARTS, over, partIn, under, type SuitPart } from './suit';
import { wearerOf } from './suitDoc';
import { isMadeTool, timesWith, type MadeTool } from './tools';
import { toolsHere, trunkFor } from './trunksHere';
import { alongOut, noteAtRack, noteGiven } from './warehouseHere';

/** Which bench that is, or null for none, or one that is gone. */
export function benchKindOf(id: string): BenchKind | null {
  const kind = readAllFurniture().get(id)?.kind;
  return isBench(kind) ? kind : null;
}

// ── What there is to make it of ──────────────────────────────────────────────

/** The player's own crates here that something can come out of: that stand here, and are neither on their
 *  way nor boxes. The fullest of building materials last, so that the small rests go first. */
const ownCrates = (): Crate[] => crates()
  .filter((crate) => crate.stands && isCrate(crate.id) && isMine(crate) && !crate.label.co && !goesTo(crate.label) && !boxOf(crate) && !crate.label.pile)
  .sort((a, b) => unitsOfParts(partsIn(a.ore)) - unitsOfParts(partsIn(b.ore)));

/** What a player can work with here. */
export function materialsAt(editsRoom: () => boolean): AtBench {
  const own = ownCrates();
  return { room: editsRoom() ? atHand({ editsRoom }).spare : null, crates: sumOf(own.map(({ ore }) => partsIn(ore))), gadgets: gadgetsIn(own.reduce((sum, { ore }) => moreOre(sum, ore), noOre())) };
}

/** 🏭 Which of the player's own crates here takes what they make of ore at a workshop: the fullest with room in it,
 *  on the floor, as a room may ask for a share of what goes into its racks. Or why there is none. */
export function crateToFill(): Crate | 'none' | 'full' {
  const own = ownCrates().filter(({ id }) => !bayWith(id));
  const free = own.filter(({ ore }) => oreTotal(ore) < CRATE_LIMIT).sort((a, b) => oreTotal(b.ore) - oreTotal(a.ore));
  return free[0] ?? (own.length > 0 ? 'full' : 'none');
}

/** What comes out of which of these crates for that, or null where there is too little. */
export function outOfCrates(from: readonly Crate[], needs: Cargo): Leg[] | null {
  let left = needs;
  const legs = from.flatMap(({ id, label, ore }): Leg[] => {
    const some: Cargo = leastOre(left, ore);
    if (oreTotal(some) === 0) return [];
    left = lessOre(left, some);
    return [{ id, label, way: 'out', what: some, known: (pack) => crateCountOf(id, pack), along: alongOut(id, some) }];
  });
  return oreTotal(left) > 0 ? null : legs;
}

/** That comes out of these crates into this one, and `also` is so then. False when it can't be kept. */
export function moveInto(box: Pick<Crate, 'id' | 'label'>, legs: readonly Leg[], what: Cargo, also: () => void): boolean {
  const done = exchange([...legs, { ...box, way: 'in', what, known: (pack) => crateCountOf(box.id, pack) }], buildRoomId());
  if (!done) return false;
  atOnce(() => {
    tookOut(legs);
    also();
    noteGiven(done.pack, done.all);
  });
  return true;
}
/** So many building materials go into this box: out of the room's, for who may edit that, or out of the player's own crates here. `also` is so
 *  then. Why nothing came of it, or null. */
export function putMaterials(box: Pick<Crate, 'id' | 'label'>, needs: Materials, at: AtBench, also: () => void): 'lacks' | 'unsaved' | null {
  const source = sourceFor({ needs }, at);
  if (source === 'room') return writeMove(box, 'in', asCargo(needs), { parts: true, also }) ? null : 'unsaved';
  const legs = source && outOfCrates(ownCrates(), asCargo(needs));
  return !legs ? 'lacks' : moveInto(box, legs, asCargo(needs), also) ? null : 'unsaved';
}
/** 🏬 The racks that some of these are in hear of it. */
export function tookOut(legs: readonly Leg[]): void {
  for (const { id, what } of legs) {
    const bay = bayWith(id);
    if (bay) noteAtRack(bay, { did: 'out', crate: id, what });
  }
}

// ── Making it ────────────────────────────────────────────────────────────────

/** Why nothing was begun: the room is still on its way, or is none, the bench is gone, or doesn't make
 *  that, the player is making something at it already, there is too little to make it of, 🔧 or no tool for it, the room has
 *  more building records than anybody can read, or the pack can't be kept. */
export type NotMade = 'coming' | 'gone' | 'busy' | 'lacks' | 'no tool' | 'records' | 'unsaved';

/** What the player makes at this bench just now, or null. */
export const ownMake = (bench: string) => makeBuilds(bench).find(({ record }) => record.by.key === getIdentityPub()) ?? null;

/** Begin with one of these at a bench. Null once the work on it is on. */
export async function startMaking(bench: string, makes: string, editsRoom: () => boolean, now = Date.now()): Promise<NotMade | null> {
  return inTurn((): NotMade | null => {
    const [kind, recipe] = [benchKindOf(bench), recipeFor(makes)];
    if (buildRoomId() === '') return 'coming';
    if (!kind || !recipe || !recipesAt(kind).includes(recipe)) return 'gone';
    if (readRoomBuilds(now).partial) return 'records';
    if (ownMake(bench)) return 'busy';
    const source = sourceFor(recipe, materialsAt(editsRoom));
    if (!source) return 'lacks';
    const [tools, asks] = [toolsHere(), asksFor(kind, recipe)];
    if (timesWith(tools, asks) === null) return 'no tool';
    const box = { id: newName(), label: { by: me(), at: now, opens: [] } satisfies CrateLabel };
    const { also } = recipe;
    const begin = (): void => {
      writeCrate(box.id, box.label);
      const { hours, ...comes } = begun({ ...recipe, skill: skillFor(recipe.makes) }, tools, asks);
      startMakeBuild({
        kind: 'make', roomId: buildRoomId(), name: recipe.name, dims: readRoomDims(), steps: benchSteps({ hours }), bench, box: box.id, makes: recipe.makes, parts: recipe.needs,
        ...(also && { also }), ...comes, by: me(),
      }, now);
    };
    if (source === 'crates') {
      const legs = outOfCrates(ownCrates(), allOf(recipe));
      return !legs ? 'lacks' : moveInto(box, legs, allOf(recipe), begin) ? null : 'unsaved';
    }
    // 🔌 (What the room has none of goes in first: whatever comes in between, that is in a crate of theirs.)
    if (also) {
      const legs = outOfCrates(ownCrates(), alsoCargo(also));
      if (!legs) return 'lacks';
      if (!moveInto(box, legs, alsoCargo(also), () => writeCrate(box.id, box.label))) return 'unsaved';
    }
    return writeMove(box, 'in', asCargo(recipe.needs), { parts: true, also: begin }) ? null : 'unsaved';
  });
}

/** The player was at work on it for so long, ms. Whether it is all done. */
export const workOn = (job: string, ms: number, now = Date.now()): boolean => roomStateHere() && workByHand(job, getIdentityPub(), ms, now);

/** May the player call it off? Whose it is, and who may edit the room. */
export const mayCallOff = ({ by }: Pick<MakeBuild, 'by'>, editsRoom: boolean): boolean => by.key === getIdentityPub() || editsRoom;

const NO_PLACE: Readonly<Record<NotOut, string>> = {
  coming: 'this room is still coming in', bare: 'nobody has furnished this module yet', many: 'there are as many crates on the floor here as there can be', 'no floor': 'there is no free floor near the bench',
};

/** Put the box down with this on it, and whatever `also` belongs to that. Why it can't be, or null. */
export function boxDown(crate: Crate, label: CrateLabel, find: FindSpot, also: () => void): string | null {
  const at = whereToStand(crate.id, find);
  if (typeof at === 'string') return NO_PLACE[at];
  atOnce(() => {
    writeCrate(crate.id, label, at);
    also();
  });
  return null;
}

/** All the work on it is done: its box stands beside the bench. Every game in the room tries that, and
 *  whichever is first has done it for all of them. Why it can't be yet, or null. */
export function endMake(job: MakeBuild, find: FindSpot): string | null {
  if (!roomStateHere()) return NO_PLACE.coming;
  const crate = crateOf(job.box);
  const over = (): void => finishModuleBuild(jobIdOf(job));
  if (!crate || crate.stands) {
    over();
    return null;
  }
  const { makes, parts, also, gives, broken } = job;
  const label: CrateLabel = { ...crate.label, holds: { kind: makes, parts, ...(also && { goods: alsoCargo(also) }), ...(broken && { broken: true }) } };
  if (!isGadget(makes)) return boxDown(crate, label, find, over);
  // 🔌 (Counted as by the bench itself, so that it is once, however many games write it down.)
  return boxDown(crate, label, find, () => {
    noteCrateCount(crate.id, 'bench', { in: { ...noOre(), [makes]: gives ?? 1 }, out: allOf({ needs: parts, also }) });
    over();
  });
}

/** Call it off: what it would have been made of is in a crate of whose it is. (Where there is no floor for
 *  that, it is one that was put away: they get it from the PACK page of their phone.) */
export function callOffMake(job: MakeBuild, find: FindSpot): void {
  if (!roomStateHere()) return;
  const [crate, over] = [crateOf(job.box), (): void => cancelModuleBuild(jobIdOf(job))];
  if (!crate || crate.stands || boxDown(crate, crate.label, find, over)) over();
}

// ── Unpacking it ─────────────────────────────────────────────────────────────

/** Why a box stays shut: the room is still on its way, it is not there any more, it is not the player's to
 *  open, 📈 what is in it has to be repaired first, or the room is not theirs to furnish, only a later game knows what is in it, the route of the ship around
 *  it lets no such thing aboard, there is no floor for it, 🚀 or no room outside for what hangs there, 🔧 no trunk for it, or a tool like it in there already, 👩‍🚀 no suit stand for
 *  it, or one that has such a part already, or nothing yet that goes under it, or the pack can't be kept. */
export type NotUnpacked = 'coming' | 'gone' | 'shut' | 'broken' | 'not yours' | 'unknown' | 'route' | 'no floor' | 'no hull' | 'no trunk' | 'have' | NotHung | 'unsaved';
export type NotHung = 'no stand' | 'hangs' | 'under';

/** May the player open this one, whatever is in it? */
export const isTheirs = (crate: Crate): boolean => mayOpen(crate.label, getIdentityPub()) || managesIt(crate);

/** Why the player can't unpack what is in this box here, wherever there may be floor for it, or null. */
export function whyShut(crate: Crate | undefined, { editsRoom, barred }: Pick<Around, 'editsRoom' | 'barred'>): NotUnpacked | null {
  const holds = crate?.stands ? boxOf(crate) : null;
  if (!crate || !holds) return 'gone';
  if (!isTheirs(crate)) return 'shut';
  const part = partIn(holds);
  if (part) return holds.broken ? 'broken' : standFor(part).why;
  const makes = comesOut(holds);
  if (!makes) return 'unknown';
  if (holds.broken) return 'broken';
  if (isMadeTool(makes)) return notInto(trunkFor(makes));
  if (!editsRoom()) return 'not yours';
  return barred(makes) ? 'route' : null;
}

const notInto = (trunk: string | null): 'no trunk' | 'have' | null => (trunk === null ? 'no trunk' : trunk === 'have' ? trunk : null);

/** 👩‍🚀 Why a part of a space suit can't be hung on this stand, or null. */
export function whyNotOn(stand: string, part: SuitPart): NotHung | null {
  if (readAllFurniture().get(stand)?.kind !== 'suit-stand') return 'no stand';
  const on = new Set(partsOn(stand).keys());
  return on.has(part) ? 'hangs' : under(part, on).length > 0 ? 'under' : null;
}
/** The stand in this room that it goes on, or why there is none. */
function standFor(part: SuitPart): { stand: string; why: null } | { stand: null; why: NotHung } {
  const all = [...readAllFurniture()].filter(([, { kind }]) => kind === 'suit-stand').map(([id]) => [id, whyNotOn(id, part)] as const);
  const free = all.find(([, why]) => why === null);
  return free ? { stand: free[0], why: null } : { stand: null, why: all.find(([, why]) => why === 'under')?.[1] ?? all[0]?.[1] ?? 'no stand' };
}

/** What stands there once a box is unpacked, 🧶 or lies there: a roll of fabric is a rug then. 🔧 Or which tool is in the
 *  trunk. */
const comesOut = ({ kind, knit }: NonNullable<CrateLabel['holds']>): FurnitureKind | MadeTool | undefined => (kind === FABRIC ? knit && RUG : isMadeTool(kind) ? kind : pieceMade(kind));

/** What the piece is called that comes out of a box: the same in every game, so that two who unpack it at the
 *  same time have one machine and not two. (A crate may be used again, but not with the same `at`.) */
export const pieceOf = ({ id, label }: Pick<Crate, 'id' | 'label'>, kind: FurnitureKind): string => `${kind}-${id.replace(/^crate-/, '')}-${Math.floor(label.at).toString(36)}`;

const known = (id: string) => (pack: string): KnownOfPiece => ({ last: lastMove(pack), after: moveOfOthers(id, pack), count: crateCountOf(id, pack) });

/** What came out of a box: which piece that is, 🔧 or in the box of which crate the tool still is, 👩‍🚀 or the part of a space suit. */
export interface Unpacked {
  id: string;
  kind: FurnitureKind | MadeTool | SuitPart;
}

/** Unpack it: the machine stands near the player, 🔧 or the tool is in the trunk. What that is, or why not. `still`: do they want it
 *  even as their turn comes? */
export async function unpack(id: string, find: FindSpot, around: Pick<Around, 'editsRoom' | 'barred'>, still = (): boolean => true): Promise<Unpacked | NotUnpacked> {
  return inTurn(() => {
    settleMoves();
    const crate = crateOf(id);
    const why = still() ? whyShut(crate, around) : 'gone';
    if (why || !crate) return why ?? 'gone';
    const part = partIn(boxOf(crate));
    if (part) return hang(crate, part, standFor(part).stand!);
    const kind = comesOut(boxOf(crate)!)!;
    if (kind === RUG) return layOut(crate, find);
    if (isMadeTool(kind)) return stow(crate, kind);
    const piece = pieceOf(crate, kind);
    if (readAllFurniture().has(piece)) return 'gone';
    const spot = find({ id: piece, kind, pos: { x: 0, z: 0 }, rot: 0, movable: true });
    if (!spot) return hangsOutside(kind) ? 'no hull' : 'no floor';
    const done = unpackBox(crate, buildRoomId(), { id: piece, put: { kind, x: spot.x, z: spot.z, rot: spot.rot ?? 0 } }, known, alongOut(id, crate.ore));
    if (!done) return 'unsaved';
    const bay = bayWith(id);
    doMoves(done.pack, done.moves, () => {
      noteCrateCount(id, done.pack, done.all);
      noteGiven(done.pack, done.gave);
      if (bay) noteAtRack(bay, { did: 'took', crate: id, what: crate.ore });
    });
    return { id: piece, kind };
  });
}

/** 🧶 A roll of fabric is laid out as a rug. That goes by the same name, and is still made of all that is in the roll: so
 *  put out again (cratesHere.ts putOutAgain) it is the roll in its box once more. */
function layOut({ id, ore }: Crate, find: FindSpot): Unpacked | NotUnpacked {
  const rug: FurnitureItem = { id, kind: RUG, pos: { x: 0, z: 0 }, rot: 0, movable: true };
  const spot = find(rug);
  if (!spot) return 'no floor';
  const bay = bayWith(id);
  atOnce(() => {
    writeFurnitureItem({ ...rug, pos: { x: spot.x, z: spot.z }, rot: spot.rot ?? 0 });
    if (bay) noteAtRack(bay, { did: 'took', crate: id, what: ore });
  });
  return { id, kind: RUG };
}

/** 🔧 A tool goes into the trunk, for everybody in the room: its crate stands nowhere from then on, and says in which trunk
 *  it is. */
function stow(crate: Crate, kind: MadeTool): Unpacked | NotUnpacked {
  if (!roomStateHere()) return 'coming';
  const trunk = trunkFor(kind);
  const why = notInto(trunk);
  if (why) return why;
  putInto(crate, trunk!, 0);
  return { id: crate.id, kind };
}
/** A box goes into that place of this piece of furniture. */
function putInto({ id, ore }: Crate, piece: string, no: number): void {
  // (It goes nowhere else any more.)
  sendTo(id, null);
  const bay = bayWith(id);
  atOnce(() => {
    writeCrate(id, { ...crateOf(id)!.label, berth: berthOf(piece, no) });
    deleteFurnitureItem(id);
    if (bay) noteAtRack(bay, { did: 'took', crate: id, what: ore });
  });
}

/** 👩‍🚀 A part of a space suit goes on a SUIT STAND, whoever's that is, the same way. */
function hang(crate: Crate, part: SuitPart, stand: string): Unpacked | NotUnpacked {
  if (!roomStateHere()) return 'coming';
  const why = whyNotOn(stand, part);
  if (why) return why;
  putInto(crate, stand, SUIT_PARTS.indexOf(part));
  return { id: crate.id, kind: part };
}
/** Hang what is in this box on this stand. Null once it hangs there. */
export async function hangOn(id: string, stand: string): Promise<NotUnpacked | null> {
  return inTurn((): NotUnpacked | null => {
    settleMoves();
    const crate = crateOf(id);
    const box = crate?.stands ? boxOf(crate) : null;
    const part = partIn(box);
    if (!crate || !box || !part) return 'gone';
    if (!isTheirs(crate)) return 'shut';
    if (box.broken) return 'broken';
    const done = hang(crate, part, stand);
    return typeof done === 'string' ? done : null;
  });
}
/** The boxes with parts of a space suit that the player could hang on a stand, of those that stand here. */
export const partsToHang = (): Array<{ crate: Crate; part: SuitPart; broken: boolean }> => crates().flatMap((crate) => {
  const box = crate.stands ? boxOf(crate) : null;
  const part = partIn(box);
  return part && isTheirs(crate) ? [{ crate, part, broken: box!.broken === true }] : [];
});
/** Take a part off a stand again, in its box. Whoever could open that may, and who may edit the room. Why it stays, or null. */
export function takeOffStand(id: string, find: FindSpot, editsRoom: boolean): string | null {
  const crate = crateOf(id);
  const stand = crate && standWith(crate);
  const part = crate && partIn(boxOf(crate));
  if (!crate || !stand || !part || !mayTakeTool(crate, editsRoom)) return 'somebody was quicker';
  if (wearerOf(stand) !== null) return 'somebody is in the suit';
  const first = over(part, new Set(partsOn(stand).keys()));
  if (first.length > 0) return `${PART_NAMES[first[0]].replace(/^an? /, 'the ')} has to come off first`;
  const { berth: _, ...label } = crate.label;
  return boxDown(crate, label, find, () => {})?.replace('the bench', 'the stand') ?? null;
}

/** May the player take a tool out of the trunk? Who could open its box, and who may edit the room. */
export const mayTakeTool = (crate: Crate, editsRoom: boolean): boolean => editsRoom || isTheirs(crate);

/** Take it out again, in its box. Why it stays, or null. */
export function takeToolOut(id: string, find: FindSpot, editsRoom: boolean): string | null {
  const crate = crateOf(id);
  if (!crate || trunkWith(crate) === null || !mayTakeTool(crate, editsRoom)) return 'somebody was quicker';
  const { berth: _, ...label } = crate.label;
  return boxDown(crate, label, find, () => {})?.replace('the bench', 'the trunk') ?? null;
}

// ── 📈 Repairing it ──────────────────────────────────────────────────────────

/** What it takes this player to repair what is in a box, or null where nothing is broken that this game knows. */
export function toRepair(crate: Pick<Crate, 'label' | 'ore'>, editsRoom: () => boolean): ToRepair | null {
  const holds = boxOf(crate);
  const recipe = holds?.broken && recipeFor(holds.kind);
  if (!recipe) return null;
  const level = skillLevel('assembly');
  return { needs: repairOf(holds.parts, recipe.level, level), at: materialsAt(editsRoom), asks: recipe.level, level };
}

/** Why nothing was repaired: see NotMade and NotUnpacked. */
export type NotRepaired = 'coming' | 'gone' | 'shut' | 'lacks' | 'unsaved';

/** Repair what is in a box, wherever that stands, out of the room's building materials, for who may edit the room, or
 *  out of the player's own crates there. Anybody may who can open it. Null once it is whole. */
export async function repairBox(id: string, editsRoom: () => boolean): Promise<NotRepaired | null> {
  return inTurn((): NotRepaired | null => {
    if (!roomStateHere()) return 'coming';
    const crate = crateOf(id);
    const holds = crate?.stands ? boxOf(crate) : null;
    const repair = holds && toRepair(crate!, editsRoom);
    if (!crate || !holds || !repair) return 'gone';
    if (!isTheirs(crate)) return 'shut';
    const { needs, at } = repair;
    const { broken: _, ...whole } = holds;
    const label: CrateLabel = { ...crate.label, holds: whole };
    const why = mendWith(id, needs, at, () => writeCrate(id, label));
    if (why === 'lacks' || why === 'unsaved') return why;
    learn('assembly', piecesIn(needs), recipeFor(holds.kind)!.teaches);
    return null;
  });
}

/** Use so much up to mend something: out of the room's building materials, for who may edit the room, or out of the player's own crates
 *  here. `also` is so then. Which of the two that was, or why nothing came of it. (`before`: see repairHere.) */
export function mendWith(what: string, needs: Materials, at: AtBench, also: (source: 'room' | 'crates') => void, before?: Materials): 'room' | 'crates' | 'lacks' | 'unsaved' {
  const source = sourceFor({ needs }, at);
  if (source === 'room') return repairHere(what, needs, () => also(source), undefined, before) ? 'lacks' : source;
  if (!source) return 'lacks';
  return useUp(outOfCrates(ownCrates(), asCargo(needs))!, needs, () => also(source)) ? source : 'unsaved';
}

/** What comes out of these crates is gone for good, and `also` is so then. False when it can't be kept. */
function useUp(legs: readonly Leg[], what: Materials, also: () => void): boolean {
  const done = exchange(legs, buildRoomId(), asCargo(what));
  if (!done) return false;
  atOnce(() => {
    tookOut(legs);
    also();
    noteGiven(done.pack, done.all);
  });
  return true;
}

/** Take what is in it apart: the crate is one like any other again, with what that was made of in it. 📈 Of something
 *  broken, some of that is of no use any more. */
export async function takeApartBox(id: string): Promise<NotUnpacked | null> {
  return inTurn((): NotUnpacked | null => {
    const crate = crateOf(id);
    if (!crate?.stands || !boxOf(crate)) return 'gone';
    if (!isTheirs(crate)) return 'shut';
    const { holds, ...label } = crate.label;
    if (holds?.broken) {
      const lost = lostOf(holds.parts);
      const leg: Leg = { id, label, way: 'out', what: asCargo(lost), known: (pack) => crateCountOf(id, pack), along: alongOut(id, asCargo(lost)) };
      return useUp([leg], lost, () => writeCrate(id, label)) ? null : 'unsaved';
    }
    // (Their pack is to know it as well.)
    return writeMove({ id, label }, 'out', noOre(), { also: () => writeCrate(id, label) }) ? null : 'unsaved';
  });
}

// ── News of it ───────────────────────────────────────────────────────────────

/** What the player is making in this room, by the box that it will be in. */
let own: { room: string; makes: ReadonlyMap<string, string> } = { room: '', makes: new Map() };

/** 🔌 Where motors and control boards are, and what for, 🧱 and metal blocks. */
const LIE_THERE = 'They are in a crate of yours here: a WORKBENCH in the same room takes them out of that, or you sell them on the MARKET.';
const BLOCKS_LIE = `They are in a crate of yours here. ${looseWords('block')}`;

/** What the player hears of what they had made here: each thing once, as its box stands there. Looked at once a
 *  second (main.ts tellWhatIsNew). */
export function tendMakes(): string[] {
  const room = buildRoomId();
  if (!roomStateHere() || room === '') return [];
  const now = new Map(makeBuilds().filter(({ record }) => record.by.key === getIdentityPub()).map(({ record }) => [record.box, record.makes]));
  const was = own.room === room ? own.makes : new Map<string, string>();
  own = { room, makes: now };
  return [...was].filter(([box]) => !now.has(box)).flatMap(([box, makes]) => {
    const crate = crateOf(box);
    if (isGadget(makes)) return crate?.stands && crate.ore[makes] ? [`${makes === 'block' ? '🧱' : '🔌'} You made ${unitsWords(makes, crate.ore[makes])}. ${makes === 'block' ? BLOCKS_LIE : LIE_THERE}`] : [];
    const holds = crate?.stands ? boxOf(crate) : null;
    if (!holds) return [];
    return [holds.broken ? `🛠️ You made ${boxedName(makes)}, and it came out broken. It is in its box beside the bench, and can be repaired there.`
      : partIn(holds) ? `👩‍🚀 You made ${boxedName(makes)}. It is in its box beside the bench: carry it to a SUIT STAND, and hang it on there.`
      : isMadeTool(makes) ? `🔧 You made ${boxedName(makes)}. It is in its box beside the bench: put it in the trunk from there, or carry it to the room where it is to help.`
      : `🛠️ You made ${boxedName(makes)}. It is in its box beside the bench: unpack it there, or carry it to where it is to stand.`];
  });
}

/** 🔌 Two motors more are no reason for one more crate on the floor: what they had made goes into the crate of theirs that has only
 *  such things in it, where there is one on the floor that nobody else opens and that has room for it, and the one that it came in is put
 *  away. Whether that was so. */
export async function putTogether(id: string): Promise<boolean> {
  const plain = ({ id: one, ore, label: { opens } }: Crate): boolean => !bayWith(one) && opens !== 'all' && opens.length === 0 && oreTotal(ore) > 0 && GADGETS.reduce((sum, { kind }) => sum + (ore[kind] ?? 0), 0) === oreTotal(ore);
  return (await inTurn((): boolean => {
    const all = ownCrates().filter(plain);
    const from = all.find((one) => one.id === id);
    if (!from) return false;
    const into = all.filter((one) => one !== from && oreTotal(one.ore) + oreTotal(from.ore) <= CRATE_LIMIT).sort((a, b) => oreTotal(b.ore) - oreTotal(a.ore))[0];
    const legs = into && outOfCrates([from], from.ore);
    return !!legs && moveInto(into, legs, from.ore, () => {}) && (takeAway(id, false), true);
  })) === true;
}

/** 📈 What the player had made here counts for their skill as they see it: the boxes that they find, and the robots that
 *  a dock built for them. Each once, on whichever of their computers that is. In words: whether they got better by it,
 *  and which robots came out broken. */
export function tendSkills(): string[] {
  if (!roomStateHere() || buildRoomId() === '') return [];
  const mine = getIdentityPub();
  const better = new Map<Skill, number>();
  const learns = (skill: Skill, pieces: number, teaches: number): void => {
    const level = learn(skill, pieces, teaches);
    if (level !== null) better.set(skill, level);
  };
  for (const crate of crates()) {
    if (crate.label.by.key !== mine || !(crate.stands || trunkWith(crate) !== null || standWith(crate) !== null)) continue;
    const { holds: said, ...label } = crate.label;
    // (🔌 A crate with motors in it is one like any other from then on.)
    const holds = said && isGadget(said.kind) ? said : boxOf(crate);
    if (!holds || holds.counted || holds.knit) continue;
    writeCrate(crate.id, isGadget(holds.kind) ? label : { ...label, holds: { ...holds, counted: true } });
    if (isGadget(holds.kind)) void putTogether(crate.id);
    learns(skillFor(holds.kind), oreTotal(madeOf(holds)), recipeFor(holds.kind)?.teaches ?? 0);
  }
  const built = countBuilt(mine);
  for (const { took } of built) learns('assembly', piecesIn(took), ROBOT.teaches);
  return [
    ...built.filter(isBroken).map(() => '🔧 The robot that you had built came out broken. It can be repaired at its charging dock.'),
    ...[...better].map(([skill, level]) => `${skillLine(skill, level)}: you learned from what you made.`),
  ];
}
