// silentRing.ts tests: the Silent Ring as a place a ship flies to and home
// from, through the ship's own doc; what a game from before the Ring makes of
// one there; and where it lies seen from outside.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { castOffPlaces, completeArrival, shipPlaceId } from './shipArrival';
import { undockPoseFrom } from './freeFlightPilot';
import { compressAltitudeKm } from './farOrbits';
import { maxAltitudeKm, orbitForSlot } from './orbits';
import {
  TANK_CAPACITY, bindShipDoc, canDepart, isFlightRecord, readFlightRecord, readRestPlace, writeFlightRecord, writeRestPlace,
  type DepartContext,
} from './shipDoc';
import {
  RING_APPROACH_MS, RING_FUEL, RING_NAME, RING_RADIUS_KM, RING_TRAVEL_MS, isRing, ringDestination, ringLegPoint, ringNearness,
  ringPlanet, ringPoint, ringStay,
} from './silentRing';
import {
  DEFAULT_STATIONS, destinationsFrom, findStation, isKnownStation, localStationId, locationPlanet, planHop, setStationDirectory,
  type StationDestination,
} from './stationDirectory';
import { ADRIFT_PREFIX, PLANETS, adriftAt, adriftPlace, planetById, ringAt, setRoomStationResolver, roomAdriftPlace } from './stations';

const RING = ringAt('planet-sovereign');
const RING_FROM_ARIS = ringAt('planet-aris');
const NOW = Date.now();

afterEach(() => { setStationDirectory(null); setRoomStationResolver(null); });

const station = (id: string, planetId: string, extra: Partial<StationDestination> = {}): StationDestination => ({
  id, name: id.toUpperCase(), planetId, fuelCost: 10, travelMs: 60_000, ...extra,
});

const ready: DepartContext = {
  flightCapable: true, currentStatus: 'docked', currentFuel: TANK_CAPACITY, destinationId: RING, chainedDoors: [], ownerAuthorized: true,
};

describe('the Ring as a place', () => {
  it('is an adrift place of its own, which names the planet a ship came from', () => {
    expect(adriftPlace(RING)).toEqual({ planetId: 'planet-sovereign', orbitSlot: 0, ring: true });
    expect(adriftPlace(RING_FROM_ARIS)).toEqual({ planetId: 'planet-aris', orbitSlot: 0, ring: true });
    expect(ringPlanet(RING_FROM_ARIS)).toBe('planet-aris');
    expect(locationPlanet(RING_FROM_ARIS)).toBe('planet-aris');
    expect(isRing(RING)).toBe(true);
  });

  it('is never open orbit, and open orbit is never the Ring', () => {
    expect(adriftPlace(adriftAt('planet-sovereign', 0))).toEqual({ planetId: 'planet-sovereign', orbitSlot: 0 });
    for (const id of [adriftAt('planet-sovereign', 0), 'belt-ring', 'high-orbit', '', undefined]) expect(isRing(id)).toBe(false);
  });

  it('reads whatever slot, orbit or planet a peer names there as the plain Ring', () => {
    expect(adriftPlace('adrift:belt-ring/planet-aris:7')).toEqual({ planetId: 'planet-aris', orbitSlot: 0, ring: true });
    expect(adriftPlace('adrift:belt-ring/planet-aris:0@9000,1')).toEqual({ planetId: 'planet-aris', orbitSlot: 0, ring: true });
    expect(adriftPlace('adrift:belt-ring/nowhere:0')).toEqual({ planetId: 'planet-sovereign', orbitSlot: 0, ring: true });
    expect(adriftPlace('adrift:belt-ring/planet-aris:99')).toBeNull();
    expect(adriftPlace('adrift:belt-ring/planet-aris')).toBeNull();
  });

  it('is open orbit to a game from before it, so a ship sent there still lands and flies on', () => {
    // v0.57.0's adriftPlace: the planet is all before the last colon, read
    // through planetById, and the slot is all after it.
    const old = (id: string) => {
      const rest = id.slice(ADRIFT_PREFIX.length);
      const cut = rest.lastIndexOf(':');
      return { planetId: planetById(rest.slice(0, cut)).id, orbitSlot: Number(rest.slice(cut + 1)) };
    };
    expect(old(RING)).toEqual({ planetId: 'planet-sovereign', orbitSlot: 0 });
    expect(old(RING_FROM_ARIS)).toEqual({ planetId: 'planet-sovereign', orbitSlot: 0 });
    // Both flight records pass its shape guard (ids up to 128 characters).
    for (const planet of PLANETS) expect(ringAt(planet.id).length).toBeLessThanOrEqual(128);
  });
});

describe('flying there', () => {
  it('is offered from every station and from open orbit, after the stations', () => {
    expect(destinationsFrom('high-orbit').at(-1)).toEqual(ringDestination(RING));
    expect(destinationsFrom(adriftAt('planet-aris', 3))).toEqual([ringDestination(RING_FROM_ARIS)]);
    expect(findStation(RING)).toMatchObject({ id: RING, name: RING_NAME, planetId: 'planet-sovereign', fuelCost: RING_FUEL });
  });

  it('is no station: nothing docks there and no alias moves a ship off it', () => {
    expect(isKnownStation(RING)).toBe(false);
    setStationDirectory({ stations: () => DEFAULT_STATIONS, resolve: () => 'high-orbit' });
    expect(localStationId(RING)).toBe(RING);
  });

  it('leaves at once, both ways, and one tank covers there and back', () => {
    const out = planHop('furlong-station', RING, NOW);
    expect(out).toEqual({ departAt: NOW, arriveAt: NOW + RING_TRAVEL_MS, fuelCost: RING_FUEL });
    expect(planHop(RING, 'high-orbit', NOW)).toEqual(out);
    expect(RING_FUEL * 2).toBeLessThanOrEqual(TANK_CAPACITY);
    // The orbits' own planner never prices it, and whole ms only.
    setStationDirectory({ stations: () => DEFAULT_STATIONS, plan: () => null });
    expect(planHop('furlong-station', RING, NOW + 0.4)).toEqual({ departAt: NOW + 1, arriveAt: NOW + 1 + RING_TRAVEL_MS, fuelCost: RING_FUEL });
  });

  it('leads home to the planet the ship came from, and no other', () => {
    setStationDirectory({ stations: () => [station('a', 'planet-sovereign'), station('b', 'planet-aris')] });
    expect(destinationsFrom(RING).map((d) => d.id)).toEqual(['a']);
    expect(destinationsFrom(RING_FROM_ARIS).map((d) => d.id)).toEqual(['b']);
    expect(planHop(RING, 'b', NOW)).toBeNull();
    expect(planHop('a', RING_FROM_ARIS, NOW)).toBeNull();
    expect(planHop(RING, RING_FROM_ARIS, NOW)).toBeNull();
    expect(planHop(RING, RING, NOW)).toBeNull();
    expect(planHop('ghost', RING, NOW)).toBeNull();
  });

  it('waits for a station that is between planets, at either end', () => {
    const move = {
      stationId: 'a', welcomeRoomId: 'room-a', fromPlanetId: 'planet-sovereign', fromSlot: 0, toPlanetId: 'planet-aris', toSlot: 0,
      departAt: NOW - 1_000, arriveAt: NOW + 3_600_000, mode: 'thrusters' as const, fuel: 0, fuelDrawn: 0,
    };
    setStationDirectory({ stations: () => [station('a', 'planet-sovereign', { move })] });
    expect(planHop('a', RING, NOW)).toBeNull();
    expect(planHop(RING, 'a', NOW)).toBeNull();
  });

  it("passes DEPART's checks, with their usual refusals", () => {
    const hop = planHop('furlong-station', RING, NOW);
    expect(canDepart({ ...ready, locationId: 'furlong-station', hop })).toEqual({ ok: true });
    expect(canDepart({ ...ready, locationId: 'furlong-station', hop, currentFuel: RING_FUEL - 1 }))
      .toEqual({ ok: false, reason: 'insufficient-fuel', needed: RING_FUEL, have: RING_FUEL - 1 });
    expect(canDepart({ ...ready, locationId: RING, hop: null })).toEqual({ ok: false, reason: 'already-here' });
    expect(canDepart({ ...ready, locationId: 'furlong-station', destinationId: RING_FROM_ARIS, hop: null }))
      .toEqual({ ok: false, reason: 'other-planet' });
    expect(canDepart({ ...ready, locationId: RING, destinationId: 'high-orbit', hop })).toEqual({ ok: true });
    // Open orbit is still nowhere to fly to.
    expect(canDepart({ ...ready, locationId: 'furlong-station', destinationId: adriftAt('planet-sovereign', 1) }))
      .toEqual({ ok: false, reason: 'unknown-destination' });
  });
});

describe('a ship on the trip', () => {
  beforeEach(() => bindShipDoc(new Y.Doc()));

  const fly = (from: string, to: string, departedAt: number) => {
    const rec = {
      status: 'in-flight' as const, locationId: from, destinationId: to,
      departedAt, etaAt: departedAt + RING_TRAVEL_MS, castOffAt: departedAt, ...castOffPlaces(from, to),
    };
    expect(isFlightRecord(rec)).toBe(true);
    expect(writeFlightRecord(rec)).toBe(true);
    return rec;
  };

  it('lands among the rocks at once, with no berth to wait for', () => {
    writeRestPlace({ at: adriftAt('planet-sovereign', 0), since: NOW - 200_000 });
    const left = fly('furlong-station', RING, NOW - RING_TRAVEL_MS);
    expect(left.destinationAt).toBe(RING);
    expect(writeFlightRecord({ ...left, status: 'redocking', locationId: RING })).toBe(true);
    // The second it arrives: well inside the grace a station's berth gets.
    expect(completeArrival(null, { now: left.etaAt })).toEqual({ kind: 'ring' });
    expect(readFlightRecord()).toEqual({ status: 'docked', locationId: RING });
    // No rest left from where it was before places it anywhere else.
    expect(readRestPlace()).toBeNull();
    expect(shipPlaceId(readFlightRecord(), NOW)).toBe(RING);
    expect(completeArrival(null, { now: NOW })).toBeNull();
  });

  it('is at the Ring for the room it is, until it has landed at home', () => {
    writeFlightRecord({ status: 'docked', locationId: RING });
    setRoomStationResolver(() => shipPlaceId(readFlightRecord(), NOW));
    expect(roomAdriftPlace('ship')).toMatchObject({ ring: true });
    const home = fly(RING, 'high-orbit', NOW);
    expect(home.originAt).toBe(RING);
    expect(shipPlaceId(readFlightRecord(), NOW + 1_000)).toBe(RING);
    expect(writeFlightRecord({ ...home, status: 'redocking', locationId: 'high-orbit' })).toBe(true);
    expect(completeArrival(null, { now: NOW, force: true })).toMatchObject({ kind: 'none', stationName: 'High Orbit' });
    expect(readFlightRecord().locationId).toBe('high-orbit');
  });

  it('is not flown by hand from there', () => {
    expect(undockPoseFrom(adriftAt('planet-sovereign', 0), NOW)).not.toBeNull();
    expect(undockPoseFrom(RING, NOW)).toBeNull();
  });
});

describe('seen from outside', () => {
  it('lies past every orbit a station can fly', () => {
    for (const planet of PLANETS) expect(RING_RADIUS_KM).toBeGreaterThan(planet.radiusKm + maxAltitudeKm(planet.id));
    expect(ringPoint().radiusKm).toBe(RING_RADIUS_KM);
  });

  it('leaves a planet far behind in the planet view, whose orbits keep their places', () => {
    const top = maxAltitudeKm('planet-sovereign');
    expect(compressAltitudeKm(top)).toBeCloseTo(400 * Math.log1p(top / 400), 6);
    expect(compressAltitudeKm(RING_RADIUS_KM)).toBeGreaterThan(20 * planetById('planet-sovereign').radiusKm);
    let last = 0;
    for (let km = 0; km <= RING_RADIUS_KM; km += 5_000) {
      const at = compressAltitudeKm(km);
      expect(at).toBeGreaterThanOrEqual(last);
      last = at;
    }
  });

  it('is reached by a course that starts and ends where it should and never cuts the planet', () => {
    const slot = orbitForSlot('planet-sovereign', 0);
    for (const angle of [0, 0.9, 2.5, 4, -3]) {
      const orbit = { radiusKm: slot.radiusKm, angle };
      expect(ringLegPoint(orbit, 0, false)).toEqual(orbit);
      expect(ringLegPoint(orbit, 1, true)).toEqual(orbit);
      for (const homeward of [false, true]) {
        const at = ringLegPoint(orbit, homeward ? 0 : 1, homeward);
        expect(at.radiusKm).toBeCloseTo(RING_RADIUS_KM, 6);
        expect(Math.cos(at.angle - ringPoint().angle)).toBeCloseTo(1, 9);
        for (let p = -0.2; p <= 1.2; p += 0.05) {
          expect(ringLegPoint(orbit, p, homeward).radiusKm).toBeGreaterThanOrEqual(orbit.radiusKm);
        }
      }
    }
  });

  it('brings the rocks into view as a ship arrives, and lets them go as it leaves', () => {
    const out = { status: 'in-flight' as const, locationId: 'high-orbit', destinationId: RING, departedAt: NOW, etaAt: NOW + RING_TRAVEL_MS };
    expect(ringNearness(out, NOW)).toBe(0);
    expect(ringNearness(out, out.etaAt - RING_APPROACH_MS)).toBe(0);
    expect(ringNearness(out, out.etaAt - RING_APPROACH_MS / 2)).toBeCloseTo(0.5, 6);
    expect(ringNearness(out, out.etaAt + 60_000)).toBe(1);
    expect(ringNearness({ status: 'redocking', locationId: RING }, NOW)).toBe(1);
    expect(ringNearness({ status: 'docked', locationId: RING }, NOW)).toBe(1);
    expect(ringNearness({ status: 'undocking', locationId: RING, destinationId: 'high-orbit' }, NOW)).toBe(1);
    const home = { ...out, locationId: RING, destinationId: 'high-orbit' };
    expect(ringNearness(home, NOW)).toBe(1);
    expect(ringNearness(home, NOW + RING_APPROACH_MS)).toBe(0);
    for (const rec of [
      { status: 'docked' as const, locationId: 'high-orbit' }, { status: 'free-flight' as const, locationId: RING },
      { ...out, destinationId: 'furlong-station' },
    ]) expect(ringNearness(rec, NOW)).toBe(0);
  });

  it('says from when to when a ship is there, as far as its flight tells', () => {
    const times = { departedAt: NOW, etaAt: NOW + RING_TRAVEL_MS };
    const out = { status: 'in-flight' as const, locationId: 'high-orbit', destinationId: RING, ...times };
    expect(ringStay(out)).toEqual({ from: out.etaAt });
    expect(ringStay({ status: 'redocking', locationId: RING, ...times })).toEqual({ from: out.etaAt });
    expect(ringStay({ status: 'docked', locationId: RING })).toEqual({});
    expect(ringStay({ status: 'undocking', locationId: RING, destinationId: 'high-orbit' })).toEqual({});
    expect(ringStay({ ...out, locationId: RING, destinationId: 'high-orbit' })).toEqual({ until: NOW });
    for (const rec of [
      { status: 'docked' as const, locationId: 'high-orbit' }, { status: 'free-flight' as const, locationId: RING },
      { ...out, destinationId: 'furlong-station' }, { status: 'redocking' as const, locationId: 'furlong-station', ...times },
    ]) expect(ringStay(rec)).toBeNull();
  });
});
