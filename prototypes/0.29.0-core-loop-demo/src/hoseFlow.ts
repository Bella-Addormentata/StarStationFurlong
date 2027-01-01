/**
 * 🪢 What goes through the hoses that players in space suits fitted between two modules (hosesHere.ts): with a valve open, fuel, water and CO₂ go from
 * the one module's tanks into the other's by themselves, for as long as there is some there that may go out, and room for it here. (Of modules that
 * are joined for good only fuel does, over a hose that is for nothing else: what else they have together over it is in pipes.ts.)
 *
 * The game of somebody who is in either of the two sees to it, once a second (main.ts tendBuilds), over a line of its own to the other: a bit
 * every few seconds. It is counted as over the hose at a door (hoseHere.ts), the player's pack first, and both modules' records after that. So
 * nothing goes through it while nobody is in one of the two. Out of a module goes what somebody who may edit it could fill cans with: whoever opened
 * the valve may do that, and the others' games do it for them.
 *
 * Of several games one does it: each time it writes that down in the records of both modules, and the others look on for as long as that goes on,
 * and only take over when it stops. Where nothing more can go, they hang up, and look again a good while later.
 *
 * Pinned by hoseFlow.test.ts.
 */

import type * as Y from 'yjs';
import type { Cargo } from './cargo';
import { settleCo2 } from './co2Here';
import { atOnce, cratesVisit } from './cratesDoc';
import { inTurn, knownParts, noteParts } from './cratesHere';
import { moduleUnderWayIn, routeRulesTanksIn } from './ferryDoc';
import type { Fluid } from './gasCan';
import { tanksFor } from './gasCanHere';
import { MAX_GATE_ROOMS, type GateLink } from './gateLink';
import { bringOver, partsOf } from './hoseHere';
import { endOn, pumped, type Hose, type Piped } from './hoseLine';
import { strokeKey } from './hosesDoc';
import { agreeOn, hosesHere, settleHoses } from './hosesHere';
import { hoseModules, isJoined, isOnBoth, spotsAt } from './hoseSpots';
import { buildDoc, buildRoomId } from './moduleBuildDoc';
import { noOre } from './ore';
import { pour } from './orePack';
import { PROPELLANTS, capacityOf } from './propellants';
import { refoldFuel } from './shipDoc';
import { shipTanks } from './shipTanks';
import { co2ToSpare, fluidsIn, tanksThere, toSpare, waterToSpare } from './tanksTold';

/** As much of each goes at a time… */
export const A_STROKE: Readonly<Record<Piped, number>> = { fuel: 60, water: 5, carbondioxide: 5 };
/** …so often, ms. */
export const EVERY_MS = 8_000;
/** So much longer than that, at most, a game waits that isn't the one that did it last… */
const OTHERS_MS = 12_000;
/** …and so long until it looks again where nothing could go. */
export const REST_MS = 60_000;
/** So long it waits for the other module to answer. */
const CALLS_MS = 25_000;

const isPropellant = (kind: Fluid): boolean => PROPELLANTS.some((one) => one === kind);

/** How much of it could go out of this module into the one of that doc, or with `comes` out of that one into this. */
export function canGo(what: Piped, comes: boolean, doc: Y.Doc): number {
  const parts = partsOf(what);
  const there = tanksThere(doc);
  // (🚏 While a timetable flies on a ship's tanks, or it is on its way, nothing goes in or out.)
  if (!there || moduleUnderWayIn(doc) || (parts.some(isPropellant) && routeRulesTanksIn(doc))) return 0;
  const here = parts.map(tanksFor);
  const fuel = toSpare(doc);
  const spare = (kind: Fluid): number => (kind === 'water' ? waterToSpare(doc) : kind === 'carbondioxide' ? co2ToSpare(doc) : fuel[kind]);
  return Math.max(0, Math.floor(Math.min(...here.map(({ kind, out, room }) => (comes ? Math.min(spare(kind), room) : Math.min(out, there.find((one) => one.kind === kind)?.room ?? 0))))));
}

export interface HoseFlowDeps {
  /** Is the player in a module with all of its records here, and not on the title any more? */
  isIn(): boolean;
  /** A pass for another module of the station, where this game has one. */
  passFor(roomId: string): string | undefined;
  /** Lines to other rooms, for this alone. */
  link: Pick<GateLink, 'want' | 'state' | 'doc' | 'write'>;
  random?: () => number;
}

/** What a game knows of one that is open. */
interface Watch {
  /** What was last written down of it going, and that it is this game that did it. */
  stroke: string;
  mine: boolean;
  /** When to look at it next, and since when it calls the other module for that. */
  next: number;
  calls: number | null;
}

const strokeIn = (doc: Y.Doc, id: string): string => JSON.stringify(doc.getMap('hoses').get(strokeKey(id)) ?? null);
/** (It only has to be another one each time.) */
const nextStroke = (doc: Y.Doc, id: string): number => {
  const was = doc.getMap('hoses').get(strokeKey(id));
  return typeof was === 'number' && Number.isSafeInteger(was) ? was + 1 : 1;
};

export interface HoseFlow {
  /** Once a second. `now` is of a clock that nobody sets. */
  tend(now?: number): void;
}

export function createHoseFlow({ isIn, passFor, link, random = Math.random }: HoseFlowDeps): HoseFlow {
  let watched = { visit: -1, all: new Map<string, Watch>() };
  let busy = false;
  let wanted = '';

  const want = (rooms: ReadonlyArray<{ roomId: string; address: string }>): void => {
    const key = rooms.map(({ roomId }) => roomId).join('|');
    if (key === wanted) return;
    wanted = key;
    link.want(rooms);
  };

  /** Those of this module that are open, reach the other one now, and could carry something there. */
  const open = (): Array<{ hose: Hose; far: string; comes: boolean; goes: readonly Piped[] }> => {
    const room = buildRoomId();
    const hoses = hosesHere().filter(({ to }) => to !== null);
    if (hoses.length === 0) return [];
    const spot = spotsAt(hoseModules(room));
    return hoses.flatMap((hose) => {
      const own = endOn(hose, room)!;
      const far = hose.ends[own === 0 ? 1 : 0].room;
      const goes = pumped(hose.carries, isJoined(room, far));
      return goes.length > 0 && isOnBoth(hose, spot) ? [{ hose, far, comes: hose.to === own, goes }] : [];
    });
  };

  /** Let some of it through. Of how many things that was, or null where the player left meanwhile. */
  const stroke = async (hose: Hose, far: string, comes: boolean, goes: readonly Piped[]): Promise<number | null> => {
    const gone = await inTurn((): number | null => {
      settleCo2();
      const [room, doc] = [buildRoomId(), link.doc(far)];
      const is = hosesHere().find(({ id }) => id === hose.id);
      if (!doc || room === '' || !is || is.at !== hose.at) return null;
      const some = goes.map((kind) => ({ kind, units: Math.min(A_STROKE[kind], canGo(kind, comes, doc)) })).filter(({ units }) => units >= 1);
      if (some.length === 0) return 0;
      const parts = some.flatMap(({ kind, units }) => partsOf(kind).map((part) => ({ part, units })));
      const cargo: Cargo = { ...noOre(), ...Object.fromEntries(parts.map(({ part, units }) => [part, units])) };
      const [own, its] = [{ room, known: knownParts }, { room: far, known: (pack: string) => fluidsIn(doc, pack) }];
      const all = pour(cargo, ...(comes ? [its, own] as const : [own, its] as const));
      if (!all) return 0;
      const n = nextStroke(buildDoc(), hose.id);
      atOnce(() => {
        noteParts(all.pack, comes ? all.to : all.from);
        if (parts.some(({ part }) => isPropellant(part))) refoldFuel(capacityOf(shipTanks()));
        buildDoc().getMap('hoses').set(strokeKey(hose.id), n);
      });
      if (parts.some(({ part }) => part === 'carbondioxide')) settleCo2();
      void link.write(far, (its) => { its.getMap('hoses').set(strokeKey(hose.id), n); return true; });
      return parts.length;
    });
    if (gone === 'coming' || gone === null) return null;
    if (gone > 0) await bringOver({ roomId: far, write: (change) => link.write(far, change) });
    return gone;
  };

  const step = (now: number): Promise<unknown> | undefined => {
    if (!isIn()) {
      want([]);
      return undefined;
    }
    const visit = cratesVisit();
    // (Nobody is called in another room for what was open in the last one: main.ts has hung up.)
    if (watched.visit !== visit) [watched, wanted] = [{ visit, all: new Map() }, ''];
    settleHoses(buildRoomId(), buildDoc());
    const all = open();
    for (const id of [...watched.all.keys()]) if (!all.some(({ hose }) => hose.id === id)) watched.all.delete(id);
    const due: typeof all = [];
    for (const one of all) {
      const { id } = one.hose;
      const is = strokeIn(buildDoc(), id);
      const was = watched.all.get(id);
      // (A moment after they came in, or it was opened: maybe somebody is at it already.)
      if (!was) watched.all.set(id, { stroke: is, mine: false, next: now + 2_000 + random() * 3_000, calls: null });
      else if (was.stroke !== is) watched.all.set(id, { stroke: is, mine: false, next: now + EVERY_MS + 2_000 + random() * OTHERS_MS, calls: null });
      else if (now >= was.next) due.push(one);
    }
    const rooms = [...new Set(all.filter(({ hose }) => { const one = watched.all.get(hose.id)!; return one.mine || now >= one.next; }).map(({ far }) => far))]
      .flatMap((roomId) => { const address = passFor(roomId); return address ? [{ roomId, address }] : []; }).slice(0, MAX_GATE_ROOMS);
    want(rooms);
    for (const { hose, far, comes, goes } of due) {
      const one = watched.all.get(hose.id)!;
      const rest = (): void => { Object.assign(one, { mine: false, next: now + REST_MS + random() * OTHERS_MS, calls: null }); };
      const doc = link.doc(far);
      if (!doc) {
        one.calls ??= now;
        if (!rooms.some(({ roomId }) => roomId === far) || link.state(far) === 'failed' || now - one.calls > CALLS_MS) rest();
        continue;
      }
      agreeOn({ room: buildRoomId(), doc: buildDoc() }, { room: far, doc, tell: (change) => void link.write(far, (its) => { change(its); return true; }) });
      return stroke(hose, far, comes, goes).then((units) => {
        if (units === null) return;
        if (units < 1) rest();
        else Object.assign(one, { stroke: strokeIn(buildDoc(), hose.id), mine: true, next: now + EVERY_MS, calls: null });
      });
    }
    return undefined;
  };

  return {
    tend(now = performance.now()) {
      if (busy) return;
      const does = step(now);
      if (!does) return;
      busy = true;
      void does.catch((err) => console.warn('[hose] nothing went through it:', err)).finally(() => { busy = false; });
    },
  };
}
