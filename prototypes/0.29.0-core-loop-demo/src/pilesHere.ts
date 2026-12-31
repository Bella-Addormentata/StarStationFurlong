/**
 * 🧶 Rolls of fabric in this room (rolls.ts): how what a KNITTING MACHINE has made becomes one, where they lie, and what else can be
 * made of them (Dorkmo, 2026-12-31: "maybe we should also allow for fabric to be placed in the storage crates, or directly on a rack,
 * piled on top of other spools of fabric. this way it can be saved and used for garmets later").
 *
 * They go in and out of crates as any goods do. Without a crate they lie on one another in a pile, on the floor or in the bay of a
 * rack: a crate too (crates.ts `pile`), though there is nothing of that to be seen, into which nothing but rolls goes. The pile is
 * gone with the last of them.
 *
 * What is in work at a machine or a bench, or lies there as a rug, is in a box of its own that is made of so much yarn (crates.ts
 * `holds`). So a roll turns into yarn as it goes there, and the yarn into a roll as it comes back, in the same crate: a count
 * by the name of `unrolled` or `rolled`, once, whichever games write it down (as at a bench, benchHere.ts endMake).
 *
 * Pinned by pilesHere.test.ts.
 */

import { moveInto } from './benchHere';
import { managesIt } from './companyStores';
import { boxOf, isPile, madeOf, mayOpen, type Crate, type CrateLabel } from './crates';
import { atOnce, crateCountOf, crateOf, crates, noteCrateCount, tellOfMade, writeCrate } from './cratesDoc';
import { inTurn, isRug, me, movable, moveCargo, newName, putOut, whereToStand, type AtCrate, type FindSpot, type NotOut } from './cratesHere';
import { roomStateHere } from './croupier';
import { goesTo } from './freight';
import type { FurnitureItem } from './furniture';
import { deleteFurnitureItem, writeFurnitureItem } from './furnitureDoc';
import { getIdentityPub } from './keypair';
import { FABRIC, RUG, type Knit } from './knit';
import { goodsOf } from './knitting';
import { noMaterials } from './moduleBuild';
import { buildRoomId } from './moduleBuildDoc';
import { noOre, oreTotal, rollsIn, type OreCount } from './ore';
import { readPack, type Leg } from './orePack';
import type { RollKind } from './rollKinds';
import { knitOn, rollOf } from './rolls';
import { inPaws, rollInPaws } from './spoolHere';
import { alongOut } from './warehouseHere';

const isTheirs = (crate: Crate): boolean => mayOpen(crate.label, getIdentityPub()) || managesIt(crate);
const one = (kind: RollKind): OreCount => ({ ...noOre(), [kind]: 1 });

/** The box that a knit is in: a roll from now on, by itself, that lies where the box stood. */
export function rollUp(id: string): void {
  const crate = crateOf(id);
  const box = crate && boxOf(crate);
  if (!crate || box?.kind !== FABRIC || !box.knit) return;
  const { holds, ...label } = crate.label;
  const roll = one(rollOf(box.knit));
  atOnce(() => {
    noteCrateCount(id, 'rolled', { in: roll, out: madeOf(box) });
    writeCrate(id, { ...label, pile: true });
  });
}

/** Why nothing came of it: the room is still on its way, the roll is not there any more, or not the player's to use, nobody here
 *  knows what is on it, or the pack can't be kept. */
export type NotUnrolled = 'coming' | 'gone' | 'shut' | 'unknown' | 'unsaved';

/** Take one roll out of the player's pack, or out of this crate, for something that is made of it, inside inTurn: a crate with a new
 *  name has what it was made of then. `also` writes down what becomes of that. */
export function unroll(kind: RollKind, from: string | null, also: (box: Pick<Crate, 'id' | 'label'>, knit: Knit) => void, now = Date.now()): NotUnrolled | null {
  if (!roomStateHere() || buildRoomId() === '') return 'coming';
  const [crate, knit] = [from === null ? null : crateOf(from), knitOn(kind)];
  if (from === null ? (readPack()[kind] ?? 0) < 1 : !crate?.stands || (crate.ore[kind] ?? 0) < 1) return 'gone';
  if (crate && !isTheirs(crate)) return 'shut';
  if (!knit) return 'unknown';
  const [goods, roll] = [goodsOf(knit), one(kind)];
  const box = { id: newName(), label: { by: me(), at: now, opens: crate?.label.opens ?? [], holds: { kind: FABRIC, parts: noMaterials(), goods, knit } } satisfies CrateLabel };
  const legs = crate ? [{ id: crate.id, label: crate.label, way: 'out', what: roll, known: (pack: string) => crateCountOf(crate.id, pack), along: alongOut(crate.id, roll) } satisfies Leg] : [];
  return moveInto(box, legs, roll, () => {
    noteCrateCount(box.id, 'unrolled', { in: goods, out: roll });
    also(box, knit);
    if (crate && isPile(crate) && oreTotal(crate.ore) === 1) deleteFurnitureItem(crate.id);
  }) ? null : 'unsaved';
}

/** Lay one out as a rug. Null once it lies there. */
export const layOutRoll = async (kind: RollKind, from: string | null, find: FindSpot): Promise<NotUnrolled | 'no floor' | null> => inTurn(() => {
  const rug: FurnitureItem = { id: newName(), kind: RUG, pos: { x: 0, z: 0 }, rot: 0, movable: true };
  const spot = find(rug);
  if (!spot) return 'no floor';
  return unroll(kind, from, ({ id, label }) => {
    writeCrate(id, label);
    writeFurnitureItem({ ...rug, id, pos: { x: spot.x, z: spot.z }, rot: spot.rot ?? 0 });
  });
});

/** Unravel one: the yarn is in a crate near the player. Null once it is, or why not. */
export const unravel = async (kind: RollKind, from: string | null, find: FindSpot): Promise<NotUnrolled | NotOut | null> => inTurn((): NotUnrolled | NotOut | null => {
  const item = whereToStand(newName(), find);
  if (typeof item === 'string') return item;
  return unroll(kind, from, ({ id, label: { holds: _, ...label } }) => writeCrate(id, label, { ...item, id }));
});

/** Lay a roll out of the pack down where `find` says, on the floor or in the bay of a rack: the first of a new pile. Null once it
 *  lies there, or why not. */
export async function layDown(kind: RollKind, find: FindSpot, at: AtCrate, now = Date.now()): Promise<NotOut | 'gone' | 'unsaved' | null> {
  if ((readPack()[kind] ?? 0) < 1) return 'gone';
  const out = putOut(newName(), { by: me(), at: now, opens: [], pile: true }, find);
  if (typeof out === 'string') return out;
  const moved = await moveCargo(out.id, 'in', kind, 1, at);
  if (moved === 1) return null;
  if (oreTotal(crateOf(out.id)?.ore ?? noOre()) === 0) deleteFurnitureItem(out.id);
  return moved === 'coming' || moved === 'unsaved' ? moved : 'gone';
}

/** The piles here that this roll could go on, by which of them are the player's own first. */
export const pilesFor = (kind: RollKind, at: AtCrate): Crate[] => crates().filter((crate) => crate.stands && isPile(crate) && !goesTo(crate.label) && movable(crate, 'in', kind, at) > 0);

/** The rolls that the player has with them, the one in their paws first. */
export function ownRolls(): RollKind[] {
  const [all, paws] = [rollsIn(readPack()), rollInPaws()];
  return paws ? [paws, ...all.filter((kind) => kind !== paws)] : all;
}

/** A pile that is only just put down is empty for a moment, ms. */
const NEW = 10_000;

/** Once a second (main.ts): what came as a box with a knit in it is a roll, and lies in a pile. A pile without any roll left is gone.
 *  And everybody here gets to know what is on all of them. */
export function tendPiles(now = Date.now()): void {
  if (!roomStateHere() || buildRoomId() === '') return;
  for (const crate of crates()) {
    if (!crate.stands || isRug(crate.id)) continue;
    if (boxOf(crate)?.knit) rollUp(crate.id);
    else if (crate.label.pile && oreTotal(crate.ore) === 0 && Math.abs(now - crate.label.at) > NEW) deleteFurnitureItem(crate.id);
  }
  tellOfMade(inPaws());
}
