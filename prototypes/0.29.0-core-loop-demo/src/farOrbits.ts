/**
 * 🔭 Far orbits — where the distant view outside the station puts things
 * (owner ask, 2026-09-27: keep the isometric station, and show the other
 * stations, ships and modules in orbit "in a non isometric fashion that
 * displays their orbit accurately in the distance").
 *
 * The exterior view draws the station itself isometrically, as always.
 * Behind it farOrbitView.ts renders a PERSPECTIVE backdrop: the planet, every
 * known station's orbit ring, the other stations and the ships flying between
 * them. This module is that backdrop's geometry — pure, no Three, no docs.
 *
 * What is accurate and what is not (defaults taken 2026-09-27, both open to
 * the owner): ANGLES are exact — every body sits at its true orbital angle on
 * the shared clock (orbits.ts), every ring is a true circle about the planet's
 * centre, every transfer follows its true ellipse, and the planet is drawn at
 * its true size. ALTITUDES are compressed: at true scale the next ring out is
 * ~1,700 km away and a station there is far below a pixel, so each altitude
 * is mapped through a log (`compressAltitudeKm`) that keeps every ring in
 * order and clear of the planet while fitting all sixteen slots into view.
 * Every station, this one included, is drawn as its atlas lays it out
 * (StationShape), all at one common scale (issue 218).
 *
 * The frame is orbits.ts's planet frame (+Y north, the equator in XZ, angles
 * from +X counter-clockwise seen from the north), with every radius
 * compressed. The viewer is planet-locked like a station: the far view is
 * seen from the viewer's own frame, planet off −X, travel toward −Z — the
 * same axes as the rooms, so the backdrop turns with the isometric camera.
 *
 * A station moving between planets (stationMove.ts) is in the SUN's frame
 * instead: `transitLayout` puts the sun off −X, both planets on their true
 * angles and the station's course between them.
 */

import { planTransfer, toPlanetFrame } from './orbits';
import type { FramePoint, OrbitPoint, TransferPlan } from './orbits';
import { transferPointAt } from './orbits';
import { AU_KM, planetSunPointAt } from './solarOrbits';
import { PLANETS, planetById } from './stations';
import type { PlanetRecord, StationMove, StationRecord } from './stations';
import { moveTransitPointAt } from './stationMove';

// ── Compression ──────────────────────────────────────────────────────────────

/** Altitude where the log compression bends, km. Below it altitudes stay
 *  nearly true; slot 0 (400 km) lands at ~277, slot 15 (~184,000 km) at
 *  ~2,450, so every slot fits in a view framed on a 6,371 km planet. */
export const ALTITUDE_KNEE_KM = 400;

/** Past this altitude nothing orbits (the top slot is under 190,000 km), and
 *  distances are true again: that is the way out to 🪨 the Silent Ring
 *  (silentRing.ts), and the planet shrinks behind a ship flying there. */
export const ALTITUDE_OPEN_KM = 200_000;

/** An altitude above the surface, compressed (monotonic, 0 → 0). */
export function compressAltitudeKm(altitudeKm: number): number {
  const altitude = Math.max(0, altitudeKm);
  return ALTITUDE_KNEE_KM * Math.log1p(Math.min(altitude, ALTITUDE_OPEN_KM) / ALTITUDE_KNEE_KM)
    + Math.max(0, altitude - ALTITUDE_OPEN_KM);
}

/** An orbit radius from the planet's centre, with its altitude compressed. */
export function compressRadiusKm(radiusKm: number, planet: Pick<PlanetRecord, 'radiusKm'>): number {
  return planet.radiusKm + compressAltitudeKm(radiusKm - planet.radiusKm);
}

/** An orbit point around a planet with its altitude compressed. */
export function compressPlanetPoint(p: OrbitPoint, planet: Pick<PlanetRecord, 'radiusKm'>): OrbitPoint {
  return { radiusKm: compressRadiusKm(p.radiusKm, planet), angle: p.angle };
}

/** Sun-centred distances: the same idea at solar scale. 1 AU lands at ~7,170
 *  units, so a planet sits about as far from the sun as the planet view's
 *  camera sits from its planet. */
export const SUN_SCALE_UNITS = 4000;
export const SUN_KNEE_KM = 0.2 * AU_KM;

export function compressSunPoint(p: OrbitPoint): OrbitPoint {
  return { radiusKm: SUN_SCALE_UNITS * Math.log1p(Math.max(0, p.radiusKm) / SUN_KNEE_KM), angle: p.angle };
}

// ── The viewer's frame ───────────────────────────────────────────────────────

/** How to place the whole (compressed) planet or sun frame so the viewer
 *  sits at the origin with its heading undone: the transform a Three group
 *  takes (`position`, then `rotation.y`). For a viewer at compressed radius
 *  r and angle θ it is position (−r, 0, 0), rotation.y −θ — the planet's
 *  centre off −X, exactly as orbits.inStationFrame puts it. */
export interface FrameTransform {
  position: FramePoint;
  rotationY: number;
}

export function viewerFrameTransform(viewer: OrbitPoint): FrameTransform {
  return { position: { x: -viewer.radiusKm, y: 0, z: 0 }, rotationY: -viewer.angle };
}

/** Apply a FrameTransform to a point, as Three would (rotate about +Y, then
 *  translate). Three's rotation.y by φ maps (x, z) → (x cosφ + z sinφ,
 *  −x sinφ + z cosφ). */
export function applyFrameTransform(t: FrameTransform, p: FramePoint): FramePoint {
  const c = Math.cos(t.rotationY);
  const s = Math.sin(t.rotationY);
  return {
    x: p.x * c + p.z * s + t.position.x,
    y: p.y + t.position.y,
    z: -p.x * s + p.z * c + t.position.z,
  };
}

// ── Planet view ──────────────────────────────────────────────────────────────

/** 🛰️ A station's shape as its atlas lays it out (stationPlan.ts), in the
 *  station's own frame (planet off −X, travel toward −Z), in room units:
 *  each module's footprint, and a line for each connection between two of
 *  them. Absent when the atlas does not know the station. */
export interface StationShape {
  modules: Array<{ x: number; z: number; rotY: number; halfX: number; halfZ: number; ship: boolean }>;
  links: Array<{ ax: number; az: number; bx: number; bz: number }>;
}

/** This station (or ship) itself, drawn at the viewer's place like any
 *  other: the planet view shows it at the same scale as its neighbours. */
export interface FarViewerBody {
  name: string;
  shape?: StationShape;
}

/** Id of the viewer's own body. */
export const VIEWER_BODY_ID = 'viewer';

export interface FarStationInput {
  id: string;
  name: string;
  /** Where it is now, true km (orbits.stationPointAt). */
  point: OrbitPoint;
  /** Its orbit radius, true km (the ring). */
  ringRadiusKm: number;
  /** Modules to draw, ≥ 1. */
  modules: number;
  shape?: StationShape;
}

export interface FarShipInput {
  id: string;
  name: string;
  /** A ship on a transfer: drawn on it, with its course. */
  plan?: TransferPlan;
  /** 🕹️ A ship flown by hand (freeFlight.ts): where it is at a time. No
   *  course is drawn; one with a plan uses the plan. */
  at?: (ms: number) => OrbitPoint;
}

export interface FarBody {
  id: string;
  kind: 'station' | 'ship' | 'planet' | 'sun';
  name: string;
  /** Compressed, in the planet (or sun) frame. */
  position: FramePoint;
  /** Prograde heading (the orbit angle) — impostors line up along it. */
  angle: number;
  modules: number;
  shape?: StationShape;
  /** The viewer's own station. */
  own?: boolean;
}

export interface FarRing {
  /** Compressed radius about the frame's centre. */
  radius: number;
  own: boolean;
}

export interface FarLayout {
  mode: 'planet' | 'sun';
  /** The planet at the centre (planet mode) — drawn at its true radius. */
  planet: PlanetRecord | null;
  transform: FrameTransform;
  rings: FarRing[];
  bodies: FarBody[];
  /** Transfer courses, compressed, in the frame. */
  paths: Array<{ id: string; points: FramePoint[] }>;
  /** Unit vector toward the sun in the VIEWER's frame (for lighting). */
  sunDirection: FramePoint;
}

/** Points along a course between two times (inclusive), `n` segments. */
export function sampleCourse(at: (ms: number) => FramePoint, fromMs: number, toMs: number, n = 64): FramePoint[] {
  const out: FramePoint[] = [];
  // Flight times come from peers: refuse a span that is empty or not finite,
  // and step by a bounded fraction so no sample time can overflow.
  const span = toMs - fromMs;
  if (!Number.isFinite(span) || !(span > 0)) return out;
  for (let i = 0; i <= n; i++) out.push(at(fromMs + span * (i / n)));
  return out;
}

function unit(p: FramePoint): FramePoint {
  const l = Math.hypot(p.x, p.y, p.z) || 1;
  return { x: p.x / l, y: p.y / l, z: p.z / l };
}

/** The sun's direction seen from a viewer at `viewer` around `planetId`, in
 *  the viewer's frame: the planet is ~1 AU off, so the sun sits opposite the
 *  planet's own position around it. */
export function sunDirectionAround(planetId: string, viewer: OrbitPoint, nowMs: number): FramePoint {
  const sunFromPlanet = planetSunPointAt(planetId, nowMs).angle + Math.PI;
  const d = toPlanetFrame({ radiusKm: 1, angle: sunFromPlanet });
  const rot = applyFrameTransform({ position: { x: 0, y: 0, z: 0 }, rotationY: -viewer.angle }, d);
  return unit(rot);
}

/**
 * The far view around a planet, from a viewer at `viewer` (true km: a
 * station's stationPointAt, or a ship's transferPointAt). Other stations sit
 * on their compressed rings, ships in flight on their compressed transfers.
 */
export function planetLayout(input: {
  planetId: string;
  nowMs: number;
  viewer: OrbitPoint;
  viewerRingRadiusKm?: number;
  stations: readonly FarStationInput[];
  ships: readonly FarShipInput[];
  /** Sample each ship's course (default true). The courses only change when
   *  a flight does, so a per-frame caller passes false and keeps its own. */
  withPaths?: boolean;
  /** Draw the viewer's own station at its place too. */
  viewerBody?: FarViewerBody;
}): FarLayout {
  const planet = planetById(input.planetId);
  const squash = (p: OrbitPoint) => toPlanetFrame(compressPlanetPoint(p, planet));
  const viewer = compressPlanetPoint(input.viewer, planet);

  const rings: FarRing[] = [];
  const ringKeys = new Set<number>();
  const addRing = (radiusKm: number, own: boolean) => {
    const radius = compressRadiusKm(radiusKm, planet);
    const key = Math.round(radius);
    if (ringKeys.has(key)) {
      if (own) for (const r of rings) if (Math.round(r.radius) === key) r.own = true;
      return;
    }
    ringKeys.add(key);
    rings.push({ radius, own });
  };
  if (input.viewerRingRadiusKm !== undefined) addRing(input.viewerRingRadiusKm, true);

  const bodies: FarBody[] = [];
  if (input.viewerBody) bodies.push(viewerBodyAt(input.viewerBody, toPlanetFrame(viewer), viewer.angle));
  for (const s of input.stations) {
    addRing(s.ringRadiusKm, false);
    bodies.push({
      id: s.id,
      kind: 'station',
      name: s.name,
      position: squash(s.point),
      angle: s.point.angle,
      modules: Math.max(1, Math.floor(s.modules)),
      ...(s.shape ? { shape: s.shape } : {}),
    });
  }

  const paths: FarLayout['paths'] = [];
  for (const ship of input.ships) {
    if (!ship.plan) {
      if (!ship.at) continue;
      const q = ship.at(input.nowMs);
      bodies.push({ id: ship.id, kind: 'ship', name: ship.name, position: squash(q), angle: q.angle, modules: 1 });
      continue;
    }
    const plan = ship.plan;
    const p = transferPointAt(plan, input.nowMs);
    if (p.leg !== 'transfer') continue;
    bodies.push({ id: ship.id, kind: 'ship', name: ship.name, position: squash(p), angle: p.angle, modules: 1 });
    if (input.withPaths === false) continue;
    paths.push({
      id: ship.id,
      points: sampleCourse((ms) => squash(transferPointAt(plan, ms)), plan.departAt, plan.arriveAt),
    });
  }

  return {
    mode: 'planet',
    planet,
    transform: viewerFrameTransform(viewer),
    rings,
    bodies,
    paths,
    sunDirection: sunDirectionAround(planet.id, input.viewer, input.nowMs),
  };
}

function viewerBodyAt(v: FarViewerBody, position: FramePoint, angle: number): FarBody {
  return {
    id: VIEWER_BODY_ID,
    kind: 'station',
    name: v.name,
    position,
    angle,
    modules: Math.max(1, v.shape?.modules.length ?? 1),
    ...(v.shape ? { shape: v.shape } : {}),
    own: true,
  };
}

// ── Sun view (a station between planets) ────────────────────────────────────

/**
 * The far view from a station on its way to another planet: the sun at the
 * centre (off the viewer's −X, the station sun-locked the way it was
 * planet-locked), every planet on its compressed orbit and true angle, and
 * the station's course from departure to capture. null outside the transit.
 */
export function transitLayout(
  move: StationMove, nowMs: number, withPaths = true, viewerBody?: FarViewerBody,
): FarLayout | null {
  // Moves come from peers: one whose ends normalize to the same planet (a
  // tug's course would be a chord between two places of that planet) has none.
  if (planetById(move.fromPlanetId).id === planetById(move.toPlanetId).id) return null;
  const here = moveTransitPointAt(move, nowMs);
  if (!here) return null;
  const squash = (p: OrbitPoint) => toPlanetFrame(compressSunPoint(p));
  const viewer = compressSunPoint(here);
  const rings: FarRing[] = [];
  const bodies: FarBody[] = [
    { id: 'sun', kind: 'sun', name: 'SUN', position: { x: 0, y: 0, z: 0 }, angle: 0, modules: 1 },
  ];
  for (const planet of PLANETS) {
    const p = planetSunPointAt(planet.id, nowMs);
    rings.push({ radius: compressSunPoint(p).radiusKm, own: false });
    bodies.push({ id: planet.id, kind: 'planet', name: planet.name, position: squash(p), angle: p.angle, modules: 1 });
  }
  if (viewerBody) bodies.push(viewerBodyAt(viewerBody, toPlanetFrame(viewer), viewer.angle));
  const course = !withPaths ? [] : sampleCourse((ms) => {
    const p = moveTransitPointAt(move, Math.min(Math.max(ms, move.departAt + 1), move.arriveAt - 1));
    return squash(p ?? here);
  }, move.departAt, move.arriveAt);
  return {
    mode: 'sun',
    planet: null,
    transform: viewerFrameTransform(viewer),
    rings,
    bodies,
    paths: course.length > 0 ? [{ id: 'course', points: course }] : [],
    sunDirection: { x: -1, y: 0, z: 0 },
  };
}

// ── Keeping the planet out of the way ───────────────────────────────────────

/**
 * 🛰️ The far camera's viewing direction, tipped up just enough that the
 * planet never hides the viewer (issue 218). The camera sits `distance`
 * back along `forward` from the viewer at the origin; when the line from it
 * to the viewer passes through the sphere at `centre` (the planet with its
 * air), the camera climbs, keeping its heading, until the line clears.
 * Straight down always clears a
 * viewer that is outside the sphere. A view already clear comes back as
 * the very object passed in.
 */
export function forwardClearOf(
  forward: FramePoint, centre: FramePoint, radius: number, distance: number,
): FramePoint {
  const blocked = (f: FramePoint) => segmentHitsSphere(
    { x: -f.x * distance, y: -f.y * distance, z: -f.z * distance }, centre, radius,
  );
  const f = unit(forward);
  if (!blocked(f)) return forward;
  const flat = Math.hypot(f.x, f.z);
  const hx = flat > 1e-9 ? f.x / flat : 1;
  const hz = flat > 1e-9 ? f.z / flat : 0;
  const from = Math.asin(Math.min(1, Math.max(-1, -f.y)));
  const STEP = Math.PI / 720; // a quarter degree
  for (let e = Math.max(from, 0); e < Math.PI / 2; e += STEP) {
    const tipped = { x: hx * Math.cos(e), y: -Math.sin(e), z: hz * Math.cos(e) };
    if (!blocked(tipped)) return tipped;
  }
  return { x: 0, y: -1, z: 0 };
}

/** The sphere the camera keeps its line to the viewer clear of: the
 *  planet's air (1.025 of its radius) and a little more, but always short
 *  of the viewer itself (`viewerDistanceKm` from the planet's centre): a
 *  viewer on a low orbit sits inside that margin once its altitude is
 *  compressed, and a sphere around it would leave no tilt that clears. */
export function clearanceRadiusKm(planetRadiusKm: number, viewerDistanceKm: number): number {
  return Math.min(planetRadiusKm * 1.04, planetRadiusKm + 0.9 * Math.max(0, viewerDistanceKm - planetRadiusKm));
}

/** Does the segment from `from` to the origin pass through the sphere? */
function segmentHitsSphere(from: FramePoint, centre: FramePoint, radius: number): boolean {
  // Closest point of the segment P(t) = from·(1 − t), t ∈ [0, 1], to the centre.
  const len2 = from.x * from.x + from.y * from.y + from.z * from.z;
  if (len2 === 0) return Math.hypot(centre.x, centre.y, centre.z) < radius;
  const dot = (centre.x - from.x) * -from.x + (centre.y - from.y) * -from.y + (centre.z - from.z) * -from.z;
  const t = Math.min(1, Math.max(0, dot / len2));
  const px = from.x * (1 - t), py = from.y * (1 - t), pz = from.z * (1 - t);
  return Math.hypot(px - centre.x, py - centre.y, pz - centre.z) < radius;
}

// ── Courses already drawn ────────────────────────────────────────────────────

/** Transfers drawn so far, by flight, each with when it was last seen (the
 *  view drops one not seen for a while), and whether it was drawn on a ferry
 *  leg's copies of its stops. */
export type FrozenCourses = Map<string, { plan: TransferPlan; seenAt: number; copied: boolean }>;

/** A flight's end, as planTransfer places it. */
type CourseEnd = Pick<StationRecord, 'id' | 'planetId' | 'orbitSlot'>;

/**
 * A flight's transfer rebuilt from its record: the Hohmann ellipse between
 * the two ends' orbits, pinned to the record's own times. `flight` names it
 * by what stays fixed while it flies (who flies, and for another ship the
 * welcome rooms its summary gives as the ends; never an end id read through
 * this install's aliases). Its orbits are fixed once it is seen:
 * planTransfer reads the ends through today's trims, and a station-keeping
 * burn after launch must not move a transfer already flown. The ends are
 * placed only the first time, so a flight already drawn keeps its course
 * once an end can no longer be placed at all (a learned station dropped
 * after a move, say). 🚚 A ferry leg's `copies` (the route's copies of its
 * two stops: planetSummary's routeLegEnds and summaryLegEnds) are its ends
 * when known. A course the station list placed before they were known (a
 * summary relayed by an older client) gives way to theirs once they are, and
 * theirs stays though a later summary comes without them again. `seenAt`
 * stamps the course seen. Null when it cannot be placed.
 */
export function frozenCourse(
  courses: FrozenCourses,
  flight: readonly string[],
  departedAt: number,
  etaAt: number,
  copies: readonly [CourseEnd, CourseEnd] | null,
  ends: () => readonly [CourseEnd | undefined, CourseEnd | undefined],
  seenAt: number,
): TransferPlan | null {
  if (!(etaAt > departedAt)) return null;
  // JSON, not a joined string: ids come from peers and may hold any delimiter.
  const key = JSON.stringify([...flight, departedAt, etaAt]);
  const known = courses.get(key);
  if (known) known.seenAt = seenAt;
  if (known && (known.copied || !copies)) return known.plan;
  const [from, to] = copies ?? ends();
  const planned = from && to ? planTransfer(from, to, departedAt - 1) : null;
  if (!planned) return known?.plan ?? null;
  const plan = { ...planned, departAt: departedAt, arriveAt: etaAt };
  courses.set(key, { plan, seenAt, copied: copies !== null });
  return plan;
}
