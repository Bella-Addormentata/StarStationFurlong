/**
 * 🛢️ What went out of a module's tanks into gas cans, and came in out of them
 * (tapsDoc.ts), and what that makes of the tanks' record (shipDoc.ts). At random, with
 * players who lose touch with each other: iceFuelRandom.test.ts.
 */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import type { CrateCount } from './crates';
import { pauseRouteFromHelm, resumeRouteFromHelm, startRouteFromHelm, stopRouteFromHelm } from './helmRoute';
import { bindIceFuelDoc, noteIceFuel } from './iceFuelDoc';
import { noOre, oreOf } from './ore';
import type { OfEach } from './propellants';
import {
  FUEL_METER_MAX, bindShipDoc, fuelCeiling, letSpareGo, readFuelAboard, readFuelLevel, readFuelOffRoute, readPropellants, readyFuel, refoldFuel,
  setFuelDrawMeter, setOwnTanks, shipVersion, subscribeShip, writeFlightRecord, writeFuelLevel, type FuelRecord,
} from './shipDoc';
import { installRouteFlight, readShipRoute, refuelShipRoute, takeIceFuelOnRoute, writeShipRoute, type ShipRoute } from './shipRoute';
import { bindTapsDoc, lastTold, noteTaps, noteTold, tapped, tapsOf } from './tapsDoc';

const CAP = 300;
const NONE: OfEach = { hydrogen: 0, oxygen: 0 };
let doc: Y.Doc;
let own: OfEach;
let drawn: number;

const count = (into: Record<string, number> = {}, out: Record<string, number> = {}): CrateCount => ({ in: { ...noOre(), ...into }, out: { ...noOre(), ...out } });
const each = (capacity = CAP): [number, number] => { const { hydrogen, oxygen } = readPropellants(capacity); return [hydrogen, oxygen]; };
const record = (): FuelRecord => doc.getMap('ship').get('fuel') as FuelRecord;
const play = (ship: Y.Doc): Y.Doc => {
  doc = ship;
  bindShipDoc(ship);
  bindIceFuelDoc(ship);
  bindTapsDoc(ship);
  return ship;
};
/** Another player's game that has all that this one has. */
const twin = (ship: Y.Doc): Y.Doc => { const other = new Y.Doc(); Y.applyUpdate(other, Y.encodeStateAsUpdate(ship)); return other; };
const meet = (...ships: Y.Doc[]): void => { for (let i = 0; i < 2; i++) for (const a of ships) for (const b of ships) if (a !== b) Y.applyUpdate(b, Y.encodeStateAsUpdate(a)); };
/** So much goes into a can ('in'), or out of one ('out'), as gasCanHere.ts does it. */
const tap = (way: 'in' | 'out', one: keyof OfEach, units: number, pack = 'ann', capacity = CAP): void => {
  const was = tapsOf(pack);
  noteTaps(pack, { ...was, [way]: { ...was[way], [one]: (was[way] as Record<string, number>)[one] === undefined ? units : (was[way] as Record<string, number>)[one] + units } });
  refoldFuel(capacity);
};
/** What a game that knows nothing of cans sees of the level, in tanks that are all for both. */
const olderSees = (capacity = CAP): number => Math.max(0, Math.min(record().level, capacity));

beforeEach(() => {
  [own, drawn] = [NONE, 0];
  setOwnTanks(() => own);
  setFuelDrawMeter('burnt', { read: () => drawn, subscribe: () => () => {} });
  play(new Y.Doc());
  writeFuelLevel(CAP, CAP);
});
afterAll(() => {
  setOwnTanks(() => NONE);
  setFuelDrawMeter('burnt', null);
});

describe('what is counted', () => {
  it('is a sum for each pack, of what went either way, and only ever grows', () => {
    expect([tapped('in', 'hydrogen'), tapsOf('ann')]).toEqual([0, count()]);
    noteTaps('ann', count({ hydrogen: 40, carbondioxide: 3 }));
    noteTaps('bo', count({ hydrogen: 5 }, { oxygen: 7, carbondioxide: 1 }));
    expect([tapped('in', 'hydrogen'), tapped('out', 'hydrogen'), tapped('out', 'oxygen'), tapped('in', 'carbondioxide'), tapped('out', 'carbondioxide')]).toEqual([45, 0, 7, 3, 1]);
    // A pack that has less of one than the module, and more of another.
    noteTaps('ann', count({ hydrogen: 10, carbondioxide: 9 }));
    expect(tapsOf('ann')).toEqual(count({ hydrogen: 40, carbondioxide: 9 }));
    let writes = 0;
    doc.on('update', () => writes++);
    noteTaps('ann', count({ hydrogen: 40, carbondioxide: 2 }));
    expect(writes).toBe(0);
  });

  it('is none of what else a pack’s count for the room has in it', () => {
    noteTaps('ann', count({ water: 9, beam: 4, ...oreOf({ ice: 2 }) }, { plate: 1 }));
    expect([...doc.getMap('taps').keys()]).toEqual([]);
    noteTaps('ann', count({ water: 9, beam: 4, oxygen: 1 }));
    expect(doc.getMap('taps').get('pack:ann')).toEqual({ in: { oxygen: 1 }, out: {} });
  });

  it('is nothing that makes no sense, whatever others wrote', () => {
    const map = doc.getMap('taps');
    for (const [key, value] of [['pack:a', null], ['pack:b', 'x'], ['pack:c', { in: { hydrogen: -5 }, out: 7 }], ['pack:d', { in: { hydrogen: 1e30 }, out: {} }], ['of', { in: { hydrogen: 5 }, out: {} }]] as const) map.set(key, value);
    expect([tapped('in', 'hydrogen'), each()]).toEqual([0, [CAP, CAP]]);
    // However many there are of them, and however much each says.
    for (let i = 0; i < 40; i++) map.set(`pack:x${i}`, { in: { hydrogen: 1_000_000 }, out: {} });
    refoldFuel(CAP);
    expect([Number.isFinite(tapped('in', 'hydrogen')), readFuelLevel(CAP), each()]).toEqual([true, 0, [0, CAP]]);
    map.set('pack:y', { in: { oxygen: 9e14 }, out: {} });
    expect(tapped('in', 'oxygen')).toBe(FUEL_METER_MAX);
  });

  it('🌫️ has the last word on the CO₂ beside it, if that says how much of all this it has in it', () => {
    const word = { held: 4000, hold: 9000, rate: 0, at: Date.now() - 1000 };
    expect(lastTold()).toBeUndefined();
    noteTold({ ...word, cans: -300 });
    expect([lastTold(), tapped('in', 'carbondioxide')]).toEqual([{ ...word, cans: -300 }, 0]);
    for (const junk of [word, { ...word, cans: 'lots' }, { ...word, cans: 5, held: -1 }, null, 7]) {
      doc.getMap('taps').set('co2', junk);
      expect(lastTold()).toBeUndefined();
    }
  });

  it('is heard of by whoever watches the tanks', () => {
    const [before, heard] = [shipVersion(), [] as boolean[]];
    const off = subscribeShip((mine) => heard.push(mine));
    noteTaps('ann', count({ hydrogen: 5 }));
    off();
    expect([shipVersion() > before, heard.length]).toEqual([true, 1]);
    // (Those of the ship from before are nobody's any more.)
    const old = doc;
    play(new Y.Doc());
    const now = shipVersion();
    old.getMap('taps').set('pack:zoe', { in: { hydrogen: 5 }, out: {} });
    expect([shipVersion(), tapped('in', 'hydrogen')]).toEqual([now, 0]);
  });
});

describe('what is in the tanks', () => {
  it('has less of the one that went out, and there is as much fuel as of that', () => {
    tap('in', 'hydrogen', 120);
    expect([each(), readFuelLevel(CAP)]).toEqual([[180, 300], 180]);
    // A game that knows nothing of cans sees that as well, and hands on what it doesn't know.
    expect([olderSees(), record().settled]).toEqual([180, { onTop: { hydrogen: 0, oxygen: 120 }, tapped: { went: { hydrogen: 120, oxygen: 0 }, came: NONE } }]);
    tap('in', 'oxygen', 200);
    expect([each(), readFuelLevel(CAP), olderSees()]).toEqual([[180, 100], 100, 100]);
  });

  it('has more of what came out of a can, as far as there is room, and the rest waits for that', () => {
    writeFuelLevel(100, CAP);
    tap('out', 'oxygen', 150);
    expect([each(), readFuelLevel(CAP)]).toEqual([[100, 250], 100]);
    // Two at once, who each had room for theirs.
    tap('out', 'oxygen', 90, 'bo');
    expect([each(), each(Infinity)]).toEqual([[100, 300], [100, 340]]);
    // It stays so whatever is written, and goes in as soon as there is room.
    writeFuelLevel(80, CAP);
    expect([each(), each(Infinity)]).toEqual([[80, 300], [80, 320]]);
    drawn += 30;
    refoldFuel(CAP);
    expect([each(), each(Infinity), readFuelLevel(CAP)]).toEqual([[50, 290], [50, 290], 50]);
  });

  it('is burnt and filled up as before', () => {
    tap('in', 'hydrogen', 120);
    writeFuelLevel(150, CAP); // (30 burnt)
    expect(each()).toEqual([150, 270]);
    noteIceFuel('ann', 60);
    expect([each(), readFuelLevel(CAP)]).toEqual([[210, 300], 210]);
    writeFuelLevel(CAP, CAP);
    expect(each()).toEqual([300, 300]);
    // What was tapped is not taken off again.
    refoldFuel(CAP);
    expect([each(), record().settled!.tapped]).toEqual([[300, 300], { went: { hydrogen: 120, oxygen: 0 }, came: NONE }]);
  });

  it('is no more of the one that there is more of than there was room for, once what else came out of ice has gone into space', () => {
    tap('in', 'hydrogen', 200);
    noteIceFuel('ann', 160);
    expect([each(), each(Infinity)]).toEqual([[260, 300], [260, 460]]);
    letSpareGo(CAP);
    expect([each(), each(Infinity)]).toEqual([[260, 300], [260, 300]]);
    tap('in', 'oxygen', 50, 'bo');
    expect([each(), each(Infinity)]).toEqual([[260, 250], [260, 250]]);
    let writes = 0;
    doc.on('update', () => writes++);
    letSpareGo(CAP);
    expect(writes).toBe(0);
  });

  it('…and nothing else goes with that: not what waits of a can, nor what is in tanks that were taken off', () => {
    tap('in', 'hydrogen', 200);
    tap('out', 'oxygen', 30, 'bo');
    noteIceFuel('ann', 160);
    letSpareGo(CAP);
    expect([each(), each(Infinity)]).toEqual([[260, 300], [260, 330]]);
    tap('in', 'oxygen', 50, 'bo');
    expect([each(), each(Infinity)]).toEqual([[260, 280], [260, 280]]);
    // (Of a can that somebody else has just poured in, whose word on it is still to come.)
    noteTaps('cy', count({}, { oxygen: 30 }));
    noteIceFuel('ann', 170);
    letSpareGo(CAP);
    expect([each(), each(Infinity)]).toEqual([[270, 300], [270, 310]]);

    play(new Y.Doc());
    writeFuelLevel(CAP, CAP);
    tap('in', 'hydrogen', 250, 'ann', 200);
    drawn += 20;
    expect([each(200), each()]).toEqual([[30, 180], [30, 280]]);
    noteIceFuel('ann', 100);
    expect([each(200), each(Infinity)]).toEqual([[130, 200], [130, 380]]);
    letSpareGo(200);
    expect([each(200), each(Infinity)]).toEqual([[130, 200], [130, 300]]);
  });

  it('is right in tanks that nobody ever wrote anything about', () => {
    play(new Y.Doc());
    tap('out', 'hydrogen', 70);
    expect([each(), readFuelLevel(CAP)]).toEqual([[70, 0], 0]);
    tap('out', 'oxygen', 50);
    expect([each(), readFuelLevel(CAP), olderSees()]).toEqual([[70, 50], 50, 50]);
  });

  it('⚗️ is right in tanks for one of them alone, too', () => {
    own = { hydrogen: 200, oxygen: 0 };
    play(new Y.Doc());
    writeFuelLevel(100, 100);
    tap('out', 'hydrogen', 180, 'ann', 100);
    expect([each(100), readFuelLevel(100)]).toEqual([[280, 100], 100]);
    tap('in', 'hydrogen', 250, 'ann', 100);
    expect([each(100), readFuelLevel(100)]).toEqual([[30, 100], 30]);
  });

  it('is written once for each of them, and by nobody who only looks', () => {
    tap('in', 'hydrogen', 120);
    let writes = 0;
    doc.on('update', () => writes++);
    for (let i = 0; i < 3; i++) refoldFuel(CAP);
    writeFuelLevel(100, CAP);
    tap('out', 'oxygen', 500);
    const before = writes;
    // (…also while something waits for room.)
    for (let i = 0; i < 3; i++) refoldFuel(CAP);
    expect([writes, each(), each(Infinity)]).toEqual([before, [100, 300], [100, 720]]);
  });

  it('is nothing that a settlement which makes no sense says', () => {
    for (const bad of [null, 5, 'x', [], {}, { went: 5 }, { went: { hydrogen: 'x', oxygen: -3 }, came: null }, { went: { hydrogen: NaN } }]) {
      doc.getMap('ship').set('fuel', { level: 200, settled: { tapped: bad } });
      expect([each(), readFuelLevel(CAP)], JSON.stringify(bad)).toEqual([[200, 200], 200]);
    }
    // One that says more was taken in than anybody knows of: nothing is given back.
    doc.getMap('ship').set('fuel', { level: 200, settled: { tapped: { went: { hydrogen: 900, oxygen: 0 }, came: { hydrogen: 0, oxygen: 900 } } } });
    expect(each()).toEqual([200, 200]);
    tap('in', 'hydrogen', 50);
    expect(each()).toEqual([200, 200]);
  });
});

describe('two at the same moment', () => {
  it('who fill cans each have what they took, and it comes off the tanks twice', () => {
    const [a, b] = [doc, twin(doc)];
    tap('in', 'hydrogen', 100);
    play(b);
    tap('in', 'hydrogen', 150, 'bo');
    meet(a, b);
    for (const ship of [a, b]) {
      play(ship);
      expect([each(), readFuelLevel(CAP)]).toEqual([[50, 300], 50]);
      refoldFuel(CAP);
      expect([each(), olderSees()]).toEqual([[50, 300], 50]);
    }
    meet(a, b);
    for (const ship of [a, b]) expect([play(ship) === ship, each()]).toEqual([true, [50, 300]]);
  });

  it('who take more than there was owe that, and what comes in next makes up for it', () => {
    const [a, b] = [doc, twin(doc)];
    tap('in', 'hydrogen', 200);
    play(b);
    tap('in', 'hydrogen', 180, 'bo');
    meet(a, b);
    refoldFuel(CAP);
    expect([each(), readFuelLevel(CAP), readFuelAboard(CAP).level]).toEqual([[0, 300], 0, 0]);
    tap('out', 'hydrogen', 100, 'cy');
    expect([each(), readFuelLevel(CAP)]).toEqual([[20, 300], 20]);
  });

  it('counts beside a DEPART, whichever of the two the room keeps', () => {
    for (const first of [1, 2]) {
      const start = Object.assign(new Y.Doc(), { clientID: first });
      play(start);
      writeFuelLevel(CAP, CAP);
      const [a, b] = [start, Object.assign(twin(start), { clientID: 3 - first })];
      writeFuelLevel(readFuelLevel(CAP) - 90, CAP);
      play(b);
      tap('in', 'oxygen', 40);
      meet(a, b);
      for (const ship of [a, b]) {
        play(ship);
        expect([first, each(), readFuelLevel(CAP)]).toEqual([first, [210, 170], 170]);
        refoldFuel(CAP);
        expect([first, each(), olderSees()]).toEqual([first, [210, 170], 170]);
      }
    }
  });

  it('may still have what one of them let go into space as the other filled a can, and is the same for both', () => {
    for (const order of [0, 1]) {
      play(Object.assign(new Y.Doc(), { clientID: 1 + order }));
      writeFuelLevel(CAP, CAP);
      tap('in', 'hydrogen', 200);
      const [a, b] = [doc, Object.assign(twin(doc), { clientID: 2 - order })];
      noteIceFuel('ann', 160);
      letSpareGo(CAP);
      play(b);
      tap('in', 'oxygen', 50, 'bo');
      meet(a, b);
      const read = [a, b].map((ship) => { play(ship); refoldFuel(CAP); return [each(), each(Infinity)]; });
      expect(read[0]).toEqual(read[1]);
      expect([[260, 250], [260, 300]]).toContainEqual(read[0][0]);
    }
  });

  it('brings no draw back that was past what the tanks had', () => {
    writeFuelLevel(10, CAP);
    drawn = 4;
    expect(fuelCeiling('burnt', CAP)).toBe(10);
    tap('out', 'hydrogen', 100);
    tap('out', 'oxygen', 100);
    noteTaps('bo', count({}, { hydrogen: 50, oxygen: 50 }));
    // (What is in the level by now pays for more; what no level write has yet doesn't.)
    const { meters } = record();
    expect([fuelCeiling('burnt', CAP), meters]).toEqual([4 + 106, { burnt: 4 }]);
    readyFuel(200, CAP);
    expect(readFuelLevel(CAP)).toBe(156);
  });
});

describe('🚏 a ferry’s timetable', () => {
  const START = Date.UTC(2026, 8, 27, 14);
  const route = (homeRefuel: boolean): ShipRoute => ({
    stops: [0, 1].map((slot) => ({
      stationId: `st-${slot}`, name: `Stop ${slot}`, planetId: 'planet-sovereign', orbitSlot: slot,
      berth: { roomId: `room-${slot}`, farDoor: 'x+', anyGate: true }, waitSecs: 60,
    })),
    shape: 'backAndForth', shipPort: 'x-', robotDockId: 'dock-1', homeRefuel,
  });
  const BIG = 2000;
  let off = (): void => {};
  let holds = BIG;
  const start = (level = 1000, homeRefuel = false): void => {
    holds = BIG;
    writeFlightRecord({ status: 'docked', locationId: 'st-0' });
    writeFuelLevel(level, BIG);
    off = installRouteFlight({ capacity: () => holds, clock: () => START });
    const of = route(homeRefuel);
    writeShipRoute(of);
  };
  const go = (homeRefuel = false): void => {
    expect(startRouteFromHelm({ route: route(homeRefuel), now: START, startStop: 0, fuel: readFuelLevel(BIG), capacity: BIG })).not.toBeNull();
  };

  it('lets go of what has no room out of ice by itself, as it takes the ice in', () => {
    start(BIG);
    tap('in', 'hydrogen', 400, 'ann', BIG);
    go();
    noteIceFuel('ann', 200);
    let writes = 0;
    doc.on('update', () => writes++);
    letSpareGo(BIG);
    expect([writes, each(BIG)]).toEqual([0, [BIG - 200, BIG]]);
    expect(takeIceFuelOnRoute(BIG, START + 1000)).toBe(true);
    expect(each(BIG)).toEqual([BIG - 200, BIG]);
    expect(pauseRouteFromHelm({ now: START + 2000, capacity: BIG })).toBe('paused');
    tap('in', 'oxygen', 50, 'ann', BIG);
    expect(each(BIG)).toEqual([BIG - 200, BIG - 50]);
    off();
  });

  it('knows nothing of what somebody tapped who had not heard of it, and that counts once the ship is off the route', () => {
    start();
    const [a, b] = [doc, twin(doc)];
    go();
    play(b);
    tap('in', 'hydrogen', 300, 'bo', BIG);
    expect(each(BIG)).toEqual([700, 1000]);
    meet(a, b);
    for (const ship of [a, b]) {
      play(ship);
      expect([each(BIG), readFuelLevel(BIG)]).toEqual([[1000, 1000], 1000]);
      refoldFuel(BIG);
      expect([each(BIG), readFuelLevel(BIG)]).toEqual([[1000, 1000], 1000]);
    }
    play(a);
    expect(pauseRouteFromHelm({ now: START + 1000, capacity: BIG, apply: (level) => writeFuelLevel(level - 100, BIG) })).toBe('paused');
    meet(a, b);
    for (const ship of [a, b]) {
      play(ship);
      refoldFuel(BIG);
      expect([each(BIG), readFuelLevel(BIG)]).toEqual([[600, 900], 600]);
    }
    off();
  });

  it('is left with what the helm reads for a DEPART before it is: the level that the timetable has, and what it knows nothing of', () => {
    // Taken out and poured in, of the hydrogen and of the oxygen: and what there is then of both, if it was so much.
    for (const [full, hydrogen, oxygen, left] of [
      [350, -150, 0, 200], [350, 0, -400, -50], [350, 70, 0, 350], [350, 70, 90, 420], [350, -60, 1900, 290], [350, 0, 0, 350], [BIG, -50, 0, BIG - 50], [BIG, -20, 60, BIG - 20],
    ]) {
      for (const [ice, burnt] of [[0, 0], [60, 25]]) {
        play(new Y.Doc());
        drawn = 0;
        start(full);
        const [a, b] = [doc, twin(doc)];
        go();
        play(b);
        for (const [one, units] of [['hydrogen', hydrogen], ['oxygen', oxygen]] as const) if (units !== 0) tap(units < 0 ? 'in' : 'out', one, Math.abs(units), 'bo', BIG);
        expect([hydrogen, oxygen, readFuelOffRoute(BIG)]).toEqual([hydrogen, oxygen, readFuelLevel(BIG)]);
        meet(a, b);
        play(a);
        noteIceFuel('ann', ice);
        drawn = burnt;
        const reads = readFuelOffRoute(BIG);
        const holds = (level: number): number => Math.min(BIG, Math.max(0, level + ice - burnt));
        expect([hydrogen, oxygen, readFuelLevel(BIG), reads]).toEqual([hydrogen, oxygen, holds(full), holds(left)]);
        const seen: number[] = [];
        expect(pauseRouteFromHelm({ now: START + 1000, capacity: BIG, apply: (level) => seen.push(level) })).toBe('paused');
        expect([hydrogen, oxygen, seen, readFuelLevel(BIG), readFuelOffRoute(BIG)]).toEqual([hydrogen, oxygen, [reads], reads, reads]);
        off();
      }
    }
  });

  it('starts with what is left of what was tapped before, and that is not taken off twice', () => {
    start();
    const [a, b] = [doc, twin(doc)];
    // Bo's fold gives way to a level write of the helm's, and nobody has made it again yet.
    play(b);
    tap('in', 'hydrogen', 300, 'bo', BIG);
    play(a);
    writeFuelLevel(950, BIG);
    meet(a, b);
    play(a);
    expect(each(BIG)).toEqual([650, 950]);
    go();
    expect(readFuelLevel(BIG)).toBe(650);
    expect(stopRouteFromHelm({ now: START + 1000 })).not.toBeNull();
    expect(pauseRouteFromHelm({ now: START + 1000, capacity: BIG })).toBe('finished');
    expect([readShipRoute()?.startedAt, readFuelLevel(BIG)]).toEqual([undefined, 650]);
    refoldFuel(BIG);
    expect(readFuelLevel(BIG)).toBe(650);
    off();
  });

  // (With the home refill the level on record is as high as the tanks.)
  it.each([[false, 'all for both'], [true, 'all for both'], [false, 'partly for hydrogen alone'], [true, 'partly for hydrogen alone']] as const)(
    'has what there is more of one on top of its own level, from START to PAUSE (home refill %s, tanks %s)', (homeRefuel, tanks) => {
      if (tanks !== 'all for both') own = { hydrogen: 100, oxygen: 0 };
      start(400, homeRefuel);
      tap('out', 'hydrogen', 1500, 'ann', BIG);
      expect(each(BIG)).toEqual([1900, 400]);
      go(homeRefuel);
      expect([each(BIG), readFuelLevel(BIG), record().level]).toEqual([[1900, 400], 400, homeRefuel ? BIG : 400]);
      drawn = 50;
      expect([each(BIG), readFuelLevel(BIG)]).toEqual([[1850, 350], 350]);
      // REFUEL gives of both what is missing up to there, and of the one that there is more of nothing.
      expect([refuelShipRoute(BIG, START + 1000, 500), each(BIG), readFuelLevel(BIG)]).toEqual([true, [1850, 500], 500]);
      expect([pauseRouteFromHelm({ now: START + 2000, capacity: BIG }), each(BIG)]).toEqual(['paused', [1850, 500]]);
      expect([resumeRouteFromHelm({ now: START + 3000, capacity: BIG, stopIndex: 0 }), each(BIG)]).toEqual([true, [1850, 500]]);
      off();
    });

  it('has as much of both when a tank is taken off on the way, as far as the others hold that', () => {
    start(400, true);
    tap('out', 'hydrogen', 300, 'ann', BIG);
    go(true);
    for (const [now, has] of [[1500, [700, 400]], [600, [600, 400]], [BIG, [700, 400]]] as const) {
      holds = now;
      expect([now, each(now)]).toEqual([now, has]);
    }
    off();
  });
});
