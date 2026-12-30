/**
 * ⛏️ Where a ship goes to dig ore: 🪨 the Silent Ring, the asteroid belt, with
 * iron ore, silica and copper ore, and 🌙 the moon of a planet that has one,
 * with anorthite.
 *
 * Each is a PLACE, not a station: nothing to dock with, nobody's room, no
 * record anyone has to keep. A ship there is "docked" by its flight record,
 * like one waiting in open orbit, at a location id of its own
 * (stations.siteAt), which also names the planet it came from. Ships don't
 * fly between planets yet, so that is where it flies back to; nor do they fly
 * from one of these places to the other.
 *
 * The hop is flat, both ways: it leaves now and burns a fixed amount, since
 * there is no orbit to wait for. One 100-unit tank covers there and back.
 *
 * Seen from the outside (the planet view, the flight goggles) each is a point
 * far out from that planet, past every orbit a station can fly: the planet
 * shrinks behind a ship on its way there, and grows on the way home.
 *
 * Pure: no DOM, no Three, no bound doc. Pinned by digSites.test.ts.
 */

import { oreInfo } from './ore';
import type { OreKind } from './ore';
import type { HopPlan, StationDestination } from './stationDirectory';
import type { FlightRecord } from './shipDoc';
import type { OrbitPoint } from './orbits';
import { DEFAULT_PLANET_ID, adriftPlace, planetById, siteAt, stationAmongRocks } from './stations';
import type { DigSite } from './stations';

interface SiteInfo {
  /** Fuel one way, whichever station the ship leaves from. */
  fuel: number;
  /** Flying time one way, real ms. */
  travelMs: number;
  /** Where it lies from the planet a ship reaches it from: how far from the
   *  planet's centre, km, past every orbit a station can fly, and its bearing
   *  on the planet's fixed frame, radians. */
  radiusKm: number;
  angle: number;
}

export const SITES: Record<DigSite, SiteInfo> = {
  ring: { fuel: 35, travelMs: 90_000, radiusKm: 500_000, angle: 0.9 },
  // The nearer of the two.
  moon: { fuel: 20, travelMs: 60_000, radiusKm: 384_000, angle: -2.1 },
};

/** Which of them a location is, or null for anywhere else. */
export function digSite(id: string | undefined): DigSite | null {
  return (id === undefined ? null : adriftPlace(id)?.site) ?? null;
}

/** What it is called: by the helm, the arrival note and the solar map. */
export function siteName(site: DigSite, planetId: string = DEFAULT_PLANET_ID): string {
  return site === 'ring' ? 'The Silent Ring' : planetById(planetId).moon ?? 'The moon';
}

/** And in a sentence: "at the Silent Ring", "on Half Crown". */
export function siteWords(site: DigSite, planetId?: string): string {
  return `${site === 'ring' ? 'at' : 'on'} ${siteName(site, planetId).replace(/^The /, 'the ')}`;
}

/** ⛏️ …of a listed station, if it is an outpost: "at the Silent Ring". Null for one that is in its
 *  orbit (stations.ts stationAmongRocks). */
export function outpostWords(...station: Parameters<typeof stationAmongRocks>): string | null {
  const place = adriftPlace(stationAmongRocks(...station) ?? '');
  return place?.site ? siteWords(place.site, place.planetId) : null;
}

/** Where there is ore to dig: "at the Silent Ring and on Half Crown", or where
 *  one of the ores is. */
export function whereToDig(ore?: OreKind): string {
  const sites: DigSite[] = ore ? [oreInfo(ore).site] : ['ring', 'moon'];
  return sites.map((site) => siteWords(site)).join(' and ');
}

/** A site as the helm lists it, or null when `id` is anywhere else. Never on
 *  the station list (stationDirectory.isKnownStation), so nothing looks for a
 *  berth there. */
export function siteDestination(id: string): StationDestination | null {
  const place = adriftPlace(id);
  if (!place?.site) return null;
  const { fuel, travelMs } = SITES[place.site];
  return { id, name: siteName(place.site, place.planetId), planetId: place.planetId, fuelCost: fuel, travelMs };
}

/** The sites that ships reach from a planet, the nearest first. */
export function sitesFrom(planetId: string): StationDestination[] {
  const sites: DigSite[] = planetById(planetId).moon ? ['moon', 'ring'] : ['ring'];
  return sites.map((site) => siteDestination(siteAt(site, planetId))!);
}

/** A hop to a site or from it, cast off at `nowMs`. */
export function siteHop(site: DigSite, nowMs: number): HopPlan {
  const departAt = Math.ceil(nowMs);
  return { departAt, arriveAt: departAt + SITES[site].travelMs, fuelCost: SITES[site].fuel };
}

type Flight = Pick<FlightRecord, 'status' | 'locationId' | 'destinationId' | 'departedAt' | 'etaAt'>;

/** A ship's time among the rocks, as its flight tells it. */
export interface DigStay {
  site: DigSite;
  /** Since when, or from when if it is still on its way there. Left out where
   *  the record doesn't say. */
  from?: number;
  /** Till when, once it has left. */
  until?: number;
}

/** The stay of a ship that is at a site, on its way there, or on its way back;
 *  null for one anywhere else. */
export function digStay(rec: Flight): DigStay | null {
  if (rec.status === 'free-flight') return null;
  const to = digSite(rec.status === 'in-flight' ? rec.destinationId : rec.locationId);
  if (to) return { site: to, ...(rec.etaAt !== undefined && { from: rec.etaAt }) };
  const from = digSite(rec.locationId);
  return from && { site: from, until: rec.departedAt ?? 0 };
}

// ── Where they are, seen from outside ────────────────────────────────────────

/** A site as a point about the planet it was reached from. */
export function sitePoint(site: DigSite): OrbitPoint {
  return { radiusKm: SITES[site].radiusKm, angle: SITES[site].angle };
}

/** Slow away, quick between, slow in. */
function eased(p: number): number {
  const t = Math.min(1, Math.max(0, p));
  return t * t * (3 - 2 * t);
}

function wrapped(angle: number): number {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

/**
 * A ship on its way between a station's orbit and a site, `progress` (0–1)
 * into the flight. `orbit` is the station's end of it: where the ship left at
 * cast-off (outbound), or where the station will be on arrival (homeward).
 * The distance never falls below that orbit's, so no course cuts the planet.
 */
export function siteLegPoint(site: DigSite, orbit: OrbitPoint, progress: number, homeward: boolean): OrbitPoint {
  const out = eased(homeward ? 1 - progress : progress);
  const end = sitePoint(site);
  return {
    radiusKm: orbit.radiusKm + (end.radiusKm - orbit.radiusKm) * out,
    angle: orbit.angle + wrapped(end.angle - orbit.angle) * out,
  };
}

// ── Among the rocks ──────────────────────────────────────────────────────────

/** How long the rocks take to come into view as a ship arrives, and to go out
 *  of it as one leaves, ms. */
export const APPROACH_MS = 12_000;

/** The rocks in sight of a ship: whose they are, off which planet, and how
 *  close, up to 1 while the ship is there. */
export interface RocksInSight {
  site: DigSite;
  planetId: string;
  near: number;
}

/** Those in sight of the ship that `rec` flies: they come and go at the ends of
 *  a flight. Null for none. */
export function rocksNear(rec: Flight, now: number): RocksInSight | null {
  const seen = (id: string | undefined, near: number): RocksInSight | null => {
    const place = id === undefined ? null : adriftPlace(id);
    return place?.site && near > 0 ? { site: place.site, planetId: place.planetId, near } : null;
  };
  if (rec.status === 'free-flight') return null;
  if (rec.status !== 'in-flight') return seen(rec.locationId, 1);
  if (rec.departedAt === undefined || rec.etaAt === undefined) return null;
  return seen(rec.destinationId, eased(1 - (rec.etaAt - now) / APPROACH_MS))
    ?? seen(rec.locationId, eased(1 - (now - rec.departedAt) / APPROACH_MS));
}
