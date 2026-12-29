/**
 * 🚏 The next trip with a ferry from here to there (ferryRide.ts): from its stay or its flight
 * now, with a stop in between, past its time at the gate, held up, and the ferries that offer
 * none. The times are checked against the timetable itself (pilotRoute.ts routeFlightAt).
 */
import { describe, expect, it } from 'vitest';
import { ferryRide, ridesInOrder, type RideEnds } from './ferryRide';
import type { BoardDock } from './departuresBoard';
import type { DepartureFerry } from './departuresDoc';
import { holdCheckpoint, pauseCheckpoint, routeFlightAt, routeLegFuel, startCheckpoint } from './pilotRoute';
import type { RouteCheckpoint, RouteStop, ShipRoute } from './shipRoute';

const T0 = Date.UTC(2026, 11, 27, 14, 0, 0);
const SEC = 1000;
const MIN = 60 * SEC;

const stop = (i: number, slot = i): RouteStop => ({
  stationId: `st-${i}`,
  name: `Stop ${i}`,
  planetId: 'planet-sovereign',
  orbitSlot: slot,
  berth: { roomId: `room-${i}`, farDoor: 'x+', gate: i + 1, anyGate: true },
  waitSecs: 60,
});

const running = (stops: RouteStop[], over: Partial<ShipRoute> = {}): ShipRoute =>
  ({ stops, shape: 'backAndForth', shipPort: 'x-', robotDockId: 'dock-1', startedAt: T0, startStop: 0, ...over });

const start = (route: ShipRoute, pilot: 'robot' | 'person' = 'robot', fuel = 1000): RouteCheckpoint => startCheckpoint(route, { at: T0, pilot, fuel })!;

const ferry = (route: ShipRoute, checkpoints: RouteCheckpoint[], over: Partial<DepartureFerry> = {}): DepartureFerry =>
  ({ shipRoomId: 'ship-1', name: 'Ferry One', capacity: 1000, route, at: T0, checkpoints, ...over });

/** From stop `a` to stop `b`, with its docks where the player is. */
const ends = (a: number, b: number, docks?: BoardDock[]): RideEnds => ({
  isHere: ({ berth }) => berth!.roomId === `room-${a}`,
  isThere: ({ berth }) => berth!.roomId === `room-${b}`,
  ...(docks ? { docks } : {}),
});

/** The stays and flights of the timetable, second by second, with no dock seen. */
function flightAt(one: DepartureFerry, at: number): string {
  const f = routeFlightAt(one.route, one.checkpoints, null, at, one.capacity)!;
  return f.status === 'docked' ? `at ${f.stopIndex}` : `${f.stopIndex} to ${f.nextStopIndex}`;
}

describe('the next trip', () => {
  const two = running([stop(0), stop(1)]);
  const one = ferry(two, [start(two)]);

  it('leaves with the stay that it is on now', () => {
    const ride = ferryRide(one, ends(0, 1), T0 + 5 * SEC)!;
    expect(ride).toMatchObject({ shipRoomId: 'ship-1', ferry: 'Ferry One', docked: false, waits: false, via: 0 });
    expect(ride.from).toEqual({ roomId: 'room-0', doorId: 'x+', gate: 1, anyGate: true });
    expect(ride.to).toMatchObject({ roomId: 'room-1', gate: 2 });
    // …at the very times of the timetable.
    expect(ride.leavesAt!).toBeGreaterThanOrEqual(T0 + 60 * SEC);
    expect(flightAt(one, ride.leavesAt! - 1)).toBe('at 0');
    expect(flightAt(one, ride.leavesAt!)).toBe('0 to 1');
    expect(flightAt(one, ride.arrivesAt! - 1)).toBe('0 to 1');
    expect(flightAt(one, ride.arrivesAt!)).toBe('at 1');
  });

  it('is the one after its way there and back, once it has left', () => {
    const first = ferryRide(one, ends(0, 1), T0 + 5 * SEC)!;
    for (const now of [first.leavesAt! + SEC, first.arrivesAt! + SEC]) {
      const next = ferryRide(one, ends(0, 1), now)!;
      expect(next.leavesAt!).toBeGreaterThan(first.arrivesAt!);
      expect(flightAt(one, next.leavesAt! - 1)).toBe('at 0');
      expect(flightAt(one, next.leavesAt!)).toBe('0 to 1');
      expect(flightAt(one, next.arrivesAt!)).toBe('at 1');
    }
    // …and the other way round it is the flight back.
    const back = ferryRide(one, ends(1, 0), first.leavesAt! + SEC)!;
    expect(flightAt(one, back.leavesAt!)).toBe('1 to 0');
    expect(back.leavesAt!).toBeGreaterThan(first.arrivesAt!);
    expect(back).toMatchObject({ from: { gate: 2 }, to: { gate: 1 } });
  });

  it('says how many other stops there are on the way', () => {
    const loop = running([stop(0), stop(1), stop(2)], { shape: 'loop' });
    const round = ferry(loop, [start(loop)]);
    expect(ferryRide(round, ends(0, 2), T0 + SEC)).toMatchObject({ via: 1 });
    const on = ferryRide(round, ends(2, 1), T0 + SEC)!;
    expect(on.via).toBe(1);
    expect(flightAt(round, on.leavesAt!)).toBe('2 to 0');
    expect(flightAt(round, on.arrivesAt!)).toBe('at 1');
  });

  it('is the later one where it comes by again before it gets there', () => {
    // Stops 1, 0 and 2 in this order, there and back: from stop 0 it is off to 1 first.
    const line = running([stop(1), stop(0), stop(2)], { startStop: 1 });
    const shuttle = ferry(line, [start(line)]);
    const now = T0 + SEC;
    expect(flightAt(shuttle, now)).toBe('at 1');
    const ride = ferryRide(shuttle, ends(1, 2), now)!; // room-1 is its first stop
    expect(ride.via).toBe(1);
    const direct = ferryRide(shuttle, { isHere: ({ berth }) => berth!.roomId === 'room-0', isThere: ({ berth }) => berth!.roomId === 'room-1' }, now)!;
    expect(direct.via).toBe(0);
    // On the way back from 2 it passes stop 0, and is at 1 with nothing between.
    expect(flightAt(shuttle, direct.leavesAt!)).toBe('1 to 0');
  });
});

describe('at the gate here', () => {
  const two = running([stop(0), stop(1)]);
  const one = ferry(two, [start(two)]);
  const dock: BoardDock = { dockedAt: T0 + SEC, gate: 4, farDoor: 'x-' };

  it('is docked, at the gate that it really took', () => {
    expect(ferryRide(one, ends(0, 1, [dock]), T0 + 10 * SEC)).toMatchObject({ docked: true, waits: false, from: { gate: 4 } });
    // A guest of its own on another of its doors is no way aboard.
    expect(ferryRide(one, ends(0, 1, [{ ...dock, farDoor: 'y+' }]), T0 + 10 * SEC)).toMatchObject({ docked: false });
  });

  it('waits past its time for somebody to come aboard, and is off a full wait later', () => {
    const leaves = ferryRide(one, ends(0, 1, [dock]), T0 + 10 * SEC)!.leavesAt!;
    const now = leaves + 30 * MIN;
    const ride = ferryRide(one, ends(0, 1, [dock]), now)!;
    expect(ride).toMatchObject({ docked: true, waits: true, via: 0 });
    expect(ride.leavesAt!).toBeGreaterThanOrEqual(now + 60 * SEC);
    expect(ride.arrivesAt!).toBeGreaterThan(ride.leavesAt!);
  });
});

describe('when nobody can tell', () => {
  const two = running([stop(0), stop(1)]);

  it('has no times while it waits for a gate somewhere', () => {
    const held = ferry(two, [start(two), holdCheckpoint(two, 0, { at: T0 + 2 * SEC })]);
    expect(ferryRide(held, ends(0, 1), T0 + 5 * SEC)).toMatchObject({ leavesAt: null, arrivesAt: null, docked: false, via: 0 });
    expect(ferryRide(held, ends(1, 0), T0 + 5 * SEC)).toMatchObject({ leavesAt: null, arrivesAt: null, from: { gate: 2 } });
  });

  it('has none either once a person at the helm let the time pass', () => {
    const flown = running([stop(0), stop(1)], { robotDockId: undefined });
    const one = ferry(flown, [start(flown, 'person')]);
    const before = ferryRide(one, ends(0, 1), T0 + SEC)!;
    expect(before.arrivesAt! - before.leavesAt!).toBeGreaterThan(SEC);
    expect(ferryRide(one, ends(0, 1), before.leavesAt! + SEC)).toMatchObject({ leavesAt: null, arrivesAt: null });
  });
});

describe('no trip', () => {
  const two = running([stop(0), stop(1)]);
  const now = T0 + 5 * SEC;

  it('on a ferry that doesn\'t call at both', () => {
    expect(ferryRide(ferry(two, [start(two)]), ends(0, 7), now)).toBeNull();
    expect(ferryRide(ferry(two, [start(two)]), ends(7, 1), now)).toBeNull();
  });

  it('on one that stands still, ends its route or was flown off it', () => {
    const idle = running([stop(0), stop(1)], { startedAt: undefined });
    expect(ferryRide(ferry(idle, []), ends(0, 1), now)).toBeNull();
    const stopped = running([stop(0), stop(1)], { stoppedAt: T0 + 2 * SEC });
    expect(ferryRide(ferry(stopped, [start(stopped)]), ends(0, 1), now)).toBeNull();
    expect(ferryRide(ferry(two, [start(two), pauseCheckpoint(two, 0, { at: T0 + 2 * SEC })]), ends(0, 1), now)).toBeNull();
  });

  it('on one that takes no guests', () => {
    expect(ferryRide(ferry(two, [start(two)], { guests: false }), ends(0, 1), now)).toBeNull();
  });

  it('beyond where its fuel takes it', () => {
    const leg = routeLegFuel(two, 0, 1)!;
    const low = ferry(two, [start(two, 'robot', leg)], { capacity: leg });
    expect(ferryRide(low, ends(0, 1), now)).not.toBeNull();
    expect(ferryRide(low, ends(1, 0), now)).toBeNull();
    // …but for one that is filled up at home.
    const home = { ...two, homeRefuel: true };
    expect(ferryRide(ferry(home, [start(home, 'robot', 2 * leg)], { capacity: 2 * leg }), ends(1, 0), now)).not.toBeNull();
  });
});

it('puts the one that is there first at the top, and those without a time at the end', () => {
  const at = (name: string, arrivesAt: number | null) => ({ ferry: name, arrivesAt }) as never;
  expect(ridesInOrder([at('C', null), at('B', 20), null, at('A', 30), at('AA', null)]).map(({ ferry }) => ferry)).toEqual(['B', 'A', 'AA', 'C']);
});
