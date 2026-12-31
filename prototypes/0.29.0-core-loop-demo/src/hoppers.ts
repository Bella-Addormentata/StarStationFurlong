/**
 * 🤖📦 A mining robot empties its hopper into the crates in the racks of its own module: aboard a
 * ferry (cargoOrders.ts `dig`), and at an outpost, a module among the rocks that ferries call at
 * (outpost.ts), where the loader robots take them from there.
 *
 * It does as soon as it can't go on digging: its hopper is full, the ship has all it can carry, the
 * rocks are bare, or the ship is on its way back. What it has then stays the same however late
 * somebody looks, so every computer that does it for the robot writes the same: that so much came
 * out of the hopper, by the robot's own pack (robotDigDoc.ts), and that so much was put in a crate by
 * that pack (cratesDoc.ts). Where two that had lost touch put it in different crates, all of that
 * came out of the one hopper, and the robot has to dig it first (`settled`).
 *
 * Only crates that are open to everybody or the module's owner, that aren't sent anywhere, and that
 * stand in a rack: first in one that is marked OUT, and the fullest first, so that one gets full and
 * can go.
 *
 * It works on any module's doc: in the game of whoever is there, or by whoever keeps the gates
 * (gateKeeper.ts). Pinned by hoppers.test.ts.
 */

import type * as Y from 'yjs';
import type { Cargo } from './cargo';
import { CRATE_LIMIT, asCrateCount, boxOf, isCrate, mayOpen, noCount } from './crates';
import type { Crate } from './crates';
import { cratesIn } from './cratesDoc';
import { goesTo } from './freight';
import { layoutIn } from './furnitureDoc';
import { hash53 } from './hash53';
import { ORES, lessOre, moreOre, mostOre, noOre, oreTotal } from './ore';
import type { OreCount } from './ore';
import { asBay } from './racks';
import { hoppersIn, noteTook, tookIn } from './robotDigDoc';
import { plainOwnerKey } from './roomDeedDoc';
import { isOut } from './warehouseDoc';

/** The pack that the robot of a dock puts things in crates by: the same in every game. */
export const packOfRobot = (hopper: string): string => `m${hash53(hopper)}`;

/** The crates that robots fill, in that order. */
export function cratesToFill(doc: Y.Doc): Crate[] {
  const owner = plainOwnerKey(doc);
  const layout = layoutIn(doc);
  const outOf = ({ id }: Crate): boolean | null => {
    const bay = asBay(layout.get(id)?.bay);
    return bay && isOut(doc, bay.rack);
  };
  return cratesIn(doc)
    .filter((crate) => crate.stands && isCrate(crate.id) && !goesTo(crate.label) && outOf(crate) !== null
      && (owner === undefined ? crate.label.opens === 'all' : mayOpen(crate.label, owner)) && oreTotal(crate.ore) < CRATE_LIMIT && !boxOf(crate) && !crate.label.pile)
    .sort((a, b) => Number(outOf(b)) - Number(outOf(a)) || oreTotal(b.ore) - oreTotal(a.ore) || (a.id < b.id ? -1 : 1));
}

const isAny = (ore: OreCount): boolean => ORES.some(({ kind }) => ore[kind] > 0);

/** What went into the crates of a module by one pack. */
function putIn(doc: Y.Doc, pack: string): OreCount {
  const all = [...doc.getMap('crates').entries()].filter(([key]) => key.startsWith('pack:') && key.endsWith(`:${pack}`));
  return all.reduce((sum, [, value]) => moreOre(sum, asCrateCount(value)?.in ?? noOre()), noOre());
}

/** As many units out of a hopper as `room` has for, the scarcest kinds as they come. */
function someOf(ore: OreCount, room: number): OreCount {
  const out = noOre();
  for (const { kind } of ORES) {
    out[kind] = Math.min(ore[kind], room);
    room -= out[kind];
  }
  return out;
}

/** The robots of a module put what is in their hoppers in its crates, those that can't go on
 *  digging. Is there more than before to keep in the book (robotDigDoc.ts tendRobotDig)? */
export function emptyHoppers(doc: Y.Doc, now = Date.now()): boolean {
  let any = false;
  const crates = cratesToFill(doc).map(({ id, ore }) => ({ id, room: CRATE_LIMIT - oreTotal(ore) }));
  doc.transact(() => {
    for (const { doing, ore, hopper } of hoppersIn(doc, now)) {
      const pack = packOfRobot(hopper);
      const took = tookIn(doc, hopper, pack);
      const settled = mostOre(took, putIn(doc, pack));
      if (isAny(lessOre(settled, took))) {
        noteTook(doc, hopper, pack, settled, now);
        any = true;
        continue; // (what is in the hopper is less than that by now)
      }
      if (doing === 'digging' || doing === 'coming' || doing === 'idle' || oreTotal(ore) === 0) continue;
      let left = ore;
      for (const crate of crates) {
        const some = someOf(left, crate.room);
        if (!isAny(some)) continue;
        put(doc, crate.id, pack, some);
        crate.room -= oreTotal(some);
        left = lessOre(left, some);
      }
      const out = lessOre(ore, left);
      if (!isAny(out)) continue;
      noteTook(doc, hopper, pack, moreOre(took, out), now);
      any = true;
    }
  });
  return any;
}

function put(doc: Y.Doc, crate: string, pack: string, ore: Cargo): void {
  const key = `pack:${crate}:${pack}`;
  const crates = doc.getMap('crates');
  const { in: into, out } = asCrateCount(crates.get(key)) ?? noCount();
  crates.set(key, { in: moreOre(into, ore), out, by: plainOwnerKey(doc) ?? '' });
}

/** Will there be room for more in the crates here, once a hopper is full? */
export const hasCratesToFill = (doc: Y.Doc): boolean => cratesToFill(doc).length > 0;
