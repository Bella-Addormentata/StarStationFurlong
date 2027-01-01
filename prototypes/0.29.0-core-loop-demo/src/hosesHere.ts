/**
 * 🪢 What a player in a space suit does with a hose (hoseOutside.ts has them do it): fits one between two modules, opens and shuts its valves, sets
 * what goes through it, and takes it off again.
 *
 * It comes out of a crate in the module that they went outside from, and goes back into one there. What became of it is in the records of the two
 * modules that it is on, which may both be others: so the player's pack writes it down first (orePack.ts bookHose), together with what came out of
 * the crate or went in, and the modules follow it over the lines that whoever is outside has to them. What one of them could not be told just then
 * it hears as soon as it is on the line again, or as the player comes in (settleHoses). So whatever comes in between, there is one hose, once.
 * (Two who take the same one off in the same moment, before either could hear of the other, both have it.)
 *
 * Who may edit one of the two modules may fit it, take it off, and shut it; and so may whoever fitted it. A valve that lets something out of a module
 * is opened by who may edit that one.
 *
 * Pinned by hosesHere.test.ts.
 */

import type * as Y from 'yjs';
import { outOfCrates, tookOut } from './benchHere';
import { boxOf, CRATE_LIMIT, isCrate, type Crate, type CrateLabel } from './crates';
import { atOnce, crateCountOf, crateOf, crates, writeCrate } from './cratesDoc';
import { inTurn, isMine, me, newName, whereToStand, type FindSpot, type NotOut } from './cratesHere';
import { letIn } from './companyBooks';
import { goesTo } from './freight';
import { partsToTake } from './handFitHere';
import { hoseRecordsIn, hosesOn, noteHoses } from './hosesDoc';
import { doorHoseId, isOff, pumped, sameEnd, type Carries, type Hose, type HoseEnd, type HoseRecord } from './hoseLine';
import { isJoined } from './hoseSpots';
import { getIdentityPub } from './keypair';
import { buildDoc, buildRoomId } from './moduleBuildDoc';
import { noOre, oreTotal } from './ore';
import { bookHose, hosesBooked, type HoseBook, type Leg } from './orePack';
import { bayWith } from './racksHere';
import { ownerKeyIn } from './roomDeedDoc';
import { noteGiven } from './warehouseHere';

/** One of its modules, with the records of it. */
export interface HoseRoom {
  room: string;
  doc: Y.Doc;
  /** How a change gets there, if it isn't this one: at once, or never. (settleHoses makes up for that.) */
  tell?(change: (doc: Y.Doc) => void): void;
  /** May the player edit it, if it is this one? (editMode.ts) */
  edits?(): boolean;
}

/** Why nothing came of it:
 *  - `coming`: this room is still on its way, or the player has left it since;
 *  - `none`: the hose that they had isn't in its crate any more;
 *  - `taken`: there is one on that port;
 *  - `not yours`: they may edit neither module, or not the one that something would flow out of;
 *  - `gone`: somebody took it off already;
 *  - `open`: what goes through it is set while it is shut;
 *  - `back`: another hose brings the same back;
 *  - `many`, `no floor`: there is no crate for it, and no place for one;
 *  - `unsaved`: their pack can't be kept. */
export type NotHosed = 'coming' | 'none' | 'taken' | 'not yours' | 'gone' | 'open' | 'back' | 'many' | 'no floor' | 'unsaved';

/** The hoses that they could take along, out of the crates here. */
export const hosesToTake = (): string[] => crates().flatMap((crate) => Array.from({ length: partsToTake(crate, 'hose') }, () => crate.id));

/** May the player edit that module? */
export function mayEdit({ room, doc, edits }: Pick<HoseRoom, 'room' | 'doc' | 'edits'>): boolean {
  if (room === buildRoomId()) return edits?.() === true;
  return ownerKeyIn(doc, room) === getIdentityPub() || letIn(doc, room, 'build');
}
/** …and have a hand in this hose? */
export const mayHandle = ({ by }: Pick<Hose, 'by'>, rooms: readonly HoseRoom[]): boolean => by.key === getIdentityPub() || rooms.some(mayEdit);

const A_HOSE = { ...noOre(), hose: 1 };
/** (A clock that is behind another player's is no reason for a change not to stand.) */
const after = (at: number, now: number): number => Math.max(now, at + 1);

function write(is: HoseRecord, rooms: HoseBook['rooms'], at: readonly HoseRoom[], leg?: Leg, also = (): void => {}): boolean {
  const done = bookHose({ rooms, is }, buildRoomId(), leg);
  if (!done) return false;
  atOnce(() => {
    also();
    noteGiven(done.pack, done.all);
  });
  for (const { doc, tell } of at) {
    const note = (its: Y.Doc): void => noteHoses(its, [is]);
    if (tell) tell(note);
    else note(doc);
  }
  return true;
}
/** As those of its modules that can be read have it now, or null once it is off. */
function nowOn({ id }: Pick<Hose, 'id'>, rooms: readonly HoseRoom[]): Hose | null {
  const said = rooms.flatMap(({ doc }) => hoseRecordsIn(doc).filter((one) => one.id === id));
  if (said.length === 0 || said.some(isOff)) return null;
  return said.map((one) => one as Hose).sort((a, b) => b.at - a.at)[0];
}

/** Fit one out of that crate here between two ports: shut, for all three. What it is by then, or why there is none. */
export async function fitHose(crate: string, ends: readonly [HoseEnd, HoseEnd], rooms: readonly [HoseRoom, HoseRoom], now = Date.now()): Promise<Hose | NotHosed> {
  return inTurn((): Hose | NotHosed => {
    if (buildRoomId() === '') return 'coming';
    if (!rooms.some(mayEdit)) return 'not yours';
    if (rooms.some(({ room, doc }, i) => hosesOn(room, doc).some((hose) => hose.ends.some((end) => sameEnd(end, ends[i]))))) return 'taken';
    const from = crateOf(crate);
    const legs = partsToTake(from, 'hose') > 0 ? outOfCrates([from!], A_HOSE) : null;
    if (!legs) return 'none';
    // (In order of when they were fitted, by their names.)
    const hose: Hose = { id: `hose-${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`, at: now, ends, carries: 'all', to: null, by: me() };
    return write(hose, [ends[0].room, ends[1].room], rooms, legs[0], () => tookOut(legs)) ? hose : 'unsaved';
  });
}

/** The crate here that takes it: one of theirs that has a hose in it, or has room, and isn't in a rack. */
function crateFor(): Crate | null {
  const free = crates().filter((crate) => crate.stands && isCrate(crate.id) && isMine(crate) && !crate.label.co && !goesTo(crate.label) && !boxOf(crate) && !crate.label.pile && !bayWith(crate.id) && oreTotal(crate.ore) < CRATE_LIMIT);
  return free.find(({ ore }) => (ore.hose ?? 0) > 0) ?? free[0] ?? null;
}
const NO_PLACE: Readonly<Record<NotOut, NotHosed>> = { coming: 'coming', bare: 'no floor', many: 'many', 'no floor': 'no floor' };

/** Take it off: it is in a crate here then, by that name. */
export async function takeHoseOff(hose: Pick<Hose, 'id'>, rooms: readonly HoseRoom[], find: FindSpot, now = Date.now()): Promise<{ crate: string } | NotHosed> {
  return inTurn((): { crate: string } | NotHosed => {
    if (buildRoomId() === '') return 'coming';
    const is = nowOn(hose, rooms);
    if (!is) return 'gone';
    if (!mayHandle(is, rooms)) return 'not yours';
    const there = crateFor();
    const id = there?.id ?? newName();
    const label: CrateLabel = there?.label ?? { by: me(), at: now, opens: [] };
    const stands = there ? undefined : whereToStand(id, find);
    if (typeof stands === 'string') return NO_PLACE[stands];
    const leg: Leg = { id, label, way: 'in', what: A_HOSE, known: (pack) => crateCountOf(id, pack) };
    const off: HoseRecord = { id: is.id, at: after(is.at, now), off: true };
    return write(off, [is.ends[0].room, is.ends[1].room], rooms, leg, () => { if (stands) writeCrate(id, label, stands); }) ? { crate: id } : 'unsaved';
  });
}

/** Open it to one of its ends, or shut it with null; or set what goes through it. Null once that is so. */
export async function setHose(hose: Pick<Hose, 'id'>, set: { to: 0 | 1 | null } | { carries: Carries }, rooms: readonly HoseRoom[], now = Date.now()): Promise<NotHosed | null> {
  return inTurn((): NotHosed | null => {
    const is = nowOn(hose, rooms);
    if (!is) return 'gone';
    if ('carries' in set) {
      if (is.to !== null) return 'open';
      if (!mayHandle(is, rooms)) return 'not yours';
    } else if (set.to === null) {
      if (!mayHandle(is, rooms)) return 'not yours';
    } else {
      const [from, to] = [is.ends[set.to === 0 ? 1 : 0].room, is.ends[set.to].room];
      const source = rooms.find(({ room }) => room === from);
      if (!source || !mayEdit(source)) return 'not yours';
      const goes = pumped(is.carries, isJoined(from, to));
      const brings = (one: Hose): boolean => one.id !== is.id && one.to !== null && one.ends[one.to].room === from && one.ends[one.to === 0 ? 1 : 0].room === to
        && pumped(one.carries, isJoined(from, to)).some((kind) => goes.includes(kind));
      if (hosesOn(from, source.doc).some(brings)) return 'back';
    }
    return write({ ...is, ...set, at: after(is.at, now) }, [is.ends[0].room, is.ends[1].room], rooms) ? null : 'unsaved';
  });
}

/** What the player's pack knows of the hoses on that module is down in its records: as it comes on the line, and as they come in. */
export function settleHoses(room: string, doc: Y.Doc): void {
  if (room !== '') noteHoses(doc, hosesBooked(room));
}
/** Two modules that can both be read say the same of the hoses between them: what was said last. */
export function agreeOn(a: HoseRoom, b: HoseRoom): void {
  const along = doorHoseId(a.room, b.room);
  for (const [from, to] of [[a, b], [b, a]] as const) {
    const has = new Set(hoseRecordsIn(to.doc).map(({ id }) => id));
    const news = hoseRecordsIn(from.doc).filter((one) => (isOff(one) ? has.has(one.id) || one.id === along : one.ends.some(({ room }) => room === to.room)));
    const note = (doc: Y.Doc): void => noteHoses(doc, news);
    if (!to.tell) note(to.doc);
    else if (needs(to.doc, news)) to.tell(note);
  }
}
/** (Without a call for nothing.) */
function needs(doc: Y.Doc, news: readonly HoseRecord[]): boolean {
  const has = new Map(hoseRecordsIn(doc).map((one) => [one.id, one.at]));
  return news.some(({ id, at }) => at > (has.get(id) ?? -1));
}
/** Those of the module that the player is in. */
export const hosesHere = (): Hose[] => (buildRoomId() === '' ? [] : hosesOn(buildRoomId(), buildDoc()));
