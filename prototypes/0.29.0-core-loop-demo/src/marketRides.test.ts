// marketRides.ts: what an entry on the market's board says of a ride that somebody asks for, or offers, and who can go
// with whom by that.

import { describe, expect, it } from 'vitest';
import { MOST_LIFTS, asEntry, entryKey, readBoard, signed, type Signed } from './market';
import {
  OVER, asLift, asRide, askedFor, flightFrom, isFor, isPicked, isSameFare, liftIn, liftsIn, offersFor, rideIn, ridesIn, stopAt,
  type Lift, type LiftTerms, type Ride, type RideTerms,
} from './marketRides';
import { orbitForSlot, setStationTrimResolver } from './orbits';
import { planRecordHop } from './stationDirectory';
import type { StationMove, StationRecord } from './stations';

const NOW = 1_800_000_000_000;
const MINUTE = 60_000;
const PLANET = 'planet-sovereign';
const [ANN, BEN, CYD, DEE] = ['A', 'B', 'C', 'D'].map((letter) => letter.repeat(43));
const [HUB, MILL] = [{ at: 'hub-hall', name: 'Hub', slot: 0 }, { at: 'mill-hall', name: 'Mill', slot: 5 }];
const terms: RideTerms = { region: PLANET, from: HUB, to: MILL, friends: false, picked: null };
let n = 0;
const id = (): string => `entry${String((n += 1)).padStart(7, '0')}`;
const entry = (about: Record<string, unknown>, head: Record<string, unknown> = {}): Signed =>
  signed({ v: 1, seller: ANN, id: id(), rev: 1, from: NOW, until: NOW + 60 * MINUTE, state: 'open', name: 'Ann', ...about, ...head }, () => 'signed');
const rideEntry = (over: Partial<RideTerms> = {}, head: Record<string, unknown> = {}): Signed => entry(rideIn({ ...terms, ...over }), head);
const ride = (over: Partial<RideTerms> = {}, head: Record<string, unknown> = {}): Ride => asRide(rideEntry(over, head))!;
const offer = (of: Ride, over: Partial<LiftTerms> = {}): LiftTerms =>
  ({ rider: of.who, ride: of.entry.id, from: of.from.at, to: of.to.at, fare: { kind: 'iron', units: 10 }, ship: { room: 'ship', name: 'The Bee' }, mins: 6, key: 'K'.repeat(43), comes: 0, ...over });
const liftEntry = (of: Ride, over: Partial<LiftTerms> = {}, head: Record<string, unknown> = {}): Signed => entry(liftIn(offer(of, over)), { seller: BEN, name: 'Ben', ...head });
const lift = (of: Ride, over: Partial<LiftTerms> = {}, head: Record<string, unknown> = {}): Lift => asLift(liftEntry(of, over, head))!;
const nobody = (): boolean => false;

describe('a request for a ride', () => {
  it('says from where to where, and whose offer was picked, for what', () => {
    const { entry: head, ...said } = ride();
    expect(said).toEqual({ ...terms, who: ANN, name: 'Ann' });
    expect(head).toEqual({ id: expect.any(String), rev: 1, from: NOW, until: NOW + 60 * MINUTE });
    for (const over of [{ friends: true }, { picked: { who: BEN, lift: 'entry-of-ben', fare: null } }, { picked: { who: BEN, lift: 'entry-of-ben', fare: { kind: 'ice', units: 50 } as const } }, { picked: { who: BEN, lift: 'entry-of-ben', fare: null, handed: 'x_-9' } }]) {
      expect(ride(over)).toMatchObject(over);
    }
    const own = orbitForSlot(PLANET, 7);
    const orbit = { radiusKm: own.radiusKm, phase0: 1.25 };
    expect(ride({ to: { ...MILL, orbit } }).to).toEqual({ ...MILL, orbit });
  });

  it('comes through the board as it is', () => {
    const one = rideEntry({ to: { ...MILL, orbit: { radiusKm: orbitForSlot(PLANET, 7).radiusKm, phase0: -1.3 } }, picked: { who: BEN, lift: 'entry-of-ben', fare: { kind: 'iron', units: 3 } } });
    expect(asRide(asEntry(entryKey(one), one)!)).toEqual(asRide(one));
  });

  it('fits into an entry with all that a driver can need, and the longest names', () => {
    const orbit = { radiusKm: orbitForSlot(PLANET, 7).radiusKm + 0.123456789012, phase0: -1.2345678901234567 };
    const stop = (at: string) => ({ at: at.repeat(120), name: '’'.repeat(64), slot: 15, orbit });
    const one = rideEntry({ from: stop('a'), to: stop('b'), friends: true, picked: { who: BEN, lift: 'entry-of-ben', fare: { kind: 'willemite', units: 50 }, handed: 'x'.repeat(2_900) } }, { name: '’'.repeat(40) });
    expect(asRide(asEntry(entryKey(one), { ...one, sig: 'S'.repeat(86) })!)?.picked?.handed).toHaveLength(2_900);
  });

  it('is nothing with anything else in it, or once it is over', () => {
    const raw = (over: Record<string, unknown>): Signed => ({ ...rideEntry(), ride: { ...(rideEntry().ride as object), ...over } });
    const orbit = { radiusKm: orbitForSlot(PLANET, 7).radiusKm, phase0: 1 };
    const stops: unknown[] = [
      null, [], 'hub', { ...HUB, x: 1 }, { ...HUB, at: '' }, { ...HUB, at: 7 }, { ...HUB, at: 'x'.repeat(201) }, { ...HUB, name: 7 }, { ...HUB, name: 'x'.repeat(129) },
      { ...HUB, slot: -1 }, { ...HUB, slot: 16 }, { ...HUB, slot: 1.5 }, { ...HUB, slot: '1' }, { at: 'a', name: 'b' },
      { ...HUB, orbit: null }, { ...HUB, orbit: { ...orbit, x: 1 } }, { ...HUB, orbit: { ...orbit, radiusKm: 1 } }, { ...HUB, orbit: { ...orbit, radiusKm: '9' } },
      { ...HUB, orbit: { ...orbit, phase0: 7 } }, { ...HUB, orbit: { ...orbit, phase0: null } }, { ...HUB, orbit: { radiusKm: 1e9, phase0: 0 } },
    ];
    const picked = { who: BEN, lift: 'entry-of-ben' };
    const bad: Record<string, unknown>[] = [
      ...stops.flatMap((value) => [{ from: value }, { to: Object(value).at === HUB.at ? { ...Object(value), at: MILL.at } : value }]),
      { region: 'moon' }, { region: null }, { to: { ...MILL, at: HUB.at } }, { friends: 1 }, { friends: null }, { x: 1 },
      { picked: null }, { picked: { ...picked, who: 'B' } }, { picked: { ...picked, who: ANN } }, { picked: { ...picked, lift: 'x' } }, { picked: { ...picked, x: 1 } }, { picked: { who: BEN } },
      ...[null, '', 5, 'a b', 'a=', 'x'.repeat(2_901)].map((handed) => ({ picked: { ...picked, handed } })),
      ...[null, 5, { kind: 'iron' }, { kind: 'beam', units: 5 }, { kind: 'iron', units: 0 }, { kind: 'iron', units: 51 }, { kind: 'iron', units: 1.5 }, { kind: 'iron', units: 5, x: 1 }].map((fare) => ({ picked: { ...picked, fare } })),
    ];
    for (const over of bad) expect([over, asRide(raw(over))]).toEqual([over, null]);
    expect(asRide(raw({}))).not.toBeNull();
    for (const over of [{ from: { ...HUB, at: 'x'.repeat(200), name: 'x'.repeat(128), slot: 15 } }, { to: { ...MILL, orbit } }, { picked: { ...picked, fare: { kind: 'iron', units: 50 } } }]) expect([over, !!asRide(raw(over))]).toEqual([over, true]);
    for (const head of [{ state: 'back' }, { v: 2 }, { name: 1 }, { x: 1 }, { ride: undefined }, { ride: null }, { ride: [] }, OVER.ride]) expect([head, asRide(rideEntry({}, head))]).toEqual([head, null]);
  });

  it('has names of one line, that are not too long', () => {
    const { from, name } = ride({ from: { ...HUB, name: `Hub\n${'x'.repeat(100)}` } }, { name: 'Ann\nof Hub' });
    expect([from.name.length, from.name.includes('\n'), name]).toEqual([64, false, 'Ann of Hub']);
  });

  it('is made of the station as the player\'s game has it', () => {
    const hub: StationRecord = { id: 'station:hub', welcomeRoomId: 'hub-hall', name: ' Hub\n', planetId: PLANET, orbitSlot: 0 };
    const orbit = { radiusKm: 7_000, phase0: 2 };
    expect(stopAt(hub, NOW)).toEqual(HUB);
    expect(stopAt({ ...hub, orbit }, NOW)).toEqual({ ...HUB, orbit });
    // Where its burns took it counts, however far round that is, unless no station could fly there.
    let trim = { radiusKm: 6_900, phase0: 20 };
    setStationTrimResolver(({ id }) => (id === hub.id ? trim : null));
    const flown = stopAt(hub, NOW)!;
    expect(flown).toEqual({ ...HUB, orbit: { radiusKm: 6_900, phase0: expect.closeTo(20 % (2 * Math.PI), 9) } });
    expect(ride({ from: flown }).from).toEqual(flown);
    const flight = flightFrom(PLANET, flown, MILL, NOW)!;
    const mill = { ...hub, id: 'station:mill', welcomeRoomId: 'mill-hall', name: 'Mill', orbitSlot: 5 };
    expect([flight.departAt, flight.fuelCost].map(Math.round)).toEqual([planRecordHop(hub, mill, NOW)!.departAt, planRecordHop(hub, mill, NOW)!.fuelCost].map(Math.round));
    trim = { radiusKm: orbitForSlot(PLANET, 0).radiusKm, phase0: 1 };
    expect(stopAt(hub, NOW)!.orbit).toEqual(trim);
    trim = { radiusKm: 6_900, phase0: orbitForSlot(PLANET, 0).phase0 };
    expect(stopAt(hub, NOW)!.orbit).toEqual(trim);
    trim = { radiusKm: 6_500, phase0: 0 };
    expect(stopAt(hub, NOW)).toEqual(HUB);
    const low = { radiusKm: 6_371 + 201, phase0: 1 };
    expect(stopAt({ ...hub, orbit: low }, NOW)).toEqual({ ...HUB, orbit: low });
    setStationTrimResolver(null);
  });

  it('is not made of a station that moves, or will', () => {
    const move = { stationId: 'x', welcomeRoomId: 'hub-hall', fromPlanetId: PLANET, fromSlot: 0, toPlanetId: 'planet-aris', toSlot: 2, departAt: NOW + 5, arriveAt: NOW + 9, mode: 'tug' } as StationMove;
    const hub: StationRecord = { id: 'station:hub', welcomeRoomId: 'hub-hall', name: 'Hub', planetId: PLANET, orbitSlot: 0, move };
    expect([0, 4, 5, 8, 9].map((after) => stopAt(hub, NOW + after) !== null)).toEqual([false, false, false, false, true]);
    // (One that goes nowhere only holds it where it is.)
    expect(stopAt({ ...hub, move: { ...move, toPlanetId: PLANET, toSlot: 0 } }, NOW)).toEqual(HUB);
  });
});

describe('an offer', () => {
  it('says for whom it is, for what trip, what it costs, with which ship, and when they could be there', () => {
    const of = ride();
    const { entry: _, ...said } = lift(of);
    expect(said).toEqual({ ...offer(of), who: BEN, name: 'Ben' });
    for (const over of [{ fare: null }, { comes: 2 }, { mins: 0 }]) expect(lift(of, over)).toMatchObject(over);
    expect(lift(of, { ship: { room: 'ship', name: `The\n${'x'.repeat(100)}` } }).ship.name).toHaveLength(64);
  });

  it('is nothing with anything else in it, or once it is over', () => {
    const of = ride();
    const raw = (over: Record<string, unknown>): Signed => ({ ...liftEntry(of), lift: { ...(liftEntry(of).lift as object), ...over } });
    const ship = { room: 'ship', name: 'The Bee' };
    const bad: Record<string, unknown>[] = [
      { rider: 'A' }, { rider: BEN }, { ride: 'x' }, { ride: 3 }, { from: '' }, { from: 'x'.repeat(201) }, { to: null }, { to: 7 }, { fare: null }, { fare: { kind: 'gold', units: 51 } },
      { ship: null }, { ship: { room: 'ship' } }, { ship: { ...ship, x: 1 } }, { ship: { ...ship, room: '' } }, { ship: { ...ship, name: 7 } }, { ship: { ...ship, name: 'x'.repeat(129) } },
      { mins: -1 }, { mins: 1.5 }, { mins: 1_441 }, { mins: null }, { key: undefined }, { key: 'K' }, { key: 'K'.repeat(44) }, { comes: true }, { comes: -1 }, { comes: undefined }, { x: 1 },
    ];
    for (const over of bad) expect([over, asLift(raw(over))]).toEqual([over, null]);
    for (const over of [{}, { mins: 1_440 }, { ship: { ...ship, name: 'x'.repeat(128) } }]) expect([over, !!asLift(raw(over))]).toEqual([over, true]);
    for (const head of [{ state: 'back' }, { v: 2 }, { name: 1 }, { x: 1 }, { lift: undefined }, { lift: null }, OVER.lift]) expect([head, asLift(liftEntry(of, {}, head))]).toEqual([head, null]);
  });
});

describe('who goes with whom', () => {
  it('needs an offer for this very request, for the trip it is for, and picked for the fare that it asks', () => {
    const asked = ride();
    const ben = lift(asked);
    const other = ride({}, { seller: CYD });
    expect(isFor(ben, asked)).toBe(true);
    for (const wrong of [other, { ...asked, who: CYD }, { ...asked, entry: other.entry }, { ...asked, to: { ...MILL, at: 'docks' } }, { ...asked, from: { ...HUB, at: 'docks' } }]) expect(isFor(ben, wrong)).toBe(false);
    const picked = { who: BEN, lift: ben.entry.id, fare: ben.fare };
    expect(isPicked(ben, asked)).toBe(false);
    expect(isPicked(ben, { ...asked, picked })).toBe(true);
    for (const wrong of [{ who: CYD }, { lift: 'something-is' }, { fare: null }, { fare: { kind: 'iron', units: 9 } as const }, { fare: { kind: 'ice', units: 10 } as const }]) {
      expect([wrong, isPicked(ben, { ...asked, picked: { ...picked, ...wrong } })]).toEqual([wrong, false]);
    }
    expect(isPicked(ben, { ...asked, to: { ...MILL, at: 'docks' }, picked })).toBe(false);
    expect([isSameFare(null, null), isSameFare(null, ben.fare), isSameFare(ben.fare, { ...ben.fare! })]).toEqual([true, false, true]);
  });

  it('is up to a driver around the same planet, until somebody is picked', () => {
    const [ann, cyd] = [rideEntry(), rideEntry({}, { seller: CYD, name: 'Cyd', from: NOW + 1 })];
    const seen = (rides: Signed[], me = DEE, region = PLANET, friend: (key: string) => boolean = nobody): string[] => askedFor({ rides }, region, me, friend).map(({ name }) => name);
    expect(seen([ann, cyd])).toEqual(['Cyd', 'Ann']);
    expect(seen([ann, cyd], ANN)).toEqual(['Cyd']);
    expect(seen([ann, cyd], DEE, 'planet-aris')).toEqual([]);
    // Two by the same player: the last one counts.
    expect(askedFor({ rides: [rideEntry({ to: { ...MILL, at: 'docks' } }, { from: NOW + 2 }), ann] }, PLANET, DEE, nobody).map(({ to }) => to.at)).toEqual(['docks']);
    // (…in whatever order a game heard of them, also if both are of the same moment.)
    const both = [rideEntry(), rideEntry({ to: { ...MILL, at: 'docks' } })];
    for (const rides of [both, [...both].reverse()]) expect(askedFor({ rides }, PLANET, DEE, nobody).map(({ to }) => to.at)).toEqual(['docks']);
    const only = rideEntry({ friends: true });
    expect([seen([only]), seen([only], DEE, PLANET, (key) => key === ANN), seen([only], DEE, PLANET, (key) => key === CYD)]).toEqual([[], ['Ann'], []]);
    expect(seen([rideEntry({ picked: { who: BEN, lift: 'entry-of-ben', fare: null } }), cyd])).toEqual(['Cyd']);
  });

  it('is up to the rider: the last offer of each driver, the first come first, those of friends only if they said so', () => {
    const of = ride();
    const by = (who: string, from: number, fare: number): Signed => liftEntry(of, { fare: { kind: 'iron', units: fare } }, { seller: who, from: NOW + from });
    const rides = [by(BEN, 1, 30), by(DEE, 2, 9), by(CYD, 2, 8), by(BEN, 5, 20), liftEntry(ride()), rideEntry()];
    const fares = (one: Ride, friend = nobody as (key: string) => boolean): number[] => offersFor(one, { rides }, friend).map(({ fare }) => fare!.units);
    expect(fares(of)).toEqual([8, 9, 20]);
    expect([fares({ ...of, friends: true }), fares({ ...of, friends: true }, (key) => key === DEE)]).toEqual([[], [9]]);
    expect([ridesIn(rides).length, liftsIn(rides).length]).toEqual([1, 5]);
  });
});

it('has its own place on the board, some of each player\'s', () => {
  const of = ride();
  const [rides, lifts] = [Array.from({ length: 6 }, () => rideEntry()), Array.from({ length: 9 }, () => liftEntry(of))];
  const others = [rideEntry({}, { seller: CYD, state: 'back', ...OVER.ride }), liftEntry(of, {}, { seller: CYD, state: 'back', ...OVER.lift })];
  const board = readBoard([...rides, ...lifts, ...others], ANN, NOW);
  expect([ridesIn(board.rides).length, liftsIn(board.rides).length, board.rides.length]).toEqual([3, MOST_LIFTS, 3 + MOST_LIFTS + 2]);
  expect([board.listings, board.jobs, board.homes, board.shares, board.mine.length]).toEqual([[], [], [], [], 3]);
  // (Nobody clears away what is over because of what is open, or the other way round.)
  const over = Array.from({ length: 100 }, () => rideEntry({}, { state: 'back', ...OVER.ride }));
  expect(readBoard([...over, ...rides.slice(0, 1)], ANN, NOW)).toMatchObject({ prune: [], rides: { length: 101 } });
  expect(readBoard(rides, CYD, NOW + 60 * MINUTE).rides).toEqual([]);
});

it('is enough to work out the flight, also between stations that a game never heard of', () => {
  const hop = flightFrom(PLANET, HUB, MILL, NOW)!;
  expect(hop.departAt).toBeGreaterThanOrEqual(NOW);
  expect(hop.departAt - NOW).toBeLessThanOrEqual(hop.windowEveryMs!);
  expect(hop.arriveAt).toBeGreaterThan(hop.departAt);
  expect(hop.fuelCost).toBeGreaterThan(20);
  // Where a station flies counts, not only which place it once had…
  const higher = { ...MILL, orbit: { radiusKm: orbitForSlot(PLANET, 9).radiusKm, phase0: 1 } };
  expect(flightFrom(PLANET, HUB, higher, NOW)!.fuelCost).toBeGreaterThan(hop.fuelCost);
  // …and what planet that is.
  expect(flightFrom('planet-aris', HUB, MILL, NOW)!.fuelCost).not.toBe(hop.fuelCost);
  expect(flightFrom(PLANET, HUB, HUB, NOW)).toBeNull();
});
