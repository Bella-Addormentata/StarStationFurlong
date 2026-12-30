/**
 * ✂️ What is sewn at the SEWING BENCHES in this room (sewing.ts), out of rolls of fabric that stand here.
 *
 * Whoever may open a roll can cut it up. It is on the bench then, and no longer in the room: its crate stands nowhere, as with
 * what a KNITTING MACHINE is at (knittingHere.ts). Each piece that is cut and each seam is written down at once, so that it
 * can be left and taken up again. Once all of it is sewn, the crate stands beside the bench again, and has the garment in it:
 * made of the same cotton and dyes, which are all there still if that is unraveled (benchHere.ts takeApartBox).
 *
 * Pinned by sewingHere.test.ts.
 */

import { boxDown } from './benchHere';
import { managesIt } from './companyStores';
import { boxOf, mayOpen, type Crate, type CrateLabel } from './crates';
import { atOnce, crateOf, crates, writeCrate } from './cratesDoc';
import { inTurn, isRug, me, type FindSpot } from './cratesHere';
import { roomStateHere } from './croupier';
import { goesTo } from './freight';
import { deleteFurnitureItem, readAllFurniture } from './furnitureDoc';
import { GARMENT, piecesOf, wrongIn, type Cut, type PieceId } from './garment';
import type { Edges } from './garmentShape';
import { lastTime, rememberHand } from './handwork';
import { getIdentityPub } from './keypair';
import { noMaterials } from './moduleBuild';
import { buildRoomId } from './moduleBuildDoc';
import { bayWith } from './racksHere';
import { cutBy, garmentOf, nextOf, seamsOf, steadied, stopped, type Sewing, type Stage } from './sewing';
import { cuttingAt, noteSewing, noteStage, sewingAt, sewings, type OnBench } from './sewingDoc';
import { learn, skillLevel } from './skillsHere';
import { strayWith } from './tools';
import { toolsHere } from './trunksHere';
import { noteAtRack } from './warehouseHere';

/** Why nothing was begun: the room is still on its way, or is none, the bench is gone, something is on it already, the roll is
 *  not there any more, or not the player's to use, or not all of the pieces can be cut out as they lie. */
export type NotSewn = 'coming' | 'gone' | 'busy' | 'no roll' | 'shut' | 'crooked';

const isBench = (id: string): boolean => readAllFurniture().get(id)?.kind === 'sewing-bench';
const isTheirs = (crate: Crate): boolean => mayOpen(crate.label, getIdentityPub()) || managesIt(crate);

/** The rolls of fabric in this room that the player can use: that stand here in their boxes, and are not on their way. */
export const rollsHere = (): Crate[] => crates().filter((crate) => crate.stands && !isRug(crate.id) && !goesTo(crate.label) && boxOf(crate)?.knit && isTheirs(crate));

/** Put a roll on a bench, to make this of it. Null once it is there. */
export async function startSewing(bench: string, roll: string, cut: Cut, now = Date.now()): Promise<NotSewn | null> {
  return inTurn((): NotSewn | null => {
    if (!roomStateHere() || buildRoomId() === '') return 'coming';
    if (!isBench(bench)) return 'gone';
    if (sewingAt(bench)) return 'busy';
    const crate = crateOf(roll);
    const knit = crate?.stands && !isRug(roll) ? boxOf(crate)?.knit : undefined;
    if (!crate || !knit) return 'no roll';
    if (!isTheirs(crate)) return 'shut';
    if (wrongIn(cut).size > 0) return 'crooked';
    const bay = bayWith(roll);
    atOnce(() => {
      noteSewing(bench, { by: me(), at: now, roll, knit, cut });
      deleteFurnitureItem(roll);
      if (bay) noteAtRack(bay, { did: 'took', crate: roll, what: crate.ore });
    });
    return null;
  });
}

/** What is on this bench, if it is the player's to go on with. */
export function ownAt(bench: string): OnBench | null {
  const on = sewingAt(bench);
  return on?.sewing.by.key === getIdentityPub() ? on : null;
}

/** What their hand made on this bench, before their skill: it is remembered once all of it is done. */
const hand = new Map<string, { at: number; edges: Partial<Record<PieceId, readonly number[]>> }>();

const asItWas = (edges: Edges, id: PieceId): Edges => (edges[id] && edges[id].length > 0 ? { [id]: steadied(edges[id], skillLevel('tailoring'), strayWith(toolsHere())) } : {});

/** A piece is cut out: `edge` is how far off the line that was (sewing.ts Cutting). */
export function cutOut(bench: string, id: PieceId, edge: readonly number[]): void {
  const on = ownAt(bench);
  const next = on && !on.stage.cutter && nextOf(on.sewing, on.stage);
  if (!on || !next || !('cut' in next) || next.cut !== id) return;
  const had = hand.get(bench);
  hand.set(bench, { at: on.sewing.at, edges: { ...(had?.at === on.sewing.at && had.edges), [id]: edge } });
  noteStage(bench, { ...on.stage, cut: [...on.stage.cut, id], edges: { ...on.stage.edges, ...asItWas({ [id]: edge }, id) } });
}

/** The next seam is sewn. With the last one it is a garment, and its box is put down. */
export function sewSeam(bench: string, find: FindSpot): void {
  const on = ownAt(bench);
  const next = on && nextOf(on.sewing, on.stage);
  if (!on || !next || !('sew' in next)) return;
  finishTo(bench, on, { ...on.stage, sewn: on.stage.sewn + 1 }, find);
}

/** ⚙️ The FABRIC CUTTERS in this room that are at nothing. */
export const freeCutters = (): string[] => [...readAllFurniture()].filter(([id, { kind }]) => kind === 'fabric-cutter' && !cuttingAt(id)).map(([id]) => id);

/** Have one of them cut out all the pieces that are left of what is on this bench. False if none can. */
export function letCut(bench: string, cutter = freeCutters()[0], now = Date.now()): boolean {
  const on = ownAt(bench);
  const next = on && !on.stage.cutter && nextOf(on.sewing, on.stage);
  if (!on || !next || !('cut' in next) || !cutter || !freeCutters().includes(cutter)) return false;
  noteStage(bench, { ...on.stage, cutter: { id: cutter, at: now } });
  return true;
}
/** Have it stop: what it has cut out by then is. */
export function stopCutter(bench: string, now = Date.now()): void {
  const on = sewingAt(bench);
  if (on?.stage.cutter) noteStage(bench, stopped(on.sewing, on.stage, now));
}

/** All that is left to do, just as they did it the last time. False if they never have. */
export function asLastTime(bench: string, find: FindSpot): boolean {
  const on = ownAt(bench);
  const edges = on && lastTime(on.sewing.cut);
  if (!on || !edges || on.stage.cutter) return false;
  const { shape } = on.sewing.cut;
  const left = piecesOf(shape).filter((id) => !on.stage.cut.includes(id));
  finishTo(bench, on, { ...on.stage, cut: piecesOf(shape), edges: Object.assign({}, on.stage.edges, ...left.map((id) => asItWas(edges, id))), sewn: seamsOf(shape).length }, find);
  return true;
}

/** How far making something teaches TAILORING. */
const TEACHES = 100;

function finishTo(bench: string, { sewing }: OnBench, stage: Stage, find: FindSpot): void {
  atOnce(() => {
    noteStage(bench, stage);
    if (nextOf(sewing, stage)) return;
    const had = hand.get(bench);
    if (had?.at === sewing.at && piecesOf(sewing.cut.shape).every((id) => had.edges[id])) rememberHand(sewing.cut, had.edges);
    hand.delete(bench);
    // (What a machine has cut teaches nobody.)
    learn('tailoring', Object.keys(stage.edges).length + seamsOf(sewing.cut.shape).length, TEACHES);
    boxOut(bench, { sewing, stage }, find);
  });
}

/** May the player call it off? Whose it is, and who may edit the room. */
export const mayCallOffSewing = ({ by }: Pick<Sewing, 'by'>, editsRoom: boolean): boolean => by.key === getIdentityPub() || editsRoom;

/** Put its box down: with the garment in it once that is done, and otherwise with the roll that it was, or, once somebody has cut
 *  into that, what it is made of. Why it can't be yet, or null. */
function boxOut(bench: string, { sewing, stage }: OnBench, find: FindSpot): string | null {
  const [crate, over] = [crateOf(sewing.roll), (): void => noteSewing(bench, null)];
  if (!crate || crate.stands) {
    over();
    return null;
  }
  const { holds, ...plain } = crate.label;
  const roll = boxOf(crate);
  const label: CrateLabel = !roll?.goods || stage.cut.length === 0 ? crate.label
    : nextOf(sewing, stage) ? plain : { ...plain, holds: { kind: GARMENT, parts: noMaterials(), goods: roll.goods, garment: garmentOf(sewing, stage) } };
  return boxDown(crate, label, find, over);
}

/** Call it off. (Where there is no floor for its box, that is one that was put away: whose it is gets it from the PACK page of
 *  their phone.) */
export function callOffSewing(bench: string, find: FindSpot, now = Date.now()): void {
  const had = roomStateHere() ? sewingAt(bench) : null;
  if (!had) return;
  const on = { ...had, stage: stopped(had.sewing, had.stage, now) };
  hand.delete(bench);
  if (!boxOut(bench, on, find)) return;
  // (That it is no whole roll any more is to be on it all the same.)
  atOnce(() => {
    const crate = crateOf(on.sewing.roll);
    if (crate && on.stage.cut.length > 0 && nextOf(on.sewing, on.stage)) {
      const { holds: _, ...label } = crate.label;
      writeCrate(crate.id, label);
    }
    noteSewing(bench, null);
  });
}

/** Why the box of what is done can't be put down yet, by the bench. */
let blocked: ReadonlyMap<string, string> = new Map();
export const sewingBlocked = (bench: string): string | null => blocked.get(bench) ?? null;

/** Put down what is done, and what was on a bench that is gone, once a second (main.ts). `find`: free floor beside a bench. */
export function tendSewing(find: (bench: string) => FindSpot, now = Date.now()): void {
  if (!roomStateHere() || buildRoomId() === '') return;
  const why = new Map<string, string>();
  for (const [bench, on] of sewings()) {
    // (Its roll stands here after all: somebody who was out of touch had moved it, or made something else of it.)
    if (crateOf(on.sewing.roll)?.stands) noteSewing(bench, null);
    else if (!isBench(bench)) callOffSewing(bench, find(bench), now);
    // ⚙️ A machine is done with it, or is gone.
    else if (on.stage.cutter && (!cutBy(on.sewing, on.stage, now)?.now || readAllFurniture().get(on.stage.cutter.id)?.kind !== 'fabric-cutter')) stopCutter(bench, now);
    else if (!nextOf(on.sewing, on.stage)) {
      const not = boxOut(bench, on, find(bench));
      if (not) why.set(bench, not);
    }
  }
  blocked = why;
}
