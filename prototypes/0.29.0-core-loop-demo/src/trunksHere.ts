/**
 * 🧰 The trunk in a room: it is the room's, and everybody finds the same in it, tools, outfits
 * to put on, and a tray that players share for ore and ice. Anybody may put something into that,
 * and take out again whatever they put in themselves, at any time. Who may edit the room can let
 * players they name take out all the rest, too, or everybody.
 *
 * As far as the records go that tray is a crate (cratesHere.ts), called after the room and the
 * trunk (crates.ts trunkIdOf), which is there from the first use on. When the trunk goes, it is
 * put away with what is in it, and players take theirs out on the PACK page of their phone
 * (packApp.ts), or once that trunk is back.
 *
 * 🔧 The tools that players made lie in a trunk, too (tools.ts). Each is still in its box, a crate of whoever made it that
 * stands nowhere: so what it is made of is there once, and it can be taken out again. All tools in the trunks of a room
 * count for everybody who makes something there.
 *
 * Pinned by trunksHere.test.ts, and with several games by cratesRandom.test.ts.
 */

import type { Cargo } from './cargo';
import { THE_ROOM, berthOf, isShared, isTrunk, opened, trunkIdOf } from './crates';
import type { Crate, Named } from './crates';
import { crateOf, crates, cratesVisit, noteLets, noteThings, thingsNoted, trunkWith, writeCrate } from './cratesDoc';
import { forMe, ownIn, takeAll } from './cratesHere';
import type { OutOf } from './cratesHere';
import { roomStateHere } from './croupier';
import { readAllFurniture } from './furnitureDoc';
import { asThings, slotFor, thingsOf } from './items';
import type { ItemDef, Things } from './items';
import { buildRoomId } from './moduleBuildDoc';
import { leastOre, moreOre, noOre, oreTotal } from './ore';
import type { MadeTool, Tools } from './tools';

/** The tray in this trunk, whether it was ever used or not. Null where the room has no name of
 *  its own to know it by, as in no room at all: nothing can go in there. */
export function trunkAt(piece: string): Crate | null {
  const room = buildRoomId();
  if (room === '') return null;
  const id = trunkIdOf(room, piece);
  return crateOf(id) ?? { id, label: { by: THE_ROOM, at: 0, opens: [], berth: berthOf(piece, 0) }, ore: noOre(), owes: noOre(), stands: true };
}

/** The same, for whoever uses it now: from then on it has its label, which is the same whoever
 *  that is. */
export function useTrunk(piece: string): Crate | null {
  const trunk = trunkAt(piece);
  if (trunk && roomStateHere() && !crateOf(trunk.id)) writeCrate(trunk.id, trunk.label);
  return trunk;
}

/** Who may take out whatever is in it, beside whoever put it in: nobody, everybody, or one more
 *  player, or one fewer. It is for who may edit the room to say. */
export function letTake(piece: string, who: 'nobody' | 'all' | Named, editsRoom: boolean): void {
  const trunk = editsRoom && roomStateHere() ? useTrunk(piece) : null;
  if (trunk) noteLets(trunk.id, opened(trunk.label.opens, who));
}

/** What the player themselves put in there, as far as it is still in it. */
export const ownInTrunk = ({ id, ore }: Crate): Cargo => leastOre(ore, ownIn(id));

/** Take out what is for the player, as much as fits into their pack, of one that was put away,
 *  too, 📚 or of a bookshelf (shelfHere.ts). */
export const emptyTrunk = (id: string): Promise<OutOf | 'coming' | 'unsaved'> => takeAll(id, () => isShared(id));

/** The trays of trunks that are gone, 📚 and the bookshelves, each with what is in it for the player. */
export const trunksAway = (isOne = isShared): Crate[] =>
  crates().filter(({ id, stands }) => isOne(id) && !stands).map((trunk) => ({ ...trunk, ore: forMe(trunk) })).filter(({ ore }) => oreTotal(ore) > 0);

/** To look at once a second (main.ts tendBuilds): what is for the player in such ones that were put
 *  away. They hear of it once a visit. */
export function tendAway(isOne: (id: string) => boolean): () => Cargo | null {
  /** On which visit they were told of those. */
  let told = -1;
  return () => {
    const away = roomStateHere() ? trunksAway(isOne) : [];
    if (away.length === 0) {
      told = -1;
      return null;
    }
    if (told === cratesVisit()) return null;
    told = cratesVisit();
    return away.map(({ ore }) => ore).reduce(moreOre);
  };
}
export const tendTrunks = tendAway(isTrunk);

/** The tools and outfits in a trunk, slot by slot. */
export const thingsIn = (piece: string): Things => asThings(thingsNoted(piece));

/** Put one more in (the DEV menu does). Which slot that is, or null: there is none left for a
 *  tool, or for an outfit. */
export function addThing(piece: string, { id, kind }: ItemDef): number | null {
  const things = thingsIn(piece);
  const slot = roomStateHere() ? slotFor(things, kind) : null;
  if (slot !== null) noteThings(piece, things.map((there, i) => (i === slot ? id : there)));
  return slot;
}

// ── 🔧 Tools ─────────────────────────────────────────────────────────────────

/** The tools in this trunk that players made, with the crate that each is still in. */
export const madeToolsIn = (piece: string): Array<{ kind: MadeTool; crate: Crate }> =>
  crates().filter((crate) => trunkWith(crate) === piece).map((crate) => ({ kind: crate.label.holds!.kind as MadeTool, crate }));

const trunksHere = (): string[] => [...readAllFurniture()].filter(([, { kind }]) => kind === 'storage-trunk').map(([id]) => id);

/** All the tools that there are in this room. */
export const toolsHere = (): Tools =>
  new Set(trunksHere().flatMap((piece) => [...thingsOf(thingsIn(piece), 'tool').map(({ def }) => def.id), ...madeToolsIn(piece).map(({ kind }) => kind)]));

/** The trunk that a tool like this goes into: the first one here, 'have' if there is one like it in the room already, or
 *  null where there is no trunk. */
export function trunkFor(tool: MadeTool): string | 'have' | null {
  return toolsHere().has(tool) ? 'have' : trunksHere()[0] ?? null;
}
