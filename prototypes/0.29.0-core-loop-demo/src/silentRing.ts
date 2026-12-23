/**
 * 🪨 The Silent Ring — the asteroid belt as somewhere a ship can go (the first
 * dig: iron ore, silica and copper ore, cut by hand).
 *
 * The Ring is a PLACE, not a station: nothing to dock with, nobody's room, no
 * record anyone has to keep. A ship there is "docked" by its flight record,
 * like one waiting in open orbit, at a location id of its own
 * (stations.ringAt), which also names the planet it came from. Ships don't
 * fly between planets yet, so that is where it flies back to.
 *
 * The hop is flat, both ways: it leaves now and burns a fixed amount, since
 * there is no orbit to wait for. One 100-unit tank covers there and back.
 *
 * Seen from the outside (the planet view, the flight goggles) the Ring is a
 * point far out from that planet, past every orbit a station can fly: the
 * planet shrinks behind a ship on its way there, and grows on the way home.
 *
 * Pure: no DOM, no Three, no bound doc. Pinned by silentRing.test.ts.
 */

import type { HopPlan, StationDestination } from './stationDirectory';
import type { FlightRecord } from './shipDoc';
import type { OrbitPoint } from './orbits';
import { adriftPlace } from './stations';

/** As the helm, the arrival note and the solar map name it. */
export const RING_NAME = 'The Silent Ring';

/** Fuel one way, whichever station the ship leaves from. */
export const RING_FUEL = 35;

/** Flying time one way, real ms. */
export const RING_TRAVEL_MS = 90_000;

/** The planet a ship at the Ring came from and flies back to, or null when
 *  `id` is anywhere else. */
export function ringPlanet(id: string | undefined): string | null {
  const place = id === undefined ? null : adriftPlace(id);
  return place?.ring ? place.planetId : null;
}

/** Is this location the Silent Ring? */
export function isRing(id: string | undefined): boolean {
  return ringPlanet(id) !== null;
}

/** The Ring as the helm lists it, or null when `id` is anywhere else. Never on
 *  the station list (stationDirectory.isKnownStation), so nothing looks for a
 *  berth there. */
export function ringDestination(id: string): StationDestination | null {
  const planetId = ringPlanet(id);
  return planetId === null ? null : { id, name: RING_NAME, planetId, fuelCost: RING_FUEL, travelMs: RING_TRAVEL_MS };
}

/** A hop to or from the Ring, cast off at `nowMs`. */
export function ringHop(nowMs: number): HopPlan {
  const departAt = Math.ceil(nowMs);
  return { departAt, arriveAt: departAt + RING_TRAVEL_MS, fuelCost: RING_FUEL };
}

/** A ship's time among the rocks, as its flight tells it. */
export interface RingStay {
  /** Since when, or from when if it is still on its way there. Left out where
   *  the record doesn't say. */
  from?: number;
  /** Till when, once it has left. */
  until?: number;
}

/** The stay of a ship that is at the Ring, on its way there, or on its way
 *  back; null for one anywhere else. */
export function ringStay(rec: Pick<FlightRecord, 'status' | 'locationId' | 'destinationId' | 'departedAt' | 'etaAt'>): RingStay | null {
  if (rec.status === 'free-flight') return null;
  const flying = rec.status === 'in-flight';
  if (isRing(flying ? rec.destinationId : rec.locationId)) return rec.etaAt === undefined ? {} : { from: rec.etaAt };
  return isRing(rec.locationId) ? { until: rec.departedAt ?? 0 } : null;
}

// ── Where it is, seen from outside ───────────────────────────────────────────

/** How far out the Ring lies from the planet a ship reached it from, km from
 *  the planet's centre: past every orbit a station can fly. */
export const RING_RADIUS_KM = 500_000;

/** Its bearing from there, on the planet's fixed frame (radians). */
const RING_ANGLE = 0.9;

/** The Ring as a point about the planet it was reached from. */
export function ringPoint(): OrbitPoint {
  return { radiusKm: RING_RADIUS_KM, angle: RING_ANGLE };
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
 * A ship on its way between a station's orbit and the Ring, `progress` (0–1)
 * into the flight. `orbit` is the station's end of it: where the ship left at
 * cast-off (outbound), or where the station will be on arrival (homeward).
 * The distance never falls below that orbit's, so no course cuts the planet.
 */
export function ringLegPoint(orbit: OrbitPoint, progress: number, homeward: boolean): OrbitPoint {
  const out = eased(homeward ? 1 - progress : progress);
  return {
    radiusKm: orbit.radiusKm + (RING_RADIUS_KM - orbit.radiusKm) * out,
    angle: orbit.angle + wrapped(RING_ANGLE - orbit.angle) * out,
  };
}

// ── Among the rocks ──────────────────────────────────────────────────────────

/** How long the rocks take to slide into view as a ship arrives, and out of it
 *  as one leaves, ms. */
export const RING_APPROACH_MS = 12_000;

/**
 * How close the rocks are to the ship `rec` flies: 1 while it is there, 0
 * where none can be seen, and between the two at either end of a flight.
 */
export function ringNearness(rec: Pick<FlightRecord, 'status' | 'locationId' | 'destinationId' | 'departedAt' | 'etaAt'>, now: number): number {
  if (rec.status === 'free-flight') return 0;
  if (rec.status !== 'in-flight') return isRing(rec.locationId) ? 1 : 0;
  if (rec.departedAt === undefined || rec.etaAt === undefined) return 0;
  if (isRing(rec.destinationId)) return eased(1 - (rec.etaAt - now) / RING_APPROACH_MS);
  if (isRing(rec.locationId)) return eased(1 - (now - rec.departedAt) / RING_APPROACH_MS);
  return 0;
}
