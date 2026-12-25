/**
 * 🗄️ The drawers under a bunk bed: there are two, and each is whose claims it. So a guest has a
 * place of their own in a friend's station, for ore and ice. Only they can open it. Others can
 * put something in for them, and they hear of that.
 *
 * As far as the records go a drawer is a crate (cratesHere.ts), and its label says under which
 * bed it is (cratesDoc.ts). A player has one at most in each room, and ever the same one: as
 * they claim another, all that is in it moves there. When its bed goes, or who may edit the
 * room frees it for somebody else, it is put away with what is in it, and that stays theirs.
 * They claim another then, or take it out on the PACK page of their phone (packApp.ts).
 *
 * Pinned by drawersHere.test.ts, and with several games by cratesRandom.test.ts.
 */

import type { Cargo } from './cargo';
import { DRAWERS, berthOf, isDrawer } from './crates';
import type { Crate } from './crates';
import { atOnce, crateOf, crates, cratesVisit, drawerAt, hasBerth, putBy, writeCrate } from './cratesDoc';
import { isMine, me, settleCrates, takeAll } from './cratesHere';
import type { OutOf } from './cratesHere';
import { roomStateHere } from './croupier';
import { readAllFurniture } from './furnitureDoc';
import { getIdentityPub } from './keypair';
import { leastOre, lessOre, moreOre, noOre, oreTotal } from './ore';

/** The player's own here: one under a bed first, then any with something in it. (On two
 *  computers they may have begun one each.) */
export function ownDrawers(): Crate[] {
  const own = crates().filter((crate) => isDrawer(crate.id) && isMine(crate));
  const [under, away] = [true, false].map((yes) => own.filter(({ stands }) => stands === yes));
  const isEmpty = ({ ore, owes }: Crate): boolean => oreTotal(ore) + oreTotal(owes) === 0;
  return [...under, ...away.filter((one) => !isEmpty(one)), ...away.filter(isEmpty)];
}

/** The drawer that nobody has, of the bed that is nearest to this spot; null: there is none. */
export function freeDrawerNear({ x, z }: { x: number; z: number }): string | null {
  const beds = [...readAllFurniture()].filter(([, { kind }]) => kind === 'bunk-bed');
  const far = ([, at]: (typeof beds)[number]): number => Math.hypot(at.x - x, at.z - z);
  return beds.sort((a, b) => far(a) - far(b)).flatMap(([bunk]) => DRAWERS.map((no) => berthOf(bunk, no))).find((berth) => !drawerAt(berth)) ?? null;
}

/** Claim one that nobody has: the player's own is this one from now on, with all that is in
 *  it. Null, or why not: the room is still on its way, or somebody was faster or took the bed
 *  away. */
export function claimDrawer(berth: string, now = Date.now()): 'coming' | 'taken' | null {
  if (!roomStateHere()) return 'coming';
  // (It may be that the room lost theirs, or never heard of it.)
  settleCrates(now);
  if (!hasBerth(berth) || drawerAt(berth)) return 'taken';
  const was = ownDrawers().at(0);
  atOnce(() => {
    if (was?.stands) leave(was);
    writeCrate(was?.id ?? `drawer-${Math.random().toString(36).slice(2, 12)}`, { ...was?.label, by: me(), at: now, opens: [], berth });
  });
  return null;
}

/** Nobody has this one from now on: nor whoever claimed it at the same time and was late, but
 *  for claiming it anew. */
function leave({ label: { berth } }: Crate): void {
  for (const { id, label: { berth: at, ...label } } of crates()) if (isDrawer(id) && at === berth) writeCrate(id, label);
}

/** May the player have it be nobody's again? Their own once it is empty, and somebody else's
 *  if they may edit the room. */
export const mayFree = (drawer: Crate, editsRoom: boolean): boolean => drawer.stands && (isMine(drawer) ? oreTotal(drawer.ore) === 0 : editsRoom);

export function freeDrawer(id: string, editsRoom: boolean): void {
  const drawer = crateOf(id);
  if (drawer && roomStateHere() && mayFree(drawer, editsRoom)) atOnce(() => leave(drawer));
}

/** Take all that fits into the pack out of the player's own, wherever it is. */
export const emptyDrawer = (id: string): Promise<OutOf | 'coming' | 'unsaved'> => takeAll(id, (crate) => isDrawer(id) && isMine(crate));

/** What a player hears of their drawer: others have put `more` in, or it was put `away` with
 *  this in it. */
export type DrawerNews = { more: Cargo } | { away: Cargo };

/** On which visit they were told that it was put away. */
let toldAway = -1;

/** Looked at once a second (main.ts tendBuilds): what is new about it since they last heard of
 *  it. That it was put away they hear once a visit. */
export function tendDrawer(): DrawerNews | null {
  const drawer = roomStateHere() ? ownDrawers().at(0) : undefined;
  if (!drawer) return null;
  const { id, label, ore, stands } = drawer;
  if (!stands) {
    if (oreTotal(ore) === 0 || toldAway === cratesVisit()) return null;
    toldAway = cratesVisit();
    return { away: ore };
  }
  toldAway = -1;
  // By who it was: one may have taken some of theirs back, and another put more in.
  const [put, seen] = [putBy(id), label.seen ?? {}];
  put.delete(getIdentityPub());
  const was = (key: string): Cargo => seen[key] ?? noOre();
  if ([...put].every(([key, now]) => oreTotal(lessOre(now, was(key))) + oreTotal(lessOre(was(key), now)) === 0)) return null;
  writeCrate(id, { ...label, seen: Object.fromEntries(put) });
  const more = leastOre([...put].reduce<Cargo>((sum, [key, now]) => moreOre(sum, lessOre(now, was(key))), noOre()), ore);
  return oreTotal(more) > 0 ? { more } : null;
}
