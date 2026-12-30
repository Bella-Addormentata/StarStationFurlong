/**
 * 🗺 MAPS on the computer desk's big screen: the two maps of crtMaps.ts in
 * a window of their own, with tabs, quarter turns, zoom, a list of what is
 * on the map and a panel about the thing picked.
 *
 * The map is painted at half the screen's resolution and blown up two to a
 * pixel, so it has the same big pixels as the terminal's font. The mouse
 * drags it about, the wheel zooms, a click picks; every button (tabs, turns,
 * zoom, the list) also answers the terminal's arrow keys.
 *
 * Where the view was left is kept while the game runs, so going back to
 * MAPS finds it as it was.
 */

import { AMBER } from './crtDeskScreen';
import {
  GALAXY_FIT,
  MAP_ZOOMS,
  SOLAR_EXTENT,
  SOL_IN_GALAXY,
  fitZoom,
  hitSpot,
  paintKnownSpace,
  paintSolarMap,
  solarMapSpots,
  type MapHit,
  type MapKind,
  type MapRect,
  type MapSpot,
  type MapSurface,
  type MapView,
} from './crtMaps';
import { solarPlotBodies, type MapBody } from './map';
import { holotableStation, shipFuelCapacity } from './devices';
import { refreshCrtCursor } from './crtCursor';
import { tripLines, tripQuote, type TripEnd, type TripQuote } from './crtMapsFuel';
import { SITES, outpostWords } from './digSites';
import { newPlanId, savePlan, sharePlan, type FlightPlan, type FlightPlanEnd } from './flightPlan';
import { getPlayerName } from './identity';
import { portableStationId } from './stationDirectory';
import { readFuelLevel } from './shipDoc';
import { atlasComponent, readAtlas } from './stationAtlas';
import { listStations, type StationRecord } from './stations';

type Tab = 'solar' | 'galaxy';

interface TabView {
  rot: number;
  step: number;
  /** Map units the view is dragged off whatever it centres on. */
  panX: number;
  panZ: number;
  selected: string;
  /** Where trips are priced from (a station or planet id); null for the
   *  player's own station. Solar map only. */
  tripFrom?: string | null;
}

/** Kept between visits to the app. */
const kept: { tab: Tab; solar: TabView; galaxy: TabView } = {
  tab: 'solar',
  solar: { rot: 0, step: 0, panX: 0, panZ: 0, selected: '', tripFrom: null },
  galaxy: { rot: 0, step: 0, panX: 0, panZ: 0, selected: 'sol-prime' },
};

const KIND_NAMES: Record<MapKind, string> = {
  star: 'STAR',
  planet: 'PLANET',
  station: 'STATION',
  lagrange: 'LAGRANGE POCKET',
  belt: 'ASTEROID BELT',
};

/** The galaxy's two clickable things. */
const KNOWN_SPACE = [
  {
    id: 'sol-prime',
    name: 'SOL PRIME',
    kind: 'CHARTED SYSTEM',
    text: 'The one system anyone has charted: a G2V star, two planets, two Lagrange pockets and a belt. The Furlong Sector, out in the Orion-Cygnus arm.',
  },
  {
    id: 'galactic-core',
    name: 'GALACTIC CORE',
    kind: 'UNCHARTED',
    text: 'Seen from here only as a glow. Nobody has charted the way in.',
  },
] as const;

/** How often the map is repainted while it is up (the stations move). */
const REPAINT_MS = 250;
/** How long the list of bodies is reused before it is read again. */
const BODIES_MS = 3000;

export interface CrtMapsApp {
  unmount(): void;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

function button(cls: string, text: string, title: string, onClick: () => void): HTMLButtonElement {
  const b = el('button', cls, text);
  b.type = 'button';
  b.title = title;
  b.addEventListener('click', onClick);
  return b;
}

/** The styles, added once next to the terminal's. */
const STYLE_ID = 'crt-maps-styles';
const MAPS_CSS = `
.crtd-content.maps { padding: 0; overflow: hidden; }
.crtm { display: flex; flex-direction: column; height: 100%; }
.crtm-bar { display: flex; align-items: center; gap: 8px; padding: 8px 10px; flex: none; border-bottom: 2px solid ${AMBER.dim}; }
.crtm-bar .gap { flex: 1; }
.crtm-tab, .crtm-tool, .crtm-item, .crtm-go { font: inherit; color: ${AMBER.hot}; background: transparent; cursor: pointer;
  text-shadow: inherit; border: 2px solid ${AMBER.dim}; }
.crtm-tab { font-size: 20px; padding: 4px 10px; }
.crtm-tab.on { background: ${AMBER.hot}; color: ${AMBER.black}; border-color: ${AMBER.hot}; text-shadow: none; }
.crtm-tool { font-size: 20px; width: 34px; height: 32px; padding: 0; }
.crtm-tab:hover, .crtm-tab:focus-visible, .crtm-tool:hover, .crtm-tool:focus-visible,
.crtm-item:hover, .crtm-item:focus-visible, .crtm-go:hover, .crtm-go:focus-visible { border-color: ${AMBER.hot}; outline: none; }
.crtm-tool:disabled { color: ${AMBER.dim}; border-color: ${AMBER.deep}; cursor: default; }
.crtm-body { flex: 1; min-height: 0; display: flex; }
.crtm-view { position: relative; flex: 1; min-width: 0; overflow: hidden; cursor: grab; touch-action: none; }
.crtm-view.dragging { cursor: grabbing; }
.crtm-view canvas { position: absolute; left: 0; top: 0; image-rendering: pixelated; }
.crtm-side { width: clamp(200px, 36%, 340px); flex: none; display: flex; flex-direction: column; gap: 8px; padding: 10px 12px;
  border-left: 2px solid ${AMBER.dim}; overflow-y: auto; scrollbar-width: thin; scrollbar-color: ${AMBER.dim} transparent; }
.crtm-name { font-size: 20px; color: ${AMBER.white}; }
.crtm-kind { font-size: 20px; color: ${AMBER.mid}; }
.crtm-text { font-size: 20px; line-height: 1.2; color: ${AMBER.hot}; }
.crtm-here { font-size: 20px; color: ${AMBER.white}; }
.crtm-list { display: flex; flex-direction: column; gap: 4px; margin-top: 6px; padding-top: 8px; border-top: 2px solid ${AMBER.deep}; }
.crtm-list-head { font-size: 20px; color: ${AMBER.mid}; }
.crtm-item { font-size: 20px; text-align: left; padding: 3px 6px; border-color: transparent; }
.crtm-item.sub { padding-left: 18px; }
.crtm-item.on { background: ${AMBER.hot}; color: ${AMBER.black}; text-shadow: none; }
.crtm-go { font-size: 20px; padding: 4px 8px; align-self: flex-start; }
.crtm-go[hidden], .crtm-fuel [hidden] { display: none; }
.crtm-fuel { display: flex; flex-direction: column; gap: 6px; margin-top: 6px; padding-top: 8px; border-top: 2px solid ${AMBER.deep}; }
.crtm-fuel-lines { display: flex; flex-direction: column; gap: 4px; }
.crtm-plan-row { display: flex; flex-wrap: wrap; gap: 6px; }
.crtm-plan-row[hidden] { display: none; }
.crtm-hint { flex: none; font-size: 20px; color: ${AMBER.dim}; padding: 4px 10px; border-top: 2px solid ${AMBER.deep}; }
`;

function ensureStyles(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = MAPS_CSS;
  document.head.appendChild(style);
}

/** The player's station, as the holotable marks it (a ship under way, or a
 *  room no listed station holds yet, is at none). */
function hereId(): string | null {
  try {
    return holotableStation()?.id ?? null;
  } catch {
    return null;
  }
}

/** The holotable's bodies (and the stations they were made from), read
 *  again at most every BODIES_MS. */
let bodiesCache: { at: number; stations: StationRecord[]; bodies: MapBody[] } | null = null;
function bodies(now: number): MapBody[] {
  if (!bodiesCache || now - bodiesCache.at > BODIES_MS) {
    const stations = listStations();
    bodiesCache = { at: now, stations, bodies: solarPlotBodies(stations) };
  }
  return bodiesCache.bodies;
}

/** The modules a station is built of, as the atlas knows it (0 unknown). */
function modulesOf(station: StationRecord): number {
  try {
    return station.welcomeRoomId ? atlasComponent(readAtlas(), station.welcomeRoomId).size : 0;
  } catch {
    return 0;
  }
}

/** A trip being priced: from where, to what is picked, and what it costs. */
interface Trip {
  fromId: string;
  fromName: string;
  toId: string;
  lines: string[];
  tag: string | null;
  /** A ship hop's fuel, for the tanks line. */
  hopFuel: number | null;
  /** The course as a flight plan would keep it (no id or maker yet); null
   *  when there is no trip to keep. */
  course: Omit<FlightPlan, 'id' | 'made' | 'by'> | null;
}

/** A spot as a plan's end: a station by its portable id. */
function planEnd(sp: MapSpot): FlightPlanEnd | null {
  if (sp.kind === 'planet') return { kind: 'planet', id: sp.id, name: sp.name, planetId: sp.id };
  if (sp.kind !== 'station') return null;
  const record = bodiesCache?.stations.find((st) => st.id === sp.id);
  const planetId = sp.parentId ?? record?.planetId;
  if (!planetId) return null;
  let id = sp.id;
  try { id = portableStationId(sp.id); } catch { /* this install's own id */ }
  return { kind: 'station', id, name: sp.name, planetId };
}

/** The course a quote prices, as a plan keeps it. */
function courseOf(from: MapSpot, to: MapSpot, q: TripQuote): Trip['course'] {
  const a = planEnd(from);
  const b = planEnd(to);
  if (!a || !b) return null;
  if (q.kind === 'hop') return { v: 1, from: a, to: b, mode: 'hop', fuel: q.fuel, dvKmS: q.deltaVKmS, flightMs: q.arriveAt - q.departAt };
  if (q.kind === 'move') {
    const leg = q.thrusters ?? q.tug;
    if (!leg) return null;
    return { v: 1, from: a, to: b, mode: 'move', fuel: leg.fuel, dvKmS: leg.deltaVKmS, flightMs: leg.arriveAt - leg.departAt };
  }
  return null;
}

/** Where trips start: the place set with START TRIPS HERE while it is on the
 *  map, else the player's own station. */
function tripStart(spots: readonly MapSpot[]): MapSpot | null {
  const set = kept.solar.tripFrom ? spots.find((s) => s.id === kept.solar.tripFrom) : undefined;
  if (set) return set;
  return spots.find((s) => s.here && s.kind === 'station') ?? null;
}

function tripEnd(sp: MapSpot): TripEnd {
  const { id, name } = sp;
  if (sp.kind === 'station') {
    const record = bodiesCache?.stations.find((st) => st.id === id);
    const parked = record && outpostWords(record);
    if (parked) return { kind: 'other', id, name, why: `${name} IS PARKED ${parked.toUpperCase()}. PICK THAT AT A SHIP'S HELM.` };
    if (record) return { kind: 'station', id, name, record };
  }
  if (sp.kind === 'planet') return { kind: 'planet', id, name };
  if (id === 'belt-ring') return { kind: 'other', id, name, why: `SHIPS FLY THERE TO DIG FOR ORE, FOR ${SITES.ring.fuel} FUEL EACH WAY. PICK IT AT A SHIP'S HELM.` };
  return { kind: 'other', id, name };
}

/** The trip to the picked spot, priced at most once a second (the quote
 *  only changes as windows come round). */
let tripCache: { key: string; at: number; trip: Trip | null } | null = null;
function currentTrip(spots: readonly MapSpot[], now: number): Trip | null {
  const from = tripStart(spots);
  const to = spots.find((s) => s.id === kept.solar.selected);
  const key = `${from?.id ?? ''}|${to?.id ?? ''}`;
  if (tripCache && tripCache.key === key && now - tripCache.at < 1000) return tripCache.trip;
  let trip: Trip | null = null;
  if (from && to) {
    try {
      const q = tripQuote(tripEnd(from), tripEnd(to), { stations: bodiesCache?.stations ?? [], now, modulesOf });
      const { lines, tag } = tripLines(q, now);
      trip = { fromId: from.id, fromName: from.name, toId: to.id, lines, tag, hopFuel: q.kind === 'hop' ? q.fuel : null, course: courseOf(from, to, q) };
    } catch {
      trip = null;
    }
  }
  tripCache = { key, at: now, trip };
  return trip;
}

/**
 * The little tube in the room shows the map the terminal is on too (the
 * solar system or known space), without names, fitted to the window it gets.
 */
export function paintMapsOnTube(ctx: MapSurface, rect: MapRect): void {
  if (kept.tab === 'galaxy') {
    paintKnownSpace(ctx, rect, { rot: kept.galaxy.rot, zoom: fitZoom(rect.w, rect.h, GALAXY_FIT), fx: 0, fz: 0 }, { noLabels: true });
    return;
  }
  const now = Date.now();
  const spots = solarMapSpots(bodies(now), now, hereId());
  const trip = currentTrip(spots, now);
  paintSolarMap(ctx, rect, spots, { rot: kept.solar.rot, zoom: fitZoom(rect.w, rect.h, SOLAR_EXTENT), fx: 0, fz: 0 }, {
    noLabels: true,
    route: trip?.tag ? { fromId: trip.fromId, toId: trip.toId } : null,
  });
}

/** Where in an element's own box (CSS px from its top left, before any
 *  transform) a page point falls; null to read it off the bounding box. */
export type LocalPoint = (el: HTMLElement, e: { clientX: number; clientY: number }) => { x: number; y: number } | null;

/** Put MAPS up in `host` (the terminal's window). `localPoint`: the desk
 *  terminal drawn on the monitor's glass at a slant (crtGlass.ts), where the
 *  canvas's bounding box on the page is not the canvas. */
export function mountCrtMaps(host: HTMLElement, opts: { localPoint?: LocalPoint } = {}): CrtMapsApp {
  ensureStyles();
  host.classList.add('maps');
  const root = el('div', 'crtm');

  // ── The bar: tabs, turns, zoom ──
  const bar = el('div', 'crtm-bar');
  const tabs: Record<Tab, HTMLButtonElement> = {
    solar: button('crtm-tab', 'SOLAR SYSTEM', 'The sun, its planets and every station', () => setTab('solar')),
    galaxy: button('crtm-tab', 'KNOWN SPACE', 'The galaxy, as far as anyone has charted it', () => setTab('galaxy')),
  };
  const turnL = button('crtm-tool', '◀', 'Turn the map a quarter turn left', () => turn(-1));
  const turnR = button('crtm-tool', '▶', 'Turn the map a quarter turn right', () => turn(1));
  const zoomOut = button('crtm-tool', '−', 'Zoom out', () => zoom(-1));
  const zoomIn = button('crtm-tool', '+', 'Zoom in on what is picked', () => zoom(1));
  bar.append(tabs.solar, tabs.galaxy, el('span', 'gap'), turnL, turnR, zoomOut, zoomIn);

  // ── The map and the side panel ──
  const body = el('div', 'crtm-body');
  const view = el('div', 'crtm-view');
  const canvas = el('canvas');
  view.append(canvas);
  const side = el('div', 'crtm-side');
  body.append(view, side);
  const hint = el('div', 'crtm-hint', 'DRAG TO MOVE · WHEEL TO ZOOM · CLICK TO PICK');
  root.append(bar, body, hint);
  host.append(root);

  const ctx = canvas.getContext('2d');
  let hits: MapHit[] = [];
  let spots: MapSpot[] = [];
  let lastPaint = 0;
  let lastSide = '';
  let raf = 0;
  let alive = true;

  const tv = () => kept[kept.tab];
  const now = () => Date.now();

  /** The map point the view centres on: the sun or the core while fitted,
   *  else the thing picked (so a moving station stays in the middle). */
  const centre = (): { x: number; z: number } => {
    const v = tv();
    if (v.step === 0) return { x: v.panX, z: v.panZ };
    if (kept.tab === 'solar') {
      const sp = spots.find((s) => s.id === v.selected);
      return { x: (sp?.x ?? 0) + v.panX, z: (sp?.z ?? 0) + v.panZ };
    }
    if (v.selected === 'sol-prime') return { x: SOL_IN_GALAXY.x + v.panX, z: SOL_IN_GALAXY.z + v.panZ };
    return { x: v.panX, z: v.panZ };
  };

  const mapView = (): MapView => {
    const v = tv();
    const fit = fitZoom(canvas.width, canvas.height, kept.tab === 'solar' ? SOLAR_EXTENT : GALAXY_FIT);
    const c = centre();
    return { rot: v.rot, zoom: fit * MAP_ZOOMS[v.step]!, fx: c.x, fz: c.z };
  };

  const paint = (force = false) => {
    if (!ctx || canvas.width === 0 || canvas.height === 0) return;
    const t = now();
    if (!force && t - lastPaint < REPAINT_MS) return;
    lastPaint = t;
    if (kept.tab === 'solar') spots = solarMapSpots(bodies(t), t, hereId());
    if (kept.tab === 'solar' && !spots.some((s) => s.id === kept.solar.selected)) {
      kept.solar.selected = spots.find((s) => s.here && s.kind === 'planet')?.id ?? 'star-sol';
    }
    const rect = { x: 0, y: 0, w: canvas.width, h: canvas.height };
    const trip = kept.tab === 'solar' ? currentTrip(spots, t) : null;
    const opts = {
      selected: tv().selected, blink: Math.floor(t / 500) % 2 === 0, t: t / 1000, zoomStep: tv().step,
      route: trip?.tag ? { fromId: trip.fromId, toId: trip.toId, tag: trip.tag } : null,
    };
    hits = kept.tab === 'solar'
      ? paintSolarMap(ctx, rect, spots, mapView(), opts)
      : paintKnownSpace(ctx, rect, mapView(), opts);
    renderSide();
    renderFuel(trip);
  };

  // ── The fuel box: what a trip from the start to what is picked costs.
  // One box kept for the app's life and put back into each rebuilt panel, its
  // lines rewritten in place, so its button keeps focus while the countdown
  // runs.
  const fuelBox = el('div', 'crtm-fuel');
  const fuelHead = el('div', 'crtm-list-head', 'FUEL');
  const fuelFrom = el('div', 'crtm-kind');
  const fuelLines = el('div', 'crtm-fuel-lines');
  const fuelTanks = el('div', 'crtm-kind');
  const startHere = button('crtm-go', '▸ START TRIPS HERE', 'Price trips from the place picked', () => {
    kept.solar.tripFrom = kept.solar.selected;
    tripCache = null;
    paint(true);
  });
  startHere.dataset.spot = 'trip-start';
  const startHome = button('crtm-go', '▸ START FROM YOUR STATION', 'Price trips from the station you are on', () => {
    kept.solar.tripFrom = null;
    tripCache = null;
    paint(true);
  });
  startHome.dataset.spot = 'trip-home';
  // 🧭 The trip as a flight plan: kept on the phone, or put in the room's chat.
  const planRow = el('div', 'crtm-plan-row');
  const planNote = el('div', 'crtm-kind');
  let planNoteTimer = 0;
  const notePlan = (text: string) => {
    planNote.textContent = text;
    planNote.hidden = false;
    window.clearTimeout(planNoteTimer);
    planNoteTimer = window.setTimeout(() => { planNote.hidden = true; }, 6000);
  };
  const makePlan = (): FlightPlan | null => {
    const course = currentTrip(spots, now())?.course;
    if (!course) return null;
    let by = '';
    try { by = getPlayerName().slice(0, 48); } catch { by = ''; }
    return { ...course, id: newPlanId(), made: now(), by };
  };
  const savePlanBtn = button('crtm-go', '▸ SAVE TO PHONE', 'Keep this trip as a flight plan on your SpacePhone', () => {
    const plan = makePlan();
    if (!plan) return;
    notePlan(savePlan(plan) ? 'SAVED ON YOUR PHONE: PLANS APP.' : 'THIS TRIP CAN\'T BE KEPT AS A PLAN.');
  });
  savePlanBtn.dataset.spot = 'plan-save';
  const sharePlanBtn = button('crtm-go', '▸ SHARE IN CHAT', 'Post this trip as a flight plan in the room chat', () => {
    const plan = makePlan();
    if (!plan) return;
    notePlan(sharePlan(plan) ? 'SHARED IN THE ROOM CHAT.' : 'NO ROOM CHAT TO SHARE IN RIGHT NOW.');
  });
  sharePlanBtn.dataset.spot = 'plan-share';
  planNote.hidden = true;
  planRow.append(savePlanBtn, sharePlanBtn);
  fuelBox.append(fuelHead, fuelFrom, fuelLines, fuelTanks, planRow, planNote, startHere, startHome);
  let lastFuel = '';
  const renderFuel = (trip: Trip | null) => {
    if (kept.tab !== 'solar') return;
    const sp = spots.find((s) => s.id === kept.solar.selected);
    const start = tripStart(spots);
    const canStart = !!sp && (sp.kind === 'station' || sp.kind === 'planet') && sp.id !== start?.id;
    const here = spots.find((s) => s.here && s.kind === 'station');
    const awayFromHome = !!kept.solar.tripFrom && !!here && start?.id !== here.id;
    const capacity = (() => { try { return shipFuelCapacity(); } catch { return 0; } })();
    let tanks = '';
    if (trip?.hopFuel != null && capacity > 0) {
      const level = (() => { try { return Math.floor(readFuelLevel(capacity)); } catch { return -1; } })();
      if (level >= 0) {
        tanks = level >= trip.hopFuel
          ? `IN THIS MODULE'S TANKS: ${level} OF ${capacity} ✓`
          : `IN THIS MODULE'S TANKS: ${level} OF ${capacity} ✕ ${trip.hopFuel - level} SHORT`;
      }
    }
    const fromText = start ? `FROM ▸ ${start.name}` : 'NO START YET';
    const lines = trip ? trip.lines : start ? [] : ['PICK A STATION OR PLANET AND PRESS START TRIPS HERE.'];
    const hasCourse = !!trip?.course;
    const key = [fromText, ...lines, tanks, canStart, awayFromHome, hasCourse].join('\n');
    if (key === lastFuel) return;
    lastFuel = key;
    fuelFrom.textContent = fromText;
    fuelLines.replaceChildren(...lines.map((l, i) => el('div', i === 0 && trip?.tag ? 'crtm-name' : 'crtm-text', l)));
    fuelTanks.textContent = tanks;
    fuelTanks.hidden = !tanks;
    startHere.hidden = !canStart;
    startHome.hidden = !awayFromHome;
    planRow.hidden = !hasCourse;
    // A key that has just gone (pressed START TRIPS HERE) hands focus on.
    const focused = document.activeElement;
    if ((focused === startHere && startHere.hidden) || (focused === startHome && startHome.hidden)
      || (planRow.hidden && planRow.contains(focused))) {
      (startHere.hidden ? (startHome.hidden ? tabs.solar : startHome) : startHere).focus({ preventScroll: true });
    }
  };

  // ── The side panel ──
  const renderSide = () => {
    const v = tv();
    const key = kept.tab === 'solar'
      ? `solar|${v.selected}|${spots.map((s) => `${s.id}:${s.here}:${s.parentId ?? ''}:${s.name}:${s.description}`).join('\n')}`
      : `galaxy|${v.selected}`;
    if (key === lastSide) return;
    lastSide = key;
    const hadFocus = side.contains(document.activeElement);
    const focusedId = (document.activeElement as HTMLElement | null)?.dataset?.spot ?? null;
    side.replaceChildren();
    if (kept.tab === 'solar') {
      const sp = spots.find((s) => s.id === v.selected);
      if (sp) {
        side.append(el('div', 'crtm-name', sp.name), el('div', 'crtm-kind', KIND_NAMES[sp.kind]));
        if (sp.here) side.append(el('div', 'crtm-here', sp.kind === 'station' ? '▸ YOU ARE HERE' : '▸ YOUR STATION GOES ROUND IT'));
        // As the holotable says it: a room no charted station holds is
        // somewhere unknown, never a station guessed at.
        else if (sp.kind === 'star' && !spots.some((s) => s.here)) side.append(el('div', 'crtm-here', '▸ YOUR STATION: UNKNOWN'));
        if (sp.kind === 'planet') {
          const n = spots.filter((s) => s.kind === 'station' && s.parentId === sp.id).length;
          side.append(el('div', 'crtm-kind', `STATIONS IN ORBIT: ${n}`));
        }
        side.append(el('div', 'crtm-text', sp.description));
        side.append(fuelBox);
        lastFuel = '';
      }
      const list = el('div', 'crtm-list');
      list.append(el('div', 'crtm-list-head', 'ON THIS MAP'));
      const add = (s: MapSpot, sub = false) => {
        const b = button(`crtm-item${sub ? ' sub' : ''}${s.id === v.selected ? ' on' : ''}`, `${s.here && s.kind === 'station' ? '▸ ' : ''}${s.name}`, `Pick ${s.name}`, () => pick(s.id));
        b.dataset.spot = s.id;
        list.append(b);
      };
      for (const s of spots) {
        if (s.kind === 'station') continue;
        add(s);
        if (s.kind === 'planet') for (const st of spots) if (st.kind === 'station' && st.parentId === s.id) add(st, true);
      }
      for (const st of spots) if (st.kind === 'station' && !spots.some((p) => p.kind === 'planet' && p.id === st.parentId)) add(st, true);
      side.append(list);
    } else {
      const k = KNOWN_SPACE.find((x) => x.id === v.selected) ?? KNOWN_SPACE[0];
      side.append(el('div', 'crtm-name', k.name), el('div', 'crtm-kind', k.kind));
      if (k.id === 'sol-prime') side.append(el('div', 'crtm-here', '▸ YOU ARE HERE'));
      side.append(el('div', 'crtm-text', k.text));
      if (k.id === 'sol-prime') {
        const go = button('crtm-go', '▸ OPEN SOLAR SYSTEM', 'Show the SOL PRIME system', () => setTab('solar'));
        go.dataset.spot = 'go';
        side.append(go);
      }
      const list = el('div', 'crtm-list');
      list.append(el('div', 'crtm-list-head', 'CHARTED SYSTEMS: 1'));
      for (const x of KNOWN_SPACE) {
        const b = button(`crtm-item${x.id === v.selected ? ' on' : ''}`, x.name, `Pick ${x.name}`, () => pick(x.id));
        b.dataset.spot = x.id;
        list.append(b);
      }
      side.append(list);
    }
    // A rebuilt list keeps the keys where they were; a key that is gone
    // (OPEN SOLAR SYSTEM, once pressed) hands them to the map's tab, so the
    // arrow keys still reach the terminal.
    if (hadFocus) {
      const again = focusedId ? side.querySelector<HTMLElement>(`[data-spot="${CSS.escape(focusedId)}"]`) : null;
      (again ?? tabs[kept.tab]).focus({ preventScroll: true });
    }
  };

  // ── Doing things ──
  const refreshBar = () => {
    tabs.solar.classList.toggle('on', kept.tab === 'solar');
    tabs.galaxy.classList.toggle('on', kept.tab === 'galaxy');
    const focused = document.activeElement;
    zoomOut.disabled = tv().step === 0;
    zoomIn.disabled = tv().step === MAP_ZOOMS.length - 1;
    // A zoom key that has just gone dead (all the way in or out) hands the
    // keys to the other one, so they stay in the terminal.
    if (focused === zoomOut && zoomOut.disabled) zoomIn.focus({ preventScroll: true });
    if (focused === zoomIn && zoomIn.disabled) zoomOut.focus({ preventScroll: true });
  };
  const setTab = (tab: Tab) => {
    kept.tab = tab;
    lastSide = '';
    refreshBar();
    paint(true);
  };
  const pick = (id: string) => {
    const v = tv();
    if (v.selected !== id) {
      v.selected = id;
      // Zoomed in, the view goes to what is picked.
      v.panX = 0;
      v.panZ = 0;
    }
    paint(true);
  };
  const turn = (d: number) => {
    tv().rot = (tv().rot + d + 4) % 4;
    paint(true);
  };
  const zoom = (d: number) => {
    const v = tv();
    const step = Math.max(0, Math.min(MAP_ZOOMS.length - 1, v.step + d));
    if (step === v.step) return;
    // Zooming in from the whole map, or out to it, starts from the middle.
    if (v.step === 0 || step === 0) {
      v.panX = 0;
      v.panZ = 0;
    }
    v.step = step;
    refreshBar();
    paint(true);
  };

  // ── The mouse ──
  let drag: { x: number; y: number; at: { x: number; y: number }; moved: boolean; id: number } | null = null;
  /** The pointer in the canvas's own pixels. */
  const toCanvas = (e: { clientX: number; clientY: number }) => {
    const p = opts.localPoint?.(canvas, e);
    if (p && canvas.offsetWidth > 0 && canvas.offsetHeight > 0) {
      return { x: (p.x / canvas.offsetWidth) * canvas.width, y: (p.y / canvas.offsetHeight) * canvas.height };
    }
    const r = canvas.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * canvas.width, y: ((e.clientY - r.top) / r.height) * canvas.height };
  };
  view.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    drag = { x: e.clientX, y: e.clientY, at: toCanvas(e), moved: false, id: e.pointerId };
    view.setPointerCapture(e.pointerId);
  });
  view.addEventListener('pointermove', (e) => {
    if (drag && e.pointerId === drag.id) {
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) < 4) return;
      if (!drag.moved) {
        drag.moved = true;
        view.classList.add('dragging');
      }
      drag.x = e.clientX;
      drag.y = e.clientY;
      // From picture pixels back to map units, then back through the turn.
      const at = toCanvas(e);
      const z = mapView().zoom;
      const sx = (at.x - drag.at.x) / z;
      const sy = (at.y - drag.at.y) / z;
      drag.at = at;
      let mx = (sx + 2 * sy) / 2;
      let mz = (2 * sy - sx) / 2;
      for (let i = 0; i < tv().rot; i++) [mx, mz] = [mz, -mx];
      const v = tv();
      v.panX -= mx;
      v.panZ -= mz;
      paint(true);
      return;
    }
    // Over something that can be picked, the hand.
    const p = toCanvas(e);
    const over = hitSpot(hits, p.x, p.y) !== null;
    const want = over ? 'pointer' : '';
    if (canvas.style.cursor !== want) {
      canvas.style.cursor = want;
      refreshCrtCursor(canvas);
    }
  });
  const endDrag = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return;
    const wasDrag = drag.moved;
    drag = null;
    view.classList.remove('dragging');
    if (view.hasPointerCapture(e.pointerId)) view.releasePointerCapture(e.pointerId);
    if (!wasDrag && e.type === 'pointerup') {
      const p = toCanvas(e);
      const id = hitSpot(hits, p.x, p.y);
      if (id) pick(id);
    }
  };
  view.addEventListener('pointerup', endDrag);
  view.addEventListener('pointercancel', endDrag);
  view.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (e.deltaY !== 0) zoom(e.deltaY < 0 ? 1 : -1);
  }, { passive: false });

  // ── Size: the canvas is half the view's pixels, shown two to one ──
  const fit = () => {
    const w = Math.max(1, Math.floor(view.clientWidth / 2));
    const h = Math.max(1, Math.floor(view.clientHeight / 2));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      canvas.style.width = `${w * 2}px`;
      canvas.style.height = `${h * 2}px`;
      paint(true);
    }
  };
  const resize = new ResizeObserver(fit);
  resize.observe(view);

  const loop = () => {
    if (!alive) return;
    paint();
    raf = requestAnimationFrame(loop);
  };

  refreshBar();
  fit();
  paint(true);
  raf = requestAnimationFrame(loop);

  return {
    unmount() {
      alive = false;
      cancelAnimationFrame(raf);
      resize.disconnect();
      root.remove();
      host.classList.remove('maps');
    },
  };
}
