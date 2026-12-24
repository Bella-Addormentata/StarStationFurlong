/**
 * 🥽 FLIGHT GOGGLES (owner ask, 2026-12-19): "basic 3D goggles, sort of a mix
 * of Virtual Boy and Apple glasses. Our first use case can be in the flight
 * deck. When you put them on you are transported to a red, linear 3rd person
 * outside view of the spaceship or station. From here you can see all the
 * control instrument read outs and fuel etc like a fighter pilot HUD."
 *
 * They rest on the helm console (furniture.ts buildHelmGoggles). At the helm,
 * 🥽 PUT ON GOGGLES (or G) puts them on: the screen becomes the visor, a red
 * line drawing on black of the craft from behind (goggleScene.ts) with the
 * planet below as a wire globe, the orbit flown, and the HUD over it
 * (goggleHud.ts). G or Esc (or the ✕) takes them off; so does stepping away
 * from the helm.
 *
 * - The craft is the station this helm flies, or the ship, as the holotable
 *   lays it out (stationPlan.ts), docked ships included; the module stood in
 *   is drawn brightest.
 * - Where it is comes from the far pass's own read (farOrbitView
 *   .readFarSource): the same place on the same clock as the planet view, a
 *   ship's transfer or free flight included.
 * - Drag looks around the craft, the wheel zooms, C (or a double click)
 *   recentres behind it. Flown by hand, the camera follows the nose, and the
 *   stick's keys still fly the ship (T takes the stick, as the helm's button
 *   would).
 * - The helm stays open under the visor; the goggles only add a view.
 *
 * Local only: nothing is written, and other players see the helm as before.
 */

import * as THREE from 'three';
import type { DeviceUI } from './devices';
import { isShipReady } from './devices';
import { readFarSource } from './farOrbitView';
import type { FarSource } from './farOrbitView';
import { propagate, readout, speedCap } from './freeFlight';
import { freeStationsAround, resolvedFreePose } from './freeFlightPilot';
import { stickKeysTaken } from './freeFlightStick';
import { FURNITURE, FURNITURE_DEFS } from './furniture';
import { roomCupolas, roomHalfExtents } from './floorPlanDoc';
import { readPhysicalDoors } from './doorsDoc';
import { helmFlightFigures } from './helmRoute';
import { ORBIT_TIME_SCALE, circularOrbit, toPlanetFrame, transferPointAt } from './orbits';
import type { FramePoint, OrbitPoint } from './orbits';
import { clampFuelToCapacity, readFuelLevel, shipDocBound } from './shipDoc';
import { resolveShipFlight } from './shipRoute';
import { capacityOf } from './propellants';
import { propellantGauges, shipTanks } from './shipTanks';
import { readAtlas } from './stationAtlas';
import { findStation, flightCapable, followsFlightRecord } from './stationDirectory';
import { digSite } from './digSites';
import { helmTrim, readHelmFiring, readOrbitTrim, readSharedTrim, steersStation } from './stationKeeping';
import { isMoveActive, stationPointWithMoveAt } from './stationMove';
import { stationPlan } from './stationPlan';
import { currentRoomId, currentStation, listStations, planetById } from './stations';
import type { StationRecord } from './stations';
import { isFormFieldTarget } from './typingFocus';
import { setGogglesWorn } from './goggleState';
import { helmLoadedPlan } from './helmPlanLink';
import { planTitle } from './flightPlan';
import {
  GOGGLE_RED_DIM,
  buildCraft,
  buildLimb,
  buildOrbitRing,
  buildPathAhead,
  buildPlanetGrid,
  buildStars,
  chasePose,
  craftExtent,
  disposeGroup,
  farFog,
  headingOf,
  limbCircle,
  planetPoseIn,
  toCraftFrame,
  velocityInCraftFrame,
} from './goggleScene';
import type { CraftLink, CraftModule } from './goggleScene';
import { drawHud, edgeCaret, inLenses, modeFor } from './goggleHud';
import type { GoggleHudData, GoggleMode, HudMarks, HudTarget } from './goggleHud';
import type { FlightTrack } from './crtFlightDisplays';

/** The visor draws the world at this share of the screen's pixels, scaled up
 *  without smoothing: a chunky, low-resolution red screen. The HUD stays
 *  sharp (the glasses half of the brief). */
const WORLD_PIXEL_SCALE = 0.5;
/** How often the craft, its place and the HUD's figures are read again. */
const SOURCE_EVERY_MS = 1000;
const FIGURES_EVERY_MS = 250;
/** Stations nearer than this are drawn in full beside the craft, km. */
const NEAR_STATION_KM = 25;
/** The far scene's camera range, km, and the near scene's, room units. The
 *  far scene starts well out (the near scene draws what is closer), which
 *  keeps the depth buffer fine enough to hide the globe's far side. */
const FAR_NEAR_KM = 40;
const FAR_FAR_KM = 2_500_000;
const STAR_RADIUS_KM = 1_000_000;
const NEAR_FAR_M = 60_000;
const FOV_DEG = 55;
/** Camera defaults: behind the craft and out on the side away from the
 *  planet, looking down past it to the globe's grid. */
const DEFAULT_YAW = 0.8;
const DEFAULT_PITCH = 0.42;
const Z_INDEX = 6000;

function countFunction(tag: string): number {
  return FURNITURE.filter((i) => FURNITURE_DEFS[i.kind]?.functions?.includes(tag)).length;
}

/** The phone up over the helm; one docked out of sight in a flight
 *  computer (dock-hidden) is not. */
function phoneOpen(): boolean {
  const phone = document.getElementById('spacephone-container');
  return phone?.classList.contains('active') === true && !phone.classList.contains('dock-hidden');
}

// ── The craft to draw ────────────────────────────────────────────────────────

interface CraftDrawing {
  modules: CraftModule[];
  links: CraftLink[];
  key: string;
}

/** The craft laid out from `root` (the far source's own root), the room
 *  stood in marked; a room the atlas does not know yet is drawn alone. */
export function craftFromAtlas(root: string, roomId: string): CraftDrawing {
  const plan = root ? stationPlan(readAtlas(), root, roomId) : null;
  const modules: CraftModule[] = [];
  const links: CraftLink[] = [];
  if (plan && plan.modules.length > 0) {
    const all = [...plan.modules, ...plan.ships];
    const byId = new Map(all.map((m) => [m.roomId, m]));
    for (const m of all) {
      modules.push({
        x: m.x, z: m.z, rotY: m.rotY, halfX: m.halfX, halfZ: m.halfZ,
        ...(m.cupola ? { cupola: m.cupola } : {}),
        here: m.here || (!roomId && m.roomId === root),
        ship: m.kind === 'ship',
      });
    }
    const seen = new Set<string>();
    for (const m of all) {
      for (const l of m.links) {
        const to = byId.get(l.toRoomId);
        if (!to || to === m) continue;
        const pair = JSON.stringify(m.roomId < to.roomId ? [m.roomId, to.roomId] : [to.roomId, m.roomId]);
        if (seen.has(pair)) continue;
        seen.add(pair);
        links.push({ ax: m.x, az: m.z, bx: to.x, bz: to.z });
      }
    }
  } else {
    const { halfX, halfZ } = roomHalfExtents();
    modules.push({ x: 0, z: 0, rotY: 0, halfX, halfZ, cupola: roomCupolas().map((c) => c.wall), here: true });
  }
  const r = (n: number) => Math.round(n * 100) / 100;
  const key = JSON.stringify([
    modules.map((m) => [r(m.x), r(m.z), r(m.rotY), r(m.halfX), r(m.halfZ), m.cupola ?? null, m.here ? 1 : 0, m.ship ? 1 : 0]),
    links.map((l) => [r(l.ax), r(l.az), r(l.bx), r(l.bz)]),
  ]);
  return { modules, links, key };
}

// ── What the HUD says ────────────────────────────────────────────────────────

/** The craft's mode (goggleHud.modeFor) with the flight record it read. */
function readMode(source: FarSource | null, now: number): { mode: GoggleMode; flight: ReturnType<typeof resolveShipFlight>['flight'] | null } {
  const rec = source?.mode === 'planet' && shipDocBound() ? resolveShipFlight(now).flight : null;
  const follows = !!rec && followsFlightRecord(rec.status, flightCapable(isShipReady()));
  const steers = source?.mode === 'planet' && steersStation(currentRoomId(), readPhysicalDoors());
  return { mode: modeFor(source, rec, follows, !!steers), flight: rec };
}

/** Where the craft is now, its velocity in its own frame, which way its nose
 *  points, its speed and its compass bearing. `mode` is the craft's mode as
 *  last read (the nose follows a pilot only while flown by hand). */
function craftMotion(source: FarSource | null, now: number, mode: GoggleMode | undefined): {
  here: OrbitPoint | null;
  velocity: FramePoint | null;
  heading: number;
  speed: number | null;
  bearing: number | null;
} {
  let here: OrbitPoint | null = null;
  let velocity: FramePoint | null = null;
  // Flown by hand: the pose now, read once a frame.
  const pose = source?.mode === 'planet' && source.viewerFrom === 'free' ? resolvedFreePose(now) : null;
  if (source?.mode === 'planet') {
    here = pose ? { radiusKm: pose.radiusKm, angle: pose.angle } : source.viewer(now);
    // Flown by hand, a pure forecast of that pose: the viewer read ahead
    // would move the shared coast cache past now, and the next read at
    // now would coast all the way again from the record.
    const ahead = pose
      ? propagate(pose, now + 250, freeStationsAround(pose.planetId, now))
      : source.viewer(now + 250);
    const a = toPlanetFrame(here);
    const b = toPlanetFrame(ahead);
    // km per 250 real ms → km per orbital second.
    const k = 1 / (0.25 * ORBIT_TIME_SCALE);
    velocity = velocityInCraftFrame(here, { x: (b.x - a.x) * k, y: 0, z: (b.z - a.z) * k });
  }
  const flownFree = !!pose && mode === 'free';
  // A station keeps its nose prograde (it is planet-locked); a ship flown
  // by hand points where its pilot turned it; a ship on a transfer along
  // its course.
  const heading = flownFree ? pose!.heading
    : mode === 'transfer' && velocity && Math.hypot(velocity.x, velocity.z) > 1e-6 ? headingOf(velocity)
    : 0;
  const speed = velocity ? Math.hypot(velocity.x, velocity.z) : null;
  const bearing = here ? (((here.angle + Math.PI / 2 - heading) * 180) / Math.PI % 360 + 360) % 360 : null;
  return { here, velocity, heading, speed, bearing };
}

/**
 * 🖥 The HUD's figures without the goggles (the flight computer's FLIGHT
 * CONTROLS shows them): what the craft is doing now, read as the visor reads
 * it, or null when it can't be told.
 */
export function readCockpitFigures(now = Date.now()): GoggleHudData | null {
  try {
    const source = readFarSource(now);
    const { mode } = readMode(source, now);
    const { here, speed, bearing } = craftMotion(source, now, mode);
    return readFigures(source, here, speed, bearing, now);
  } catch {
    return null;
  }
}

/**
 * 📡 Where the craft is round its planet and the stations and ships about
 * it, for the desk's TRAJECTORY and RADAR (crtFlightDisplays.ts): positions
 * in the craft's own frame (radial-out +x, prograde −z), km. Null when the
 * craft is not round a planet or can't be told.
 */
export function readCockpitTraffic(now = Date.now()): FlightTrack | null {
  return readCockpitFlight(now).track;
}

/**
 * 🖥 The figures and the traffic from one look at the sky (the desk's
 * monitors read both every quarter second). Without `contacts`, the track
 * has the craft's own place only (TRAJECTORY needs no more).
 */
export function readCockpitFlight(now = Date.now(), opts: { contacts?: boolean } = {}): { figures: GoggleHudData | null; track: FlightTrack | null } {
  let source: FarSource;
  let here: OrbitPoint | null;
  let figures: GoggleHudData | null = null;
  try {
    source = readFarSource(now);
    const { mode } = readMode(source, now);
    const motion = craftMotion(source, now, mode);
    here = motion.here;
    figures = readFigures(source, here, motion.speed, motion.bearing, now);
  } catch {
    return { figures, track: null };
  }
  let track: FlightTrack | null = null;
  try {
    track = trafficOf(source, here, now, opts.contacts !== false);
  } catch {
    track = null;
  }
  return { figures, track };
}

function trafficOf(source: FarSource, here: OrbitPoint | null, now: number, withContacts: boolean): FlightTrack | null {
  if (source?.mode !== 'planet') return null;
  const planet = planetById(source.planetId);
  if (!here || !planet) return null;
  const contacts: FlightTrack['contacts'] = [];
  const add = (name: string, kind: 'station' | 'ship', at: OrbitPoint) => {
    const local = toCraftFrame(here, toPlanetFrame(at));
    const km = Math.hypot(local.x, local.y, local.z);
    // The far source leaves out the craft itself (its station, its room),
    // so a contact however near is another one: only a bad figure is none.
    if (!Number.isFinite(km) || km < 0) return;
    contacts.push({ name, kind, x: local.x, z: local.z, km });
  };
  if (withContacts) {
    for (const st of source.stations) add(st.record.name, 'station', stationPointNow(st.record, now));
    for (const ship of source.ships) {
      const at = ship.plan ? transferPointAt(ship.plan, now) : ship.at?.(now);
      if (at) add(ship.name, 'ship', at);
    }
  }
  return { planet: planet.name, planetRadiusKm: planet.radiusKm, here: { radiusKm: here.radiusKm, angle: here.angle }, contacts };
}

/** Everything the HUD shows apart from the screen marks. */
function readFigures(source: FarSource | null, here: OrbitPoint | null, speedKms: number | null, noseBearing: number | null, now: number): GoggleHudData {
  const tanks = shipTanks();
  const capacity = capacityOf(tanks);
  const { mode, flight } = readMode(source, now);
  const planet = source?.mode === 'planet' ? planetById(source.planetId) : null;
  const data: GoggleHudData = {
    craft: source?.own.name || 'HERE',
    mode,
    planet: planet?.name ?? null,
    altitudeKm: planet && here ? here.radiusKm - planet.radiusKm : null,
    speedKms,
    headingDeg: noseBearing,
    // ⛏️ The Silent Ring is no orbit round the planet it is reached from, and
    // nor is the ground of a moon.
    periodS: planet && here && mode !== 'ring' && mode !== 'moon' ? circularOrbit(planet, here.radiusKm, 0).periodS : null,
    fuel: clampFuelToCapacity(readFuelLevel(capacity), capacity),
    capacity,
    tanks,
    propellants: propellantGauges(tanks),
    engines: countFunction('engine'),
  };
  if (mode === 'station') {
    const station = currentStation();
    const trim = helmTrim(station, readOrbitTrim(station), readSharedTrim(station));
    data.trim = trim ? { dRadiusKm: trim.dRadiusKm, dPhaseDeg: (trim.dPhase * 180) / Math.PI } : null;
    const firing = readHelmFiring(now, station);
    data.burn = firing ? firing.dir : null;
    const move = station?.move;
    if (move && isMoveActive(move, now) && now >= move.departAt) {
      const left = Math.max(0, Math.ceil((move.arriveAt - now) / 1000));
      data.note = move.mode === 'orbit' && move.orbit
        ? `ALT CHANGE → ${Math.round(move.orbit.toRadiusKm - planetById(move.toPlanetId).radiusKm).toLocaleString('en-US')} KM · ${left} S`
        : `MOVING TO ${planetById(move.toPlanetId).name} · ${left} S`;
    }
  }
  if (mode === 'free' && planet) {
    const pose = resolvedFreePose(now);
    if (pose) {
      const r = readout(pose, freeStationsAround(planet.id, now));
      data.free = {
        zone: r.zone,
        relSpeedKms: r.speedKms,
        capKms: speedCap(r.zone),
        nearest: r.nearest ? r.nearest.station.name : null,
        parked: r.parked,
        stick: stickKeysTaken(),
      };
      // Flown by hand the tape reads the pilot's own speed, as the helm's
      // REL does (parked is 0), not the orbit's ~7 km/s under it; the
      // flight-path marker still follows the craft's whole velocity.
      data.speedKms = r.speedKms;
    }
  }
  // 🧭 A flight plan loaded at the helm, while docked: DEPART flies it.
  const loaded = helmLoadedPlan();
  if (loaded && mode === 'docked') data.plan = { title: planTitle(loaded.plan), to: loaded.destName };
  if (mode === 'transfer' && flight) {
    const dest = flight.destinationId;
    const to = dest && digSite(dest) ? findStation(dest).name : listStations().find((s) => s.id === dest)?.name ?? dest ?? '—';
    data.flight = { to, ...helmFlightFigures(flight, now) };
  }
  if (mode === 'interplanetary' && source?.mode === 'sun') {
    const left = Math.max(0, Math.ceil((source.move.arriveAt - now) / 1000));
    data.note = `TO ${planetById(source.move.toPlanetId).name} · ${left} S`;
  }
  return data;
}

// ── The visor ────────────────────────────────────────────────────────────────

const STYLE_ID = 'ssf-goggles-style';

function ensureStyle(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    @keyframes ssf-goggles-world { 0% { opacity: 0; } 40% { opacity: 0; } 100% { opacity: 1; } }
    @keyframes ssf-goggles-boot { 0% { opacity: 0; letter-spacing: 14px; } 20% { opacity: 1; } 55% { opacity: 1; letter-spacing: 4px; } 100% { opacity: 0; letter-spacing: 4px; } }
    #ssf-goggles canvas.ssf-goggles-world, #ssf-goggles canvas.ssf-goggles-hud { animation: ssf-goggles-world 0.9s ease-out both; }
    #ssf-goggles .ssf-goggles-boot { animation: ssf-goggles-boot 1.1s ease-out both; }
  `;
  document.head.appendChild(style);
}

/** The visor's frame: black outside two joined lenses, with a nose bridge. */
const LENS_PATH =
  'M 36 300 C 36 118, 150 44, 330 44 L 670 44 C 850 44, 964 118, 964 300 ' +
  'C 964 474, 884 566, 720 566 C 612 566, 562 528, 532 494 Q 500 462, 468 494 ' +
  'C 438 528, 388 566, 280 566 C 116 566, 36 474, 36 300 Z';

class GoggleView {
  readonly root: HTMLDivElement;
  private readonly worldCanvas: HTMLCanvasElement;
  private readonly hudCanvas: HTMLCanvasElement;
  private readonly hud: CanvasRenderingContext2D | null;
  private renderer: THREE.WebGLRenderer | null = null;
  private readonly farScene = new THREE.Scene();
  private readonly nearScene = new THREE.Scene();
  private readonly farCam = new THREE.PerspectiveCamera(FOV_DEG, 1, FAR_NEAR_KM, FAR_FAR_KM);
  private readonly nearCam = new THREE.PerspectiveCamera(FOV_DEG, 1, 0.5, NEAR_FAR_M);
  private readonly planetFrame = new THREE.Group();
  private readonly starFrame = new THREE.Group();
  /** The planet's edge, posed each frame where the camera sees it. */
  private readonly limb = buildLimb();
  private planet: THREE.Group | null = null;
  private planetId = '';
  private ring: THREE.LineLoop | null = null;
  private ringRadius = 0;
  private craft: THREE.Group | null = null;
  private craftKey = '';
  private craftSize = { cx: 0, cz: 0, radius: 6 };
  private readonly nearStations = new Map<string, { group: THREE.Group; key: string }>();
  private source: FarSource | null = null;
  private sourceAt = -Infinity;
  private figures: GoggleHudData | null = null;
  private figuresAt = -Infinity;
  private yaw = DEFAULT_YAW;
  private pitch = DEFAULT_PITCH;
  private zoom = 1;
  private drag: { id: number; x: number; y: number } | null = null;
  private width = 0;
  private height = 0;
  private readonly returnFocus: Element | null;
  private readonly cleanups: Array<() => void> = [];

  constructor(private readonly onTakeOff: () => void) {
    ensureStyle();
    this.returnFocus = document.activeElement;
    const root = document.createElement('div');
    root.id = 'ssf-goggles';
    root.tabIndex = -1;
    root.setAttribute('role', 'application');
    root.setAttribute('aria-label', 'Flight goggles: red outside view of the craft with its instruments. G or Escape takes them off.');
    root.style.cssText = `position:fixed; inset:0; z-index:${Z_INDEX}; background:#000; overflow:hidden; cursor:grab; outline:none; touch-action:none; user-select:none;`;
    this.root = root;

    this.worldCanvas = document.createElement('canvas');
    this.worldCanvas.className = 'ssf-goggles-world';
    this.worldCanvas.style.cssText = 'position:absolute; inset:0; width:100%; height:100%; image-rendering:pixelated; image-rendering:crisp-edges;';
    root.appendChild(this.worldCanvas);

    this.hudCanvas = document.createElement('canvas');
    this.hudCanvas.className = 'ssf-goggles-hud';
    this.hudCanvas.style.cssText = 'position:absolute; inset:0; width:100%; height:100%; pointer-events:none;';
    root.appendChild(this.hudCanvas);
    this.hud = this.hudCanvas.getContext('2d');

    // The lenses: black outside, a faint red rim inside, and a sheen across
    // the glass.
    const svgNs = 'http://www.w3.org/2000/svg';
    const lens = document.createElementNS(svgNs, 'svg');
    lens.setAttribute('viewBox', '0 0 1000 600');
    lens.setAttribute('preserveAspectRatio', 'none');
    lens.style.cssText = 'position:absolute; inset:0; width:100%; height:100%; pointer-events:none;';
    lens.innerHTML = `
      <defs>
        <linearGradient id="ssf-goggles-sheen" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#ffffff" stop-opacity="0.07"/>
          <stop offset="0.35" stop-color="#ffffff" stop-opacity="0"/>
        </linearGradient>
        <filter id="ssf-goggles-blur"><feGaussianBlur stdDeviation="6"/></filter>
      </defs>
      <path d="${LENS_PATH}" fill="url(#ssf-goggles-sheen)"/>
      <path d="${LENS_PATH}" fill="none" stroke="#ff2a1c" stroke-opacity="0.35" stroke-width="10" filter="url(#ssf-goggles-blur)"/>
      <path d="M 0 0 H 1000 V 600 H 0 Z ${LENS_PATH}" fill="#000" fill-rule="evenodd"/>
      <path d="${LENS_PATH}" fill="none" stroke="#2a0402" stroke-width="3"/>`;
    root.appendChild(lens);

    const boot = document.createElement('div');
    boot.className = 'ssf-goggles-boot';
    boot.textContent = '◢◤ RED-SIGHT';
    boot.style.cssText = "position:absolute; left:0; right:0; top:44%; text-align:center; color:#ff2a1c; font:800 28px 'SF Mono','Monaco','Consolas',monospace; letter-spacing:4px; text-shadow:0 0 12px rgba(255,40,20,0.8); pointer-events:none;";
    root.appendChild(boot);

    const off = document.createElement('button');
    off.type = 'button';
    off.textContent = '✕ TAKE OFF [G]';
    off.setAttribute('aria-keyshortcuts', 'G Escape');
    off.style.cssText = "position:absolute; top:11%; right:9%; padding:6px 12px; border-radius:16px; border:1px solid rgba(255,42,28,0.6); background:rgba(40,0,0,0.6); color:#ff2a1c; font:700 11px 'SF Mono','Monaco','Consolas',monospace; letter-spacing:1px; cursor:pointer;";
    off.addEventListener('click', (e) => {
      e.stopPropagation();
      this.onTakeOff();
    });
    off.addEventListener('pointerdown', (e) => e.stopPropagation());
    root.appendChild(off);

    try {
      this.renderer = new THREE.WebGLRenderer({ canvas: this.worldCanvas, antialias: false, alpha: false, powerPreference: 'low-power' });
      this.renderer.autoClear = false;
      this.renderer.setClearColor(0x000000, 1);
    } catch {
      // No WebGL: the HUD alone still reads the instruments.
      this.renderer = null;
    }

    // Lines fade with distance, as a four-shade red screen shades depth.
    this.farScene.fog = new THREE.Fog(0x000000, 200, 5_000);
    this.nearScene.fog = new THREE.Fog(0x000000, 400, 20_000);
    // The orbit flown, ahead of the craft, until the far scene's ring takes
    // over past its near plane.
    this.nearScene.add(buildPathAhead(FAR_NEAR_KM * 1000 * 1.5));
    this.farScene.add(this.planetFrame);
    this.limb.visible = false;
    this.farScene.add(this.limb);
    this.starFrame.add(buildStars(900, STAR_RADIUS_KM));
    this.farScene.add(this.starFrame);

    this.wireInput();
  }

  mount(): void {
    document.body.appendChild(this.root);
    this.root.focus({ preventScroll: true });
    this.resize();
    const onResize = () => this.resize();
    window.addEventListener('resize', onResize);
    this.cleanups.push(() => window.removeEventListener('resize', onResize));
  }

  dispose(): void {
    for (const c of this.cleanups.splice(0)) c();
    this.root.remove();
    for (const g of [this.planet, this.ring, this.craft, this.limb, ...[...this.nearStations.values()].map((s) => s.group)]) {
      if (g) disposeGroup(g);
    }
    this.starFrame.traverse((o) => {
      const p = o as THREE.Points;
      p.geometry?.dispose();
      (p.material as THREE.Material | undefined)?.dispose?.();
    });
    this.nearStations.clear();
    if (this.renderer) {
      this.renderer.dispose();
      this.renderer.forceContextLoss();
      this.renderer = null;
    }
    const back = this.returnFocus as HTMLElement | null;
    if (back && back.isConnected && typeof back.focus === 'function') back.focus({ preventScroll: true });
  }

  private resize(): void {
    this.width = Math.max(1, window.innerWidth);
    this.height = Math.max(1, window.innerHeight);
    if (this.renderer) {
      this.renderer.setPixelRatio(WORLD_PIXEL_SCALE);
      this.renderer.setSize(this.width, this.height, false);
    }
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.hudCanvas.width = Math.round(this.width * dpr);
    this.hudCanvas.height = Math.round(this.height * dpr);
    this.hud?.setTransform(dpr, 0, 0, dpr, 0, 0);
    for (const cam of [this.farCam, this.nearCam]) {
      cam.aspect = this.width / this.height;
      cam.updateProjectionMatrix();
    }
  }

  recentre(): void {
    this.yaw = DEFAULT_YAW;
    this.pitch = DEFAULT_PITCH;
    this.zoom = 1;
  }

  private wireInput(): void {
    const root = this.root;
    // The room under the visor takes no clicks, hovers or wheel turns: a
    // click on the room would walk off the helm (main.ts onCanvasClick), as
    // the helm's own panel keeps its clicks too.
    for (const type of ['click', 'pointermove', 'pointerout', 'mousedown', 'mouseup', 'contextmenu'] as const) {
      root.addEventListener(type, (e) => e.stopPropagation());
    }
    root.addEventListener('pointerdown', (e) => {
      this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
      root.setPointerCapture?.(e.pointerId);
      root.style.cursor = 'grabbing';
      root.focus({ preventScroll: true });
    });
    root.addEventListener('pointermove', (e) => {
      if (!this.drag || this.drag.id !== e.pointerId) return;
      const dx = e.clientX - this.drag.x;
      const dy = e.clientY - this.drag.y;
      this.drag.x = e.clientX;
      this.drag.y = e.clientY;
      this.yaw -= dx * 0.006;
      this.pitch = Math.max(-1.2, Math.min(1.45, this.pitch + dy * 0.006));
    });
    const endDrag = (e: PointerEvent) => {
      if (this.drag?.id !== e.pointerId) return;
      this.drag = null;
      root.style.cursor = 'grab';
    };
    root.addEventListener('pointerup', endDrag);
    root.addEventListener('pointercancel', endDrag);
    root.addEventListener('dblclick', () => this.recentre());
    root.addEventListener('wheel', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.zoom = Math.max(0.25, Math.min(12, this.zoom * Math.exp(e.deltaY * 0.0012)));
    }, { passive: false });
    // Keys aimed at the visor go no further: the room, the phone and the helm
    // under it keep still. The stick's own keys are taken before this (its
    // capture listener on the window), so a pilot holding it still flies.
    root.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === 'g' || e.key === 'Escape') {
        e.preventDefault();
        // A held G that put them on must not take them off as it repeats.
        if (!e.repeat) this.onTakeOff();
      } else if (key === 'c') {
        e.preventDefault();
        this.recentre();
      } else if (key === 't' && !e.repeat) {
        // The helm's own TAKE THE STICK button, with all its checks.
        const take = document.getElementById('helm-free-stick') as HTMLButtonElement | null;
        if (take && !take.disabled && !stickKeysTaken()) take.click();
        root.focus({ preventScroll: true });
      } else if (e.key === 'Tab') {
        e.preventDefault();
      }
    });
    // Key-ups go on: a key held as the goggles went on must still be let go
    // of where it was pressed (the room's input, the stick's capture).
  }

  /** One frame: read what changed, place everything, draw. */
  frame(): void {
    const now = Date.now();
    if (now - this.sourceAt >= SOURCE_EVERY_MS) {
      this.sourceAt = now;
      try {
        this.source = readFarSource(now);
      } catch {
        this.source = null;
      }
      this.rebuildCraft();
    }
    const source = this.source;
    const { here, velocity, heading, speed, bearing } = craftMotion(source, now, this.figures?.mode);
    if (now - this.figuresAt >= FIGURES_EVERY_MS) {
      this.figuresAt = now;
      try {
        this.figures = readFigures(source, here, speed, bearing, now);
      } catch {
        this.figures = null;
      }
    }

    this.placeScene(source, here, heading, now);
    if (this.renderer) {
      this.renderer.clear();
      this.renderer.render(this.farScene, this.farCam);
      this.renderer.clearDepth();
      this.renderer.render(this.nearScene, this.nearCam);
    }
    if (this.hud && this.figures) {
      drawHud(this.hud, this.width, this.height, this.figures, this.marks(source, here, heading, velocity, now), now);
    }
  }

  private rebuildCraft(): void {
    const source = this.source;
    const drawing = craftFromAtlas(source?.ownRoot ?? currentRoomId(), currentRoomId());
    if (drawing.key !== this.craftKey) {
      if (this.craft) {
        this.nearScene.remove(this.craft);
        disposeGroup(this.craft);
      }
      this.craft = buildCraft(drawing.modules, drawing.links);
      this.craftSize = craftExtent(drawing.modules);
      this.nearScene.add(this.craft);
      this.craftKey = drawing.key;
    }
    const planetId = source?.mode === 'planet' ? source.planetId : '';
    if (planetId !== this.planetId) {
      if (this.planet) {
        this.planetFrame.remove(this.planet);
        disposeGroup(this.planet);
        this.planet = null;
      }
      if (planetId) {
        this.planet = buildPlanetGrid(planetById(planetId).radiusKm);
        this.planetFrame.add(this.planet);
      }
      this.planetId = planetId;
    }
  }

  private placeScene(source: FarSource | null, here: OrbitPoint | null, heading: number, now: number): void {
    // The craft at the origin, its nose along `heading`.
    if (this.craft) this.craft.rotation.y = -heading;
    const size = this.craftSize;
    // Turn the footprint's centre with the craft.
    const c = Math.cos(-heading), s = Math.sin(-heading);
    const centre = { x: size.cx * c + size.cz * s, z: -size.cx * s + size.cz * c };
    const distance = (size.radius * 2.4 + 18) * this.zoom;
    const cam = chasePose({ heading, yaw: this.yaw, pitch: this.pitch, distance, centre });
    this.nearCam.position.set(cam.position.x, cam.position.y, cam.position.z);
    this.nearCam.up.set(0, 1, 0);
    this.nearCam.lookAt(cam.target.x, cam.target.y, cam.target.z);
    this.nearCam.updateMatrixWorld();
    this.farCam.position.copy(this.nearCam.position).multiplyScalar(1 / 1000);
    this.farCam.quaternion.copy(this.nearCam.quaternion);
    this.farCam.updateMatrixWorld();

    if (here && source?.mode === 'planet') {
      const p = planetPoseIn(here);
      // The fog follows the orbit, so a high one still sees its planet.
      const fog = this.farScene.fog as THREE.Fog;
      const f = farFog(planetById(source.planetId).radiusKm, here.radiusKm);
      fog.near = f.near;
      fog.far = f.far;
      this.planetFrame.visible = true;
      this.planetFrame.position.set(p.x, 0, 0);
      this.planetFrame.rotation.y = p.rotY;
      const ringRadius = source.viewerRingRadiusKm ?? here.radiusKm;
      if (!this.ring || Math.abs(ringRadius - this.ringRadius) > 0.5) {
        if (this.ring) {
          this.planetFrame.remove(this.ring);
          disposeGroup(this.ring);
        }
        this.ring = buildOrbitRing(ringRadius);
        this.ringRadius = ringRadius;
        this.planetFrame.add(this.ring);
      }
      this.starFrame.rotation.y = p.rotY;
      this.placeLimb(planetById(source.planetId).radiusKm, here);
      this.placeNearStations(source, here, now);
    } else {
      this.planetFrame.visible = false;
      this.limb.visible = false;
      this.starFrame.rotation.y = 0;
      this.placeNearStations(null, null, now);
    }
    this.starFrame.position.copy(this.farCam.position);
  }

  /** The planet's edge where the far camera sees it: a bright outline that
   *  shows the globe's curve however close it is. */
  private placeLimb(planetRadiusKm: number, here: OrbitPoint): void {
    const centre = new THREE.Vector3(-here.radiusKm, 0, 0);
    const toEye = this.farCam.position.clone().sub(centre);
    const limb = limbCircle(planetRadiusKm, toEye.length());
    this.limb.visible = limb !== null;
    if (!limb) return;
    const n = toEye.normalize();
    this.limb.position.copy(centre).addScaledVector(n, limb.along);
    this.limb.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
    this.limb.scale.setScalar(limb.radius);
  }

  /** Stations close enough to see drawn in full beside the craft. */
  private placeNearStations(source: FarSource | null, here: OrbitPoint | null, now: number): void {
    const seen = new Set<string>();
    if (source?.mode === 'planet' && here) {
      for (const st of source.stations) {
        if (!st.shape) continue;
        const point = stationPointNow(st.record, now);
        const local = toCraftFrame(here, toPlanetFrame(point));
        const km = Math.hypot(local.x, local.z);
        if (km > NEAR_STATION_KM) continue;
        seen.add(st.record.id);
        const key = JSON.stringify(st.shape);
        let entry = this.nearStations.get(st.record.id);
        if (!entry || entry.key !== key) {
          if (entry) {
            this.nearScene.remove(entry.group);
            disposeGroup(entry.group);
          }
          const group = buildCraft(st.shape.modules.map((m) => ({ ...m, here: false })), st.shape.links);
          group.traverse((o) => {
            const line = o as THREE.LineSegments;
            if (line.isLineSegments) (line.material as THREE.LineBasicMaterial).color.setHex(GOGGLE_RED_DIM);
          });
          entry = { group, key };
          this.nearStations.set(st.record.id, entry);
          this.nearScene.add(group);
        }
        entry.group.position.set(local.x * 1000, 0, local.z * 1000);
        // A planet-locked station's yaw is its orbit angle; ours is here.angle.
        entry.group.rotation.y = point.angle - here.angle;
      }
    }
    for (const [id, entry] of this.nearStations) {
      if (seen.has(id)) continue;
      this.nearScene.remove(entry.group);
      disposeGroup(entry.group);
      this.nearStations.delete(id);
    }
  }

  /** This frame's screen marks: nose, flight path, planet, targets. */
  private marks(source: FarSource | null, here: OrbitPoint | null, heading: number, velocity: FramePoint | null, now: number): HudMarks {
    const w = this.width, h = this.height;
    const toScreen = (cam: THREE.Camera, p: THREE.Vector3): { x: number; y: number; front: boolean; inside: boolean } => {
      const v = p.clone().project(cam);
      const front = v.z < 1 && v.z > -1;
      const x = (v.x + 1) / 2 * w;
      const y = (1 - v.y) / 2 * h;
      // Inside the lenses: a rounded square, so nothing is marked in a
      // corner the visor's frame covers.
      return { x, y, front, inside: front && inLenses(v.x, v.y) };
    };
    const along = (dir: THREE.Vector3) => toScreen(this.nearCam, this.nearCam.position.clone().add(dir.clone().multiplyScalar(5000)));
    const noseDir = new THREE.Vector3(Math.sin(heading), 0, -Math.cos(heading));
    const nose = along(noseDir);
    let path: { x: number; y: number } | null = null;
    if (velocity && Math.hypot(velocity.x, velocity.z) > 1e-6) {
      const p = along(new THREE.Vector3(velocity.x, velocity.y, velocity.z).normalize());
      if (p.inside) path = p;
    }
    let planet: HudMarks['planet'] = null;
    let plan: HudMarks['plan'] = null;
    const targets: HudTarget[] = [];
    if (source?.mode === 'planet' && here) {
      const pc = new THREE.Vector3(-here.radiusKm, 0, 0);
      const p = toScreen(this.farCam, pc);
      if (p.inside) planet = { at: { x: p.x, y: p.y }, onScreen: true, angle: 0 };
      else {
        // Toward it on the screen, flipped when it is behind the camera.
        const ndc = pc.clone().project(this.farCam);
        const behind = !(ndc.z < 1);
        const angle = Math.atan2(-(ndc.y) * (behind ? -1 : 1), ndc.x * (behind ? -1 : 1));
        planet = { at: edgeCaret(w / 2, h / 2, w * 0.25, h * 0.27, angle), onScreen: false, angle };
      }
      const add = (name: string, kind: HudTarget['kind'], at: OrbitPoint, planned = false) => {
        const local = toCraftFrame(here, toPlanetFrame(at));
        const km = Math.hypot(local.x, local.y, local.z);
        if (!(km > 0.05)) return;
        // Close by, the near camera (metres) sees it; where its depth range
        // (NEAR_FAR_M) clips the point, the far one (from FAR_NEAR_KM out).
        const near = toScreen(this.nearCam, new THREE.Vector3(local.x * 1000, local.y * 1000, local.z * 1000));
        const far = new THREE.Vector3(local.x, local.y, local.z);
        const s = near.front ? near : toScreen(this.farCam, far);
        if (s.inside) {
          targets.push({ name, kind, distanceKm: km, x: s.x, y: s.y, ...(planned ? { planned: true } : {}) });
        } else if (planned) {
          // 🧭 The loaded plan's destination off screen: a caret toward it.
          const ndc = far.project(this.farCam);
          const behind = !(ndc.z < 1);
          const angle = Math.atan2(-(ndc.y) * (behind ? -1 : 1), ndc.x * (behind ? -1 : 1));
          plan = { at: edgeCaret(w / 2, h / 2, w * 0.22, h * 0.3, angle), angle, name, distanceKm: km };
        }
      };
      // 🧭 The plan the helm has loaded (helmPlanLink.ts): its destination
      // marked, first in the list.
      const planDest = this.figures?.plan ? helmLoadedPlan()?.destId ?? null : null;
      for (const st of source.stations) add(st.record.name, 'station', stationPointNow(st.record, now), st.record.id === planDest);
      targets.sort((a, b) => Number(!!b.planned) - Number(!!a.planned));
      for (const ship of source.ships) {
        const at = ship.plan ? transferPointAt(ship.plan, now) : ship.at?.(now);
        if (at) add(ship.name, 'ship', at);
      }
    }
    return { nose: nose.inside ? { x: nose.x, y: nose.y } : null, path, planet, targets: targets.slice(0, 12), plan };
  }
}

/** A listed station's place now, on its altitude change's course while it
 *  flies one (the far pass's rule). */
function stationPointNow(record: StationRecord, now: number): OrbitPoint {
  return stationPointWithMoveAt(record, now);
}

// ── Putting them on ──────────────────────────────────────────────────────────

let view: GoggleView | null = null;
/** The helm console the goggles are taken from (its item id), while one is open. */
let helmAt: string | null = null;

export function gogglesOn(): boolean {
  return view !== null;
}

/** Put the goggles on (nothing if they are on already). */
export function putOnGoggles(): void {
  if (view) return;
  view = new GoggleView(takeOffGoggles);
  view.mount();
  setGogglesWorn(true, helmAt);
}

/** Take them off (nothing if they are off). */
export function takeOffGoggles(): void {
  if (!view) return;
  const v = view;
  view = null;
  setGogglesWorn(false);
  v.dispose();
}

/** Draw the visor's next frame (the helm's per-frame update drives it). */
export function stepGoggles(): void {
  view?.frame();
}

/**
 * 🥽 A helm with the goggles beside it: the helm's own screen, plus a
 * 🥽 PUT ON GOGGLES button (and G) that puts them on. Taking the helm down
 * (Esc, walking off, a room change) takes the goggles off too. `helmId` is
 * the console's furniture item: only its pair leaves the desk.
 */
export function withFlightGoggles(inner: DeviceUI, helmId: string | null = null): DeviceUI {
  let button: HTMLButtonElement | null = null;
  const onKey = (e: KeyboardEvent): void => {
    if (view || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key.toLowerCase() !== 'g') return;
    if (isFormFieldTarget(e.target as HTMLElement | null) || phoneOpen()) return;
    e.preventDefault();
    putOnGoggles();
  };
  return {
    mount(host: HTMLElement): void {
      inner.mount(host);
      helmAt = helmId;
      button = document.createElement('button');
      button.type = 'button';
      button.id = 'helm-goggles-btn';
      button.textContent = '🥽 PUT ON GOGGLES [G]';
      button.setAttribute('aria-keyshortcuts', 'G');
      button.title = 'A red outside view of the craft with every instrument on a heads-up display';
      button.style.cssText = "position:absolute; top:14px; right:18px; pointer-events:auto; padding:7px 14px; border-radius:18px; border:1px solid #ff2a1c; background:rgba(30,0,0,0.92); color:#ff4a3c; font-family:'SF Mono','Monaco','Consolas',monospace; font-size:11px; font-weight:800; letter-spacing:1px; cursor:pointer; box-shadow:0 0 14px rgba(255,42,28,0.35), 0 6px 24px rgba(0,0,0,0.8);";
      button.addEventListener('click', (e) => {
        e.stopPropagation();
        putOnGoggles();
      });
      host.appendChild(button);
      window.addEventListener('keydown', onKey);
    },
    unmount(): void {
      window.removeEventListener('keydown', onKey);
      takeOffGoggles();
      if (helmAt === helmId) helmAt = null;
      button?.remove();
      button = null;
      inner.unmount();
    },
    update(dt: number): void {
      inner.update(dt);
      stepGoggles();
    },
  };
}
