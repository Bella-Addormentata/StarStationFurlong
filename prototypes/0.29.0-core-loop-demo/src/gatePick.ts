/**
 * 🎯 The gate the pilot picked (the flight computer's DOCKING app,
 * helmCrtDocking.ts): where this ship tries first at its next station. Kept
 * in the ship's own room, in its `ship` map, so it outlives a closed helm,
 * and whichever pilot's game settles the arrival reads it
 * (shipArrival.completeArrival). The station still decides: a gate that turns
 * the ship away sends it on to the next one, as on any arrival.
 *
 * It names the gate's room, never a pass to it: each game asks with the one
 * it holds (shipArrival.berthPassFor).
 */

import { isAcceptableDoorKey } from './doorsDoc';
import type { DoorWall } from './doorLayoutDoc';
import { isGateNumber } from './doorPolicy';
import { MAX_FLIGHT_AHEAD_MS, shipDocHandle } from './shipDoc';
import { localStationId, portableStationId } from './stationDirectory';

export interface GatePick {
  /** The station, by this install's id for it. */
  station: string;
  /** The gate: its room and its door there. */
  roomId: string;
  doorId: string;
  /** Its number and its door's pose, as the pilot saw them. */
  gate?: number;
  wall?: DoorWall;
  lateral?: number;
  at: number;
}

const KEY = 'gatePick';
const MAX_ID = 128;
const WALLS: readonly unknown[] = ['x+', 'x-', 'y+', 'y-'];
/** As far along a wall as the doors doc keeps a far door (doorsDoc). */
const MAX_LATERAL = 32;

const isId = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= MAX_ID;

/** Peer-written, like everything in the ship's map. */
function isGatePick(v: unknown): v is GatePick {
  if (typeof v !== 'object' || v === null) return false;
  const p = v as Partial<Record<keyof GatePick, unknown>>;
  return isId(p.station) && isId(p.roomId)
    && typeof p.doorId === 'string' && isAcceptableDoorKey(p.doorId)
    && (p.gate === undefined || isGateNumber(p.gate))
    && (p.wall === undefined || WALLS.includes(p.wall))
    && (p.lateral === undefined || (typeof p.lateral === 'number' && Math.abs(p.lateral) <= MAX_LATERAL))
    && typeof p.at === 'number' && Number.isFinite(p.at);
}

function clean(p: GatePick): GatePick {
  return {
    station: p.station,
    roomId: p.roomId,
    doorId: p.doorId,
    ...(p.gate !== undefined ? { gate: p.gate } : {}),
    ...(p.wall !== undefined ? { wall: p.wall } : {}),
    ...(p.lateral !== undefined ? { lateral: p.lateral } : {}),
    at: p.at,
  };
}

/** The gate picked for `stationId`, or null: none, one at another station, or
 *  one older than any flight. */
export function readGatePick(stationId: string, now: number = Date.now()): GatePick | null {
  const raw = shipDocHandle()?.map.get(KEY);
  if (!isGatePick(raw) || Math.abs(now - raw.at) > MAX_FLIGHT_AHEAD_MS) return null;
  const pick = { ...clean(raw), station: localStationId(raw.station) };
  return pick.station === stationId ? pick : null;
}

/** Pick a gate (null: none). Pilot only: the caller checks. Returns whether
 *  the ship now holds what was asked. */
export function writeGatePick(pick: GatePick | null): boolean {
  const ship = shipDocHandle();
  if (!ship) return false;
  if (pick === null) {
    if (ship.map.has(KEY)) ship.doc.transact(() => ship.map.delete(KEY));
    return true;
  }
  if (!isGatePick(pick)) return false;
  const record = clean(pick);
  // Station ids are per install: shared by its welcome room, as the flight
  // record's are.
  const shared = { ...record, station: portableStationId(record.station) };
  ship.doc.transact(() => ship.map.set(KEY, isGatePick(shared) ? shared : record));
  return true;
}
