/** 🧊⛽ Fuel made of ice (iceFuelDoc.ts) aboard with three players whose games
 *  lose touch with each other now and then. In a random order they put ice in,
 *  draw fuel, write the level and see to a ferry. Once they have all heard from
 *  each other, every unit has counted once, and each game reads the same. ⚗️ So it
 *  is with tanks for hydrogen and for oxygen too, and where there is more of one,
 *  🛢️ and as they take some of either out in gas cans, and pour it in (tapsDoc.ts). */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { noCount } from './crates';
import { pauseRouteFromHelm, resumeRouteFromHelm, startRouteFromHelm } from './helmRoute';
import { bindIceFuelDoc, noteIceFuel } from './iceFuelDoc';
import { routeLegFuel } from './pilotRoute';
import { PROPELLANTS, lesser, ofEach, type OfEach } from './propellants';
import {
  bindShipDoc, fuelDrawDeficit, readFuelAboard, readFuelLevel, readPropellants, readyFuel, refoldFuel, setFuelDrawMeter, setOwnTanks,
  tankRoom, writeFlightRecord, writeFuelLevel, type FuelRecord,
} from './shipDoc';
import { installRouteFlight, readRouteFlight, refuelShipRoute, takeIceFuelOnRoute } from './shipRoute';
import type { ShipRoute } from './shipRoute';
import { bindTapsDoc, noteTaps } from './tapsDoc';
import { TRIM_FUEL, TRIM_STEP_KM, bindStationKeepingDoc, readFuelDrawn, readOrbitTrim, writeTrimBurn } from './stationKeeping';

/** How many random runs each test makes, and how long it may take. */
const RUNS = 100;
const LIMIT_MS = 30_000;
const STEPS = 24;

/** Numbers in [0, 1) that a seed gives, the same each time. */
function draws(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

/** Three games' copies of one ship. Which of two writes at once Yjs keeps goes
 *  by the games' numbers, so those are in a random order. */
class Crew {
  readonly pick: (n: number) => number;
  readonly ships: Y.Doc[];
  /** The ship of the player whose game is at work. */
  ship: Y.Doc;
  /** All the fuel each player ever made of ice. */
  readonly made = [0, 0, 0];
  /** 🛢️ All that each ever took out in gas cans ('in'), and poured in. */
  readonly tapped = [0, 1, 2].map(() => ({ in: { hydrogen: 0, oxygen: 0 }, out: { hydrogen: 0, oxygen: 0 } }));
  readonly log: string[];

  constructor(readonly seed: number) {
    const draw = draws(seed);
    this.pick = (n) => Math.floor(draw() * n);
    const ids = [11, 22, 33];
    this.ships = [3, 2, 1].map((left) => Object.assign(new Y.Doc(), { clientID: ids.splice(this.pick(left), 1)[0] }));
    this.ship = this.ships[0];
    this.log = [`seed ${seed}, games ${this.ships.map((ship) => ship.clientID)}`];
  }

  /** Player `who`'s game is the one at work from here on. */
  play(who: number): void {
    this.ship = this.ships[who];
    bindShipDoc(this.ship);
    bindIceFuelDoc(this.ship);
    bindTapsDoc(this.ship);
  }
  putIn(who: number, fuel: number): void {
    this.made[who] += fuel;
    noteIceFuel(`pack-${who}`, this.made[who]);
  }
  /** 🛢️ As gasCanHere.ts does it. */
  tap(who: number, way: 'in' | 'out', one: keyof OfEach, units: number, capacity: number): void {
    this.tapped[who][way][one] += units;
    noteTaps(`pack-${who}`, { in: { ...noCount().in, ...this.tapped[who].in }, out: { ...noCount().out, ...this.tapped[who].out } });
    refoldFuel(capacity);
  }
  meet(a: number, b: number): void {
    Y.applyUpdate(this.ships[b], Y.encodeStateAsUpdate(this.ships[a]));
    Y.applyUpdate(this.ships[a], Y.encodeStateAsUpdate(this.ships[b]));
  }
  meetAll(): void {
    this.meet(0, 1);
    this.meet(1, 2);
    this.meet(0, 1);
  }
  /** Player `who` hears from one other, or from both, and some of the games look
   *  after the tanks' record. */
  someMeet(who: number, capacity: number, play = (one: number): void => this.play(one)): void {
    const other = this.pick(5);
    if (other > 1) this.meetAll();
    else this.meet(who, (who + 1 + other) % 3);
    const look = [0, 1, 2].filter(() => this.pick(2) === 0);
    for (const one of look) {
      play(one);
      refoldFuel(capacity);
    }
    this.log.push(`${other > 1 ? 'all meet' : `${who} meets ${(who + 1 + other) % 3}`}, and ${look} look`);
  }
}

const METER = 'test-draws';
/** What each player has drawn, through a meter of its own. */
function drawsOf(crew: Crew): () => Y.Map<number> {
  const drawn = (): Y.Map<number> => crew.ship.getMap('draws');
  setFuelDrawMeter(METER, { read: () => sumOf(drawn().values()), subscribe: () => () => {} });
  return drawn;
}
const sumOf = (of: Iterable<number>): number => [...of].reduce((a, b) => a + b, 0);
/** All there is, with what the tanks have no room for yet, or less than nothing
 *  where that is owing. */
const aboard = (capacity: number): number => { const { own, added, owing } = readFuelAboard(capacity); return own + added - owing; };

const NONE: OfEach = { hydrogen: 0, oxygen: 0 };

describe.each<[string, OfEach, number]>([
  ['tanks for both', NONE, 0],
  ['⚗️ tanks for hydrogen and for oxygen too', { hydrogen: 90, oxygen: 140 }, 0],
  ['⚗️ more oxygen than hydrogen', { hydrogen: 90, oxygen: 1e6 }, 70],
])('🧊⛽ three players who lose touch now and then, with %s', (_, ownTanks, more) => {
  let off = (): void => {};
  /** Those of them that are on. */
  let own = ownTanks;
  beforeEach(() => {
    own = ownTanks;
    setOwnTanks(() => own);
  });
  afterEach(() => {
    off();
    setOwnTanks(() => NONE);
    setFuelDrawMeter(METER, null);
    setFuelDrawMeter('ice', null);
  });
  /** The helm's level write, and what there is `more` of oxygen from then on. */
  const fill = (ship: Y.Doc, level: number, capacity: number): void => {
    writeFuelLevel(level, capacity);
    if (more === 0) return;
    const map = ship.getMap('ship');
    const { name, fuel } = map.get('fuelWrite') as { name: string; fuel: FuelRecord };
    const { hydrogen, oxygen } = fuel.settled!.onTop as OfEach;
    const settled = { ...fuel.settled, onTop: { hydrogen, oxygen: oxygen + more } };
    ship.transact(() => {
      map.set('fuel', { ...map.get('fuel') as FuelRecord, settled });
      map.set('fuelWrite', { name, fuel: { ...fuel, settled } });
    });
  };
  /** Of tanks that are for `full` in all, as many are on as hold this much. */
  const tanksFor = (capacity: number, full: number, pick: Crew['pick']): void => {
    const most = lesser(ownTanks);
    const both = pick(2) === 0 ? Math.min(full - most, capacity) : Math.max(0, capacity - most);
    const less = pick(3);
    own = capacity === full ? ownTanks : {
      hydrogen: less === 0 ? ownTanks.hydrogen : capacity - both, oxygen: less === 1 ? ownTanks.oxygen : capacity - both,
    };
  };
  /** What the helm's level write leaves of `all` there is of each, where it finds
   *  `now` in the tanks: with what these have no room for yet on top, and without
   *  what is in tanks that were taken off. */
  const written = (all: OfEach, capacity: number, to: (now: number) => number): void => {
    const [now, before, { waiting }] = [readPropellants(capacity), readPropellants(Infinity), readFuelAboard(capacity)];
    for (const one of PROPELLANTS) all[one] += to(now[one]) + waiting - before[one];
  };
  /** With every tank on, `full` in all, there is what there should be of each:
   *  `all`, less what was `burnt`. */
  const counts = (all: OfEach, full: number, log: readonly string[], burnt = 0): void => {
    own = ownTanks;
    const left = ofEach((one) => Math.max(0, all[one] - burnt));
    const { waiting } = readFuelAboard(full);
    const room = tankRoom(full);
    expect([aboard(full), readFuelLevel(full), readPropellants(full), readPropellants(Infinity)], log.join('\n')).toEqual([
      lesser(all) - burnt, Math.min(lesser(left), full), ofEach((one) => Math.max(0, Math.min(left[one] - waiting, room[one]))), left,
    ]);
  };

  it('put ice in, draw fuel and write the level: each counts once', () => {
    for (let seed = 1; seed <= RUNS; seed++) {
      const crew = new Crew(seed);
      const { pick, log } = crew;
      const drawn = drawsOf(crew);
      const full = [100, 300, 1000][pick(3)];
      let capacity = full;
      own = ownTanks;
      const start = pick(full);
      const all: OfEach = { hydrogen: start, oxygen: start + more };
      const comes = (fuel: number): void => { all.hydrogen += fuel; all.oxygen += fuel; };
      crew.play(0);
      fill(crew.ship, start, capacity);
      crew.meetAll();
      log.push(`tanks for ${capacity}, ${start} in them`);
      for (let step = 0; step < STEPS; step++) {
        const who = pick(3);
        crew.play(who);
        const level = readFuelLevel(capacity);
        const amount = 1 + pick(60);
        // (With what the others have done meanwhile, which `who` may not know, it may be more than there is.)
        const pays = amount <= level;
        switch (pick(7)) {
          case 0:
            crew.putIn(who, 20 * amount);
            comes(20 * amount);
            log.push(`${who} puts ${20 * amount} in`);
            break;
          case 1: case 2:
            if (!pays) break;
            readyFuel(amount, capacity);
            drawn().set(`${who}`, (drawn().get(`${who}`) ?? 0) + fuelDrawDeficit(METER) + amount);
            comes(-amount);
            log.push(`${who} draws ${amount} of ${level}`);
            break;
          case 3:
            if (who > 0 || !pays) break;
            written(all, capacity, (now) => now - amount);
            writeFuelLevel(level - amount, capacity);
            log.push(`the helm flies off for ${amount} of ${level}`);
            break;
          case 4:
            // (At 0 something may be owing, which a REFUEL forgives.)
            if (who > 0 || level === 0 || level >= Math.min(100, capacity)) break;
            written(all, capacity, (now) => Math.max(now, Math.min(100, capacity)));
            writeFuelLevel(100, capacity);
            log.push(`the helm refuels from ${level}`);
            break;
          case 5:
            capacity = pick(2) === 0 ? full : (full * pick(4)) / 4;
            tanksFor(capacity, full, pick);
            log.push(`tanks for ${capacity} are on, ${JSON.stringify(own)}`);
            break;
          default:
            crew.someMeet(who, capacity);
        }
      }
      crew.meetAll();
      const now = own;
      for (const who of [0, 1, 2]) {
        crew.play(who);
        counts(all, full, log);
        own = now;
        refoldFuel(capacity);
      }
      crew.meetAll();
      for (const who of [0, 1, 2]) {
        crew.play(who);
        counts(all, full, log);
        // A game from before the ice goes by the record as it stands, and never sees
        // more than there is.
        const { level, meters } = crew.ship.getMap('ship').get('fuel') as FuelRecord;
        const since = sumOf(drawn().values()) - (meters?.[METER] ?? 0);
        const both = tankRoom(full).both;
        const [sees, most] = [Math.max(0, Math.min(level, both) - since), Math.min(both, readFuelAboard(full).own)];
        if (lesser(ownTanks) === 0) expect(sees, log.join('\n')).toBe(most);
        else expect(sees, log.join('\n')).toBeLessThanOrEqual(most);
      }
      crew.putIn(2, 40);
      comes(40);
      counts(all, full, log);
    }
  }, LIMIT_MS);

  it('🛢️ fill gas cans and empty them there, too, beside all of that: each counts once', () => {
    // (Tanks that are never full: what has no room waits, and that is another story, below.)
    const CAPACITY = 100_000;
    for (let seed = 1; seed <= RUNS; seed++) {
      const crew = new Crew(seed);
      const { pick, log } = crew;
      const drawn = drawsOf(crew);
      const start = 200 + pick(2000);
      const all: OfEach = { hydrogen: start, oxygen: start + more };
      crew.play(0);
      fill(crew.ship, start, CAPACITY);
      crew.meetAll();
      log.push(`${start} in the tanks`);
      for (let step = 0; step < STEPS; step++) {
        const who = pick(3);
        crew.play(who);
        const level = readFuelLevel(CAPACITY);
        const amount = 1 + pick(400);
        const one = PROPELLANTS[pick(2)];
        switch (pick(9)) {
          case 0:
            crew.putIn(who, amount);
            for (const each of PROPELLANTS) all[each] += amount;
            log.push(`${who} puts ${amount} in`);
            break;
          case 1:
            if (amount > level) break;
            readyFuel(amount, CAPACITY);
            drawn().set(`${who}`, (drawn().get(`${who}`) ?? 0) + fuelDrawDeficit(METER) + amount);
            for (const each of PROPELLANTS) all[each] -= amount;
            log.push(`${who} draws ${amount} of ${level}`);
            break;
          case 2:
            if (who > 0 || amount > level) break;
            for (const each of PROPELLANTS) all[each] -= amount;
            writeFuelLevel(level - amount, CAPACITY);
            log.push(`the helm flies off for ${amount} of ${level}`);
            break;
          case 3: case 4:
            if (amount > readPropellants(CAPACITY)[one]) break;
            crew.tap(who, 'in', one, amount, CAPACITY);
            all[one] -= amount;
            log.push(`${who} fills a can with ${amount} ${one}`);
            break;
          case 5: case 6:
            crew.tap(who, 'out', one, amount, CAPACITY);
            all[one] += amount;
            log.push(`${who} pours ${amount} ${one} in`);
            break;
          default:
            crew.someMeet(who, CAPACITY);
        }
      }
      crew.meetAll();
      for (const look of [false, true]) {
        for (const who of [0, 1, 2]) {
          crew.play(who);
          counts(all, CAPACITY, log);
          if (look) continue;
          refoldFuel(CAPACITY);
        }
        crew.meetAll();
      }
      // A game that knows of the ice and nothing of cans finds as much fuel, by the record as it stands.
      const { level, meters, settled } = crew.ship.getMap('ship').get('fuel') as FuelRecord;
      const since = sumOf(crew.made) - (meters?.ice ?? 0) - sumOf(drawn().values()) + (meters?.[METER] ?? 0);
      const onTop = (settled?.onTop as OfEach | undefined) ?? NONE;
      expect(Math.max(0, level + lesser(onTop) + since), log.join('\n')).toBe(Math.max(0, lesser(all)));
    }
  }, LIMIT_MS);

  it('🛢️ …and nothing of it is lost where the tanks have no room for it, or some of them are off', () => {
    for (let seed = 1; seed <= RUNS; seed++) {
      const crew = new Crew(seed);
      const { pick, log } = crew;
      const full = [100, 300, 1000][pick(3)];
      let capacity = full;
      own = ownTanks;
      const start = pick(full);
      const all: OfEach = { hydrogen: start, oxygen: start + more };
      crew.play(0);
      fill(crew.ship, start, capacity);
      crew.meetAll();
      log.push(`tanks for ${capacity}, ${start} in them`);
      for (let step = 0; step < STEPS; step++) {
        const who = pick(3);
        crew.play(who);
        const amount = 1 + pick(full);
        const one = PROPELLANTS[pick(2)];
        switch (pick(7)) {
          case 0:
            crew.putIn(who, amount);
            for (const each of PROPELLANTS) all[each] += amount;
            log.push(`${who} puts ${amount} in`);
            break;
          case 1: case 2: {
            const takes = Math.min(amount, Math.floor(readPropellants(capacity)[one]));
            crew.tap(who, 'in', one, takes, capacity);
            all[one] -= takes;
            log.push(`${who} fills a can with ${takes} ${one}`);
            break;
          }
          case 3: case 4:
            crew.tap(who, 'out', one, amount, capacity);
            all[one] += amount;
            log.push(`${who} pours ${amount} ${one} in`);
            break;
          case 5:
            capacity = pick(2) === 0 ? full : (full * pick(4)) / 4;
            tanksFor(capacity, full, pick);
            log.push(`tanks for ${capacity} are on, ${JSON.stringify(own)}`);
            break;
          default:
            crew.someMeet(who, capacity);
        }
      }
      crew.meetAll();
      for (const who of [0, 1, 2]) {
        crew.play(who);
        own = ownTanks;
        const reads = readPropellants(Infinity);
        expect(reads, log.join('\n')).toEqual(ofEach((one) => Math.max(0, all[one])));
        // However often anybody looks, and as soon as there is room for all of it.
        for (let i = 0; i < 3; i++) refoldFuel(full);
        const room = tankRoom(full);
        expect([readPropellants(Infinity), readPropellants(full)], log.join('\n')).toEqual([reads, { hydrogen: expect.any(Number), oxygen: expect.any(Number) }]);
        for (const one of PROPELLANTS) expect(readPropellants(full)[one], log.join('\n')).toBeLessThanOrEqual(room[one]);
        crew.meetAll();
      }
    }
  }, LIMIT_MS);

  it('fire trim burns and put ice in: no burn is lost, and each that counts is paid for', () => {
    const FULL = 100;
    const START = Date.UTC(2026, 8, 27, 14);
    for (let seed = 1; seed <= RUNS; seed++) {
      const crew = new Crew(seed);
      const { pick, log } = crew;
      const play = (who: number): void => {
        crew.play(who);
        bindStationKeepingDoc(crew.ship);
      };
      /** A burn in a game from before the ice clears all that the record as it stands says is settled. */
      const clear = (): void => {
        const { settled } = crew.ship.getMap('ship').get('fuel') as FuelRecord;
        const { burns } = (settled?.stationKeeping ?? { burns: [] }) as { burns: string[] };
        for (const key of burns) crew.ship.getMap('stationKeeping').delete(key);
      };
      // Where there is always enough, every burn counts.
      const plenty = pick(2) === 1;
      const least = plenty ? STEPS + 1 : 0;
      const start = least + pick(3);
      const all: OfEach = { hydrogen: start, oxygen: start + more };
      let fired = 0;
      let steps = 0;
      let capacity = FULL;
      own = ownTanks;
      play(0);
      fill(crew.ship, start, capacity);
      crew.meetAll();
      log.push(`${start} in the tanks`);
      for (let step = 0; step < STEPS; step++) {
        const who = pick(3);
        play(who);
        const level = readFuelLevel(capacity);
        switch (pick(plenty ? 10 : 7)) {
          case 0: {
            const fuel = 1 + pick(3);
            crew.putIn(who, fuel);
            for (const one of PROPELLANTS) all[one] += fuel;
            log.push(`${who} puts ${fuel} in`);
            break;
          }
          case 1: case 2: case 3:
            if (level < TRIM_FUEL) break;
            fired += 1;
            steps += fired % 2 ? 1 : -1;
            if (pick(2) === 0) clear();
            expect(writeTrimBurn({
              planetId: 'planet-sovereign', slot: 0, dir: fired % 2 ? 'raise' : 'lower', at: START + 1000 * step, fuel: TRIM_FUEL, cap: capacity,
            })).toBe(true);
            log.push(`${who} burns 1 of ${level}`);
            break;
          case 6:
            capacity = pick(2) === 0 ? FULL : plenty ? 50 : pick(6);
            tanksFor(capacity, FULL, pick);
            log.push(`tanks for ${capacity} are on, ${JSON.stringify(own)}`);
            break;
          case 7: {
            if (who > 0) break;
            const to = Math.min(60, capacity);
            written(all, capacity, (now) => Math.max(now - Math.max(0, level - to), to));
            writeFuelLevel(60, capacity);
            log.push(`the helm puts 60 in for ${level}`);
            break;
          }
          case 8: case 9:
            // As before a draw that only the ice could pay for.
            readyFuel(capacity, capacity);
            log.push(`${who} has it all in the level`);
            break;
          default:
            crew.someMeet(who, capacity, play);
        }
      }
      crew.meetAll();
      const [count, up] = [readFuelDrawn() / TRIM_FUEL, (readOrbitTrim()?.dRadiusKm ?? 0) / TRIM_STEP_KM];
      if (plenty) expect([count, up], log.join('\n')).toEqual([fired, steps]);
      else expect(count, log.join('\n')).toBeLessThanOrEqual(fired);
      for (const who of [0, 1, 2]) {
        play(who);
        const trim = (readOrbitTrim()?.dRadiusKm ?? 0) / TRIM_STEP_KM;
        expect([readFuelDrawn(), trim], log.join('\n')).toEqual([count * TRIM_FUEL, up]);
        counts(all, FULL, log, count * TRIM_FUEL);
      }
    }
  }, LIMIT_MS);

  it('ride a ferry and put ice in: it counts once, whatever the helm does', () => {
    const CAPACITY = 2000;
    const FIRST = 300;
    const START = Date.UTC(2026, 8, 27, 14);
    const route: ShipRoute = {
      stops: [0, 1].map((slot) => ({
        stationId: `st-${slot}`, name: `Stop ${slot}`, planetId: 'planet-sovereign', orbitSlot: slot,
        berth: { roomId: `room-${slot}`, farDoor: 'x+', anyGate: true }, waitSecs: 60,
      })),
      shape: 'backAndForth', shipPort: 'x-', robotDockId: 'dock-1', homeRefuel: false,
    };
    const leg = routeLegFuel(route, 0, 1)!;
    expect(routeLegFuel(route, 1, 0)).toBe(leg);
    /** The clock of the game at work. */
    let now = START;
    off = installRouteFlight({ capacity: () => CAPACITY, clock: () => now });
    for (let seed = 1; seed <= RUNS; seed++) {
      const crew = new Crew(seed);
      const { pick, log } = crew;
      const drawn = drawsOf(crew);
      // No two clocks more than a minute apart, as far as the timetable goes along with that.
      const clocks = [0, 0, 0].map(() => pick(2) * 1000 * (pick(60) - 30));
      let clock = START;
      now = clock + clocks[0];
      crew.play(0);
      writeFlightRecord({ status: 'docked', locationId: 'st-0' });
      fill(crew.ship, FIRST, CAPACITY);
      crew.putIn(0, 40 * pick(2));
      expect(startRouteFromHelm({ route, now, startStop: 0, fuel: readFuelLevel(CAPACITY), capacity: CAPACITY })).not.toBeNull();
      crew.meetAll();
      log.push(`clocks off by ${clocks.map((ms) => ms / 1000)} s, ${FIRST + crew.made[0]} aboard`);
      /** What REFUEL put in, each amount told from any sum of the others. */
      const refuels: number[] = [];
      /** The stop where the helm took the ship off the route. */
      let paused: number | null = null;
      for (let step = 0; step < STEPS; step++) {
        const who = pick(3);
        now = clock + clocks[who];
        crew.play(who);
        const flight = readRouteFlight(now)!;
        const where = `${flight.status} ${flight.legSeq}${flight.paused ? ' off the route' : ''}`;
        switch (pick(10)) {
          case 0: case 1: case 2: {
            const fuel = 20 * pick(6);
            crew.putIn(who, fuel);
            log.push(`${who} puts ${fuel} in, ${where}, into the timetable: ${takeIceFuelOnRoute(CAPACITY, now)}`);
            break;
          }
          case 3: {
            const more = [1000.5, 100.25, 10.125][refuels.length];
            if (who > 0 || !(aboard(CAPACITY) + more <= CAPACITY)) break;
            if (!refuelShipRoute(CAPACITY, now, aboard(CAPACITY) + more)) break;
            refuels.push(more);
            log.push(`the helm puts ${more} in, ${where}`);
            break;
          }
          case 4: case 5:
            clock += 1000 * (20 + pick(400));
            log.push(`${(clock - START) / 1000} s`);
            break;
          case 7:
            drawn().set(`${who}`, (drawn().get(`${who}`) ?? 0) + fuelDrawDeficit(METER) + 1);
            log.push(`${who} draws 1, ${where}`);
            break;
          case 6:
            if (who > 0) break;
            if (paused === null && flight.status === 'docked' && step > STEPS / 3) {
              // By hand to the next stop, for as much as the ferry burns: for a rider who has not heard of it, it
              // flies there by its timetable, and what they write at a later stop may be what counts.
              expect(pauseRouteFromHelm({ now, capacity: CAPACITY, apply: (level) => writeFuelLevel(level - leg, CAPACITY) })).toBe('paused');
              paused = flight.legSeq;
              log.push(`the helm flies on by hand, ${where}`);
            } else if (flight.paused) {
              expect(resumeRouteFromHelm({ now, capacity: CAPACITY, stopIndex: (flight.legSeq + 1) % 2 })).toBe(true);
              log.push(`the helm goes on with the route, ${readRouteFlight(now)!.legSeq}`);
            }
            break;
          default:
            crew.someMeet(who, CAPACITY);
        }
      }
      crew.meetAll();
      now = clock;
      const extra = [0, 1, 2].map((who) => {
        crew.play(who);
        const flight = readRouteFlight(now)!;
        const legs = flight.legSeq + (flight.status === 'in-flight' || flight.paused ? 1 : 0);
        // (A REFUEL brings both up to a level, and so what there is more of oxygen may be less now.)
        const [level, { hydrogen, oxygen }] = [readFuelLevel(CAPACITY), readPropellants(CAPACITY)];
        expect([hydrogen, Math.min(Math.max(oxygen, level), level + more)], log.join('\n')).toEqual([level, oxygen]);
        return aboard(CAPACITY) + legs * leg + sumOf(drawn().values()) - FIRST - sumOf(crew.made);
      });
      // Nothing but REFUELs. (One of those is lost to a rider's entry at the same moment, and pressed again.)
      const sums = refuels.reduce((all, more) => [...all, ...all.map((sum) => sum + more)], [0]);
      expect(extra, log.join('\n')).toEqual([extra[0], extra[0], extra[0]]);
      expect(sums, log.join('\n')).toContain(extra[0]);
      // The timetable has it all once the ferry is at a stop.
      const flight = readRouteFlight(now)!;
      if (flight.paused) continue;
      if (flight.status !== 'docked') now = flight.arrivesAt! + 1000;
      takeIceFuelOnRoute(CAPACITY, now);
      const { added, waiting } = readFuelAboard(CAPACITY);
      expect(added, log.join('\n')).toBe(waiting);
    }
  }, LIMIT_MS);
});
