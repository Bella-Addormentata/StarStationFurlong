import type * as Y from 'yjs';
import { describe, expect, it } from 'vitest';
import { SITES } from './digSites';
import { awaitsDigEntry, digEntry, digStayOf } from './digStop';
import { addCrate, iron, label, rooms } from './loaderTestKit';
import { ROCK_DAY_MS } from './oreRocks';
import { digCheckpoint, goCheckpoint, routeFlightAt, startCheckpoint } from './pilotRoute';
import type { RouteFlight } from './pilotRoute';
import { tendRobotDigIn } from './robotDigDoc';
import { SITE_SLOT } from './shipRoute';
import type { DigCheckpoint, RouteCheckpoint, RouteStop, ShipRoute } from './shipRoute';
import { siteAt } from './stations';

const [SEC, MIN] = [1000, 60_000];
const SOV = 'planet-sovereign';
/** The morning of a day, for all the rocks of one. */
const T0 = Math.ceil(1_800_000_000_000 / ROCK_DAY_MS) * ROCK_DAY_MS;
const THERE = SITES.ring.travelMs;

const HOME: RouteStop = { stationId: 'st-0', name: 'Home', planetId: SOV, orbitSlot: 0, waitSecs: 60, berth: { roomId: 'home', farDoor: 'x+', anyGate: true } };
const route = (more: Partial<RouteStop> = {}, over: Partial<ShipRoute> = {}): ShipRoute => ({
  stops: [HOME, { stationId: siteAt('ring', SOV), name: 'The Silent Ring', planetId: SOV, orbitSlot: SITE_SLOT, site: 'ring', waitSecs: 60, load: 'dig', ...more }],
  shape: 'backAndForth', shipPort: 'x-', robotDockId: 'captain', startedAt: T0, startStop: 0, ...over,
});
const startOf = (r: ShipRoute, pilot: 'robot' | 'person' = 'robot') => startCheckpoint(r, { at: T0, pilot, fuel: 1e6 })!;
const flightAt = (r: ShipRoute, all: readonly RouteCheckpoint[], now: number): RouteFlight => routeFlightAt(r, all, null, now, 1e6)!;

/** The ferry's module, with so many mining robots. */
function ferry(robots: number, ore?: string): Y.Doc {
  const { ship: { doc } } = rooms();
  for (let i = 0; i < robots; i++) {
    doc.getMap('furniture').set(`dock-${i}`, { kind: 'charging-dock', x: i, z: 1, rot: 0, movable: true });
    doc.getMap('robot').set(`cfg:dock-${i}`, { routine: 'dig', ...(ore && { ore }) });
  }
  return doc;
}
const entryAt = (doc: Y.Doc, r: ShipRoute, all: readonly RouteCheckpoint[], now: number): DigCheckpoint | null =>
  digEntry({ doc, route: r, checkpoints: all, flight: flightAt(r, all, now), now });

describe('how long a ferry digs', () => {
  const r = route();
  const s = startOf(r);
  const [arrives, flying] = [s.arriveAt, s.departAt + 10 * SEC];

  it('is written down on the way there: till the hopper of its robot is full', () => {
    const doc = ferry(1);
    const dig = entryAt(doc, r, [s], flying)!;
    expect(dig).toMatchObject({ kind: 'dig', legSeq: 1, at: flying, stayStart: arrives, until: arrives + 50 * MIN, pilot: 'robot' });
    expect(flightAt(r, [s, dig], arrives + SEC).departsAt).toBe(dig.departAt);
    // And once. (The robots' book is open from then on, robotDigDoc.ts.)
    tendRobotDigIn(doc, digStayOf(r, flightAt(r, [s, dig], flying)), flying);
    expect(entryAt(doc, r, [s, dig], flying + SEC)).toBeNull();
    expect(entryAt(doc, r, [s, dig], arrives + MIN)).toBeNull();
  });

  it('is till the ship can carry no more, with crates to empty them into', () => {
    const doc = ferry(1);
    addCrate({ room: 'ferry', doc }, 'crate-a', label(undefined, { opens: 'all' }), iron(0), 'rack-s:0');
    addCrate({ room: 'ferry', doc }, 'crate-b', label(undefined, { opens: 'all' }), iron(20), 'rack-s:1');
    // One hopper is the most that can be foretold; it is emptied then, and the robot digs on.
    const dig = entryAt(doc, r, [s], flying)!;
    expect(dig.until).toBeGreaterThan(arrives + 50 * MIN);
    expect(dig.until).toBeLessThan(arrives + 51 * MIN);
  });

  it('is no longer than its owner says', () => {
    const short = route({ longest: 600 });
    expect(entryAt(ferry(1), short, [s], flying)!.until).toBe(arrives + 10 * MIN);
  });

  it('is the minimum wait where there is nothing to dig, or nobody who does', () => {
    for (const doc of [ferry(0), ferry(1, 'anorthite')]) {
      expect(entryAt(doc, r, [s], flying)).toMatchObject({ until: arrives, departAt: flightAt(r, [s], arrives + SEC).departsAt });
    }
  });

  it('is written anew when somebody aboard gives the robot another job, on the way or there', () => {
    const doc = ferry(1);
    const dig = entryAt(doc, r, [s], flying)!;
    doc.getMap('robot').set('cfg:dock-0', { routine: 'idle' });
    expect(entryAt(doc, r, [s, dig], flying + SEC)).toMatchObject({ until: arrives });
    const now = arrives + 5 * MIN;
    const ends = entryAt(doc, r, [s, dig], now)!;
    expect(ends.departAt).toBeGreaterThan(now);
    expect(ends.departAt).toBeLessThanOrEqual(now + 2 * MIN);
    expect(entryAt(doc, r, [s, ends], now + SEC)).toBeNull();
  });

  it('is left to whoever departs by hand, and to the rules of any other stop', () => {
    expect(entryAt(ferry(1), r, [startOf(r, 'person')], flying)).toBeNull();
    expect(entryAt(ferry(1), route({ load: 'waiting' }), [s], flying)).toBeNull();
    // On its way home.
    const dig = entryAt(ferry(1), r, [s], flying)!;
    expect(entryAt(ferry(1), r, [s, dig], dig.departAt + SEC)).toBeNull();
    // It casts off already.
    expect(entryAt(ferry(0), r, [s, dig], dig.departAt - SEC)).toBeNull();
  });

  it('is waited for at the gate that it left, until somebody wrote it', () => {
    const f = flightAt(r, [s], flying);
    expect(awaitsDigEntry(r, [s], f)).toBe(true);
    expect(awaitsDigEntry(r, [s, digCheckpoint(r, 1, { at: flying, stayStart: arrives, until: arrives, pilot: 'robot' })!], f)).toBe(false);
    expect(awaitsDigEntry(route({ load: 'waiting' }), [s], f)).toBe(false);
    expect(awaitsDigEntry(r, [s], flightAt(r, [s], T0 + SEC))).toBe(false);
    expect(awaitsDigEntry(r, [s], flightAt(r, [s], arrives + SEC))).toBe(false);
  });
});

describe('its time among the rocks', () => {
  const r = route();
  const s = startOf(r);

  it('goes by its timetable: from its arrival until it leaves, and not at the station', () => {
    const stays = (now: number) => digStayOf(r, flightAt(r, [s], now));
    expect(stays(T0 + SEC)).toBeNull();
    expect(stays(s.departAt + SEC)).toEqual({ site: 'ring', from: s.arriveAt });
    expect(stays(s.arriveAt + SEC)).toEqual({ site: 'ring', from: s.arriveAt });
    const { departsAt, arrivesAt } = flightAt(r, [s], s.arriveAt + SEC);
    expect(stays(departsAt! + SEC)).toEqual({ site: 'ring', until: departsAt });
    // Back home, its keepers may only see now that it has left.
    expect(stays(arrivesAt! + SEC)).toEqual({ site: 'ring', until: arrivesAt! - THERE });
  });

  it('ends when a person at the helm takes off', () => {
    const now = s.arriveAt + 70 * SEC;
    const go = goCheckpoint(r, 1, { at: now, stayStart: s.arriveAt })!;
    const f = flightAt(r, [s, go], now + SEC);
    expect(f.status).toBe('in-flight');
    expect(digStayOf(r, f)).toEqual({ site: 'ring', until: f.departedAt });
  });
});
