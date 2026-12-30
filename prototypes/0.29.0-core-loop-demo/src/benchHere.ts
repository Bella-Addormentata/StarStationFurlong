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
 * Pinned by benchHere.test.ts.
 */

import type { FurnitureKind } from './furniture';
import type { Around } from './armsHere';
import { settleMoves } from './armsHere';
import { benchSteps, boxedName, isBench, recipeFor, recipesAt, sourceFor, sumOf, unitsOfParts, type AtBench, type BenchKind } from './benchRecipes';
import { asCargo, partsIn } from './cargo';
import { managesIt } from './companyStores';
import { CRATE_LIMIT, boxOf, isCrate, mayOpen, type Crate, type CrateLabel } from './crates';
import { atOnce, crateCountOf, crateOf, crates, noteCrateCount, writeCrate } from './cratesDoc';
import { atHand, inTurn, isMine, me, newName, whereToStand, writeMove, type FindSpot, type NotOut } from './cratesHere';
import { roomStateHere } from './croupier';
import { goesTo } from './freight';
import { readRoomDims } from './floorPlanDoc';
import { readAllFurniture } from './furnitureDoc';
import { getIdentityPub } from './keypair';
import { anyMaterials, eachKind, jobIdOf, type MakeBuild, type Materials } from './moduleBuild';
import { buildRoomId, cancelModuleBuild, finishModuleBuild, makeBuilds, readRoomBuilds, startMakeBuild, workByHand } from './moduleBuildDoc';
import { doMoves, lastMove, moveOfOthers } from './movesDoc';
import { lessOre, noOre, oreTotal } from './ore';
import { exchange, unpackBox, type KnownOfPiece, type Leg } from './orePack';
import { bayWith } from './racksHere';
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
  .filter((crate) => crate.stands && isCrate(crate.id) && isMine(crate) && !crate.label.co && !goesTo(crate.label) && !boxOf(crate))
  .sort((a, b) => unitsOfParts(partsIn(a.ore)) - unitsOfParts(partsIn(b.ore)));

/** The building materials that a player can work with here. */
export const materialsAt = (editsRoom: () => boolean): AtBench =>
  ({ room: editsRoom() ? atHand({ editsRoom }).spare : null, crates: sumOf(ownCrates().map(({ ore }) => partsIn(ore))) });

/** 🏭 Which of the player's own crates here takes what they make of ore at a workshop: the fullest with room in it,
 *  on the floor, as a room may ask for a share of what goes into its racks. Or why there is none. */
export function crateToFill(): Crate | 'none' | 'full' {
  const own = ownCrates().filter(({ id }) => !bayWith(id));
  const free = own.filter(({ ore }) => oreTotal(ore) < CRATE_LIMIT).sort((a, b) => oreTotal(b.ore) - oreTotal(a.ore));
  return free[0] ?? (own.length > 0 ? 'full' : 'none');
}

/** What comes out of which of these crates for that, or null where there is too little. */
function outOfCrates(from: readonly Crate[], needs: Materials): Leg[] | null {
  let left = needs;
  const legs = from.flatMap(({ id, label, ore }): Leg[] => {
    const has = partsIn(ore);
    const some = eachKind((kind) => Math.min(left[kind], has[kind]));
    if (!anyMaterials(some)) return [];
    const was = left;
    left = eachKind((kind) => was[kind] - some[kind]);
    return [{ id, label, way: 'out', what: asCargo(some), known: (pack) => crateCountOf(id, pack), along: alongOut(id, asCargo(some)) }];
  });
  return anyMaterials(left) ? null : legs;
}

// ── Making it ────────────────────────────────────────────────────────────────

/** Why nothing was begun: the room is still on its way, or is none, the bench is gone, or doesn't make
 *  that, the player is making something at it already, there is too little to make it of, the room has
 *  more building records than anybody can read, or the pack can't be kept. */
export type NotMade = 'coming' | 'gone' | 'busy' | 'lacks' | 'records' | 'unsaved';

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
    const box = { id: newName(), label: { by: me(), at: now, opens: [] } satisfies CrateLabel };
    const begin = (): void => {
      writeCrate(box.id, box.label);
      startMakeBuild({
        kind: 'make', roomId: buildRoomId(), name: recipe.name, dims: readRoomDims(), steps: benchSteps(recipe), bench, box: box.id, makes: recipe.makes, parts: recipe.needs, by: me(),
      }, now);
    };
    const what = asCargo(recipe.needs);
    if (source === 'room') return writeMove(box, 'in', what, { parts: true, also: begin }) ? null : 'unsaved';
    const legs = outOfCrates(ownCrates(), recipe.needs);
    if (!legs) return 'lacks';
    const done = exchange([...legs, { ...box, way: 'in', what, known: (pack) => crateCountOf(box.id, pack) }], buildRoomId());
    if (!done) return 'unsaved';
    atOnce(() => {
      for (const { id, what: took } of legs) {
        const bay = bayWith(id);
        if (bay) noteAtRack(bay, { did: 'out', crate: id, what: took });
      }
      begin();
      noteGiven(done.pack, done.all);
    });
    return null;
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
function boxDown(crate: Crate, label: CrateLabel, find: FindSpot, also: () => void): string | null {
  const at = whereToStand(crate.id, find);
  if (typeof at === 'string') return NO_PLACE[at];
  atOnce(() => {
    writeCrate(crate.id, label, at);
    also();
  });
  return null;
}

/** All the work on it is done: its box stands beside the bench. Every game in the room tries that, and
 *  whichever is first has done it for all of them. Why it can't be yet, or null. (If what it is made of is
 *  not all in there, as only an older copy of the room says so, it is a crate with what there is.) */
export function endMake(job: MakeBuild, find: FindSpot): string | null {
  if (!roomStateHere()) return NO_PLACE.coming;
  const crate = crateOf(job.box);
  const over = (): void => finishModuleBuild(jobIdOf(job));
  if (!crate || crate.stands) {
    over();
    return null;
  }
  const isWhole = oreTotal(lessOre(asCargo(job.parts), crate.ore)) === 0;
  return boxDown(crate, { ...crate.label, ...(isWhole && { holds: { kind: job.makes, units: unitsOfParts(job.parts) } }) }, find, over);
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
 *  open, or the room not theirs to furnish, only a later game knows what is in it, the route of the ship around
 *  it lets no such thing aboard, there is no floor for it, or the pack can't be kept. */
export type NotUnpacked = 'coming' | 'gone' | 'shut' | 'not yours' | 'unknown' | 'route' | 'no floor' | 'unsaved';

/** May the player open this one, whatever is in it? */
const isTheirs = (crate: Crate): boolean => mayOpen(crate.label, getIdentityPub()) || managesIt(crate);

/** Why the player can't unpack what is in this box here, wherever there may be floor for it, or null. */
export function whyShut(crate: Crate | undefined, { editsRoom, barred }: Pick<Around, 'editsRoom' | 'barred'>): NotUnpacked | null {
  const holds = crate?.stands ? boxOf(crate) : null;
  if (!crate || !holds) return 'gone';
  if (!isTheirs(crate)) return 'shut';
  const recipe = recipeFor(holds.kind);
  if (!recipe) return 'unknown';
  if (!editsRoom()) return 'not yours';
  return barred(recipe.makes) ? 'route' : null;
}

/** What the piece is called that comes out of a box: the same in every game, so that two who unpack it at the
 *  same time have one machine and not two. (A crate may be used again, but not with the same `at`.) */
export const pieceOf = ({ id, label }: Pick<Crate, 'id' | 'label'>, kind: FurnitureKind): string => `${kind}-${id.replace(/^crate-/, '')}-${Math.floor(label.at).toString(36)}`;

const known = (id: string) => (pack: string): KnownOfPiece => ({ last: lastMove(pack), after: moveOfOthers(id, pack), count: crateCountOf(id, pack) });

/** Unpack it: the machine stands near the player. Which piece that is, or why not. `still`: do they want it
 *  even as their turn comes? */
export async function unpack(id: string, find: FindSpot, around: Pick<Around, 'editsRoom' | 'barred'>, still = (): boolean => true): Promise<{ id: string; kind: FurnitureKind } | NotUnpacked> {
  return inTurn(() => {
    settleMoves();
    const crate = crateOf(id);
    const why = still() ? whyShut(crate, around) : 'gone';
    if (why || !crate) return why ?? 'gone';
    const kind = recipeFor(boxOf(crate)!.kind)!.makes;
    const piece = pieceOf(crate, kind);
    if (readAllFurniture().has(piece)) return 'gone';
    const spot = find({ id: piece, kind, pos: { x: 0, z: 0 }, rot: 0, movable: true });
    if (!spot) return 'no floor';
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

/** Take what is in it apart: the crate is one like any other again, with what that was made of in it. */
export async function takeApartBox(id: string): Promise<NotUnpacked | null> {
  return inTurn((): NotUnpacked | null => {
    const crate = crateOf(id);
    if (!crate?.stands || !boxOf(crate)) return 'gone';
    if (!isTheirs(crate)) return 'shut';
    const { holds: _, ...label } = crate.label;
    // (Their pack is to know it as well.)
    return writeMove({ id, label }, 'out', noOre(), { also: () => writeCrate(id, label) }) ? null : 'unsaved';
  });
}

// ── News of it ───────────────────────────────────────────────────────────────

/** What the player is making in this room, by the box that it will be in. */
let own: { room: string; makes: ReadonlyMap<string, string> } = { room: '', makes: new Map() };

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
    return crate?.stands && boxOf(crate) ? [`🛠️ You made ${boxedName(makes)}. It is in its box beside the bench: unpack it there, or carry it to where it is to stand.`] : [];
  });
}
