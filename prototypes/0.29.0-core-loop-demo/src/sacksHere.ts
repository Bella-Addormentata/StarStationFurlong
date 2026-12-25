/**
 * 🎁 Giving a friend in this room some of the ore and ice in one's pack. It is put into a sack
 * with their name on it, right beside the player, and waits there until they take it. Until
 * then the player can take it back. Nobody else can.
 *
 * As far as the records go a sack is a crate (cratesHere.ts): what goes in or comes out is
 * written in the player's pack first, and the room follows. But it has no panel. A click on it
 * takes out all that fits into the pack, and once it is empty it is gone.
 *
 * One player has one sack at most for each other player in a room, and ever the same one. So a
 * room that people give each other things in for years has no more to remember. And should the
 * two of them take the same thing out of it, without having heard of each other, what is given
 * next makes up for that.
 *
 * Pinned by sacksHere.test.ts, and with several games by cratesRandom.test.ts.
 */

import type { Cargo } from './cargo';
import { isSack, mayOpen } from './crates';
import type { Crate, Named } from './crates';
import { countBy, crateOf, crates, cratesVisit, standOn, writeCrate } from './cratesDoc';
import { isMine, movable, settleCrates, whereToStand, writeMove } from './cratesHere';
import type { AtCrate, FindSpot, NotOut } from './cratesHere';
import { roomStateHere } from './croupier';
import { deleteFurnitureItem } from './furnitureDoc';
import { getPlayerName } from './identity';
import { getIdentityPub } from './keypair';
import { eachOre, lessOre, noOre, oreTotal } from './ore';
import type { OreCount, OreKind } from './ore';
import { packRoom, withPack } from './orePack';
import { forWhom } from './sacks';

/** The player's own sack for this friend, if they ever had one here: it stands there, or was
 *  put away. (On two computers they may have begun one each.) */
export function sackFor(friend: string): Crate | undefined {
  const own = crates().filter((crate) => isSack(crate.id) && isMine(crate) && forWhom(crate.label)?.key === friend);
  return own.find(({ stands }) => stands) ?? own[0];
}

/** Units that the ship around the player can still carry (devices.ts cargoLeft). */
type Left = AtCrate['left'];

/** How many units of one kind the player can give this friend. */
export function givable(friend: string, kind: OreKind, left: Left): number {
  const sack = sackFor(friend) ?? { id: '', label: { by: { key: '', name: '' }, at: 0, opens: [] }, ore: noOre(), owes: noOre(), stands: false };
  return movable(sack, 'in', kind, { left, editsRoom: () => false, back: noOre() });
}

/** Give a friend so much, `most` at most. How many units that came to, or why it didn't. */
export async function give(friend: Named, kind: OreKind, most: number, left: Left, find: FindSpot, now = Date.now()): Promise<number | NotOut | 'unsaved'> {
  const here = cratesVisit();
  // (All is asked once it is this tab's turn at the pack, as for a crate. The player may have
  // gone to another room by then, where the friend is not.)
  return withPack(() => {
    if (cratesVisit() !== here || !roomStateHere()) return 'coming';
    settleCrates();
    const was = sackFor(friend.key);
    const units = Math.min(givable(friend.key, kind, left), most);
    if (units < 1) return 0;
    const id = was?.id ?? `sack-${Math.random().toString(36).slice(2, 12)}`;
    const cargo = { ...noOre(), [kind]: units };
    // (It stays away if all of that only makes up for what came out of it twice.)
    const empty = was !== undefined && oreTotal(was.ore) + oreTotal(lessOre(cargo, was.owes)) === 0;
    const item = was?.stands || empty ? undefined : whereToStand(id, find);
    if (typeof item === 'string') return item;
    // (With what the two of them are called now.)
    const label = { by: { key: getIdentityPub(), name: getPlayerName() }, at: was?.label.at ?? now, opens: [friend] };
    const also = (): void => {
      writeCrate(id, label, item);
      if (was?.stands) standOn(id);
    };
    if (!writeMove({ id, label }, 'in', cargo, { also })) return 'unsaved';
    // (The friend may be faster than the next look.)
    if (!empty) waitingHere().set(id, theyTook({ id, label }));
    return units;
  });
}

/** Of all this as much as there is room for, one kind after the other. */
function thatFits(cargo: Cargo, room: number): OreCount {
  let left = room;
  return eachOre((kind) => {
    const units = Math.min(cargo[kind], left);
    left -= units;
    return units;
  });
}

/** What came out of a sack, and what is still in there. */
export interface OutOfSack {
  took: Cargo;
  rest: Cargo;
}

/** Take out of a sack all that fits into the pack: who it is for, or whose it is. The last of
 *  it takes the sack away. */
export async function takeOut(id: string): Promise<OutOfSack | 'coming' | 'unsaved'> {
  return withPack(() => {
    if (!roomStateHere()) return 'coming';
    settleCrates();
    const sack = crateOf(id);
    if (!sack?.stands || !mayOpen(sack.label, getIdentityPub())) return { took: noOre(), rest: noOre() };
    const took = thatFits(sack.ore, packRoom());
    const rest = lessOre(sack.ore, took);
    const empty = oreTotal(rest) === 0;
    return writeMove(sack, 'out', took, { also: () => { if (empty) deleteFurnitureItem(id); } }) ? { took, rest } : 'unsaved';
  });
}

/** The player's own sacks here that had something in them at the last look, or were given
 *  something since, on which visit, and what the friend had ever taken out of each by then. */
let waiting = { visit: -1, of: new Map<string, number>() };

function waitingHere(): Map<string, number> {
  if (waiting.visit !== cratesVisit()) waiting = { visit: cratesVisit(), of: new Map() };
  return waiting.of;
}

const theyTook = ({ id, label }: Pick<Crate, 'id' | 'label'>): number => oreTotal(countBy(id, (key) => key === forWhom(label)?.key).out);

/** Looked at once a second (main.ts tendBuilds): the friends who took all that the player gave
 *  them, since the last look. */
export function tendSacks(): Named[] {
  if (!roomStateHere()) return [];
  const sacks = crates().filter(({ id, label }) => isSack(id) && mayOpen(label, getIdentityPub()));
  const [full, empty] = [true, false].map((yes) => sacks.filter(({ ore }) => oreTotal(ore) > 0 === yes));
  // (Whoever took the last of it may have been cut off in the middle of that.)
  for (const { id } of empty.filter(({ stands }) => stands)) deleteFurnitureItem(id);
  // (The player may have taken it back themselves, or the rest of it, at another computer too.)
  const before = waitingHere();
  const taken = empty.filter((sack) => theyTook(sack) > (before.get(sack.id) ?? Infinity));
  waiting.of = new Map(full.filter(isMine).map((sack) => [sack.id, theyTook(sack)]));
  return taken.flatMap(({ label }) => forWhom(label) ?? []);
}
