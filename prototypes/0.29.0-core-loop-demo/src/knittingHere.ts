/**
 * 🧶 What the KNITTING MACHINES in this room knit (knitting.ts), and for whom.
 *
 * 🧵 Players put spools of yarn on it by hand, each kind on one of its four places (loadsHere.ts): they are YARN 1 to YARN 4
 * of whatever is knitted. Anybody may use one, with what is on it. That goes into the box of the roll as they begin, a crate
 * of theirs that stands nowhere yet, just as with what is made at a bench (benchHere.ts). The machine does the rest by
 * itself. Once it is done, whoever is in the room, their game puts the roll down beside it (pilesHere.ts); and if somebody took the
 * machine away meanwhile, it is a crate with the yarn in it again.
 *
 * Pinned by knittingHere.test.ts.
 */

import { boxDown, moveInto } from './benchHere';
import { MAX_NAMED, isPile, type CrateLabel } from './crates';
import { crateCountOf, crateOf, writeCrate } from './cratesDoc';
import { inTurn, me, newName, type FindSpot } from './cratesHere';
import { roomStateHere } from './croupier';
import { readAllFurniture } from './furnitureDoc';
import { getIdentityPub } from './keypair';
import { FABRIC, type Loaded, type Pattern, type YarnNo } from './knit';
import { MOST_ON, canKnit, goodsOf, isKnitted, knitOf, type Knitting } from './knitting';
import { onMachine } from './knitterState';
import { knittingAt, knittings, noteKnitting, notePlaces } from './knittingDoc';
import { loadOf, nextLoad } from './loadsDoc';
import { mayTakeOut, putInto, takeOut } from './loadsHere';
import { noMaterials } from './moduleBuild';
import { buildRoomId } from './moduleBuildDoc';
import { lessOre, noOre, oreTotal } from './ore';
import { packRoom, readPack } from './orePack';
import { rollUp } from './pilesHere';
import type { YarnKind } from './yarn';

/** Why a spool stays where it is: the room is still on its way, the machine is gone, or at work, there is nothing to put on, or
 *  as much as it holds, it is somebody else's, the pack is full, or can't be kept. */
export type NotPlaced = 'coming' | 'gone' | 'busy' | 'none' | 'enough' | 'shut' | 'full' | 'unsaved';

/** Put the yarn that the player has in hand on one of the places, as many spools of it as two rolls take at most. What was on it
 *  comes off first, unless it is the same. Null once it is there. */
export async function putSpool(machine: string, no: YarnNo, kind: YarnKind, editsRoom: boolean): Promise<NotPlaced | null> {
  return inTurn((): NotPlaced | null => {
    const why = whyNot(machine);
    if (why) return why;
    const { places, spools } = onMachine(machine);
    const was = places[no];
    const units = Math.min(readPack()[kind] ?? 0, MOST_ON - (spools[kind] ?? 0));
    if (units < 1 && (was === kind || (readPack()[kind] ?? 0) < 1)) return was === kind ? 'enough' : 'none';
    if (was && was !== kind) {
      const off = takeOff(machine, no, editsRoom);
      if (off) return off;
    }
    const also = (): void => notePlaces(machine, places.map((one, i) => (i === no ? kind : one)) as unknown as Loaded);
    if (units < 1) {
      also();
      return null;
    }
    return putInto(machine, { ...noOre(), [kind]: units }, also) ? null : 'unsaved';
  });
}

/** Take off what is on a place, into the pack. Null once it is off. (What is on another place, too, stays
 *  on the machine for that.) */
export const takeSpool = async (machine: string, no: YarnNo, editsRoom: boolean): Promise<NotPlaced | null> => inTurn(() => whyNot(machine) ?? takeOff(machine, no, editsRoom));

function takeOff(machine: string, no: YarnNo, editsRoom: boolean): NotPlaced | null {
  const { places, spools } = onMachine(machine);
  const kind = places[no];
  if (!kind) return 'none';
  const also = (): void => notePlaces(machine, places.map((one, i) => (i === no ? null : one)) as unknown as Loaded);
  if (places.some((one, i) => i !== no && one === kind)) {
    also();
    return null;
  }
  if (!mayTakeOut(machine, editsRoom)) return 'shut';
  if (spools[kind] > packRoom()) return 'full';
  return takeOut(machine, { ...noOre(), [kind]: spools[kind] }, also) ? null : 'unsaved';
}

function whyNot(machine: string): 'coming' | 'gone' | 'busy' | null {
  return buildRoomId() === '' ? 'coming' : !isMachine(machine) ? 'gone' : knittingAt(machine) ? 'busy' : null;
}

/** Why nothing was begun: the room is still on its way, or is none, the machine is gone, it knits something already, there
 *  is too little yarn on it, or the pack can't be kept. */
export type NotKnitted = 'coming' | 'gone' | 'busy' | 'lacks' | 'unsaved';

const isMachine = (id: string): boolean => readAllFurniture().get(id)?.kind === 'knitting-machine';

/** Have a machine knit this out of the yarn that is on it, whoever put that there. Null once it is at it. */
export async function startKnitting(machine: string, pattern: Pattern, now = Date.now()): Promise<NotKnitted | null> {
  return inTurn((): NotKnitted | null => {
    const why = whyNot(machine);
    if (why) return why;
    const { places, spools } = onMachine(machine);
    const [knit, from] = [knitOf(pattern, places), crateOf(loadOf(machine))];
    if (!knit || !from || !canKnit(knit, spools)) return 'lacks';
    const goods = goodsOf(knit);
    // (Whose yarn is in it may open it, too.)
    const { by, opens } = from.label;
    const others = opens === 'all' ? opens : [by, ...opens].filter(({ key }) => key !== me().key).slice(0, MAX_NAMED);
    const box = { id: newName(), label: { by: me(), at: now, opens: others } satisfies CrateLabel };
    const leg = { id: from.id, label: from.label, way: 'out', what: goods, known: (pack: string) => crateCountOf(from.id, pack) } as const;
    return moveInto(box, [leg], goods, () => {
      writeCrate(box.id, box.label);
      noteKnitting(machine, { by: me(), at: now, box: box.id, knit });
      if (oreTotal(lessOre(spools, goods)) === 0) nextLoad(machine);
    }) ? null : 'unsaved';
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
  return boxDown(crate, label, find, () => {
    over();
    if (done) rollUp(crate.id);
  });
}

/** Call it off: the yarn is in a crate of whose it is. (Where there is no floor for that, it is one that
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
    return crate?.stands && isPile(crate) ? [`🧶 ${name} is knitted. The roll lies beside the machine: take it to a SEWING BENCH, lay it on a rack, or lay it out as a rug.`] : [];
  });
}
