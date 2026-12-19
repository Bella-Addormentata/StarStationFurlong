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
import { holotableStation } from './devices';
import { refreshCrtCursor } from './crtCursor';

type Tab = 'solar' | 'galaxy';

interface TabView {
  rot: number;
  step: number;
  /** Map units the view is dragged off whatever it centres on. */
  panX: number;
  panZ: number;
  selected: string;
}

/** Kept between visits to the app. */
const kept: { tab: Tab; solar: TabView; galaxy: TabView } = {
  tab: 'solar',
  solar: { rot: 0, step: 0, panX: 0, panZ: 0, selected: '' },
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

/** The holotable's bodies, read again at most every BODIES_MS. */
let bodiesCache: { at: number; bodies: MapBody[] } | null = null;
function bodies(now: number): MapBody[] {
  if (!bodiesCache || now - bodiesCache.at > BODIES_MS) bodiesCache = { at: now, bodies: solarPlotBodies() };
  return bodiesCache.bodies;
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
  paintSolarMap(ctx, rect, spots, { rot: kept.solar.rot, zoom: fitZoom(rect.w, rect.h, SOLAR_EXTENT), fx: 0, fz: 0 }, { noLabels: true });
}

/** Put MAPS up in `host` (the terminal's window). */
export function mountCrtMaps(host: HTMLElement): CrtMapsApp {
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
    const opts = { selected: tv().selected, blink: Math.floor(t / 500) % 2 === 0, t: t / 1000, zoomStep: tv().step };
    hits = kept.tab === 'solar'
      ? paintSolarMap(ctx, rect, spots, mapView(), opts)
      : paintKnownSpace(ctx, rect, mapView(), opts);
    renderSide();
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
  let drag: { x: number; y: number; moved: boolean; id: number } | null = null;
  const toCanvas = (e: { clientX: number; clientY: number }) => {
    const r = canvas.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * canvas.width, y: ((e.clientY - r.top) / r.height) * canvas.height };
  };
  view.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    drag = { x: e.clientX, y: e.clientY, moved: false, id: e.pointerId };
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
      const r = canvas.getBoundingClientRect();
      const z = mapView().zoom;
      const sx = (dx / r.width) * canvas.width / z;
      const sy = (dy / r.height) * canvas.height / z;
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
