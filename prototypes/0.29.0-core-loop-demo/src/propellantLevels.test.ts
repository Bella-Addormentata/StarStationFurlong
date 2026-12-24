/**
 * ⚗️ What there is of hydrogen and of oxygen in a module's tanks, in its records
 * (shipDoc.ts): on a ship with tanks for one of the two alone beside those for
 * both. With several players out of touch it is pinned by iceFuelRandom.test.ts.
 */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { pauseRouteFromHelm, resumeRouteFromHelm, startRouteFromHelm, stopRouteFromHelm } from './helmRoute';
import { bindIceFuelDoc, noteIceFuel } from './iceFuelDoc';
import { routeLegFuel } from './pilotRoute';
import type { OfEach } from './propellants';
import {
  bindShipDoc, fuelCeiling, raiseStoredFuelLevel, readFuelAboard, readFuelLevel, readPropellants, readStoredFuelLevel, readyFuel, refoldFuel,
  setFuelDrawMeter, setOwnTanks, tankRoom, writeFlightRecord, writeFuelLevel, type FuelRecord,
} from './shipDoc';
import {
  checkpointKey, installRouteFlight, readRouteFlight, readShipRoute, settleRouteFlight, takeIceFuelOnRoute, type ShipRoute,
} from './shipRoute';

/** Tanks for 100 of both, 200 of hydrogen and 400 of oxygen: for 300 as fuel. */
const OWN: OfEach = { hydrogen: 200, oxygen: 400 };
const CAP = 300;

let doc: Y.Doc;
let own: OfEach;
let drawn: number;
const each = (capacity = CAP): [number, number] => { const { hydrogen, oxygen } = readPropellants(capacity); return [hydrogen, oxygen]; };
const ship = () => doc.getMap('ship');
/** The record as it stands: its level, and what is on top of that. */
const kept = (): [number, OfEach | undefined] => { const { level, settled } = ship().get('fuel') as FuelRecord; return [level, settled?.onTop as OfEach]; };
/** A record with so much on top of its level. */
const topped = (level: number, onTop: unknown): FuelRecord => ({ level, settled: { onTop } });
const draw = (amount: number, capacity = CAP): void => { readyFuel(amount, capacity); drawn += amount; };
/** A game from before these tanks: it sees the level alone, up to the 100 there
 *  are for both, and writes that alone. What it doesn't know among the
 *  settlements it hands on. */
const older = {
  sees: (): number => Math.max(0, Math.min(100, kept()[0]) - drawn + ((ship().get('fuel') as { meter?: number }).meter ?? 0)),
  writes: (level: number): void => {
    const { settled } = ship().get('fuel') as FuelRecord;
    ship().set('fuel', { level, meters: { burnt: drawn }, meter: drawn, settled });
  },
  /** As much of `drawn` as it takes to be paid for, where each draw was made with tanks of `capacity`. */
  pays: (capacity: number): number => Math.min(capacity, kept()[0]) + ((ship().get('fuel') as { meter?: number }).meter ?? 0),
};

beforeEach(() => {
  doc = new Y.Doc();
  bindShipDoc(doc);
  bindIceFuelDoc(doc);
  [own, drawn] = [OWN, 0];
  setOwnTanks(() => own);
  setFuelDrawMeter('burnt', { read: () => drawn, subscribe: () => () => {} });
});
afterAll(() => {
  setOwnTanks(() => ({ hydrogen: 0, oxygen: 0 }));
  setFuelDrawMeter('burnt', null);
});

describe('hydrogen and oxygen in the tanks', () => {
  it('are the same as the fuel on a ship whose tanks are all for both, and nothing more is written there', () => {
    own = { hydrogen: 0, oxygen: 0 };
    writeFuelLevel(80, 100);
    draw(30, 100);
    expect([readFuelLevel(100), each(100), tankRoom(100)]).toEqual([50, [50, 50], { both: 100, hydrogen: 100, oxygen: 100 }]);
    noteIceFuel('ann', 60);
    draw(90, 100);
    expect([readFuelLevel(100), each(100)]).toEqual([20, [20, 20]]);
    writeFuelLevel(20, 100);
    expect([[...ship().keys()].sort(), kept()[1]]).toEqual([['fuel', 'fuelCopy', 'fuelWrite'], undefined]);
  });

  it('go in and are burnt alike, and out of the tanks for one alone first', () => {
    expect(tankRoom(CAP)).toEqual({ both: 100, hydrogen: 300, oxygen: 500 });
    writeFuelLevel(250, CAP);
    expect([kept(), each(), readFuelLevel(CAP), readStoredFuelLevel()]).toEqual([[100, { hydrogen: 150, oxygen: 150 }], [250, 250], 250, 250]);
    writeFuelLevel(190, CAP);
    expect([kept(), each()]).toEqual([[100, { hydrogen: 90, oxygen: 90 }], [190, 190]]);
    draw(70);
    expect([each(), readFuelLevel(CAP)]).toEqual([[120, 120], 120]);
    writeFuelLevel(40, CAP);
    expect([kept(), each()]).toEqual([[40, { hydrogen: 0, oxygen: 0 }], [40, 40]]);
    writeFuelLevel(9999, CAP);
    expect([each(), readFuelLevel(CAP)]).toEqual([[300, 300], 300]);
  });

  it('leave the rest of the one there is more of where it is', () => {
    ship().set('fuel', topped(100, { hydrogen: 50, oxygen: 200 }));
    expect([readFuelLevel(CAP), each()]).toEqual([150, [150, 300]]);
    draw(30);
    expect([readFuelLevel(CAP), each()]).toEqual([120, [120, 270]]);
    writeFuelLevel(90, CAP);
    expect([kept(), each()]).toEqual([[90, { hydrogen: 0, oxygen: 150 }], [90, 240]]);
    // REFUEL gives of each what is missing to a level, and takes away none.
    writeFuelLevel(100, CAP);
    expect(each()).toEqual([100, 240]);
    writeFuelLevel(280, CAP);
    expect([kept(), each()]).toEqual([[100, { hydrogen: 180, oxygen: 180 }], [280, 280]]);
  });

  it('…also with tanks for that one alone, and none for the other', () => {
    own = { hydrogen: 200, oxygen: 0 };
    writeFuelLevel(80, 100);
    expect(kept()).toEqual([80, { hydrogen: 0, oxygen: 0 }]);
    ship().set('fuel', topped(100, { hydrogen: 150, oxygen: 0 }));
    expect([readFuelLevel(100), each(100), tankRoom(100)]).toEqual([100, [250, 100], { both: 100, hydrogen: 300, oxygen: 100 }]);
    writeFuelLevel(80, 100);
    expect([kept(), each(100)]).toEqual([[80, { hydrogen: 150, oxygen: 0 }], [230, 80]]);
  });

  it('are no more than there is room for, whatever a peer wrote', () => {
    ship().set('fuel', topped(100, { hydrogen: 900, oxygen: 900 }));
    expect([each(), readFuelLevel(CAP), each(100)]).toEqual([[300, 500], 300, [200, 400]]);
    for (const top of [null, 5, 'x', {}, { hydrogen: '50', oxygen: 50 }, { hydrogen: NaN, oxygen: 50 }, { hydrogen: -50, oxygen: 50 }, { hydrogen: Infinity, oxygen: 50 }]) {
      ship().set('fuel', topped(60, top));
      const oxygen = (top as { oxygen?: number } | null)?.oxygen ?? 0;
      expect([readFuelLevel(CAP), each()], JSON.stringify(top)).toEqual([60, [60, 60 + oxygen]]);
    }
    // (Below zero is what is owing.)
    ship().set('fuel', topped(-15, { hydrogen: 10, oxygen: 25 }));
    expect([readFuelLevel(CAP), each(), readFuelAboard(CAP).owing, readStoredFuelLevel()]).toEqual([0, [0, 10], 5, 0]);
    expect(tankRoom(NaN)).toEqual({ both: 0, ...OWN });
    doc.destroy();
    expect([readFuelLevel(CAP), each()]).toEqual([0, [0, 0]]);
  });

  it('come out of ice as far as there is room for fuel: what there is more of has no room, and goes', () => {
    ship().set('fuel', topped(100, { hydrogen: 0, oxygen: 400 }));
    expect([readFuelLevel(CAP), each()]).toEqual([100, [100, 500]]);
    noteIceFuel('ann', 200);
    expect([readFuelLevel(CAP), each(), readFuelAboard(CAP).waiting]).toEqual([300, [300, 500], 0]);
    writeFuelLevel(250, CAP);
    expect([readFuelLevel(CAP), each()]).toEqual([250, [250, 450]]);
  });

  it('are there again when a tank that was taken off comes back, less what was burnt meanwhile', () => {
    writeFuelLevel(300, CAP);
    own = { hydrogen: 0, oxygen: 400 };
    expect([readFuelLevel(100), each(100)]).toEqual([100, [100, 300]]);
    draw(30, 100);
    expect([readFuelLevel(100), each(100)]).toEqual([70, [70, 270]]);
    own = OWN;
    expect([readFuelLevel(CAP), each()]).toEqual([270, [270, 270]]);
    // Without any tank there is nothing to burn, and all of it to come back to.
    own = { hydrogen: 0, oxygen: 0 };
    expect([readFuelLevel(0), each(0)]).toEqual([0, [0, 0]]);
    // What a DEPART or a REFUEL finds aboard is what there is from then on.
    writeFuelLevel(65, 100);
    own = OWN;
    expect([kept(), each()]).toEqual([[65, { hydrogen: 0, oxygen: 0 }], [65, 65]]);
  });

  it('pay for trim burns as far as they reach, by the tanks each was made with', () => {
    writeFuelLevel(250, CAP);
    expect([fuelCeiling('burnt', CAP), fuelCeiling('burnt', 100), fuelCeiling('burnt', 0)]).toEqual([250, 100, 0]);
    drawn = 260;
    expect([readFuelLevel(CAP), each()]).toEqual([0, [0, 0]]);
  });
});

describe('a game from before those tanks', () => {
  it('sees the level alone, and what it writes takes away nothing else', () => {
    writeFuelLevel(300, CAP);
    expect(older.sees()).toBe(100);
    older.writes(65); // its DEPART for 35
    expect([readFuelLevel(CAP), each()]).toEqual([265, [265, 265]]);
    older.writes(100); // and its REFUEL
    expect([readFuelLevel(CAP), each()]).toEqual([300, [300, 300]]);
    writeFuelLevel(120, CAP);
    expect([kept(), each()]).toEqual([[100, { hydrogen: 20, oxygen: 20 }], [120, 120]]);
    older.writes(0);
    expect(each()).toEqual([20, 20]);
    // Once there is nothing on top, that is said too.
    writeFuelLevel(20, CAP);
    older.writes(70);
    expect(each()).toEqual([70, 70]);
  });

  it('sees a draw paid for that is larger than what it knows of: that much comes into the level first', () => {
    writeFuelLevel(300, CAP);
    draw(40);
    expect([kept(), older.sees()]).toEqual([[100, { hydrogen: 200, oxygen: 200 }], 60]);
    // It sees 60: the tanks for both are filled up out of the others before that draw.
    draw(61);
    expect([kept(), each(), older.sees()]).toEqual([[100, { hydrogen: 160, oxygen: 160 }], [199, 199], 39]);
    // Its DEPART for 35 takes no more than that.
    older.writes(older.sees() - 35);
    expect(each()).toEqual([164, 164]);
    writeFuelLevel(199, CAP);
    // More than the tanks for both hold.
    draw(130);
    expect([kept(), each(), older.sees()]).toEqual([[130, { hydrogen: 69, oxygen: 69 }], [69, 69], 0]);
    older.writes(100); // its REFUEL
    expect(each()).toEqual([169, 169]);
    // One for all there is.
    draw(169);
    expect([kept(), each(), older.sees()]).toEqual([[169, { hydrogen: 0, oxygen: 0 }], [0, 0], 0]);
    // Nothing is folded in for a draw nobody can pay, or that the level can.
    const was = kept();
    readyFuel(5, CAP);
    expect(kept()).toEqual(was);
  });

  it('…also than what the tanks for both hold that are left, with one of them off', () => {
    // Tanks for 300 of both, and two thirds of those are off by the time of the draw.
    writeFuelLevel(500, 500);
    expect(kept()).toEqual([300, { hydrogen: 200, oxygen: 200 }]);
    draw(150);
    expect([kept(), readFuelLevel(CAP), older.sees()]).toEqual([[150, { hydrogen: 350, oxygen: 350 }], 150, 0]);
    older.writes(100); // its REFUEL
    expect([readFuelLevel(CAP), readFuelLevel(500)]).toEqual([300, 450]);
  });
});

describe('fuel made of ice', () => {
  it('fills both alike, as far as there is room for the two of them', () => {
    writeFuelLevel(80, CAP);
    noteIceFuel('ann', 100);
    expect([readFuelLevel(CAP), each()]).toEqual([180, [180, 180]]);
    noteIceFuel('ann', 400);
    expect([readFuelLevel(CAP), each(), readFuelAboard(CAP).waiting]).toEqual([300, [300, 300], 180]);
    writeFuelLevel(265, CAP);
    expect([kept(), each(), readFuelAboard(CAP).waiting]).toEqual([[100, { hydrogen: 165, oxygen: 165 }], [300, 300], 145]);
  });

  it('goes on top of the rest of the one there is more of', () => {
    ship().set('fuel', topped(100, { hydrogen: 0, oxygen: 250 }));
    noteIceFuel('ann', 120);
    // (Of oxygen there is room for 150 more.)
    expect([readFuelLevel(CAP), each()]).toEqual([220, [220, 470]]);
    noteIceFuel('ann', 180);
    expect([readFuelLevel(CAP), each()]).toEqual([280, [280, 500]]);
    draw(270);
    expect(each()).toEqual([10, 230]);
    writeFuelLevel(5, CAP);
    expect([kept(), each()]).toEqual([[5, { hydrogen: 0, oxygen: 220 }], [5, 225]]);
  });
});

describe('a fold that gave way', () => {
  /** Two games fold and fly off at the same moment, and the document keeps the
   *  fold. */
  const apart = (): void => {
    writeFuelLevel(120, CAP);
    readyFuel(110, CAP);
    const fold = ship().get('fuel');
    writeFuelLevel(120 - 35, CAP);
    ship().set('fuel', { ...(fold as object), after: 'another' });
    expect([kept(), readFuelLevel(CAP), each()]).toEqual([[110, { hydrogen: 10, oxygen: 10 }], 85, [85, 85]]);
  };

  it('is made again on top of what counts', () => {
    apart();
    refoldFuel(CAP);
    expect([kept(), each()]).toEqual([[85, { hydrogen: 0, oxygen: 0 }], [85, 85]]);
  });

  it('…also of what that has on top of its level', () => {
    writeFuelLevel(CAP, CAP);
    readyFuel(110, CAP);
    const fold = ship().get('fuel');
    writeFuelLevel(CAP - 35, CAP);
    ship().set('fuel', { ...(fold as object), after: 'another' });
    expect(each()).toEqual([265, 265]);
    refoldFuel(CAP);
    expect([kept(), each()]).toEqual([[100, { hydrogen: 165, oxygen: 165 }], [265, 265]]);
  });

  it('with what is owing of one, which ice pays for first, and with what there is of the other', () => {
    // Two burnt at once out of 75 of the one and 175 of the other: 110 with a fold, beside a DEPART.
    const fuel = { ...topped(75, { hydrogen: 0, oxygen: 100 }), meters: {} };
    doc.transact(() => {
      ship().set('fuelWrite', { name: 'the DEPART', fuel });
      ship().set('fuel', { ...topped(110, { hydrogen: 0, oxygen: 100 }), after: 'the one before' });
    });
    drawn = 110;
    const all = () => [readFuelLevel(CAP), each(), readFuelAboard(CAP).owing];
    expect(all()).toEqual([0, [0, 65], 35]);
    noteIceFuel('ann', 20);
    expect(all()).toEqual([0, [0, 85], 15]);
    refoldFuel(CAP);
    expect([kept(), older.sees()]).toEqual([[-15, { hydrogen: 0, oxygen: 100 }], 0]);
    expect(all()).toEqual([0, [0, 85], 15]);
    noteIceFuel('ann', 60);
    expect(all()).toEqual([25, [25, 125], 0]);
    // A REFUEL forgives it.
    ship().set('fuel', { ...topped(-15, { hydrogen: 0, oxygen: 100 }), meters: { burnt: 110, ice: 60 } });
    expect(all()).toEqual([0, [0, 85], 15]);
    writeFuelLevel(100, CAP);
    expect([kept(), ...all()]).toEqual([[100, { hydrogen: 0, oxygen: 0 }], 100, [100, 100], 0]);
  });

  it('…also of what is in a tank that was taken off', () => {
    apart();
    const last = ship().get('fuelWrite') as { name: string; fuel: object };
    const fold = ship().get('fuel');
    for (const [top, tanks, sees] of [
      [{ hydrogen: 0, oxygen: 200 }, { hydrogen: 200, oxygen: 100 }, [55, 170]],
      [{ hydrogen: 200, oxygen: 0 }, { hydrogen: 100, oxygen: 200 }, [170, 55]],
    ] as const) {
      [own, drawn] = [tanks, 0];
      ship().set('fuel', fold);
      ship().set('fuelWrite', { ...last, fuel: { ...last.fuel, settled: { onTop: top } } });
      drawn = 30;
      expect(each(200)).toEqual(sees);
      refoldFuel(200);
      expect([ship().get('fuel') !== fold, kept(), each(200), older.sees()]).toEqual([true, [85, top], sees, 55]);
      own = { hydrogen: 200, oxygen: 200 };
      expect(each()).toEqual([55 + top.hydrogen, 55 + top.oxygen]);
    }
  });
});

describe('a draw paid with what came in while a tank is off', () => {
  /** Full tanks, of which some are taken off; 90 is burnt, 50 comes in and 40 is
   *  burnt out of that. */
  const burnt = (tanks: OfEach, capacity: number): void => {
    writeFuelLevel(CAP, CAP);
    own = tanks;
    draw(90, capacity);
    noteIceFuel('ann', 50);
    draw(40, capacity);
  };

  it.each<[string, OfEach, number, number[]]>([
    ['for hydrogen', { hydrogen: 0, oxygen: 400 }, 100, [20, 220]],
    ['for oxygen', { hydrogen: 200, oxygen: 0 }, 100, [220, 20]],
    ['for either', { hydrogen: 0, oxygen: 0 }, 100, [20, 20]],
    ['for some of the hydrogen', { hydrogen: 50, oxygen: 400 }, 150, [70, 220]],
  ])('leaves what one %s has in it', (_, tanks, capacity, now) => {
    burnt(tanks, capacity);
    expect([each(capacity), readFuelLevel(capacity), older.sees()]).toEqual([now, Math.min(...now), 20]);
    expect(older.pays(capacity)).toBeGreaterThanOrEqual(drawn);
    own = OWN;
    expect([each(), readFuelLevel(CAP), readFuelAboard(CAP).waiting]).toEqual([[220, 220], 220, 0]);
  });

  it.each<[string, OfEach]>([
    ['oxygen', { hydrogen: 100, oxygen: 40 }], ['hydrogen', { hydrogen: 40, oxygen: 100 }],
  ])('goes by the %s where there is room for less of it than was burnt before', (less, tanks) => {
    writeFuelLevel(CAP, CAP);
    draw(60);
    // No tank for both is left, and some of those for either: the 60 emptied one.
    own = tanks;
    noteIceFuel('ann', 20);
    const now = (one: number, other: number) => (less === 'oxygen' ? [other, one] : [one, other]);
    expect([readFuelLevel(40), each(40)]).toEqual([20, now(20, 60)]);
    draw(10, 40);
    // (Of the other there is more in the tanks than the gauge said, and as much in all.)
    expect([readFuelLevel(40), each(40), older.pays(40)]).toEqual([10, now(10, 70), drawn]);
    own = OWN;
    expect([readFuelLevel(CAP), each()]).toEqual([250, [250, 250]]);
  });
});

describe('a ferry', () => {
  const START = Date.UTC(2026, 8, 27, 14);
  const route = (homeRefuel: boolean): ShipRoute => ({
    stops: [0, 1].map((slot) => ({
      stationId: `st-${slot}`, name: `Stop ${slot}`, planetId: 'planet-sovereign', orbitSlot: slot,
      berth: { roomId: `room-${slot}`, farDoor: 'x+', anyGate: true }, waitSecs: 60,
    })),
    shape: 'backAndForth', shipPort: 'x-', robotDockId: 'dock-1', homeRefuel,
  });
  /** One that set off with `fuel` and has just come to its second stop. */
  const flown = (homeRefuel: boolean, fuel: number): { now: number; leg: number; stop: () => void } => {
    let now = START;
    const off = installRouteFlight({ capacity: () => CAP, clock: () => now });
    writeFlightRecord({ status: 'docked', locationId: 'st-0' });
    writeFuelLevel(fuel, CAP);
    expect(startRouteFromHelm({ route: route(homeRefuel), now, startStop: 0, fuel: readFuelLevel(CAP), capacity: CAP })).not.toBeNull();
    while (readRouteFlight(now)!.legSeq < 1 && now < START + 3_600_000) now += 5000;
    return { now, leg: routeLegFuel(route(homeRefuel), 0, 1)!, stop: off };
  };

  it('burns both alike, and keeps the rest of them when it is taken off its route', () => {
    const { now, leg, stop } = flown(false, 250);
    expect([readFuelLevel(CAP), each()]).toEqual([250 - leg, [250 - leg, 250 - leg]]);
    expect(pauseRouteFromHelm({ now, capacity: CAP, apply: (level) => writeFuelLevel(level - 20, CAP) })).toBe('paused');
    expect([readFuelLevel(CAP), kept()]).toEqual([230 - leg, [100, { hydrogen: 130 - leg, oxygen: 130 - leg }]]);
    stop();
  });

  it('with the refill at home has the ceiling for an older game no higher than the tanks that one knows of', () => {
    const { leg, stop } = flown(true, 60);
    // It set off with 60; an older game takes the way down from full tanks off 100.
    expect([kept()[0], readFuelLevel(CAP)]).toEqual([100, 60 - leg]);
    expect(raiseStoredFuelLevel(CAP, CAP)).toBe(false);
    stop();
  });

  it('is not filled up by START or by RESUME, in the tanks for one alone either', () => {
    // 90 more oxygen than hydrogen: it stays so until the ferry is home and takes on a refill.
    ship().set('fuel', topped(60, { hydrogen: 0, oxygen: 90 }));
    let now = START;
    const stop = installRouteFlight({ capacity: () => CAP, clock: () => now });
    writeFlightRecord({ status: 'docked', locationId: 'st-0' });
    expect(startRouteFromHelm({ route: route(true), now, startStop: 0, fuel: 60, capacity: CAP })).not.toBeNull();
    expect([readFuelLevel(CAP), each()]).toEqual([60, [60, 150]]);
    now += 1000;
    expect(pauseRouteFromHelm({ now, capacity: CAP, apply: (level) => writeFuelLevel(level, CAP) })).toBe('paused');
    expect([readFuelLevel(CAP), each()]).toEqual([60, [60, 150]]);
    now += 1000;
    expect(resumeRouteFromHelm({ now, capacity: CAP, stopIndex: 0 })).toBe(true);
    expect([readFuelLevel(CAP), each()]).toEqual([60, [60, 150]]);
    stop();
  });

  it.each(['paused', 'finish'])('keeps what its gauges say as it is taken off its route after a refill at home (%s)', (end) => {
    ship().set('fuel', topped(80, { hydrogen: 0, oxygen: 90 }));
    let now = START;
    const stop = installRouteFlight({ capacity: () => CAP, clock: () => now });
    writeFlightRecord({ status: 'docked', locationId: 'st-0' });
    expect(startRouteFromHelm({ route: route(true), now, startStop: 0, fuel: 80, capacity: CAP })).not.toBeNull();
    while (readRouteFlight(now)!.legSeq < 2 && now < START + 3_600_000) now += 5000;
    expect([readFuelLevel(CAP), each()]).toEqual([300, [300, 390]]);
    if (end === 'paused') expect(pauseRouteFromHelm({ now, capacity: CAP, apply: (level) => writeFuelLevel(level - 20, CAP) })).toBe('paused');
    else expect([stopRouteFromHelm({ now }), settleRouteFlight({ now })]).toEqual(['stopping', 'finish']);
    const burnt = end === 'paused' ? 20 : 0;
    expect([readFuelLevel(CAP), each()]).toEqual([300 - burnt, [300 - burnt, 390 - burnt]]);
    stop();
  });

  describe('with an older game at its helm', () => {
    /** What its START (at the first stop), or its RESUME or REFUEL (at the second), writes with 100 in the tanks it knows of. */
    const byOlder = (at: number, readings?: object): void => {
      const start = at === START;
      const key = checkpointKey(readShipRoute()!.startedAt!, start ? 0 : 1, start ? 'start' : 'fuel');
      const { top: _, meters: __, ...entry } = (ship().get(key) ?? { at, stationId: 'st-1' }) as Record<string, unknown>;
      ship().set(key, { ...entry, fuel: 100, ...(readings && { meters: readings }) });
      older.writes(100);
    };

    it.each([[false, undefined], [true, undefined], [false, {}], [false, { burnt: 0 }]])(
      'keeps what is on top of the level that one knows of, and has it in its timetable from the next stop on', (homeRefuel, readings) => {
        const { now, leg, stop } = flown(homeRefuel, 280);
        byOlder(START, readings);
        // By the timetable it is where the older game has it too.
        expect([readRouteFlight(now)!.fuel, readFuelLevel(CAP), each()]).toEqual([100 - leg, 280 - leg, [280 - leg, 280 - leg]]);
        expect([takeIceFuelOnRoute(CAP, now), takeIceFuelOnRoute(CAP, now)]).toEqual([true, false]);
        expect([readRouteFlight(now)!.fuel, readFuelLevel(CAP), each()]).toEqual([280 - leg, 280 - leg, [280 - leg, 280 - leg]]);
        stop();
      });

    it.each<[string, OfEach]>([['oxygen', { hydrogen: 100, oxygen: 130 }], ['hydrogen', { hydrogen: 130, oxygen: 100 }]])(
      '…as far as there is of both, with more %s than of the other', (_, onTop) => {
        const { now, leg, stop } = flown(false, 280);
        byOlder(START);
        ship().set('fuel', { ...(ship().get('fuel') as FuelRecord), settled: { onTop } });
        expect(readFuelLevel(CAP)).toBe(200 - leg);
        takeIceFuelOnRoute(CAP, now);
        expect([readRouteFlight(now)!.fuel, readFuelLevel(CAP)]).toEqual([200 - leg, 200 - leg]);
        expect(readPropellants(CAP)).toEqual({ hydrogen: onTop.hydrogen + 100 - leg, oxygen: onTop.oxygen + 100 - leg });
        stop();
      });

    it('…also through its REFUEL, and is no more than full at home', () => {
      const { now, stop } = flown(true, 280);
      byOlder(now);
      expect([readRouteFlight(now)!.fuel, readFuelLevel(CAP), each()]).toEqual([100, 280, [280, 280]]);
      const home = now + 3_600_000;
      expect(readRouteFlight(home)!.legSeq).toBeGreaterThan(1);
      stop();
      const off = installRouteFlight({ capacity: () => CAP, clock: () => home });
      expect([readFuelLevel(CAP), readFuelAboard(CAP).waiting]).toEqual([CAP, 0]);
      off();
    });

    it.each(['paused', 'finish'])('…and when it is taken off its route, or that is over (%s)', (end) => {
      const { now, leg, stop } = flown(false, 280);
      byOlder(START);
      if (end === 'paused') expect(pauseRouteFromHelm({ now, capacity: CAP })).toBe('paused');
      else expect([stopRouteFromHelm({ now }), settleRouteFlight({ now })]).toEqual(['stopping', 'finish']);
      expect([readFuelLevel(CAP), each(), kept()]).toEqual([280 - leg, [280 - leg, 280 - leg], [100, { hydrogen: 180 - leg, oxygen: 180 - leg }]]);
      stop();
    });
  });

  it('has what there is of each in the record once its route is over', () => {
    const { now, leg, stop } = flown(false, 280);
    expect([stopRouteFromHelm({ now }), settleRouteFlight({ now })]).toEqual(['stopping', 'finish']);
    expect([readFuelLevel(CAP), each()]).toEqual([280 - leg, [280 - leg, 280 - leg]]);
    expect(kept()).toEqual([100, { hydrogen: 180 - leg, oxygen: 180 - leg }]);
    stop();
  });
});
