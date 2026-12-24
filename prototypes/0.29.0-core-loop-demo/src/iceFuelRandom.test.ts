/** 🧊⛽ Fuel made of ice (iceFuelDoc.ts) aboard with three players whose games
 *  lose touch with each other now and then. In a random order they put ice in,
 *  draw fuel, write the level and see to a ferry. Once they have all heard from
 *  each other, every unit has counted once, and each game reads the same. */

import { afterEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { pauseRouteFromHelm, resumeRouteFromHelm, startRouteFromHelm } from './helmRoute';
import { bindIceFuelDoc, noteIceFuel } from './iceFuelDoc';
import { routeLegFuel } from './pilotRoute';
import {
  bindShipDoc, fuelDrawDeficit, readFuelAboard, readFuelLevel, readyFuel, refoldFuel, setFuelDrawMeter, writeFlightRecord, writeFuelLevel,
  type FuelRecord,
} from './shipDoc';
import { installRouteFlight, readRouteFlight, refuelShipRoute, takeIceFuelOnRoute } from './shipRoute';
import type { ShipRoute } from './shipRoute';
import { TRIM_FUEL, TRIM_STEP_KM, bindStationKeepingDoc, readFuelDrawn, readOrbitTrim, writeTrimBurn } from './stationKeeping';

/** How many random runs each test makes, and how long it may take. */
const RUNS = 150;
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
  }
  putIn(who: number, fuel: number): void {
    this.made[who] += fuel;
    noteIceFuel(`pack-${who}`, this.made[who]);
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

describe('🧊⛽ three players who lose touch now and then', () => {
  let off = (): void => {};
  afterEach(() => {
    off();
    setFuelDrawMeter(METER, null);
    setFuelDrawMeter('ice', null);
  });

  it('put ice in, draw fuel and write the level: each counts once', () => {
    for (let seed = 1; seed <= RUNS; seed++) {
      const crew = new Crew(seed);
      const { pick, log } = crew;
      const drawn = drawsOf(crew);
      const full = [100, 300, 1000][pick(3)];
      let capacity = full;
      let all = pick(full);
      crew.play(0);
      writeFuelLevel(all, capacity);
      crew.meetAll();
      log.push(`tanks for ${capacity}, ${all} in them`);
      /** What the helm forgets with a level write: what tanks that were taken off have in them. */
      const away = (): number => aboard(full) - aboard(capacity);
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
            all += 20 * amount;
            log.push(`${who} puts ${20 * amount} in`);
            break;
          case 1: case 2:
            if (!pays) break;
            readyFuel(amount, capacity);
            drawn().set(`${who}`, (drawn().get(`${who}`) ?? 0) + fuelDrawDeficit(METER) + amount);
            all -= amount;
            log.push(`${who} draws ${amount} of ${level}`);
            break;
          case 3:
            if (who > 0 || !pays) break;
            all -= amount + away();
            writeFuelLevel(level - amount, capacity);
            log.push(`the helm flies off for ${amount} of ${level}`);
            break;
          case 4:
            // (At 0 something may be owing, which a REFUEL forgives.)
            if (who > 0 || level === 0 || level >= Math.min(100, capacity)) break;
            all += Math.min(100, capacity) - aboard(full);
            writeFuelLevel(100, capacity);
            log.push(`the helm refuels from ${level}`);
            break;
          case 5:
            capacity = pick(2) === 0 ? full : (full * pick(4)) / 4;
            log.push(`tanks for ${capacity} are on`);
            break;
          default:
            crew.someMeet(who, capacity);
        }
      }
      crew.meetAll();
      for (const who of [0, 1, 2]) {
        crew.play(who);
        expect([aboard(full), readFuelLevel(full)], log.join('\n')).toEqual([all, Math.max(0, Math.min(all, full))]);
        refoldFuel(capacity);
      }
      capacity = full;
      crew.meetAll();
      for (const who of [0, 1, 2]) {
        crew.play(who);
        // A game from before the ice goes by the record as it stands.
        const { level, meters } = crew.ship.getMap('ship').get('fuel') as FuelRecord;
        const since = sumOf(drawn().values()) - (meters?.[METER] ?? 0);
        expect([aboard(capacity), Math.max(0, level - since)], log.join('\n')).toEqual([all, readFuelAboard(capacity).own]);
      }
      crew.putIn(2, 40);
      expect(aboard(capacity), log.join('\n')).toBe(all + 40);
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
      let all = least + pick(3);
      let fired = 0;
      let steps = 0;
      let capacity = FULL;
      play(0);
      writeFuelLevel(all, capacity);
      crew.meetAll();
      log.push(`${all} in the tanks`);
      for (let step = 0; step < STEPS; step++) {
        const who = pick(3);
        play(who);
        const level = readFuelLevel(capacity);
        switch (pick(plenty ? 10 : 7)) {
          case 0: {
            const fuel = 1 + pick(3);
            crew.putIn(who, fuel);
            all += fuel;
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
            log.push(`tanks for ${capacity} are on`);
            break;
          case 7:
            if (who > 0) break;
            // (What there is no room for stays on top.)
            all += Math.min(60, capacity) + readFuelAboard(capacity).waiting - aboard(FULL);
            writeFuelLevel(60, capacity);
            log.push(`the helm puts 60 in for ${level}`);
            break;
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
        expect([readFuelDrawn(), trim, aboard(FULL)], log.join('\n')).toEqual([count * TRIM_FUEL, up, all - count * TRIM_FUEL]);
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
      writeFuelLevel(FIRST, CAPACITY);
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
