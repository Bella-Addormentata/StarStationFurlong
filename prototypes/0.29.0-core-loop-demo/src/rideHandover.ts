/**
 * 🔑 What a rider's game hands to the driver who comes for them (ridesHere.ts), so that their ship can dock at both ends
 * of the trip: a pass to a module with a gate there, and what the station's own game tells of it (planetSummary.ts), as
 * the driver may never have heard of it. It goes over the market's board, sealed for that one player (sealTo.ts).
 *
 * All of it has to fit into one entry there. So a pass has only what a game needs to find the module: its room, its key,
 * and a computer or two that hold it, and a station only the gates of that module.
 *
 * Whoever gets it goes by it only where it fits: the stations are the two of that trip, around that planet.
 *
 * Pure: no DOM, no docs. Pinned by rideHandover.test.ts. (rideGates.ts makes it, and takes it.)
 */

import type { Trip } from './marketRides';
import { cleanStationSummary, summaryPlanet, type StationSummary } from './planetSummary';
import type { noteGatesInAtlas } from './stationAtlas';

/** One end of the trip: its station, and the pass. */
export interface GateEnd {
  station: StationSummary;
  pass: Pass;
}
export interface Handover {
  from: GateEnd;
  to: GateEnd;
}

/** The way into a module: its room, its key, and who holds it: a computer's id, and a relay that leads there or, where
 *  it has none, its addresses. */
export interface Pass {
  room: string;
  key: string;
  at: Holder[];
}
interface Holder {
  id: string;
  relays?: string[];
  addrs?: string[];
}

/** So long may the text be, for the sealed one to fit into an entry beside the ride itself (market.ts ENTRY_MAX). */
export const MOST_HANDED = 2_100;
const MOST_HOLDERS = 2;
const MOST_WAYS = 2;

// ── Passes ───────────────────────────────────────────────────────────────────

/** Without anything that a pass couldn't be written with (btoa). */
const isPlain = (text: string, most: number): boolean => text.length <= most && /^[!-~]+$/.test(text);
const texts = (value: unknown): string[] => (Array.isArray(value) ? value.filter((one): one is string => typeof one === 'string' && isPlain(one, 200)).slice(0, MOST_WAYS) : []);

function asHolder(value: unknown): Holder | [] {
  const { irohNodeId: id, irohRelayUrls, irohDirectAddrs } = Object(value) as Record<string, unknown>;
  if (typeof id !== 'string' || !/^[0-9a-z]{32,128}$/i.test(id)) return [];
  const [relays, addrs] = [texts(irohRelayUrls), texts(irohDirectAddrs)];
  return { id, ...(relays.length > 0 ? { relays } : addrs.length > 0 && { addrs }) };
}

/** What a pass of this game (main.ts decodeBootstrapInput: a link with it, or the bare one) has of that; null for one of
 *  an earlier kind, without a key. */
export function passOf(seed: string): Pass | null {
  try {
    const bare = /[?&]seed=([^&#]+)/.exec(seed)?.[1];
    const { roomId: room, roomKeyB64: key, memberHints } = Object(JSON.parse(atob(bare ? decodeURIComponent(bare) : seed))) as Record<string, unknown>;
    if (typeof room !== 'string' || typeof key !== 'string') return null;
    return asPass({ room, key, at: (Array.isArray(memberHints) ? memberHints : []).flatMap(asHolder).slice(0, MOST_HOLDERS) });
  } catch {
    return null;
  }
}
/** (A key is 32 bytes, as main.ts generateRoomKeyB64 writes them.) */
function asPass({ room, key, at }: Pass): Pass | null {
  return isPlain(room, 128) && /^[A-Za-z0-9_-]{43}$/.test(key) ? { room, key, at } : null;
}

const hintOf = ({ id, relays, addrs }: Holder) => ({ irohNodeId: id, ...(relays && { irohRelayUrls: relays }), ...(addrs && { irohDirectAddrs: addrs }) });
/** …and one again, that this game goes by. */
export const seedOf = ({ room, key, at }: Pass): string => btoa(JSON.stringify({ v: 2, roomId: room, roomKeyB64: key, ...(at.length > 0 && { memberHints: at.map(hintOf) }) }));

/** Its gates, as the atlas has them (stationAtlas.ts noteGatesInAtlas). */
export function gatesOf({ berths = [] }: StationSummary): Parameters<typeof noteGatesInAtlas>[1] {
  const numbered = berths.filter(({ gate }) => gate !== undefined);
  return {
    gates: Object.fromEntries(numbered.map(({ doorId, gate }) => [doorId, gate!])),
    gateAccess: Object.fromEntries(numbered.flatMap(({ doorId, access, reservedFor }) => (access ? [[doorId, { access, ...(reservedFor && { reservedFor }) }]] : []))),
  };
}

// ── Both ends ────────────────────────────────────────────────────────────────

/** Of what is told of a station: where it is, or is going, and the gates of this module. (Who owns it is not for the
 *  rider to say, nor which of its moves came to nothing.) */
function brief({ welcomeRoomId, name, planetId, orbitSlot, updatedAt, berthDoor, berths, berthsAt, berthRoomsAt, trim, move, stands }: StationSummary, room: string): StationSummary {
  const at = berthRoomsAt?.[room];
  return {
    welcomeRoomId, name, planetId, orbitSlot, updatedAt, ...(berthDoor && { berthDoor }),
    berths: berths?.filter((berth) => berth.roomId === room) ?? [], berthsAt: at ?? berthsAt ?? updatedAt,
    ...(trim && { trim }), ...(move && { move: stands ?? move }),
  };
}

/** What is said to the driver, or null where it is too much for an entry: then without the little that station keeping
 *  has moved them, and with nobody who holds them, first (their games find each other by the key as well). */
export function handoverText({ from, to }: Handover): string | null {
  const said = ({ station, pass }: GateEnd, less: number): GateEnd => {
    const { trim, ...rest } = brief(station, pass.room);
    return { station: { ...rest, ...(trim && less < 1 && { trim }) }, pass: { ...pass, at: pass.at.slice(0, MOST_HOLDERS - less) } };
  };
  const all = [0, 1, 2].map((less) => JSON.stringify({ from: said(from, less), to: said(to, less) }));
  return all.find((text) => new TextEncoder().encode(text).length <= MOST_HANDED) ?? null;
}

function asEnd(value: unknown, at: string, region: string, now: number): GateEnd | null {
  const { station: told, pass } = Object(value) as Record<string, unknown>;
  const { room, key, at: holders } = Object(pass) as Record<string, unknown>;
  if (typeof room !== 'string' || typeof key !== 'string') return null;
  const kept = asPass({ room, key, at: (Array.isArray(holders) ? holders : []).flatMap((one) => { const { id, relays, addrs } = Object(one) as Record<string, unknown>; return asHolder({ irohNodeId: id, irohRelayUrls: relays, irohDirectAddrs: addrs }); }).slice(0, MOST_HOLDERS) });
  const all = cleanStationSummary(told, now);
  const station = all && kept && brief(all, kept.room);
  return station && kept && station.welcomeRoomId === at && summaryPlanet(station, now) === region && station.berths!.length > 0 ? { station, pass: kept } : null;
}

/** What a rider said, or null for what is of no use for this trip. */
export function readHandover(text: string, { region, from, to }: Trip, now: number): Handover | null {
  try {
    const said = Object(JSON.parse(text)) as Record<string, unknown>;
    const ends = { from: asEnd(said.from, from.at, region, now), to: asEnd(said.to, to.at, region, now) };
    return ends.from && ends.to ? { from: ends.from, to: ends.to } : null;
  } catch {
    return null;
  }
}
