/**
 * ⚓ DOCKING, the flight computer's docking app (Dorkmo 2026-12-21: "Can
 * visiting space ship modules dock and undock? do we need docking work flows
 * built into flight deck computers?", and their pick of docking on both
 * sides: this is the ship's).
 *
 * On top, the docking scope (dockScope.ts), where the ship is with its
 * docking, and what lets it leave:
 *  - at a dock: what stands between the ship and leaving, UNDOCK for each
 *    dock, the destination, DEPART, and UNDOCK & FLY BY HAND;
 *  - flown by hand: the stick, PARK and AUTO-DOCK;
 *  - arrived: DOCK NOW.
 * Below, a station's gates, looked at live (gateLink.ts): the one the ship
 * rests at, or the one it flies to. The pilot DOCKs at a gate from beside the
 * station, or PICKs the one the ship tries first when it arrives
 * (gatePick.ts), and ASKs for one that docks ships by permission
 * (dockAsks.ts).
 *
 * DEPART, the destination, the stick and AUTO-DOCK are the FLIGHT app's own
 * controls, pressed there as FLIGHT CONTROLS does (helmCrtControls.ts), and
 * UNDOCK and DOCK are the docking computer's, so every check, refusal and
 * write stays the helm's. What the list shows is worked out in helmDocking.ts.
 *
 * Aboard a station the app is the station's side of docking instead: its
 * GATES page, as on the station helm's own tab (stationGatesUI.ts).
 */

import type { HelmDockingDeps, HelmShip } from './devices';
import { noteShipArrival, readHelmShip } from './devices';
import { AMBER, type CrtAppPainter } from './crtDeskScreen';
import { dropAskIn } from './dockAsks';
import { askOverLine, moduleName, ownsRoomIn } from './gateAsk';
import { paintDockScope, type ScopeView } from './dockScope';
import { readout, type FreeReadout } from './freeFlight';
import { freeStationsAround, resolvedFreePose } from './freeFlightPilot';
import { helmGateLink, roomsLookedAt, type GateRoom } from './gateLink';
import { readGatePick, writeGatePick } from './gatePick';
import {
  ACT_WORDS,
  askedWords,
  dockPhase,
  freeScopePort,
  gateAct,
  gateLabel,
  gateMode,
  gateRooms,
  gateRows,
  gateSays,
  leaveChecks,
  scopePort,
  type DockPhase,
  type GateAct,
  type GateRow,
  type LeaveCheck,
} from './helmDocking';
import { cockpitLabel, followButton, followPicker, pickDestination } from './helmCrtControls';
import { formatDistance, formatSpeed } from './helmFreeFlight';
import { formatRouteSpan, helmFlightFigures } from './helmRoute';
import { getIdentityPub } from './keypair';
import { drawPixelText, fitPixelText, PIXEL_ADVANCE } from './pixelFont';
import { paintLinesApp } from './helmCrtScreen';
import { berthPassFor, dockAtGate, type ArrivalOutcome, type ShipDockingApi } from './shipArrival';
import { readAtlas } from './stationAtlas';
import { digSite } from './digSites';
import { findStation, isKnownStation, withStationSnapshot } from './stationDirectory';
import { mountStationGates, type StationGatesView } from './stationGatesUI';
import { currentRoomId } from './stations';
import type { DockPortView } from './docking';

/** The scope's canvas, shown two screen pixels to one of its own. */
const SCOPE_W = 190;
const SCOPE_H = 130;
/** How often the scope moves, and how often everything is read again. */
const SCOPE_EVERY_S = 0.12;
const READ_EVERY_S = 1;
/** How long a dock under way takes to close on the scope: a DOCK reports no
 *  distance, and its far room answers in seconds. */
const CLOSING_S = 8;
/** How long what a button just did stays on the screen. */
const FLASH_MS = 12_000;

/** The FLIGHT app's own buttons shown here, by phase. */
const FLIGHT_BUTTONS: Partial<Record<DockPhase, readonly string[]>> = {
  docked: ['#helm-depart-btn', '#helm-free-btn', '#helm-refuel-btn'],
  beside: ['#helm-depart-btn', '#helm-free-btn', '#helm-refuel-btn'],
  adrift: ['#helm-depart-btn', '#helm-free-btn', '#helm-refuel-btn'],
  docking: ['#helm-redock-btn'],
  free: ['#helm-free-dock', '#helm-free-stick', '#helm-free-park'],
};

export interface HelmDockingApp {
  unmount(): void;
  update(dt: number): void;
  /** The same on the tube in the room, small. */
  paintTube: CrtAppPainter;
}

export interface HelmDockingAppDeps {
  /** The FLIGHT app's panels, mounted while the computer is up. */
  flightHost: HTMLElement;
  /** The module's ports, UNDOCK and DOCK as the helm has them. */
  docking: HelmDockingDeps | null;
  /** Does this player own the module, and so set its gates? */
  ownsHere: () => boolean;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

function setText(e: HTMLElement, text: string): void {
  if (e.textContent !== text) e.textContent = text;
}

/** The station whose gates are up, and whether the ship rests there. */
interface Looked {
  id: string;
  name: string;
  here: boolean;
}

/** One reading of everything the app shows. */
interface Reading {
  ship: HelmShip;
  ports: DockPortView[];
  phase: DockPhase;
  figures: ReturnType<typeof helmFlightFigures>;
  free: FreeReadout | null;
  title: string;
  sub: string;
  checks: LeaveCheck[];
  /** The stations whose gates can be looked at: here, and the one ahead. */
  here: Looked | null;
  next: Looked | null;
  looked: Looked | null;
  rooms: GateRoom[];
  rows: GateRow[];
}

const EMPTY_LIST: Record<'none' | 'unlisted' | 'gateless', string> = {
  none: 'PICK A DESTINATION ABOVE TO SEE ITS GATES.',
  unlisted: 'THIS STATION IS NOT ON YOUR STATION LIST, SO ITS GATES ARE NOT KNOWN.',
  gateless: 'NO GATE IS KNOWN HERE. A GATE IS A DOOR WITH A DOCK PORT: ITS DOOR PANEL FITS ONE WITH +DOCK.',
};

function docksOf(ports: readonly DockPortView[]): Array<{ roomId: string; farDoor?: string }> {
  return ports.flatMap((p) => (p.state.kind === 'docked'
    ? [{ roomId: p.state.roomId, ...(p.state.record.farDoor !== undefined ? { farDoor: p.state.record.farDoor } : {}) }]
    : []));
}

/** The state line and the one under it. */
function headline(phase: DockPhase, r: Pick<Reading, 'ship' | 'ports' | 'figures' | 'free'>, hereRows: readonly GateRow[]): [string, string] {
  const at = r.ship.place.name.toUpperCase();
  const to = (r.ship.destination?.name ?? 'ITS DESTINATION').toUpperCase();
  const span = (s: number) => formatRouteSpan(s * 1000).toUpperCase();
  switch (phase) {
    case 'station':
      return [`GATES AT ${at}`, ''];
    case 'docked': {
      const docks = r.ports.filter((p) => p.state.kind === 'docked');
      const berth = hereRows.find((g) => g.status === 'here');
      const gate = berth?.gate !== undefined ? `${gateLabel(berth)} · ` : '';
      return [`DOCKED AT ${at}`, `${gate}${docks.map((p) => `${p.label} TO ${p.partnerName ?? 'THE OTHER MODULE'}`).join(', ').toUpperCase()}`];
    }
    case 'beside':
      return [`BESIDE ${at}`, r.ports.length === 0 ? 'NOT DOCKED, AND THIS SHIP HAS NO DOCK PORT: FIT ONE AT A DOOR.'
        : hereRows.length > 0 ? 'NOT DOCKED. DOCK AT ONE OF ITS GATES BELOW.' : 'NOT DOCKED, AND NONE OF ITS GATES IS KNOWN.'];
    case 'adrift':
      return [`${at.startsWith('OPEN ORBIT') ? 'IN' : 'AT'} ${at}`, 'NO STATION TO DOCK AT HERE.'];
    case 'hold':
      return [`LEAVING FOR ${to}`, `THE ENGINES FIRE IN ${span(r.figures.wait)}. THERE IN ${span(r.figures.remaining)}.`];
    case 'fly':
      return [`ON THE WAY TO ${to}`, r.figures.phase === 'arrived' ? 'ARRIVED.' : `${r.figures.pct}% OF THE WAY. THERE IN ${span(r.figures.remaining)}.`];
    case 'leaving':
      return [`CASTING OFF FROM ${at}`, 'WAITING FOR THE OTHER SIDE TO LET GO.'];
    case 'docking':
      return [`DOCKING AT ${at}`, 'THE STATION IS ASKED FOR A GATE.'];
    case 'free': {
      const n = r.free?.nearest;
      return ['FLYING FREE', n ? `NEAREST: ${n.station.name.toUpperCase()}, ${formatDistance(n.distanceKm).toUpperCase()} AWAY` : 'NO STATION KNOWN AROUND THIS PLANET.'];
    }
  }
}

/** What a DOCK at a gate came to, when it did not dock. */
function refusedWords(outcome: Extract<ArrivalOutcome, { kind: 'none' }>, gate: string): string {
  switch (outcome.reason) {
    case 'occupied': return `${gate} DID NOT TAKE THE SHIP: SOMEBODY IS THERE, OR IT IS NOT OPEN TO YOU NOW.`;
    case 'unreachable': return `${gate} COULD NOT BE REACHED FROM HERE. THE SHIP IS STILL FREE: TRY AGAIN, OR ANOTHER GATE.`;
    case 'berth-gone': return `${gate} IS GONE: ITS DOCK PORT WAS TAKEN OFF.`;
    case 'no-port': return 'NO DOCK PORT ON THIS SHIP IS FREE. UNDOCK ONE, OR FIT ONE AT A DOOR.';
    case 'already-docked': return 'THE SHIP IS DOCKED ALREADY.';
    default: return `${gate} DID NOT TAKE THE SHIP.`;
  }
}

export function mountHelmDocking(host: HTMLElement, deps: HelmDockingAppDeps): HelmDockingApp {
  const { flightHost, docking } = deps;
  const link = helmGateLink();
  const docOf = (roomId: string) => link?.doc(roomId) ?? null;
  const api: ShipDockingApi | null = docking ? { ports: docking.ports, undock: docking.undock, dock: docking.dock } : null;

  const wrap = el('div', 'hdk');
  const top = el('div', 'hdk-top');
  const canvas = el('canvas', 'hdk-scope');
  canvas.width = SCOPE_W;
  canvas.height = SCOPE_H;
  canvas.setAttribute('aria-hidden', 'true');
  const ctx = canvas.getContext('2d');
  const state = el('div', 'hdk-state');
  const title = el('div', 'hdk-title');
  title.setAttribute('role', 'status');
  const sub = el('div', 'hdk-sub');
  const checks = el('div', 'hdk-checks');
  const acts = el('div', 'hdk-acts');
  const undocks = new Map<string, HTMLButtonElement>();
  const undockBox = el('span', 'hdk-acts');
  const destBox = el('label', 'hcc-dest');
  const destSel = el('select');
  destBox.append(el('span', '', 'TO'), destSel);
  const flightBtns = new Map<string, HTMLButtonElement>();
  const said = el('div', 'hcc-status');
  said.setAttribute('role', 'status');
  acts.append(undockBox);
  state.append(title, sub, checks, destBox, said);
  top.append(canvas, state);

  const gates = el('div', 'hdk-gates');
  const head = el('div', 'hdk-head');
  const tabs = el('div', 'hdk-tabs');
  tabs.setAttribute('role', 'tablist');
  const tabBtns: Record<'here' | 'next', HTMLButtonElement> = { here: el('button', 'hdk-tab'), next: el('button', 'hdk-tab') };
  const lineEl = el('span', 'hdk-line');
  const retryBtn = el('button', 'crtd-btn hdk-small', '▸ CALL AGAIN');
  retryBtn.type = 'button';
  retryBtn.addEventListener('click', () => {
    link?.retry();
    refresh();
  });
  head.append(tabs, lineEl, retryBtn);
  const list = el('div', 'hdk-list');
  const hint = el('div', 'hdk-hint');
  gates.append(head, list, hint);
  wrap.append(top, acts, gates);
  host.append(wrap);

  let tab: 'here' | 'next' | null = null;
  let reading: Reading | null = null;
  let flash: { text: string; until: number } | null = null;
  /** A DOCK asked from the list, until it settles. */
  let asking = '';
  /** The room of the gate last pressed: looked at ahead of the others, so
   *  what came of it is read there and not off the station list. */
  let pressedIn = '';
  /** The station's side of docking, up instead while this module is one's. */
  let station: StationGatesView | null = null;
  let drift = 0;
  let closing = 0;
  let scopeT = Infinity;
  let readT = 0;
  let gone = false;

  const flashNow = (text: string): void => {
    flash = { text, until: Date.now() + FLASH_MS };
    refresh();
  };

  // ── One reading ──
  const read = (now: number): Reading => withStationSnapshot(() => {
    const ship = readHelmShip(now);
    // A ship that left while the gate was still answering hears no more of it.
    if (ship.flight.status !== 'docked') asking = '';
    const ports = docking?.ports() ?? [];
    const figures = helmFlightFigures(ship.flight, now);
    const phase = dockPhase({
      status: ship.flight.status,
      holding: figures.phase === 'hold',
      grounded: ship.grounded,
      docked: ports.some((p) => p.state.kind === 'docked'),
      leaving: ship.castingOff || ports.some((p) => p.leaving),
      busy: asking !== '' || ports.some((p) => p.busy),
      listed: ship.place.listed,
    });
    const pose = phase === 'free' ? resolvedFreePose(now) : null;
    const free = pose ? readout(pose, freeStationsAround(pose.planetId, now)) : null;
    const known = (id: string | undefined, here: boolean): Looked | null =>
      (id && isKnownStation(id) ? { id, name: findStation(id).name, here } : null);
    const atRest = phase !== 'station' && (ship.flight.status === 'docked' || phase === 'docking');
    const here = atRest ? known(ship.place.id, true) : null;
    const next = phase === 'free'
      ? known(free?.nearest?.station.id, false)
      : phase === 'hold' || phase === 'fly'
        ? known(ship.destination?.id, false)
        : phase === 'station' || phase === 'docking'
          ? null
          : known(flightHost.querySelector<HTMLSelectElement>('#helm-dest-picker')?.value, false);
    const looked = tab === 'next' ? next ?? here : here ?? next;
    const at = looked ? findStation(looked.id) : null;
    const passFor = (roomId: string) => berthPassFor(roomId, ports);
    const rooms = at ? roomsLookedAt(gateRooms({ station: at, passFor }), pressedIn) : [];
    const atlas = readAtlas();
    const rowsOf = (st: NonNullable<typeof at>) => gateRows({
      station: st,
      ship: currentRoomId(),
      docks: docksOf(ports),
      pub: getIdentityPub() ?? '',
      passFor,
      docOf,
      nameOf: (roomId) => moduleName(roomId, atlas),
      now,
    });
    const rows = at ? rowsOf(at) : [];
    const hereRows = here && looked?.id !== here.id ? rowsOf(findStation(here.id)) : rows;
    const [titleText, subText] = headline(phase, { ship, ports, figures, free }, hereRows);
    return {
      ship, ports, phase, figures, free, title: titleText, sub: subText,
      checks: phase === 'docked' || phase === 'beside' || phase === 'adrift'
        ? leaveChecks({
          engines: ship.engines, tanks: ship.tanks, fuel: ship.fuel, capacity: ship.capacity,
          gangways: ship.gangways, docks: ports.filter((p) => p.state.kind === 'docked').length,
        })
        : [],
      here, next, looked, rooms, rows,
    };
  });

  // ── The buttons on top ──
  const showUndocks = (r: Reading): void => {
    const docked = r.phase === 'docked' || r.phase === 'leaving' || r.phase === 'docking'
      ? r.ports.filter((p) => p.state.kind === 'docked') : [];
    for (const [id, b] of [...undocks]) {
      if (docked.some((p) => p.doorId === id)) continue;
      b.remove();
      undocks.delete(id);
    }
    for (const p of docked) {
      let b = undocks.get(p.doorId);
      if (!b) {
        b = el('button', 'crtd-btn hdk-undock');
        b.type = 'button';
        b.dataset.door = p.doorId;
        b.addEventListener('click', () => {
          docking?.undock(p.doorId);
          tab = null;
          refresh();
        });
        undocks.set(p.doorId, b);
        undockBox.append(b);
      }
      setText(b, docked.length > 1 ? `▸ UNDOCK FROM ${(p.partnerName ?? 'THE OTHER MODULE').toUpperCase()}` : '▸ UNDOCK');
      b.disabled = !p.canOperate || p.busy || r.phase === 'leaving';
    }
  };

  const showFlightButtons = (r: Reading): void => {
    const want = FLIGHT_BUTTONS[r.phase] ?? [];
    for (const [sel, b] of [...flightBtns]) {
      if (want.includes(sel)) continue;
      b.remove();
      flightBtns.delete(sel);
    }
    for (const sel of want) {
      let b = flightBtns.get(sel);
      if (!b) {
        b = el('button', 'crtd-btn');
        b.type = 'button';
        b.addEventListener('click', () => {
          flash = null;
          flightHost.querySelector<HTMLButtonElement>(sel)?.click();
          refresh();
        });
        flightBtns.set(sel, b);
        acts.append(b);
      }
      const src = flightHost.querySelector<HTMLButtonElement>(sel);
      followButton(b, src);
      // With no more to give it needs no button here: the fuel line above says
      // how much there is.
      if (sel === '#helm-refuel-btn' && src?.disabled) b.hidden = true;
    }
    acts.hidden = undocks.size === 0 && [...flightBtns.values()].every((b) => b.hidden);
    const picker = r.phase === 'docked' || r.phase === 'beside' || r.phase === 'adrift'
      ? flightHost.querySelector<HTMLSelectElement>('#helm-dest-picker') : null;
    followPicker(destBox, destSel, picker);
  };
  destSel.addEventListener('change', () => {
    pickDestination(flightHost, destSel.value);
    tab = 'next';
    refresh();
  });

  /** What the ports, the helm and this app last said, one line each. */
  const showSaid = (r: Reading): void => {
    const lines: string[] = [];
    // Not what the lines above say already: where it is docked, and to whom.
    const above = r.ports.map((p) => `DOCKED TO ${(p.partnerName ?? '').toUpperCase()}.`);
    const add = (text: string | null | undefined) => {
      const line = cockpitLabel(text ?? '');
      if (line && !lines.includes(line) && !above.includes(line) && !line.startsWith(r.title)) lines.push(line);
    };
    if (flash && Date.now() < flash.until) add(flash.text);
    // Under way, only what went wrong at the dock is still news.
    const away = r.phase === 'hold' || r.phase === 'fly' || r.phase === 'free';
    for (const p of r.ports) if (!away || p.tone !== 'ok') add(p.note);
    for (const note of flightHost.querySelectorAll('[data-helm-note]')) add(note.textContent);
    // Why DEPART or UNDOCK & FLY cannot be pressed, in the helm's words.
    if (r.checks.length > 0) for (const why of flightHost.querySelectorAll('[data-helm-why]')) add(why.textContent);
    if (!r.ship.commander) add('ONLY WHOEVER MAY FLY THIS SHIP CAN DOCK AND UNDOCK IT HERE.');
    setText(said, lines.join('\n'));
  };

  // ── The gates ──
  const rowEls = new Map<string, { row: HTMLDivElement; gate: HTMLSpanElement; module: HTMLSpanElement; says: HTMLSpanElement; act: HTMLButtonElement }>();

  const act = (row: GateRow, what: GateAct): void => {
    const r = reading;
    if (!r?.looked || !r.ship.commander) return;
    const now = Date.now();
    const ship = currentRoomId();
    const gate = gateLabel(row);
    const stationId = r.looked.id;
    pressedIn = row.roomId;
    switch (what) {
      case 'dock': {
        if (!api || !row.berth || asking) return;
        asking = row.key;
        closing = 0;
        const settled = (outcome: ArrivalOutcome): void => {
          if (gone) return;
          asking = '';
          // The helm's own line: which gate it docked at.
          if (outcome.kind === 'docked') noteShipArrival(outcome);
          if (outcome.kind === 'none') flashNow(refusedWords(outcome, gate));
          else {
            flash = null;
            refresh();
          }
        };
        const first = dockAtGate(api, stationId, row.berth, { now, onSettled: settled });
        if (!first) {
          asking = '';
          flashNow('THE SHIP IS NOT BESIDE THIS STATION ANY MORE.');
        } else if (first.kind !== 'docking') settled(first);
        else refresh();
        return;
      }
      case 'pick':
        flashNow(writeGatePick({
          station: stationId, roomId: row.roomId, doorId: row.doorId, at: now,
          ...(row.gate !== undefined ? { gate: row.gate } : {}),
          ...(row.berth?.farWall !== undefined ? { wall: row.berth.farWall } : {}),
          ...(row.berth?.farLateral !== undefined ? { lateral: row.berth.farLateral } : {}),
        })
          ? `${gate} PICKED: THE SHIP TRIES IT FIRST AT ${r.looked.name.toUpperCase()}.`
          : `${gate} COULD NOT BE PICKED.`);
        return;
      case 'unpick':
        writeGatePick(null);
        flashNow('NO GATE PICKED: THE STATION FINDS ONE FOR THE SHIP.');
        return;
      case 'take-back':
        void link?.write(row.roomId, (doc) => {
          dropAskIn(doc, row.doorId, ship);
          return true;
        });
        refresh();
        return;
      case 'ask':
      case 'ask-again':
        if (!link || !row.berth) return;
        void askOverLine(link, { roomId: row.roomId, address: row.berth.address }, row.doorId, ship)
          .then((asked) => { if (!gone) flashNow(askedWords(asked, gate)); });
        refresh();
    }
  };

  /** Is the gate's room off the line only because others are looked at? */
  const canCall = (g: GateRow): boolean => link !== null && g.berth !== null && link.state(g.roomId) === null;

  const showGates = (r: Reading): void => {
    const now = Date.now();
    // The tabs: here and ahead, where both are to be had.
    for (const id of ['here', 'next'] as const) {
      const b = tabBtns[id];
      const at = r[id];
      if (!at) {
        b.remove();
        continue;
      }
      if (!b.isConnected) {
        b.type = 'button';
        b.setAttribute('role', 'tab');
        if (id === 'here') tabs.prepend(b);
        else tabs.append(b);
      }
      setText(b, `GATES AT ${at.name.toUpperCase()}`);
      const on = r.looked?.id === at.id && r.looked.here === at.here;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', String(on));
    }

    // The line to the gates' rooms.
    const states = r.rooms.map((room) => link?.state(room.roomId) ?? null);
    const failed = states.filter((s) => s === 'failed').length;
    const live = states.length > 0 && states.every((s) => s === 'live');
    setText(lineEl, r.rows.length === 0 && r.rooms.length === 0 ? ''
      : live ? (r.rows.every((g) => g.live) ? '■ LIVE' : '■ LIVE, SOME FROM YOUR STATION LIST')
        : !link || r.rooms.length === 0 ? 'FROM YOUR STATION LIST'
          : failed > 0 ? '□ NO ANSWER: FROM YOUR STATION LIST' : '□ CALLING THE STATION…');
    lineEl.classList.toggle('live', live);
    retryBtn.hidden = failed === 0;

    // A ferry's stops name its gates, and a station flown by hand docks nowhere.
    const mode = r.looked && !r.ship.onRoute && !r.ship.grounded ? gateMode(r.phase, r.looked.here, r.ship.commander) : 'look';
    const pick = r.looked ? readGatePick(r.looked.id, now) : null;
    const keys = new Set(r.rows.map((g) => g.key));
    for (const [key, e] of [...rowEls]) {
      if (keys.has(key)) continue;
      e.row.remove();
      rowEls.delete(key);
    }
    r.rows.forEach((g, i) => {
      let e = rowEls.get(g.key);
      if (!e) {
        const row = el('div', 'hdk-row');
        const made = { row, gate: el('span', 'hdk-gate'), module: el('span', 'hdk-module'), says: el('span', 'hdk-says'), act: el('button', 'crtd-btn hdk-small') };
        made.act.type = 'button';
        made.act.addEventListener('click', () => {
          const now2 = reading?.rows.find((x) => x.key === g.key);
          const what = made.act.dataset.act as GateAct | undefined;
          if (now2 && what) act(now2, what);
        });
        row.append(made.gate, made.module, made.says, made.act);
        rowEls.set(g.key, made);
        e = made;
      }
      if (list.children[i] !== e.row) list.insertBefore(e.row, list.children[i] ?? null);
      const picked = pick !== null && pick.roomId === g.roomId && pick.doorId === g.doorId;
      const what = asking ? null : gateAct(g, mode, picked, canCall(g));
      setText(e.gate, gateLabel(g));
      setText(e.module, g.module.toUpperCase());
      setText(e.says, `${gateSays(g)}${picked ? ' · PICKED' : ''}`);
      e.row.dataset.status = g.status;
      e.row.classList.toggle('picked', picked);
      e.act.hidden = what === null;
      if (what) {
        e.act.dataset.act = what;
        setText(e.act, `▸ ${what === 'ask' && ownsRoomIn(docOf(g.roomId), g.roomId) ? 'CLEAR THIS SHIP' : ACT_WORDS[what]}`);
        e.act.disabled = what === 'dock' && !r.ports.some((p) => p.canOperate && !p.busy && p.state.kind !== 'docked');
      }
    });
    setText(hint, r.rows.length > 0
      ? hintFor(r, mode)
      : !r.looked
        ? r.phase === 'docking' || r.phase === 'free' ? (r.ship.place.listed ? '' : EMPTY_LIST.unlisted) : EMPTY_LIST.none
        : r.rooms.length > 0 && states.some((s) => s === 'opening' || s === null) && link ? '' : EMPTY_LIST.gateless);
  };

  const hintFor = (r: Reading, mode: ReturnType<typeof gateMode>): string => {
    if (r.ship.onRoute) return 'ITS ROUTE DOCKS THIS SHIP AT THE GATE EACH STOP NAMES.';
    if (r.ship.grounded) return 'A STATION FLOWN BY HAND DOCKS NOWHERE. PARK IT, AND SHIPS DOCK AT IT AGAIN.';
    if (r.phase === 'docked' && r.looked?.here) return 'TO MOVE TO ANOTHER GATE, UNDOCK FIRST.';
    // Nothing here to press, for want of a pass.
    if (mode !== 'look' && r.rows.some((g) => g.status === 'no-pass') && r.rows.every((g) => gateAct(g, mode, false, canCall(g)) === null)) {
      return 'A SHIP DOCKS AND ASKS OVER A PASS TO THE GATE\u2019S MODULE. ADD ONE IN ACCESS ON YOUR PHONE.';
    }
    if (mode === 'pick' && !r.looked?.here) return 'PICK THE GATE THE SHIP TRIES FIRST. WITH NONE PICKED, OR IF IT IS TAKEN BY THEN, THE STATION FINDS IT ANOTHER.';
    return '';
  };

  for (const id of ['here', 'next'] as const) {
    tabBtns[id].addEventListener('click', () => {
      tab = id;
      refresh();
    });
  }

  // ── The scope ──
  const scopeView = (r: Reading, now: number): ScopeView => {
    const span = (s: number) => formatRouteSpan(s * 1000).toUpperCase();
    const port = r.ports.find((p) => p.state.kind === 'docked') ?? r.ports[0];
    const here = r.rows.find((g) => g.status === 'here');
    const pose = r.phase === 'free' ? resolvedFreePose(now) : null;
    const view = (corners: ScopeView['corners'], moving = 0): ScopeView => ({
      port: pose && r.free ? freeScopePort(pose, r.free, now) : scopePort(r.phase, { progress: r.figures.pct / 100, closing: closing / CLOSING_S }),
      drift: moving,
      corners,
    });
    const own = port ? port.label.toUpperCase() : 'NO DOCK PORT';
    switch (r.phase) {
      case 'station': return view(['', 'STATION', '', '']);
      case 'docked': return view([here ? gateLabel(here) : '', 'DOCKED', own, '']);
      case 'beside': return view(['STANDING OFF', 'NOT DOCKED', own, '']);
      case 'adrift': return view([digSite(r.ship.place.id) ? r.ship.place.name.toUpperCase().replace(/^THE /, '') : 'OPEN ORBIT', 'NO STATION', own, '']);
      case 'hold': return view([`BURN ${span(r.figures.wait)}`, 'HOLD', own, '']);
      case 'fly': return view([span(r.figures.remaining), `${r.figures.pct}%`, own, ''], drift);
      case 'leaving': return view(['CASTING OFF', 'UNDOCKING', own, '']);
      case 'docking': return view(['CLOSING', 'DOCKING', own, ''], drift);
      case 'free': {
        const n = r.free?.nearest;
        return view([
          n ? formatDistance(n.distanceKm).toUpperCase() : 'NO STATION',
          r.free?.dockAt ? 'IN REACH' : 'FREE',
          r.free ? formatSpeed(r.free.speedKms).toUpperCase() : '',
          '',
        ], drift);
      }
    }
  };

  const paintScope = (): void => {
    if (!ctx || !reading || station) return;
    paintDockScope(ctx, { x: 0, y: 0, w: SCOPE_W, h: SCOPE_H }, scopeView(reading, Date.now()));
  };

  /** Aboard a station its gates page takes the place of all but the title. */
  const showStation = (on: boolean): boolean => {
    if (on !== (station !== null)) {
      station?.unmount();
      station = on ? mountStationGates(wrap, { docking, ownsHere: deps.ownsHere }, 'crt') : null;
      wrap.classList.toggle('hdk-station', on);
    }
    return on;
  };

  let lastPhase: DockPhase | null = null;
  function refresh(): void {
    if (gone) return;
    const now = Date.now();
    readT = 0;
    let r = read(now);
    if (r.phase !== lastPhase) {
      // Another leg of the trip: look where that one needs the pilot to. A
      // ship casting off is still on its way to the next one.
      if (lastPhase !== null && tab !== null && r.phase !== 'leaving') {
        tab = null;
        r = read(now);
      }
      closing = 0;
      lastPhase = r.phase;
    }
    reading = r;
    setText(title, r.title);
    setText(sub, r.sub);
    if (showStation(r.phase === 'station')) return;
    link?.want(r.rooms);
    const lines = r.checks.map((c) => `${c.ok ? '■' : '□'} ${c.text}`);
    if (checks.dataset.lines !== lines.join('\n')) {
      checks.dataset.lines = lines.join('\n');
      checks.replaceChildren(...r.checks.map((c, i) => el('div', c.ok ? '' : 'bad', lines[i])));
    }
    showUndocks(r);
    showFlightButtons(r);
    showSaid(r);
    showGates(r);
  }

  // The ports, the FLIGHT app's panels and the gates' rooms change on their
  // own: read again when they do.
  const offs = [docking?.subscribe(() => refresh()), link?.subscribe(() => refresh())];
  const watch = new MutationObserver(() => refresh());
  watch.observe(flightHost, { subtree: true, childList: true, attributes: true, attributeFilter: ['disabled'] });
  refresh();
  paintScope();

  return {
    unmount() {
      gone = true;
      watch.disconnect();
      for (const off of offs) off?.();
      // An ask that still waits keeps its room on the line (gateLink.ts).
      if (station) station.unmount();
      else link?.want([]);
      wrap.remove();
    },
    update(dt) {
      station?.update(dt);
      readT += dt;
      scopeT += dt;
      if (reading && (reading.phase === 'fly' || reading.phase === 'docking' || reading.phase === 'free')) drift += dt;
      if (reading?.phase === 'docking' || reading?.phase === 'leaving') closing += dt;
      if (readT >= READ_EVERY_S) refresh();
      if (scopeT >= SCOPE_EVERY_S) {
        scopeT = 0;
        paintScope();
      }
    },
    paintTube(tubeCtx, rect) {
      const r = reading;
      if (!r) return;
      if (station) {
        paintLinesApp([r.title, ...station.lines()])(tubeCtx, rect);
        return;
      }
      const words = 24;
      paintDockScope(tubeCtx, { x: rect.x, y: rect.y, w: rect.w, h: rect.h - words }, scopeView(r, Date.now()));
      const max = Math.floor((rect.w - 8) / PIXEL_ADVANCE);
      drawPixelText(tubeCtx, fitPixelText(r.title, max), rect.x + 4, rect.y + rect.h - words + 2, AMBER.white);
      drawPixelText(tubeCtx, fitPixelText(r.sub, max), rect.x + 4, rect.y + rect.h - words + 13, AMBER.hot);
    },
  };
}
