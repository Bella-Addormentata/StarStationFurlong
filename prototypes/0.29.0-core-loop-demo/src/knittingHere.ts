/**
 * 🧶 What the KNITTING MACHINES in this room knit (knitting.ts), and for whom.
 *
 * Anybody may use one, with what is in their own pack: that goes into the box of the roll as they begin, a crate of
 * theirs that stands nowhere yet, just as with what is made at a bench (benchHere.ts). The machine does the rest by
 * itself. Once it is done, whoever is in the room, their game puts the box down beside it; and if somebody took the
 * machine away meanwhile, it is a crate with the cotton in it again.
 *
 * Pinned by knittingHere.test.ts.
 */

import { boxDown } from './benchHere';
import { co2Here, takeCo2 } from './co2Here';
import { boxOf, type CrateLabel } from './crates';
import { crateOf, writeCrate } from './cratesDoc';
import { inTurn, me, newName, writeMove, type FindSpot } from './cratesHere';
import { roomStateHere } from './croupier';
import { readAllFurniture } from './furnitureDoc';
import { getIdentityPub } from './keypair';
import { FABRIC, takesOf, type Knit } from './knit';
import { goodsOf, isKnitted, type Knitting } from './knitting';
import { knittingAt, knittings, noteKnitting } from './knittingDoc';
import { noMaterials } from './moduleBuild';
import { buildRoomId } from './moduleBuildDoc';
import { lessOre, oreTotal } from './ore';
import { readPack } from './orePack';

/** Why nothing was begun: the room is still on its way, or is none, the machine is gone, it knits something already, there
 *  is too little in the player's pack, or CO₂ in the tanks, or the pack can't be kept. */
export type NotKnitted = 'coming' | 'gone' | 'busy' | 'lacks' | 'no co2' | 'unsaved';

const isMachine = (id: string): boolean => readAllFurniture().get(id)?.kind === 'knitting-machine';

/** Have a machine knit this. Null once it is at it. */
export async function startKnitting(machine: string, knit: Knit, now = Date.now()): Promise<NotKnitted | null> {
  return inTurn((): NotKnitted | null => {
    if (buildRoomId() === '') return 'coming';
    if (!isMachine(machine)) return 'gone';
    if (knittingAt(machine)) return 'busy';
    const [goods, { co2 }] = [goodsOf(knit), takesOf(knit)];
    if (oreTotal(lessOre(goods, readPack())) > 0) return 'lacks';
    if (co2 > (co2Here() ?? 0)) return 'no co2';
    const box = { id: newName(), label: { by: me(), at: now, opens: [] } satisfies CrateLabel };
    const also = (): void => {
      writeCrate(box.id, box.label);
      noteKnitting(machine, { by: me(), at: now, box: box.id, knit });
      if (co2 > 0) takeCo2(co2, now);
    };
    return writeMove(box, 'in', goods, { also }) ? null : 'unsaved';
  });
}

/** May the player call it off? Whose it is, and who may edit the room. */
export const mayCallOffKnit = ({ by }: Pick<Knitting, 'by'>, editsRoom: boolean): boolean => by.key === getIdentityPub() || editsRoom;

/** Put its box down: with the roll in it, or with what that would have been made of. Why it can't be yet, or null. */
function boxOut(machine: string, one: Knitting, find: FindSpot, done: boolean): string | null {
  const [crate, over] = [crateOf(one.box), (): void => noteKnitting(machine, null)];
  if (!crate || crate.stands) {
    over();
    return null;
  }
  const label = done ? { ...crate.label, holds: { kind: FABRIC, parts: noMaterials(), goods: goodsOf(one.knit), knit: one.knit } } : crate.label;
  return boxDown(crate, label, find, over);
}

/** Call it off: the cotton and the rest are in a crate of whose it is. (Where there is no floor for that, it is one that
 *  was put away: they get it from the PACK page of their phone.) */
export function callOffKnit(machine: string, find: FindSpot): void {
  const one = roomStateHere() ? knittingAt(machine) : null;
  if (one && boxOut(machine, one, find, false)) noteKnitting(machine, null);
}

/** Why the box of what is done can't be put down yet, by the machine. */
let blocked: ReadonlyMap<string, string> = new Map();
export const knitBlocked = (machine: string): string | null => blocked.get(machine) ?? null;

/** What the player has knitted in this room, by the box that it will be in. */
let own: { room: string; all: ReadonlyMap<string, string> } = { room: '', all: new Map() };

/** Put down what is done, once a second (main.ts), and what is new of it for the player: each roll of theirs once, as its
 *  box stands there. `find`: free floor beside a machine. */
export function tendKnitting(find: (machine: string) => FindSpot, now = Date.now()): string[] {
  const room = buildRoomId();
  if (!roomStateHere() || room === '') return [];
  const why = new Map<string, string>();
  for (const [machine, one] of knittings()) {
    if (!isMachine(machine)) callOffKnit(machine, find(machine));
    else if (isKnitted(one, now)) {
      const not = boxOut(machine, one, find(machine), true);
      if (not) why.set(machine, not);
    }
  }
  blocked = why;
  const mine = new Map([...knittings().values()].filter(({ by }) => by.key === getIdentityPub()).map(({ box, knit }) => [box, knit.name]));
  const was = own.room === room ? own.all : new Map<string, string>();
  own = { room, all: mine };
  return [...was].filter(([box]) => !mine.has(box)).flatMap(([box, name]) => {
    const crate = crateOf(box);
    return crate?.stands && boxOf(crate)?.knit ? [`🧶 ${name} is knitted. The roll is in its box beside the machine: lay it out as a rug there, or carry it to where it is to lie.`] : [];
  });
}
