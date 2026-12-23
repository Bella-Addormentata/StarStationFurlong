// digSites.ts tests: the Silent Ring and the moon as places a ship flies to and
// home from, through the ship's own doc; what a game from before them makes of
// a ship there; and where they lie seen from outside.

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
  APPROACH_MS, SITES, digSite, digStay, rocksNear, siteDestination, siteLegPoint, siteName, sitePoint, siteWords, sitesFrom, whereToDig,
} from './digSites';
import {
  DEFAULT_STATIONS, destinationsFrom, findStation, isKnownStation, localStationId, locationPlanet, planHop, setStationDirectory,
  type StationDestination,
} from './stationDirectory';
import { ADRIFT_PREFIX, PLANETS, adriftAt, adriftPlace, planetById, setRoomStationResolver, roomAdriftPlace, siteAt } from './stations';
import type { DigSite } from './stations';

const HOME = 'planet-sovereign';
const RING = siteAt('ring', HOME);
const RING_FROM_ARIS = siteAt('ring', 'planet-aris');
const MOON = siteAt('moon', HOME);
const BOTH: Array<[DigSite, string]> = [['ring', RING], ['moon', MOON]];
const NOW = Date.now();

afterEach(() => { setStationDirectory(null); setRoomStationResolver(null); });

const station = (id: string, planetId: string, extra: Partial<StationDestination> = {}): StationDestination => ({
  id, name: id.toUpperCase(), planetId, fuelCost: 10, travelMs: 60_000, ...extra,
});

describe('a place to dig', () => {
  it('is an adrift place of its own, which names the planet a ship came from', () => {
    expect([RING, MOON]).toEqual(['adrift:belt-ring/planet-sovereign:0', 'adrift:moon/planet-sovereign:0']);
    expect(adriftPlace(RING)).toEqual({ planetId: HOME, orbitSlot: 0, site: 'ring' });
    expect(adriftPlace(MOON)).toEqual({ planetId: HOME, orbitSlot: 0, site: 'moon' });
    expect(adriftPlace(RING_FROM_ARIS)).toEqual({ planetId: 'planet-aris', orbitSlot: 0, site: 'ring' });
    expect(locationPlanet(RING_FROM_ARIS)).toBe('planet-aris');
    expect([RING, MOON, RING_FROM_ARIS].map(digSite)).toEqual(['ring', 'moon', 'ring']);
  });

  it('is never open orbit, and open orbit is never one', () => {
    expect(adriftPlace(adriftAt(HOME, 0))).toEqual({ planetId: HOME, orbitSlot: 0 });
    for (const id of [adriftAt(HOME, 0), 'belt-ring', 'moon', 'high-orbit', '', undefined]) expect(digSite(id)).toBeNull();
  });

  it.each([['ring', 'belt-ring'], ['moon', 'moon']] as const)('is read as the plain place whatever slot or orbit a peer names there: %s', (site, part) => {
    expect(adriftPlace(`adrift:${part}/${HOME}:7`)).toEqual({ planetId: HOME, orbitSlot: 0, site });
    expect(adriftPlace(`adrift:${part}/${HOME}:0@9000,1`)).toEqual({ planetId: HOME, orbitSlot: 0, site });
    expect(adriftPlace(`adrift:${part}/nowhere:0`)).toEqual({ planetId: HOME, orbitSlot: 0, site });
    expect(adriftPlace(`adrift:${part}/${HOME}:99`)).toBeNull();
    expect(adriftPlace(`adrift:${part}/${HOME}`)).toBeNull();
  });

  it('is on the moon of a planet that has one, whatever a peer names', () => {
    expect(planetById('planet-aris').moon).toBeUndefined();
    expect(adriftPlace(siteAt('moon', 'planet-aris'))).toEqual({ planetId: HOME, orbitSlot: 0, site: 'moon' });
  });

  it('is open orbit to a game from before it, so a ship sent there still lands and flies on', () => {
    // v0.57.0's adriftPlace: the planet is all before the last colon, read
    // through planetById, and the slot is all after it. v0.58.0 knows the
    // Ring's ids and reads the moon's the same way.
    const old = (id: string) => {
      const rest = id.slice(ADRIFT_PREFIX.length);
      const cut = rest.lastIndexOf(':');
      return { planetId: planetById(rest.slice(0, cut)).id, orbitSlot: Number(rest.slice(cut + 1)) };
    };
    for (const id of [RING, RING_FROM_ARIS, MOON]) expect(old(id)).toEqual({ planetId: HOME, orbitSlot: 0 });
    // Flight records pass its shape guard (ids up to 128 characters).
    for (const planet of PLANETS) for (const [site] of BOTH) expect(siteAt(site, planet.id).length).toBeLessThanOrEqual(128);
  });

  it('has a name, and words for a sentence', () => {
    expect(BOTH.map(([site]) => [siteName(site), siteWords(site)])).toEqual([
      ['The Silent Ring', 'at the Silent Ring'], ['Half Crown', 'on Half Crown'],
    ]);
    expect(whereToDig()).toBe('at the Silent Ring and on Half Crown');
    expect([whereToDig('iron'), whereToDig('anorthite')]).toEqual(['at the Silent Ring', 'on Half Crown']);
  });
});

describe('flying there', () => {
  it('is offered from every station and from open orbit, after the stations, the nearest first', () => {
    expect(destinationsFrom('high-orbit').slice(-2)).toEqual([siteDestination(MOON), siteDestination(RING)]);
    expect(sitesFrom(HOME).map((d) => d.id)).toEqual([MOON, RING]);
    // A planet without a moon.
    expect(destinationsFrom(adriftAt('planet-aris', 3))).toEqual([siteDestination(RING_FROM_ARIS)]);
    expect(findStation(RING)).toMatchObject({ id: RING, name: 'The Silent Ring', planetId: HOME, fuelCost: 35, travelMs: 90_000 });
    expect(findStation(MOON)).toMatchObject({ id: MOON, name: 'Half Crown', planetId: HOME, fuelCost: 20, travelMs: 60_000 });
  });

  it.each(BOTH)('is no station: nothing docks there and no alias moves a ship off it: %s', (_site, id) => {
    expect(isKnownStation(id)).toBe(false);
    setStationDirectory({ stations: () => DEFAULT_STATIONS, resolve: () => 'high-orbit' });
    expect(localStationId(id)).toBe(id);
  });

  it.each(BOTH)('leaves at once, both ways, and one tank covers there and back: %s', (site, id) => {
    const { fuel, travelMs } = SITES[site];
    const out = planHop('furlong-station', id, NOW);
    expect(out).toEqual({ departAt: NOW, arriveAt: NOW + travelMs, fuelCost: fuel });
    expect(planHop(id, 'high-orbit', NOW)).toEqual(out);
    expect(fuel * 2).toBeLessThanOrEqual(TANK_CAPACITY);
    // The orbits' own planner never prices it, and whole ms only.
    setStationDirectory({ stations: () => DEFAULT_STATIONS, plan: () => null });
    expect(planHop('furlong-station', id, NOW + 0.4)).toEqual({ departAt: NOW + 1, arriveAt: NOW + 1 + travelMs, fuelCost: fuel });
  });

  it('leads home to the planet the ship came from, and no other', () => {
    setStationDirectory({ stations: () => [station('a', HOME), station('b', 'planet-aris')] });
    expect(destinationsFrom(RING).map((d) => d.id)).toEqual(['a']);
    expect(destinationsFrom(MOON).map((d) => d.id)).toEqual(['a']);
    expect(destinationsFrom(RING_FROM_ARIS).map((d) => d.id)).toEqual(['b']);
    for (const [from, to] of [[RING, 'b'], [MOON, 'b'], ['a', RING_FROM_ARIS], ['b', MOON], [RING, RING], ['ghost', RING]]) {
      expect(planHop(from, to, NOW)).toBeNull();
    }
  });

  it('leads from neither of the two to the other', () => {
    for (const [from, to] of [[RING, MOON], [MOON, RING], [RING, RING_FROM_ARIS]]) expect(planHop(from, to, NOW)).toBeNull();
  });

  it('waits for a station that is between planets, at either end', () => {
    const move = {
      stationId: 'a', welcomeRoomId: 'room-a', fromPlanetId: HOME, fromSlot: 0, toPlanetId: 'planet-aris', toSlot: 0,
      departAt: NOW - 1_000, arriveAt: NOW + 3_600_000, mode: 'thrusters' as const, fuel: 0, fuelDrawn: 0,
    };
    setStationDirectory({ stations: () => [station('a', HOME, { move })] });
    for (const [, id] of BOTH) {
      expect(planHop('a', id, NOW)).toBeNull();
      expect(planHop(id, 'a', NOW)).toBeNull();
    }
  });

  it.each(BOTH)("passes DEPART's checks, with their usual refusals: %s", (site, id) => {
    const { fuel } = SITES[site];
    const ready: DepartContext = {
      flightCapable: true, currentStatus: 'docked', currentFuel: TANK_CAPACITY, destinationId: id, chainedDoors: [], ownerAuthorized: true,
    };
    const hop = planHop('furlong-station', id, NOW);
    expect(canDepart({ ...ready, locationId: 'furlong-station', hop })).toEqual({ ok: true });
    expect(canDepart({ ...ready, locationId: 'furlong-station', hop, currentFuel: fuel - 1 }))
      .toEqual({ ok: false, reason: 'insufficient-fuel', needed: fuel, have: fuel - 1 });
    expect(canDepart({ ...ready, locationId: id, hop: null })).toEqual({ ok: false, reason: 'already-here' });
    expect(canDepart({ ...ready, locationId: 'furlong-station', destinationId: RING_FROM_ARIS, hop: null }))
      .toEqual({ ok: false, reason: 'other-planet' });
    expect(canDepart({ ...ready, locationId: id, destinationId: 'high-orbit', hop })).toEqual({ ok: true });
    // Open orbit is still nowhere to fly to.
    expect(canDepart({ ...ready, locationId: 'furlong-station', destinationId: adriftAt(HOME, 1) }))
      .toEqual({ ok: false, reason: 'unknown-destination' });
  });
});

describe('a ship on the trip', () => {
  beforeEach(() => bindShipDoc(new Y.Doc()));

  const fly = (from: string, to: string, departedAt: number, travelMs: number) => {
    const rec = {
      status: 'in-flight' as const, locationId: from, destinationId: to,
      departedAt, etaAt: departedAt + travelMs, castOffAt: departedAt, ...castOffPlaces(from, to),
    };
    expect(isFlightRecord(rec)).toBe(true);
    expect(writeFlightRecord(rec)).toBe(true);
    return rec;
  };

  it.each(BOTH)('lands among the rocks at once, with no berth to wait for: %s', (site, id) => {
    const { travelMs } = SITES[site];
    writeRestPlace({ at: adriftAt(HOME, 0), since: NOW - 200_000 });
    const left = fly('furlong-station', id, NOW - travelMs, travelMs);
    expect(left.destinationAt).toBe(id);
    expect(writeFlightRecord({ ...left, status: 'redocking', locationId: id })).toBe(true);
    // The second it arrives: well inside the grace a station's berth gets.
    expect(completeArrival(null, { now: left.etaAt })).toEqual({ kind: 'rocks', at: id });
    expect(readFlightRecord()).toEqual({ status: 'docked', locationId: id });
    // No rest left from where it was before places it anywhere else.
    expect(readRestPlace()).toBeNull();
    expect(shipPlaceId(readFlightRecord(), NOW)).toBe(id);
    expect(completeArrival(null, { now: NOW })).toBeNull();
  });

  it.each(BOTH)('is there for the room it is, until it has landed at home: %s', (site, id) => {
    writeFlightRecord({ status: 'docked', locationId: id });
    setRoomStationResolver(() => shipPlaceId(readFlightRecord(), NOW));
    expect(roomAdriftPlace('ship')).toMatchObject({ site });
    const home = fly(id, 'high-orbit', NOW, SITES[site].travelMs);
    expect(home.originAt).toBe(id);
    expect(shipPlaceId(readFlightRecord(), NOW + 1_000)).toBe(id);
    expect(writeFlightRecord({ ...home, status: 'redocking', locationId: 'high-orbit' })).toBe(true);
    expect(completeArrival(null, { now: NOW, force: true })).toMatchObject({ kind: 'none', stationName: 'High Orbit' });
    expect(readFlightRecord().locationId).toBe('high-orbit');
  });

  it('is not flown by hand from there', () => {
    expect(undockPoseFrom(adriftAt(HOME, 0), NOW)).not.toBeNull();
    for (const [, id] of BOTH) expect(undockPoseFrom(id, NOW)).toBeNull();
  });
});

describe('seen from outside', () => {
  it('lies past every orbit a station can fly, each its own way', () => {
    for (const planet of PLANETS) {
      const top = planet.radiusKm + maxAltitudeKm(planet.id);
      for (const [site] of BOTH) expect(sitePoint(site).radiusKm).toBeGreaterThan(top);
    }
    expect(Math.cos(sitePoint('ring').angle - sitePoint('moon').angle)).toBeLessThan(0);
  });

  it('leaves a planet far behind in the planet view, whose orbits keep their places', () => {
    const top = maxAltitudeKm(HOME);
    expect(compressAltitudeKm(top)).toBeCloseTo(400 * Math.log1p(top / 400), 6);
    let last = 0;
    for (let km = 0; km <= SITES.ring.radiusKm; km += 5_000) {
      const at = compressAltitudeKm(km);
      expect(at).toBeGreaterThanOrEqual(last);
      last = at;
    }
    for (const [site] of BOTH) expect(compressAltitudeKm(SITES[site].radiusKm)).toBeGreaterThan(20 * planetById(HOME).radiusKm);
  });

  it.each(BOTH)('is reached by a course that starts and ends where it should and never cuts the planet: %s', (site) => {
    const slot = orbitForSlot(HOME, 0);
    for (const angle of [0, 0.9, 2.5, 4, -3]) {
      const orbit = { radiusKm: slot.radiusKm, angle };
      expect(siteLegPoint(site, orbit, 0, false)).toEqual(orbit);
      expect(siteLegPoint(site, orbit, 1, true)).toEqual(orbit);
      for (const homeward of [false, true]) {
        const at = siteLegPoint(site, orbit, homeward ? 0 : 1, homeward);
        expect(at.radiusKm).toBeCloseTo(SITES[site].radiusKm, 6);
        expect(Math.cos(at.angle - sitePoint(site).angle)).toBeCloseTo(1, 9);
        for (let p = -0.2; p <= 1.2; p += 0.05) {
          expect(siteLegPoint(site, orbit, p, homeward).radiusKm).toBeGreaterThanOrEqual(orbit.radiusKm);
        }
      }
    }
  });

  it.each(BOTH)('brings the rocks into view as a ship arrives, and lets them go as it leaves: %s', (site, id) => {
    const { travelMs } = SITES[site];
    const near = (rec: Parameters<typeof rocksNear>[0], at = NOW): number => rocksNear(rec, at)?.near ?? 0;
    const out = { status: 'in-flight' as const, locationId: 'high-orbit', destinationId: id, departedAt: NOW, etaAt: NOW + travelMs };
    expect(rocksNear(out, NOW)).toBeNull();
    expect(rocksNear(out, out.etaAt - APPROACH_MS)).toBeNull();
    expect(near(out, out.etaAt - APPROACH_MS / 2)).toBeCloseTo(0.5, 6);
    expect(rocksNear(out, out.etaAt + 60_000)).toEqual({ site, planetId: HOME, near: 1 });
    expect(rocksNear({ status: 'docked', locationId: id }, NOW)).toEqual({ site, planetId: HOME, near: 1 });
    expect(near({ status: 'redocking', locationId: id })).toBe(1);
    expect(near({ status: 'undocking', locationId: id, destinationId: 'high-orbit' })).toBe(1);
    const home = { ...out, locationId: id, destinationId: 'high-orbit' };
    expect(rocksNear(home, NOW)).toEqual({ site, planetId: HOME, near: 1 });
    expect(rocksNear(home, NOW + APPROACH_MS)).toBeNull();
    for (const rec of [
      { status: 'docked' as const, locationId: 'high-orbit' }, { status: 'free-flight' as const, locationId: id },
      { ...out, destinationId: 'furlong-station' },
    ]) expect(rocksNear(rec, NOW)).toBeNull();
  });

  it.each(BOTH)('says from when to when a ship is there, as far as its flight tells: %s', (site, id) => {
    const times = { departedAt: NOW, etaAt: NOW + SITES[site].travelMs };
    const out = { status: 'in-flight' as const, locationId: 'high-orbit', destinationId: id, ...times };
    expect(digStay(out)).toEqual({ site, from: out.etaAt });
    expect(digStay({ status: 'redocking', locationId: id, ...times })).toEqual({ site, from: out.etaAt });
    expect(digStay({ status: 'docked', locationId: id })).toEqual({ site });
    expect(digStay({ status: 'undocking', locationId: id, destinationId: 'high-orbit' })).toEqual({ site });
    expect(digStay({ ...out, locationId: id, destinationId: 'high-orbit' })).toEqual({ site, until: NOW });
    for (const rec of [
      { status: 'docked' as const, locationId: 'high-orbit' }, { status: 'free-flight' as const, locationId: id },
      { ...out, destinationId: 'furlong-station' }, { status: 'redocking' as const, locationId: 'furlong-station', ...times },
    ]) expect(digStay(rec)).toBeNull();
  });
});
