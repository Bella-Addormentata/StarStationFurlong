/**
 * 🚀 Ship doc — fuel truth + flight state (#30 SH2 + SH3)
 *
 * A module becomes a spaceship when its `functions`-tagged furniture covers
 * `fuelTank` + `engine` + `helm`. Ship-ness is DERIVED from furniture, but two
 * pieces of state are their own truth and must be SHARED across every client
 * in the module:
 *
 *   - `fuel.level` — how much fuel is aboard right now (units). Capacity is
 *      derived (what the tanks hold: shipTanks.ts), never stored; level is
 *      doc truth so a REFUEL on one client moves the gauge on every other, and
 *      a DEPART debit is seen by everyone before the starfield swap. Station
 *      keeping's trim burns draw from the same tanks through a meter over
 *      their own records (setFuelDrawMeter), so a burn never races a REFUEL or
 *      DEPART for it, and each level write settles the burns it has seen
 *      (FuelDrawMeter.settle). Hydrogen and oxygen can have tanks of their
 *      own, and what is in those is kept beside it (ON_TOP).
 *   - `flight`     — the state machine (docked / undocking / in-flight /
 *      redocking) that spaceship-conversion-plan.md §1.4 rules is "a record,
 *      not a simulation": passengers travel with the module for free because
 *      the module IS the room doc — no cross-doc sync, no shared frame, no
 *      touch of the leaveRoom/joinRoom seam.
 *
 * Doc key: `ship` map on the room doc, plain-JSON values only (same discipline
 * as furniture / doors / games). Rebinds per join at the T0 seam alongside the
 * other bind*Doc calls in main.ts — the previous room's doc.destroy() takes
 * the observers with it.
 *
 * Trust: owner-writes, honest-client reads (doorPolicy.ts:22-24 posture). Every
 * value read from the map is untrusted (a hostile peer could set fuel to
 * Infinity or flight.etaAt to Number.MAX_VALUE) and is shape-checked + clamped
 * against the derived capacity BEFORE it drives anything. Signed enforcement
 * is a named later slice (plan §7 SH5).
 *
 * ─── SH3 state machine (plan §5.1, §7 SH3) ───────────────────────────────────
 *
 * Legal transitions (isLegalFlightTransition — the writer-side gate):
 *
 *     from        →   to          notes
 *   ─────────────────────────────────────────────────────────────────────────
 *     docked      ═▶  in-flight   FAST-path DEPART (SH3-shipped)
 *     docked       ▶  undocking   SLOW-path DEPART (reserved for later slice)
 *     undocking    ▶  in-flight   slow-path continue (reserved)
 *     undocking    ▶  docked      slow-path abort    (reserved)
 *     in-flight    ▶  redocking   commander tick, once now ≥ etaAt
 *     redocking    ▶  docked      COMPLETE REDOCK (helm button)
 *     redocking    ▶  in-flight   reserved bounce-back
 *     docked       ▶  free-flight 🕹️ UNDOCK & FLY: a person takes the stick
 *     free-flight  ▶  redocking   🕹️ AUTO-DOCK close to a station
 *     <any>        ▶  <same>      idempotent self-republish (commander race)
 *
 * Two legal DEPART paths — the state machine (isLegalFlightTransition) accepts
 * BOTH so a caller may pick per-slice:
 *   - FAST path (SH3, shipped): `docked ═══▶ in-flight` in a single write.
 *     The transient-berth detach, fuel debit, and record publish happen in one
 *     commander step (see devices.ts createHelmUI's DEPART handler). No visible
 *     `undocking` beat — the SH3 first flight keeps the choreography terse.
 *   - SLOW path (reserved): `docked → undocking → in-flight`, with `undocking`
 *     as a brief hand-off beat. Kept in the machine (and its abort edge back
 *     to `docked`) so a future preflight-animation / cast-off cinematic slice
 *     can restore it without changing the state room. No writer produces
 *     `undocking` in the shipped code today; the shape guard, sanitizer, and
 *     legal-transition table all handle it for that future slice.
 *
 * `undocking` and `redocking` are BRIEF hand-off states — the transient-berth
 * lane (#67 D2, shipped) does the physical detach/attach. They exist so:
 *   - the exterior view can hide the outbound projections BEFORE the starfield
 *   - the arrival curtain has a distinct value to render ("APPROACHING FURLONG")
 *   - the DEPART/redock choreography can be resumed after a client reload:
 *     the record ALONE says what state we are in.
 *
 * A `chained` module (permanent connector-chain neighbour) CANNOT depart — the
 * plan's "chained modules cannot fly, by construction" invariant. That check
 * lives in the caller (docking + doors doc), the state machine only enforces
 * legal FLIGHT transitions.
 */

import * as Y from 'yjs';
import type { DoorWall } from './doorLayoutDoc';
import { MAX_PAIRINGS, isAcceptableDoorKey } from './doorsDoc';
import {
  adriftPlace,
  DEFAULT_STATIONS,
  findStation,
  isKnownStation,
  localStationId,
  locationPlanet,
  listStations,
  portableStationId,
  type StationDestination,
} from './stationDirectory';
import { digSite } from './digSites';
import { PROPELLANTS, lesser, ofEach, type OfEach } from './propellants';

// ── Constants (plan §5) ──────────────────────────────────────────────────────

/** Fuel units per mounted `fuel-tank`. Chosen so `fuelCostMultiplier` (zoom.ts)
 *  values map to 1–2 units per hop at typical loadouts; a room with one tank
 *  carries multiple hops of fuel out of the box. */
export const TANK_CAPACITY = 100;

/** Destinations come from the station directory (stationDirectory.ts) — one
 *  small seam the station record can later point at. Fuel cost is flat per hop
 *  (continuous burn needs a clock authority nobody has yet). `travelMs` is
 *  writer-clock duration; every viewer interpolates against
 *  `departedAt`/`etaAt` clamped to [0, 1] and treats `etaAt passed ⇒ arrived`
 *  regardless of status — the clock-skew posture (plan §2 read-side
 *  resolution). */
export type Destination = StationDestination;

/** The static table the directory serves until the station record lands. */
export const DESTINATIONS: readonly Destination[] = DEFAULT_STATIONS;

/** Look up a destination by id; unknown ids resolve to home (plan §2, item 4). */
export function findDestination(id: string): Destination {
  return findStation(id);
}

// ── Records (plan §2) ────────────────────────────────────────────────────────

/** Flight state machine states. `docked` / `in-flight` are the resting states;
 *  `undocking` / `redocking` are transitional hand-offs (see the ASCII above).
 *  🕹️ `free-flight` (issue 203): a person flies the ship by hand from the
 *  helm; its position is kept in a record of its own (freeFlight.ts), and
 *  `locationId` names the station it undocked from. */
export type FlightStatus = 'docked' | 'undocking' | 'in-flight' | 'redocking' | 'free-flight';

/** Serializable flight record — one per module. Plain JSON (no nested Y types). */
export interface FlightRecord {
  status: FlightStatus;
  /** Where the ship IS (docked/arrived) — a DESTINATIONS id. */
  locationId: string;
  /** Where the ship is going. Present iff `status === 'in-flight'` or
   *  `status === 'undocking'` (destination chosen but not yet in transit). */
  destinationId?: string;
  /** Writer-clock epoch ms of the DEPART. Undefined outside transit. */
  departedAt?: number;
  /** Writer-clock epoch ms the flight will arrive. Undefined outside transit.
   *  Guard: `etaAt > departedAt` (rejected on read otherwise). */
  etaAt?: number;
  /** Writer-clock epoch ms DEPART cast off (the booking), which can be well
   *  before `departedAt` (the launch window it waits for). Kept through
   *  `redocking`, so arrival can tell what changed while the ship was away. */
  castOffAt?: number;
  /** Where the destination orbited when DEPART cast off, as an open-orbit
   *  place (stationDirectory.adriftAt). Kept through `redocking`, so arrival
   *  can tell the destination moved away however many moves it made since. */
  destinationAt?: string;
  /** Where the ship cast off from, as an open-orbit place: where its origin
   *  orbited then. Kept through `in-flight`, so a ship waiting for its launch
   *  window or on its way stays there whatever its origin does meanwhile
   *  (shipArrival.shipPlaceId): only a live dock carries a ship along. */
  originAt?: string;
}

/** Serializable fuel record. Capacity is DERIVED (what the tanks hold,
 *  shipTanks.ts) — never stored — so removing a tank silently caps the
 *  effective level on read.
 *  `meters` holds each draw meter's reading (setFuelDrawMeter) when the level
 *  was written, by the meter's name; a meter it leaves out read 0. `meter` is
 *  those readings added up: all a record from before per-meter readings
 *  has, and what a build from before them reads. `settled` holds what a
 *  meter handed the write to keep beside its reading (FuelDrawMeter.settle),
 *  by the same names. `after` is on a write that only took fuel in (🧊⛽
 *  readyFuel): the name of the last write before it that did more. There a
 *  `level` below zero is what is still owing (FuelAboard.owing). */
export interface FuelRecord {
  level: number;
  meters?: Record<string, number>;
  meter?: number;
  settled?: Record<string, unknown>;
  after?: string;
}

// ── Wire-up (mirror bindFurnitureDoc / bindDoorsDoc / bindGamesDoc) ──────────

let boundDoc: Y.Doc | null = null;
let shipMap: Y.Map<unknown> | null = null;
const listeners = new Set<(mine: boolean) => void>();
/** Counts changes to the ship doc and the draw meters (shipVersion). */
let version = 0;

/** A number that moves whenever the bound ship doc or a draw meter changes,
 *  before any subscriber hears of it: a reader that caches what it derives
 *  from the fuel record compares it instead of listening. */
export function shipVersion(): number {
  return version;
}

function notify(mine = false): void {
  version += 1;
  // Copy: a listener may unsubscribe mid-notify. Isolate: one throwing reconcile
  // must not kill the others or Yjs's transaction cleanup (same guard as
  // gamesDoc / furnitureDoc / doorsDoc).
  for (const listener of [...listeners]) {
    try {
      listener(mine);
    } catch (err) {
      console.error('[ship] listener threw during doc notify:', err);
    }
  }
}

export function bindShipDoc(doc: Y.Doc): void {
  boundDoc = doc;
  shipMap = doc.getMap('ship');
  shipMap.observe((event) => notify(event.transaction.local));
  notify(); // reconcile from the FRESH doc (mirror of bindFurnitureDoc)
}

/** Told of every change, and whether this game wrote it (`mine`). */
export function subscribeShip(listener: (mine: boolean) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** True while the bound doc is usable (leaveRoom destroys the previous doc). */
function docAlive(): boolean {
  return (
    boundDoc !== null &&
    !(boundDoc as { isDestroyed?: boolean }).isDestroyed &&
    shipMap !== null
  );
}

/** True iff the doc has been bound and its map is live. Exposed for tests
 *  and diagnostics (mirror of treasuryDocBound / gamesDocBound). */
export function shipDocBound(): boolean {
  return docAlive();
}

/** 🚏 The bound doc and its `ship` map, for the ship's other records kept in
 *  this map under their own keys (shipRoute.ts: the route and its
 *  checkpoints), or null while unbound. Old clients only ever `get` fuel,
 *  flight and berths, so new keys here are invisible to them. */
export function shipDocHandle(): { doc: Y.Doc; map: Y.Map<unknown> } | null {
  return docAlive() ? { doc: boundDoc!, map: shipMap! } : null;
}

// ── Shape guards (values cross a trust boundary — see module header) ─────────

const FLIGHT_STATUSES: readonly FlightStatus[] = ['docked', 'undocking', 'in-flight', 'redocking', 'free-flight'];

/** `locationId` and `destinationId` are compared against DESTINATIONS on read
 *  (unknown ⇒ home), so we only sanity-check bounded string shape here — a
 *  hostile 4 MB string would still eat memory before the resolver saved us. */
const MAX_LOC_ID_LEN = 128; // = stations.ts's station-id bound

function isFlightStatus(v: unknown): v is FlightStatus {
  return typeof v === 'string' && (FLIGHT_STATUSES as readonly string[]).includes(v);
}

function isBoundedString(v: unknown): v is string {
  return typeof v === 'string' && v.length > 0 && v.length <= MAX_LOC_ID_LEN;
}

/** Shape guard for a FlightRecord — a hostile peer could write any shape here,
 *  and downstream (state-machine legal-transitions, exterior branch, checklist
 *  copy) MUST see a well-formed value or the honest-client posture leaks. */
export function isFlightRecord(v: unknown): v is FlightRecord {
  if (typeof v !== 'object' || v === null) return false;
  const r = v as Partial<FlightRecord>;
  if (!isFlightStatus(r.status)) return false;
  if (!isBoundedString(r.locationId)) return false;
  // In-flight / undocking hold a destination; the resting states MAY carry a
  // stale destinationId (a docked record just after arrival, for example) — we
  // strip in `sanitizeFlightRecord`, but the SHAPE is legal either way.
  if (r.destinationId !== undefined && !isBoundedString(r.destinationId)) return false;
  if (r.departedAt !== undefined && !isFlightTime(r.departedAt)) return false;
  if (r.etaAt !== undefined && !isFlightTime(r.etaAt)) return false;
  if (r.castOffAt !== undefined && !isFlightTime(r.castOffAt)) return false;
  if (r.destinationAt !== undefined && !isBoundedString(r.destinationAt)) return false;
  if (r.originAt !== undefined && !isBoundedString(r.originAt)) return false;
  // The etaAt > departedAt invariant is enforced HERE — otherwise a peer could
  // write etaAt <= departedAt and every viewer would render "arrived instantly"
  // with no way to know the record is malformed.
  if (r.status === 'in-flight' || r.status === 'undocking') {
    if (r.destinationId === undefined) return false;
    if (r.status === 'in-flight') {
      if (r.departedAt === undefined || r.etaAt === undefined) return false;
      if (!(r.etaAt > r.departedAt)) return false;
      // A flight longer than any launch-window wait plus transfer would hold
      // the ship in flight (and so out of DEPART) for good.
      if (r.etaAt - r.departedAt > MAX_FLIGHT_AHEAD_MS) return false;
    }
  }
  return true;
}

/** Longest a flight may run, and how far ahead of now any of its times may
 *  lie: the longest launch-window wait plus the longest transfer between two
 *  slots (orbits.ts, 60x clock) come to well under a day of real time. */
export const MAX_FLIGHT_AHEAD_MS = 2 * 24 * 3600 * 1000;

/** A peer-written flight time: a whole ms epoch, no later than
 *  MAX_FLIGHT_AHEAD_MS from now (a far-future one would never arrive). */
function isFlightTime(v: unknown): v is number {
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && v <= Date.now() + MAX_FLIGHT_AHEAD_MS;
}

function isFuelRecord(v: unknown): v is FuelRecord {
  if (typeof v !== 'object' || v === null) return false;
  const r = v as Partial<FuelRecord>;
  return typeof r.level === 'number' && Number.isFinite(r.level);
}

/** DEFAULT flight record — every empty/unbound/hostile-record path resolves
 *  here. `docked at home` matches "an unopened room doc IS today's module"
 *  (plan §2, item 3). */
export function defaultFlight(): FlightRecord {
  return { status: 'docked', locationId: listStations()[0].id };
}

/** Strip stale fields when the status doesn't need them. Called on write and
 *  in the read-side resolver — a docked record shouldn't carry a departedAt
 *  timestamp, and rendering code shouldn't have to defensively ignore it. */
function sanitizeFlightRecord(r: FlightRecord): FlightRecord {
  // Station ids are per install: read another install's ids as ours.
  const out: FlightRecord = { status: r.status, locationId: localStationId(r.locationId) };
  if (r.status === 'undocking' || r.status === 'in-flight') {
    if (r.destinationId !== undefined) out.destinationId = localStationId(r.destinationId);
    if (r.status === 'in-flight') {
      if (r.departedAt !== undefined) out.departedAt = r.departedAt;
      if (r.etaAt !== undefined) out.etaAt = r.etaAt;
      if (r.castOffAt !== undefined && (r.departedAt === undefined || r.castOffAt <= r.departedAt)) out.castOffAt = r.castOffAt;
      if (r.destinationAt !== undefined) out.destinationAt = r.destinationAt;
      if (r.originAt !== undefined) out.originAt = r.originAt;
    }
  }
  // An arrived ship keeps WHEN it arrived: the arrival waits a short grace
  // for a commander who can dock before any client settles it berthless.
  if (r.status === 'redocking' && r.etaAt !== undefined) out.etaAt = r.etaAt;
  // … and when it left, so arrival can tell a destination that moved away
  // mid-flight (stationMove.ts) from one that was always there.
  if (r.status === 'redocking' && r.departedAt !== undefined && r.etaAt !== undefined && r.etaAt > r.departedAt) {
    out.departedAt = r.departedAt;
    if (r.castOffAt !== undefined && r.castOffAt <= r.departedAt) out.castOffAt = r.castOffAt;
    if (r.destinationAt !== undefined) out.destinationAt = r.destinationAt;
  }
  return out;
}

// ── Draws that ride another record (station keeping) ────────────────────────
//
// `fuel.level` is written whole, and Yjs keeps one of two concurrent writes to
// a key. REFUEL and DEPART each write the level from the gauge they read. A
// station-keeping burn fired at the same moment from another tab (or an
// offline one) writes its own record too, and if it ALSO wrote the level, one
// of the two debits would vanish when the tabs sync. So a consumer that keeps
// its own records draws through a METER there instead: a running total of the
// fuel IT has drawn, raised in the same write as the thing it paid for. Each
// meter has its own name, and every level write records each meter's reading
// beside the level, so the draws the writer had seen are folded into the
// level; the tank reads the level less what each meter has drawn past its own
// recorded reading, so draws the writer had not seen still come off, and two
// consumers drawing at once both count.
//
// A total kept under one key that each draw rewrites whole can go BACK: an
// offline tab's older total wins the merge. The draws it lost were folded
// into the level already, so a meter below its recorded reading takes nothing
// off (no refund), and that consumer's next draw adds what its own meter owes
// (fuelDrawDeficit) so it does not go free either. Only the consumer whose
// meter went back owes it: a shared catch-up would be paid again by every
// consumer that drew. Station keeping's meter never goes below its recorded
// reading — each burn is its own entry (stationKeeping.writeTrimBurn), and
// the replay starts from what the last level write settled.
//
// 🚏⛽ One meter is not a running total: the ferry route's (shipRoute.ts,
// 'route'). Its level is worked out from the clock, like its position, and
// the home refill (choice 4 b) fills the tanks again on each arrival at the
// route's first stop with no write, so what it reads is a DEBT against the
// stored level: how far below it the route has taken the tank, back to 0 at
// each refill. A debt that goes back is the refill, not a merge, so no level
// write records it (the next refill would read as a refund below the
// recorded reading, and the route's next burns would be swallowed): an
// `owed` meter comes off the level in full, every time.
//
// 🧊⛽ And one meter ADDS: fuel made of ice (iceFuelDoc.ts), counted for good by
// whoever put the ice in. What it has gained since the level was written is on
// top of it; the next level write takes that in. So nobody writes the level to
// put fuel in: ice beside a DEPART from another tab both count, and so does ice
// from two players at once. What the tanks have no room for waits on top until
// they do, whatever is written meanwhile (FuelAboard.waiting).
//
// A draw through a meter is paid out of the level itself, for a game from before
// this too. So whoever draws more than the level alone has left takes in what is
// on top first (readyFuel): a level write that only takes in, a FOLD. It says
// nothing that the records did not say already, and a DEPART or a REFUEL at the
// same moment must stand beside it, whichever of the two Yjs keeps. So every
// other level write is kept under a key of its own as well, with a name
// (FUEL_WRITE), and a fold names the last one it knew. Once that is no longer the
// last, the record is the one under that key, and what the fold took in is on top
// again. A build from before this reads the fold all the same, so whoever sees one
// that gave way folds again, on top of the write that counts (refoldFuel). (Such a
// build keeps no copy either: its DEPART can lose to a fold made at the same
// moment, as to any other level write.)
//
// 🚏 While a ferry flies its route the level is the one its timetable works out,
// whichever record stands here. So the timetable's own entries keep the readings
// that go with it (FuelDrawMeter.rules): with those of a record that another game
// wrote at the same moment, a draw would come off twice, or not at all.
//
// Two draws that each fit the gauge can still overdraw it together: two tabs
// spending the last unit at once, or a draw beside a DEPART that takes the
// rest. A consumer that can drop a draw after the fact (a trim burn only
// nudges an orbit) keeps its meter within fuelCeiling, what the level covers
// beyond every other meter's draws, and drops the draws past it the same way
// on every client, so it yields to every other draw. A level write settles
// those calls: the meter hands it a settlement (FuelDrawMeter.settle), kept
// beside the meter's reading, naming what the level has paid for and what was
// dropped. A later REFUEL that raises the ceiling brings nothing dropped back,
// and the consumer can clear what was settled from its own records. Nor does ice
// on top bring anything back, whoever put it in: a draw says how much of it its
// own game knew of, and only that raises the ceiling it is held against. (A fold
// settles what was dropped, and nothing else: what it has paid for stays in the
// consumer's records till a full level write settles that, as one that never
// heard of the fold may take its place. And of two folds at once one stands, like
// of any two level writes: where each knew of draws that the other didn't, one
// that was dropped in one game may count for all in the end. Whichever count,
// each is paid for once.)
//
// ⚗️ Hydrogen and oxygen can have tanks of their own too (shipTanks.ts), which a
// build from before those doesn't know of. So the level is no more than what the
// tanks for both hold, and what there is of each on top of that is among the
// settlements (ON_TOP). Such a build hands those on that it doesn't know, so the
// level it writes always has with it what was on top of the one it read. Fuel is
// both at once, so there is as much of it as of the one there is less of. Of the
// other one the rest just stays: fuel goes in and is burnt as both alike.
//
// 🛢️ Either of them can be taken out into a gas can on its own, and poured in out of
// one (tapsDoc.ts). That is counted by the players' packs as well, and nobody
// writes the level for it: among the settlements is how much of all that the
// record has in it (TAPPED), and what is not in it yet changes what there is of
// that one from then on. So a can filled beside a DEPART from another tab comes off
// too, and one that two players emptied at once both count; what the tanks have no
// room for then waits, as with the ice. Every such change is followed by a fold, so
// that the level is right for a build that knows nothing of cans, which hands the
// settlement on. 🚏 A ferry's timetable knows nothing of them either: nobody taps the
// tanks while it flies the ship, and what somebody did who had not heard of it yet
// waits until the ship is off the route.
//
// A build from before the meters writes the level alone (`{ level }`), which
// drops every reading and settlement from the record: for station keeping,
// the only account left of burns whose entries were cleared. So each level
// write also copies them under a key of their own (FUEL_COPY), which such a
// build never writes, and a record that keeps none of them is read with the
// copy's (fuelParts). That build read the level as written, so the draws
// since the copy still come off what it wrote: rightly after its DEPART, and
// once more after its REFUEL (never a refund), until a level write here
// records them.

/** A meter reads at most this: a running fuel total stays well inside exact
 *  integers, and a hostile reading past it counts as none. */
export const FUEL_METER_MAX = 1e12;

/** A meter's name, which the fuel record keys its reading by. */
const METER_NAME = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;

/** A fuel record keeps at most this many meters' readings: this build's
 *  meters first, then any another build draws through. */
const MAX_METERS = 16;

/** The readings a level goes with, by meter name (metersNow). */
export type Meters = ReadonlyMap<string, number>;

/** One consumer's running total of the fuel it has drawn, kept in its own
 *  record. `settle`, when the meter has one, hands each level write (🧊 or
 *  `fold`: see above) what to keep beside the meter's reading
 *  (readFuelSettlement): plain JSON, or undefined to keep what the record held. */
export interface FuelDrawMeter {
  read(): number;
  subscribe(listener: () => void): () => void;
  /** 🚏 A debt against the STORED level rather than a running total (the
   *  ferry route's: it falls back to 0 at each home refill). It comes off
   *  the level in full (below 0, it goes on top), and no level write records
   *  its reading (see above). */
  owed?: boolean;
  /** 🧊⛽ A running total of fuel that comes IN: it goes on top of the level
   *  instead of coming off it (see above). At most one meter does. */
  adds?: boolean;
  /** 🚏 On an owed meter, while the level is the one it works out (null
   *  otherwise): the other meters' readings that go with that, if its own
   *  records have them (see above). */
  rules?(): { meters?: Meters } | null;
  settle?(fold: boolean): unknown;
}

const drawMeters = new Map<string, { meter: FuelDrawMeter; unsubscribe: () => void }>();

/** Install one consumer's draw meter under its name (null removes it): a
 *  letter, then up to 63 letters, digits, `-` or `_`. At most MAX_METERS are
 *  installed at once (replacing one is always allowed): the fuel record keeps
 *  no more readings, and a meter it could not keep would be charged its whole
 *  reading again after every level write. A meter change moves the gauge, and
 *  so does installing, replacing or removing a meter, so ship subscribers
 *  hear about each. */
export function setFuelDrawMeter(name: string, meter: FuelDrawMeter | null): void {
  if (!METER_NAME.test(name)) throw new Error(`[ship] not a fuel draw meter name: ${JSON.stringify(name)}`);
  if (meter && !drawMeters.has(name) && drawMeters.size >= MAX_METERS) {
    throw new Error(`[ship] no room for fuel draw meter ${JSON.stringify(name)}: ${MAX_METERS} are installed`);
  }
  drawMeters.get(name)?.unsubscribe();
  drawMeters.delete(name);
  if (meter) drawMeters.set(name, { meter, unsubscribe: meter.subscribe(() => notify()) });
  notify();
}

/** A meter value off the wire: anything but a number in (0, FUEL_METER_MAX] is 0. */
function meterValue(v: unknown): number {
  return typeof v === 'number' && v > 0 && v <= FUEL_METER_MAX ? v : 0;
}

/** Every running total of draws, added up (owed meters apart: owedReading):
 *  what a record from before per-meter readings was written against. */
function meterReading(): number {
  let total = 0;
  for (const { meter } of drawMeters.values()) if (!meter.owed && !meter.adds) total += meterValue(meter.read());
  return total;
}

/** 🚏 An owed meter's reading, which may be below 0. */
function owedValue(v: unknown): number {
  return typeof v === 'number' && Math.abs(v) <= FUEL_METER_MAX ? v : 0;
}

/** 🚏 What the owed meters take off the level now (the ferry route's debt). */
function owedReading(): number {
  let total = 0;
  for (const { meter } of drawMeters.values()) if (meter.owed) total += owedValue(meter.read());
  return total;
}

/** 🚏 What the ferry's timetable says of its level, while it flies the ship. */
function timetable(): { meters?: Meters } | null {
  for (const { meter } of drawMeters.values()) {
    const rules = meter.rules?.();
    if (rules) return rules;
  }
  return null;
}

/** The own keys among the first MAX_METERS keys of a record's `meters` or
 *  `settled`, with their values; not an object, null. A level write never
 *  keeps more, so a peer's longer one is read no further than that. */
function firstEntries(raw: unknown): Array<[string, unknown]> | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const out: Array<[string, unknown]> = [];
  let seen = 0;
  for (const name in raw) {
    if (seen++ >= MAX_METERS) break;
    if (Object.prototype.hasOwnProperty.call(raw, name)) out.push([name, (raw as Record<string, unknown>)[name]]);
  }
  return out;
}

/** Readings off the wire, names and values checked, among the first MAX_METERS
 *  keys; not an object, null. */
export function asMeters(raw: unknown): Meters | null {
  const meters = firstEntries(raw)?.map(([name, v]) => [name, meterValue(v)] as const);
  return meters ? new Map(meters.filter(([name, value]) => value > 0 && METER_NAME.test(name))) : null;
}

/** A fuel record's readings and settlements: all of it but the level. */
type FuelParts = Omit<FuelRecord, 'level'>;

/** The key where each level write keeps a copy of the record's readings and
 *  settlements, which a build from before them never writes (see
 *  setFuelDrawMeter). */
const FUEL_COPY = 'fuelCopy';

/** The readings and settlements fuel record `rec` is read with: its own, or,
 *  when it keeps none (a build from before them wrote the level alone), the
 *  copy beside it. A copy keeps `meter` only beside `meters`, so a record
 *  read with one is never read against `meter` alone. */
function fuelParts(rec: FuelRecord): FuelParts {
  if (rec.meters !== undefined || rec.meter !== undefined || rec.settled !== undefined) return rec;
  const copy = shipMap?.get(FUEL_COPY);
  return typeof copy === 'object' && copy !== null && !Array.isArray(copy) ? (copy as FuelParts) : rec;
}

interface ParsedFuelRecord {
  recorded: Meters | null;
  settled: Map<string, unknown>;
}

/** Each fuel record's readings and settlements (or its copy's: fuelParts),
 *  parsed the first time they are read: a value in a Yjs map is replaced,
 *  never changed in place, so every gauge redraw and ceiling after that
 *  reads the same parse. */
const parsedRecords = new WeakMap<FuelParts, ParsedFuelRecord>();

function parseFuelRecord(rec: FuelRecord): ParsedFuelRecord {
  const parts = fuelParts(rec);
  let parsed = parsedRecords.get(parts);
  if (parsed) return parsed;
  const settled = new Map<string, unknown>();
  for (const [name, v] of firstEntries(parts.settled) ?? []) {
    if (METER_NAME.test(name) && v !== undefined) settled.set(name, v);
  }
  parsed = { recorded: asMeters(parts.meters), settled };
  parsedRecords.set(parts, parsed);
  return parsed;
}

/** The readings a fuel record was written against, by meter name, or null
 *  for a record from before per-meter readings. 🚏 The timetable's level comes
 *  with its own, whichever record stands there. */
function recordedMeters(rec: FuelRecord): Meters | null {
  return timetable()?.meters ?? parseFuelRecord(rec).recorded;
}

/** What the meters have drawn since the level was written: each meter past
 *  its own recorded reading. A record from before per-meter readings is read
 *  against their sum. */
function drawnSince(rec: FuelRecord): number {
  const recorded = recordedMeters(rec);
  if (!recorded) return Math.max(0, meterReading() - meterValue(rec.meter));
  let drawn = 0;
  for (const [name, { meter }] of drawMeters) {
    if (!meter.owed && !meter.adds) drawn += Math.max(0, meterValue(meter.read()) - (recorded.get(name) ?? 0));
  }
  return drawn;
}

/** 🧊⛽ All that ever came in through the meter that adds, and how much of it
 *  the level has in it. */
function cameIn(rec: FuelRecord): { all: number; tookIn: number } {
  for (const [name, { meter }] of drawMeters) {
    if (meter.adds) return { all: meterValue(meter.read()), tookIn: recordedMeters(rec)?.get(name) ?? 0 };
  }
  return { all: 0, tookIn: 0 };
}

/** 🧊⛽ All the fuel that ever came in through the meter that adds, for a draw
 *  that says how much of it its game knew of (fuelCeiling). */
export function readFuelMade(): number {
  for (const { meter } of drawMeters.values()) if (meter.adds) return meterValue(meter.read());
  return 0;
}

/** ⚗️ The name of the settlement that says what there is of hydrogen and of oxygen
 *  on top of the level, on a module that has tanks for one of them alone. It is no
 *  meter's. */
const ON_TOP = 'onTop';

/** 🛢️ The name of the settlement that says how much of what went into gas cans, and
 *  came out of them, a record has in it. No meter's either. */
const TAPPED = 'tapped';

/** 🛢️ All that ever went out of the tanks into gas cans, of each of the two, and all
 *  that came out of cans into them. */
export interface Tapped {
  went: OfEach;
  came: OfEach;
}

const bothWays = (of: (way: keyof Tapped, one: keyof OfEach) => number): Tapped =>
  ({ went: ofEach((one) => of('went', one)), came: ofEach((one) => of('came', one)) });
const NO_TAPS = bothWays(() => 0);

let taps: { read: () => Tapped; off: () => void } | null = null;

/** Who counts that (tapsDoc.ts) says how much it is, and when it changes. */
export function setTaps(read: () => Tapped, subscribe: (listener: () => void) => () => void): void {
  taps?.off();
  taps = { read, off: subscribe(() => notify()) };
  notify();
}

/** 🛢️ How much of it a fuel record has in it… */
function tappedIn(rec: FuelRecord): Tapped {
  const had = settlementsOf(rec).get(TAPPED) as { [way in keyof Tapped]?: Partial<OfEach> | null } | null | undefined;
  return bothWays((way, one) => meterValue(had?.[way]?.[one]));
}

/** …what is not in it yet… */
function tapsSince(rec: FuelRecord): Tapped {
  const [all, had] = [taps?.read() ?? NO_TAPS, tappedIn(rec)];
  return bothWays((way, one) => Math.max(0, all[way][one] - had[way][one]));
}

/** …and what counts of that: 🚏 nothing that a ferry's timetable would have to know of. */
function tappedSince(rec: FuelRecord): Tapped {
  const since = tapsSince(rec);
  return PROPELLANTS.some((one) => since.went[one] + since.came[one] > 0) && !timetable() ? since : NO_TAPS;
}

/** ⚗️ What a fuel record has of each on top of its level, 🛢️ with what was tapped since:
 *  below zero where more of it went out. */
function topOf(rec: FuelRecord, { went, came } = tappedSince(rec)): OfEach {
  const top = settlementsOf(rec).get(ON_TOP) as Partial<OfEach> | null | undefined;
  return ofEach((one) => meterValue(top?.[one]) + came[one] - went[one]);
}

/** ⚗️ What there is of both on top of the level the record has, which a build that
 *  knows of no tanks for one alone doesn't see. */
export function readFuelOnTop(): number {
  const rec = fuelRecord();
  return rec ? lesser(topOf(rec)) : 0;
}

/** All the fuel a record has: what is on top of its level too. */
const storedIn = (rec: FuelRecord): number => rec.level + lesser(topOf(rec));

/** ⚗️ What this module's tanks for only one of the two hold (setOwnTanks). */
let ownTanks: () => OfEach = () => ofEach(() => 0);

/** Who knows the module's tanks (shipTanks.ts) says how much of each those hold
 *  that are for that one alone. A `capacity` in this file has them in it as far
 *  as they hold both. */
export function setOwnTanks(read: () => OfEach): void {
  ownTanks = read;
}

/** ⚗️ The room there is in tanks of `capacity`: for each of the two, and for both
 *  in those that take both. */
export function tankRoom(capacity: number): OfEach & { both: number } {
  const own = ownTanks();
  const both = capacity >= 0 ? Math.max(0, capacity - lesser(own)) : 0;
  return { both, ...ofEach((one) => both + own[one]) };
}

/** Tanks that nobody has written a level for. */
const EMPTY_TANKS: FuelRecord = { level: 0 };

/** 🧊⛽ The key of the last level write that was more than a fold, and its name
 *  (see setFuelDrawMeter). */
const FUEL_WRITE = 'fuelWrite';
interface FuelWrite { name: string; fuel: FuelRecord }
/** This game's own, counted for their names. */
let fuelWrites = 0;

function lastFuelWrite(): FuelWrite | null {
  const raw = shipMap!.get(FUEL_WRITE);
  if (typeof raw !== 'object' || raw === null) return null;
  const { name, fuel } = raw as Partial<FuelWrite>;
  return typeof name === 'string' && isFuelRecord(fuel) ? { name, fuel } : null;
}

/** The bound ship's fuel record, or null: none, or a malformed one. A fold
 *  that did not know of the last write gives way to it. */
function fuelRecord(): FuelRecord | null {
  const raw = docAlive() ? shipMap!.get('fuel') : undefined;
  if (!isFuelRecord(raw)) return null;
  const last = raw.after === undefined ? null : lastFuelWrite();
  return !last || last.name === raw.after ? raw : last.fuel;
}

/** What is in tanks of some capacity (readFuelAboard). */
export interface FuelAboard {
  /** What the gauge reads (readFuelLevel). */
  level: number;
  /** What is left of the stored level (🚏 or of the route's own) after every
   *  draw since. */
  own: number;
  /** ⚗️ As much of that as a build sees that knows of no tanks for one alone. */
  seen: number;
  /** 🧊⛽ What came in since (FuelDrawMeter.adds), on top of it. */
  added: number;
  /** How much of that the tanks have no room for yet. */
  waiting: number;
  /** Every draw since the level was written. */
  drawn: number;
  /** What was drawn past all there was: by two at once who each had enough. What
   *  comes in next pays for that first. */
  owing: number;
  /** How much of all that ever came in the level has in it, */
  tookIn: number;
  /** and has once it takes in what there is room for. */
  takesIn: number;
}

/** The gauge, and what it is made up of. Never below zero, whatever a peer
 *  wrote. */
export function readFuelAboard(capacity = Number.POSITIVE_INFINITY): FuelAboard {
  if (!docAlive()) return { level: 0, own: 0, seen: 0, added: 0, waiting: 0, drawn: 0, owing: 0, tookIn: 0, takesIn: 0 };
  const room = capacity >= 0 ? capacity : 0;
  const rec = fuelRecord() ?? EMPTY_TANKS;
  // (Below zero where something was owing: refoldFuel.)
  const stored = storedIn(rec);
  // 🚏 An owed meter (the route's debt) comes off on top, never through a
  // reading the level was written against.
  const drawn = drawnSince(rec) + owedReading();
  // A draw comes out of what the fitted tanks hold of the level, never out of
  // fuel stranded by a removed tank. What was drawn past ALL that was stored was
  // paid with what came in (its fold gave way); what a removed tank held was not.
  const own = Math.max(0, Math.min(stored, room) - drawn);
  const seen = Math.max(0, Math.min(rec.level, tankRoom(capacity).both) - drawn);
  const { all, tookIn } = cameIn(rec);
  const came = Math.max(0, all - tookIn);
  const past = Math.max(0, drawn - stored);
  const added = Math.max(0, came - past);
  const level = Math.min(room, own + added);
  const waiting = own + added - level;
  return { level, own, seen, added, waiting, drawn, owing: Math.max(0, past - came), tookIn, takesIn: Math.max(tookIn, all - waiting) };
}

/** ⚗️ What there is of each of the two in tanks of `capacity`: the gauge
 *  (readFuelLevel), and of one of them what there is more. */
export function readPropellants(capacity = Number.POSITIVE_INFINITY): OfEach {
  const { now } = eachAboard(capacity);
  return ofEach((one) => Math.max(0, now[one]));
}

/** 🚏 What the gauge will read once the ship has left its ferry's route, for a
 *  DEPART off that. The timetable knows nothing of a gas can that somebody filled or
 *  emptied who had not heard of it: that counts from then on (tappedSince). */
export function readFuelOffRoute(capacity: number): number {
  if (!timetable()) return readFuelLevel(capacity);
  const { went, came } = tapsSince(fuelRecord() ?? EMPTY_TANKS);
  const [now, room, { waiting }] = [readPropellants(capacity), tankRoom(capacity), readFuelAboard(capacity)];
  return Math.max(0, lesser(ofEach((one) => Math.min(room[one], now[one] + waiting + came[one] - went[one]))));
}

/** The same, and below zero what is owing of one. `all`: with what is in tanks
 *  that were taken off, which is there again once they are, and what there was no
 *  room for of the one there is more of: `spare` is what of that came out of ice.
 *  `takesIn`: see FuelAboard. 🛢️ `tapped`: how much of what went into cans and came
 *  out of them the record has in it once it takes in all of that but what there is
 *  no room for, which `all` is without. */
function eachAboard(capacity: number): {
  now: OfEach; all: OfEach; spare: OfEach; room: OfEach & { both: number }; takesIn: number; tapped: Tapped;
} {
  const room = tankRoom(capacity);
  if (!docAlive()) return { now: ofEach(() => 0), all: ofEach(() => 0), spare: ofEach(() => 0), room, takesIn: 0, tapped: NO_TAPS };
  const rec = fuelRecord() ?? EMPTY_TANKS;
  const { drawn, tookIn, takesIn } = readFuelAboard(capacity);
  const took = takesIn - tookIn;
  const [had, since] = [tappedIn(rec), tappedSince(rec)];
  const top = topOf(rec, since);
  const stored = ofEach((one) => rec.level + top[one]);
  // 🚏 The level that a ferry's timetable is under may be as high as its tanks (raiseStoredFuelLevel).
  // So its debt is no draw: what there is more of one is on top of the timetable's own level.
  const owed = owedReading();
  const under = timetable() ? owed + Math.max(0, storedIn(rec) - capacity) : 0;
  const goes = ofEach((one) =>
    Math.max(0, Math.min(stored[one] - under, room[one]) - (drawn - owed)) + took - Math.max(0, drawn - stored[one]));
  const now = ofEach((one) => Math.min(room[one], goes[one]));
  const waits = ofEach((one) => Math.min(since.came[one], Math.max(0, stored[one] - drawn + took - now[one])));
  return {
    now,
    all: ofEach((one) => stored[one] - drawn + took - waits[one]),
    spare: ofEach((one) => goes[one] - now[one]),
    room,
    takesIn,
    tapped: bothWays((way, one) => had[way][one] + since[way][one] - (way === 'came' ? waits[one] : 0)),
  };
}

/** 🧊⛽ A fold (see setFuelDrawMeter), before a `draw` that is to come out of the
 *  level: ⚗️ all of it, for a build that knows of nothing on top of that, which
 *  takes the draw as paid then. What is in tanks that were taken off is stored
 *  past all that those left have room for, and as much of the draws is left to
 *  come off as there is room free in these: so the gauges say what they did, with
 *  those tanks off and with them on again, and in an older game too. (Where some
 *  of both is in tanks that are off, that of the one there is more of may say
 *  more.) */
function foldFuel(capacity: number, draw = 0, { now, all, room, takesIn, tapped } = eachAboard(capacity)): void {
  const off = PROPELLANTS.filter((one) => all[one] > now[one]);
  const left = off.length > 0 ? Math.min(...off.map((one) => room[one] - now[one])) : 0;
  storeFuel(ofEach((one) => all[one] + left), Math.max(room.both, left + draw), { meters: metersNow(takesIn, left), fold: true, tapped });
}

/** 🧊⛽ As much of the one comes out of ice as of the other, and of the one there is
 *  more of the tanks may not have room for all of it: the rest goes out into space,
 *  as whoever puts it in is told (electrolysisPanel.ts), and is not to be there again
 *  once somebody takes some of that out. Their game calls this right after. (🚏 On a
 *  ferry it goes as the timetable takes the ice in. And where another game writes the
 *  record at the same moment, that may have it still.) */
export function letSpareGo(capacity: number): void {
  if (timetable()) return;
  const each = eachAboard(capacity);
  if (PROPELLANTS.some((one) => each.spare[one] > 1e-6)) foldFuel(capacity, 0, { ...each, all: ofEach((one) => each.all[one] - each.spare[one]) });
}

/** 🧊⛽ To be called before a draw of `amount` through a meter, in the same
 *  transaction: when the level alone has less, it takes in what came in since, as
 *  far as the tanks hold it, ⚗️ and what is on top of it as far as the draw takes
 *  that. (🚏 A ferry's timetable takes it in by itself:
 *  shipRoute.takeIceFuelOnRoute.) */
export function readyFuel(amount: number, capacity: number): void {
  if (timetable()) return;
  const { level, seen } = readFuelAboard(capacity);
  if (seen < amount && level > seen) foldFuel(capacity, amount);
}

/** 🧊⛽ Put right the record where a fold stands that gave way, for the builds that
 *  go by it: the fold is made again, on top of the write that counts. Every game
 *  looks once a second (iceFuelHere.settleIceFuel). (What was owing stays so: the
 *  level is that much below zero.) 🛢️ And whoever takes something out of the tanks into
 *  a gas can, or pours it in, does this in the same go (gasCanHere.ts): the record
 *  takes in what it hasn't yet, as far as there is room for it. */
export function refoldFuel(capacity: number): void {
  if (!docAlive() || timetable()) return;
  const rec = fuelRecord();
  if ((rec && rec !== shipMap!.get('fuel')) || hasTaps(capacity)) foldFuel(capacity);
}

/** 🛢️ Is there anything of that? (Levels are not whole numbers, and what waits is worked
 *  out from them.) */
function hasTaps(capacity: number): boolean {
  const [had, { tapped }] = [tappedIn(fuelRecord() ?? EMPTY_TANKS), eachAboard(capacity)];
  return PROPELLANTS.some((one) => tapped.went[one] > had.went[one] || tapped.came[one] - had.came[one] > 1e-6);
}

/** How far meter `name` has fallen below its reading when the level was
 *  written: 0 unless an older record of that consumer won a merge. The
 *  consumer drawing `amount` writes its own total + fuelDrawDeficit(name) +
 *  amount, so its meter going back neither refunds fuel nor lets its next
 *  draw go free. A record from before per-meter readings cannot say whose
 *  meter went back, so it owes nothing. */
export function fuelDrawDeficit(name: string): number {
  const rec = fuelRecord();
  const recorded = rec && recordedMeters(rec);
  if (!recorded) return 0;
  const entry = drawMeters.get(name);
  return Math.max(0, (recorded.get(name) ?? 0) - (entry ? meterValue(entry.meter.read()) : 0));
}

/** The highest reading meter `name` may reach while the fuel covers every
 *  draw: its reading when the level was written, plus what tanks of
 *  `capacity` hold of the level beyond every other meter's draws since (the
 *  gauge readFuelLevel(capacity) shows, turned into a bound). A consumer
 *  that drops the draws the fuel cannot cover (station keeping) drops those
 *  that would take its meter past this, so it yields to every other draw;
 *  it passes the capacity each draw was made against, so a later change of
 *  tanks never takes back a draw it paid for. A record from before
 *  per-meter readings is read against their sum. No record, no fuel: 0.
 *  🧊 `made` is how much of what came in on top of the level its game knew of
 *  when it made the draw (readFuelMade): that pays for it as well, and no more. */
export function fuelCeiling(name: string, capacity = Number.POSITIVE_INFINITY, made = 0): number {
  const rec = fuelRecord();
  if (!rec) return 0;
  const { all, tookIn } = cameIn(rec);
  // (🛢️ What is poured in brings no such draw back either, until a level write has it.)
  const stored = rec.level + lesser(topOf(rec, { ...tappedSince(rec), came: NO_TAPS.came }));
  const held = (capacity >= 0 ? Math.min(stored, capacity) : 0) + Math.max(0, Math.min(made, all) - tookIn);
  const recorded = recordedMeters(rec);
  let others = 0;
  for (const [other, { meter }] of drawMeters) {
    if (other === name || meter.adds) continue;
    // 🚏 An owed meter (the route's debt) comes off the level in full.
    if (meter.owed) { others += owedValue(meter.read()); continue; }
    const reading = meterValue(meter.read());
    others += recorded ? Math.max(0, reading - (recorded.get(other) ?? 0)) : reading;
  }
  if (!recorded) return Math.max(0, meterValue(rec.meter) + held - others);
  return (recorded.get(name) ?? 0) + Math.max(0, held - others);
}

/** A fuel record's settlements by meter name, as they come off the wire:
 *  names checked, among the first MAX_METERS keys. */
function settlementsOf(rec: FuelRecord): Map<string, unknown> {
  return parseFuelRecord(rec).settled;
}

/** What meter `name` handed the level write that made the current fuel
 *  record (FuelDrawMeter.settle), or undefined. Untrusted: the meter checks
 *  its shape. */
export function readFuelSettlement(name: string): unknown {
  const rec = fuelRecord();
  return rec ? settlementsOf(rec).get(name) : undefined;
}

// ── Reads (untrusted; every path degrades to defaults, never throws) ─────────

/** Fuel level from the doc, less any draws through the meters since it was
 *  written, and with what came in since. Pass the tanks' CURRENT capacity: a
 *  draw comes out of what the fitted tanks hold, never out of fuel stranded
 *  by a removed tank (which comes back if the tank does), and what comes in
 *  fills them to that at most. The capacity clamp itself happens in the
 *  caller (owner-only REFUEL write already clamps to the CURRENT capacity —
 *  see writeFuelLevel). */
export function readFuelLevel(capacity = Number.POSITIVE_INFINITY): number {
  return readFuelAboard(capacity).level;
}

/** 🚏 The fuel the record stores, before any draw meter comes off (0 when there
 *  is none or it is malformed). A meter whose consumer derives its own level
 *  (shipRoute.ts's route meter) reads how far below this the tank should
 *  stand; everything else reads readFuelLevel. */
export function readStoredFuelLevel(): number {
  const rec = fuelRecord();
  return rec ? Math.max(0, storedIn(rec)) : 0;
}

/** 🚏 Raise the stored level to `level` (clamped to `capacity`), keeping
 *  every meter's recorded reading and settlement as they are, so a draw
 *  already made still comes off. Never lowers it; no record, no raise. On
 *  its own this would add fuel: it is for the ferry route's CEILING
 *  (shipRoute.raiseRouteFuelCeiling), where the route's owed meter, a debt
 *  against this level, takes the raise back until the route's own level
 *  climbs. (⚗️ Never past what the tanks for both hold: it is there for builds
 *  that know of no others.) Returns whether it wrote. */
export function raiseStoredFuelLevel(level: number, capacity: number): boolean {
  const rec = fuelRecord();
  if (!rec) return false;
  const safe = clampFuelToCapacity(level, tankRoom(capacity).both);
  if (!(safe > rec.level)) return false;
  boundDoc!.transact(() => {
    shipMap!.set('fuel', { ...rec, level: safe });
  });
  return true;
}

/** Fuel level clamped against the CURRENT derived capacity (tanks removed
 *  after a fill silently strand overflow — plan §2, item 2). */
export function clampFuelToCapacity(level: number, capacity: number): number {
  if (!Number.isFinite(level) || level < 0) return 0;
  if (!Number.isFinite(capacity) || capacity < 0) return 0;
  return Math.min(level, capacity);
}

/** Read the flight record with defaults + shape sanitization. An UNKNOWN
 *  `locationId` resolves via findDestination() at render time (plan §2). */
export function readFlightRecord(): FlightRecord {
  if (!docAlive()) return defaultFlight();
  const raw = shipMap!.get('flight');
  if (!isFlightRecord(raw)) return defaultFlight();
  return sanitizeFlightRecord(raw);
}

// ── Writes (owner-gated at the CALLER; single-writer per key/phase) ──────────

/** The readings that go with a level which is what the gauge says now: each draw
 *  meter's, never below the one recorded before, and `tookIn` of all that ever
 *  came in. A meter only another build draws through keeps its recorded reading.
 *  With so much `left` of what was drawn since the level was last written, that is
 *  still to come off this one. */
export function metersNow(tookIn: number, left = 0): Meters {
  const rec = fuelRecord();
  const before = rec && recordedMeters(rec);
  const meters = new Map<string, number>();
  const record = (name: string, reading: number): void => {
    if (reading > 0 && meters.size < MAX_METERS) meters.set(name, reading);
  };
  for (const [name, { meter }] of drawMeters) {
    if (meter.owed) continue;
    const was = before?.get(name) ?? 0;
    const now = meter.adds ? tookIn : Math.max(meterValue(meter.read()), was);
    const rest = meter.adds ? 0 : Math.min(left, now - was);
    left -= rest;
    record(name, now - rest);
  }
  for (const [name, reading] of before ?? []) if (!drawMeters.has(name)) record(name, reading);
  return meters;
}

/** Publish the fuel level after clamping to the current derived capacity.
 *  `level` is what the gauge should read now; the record keeps the readings
 *  that go with it, `meters`, so the draws this writer has seen stay counted
 *  once (see setFuelDrawMeter), and each meter's settlement
 *  (FuelDrawMeter.settle) with it. When they aren't given, they are those of
 *  now (metersNow), 🧊⛽ with as much of what came in as the tanks have room for.
 *  A meter only another build draws through keeps its recorded settlement.
 *  Both are copied under FUEL_COPY in the same write, for a build from
 *  before them that writes the level alone. Owner-gated at the caller (helm
 *  UI). The write is idempotent: the same level twice leaves the same
 *  record.
 *  🧊⛽ A `fold` is a write that only took in what came in: it gives way to any
 *  other (see setFuelDrawMeter).
 *  ⚗️ What was burnt comes off the hydrogen and the oxygen alike, and a REFUEL
 *  brings each of them to `level` at least. `was` is what there was of each before
 *  (readPropellants), 🚏 for one who has just taken the ship off its route, or given
 *  that another level: what the route had of them is not to be read any more. (🛢️ Nor
 *  was anything of that tapped: if somebody did, that comes off it, or on top of it,
 *  once the ship is off the route.) */
export function writeFuelLevel(level: number, capacity: number, o: { meters?: Meters; fold?: boolean; was?: OfEach } = {}): void {
  if (!docAlive()) return;
  const safe = clampFuelToCapacity(level, capacity);
  const { now, room, takesIn, tapped } = eachAboard(capacity);
  const was = o.was ?? now;
  const burnt = Math.max(0, lesser(was) - safe);
  storeFuel(ofEach((one) => Math.max(was[one] - burnt, safe)), room.both, {
    meters: o.meters ?? metersNow(takesIn), fold: o.fold === true, tapped: o.was ? tappedIn(fuelRecord() ?? EMPTY_TANKS) : tapped,
  });
}

/** ⚗️ Write that so much is `stored` of the hydrogen and of the oxygen. What there
 *  is as much of either is the record's level, which is all that an older game
 *  goes by: no more of it than `most` where the module has tanks for one of them
 *  alone, or had some, 🛢️ or where there is more of one than of the other for another
 *  reason. */
function storeFuel(stored: OfEach, most: number, { meters: recorded, fold, tapped }: { meters: Meters; fold: boolean; tapped: Tapped }): void {
  const rec = fuelRecord();
  const settledBefore = rec && settlementsOf(rec);
  const apart = ownTanks();
  const alone = apart.hydrogen > 0 || apart.oxygen > 0 || stored.hydrogen !== stored.oxygen || settledBefore?.has(ON_TOP) === true;
  const level = Math.min(lesser(stored), alone ? most : Infinity);
  const settled: Record<string, unknown> = {};
  let settledCount = 0;
  const keep = (name: string, settlement: unknown): void => {
    if (settlement === undefined || settledCount >= MAX_METERS) return;
    settled[name] = settlement;
    settledCount += 1;
  };
  // (Also where there is nothing on top by now: a record with no settlement at all
  // can be read with another write's.)
  if (alone) keep(ON_TOP, ofEach((one) => stored[one] - level));
  if (PROPELLANTS.some((one) => tapped.went[one] + tapped.came[one] > 0)) keep(TAPPED, tapped);
  for (const [name, { meter }] of drawMeters) keep(name, meter.settle?.(fold) ?? settledBefore?.get(name));
  for (const [name, settlement] of settledBefore ?? []) if (name !== ON_TOP && name !== TAPPED && !drawMeters.has(name)) keep(name, settlement);
  const meters = Object.fromEntries(recorded);
  let sum = 0;
  for (const [name, reading] of recorded) if (!drawMeters.get(name)?.meter.adds) sum += reading;
  const parts: FuelParts = recorded.size > 0 ? { meters, meter: sum } : {};
  if (settledCount > 0) parts.settled = settled;
  boundDoc!.transact(() => {
    shipMap!.set('fuel', { level, ...parts, ...(fold ? { after: lastFuelWrite()?.name ?? '' } : {}) });
    shipMap!.set(FUEL_COPY, parts);
    // (With `meters` even when there are none: it is never read with the copy.)
    if (!fold) shipMap!.set(FUEL_WRITE, { name: `${boundDoc!.clientID}:${++fuelWrites}`, fuel: { level, meters, ...parts } });
  });
}

/** Publish the flight record. Owner-gated at the caller. Validates TWO
 *  invariants BEFORE writing (defense in depth; readFlightRecord's guard would
 *  filter a bad record too, but a rejected write is louder than a
 *  silently-reverted one):
 *
 *    1. SHAPE — sanitize + isFlightRecord: kills malformed / stale-field /
 *       etaAt<=departedAt records at the wire.
 *    2. LEGAL-TRANSITION — isLegalFlightTransition against the CURRENT record:
 *       an existing well-formed record only advances along an edge the state
 *       machine allows. On a fresh doc (no prior record) any status is a legal
 *       SEED — matching the "an unopened room doc IS today's module" ruling in
 *       the header. A prior record that itself fails the shape guard is treated
 *       as absent, so the writer can HEAL from a corrupt map entry rather than
 *       stranding the ship.
 *
 *  Rejections are non-throwing (console.warn + no-op) so a bad caller cannot
 *  wedge a doc.transact half-write on the map. Returns whether it wrote. */
export function writeFlightRecord(rec: FlightRecord): boolean {
  if (!docAlive()) return false;
  const clean = sanitizeFlightRecord(rec);
  if (!isFlightRecord(clean)) {
    console.warn('[ship] refused to write malformed flight record', rec);
    return false;
  }
  // Transition-legality gate — read the current record OUTSIDE the transact
  // (no lock; honest-client posture, SH5 signed enforcement is a later slice).
  // A hostile / bogus current record fails isFlightRecord and is treated as
  // "no prior record", so the writer can seed a fresh legal state on top of
  // corruption instead of being permanently blocked.
  const raw = shipMap!.get('flight');
  if (isFlightRecord(raw)) {
    const current = sanitizeFlightRecord(raw);
    if (!isLegalFlightTransition(current.status, clean.status)) {
      console.warn(
        `[ship] refused illegal flight transition ${current.status} -> ${clean.status}`,
        rec,
      );
      return false;
    }
  }
  // Station ids are per install: the shared record names each station by
  // its welcome room, so every install reads the same one back.
  const shared: FlightRecord = { ...clean, locationId: portableStationId(clean.locationId) };
  if (clean.destinationId !== undefined) shared.destinationId = portableStationId(clean.destinationId);
  boundDoc!.transact(() => {
    shipMap!.set('flight', isFlightRecord(shared) ? shared : clean);
  });
  return true;
}

// ── State-machine legal transitions (pure — testable without a doc) ──────────

/** True iff `to` is a legal successor of `from` per the SH3 machine above.
 *  The predicate is CALLER-gated (owner-only, canDepart check, etc.); this
 *  answers only the state-transition question. */
export function isLegalFlightTransition(from: FlightStatus, to: FlightStatus): boolean {
  if (from === to) return true; // idempotent republish
  switch (from) {
    case 'docked':
      // Two DEPART paths (see header): the SH3 FAST path lands directly at
      // 'in-flight' without a visible undocking hand-off, the reserved SLOW
      // path pauses at 'undocking' for a future preflight-animation slice.
      // Both are downstream of canDepart at the caller (owner, fuel, chain).
      // 🕹️ UNDOCK & FLY hands the ship to a person's stick.
      return to === 'undocking' || to === 'in-flight' || to === 'free-flight';
    case 'undocking':
      // Reserved slow-path successors: continue to 'in-flight' or abort back
      // to 'docked'. No writer produces 'undocking' in the shipped SH3 code
      // (the DEPART flow fast-paths past it), but the transition legality
      // stays populated so a later slice can restore the hand-off beat
      // without changing the state room.
      return to === 'in-flight' || to === 'docked';
    case 'in-flight': return to === 'redocking';
    case 'redocking': return to === 'docked' || to === 'in-flight'; // arrive or bounced
    // 🕹️ Flown by hand (issue 203): AUTO-DOCK goes through 'redocking', so
    // shipArrival.completeArrival docks it like any other arrival.
    case 'free-flight': return to === 'redocking';
  }
}

/**
 * 🚏 The records to write, in order, to take the stored flight `from` to
 * `to` along legal edges only (robot pilot routes, build notes A4). A route's
 * timetable moves the ship without writing the stored flight, so when a game
 * copies the timetable back (after STOP, or following a person's route
 * DEPART that wrote `in-flight`) the stored record may be several edges
 * behind: `in-flight` reaches `docked` only through `redocking`, arrived
 * where the timetable has the ship, with no dock of its own. One record when
 * the edge is legal (or nothing is stored); empty when no path needs no
 * flight fields the target lacks (the route never asks for those). Pure.
 */
export function flightWritePath(from: FlightRecord | null, to: FlightRecord): FlightRecord[] {
  if (!from || isLegalFlightTransition(from.status, to.status)) return [to];
  const docked: FlightRecord = { status: 'docked', locationId: to.locationId };
  if (from.status === 'in-flight') {
    const redocking: FlightRecord = {
      status: 'redocking',
      locationId: to.locationId,
      ...(from.etaAt !== undefined ? { etaAt: from.etaAt } : {}),
    };
    if (to.status === 'docked') return [redocking, to];
    if (to.status === 'undocking') return [redocking, docked, to];
  }
  // 🕹️ Flown by hand: AUTO-DOCK's own way in, through 'redocking'.
  if (from.status === 'free-flight') {
    const redocking: FlightRecord = { status: 'redocking', locationId: to.locationId };
    if (to.status === 'docked') return [redocking, to];
    if (to.status === 'undocking') return [redocking, docked, to];
  }
  if (from.status === 'redocking' && to.status === 'undocking') return [docked, to];
  // docked or undocking → redocking would need an in-flight record first.
  return [];
}

/** Reasons a DEPART is refused. Surface these in the helm UI verbatim — the
 *  player deserves to know WHY, not just that a button is greyed. */
export type DepartRefusal =
  | { ok: true }
  | { ok: false; reason: 'not-flight-capable' }
  | { ok: false; reason: 'not-docked' }
  | { ok: false; reason: 'insufficient-fuel'; needed: number; have: number }
  | { ok: false; reason: 'chained-berth'; chainedDoors: readonly string[] }
  | { ok: false; reason: 'unknown-destination' }
  | { ok: false; reason: 'already-here' }
  | { ok: false; reason: 'other-planet' }
  | { ok: false; reason: 'no-transfer' }
  /** The ship's station is not on this client's list: nothing to plan from. */
  | { ok: false; reason: 'unlisted-location' }
  /** 🚏 A route's timetable flies the ship (shipRoute.routeRulesFlightNow):
   *  a hand DEPART would write a flight nobody follows. */
  | { ok: false; reason: 'route-running' }
  | { ok: false; reason: 'no-owner' };

/** Inputs the caller assembles from the live docs — kept as a plain struct so
 *  the check is pure and testable (no world/DOM/doc access here). */
export interface DepartContext {
  /** derived from furniture: tanks + engines + helms all ≥ 1 */
  flightCapable: boolean;
  currentStatus: FlightStatus;
  currentFuel: number;
  destinationId: string;
  /** Door ids whose pairing is a PERMANENT connector chain (not a transient
   *  berth). Plan §5.1: chained modules cannot fly by construction. */
  chainedDoors: readonly string[];
  /** True when the local player is authorized (owner-equivalent). */
  ownerAuthorized: boolean;
  /** Where the ship is now. When given, the destination must be ANOTHER
   *  station orbiting the same planet (ships fly between one planet's
   *  stations; interplanetary travel is not a v1 hop), or 🪨 the Silent Ring
   *  as reached from that planet. */
  locationId?: string;
  /** The planned hop (stationDirectory.planHop). When given, its fuel cost
   *  replaces the destination's flat one, and null means no transfer exists
   *  (a shared orbit, say). */
  hop?: { fuelCost: number } | null;
  /** 🚏 True while a route's timetable rules the flight (running, not
   *  paused): the helm's own route controls fly it then. Absent = false. */
  routeRunning?: boolean;
}

/** Predicate the DEPART button funnels through. Returns the refusal reason so
 *  the button can render "REFUEL FIRST" / "UNPAIR THE ADAPTER TO x" etc. */
export function canDepart(ctx: DepartContext): DepartRefusal {
  if (!ctx.ownerAuthorized) return { ok: false, reason: 'no-owner' };
  if (!ctx.flightCapable) return { ok: false, reason: 'not-flight-capable' };
  if (ctx.routeRunning === true) return { ok: false, reason: 'route-running' };
  if (ctx.currentStatus !== 'docked') return { ok: false, reason: 'not-docked' };
  // ⛏️ Where there is ore to dig is no station, but a ship can go there.
  if (!isKnownStation(ctx.destinationId) && !digSite(ctx.destinationId)) return { ok: false, reason: 'unknown-destination' };
  const dest = findStation(ctx.destinationId);
  if (ctx.locationId !== undefined) {
    if (ctx.locationId === dest.id) return { ok: false, reason: 'already-here' };
    // An unlisted station reads as home here (findStation's fallback), and
    // its hops can never be planned: say so, not "a shared orbit".
    const planet = locationPlanet(ctx.locationId);
    if (planet === null) return { ok: false, reason: 'unlisted-location' };
    if (planet !== dest.planetId) {
      return { ok: false, reason: 'other-planet' };
    }
  }
  if (ctx.chainedDoors.length > 0) {
    return { ok: false, reason: 'chained-berth', chainedDoors: ctx.chainedDoors };
  }
  if (ctx.hop === null) return { ok: false, reason: 'no-transfer' };
  const cost = ctx.hop ? ctx.hop.fuelCost : dest.fuelCost;
  if (ctx.currentFuel < cost) {
    return { ok: false, reason: 'insufficient-fuel', needed: cost, have: ctx.currentFuel };
  }
  return { ok: true };
}

/** Progress in [0, 1] for the in-flight interpolation. `now` is passed for
 *  determinism (tests). `etaAt` in the past ⇒ 1 (arrived); missing timestamps
 *  ⇒ 0 (no progress signal available). */
export function flightProgress(rec: FlightRecord, now: number): number {
  if (rec.status !== 'in-flight') return rec.status === 'redocking' ? 1 : 0;
  if (rec.departedAt === undefined || rec.etaAt === undefined) return 0;
  if (!(rec.etaAt > rec.departedAt)) return 0;
  const total = rec.etaAt - rec.departedAt;
  const done = now - rec.departedAt;
  if (done <= 0) return 0;
  if (done >= total) return 1;
  return done / total;
}

/** True iff the etaAt has passed (or a redocking record is in play). Plan §2,
 *  item 3: "etaAt passed ⇒ arrived regardless of status" — clock skew posture. */
export function flightArrived(rec: FlightRecord, now: number): boolean {
  if (rec.status === 'redocking') return true;
  if (rec.status !== 'in-flight') return false;
  return rec.etaAt !== undefined && now >= rec.etaAt;
}

/** Is the module this doc is the room of under way, by its own flight record?
 *  Not once its flight is over by the clock (flightArrived), whoever has yet to
 *  write so; and a room that keeps no flight is not going anywhere. */
export function underWayIn(doc: Y.Doc, now: number = Date.now()): boolean {
  const rec = flightIn(doc);
  return rec !== null && rec.status !== 'docked' && !flightArrived(rec, now);
}

/** The flight record in any module's doc, or null for one that keeps none. */
export function flightIn(doc: Y.Doc): FlightRecord | null {
  const raw = doc.getMap('ship').get('flight');
  return isFlightRecord(raw) ? sanitizeFlightRecord(raw) : null;
}

// ── Pairing / berth gate against flight state (pure — testable without a doc) ─
//
// PR #134 audit MAJOR: the DEPART-time flight gate on the outbound INITIATE
// path (docking.ts's REQUEST BERTHING handler) is not enough. A remote peer
// could send a pairing REQUEST while the module was still docked, and a helm
// commander could DEPART before the local user hit ACCEPT — the ACCEPT click
// would then complete the pairing on an already-in-flight module, latching a
// station door onto a target that has literally moved out from under it.
//
// The fix is a SHARED PREDICATE (this function) applied at the pairing-
// completion seam (`completePairing`'s accept branch), NOT just at the INITIATE
// UX gate. Every accept — outbound INITIATE, inbound ACCEPT, and any future
// pairing-completion caller — funnels through the same check.
//
// The predicate answers only the flight-state question; the caller is still
// responsible for owner-gating, construction rights, and the transient-berth
// contract. It is DELIBERATELY narrow so it can be reused unchanged as the
// slow-path `undocking` beat and any bounce-back / cast-off cinematic land in
// later slices without a state-room change.

/** Reasons a berthing / pairing completion is refused by the flight state.
 *  `reason: 'flight'` carries the offending status so the caller's alert can
 *  say "IN-FLIGHT" rather than "not docked" — the SH3 REDOCKING and future
 *  slow-path UNDOCKING beats deserve their own copy at the boundary. */
export type PairingRefusal =
  | { ok: true }
  | { ok: false; reason: 'flight'; status: FlightStatus };

/** True iff a new pairing may complete against the local module given its
 *  current flight record. A `docked` module always accepts; every other
 *  status refuses, so `undocking` / `in-flight` / `redocking` are all
 *  covered — a redocking ship's transient re-berthing is a shipped #67 D2
 *  flow, NOT a fresh accept/publish through completePairing. */
export function pairingAllowedByFlight(rec: FlightRecord): PairingRefusal {
  if (rec.status === 'docked') return { ok: true };
  return { ok: false, reason: 'flight', status: rec.status };
}

// ── Berth memory — where this ship docks at each station (#30 SH3) ───────────
//
// A ship flies away from a dock and should come back to it. At DEPART the helm
// records, per station, which of the ship's ports was docked and to which berth
// (room seed + far door geometry — exactly a DOCK tombstone's memory). On
// arrival the berth comes from the station directory when the station names a
// public one, else from this memory; the helm re-points the port at it and
// runs the ordinary DOCK (docking.ts redockPort), so the arrival dock obeys
// every shipped dock rule — far CAS, overlap guard, construction rights.
//
// Plain JSON under `ship.berths`, `{ [stationId]: BerthMemoryRecord }`,
// shape-guarded on read like every other ship value.

/** One remembered berth: which ship port docked where. The ship doc is
 *  shared with every passenger, so it names the berth ROOM, never its pass
 *  (stationAtlas's credential rule): arrival finds a pass this client holds
 *  for that room, or the berth is out of reach from here. */
export interface BerthMemoryRecord {
  /** The SHIP's door that wore the dock. */
  doorId: string;
  /** The berth room's id (not its pass). */
  roomId: string;
  farDoor?: string;
  farWall?: DoorWall;
  farLateral?: number;
}

const MAX_BERTH_STATIONS = 32;
const DOOR_WALLS: readonly string[] = ['x+', 'x-', 'y+', 'y-'];
/** Same bound the door and atlas records put on a lateral offset. */
const MAX_FAR_LATERAL = 32;
/** How many raw keys a read inspects before giving up: junk keys a peer
 *  wrote must not make every helm render walk an unbounded map. */
const MAX_BERTH_KEYS_SCANNED = MAX_BERTH_STATIONS * 4;

export function isBerthMemoryRecord(v: unknown): v is BerthMemoryRecord {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
  const r = v as Partial<BerthMemoryRecord>;
  if (!isBoundedString(r.doorId)) return false;
  // A room id is any non-empty string, as decodeBootstrapSeed, the station
  // records and the atlas take one: the station-id bound would refuse a real
  // berth, and with it DEPART (rememberBerthHere).
  if (typeof r.roomId !== 'string' || r.roomId.length === 0) return false;
  // A pass never rides here (see BerthMemoryRecord).
  if ((r as { address?: unknown }).address !== undefined) return false;
  // The door-key rule doorsDoc reads with: a farDoor it would strip would
  // turn DOCK into a one-sided pairing that skips the far-berth check.
  if (r.farDoor !== undefined && !(typeof r.farDoor === 'string' && isAcceptableDoorKey(r.farDoor))) return false;
  if (r.farWall !== undefined && !DOOR_WALLS.includes(r.farWall as string)) return false;
  if (r.farLateral !== undefined && !(typeof r.farLateral === 'number' && Number.isFinite(r.farLateral)
    && Math.abs(r.farLateral) <= MAX_FAR_LATERAL)) return false;
  return true;
}

function cleanBerth(r: BerthMemoryRecord): BerthMemoryRecord {
  const out: BerthMemoryRecord = { doorId: r.doorId, roomId: r.roomId };
  if (r.farDoor !== undefined) out.farDoor = r.farDoor;
  if (r.farWall !== undefined) out.farWall = r.farWall;
  if (r.farLateral !== undefined) out.farLateral = r.farLateral;
  return out;
}

/** Every remembered berth, junk entries dropped. */
export function readBerthMemory(): Record<string, BerthMemoryRecord> {
  // Null prototype: station ids are peer-written strings, and an id such as
  // 'constructor' must never read back an inherited value.
  const out: Record<string, BerthMemoryRecord> = Object.create(null);
  if (!docAlive()) return out;
  const raw = shipMap!.get('berths');
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return out;
  const map = raw as Record<string, unknown>;
  let n = 0;
  let scanned = 0;
  for (const stationId in map) {
    if (n >= MAX_BERTH_STATIONS || scanned >= MAX_BERTH_KEYS_SCANNED) break;
    scanned++;
    if (!Object.prototype.hasOwnProperty.call(map, stationId)) continue;
    const rec = map[stationId];
    if (!isBoundedString(stationId) || !isBerthMemoryRecord(rec)) continue;
    out[stationId] = cleanBerth(rec);
    n++;
  }
  return out;
}

/** The berth this ship remembers at `stationId`, if any. */
export function readStationBerth(stationId: string): BerthMemoryRecord | null {
  return readBerthMemory()[stationId] ?? null;
}

/** Remember (or, with null, forget) the berth at `stationId`. Owner-gated at
 *  the caller, like every ship write. A NEW station past MAX_BERTH_STATIONS is
 *  refused (a write the reader would truncate is a berth silently lost);
 *  updating or forgetting a remembered one always works. Returns whether the
 *  memory now holds what was asked. */
export function writeStationBerth(stationId: string, rec: BerthMemoryRecord | null): boolean {
  if (!docAlive() || !isBoundedString(stationId)) return false;
  if (rec !== null && !isBerthMemoryRecord(rec)) {
    console.warn('[ship] refused to write malformed berth memory', rec);
    return false;
  }
  const next = readBerthMemory();
  if (rec === null) {
    delete next[stationId];
  } else {
    if (!(stationId in next) && Object.keys(next).length >= MAX_BERTH_STATIONS) {
      console.warn(`[ship] berth memory is full (${MAX_BERTH_STATIONS} stations) — not remembering ${stationId}`);
      return false;
    }
    next[stationId] = cleanBerth(rec);
  }
  boundDoc!.transact(() => {
    shipMap!.set('berths', { ...next });
  });
  return true;
}

// ── Where the ship rests (station moves) ─────────────────────────────────────

/**
 * 🚚 Where this ship came to rest beside a station, for when it holds no live
 * dock (shipArrival.shipPlaceId). Only a live dock carries a ship along, so a
 * ship without one stays where its station was: `at`, an open-orbit place
 * (stationDirectory.adriftAt), as of `since` (writer clock), taken when the
 * ship arrived and whenever the docks holding it changed. `docks` names this
 * ship's doors that held a live dock then (or, just after an arrival, were
 * docking): once none of them does, the ship is where its station was at the
 * last of their UNDOCKs since, read off those doors directly
 * (shipArrival.restingPlace). Once that is recorded as `at`, `from` names the
 * station those docks let go of (shared by its portable id, like the flight
 * record's stations): the ship rests beside it while it is there, as beside
 * its own (the flight record's). Kept first-hand in this room
 * (completeArrival, shipArrival.keepRestPlace), so every install reads the
 * same place, whatever station moves it has heard of. A docked ship with none
 * follows its station. 🚏 `open`: where a ferry route's timetable left the
 * ship with no dock (shipArrival.restAtRouteEnd), on the route's untrimmed
 * copy of its end stop, in open orbit until a dock carries it: beside a
 * station there only while no trim moves that station off the place's own
 * orbit (shipArrival.shipPlaceId).
 */
export interface RestPlace {
  at: string;
  since: number;
  docks?: string[];
  from?: string;
  open?: true;
}

/** Most dock doors a rest record names: every door record a complete
 *  snapshot of the room holds (doorsDoc.readAllDoorsIfComplete), so none of
 *  the docks holding the ship is ever left out. */
export const MAX_REST_DOCKS = MAX_PAIRINGS;

export function isRestPlace(v: unknown): v is RestPlace {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
  const r = v as Partial<RestPlace>;
  if (!isBoundedString(r.at) || !adriftPlace(r.at) || !isFlightTime(r.since)) return false;
  if (r.from !== undefined && !isBoundedString(r.from)) return false;
  if (r.open !== undefined && r.open !== true) return false;
  if (r.docks === undefined) return true;
  return Array.isArray(r.docks) && r.docks.length <= MAX_REST_DOCKS
    && r.docks.every((d) => typeof d === 'string' && isAcceptableDoorKey(d));
}

/** Where the ship rests, or null when no rest is recorded. */
export function readRestPlace(): RestPlace | null {
  if (!docAlive()) return null;
  const raw = shipMap!.get('rest');
  if (!isRestPlace(raw)) return null;
  const out: RestPlace = { at: raw.at, since: raw.since };
  if (raw.docks && raw.docks.length > 0) out.docks = [...new Set(raw.docks)];
  // Station ids are per install: read another install's as ours.
  if (raw.from !== undefined) out.from = localStationId(raw.from);
  if (raw.open === true) out.open = true;
  return out;
}

/** 🚀 Does this room's own record say it is a ship's? A rest is only ever
 *  kept for one (a fitted module a station's dock has held, or one that has
 *  flown), and only a ship waits in open orbit by its flight record: an
 *  arrival whose station had gone leaves it there, with no rest. (A one-room
 *  station flown by hand has no rest, and its flight record names itself.)
 *  Asked without the station ids readRestPlace and readFlightRecord resolve,
 *  which are read off the station list, so the list may ask it too
 *  (planetSummary.isShipsStandIn). */
export function hasShipRecord(): boolean {
  return docAlive() && isShipIn(boundDoc!);
}

/** 🚀 hasShipRecord for ANY doc: is that room a ship's? */
export function isShipIn(doc: Y.Doc): boolean {
  if ((doc as { isDestroyed?: boolean }).isDestroyed) return false;
  const ship = doc.getMap('ship');
  if (isRestPlace(ship.get('rest'))) return true;
  const flight = ship.get('flight');
  return isFlightRecord(flight) && adriftPlace(flight.locationId) !== null;
}

/** Record where the ship rests (null forgets it). Returns whether the doc
 *  now holds what was asked. */
export function writeRestPlace(rest: RestPlace | null): boolean {
  if (!docAlive()) return false;
  if (rest !== null && !isRestPlace(rest)) {
    console.warn('[ship] refused to write malformed rest place', rest);
    return false;
  }
  const record = rest && {
    at: rest.at,
    since: rest.since,
    ...(rest.docks?.length ? { docks: [...rest.docks] } : {}),
    ...(rest.from !== undefined ? { from: rest.from } : {}),
    ...(rest.open === true ? { open: true as const } : {}),
  };
  // Station ids are per install: the shared record names the station it
  // rests beside by its welcome room, as the flight record does (keeping
  // this install's id when that would not pass the wire check).
  const shared = record?.from !== undefined ? { ...record, from: portableStationId(record.from) } : record;
  boundDoc!.transact(() => {
    if (record === null) shipMap!.delete('rest');
    else shipMap!.set('rest', isRestPlace(shared) ? shared : record);
  });
  return true;
}

// ── A DEPART under way (station moves) ───────────────────────────────────────

/**
 * 🚚 A DEPART under way on one helm: it has begun letting go of the ship's
 * docks and waits for every far room's answer (devices.ts DEPART). Shared,
 * so a helm in another tab or install waits for it too: a dock the first
 * lets go of reads as released at once (its tombstone), but a far station
 * whose move holds it puts it back, and that is too late once another helm
 * has flown. `by` names that DEPART (a token of its own), `at` when it took
 * the hold (writer clock). It lasts until that DEPART ends (releaseCastOff),
 * or CAST_OFF_HOLD_MS at most, should its helm go away mid-way.
 */
export interface CastOffHold {
  by: string;
  at: number;
}

/** How long a cast-off hold lasts at most: a far room's whole session
 *  (farDoorWrite's deadline, a minute), with room to spare. */
export const CAST_OFF_HOLD_MS = 90_000;

function isCastOffHold(v: unknown): v is CastOffHold {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
  const h = v as Partial<CastOffHold>;
  return isBoundedString(h.by) && typeof h.at === 'number' && Number.isFinite(h.at);
}

/** The cast-off hold in force at `now`, or null. One stamped further ahead
 *  than CAST_OFF_HOLD_MS is none: no peer's clock holds a ship longer. */
export function readCastOffHold(now: number = Date.now()): CastOffHold | null {
  return docAlive() ? castOffHoldIn(shipMap!, now) : null;
}

/** 🚏🤖 The cast-off hold in force at `now` in a ship map this client is
 *  not bound to (a ferry's, read through a background session:
 *  gateKeeper.ts), by readCastOffHold's rule. */
export function castOffHoldIn(ship: Y.Map<unknown>, now: number = Date.now()): CastOffHold | null {
  const raw = ship.get('castOff');
  if (!isCastOffHold(raw)) return null;
  return now < raw.at + CAST_OFF_HOLD_MS && raw.at <= now + CAST_OFF_HOLD_MS ? { by: raw.by, at: raw.at } : null;
}

/** Take the cast-off hold for the DEPART `by`, unless another DEPART holds
 *  it. Returns whether the doc now names `by`. Two helms taking it at the
 *  same moment both get true: the doc keeps one of the two, so each checks
 *  it still holds it (castOffHeldBy) once the other's write has had time to
 *  arrive. */
export function holdCastOff(by: string, now: number = Date.now()): boolean {
  if (!docAlive()) return false;
  const held = readCastOffHold(now);
  if (held && held.by !== by) return false;
  const hold: CastOffHold = { by, at: Math.floor(now) };
  if (!isCastOffHold(hold)) return false;
  boundDoc!.transact(() => {
    shipMap!.set('castOff', hold);
  });
  return true;
}

/** Does the DEPART `by` hold the cast-off at `now`? */
export function castOffHeldBy(by: string, now: number = Date.now()): boolean {
  return readCastOffHold(now)?.by === by;
}

/** How often a DEPART renews its hold while it casts off (renewCastOff). */
export const CAST_OFF_RENEW_MS = CAST_OFF_HOLD_MS / 3;

/** Keep the DEPART `by`'s hold in force while it still casts off: the dock
 *  releases it waits on can outlast CAST_OFF_HOLD_MS (a far room answers one
 *  request at a time, each under its own deadline), and a hold that ran out
 *  would let another helm read this one's undocks, which a far refusal may
 *  yet put back, as done. Only its own hold, still in force: one that ran
 *  out may be another's now, and another room's doc never holds it.
 *  Returns whether it renewed. */
export function renewCastOff(by: string, now: number = Date.now()): boolean {
  return castOffHeldBy(by, now) && holdCastOff(by, now);
}

/** End the DEPART `by`'s hold: only its own, so a hold another DEPART took
 *  since (this one's ran out), or another room's, is left alone. */
export function releaseCastOff(by: string): void {
  if (!docAlive()) return;
  const raw = shipMap!.get('castOff');
  if (!isCastOffHold(raw) || raw.by !== by) return;
  boundDoc!.transact(() => {
    shipMap!.delete('castOff');
  });
}

// ── An UNDOCK under way (station moves) ──────────────────────────────────────

/**
 * 🚚 An UNDOCK under way: it wrote this end's tombstone (docking.ts
 * undockPort) and waits for the far room's answer, which puts the dock back
 * when a station move the far room knows of holds it. Shared, so every
 * helm reads that dock as still holding a tow meanwhile
 * (shipArrival.dockedToStation): a tow cancelled for a release a refusal
 * then takes back would stay cancelled. Keyed by the door, it names the
 * release by its tombstone's stamp (`undockedAt`); `at` is when it was taken
 * or last renewed (writer clock). It lasts until that UNDOCK has its answer
 * (endUndockHold), or UNDOCK_HOLD_MS past its last renewal, should its helm
 * go away mid-way: then the release stands, as one whose far room cannot be
 * reached does.
 */
export interface UndockHold {
  undockedAt: number;
  at: number;
}

/** How long an UNDOCK's hold lasts past its last renewal: a far room's whole
 *  session (farDoorWrite's deadline, a minute), with room to spare. */
export const UNDOCK_HOLD_MS = 90_000;

/** How often an UNDOCK renews its hold while it waits (renewUndockHold): the
 *  far writer answers one request at a time, each under its own deadline. */
export const UNDOCK_RENEW_MS = UNDOCK_HOLD_MS / 3;

function undockKey(doorId: string): string {
  return `undock:${doorId}`;
}

function isUndockHold(v: unknown): v is UndockHold {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
  const h = v as Partial<UndockHold>;
  return typeof h.undockedAt === 'number' && Number.isFinite(h.undockedAt)
    && typeof h.at === 'number' && Number.isFinite(h.at);
}

/** Does the UNDOCK that released `doorId` at `undockedAt` still wait on its
 *  far room at `now`? One stamped further ahead than UNDOCK_HOLD_MS holds
 *  nothing: no peer's clock holds a release longer. */
export function undockHeld(doorId: string, undockedAt: number, now: number = Date.now()): boolean {
  if (!docAlive() || !isBoundedString(doorId)) return false;
  const raw = shipMap!.get(undockKey(doorId));
  return isUndockHold(raw) && raw.undockedAt === undockedAt
    && now < raw.at + UNDOCK_HOLD_MS && raw.at <= now + UNDOCK_HOLD_MS;
}

/** Take the hold for the UNDOCK that releases `doorId` at `undockedAt`, before
 *  its tombstone (so no peer sees the one without the other). Returns
 *  whether the doc now holds it. */
export function holdUndock(doorId: string, undockedAt: number, now: number = Date.now()): boolean {
  if (!docAlive() || !isBoundedString(doorId)) return false;
  const hold: UndockHold = { undockedAt, at: Math.floor(now) };
  if (!isUndockHold(hold)) return false;
  boundDoc!.transact(() => {
    shipMap!.set(undockKey(doorId), hold);
  });
  return true;
}

/** Keep that hold in force while its UNDOCK still waits: only one still in
 *  force (one that ran out let the release stand), and never in another
 *  room's doc, which holds no hold of that release. Returns whether it
 *  renewed. */
export function renewUndockHold(doorId: string, undockedAt: number, now: number = Date.now()): boolean {
  return undockHeld(doorId, undockedAt, now) && holdUndock(doorId, undockedAt, now);
}

/** End that hold once its UNDOCK has its answer (the dock put back, or the
 *  release stands): only its own, so a later UNDOCK's on the same door is
 *  left alone. */
export function endUndockHold(doorId: string, undockedAt: number): void {
  if (!docAlive() || !isBoundedString(doorId)) return;
  const raw = shipMap!.get(undockKey(doorId));
  if (!isUndockHold(raw) || raw.undockedAt !== undockedAt) return;
  boundDoc!.transact(() => {
    shipMap!.delete(undockKey(doorId));
  });
}
