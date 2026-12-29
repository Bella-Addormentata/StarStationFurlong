/**
 * 🛂 GATES, a station's helm's page (Dorkmo 2026-12-21: "Can visiting space
 * ship modules dock and undock? do we need docking work flows built into
 * flight deck computers?", and their pick of docking on both sides: this is
 * the station's). Every gate of the station in one place, where before each
 * had only its own door panel: who is docked, who may dock, and the ships
 * that ask, with APPROVE and REFUSE.
 *
 * One component, shown in two places: the GATES tab of a station's helm
 * (stationHelm.ts) and the flight computer's DOCKING app aboard a station
 * (helmCrtDocking.ts). What it shows is worked out in stationGates.ts.
 *
 * A gate is set in its own room: the one the helm stands in, or another of
 * the station's over a background session (gateLink.ts), which takes a pass to
 * that room. Only a module's owner sets its gates, as at the door panel; a
 * pilot the flight computer's PIN let in may UNDOCK, as anywhere on the helm.
 */

import type { HelmDockingDeps } from './devices';
import { AMBER } from './crtDeskScreen';
import { ASK_ACT_WORDS, subscribeDockAsks, type AskAct } from './dockAsks';
import type { DockPortView } from './docking';
import { subscribeDoorPolicyRecords, type GateAccess } from './doorPolicy';
import { moduleName, ownsRoomIn } from './gateAsk';
import { helmGateLink, roomsLookedAt, type GateRoom } from './gateLink';
import { gateLabel } from './helmDocking';
import { berthPassFor } from './shipArrival';
import { shipDocHandle } from './shipDoc';
import { isBerthDoor, readAtlas } from './stationAtlas';
import { findStation, isKnownStation, withStationSnapshot } from './stationDirectory';
import {
  accessChoices,
  changeGateIn,
  changeSaid,
  gateLines,
  gateNow,
  gatesInAll,
  shipsAsking,
  stationGateRooms,
  stationGateRows,
  type GateChange,
  type StationGateRow,
} from './stationGates';
import { currentRoomId, currentStation } from './stations';

const READ_EVERY_S = 1;
/** How long what a button just did stays on the page. */
const SAID_MS = 12_000;

export interface StationGatesDeps {
  /** The helm's docking, for UNDOCK at its own room's gates (null: none). */
  docking: HelmDockingDeps | null;
  /** Does this player own the module the helm stands in? The door panel's
   *  own rule: also whoever a company lets build there. */
  ownsHere: () => boolean;
}

export interface StationGatesView {
  unmount(): void;
  update(dt: number): void;
  /** The gates, one line each, for the tube in the room. */
  lines(): string[];
}

/** The ships waiting for an answer at the gates of the room this helm is in:
 *  what the way to this page says beside its name. */
export function shipsAskingHere(): number {
  const doc = shipDocHandle()?.doc;
  return doc ? shipsAsking(doc, Date.now()) : 0;
}

const STYLE_ID = 'station-gates-styles';
const CSS = `
.sg { --sg-ink: #d4a84b; --sg-dim: rgba(212,168,75,0.65); --sg-hot: #ffb300; --sg-on: #120801; --sg-edge: rgba(212,168,75,0.4);
  --sg-hair: rgba(212,168,75,0.16); --sg-ok: #00e676; --sg-bad: #ff8a80; --sg-round: 6px; --sg-line: 1px;
  display: flex; flex-direction: column; gap: 0.6em; color: var(--sg-ink); font-size: 11px; line-height: 1.4; }
.sg.sg-crt { --sg-ink: ${AMBER.hot}; --sg-dim: ${AMBER.mid}; --sg-hot: ${AMBER.white}; --sg-on: ${AMBER.black}; --sg-edge: ${AMBER.mid};
  --sg-hair: ${AMBER.dim}; --sg-ok: ${AMBER.white}; --sg-bad: ${AMBER.hot}; --sg-round: 0; --sg-line: 2px;
  font-size: 20px; line-height: 1.2; text-transform: uppercase; }
.sg-head { display: flex; flex-wrap: wrap; align-items: center; gap: 0.4em 1em; }
.sg-sum { flex: 1; min-width: 12em; color: var(--sg-hot); }
.sg-dim { color: var(--sg-dim); }
.sg-gate { display: flex; flex-direction: column; gap: 0.5em; padding: 0.7em 0; border-top: var(--sg-line) solid var(--sg-hair); }
.sg-top { display: flex; flex-wrap: wrap; align-items: center; gap: 0.3em 0.9em; }
.sg-name { color: var(--sg-hot); font-weight: 800; }
.sg-now { flex: 1; min-width: 9em; text-align: right; overflow-wrap: anywhere; }
.sg-set, .sg-ask { display: flex; flex-wrap: wrap; align-items: center; gap: 0.4em; }
.sg-ask { padding-left: 0.7em; border-left: calc(2 * var(--sg-line)) solid var(--sg-hot); }
.sg-ask > span { flex: 1; min-width: 10em; color: var(--sg-hot); overflow-wrap: anywhere; }
.sg-btn { font: inherit; text-transform: inherit; padding: 0.3em 0.7em; cursor: pointer; background: transparent; color: var(--sg-ink);
  border: var(--sg-line) solid var(--sg-edge); border-radius: var(--sg-round); }
.sg-btn[data-ask="clear"] { color: var(--sg-ok); border-color: var(--sg-ok); }
.sg-btn[data-ask="refuse"], .sg-btn[data-ask="revoke"], .sg-undock { color: var(--sg-bad); }
.sg-btn.on, .sg-btn:hover:not(:disabled), .sg-btn:focus-visible { background: var(--sg-hot); border-color: var(--sg-hot); color: var(--sg-on); text-shadow: none; outline: none; }
.sg-btn:disabled { cursor: default; opacity: 0.45; }
.sg-btn.on:disabled { opacity: 0.8; }
.sg-said { color: var(--sg-hot); min-height: 1.4em; }
.sg-hint { color: var(--sg-dim); white-space: pre-line; }
.sg [hidden], .sg-hint:empty { display: none; }
`;

function ensureStyles(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = CSS;
  document.head.appendChild(style);
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

function button(cls = '', text = ''): HTMLButtonElement {
  const b = el('button', cls ? `sg-btn ${cls}` : 'sg-btn', text);
  b.type = 'button';
  return b;
}

function setText(e: HTMLElement, text: string): void {
  if (e.textContent !== text) e.textContent = text;
}

/** One reading of everything the page shows. */
interface Reading {
  rows: StationGateRow[];
  /** The station's other rooms with gates that this game can call. */
  rooms: GateRoom[];
  ports: DockPortView[];
}

interface AskEls {
  row: HTMLDivElement;
  text: HTMLSpanElement;
  btns: Map<AskAct, HTMLButtonElement>;
}

interface GateEls {
  row: HTMLDivElement;
  name: HTMLSpanElement;
  module: HTMLSpanElement;
  now: HTMLSpanElement;
  call: HTMLButtonElement;
  undock: HTMLButtonElement;
  set: HTMLDivElement;
  choices: Map<GateAccess, HTMLButtonElement>;
  asks: Map<string, AskEls>;
  note: HTMLDivElement;
}

/** Pages up now: the last one to go hangs up on the station's other rooms. */
let views = 0;

export function mountStationGates(host: HTMLElement, deps: StationGatesDeps, look: 'panel' | 'crt' = 'panel'): StationGatesView {
  ensureStyles();
  views++;
  const link = helmGateLink();
  const docOf = (roomId: string) => (roomId === currentRoomId() ? shipDocHandle()?.doc : link?.doc(roomId)) ?? null;

  const wrap = el('div', look === 'crt' ? 'sg sg-crt' : 'sg');
  const head = el('div', 'sg-head');
  const sum = el('span', 'sg-sum');
  sum.setAttribute('role', 'status');
  const line = el('span', 'sg-dim');
  const again = button('', 'CALL AGAIN');
  again.addEventListener('click', () => {
    link?.retry();
    refresh();
  });
  head.append(sum, line, again);
  const said = el('div', 'sg-said');
  said.setAttribute('role', 'status');
  const list = el('div');
  const hint = el('div', 'sg-hint');
  wrap.append(head, said, list, hint);
  host.append(wrap);

  const gateEls = new Map<string, GateEls>();
  /** Gates of another room whose change its node has not confirmed yet. */
  const sending = new Set<string>();
  /** The module last called from its gate: looked at ahead of the others. */
  let called = '';
  let reading: Reading = { rows: [], rooms: [], ports: [] };
  let flash: { text: string; until: number } | null = null;
  let readT = 0;
  let gone = false;

  const read = (): Reading => withStationSnapshot(() => {
    const st = currentStation();
    const here = currentRoomId();
    const ports = deps.docking?.ports() ?? [];
    const atlas = readAtlas();
    const o = {
      station: st && isKnownStation(st.id) ? findStation(st.id) : null,
      here,
      passFor: (roomId: string) => berthPassFor(roomId, ports),
    };
    return {
      ports,
      rooms: roomsLookedAt(stationGateRooms(o), called),
      rows: stationGateRows({
        ...o,
        docOf,
        nameOf: (roomId) => moduleName(roomId, atlas),
        partnerOf: (roomId, doorId) => {
          const door = atlas[roomId]?.doors[doorId];
          return door?.targetRoomId ? { roomId: door.targetRoomId, gangway: !isBerthDoor(door) } : null;
        },
        owns: (roomId, doc) => (roomId === here ? deps.ownsHere() : ownsRoomIn(doc, roomId)),
        now: Date.now(),
      }),
    };
  });

  const say = (text: string): void => {
    flash = { text, until: Date.now() + SAID_MS };
  };

  /** Make a change at a gate, as its row says now, in the gate's own room. */
  const change = (key: string, c: GateChange): void => {
    const row = read().rows.find((g) => g.key === key);
    if (!row || row.rights !== 'owner' || sending.has(key)) return;
    const make = (doc: Parameters<typeof changeGateIn>[0]) => changeGateIn(doc, row.doorId, c, Date.now());
    const unchanged = `Gate ${row.gate ?? '-'} could not be changed. Look again.`;
    if (row.here) {
      const doc = docOf(row.roomId);
      say(doc && make(doc) ? changeSaid(row, c) : unchanged);
    } else if (link) {
      sending.add(key);
      void link.write(row.roomId, make).then((sent) => {
        sending.delete(key);
        if (gone) return;
        say(sent ? changeSaid(row, c) : `${row.module} did not confirm the change at gate ${row.gate ?? '-'}. Try again in a moment.`);
        refresh();
      });
    }
    refresh();
  };

  const buildGate = (key: string): GateEls => {
    const e: GateEls = {
      row: el('div', 'sg-gate'),
      name: el('span', 'sg-name'),
      module: el('span', 'sg-dim'),
      now: el('span', 'sg-now'),
      call: button('', 'CALL'),
      undock: button('sg-undock', 'UNDOCK'),
      set: el('div', 'sg-set'),
      choices: new Map(),
      asks: new Map(),
      note: el('div', 'sg-dim'),
    };
    const top = el('div', 'sg-top');
    top.append(e.name, e.module, e.now, e.call, e.undock);
    e.set.setAttribute('role', 'group');
    e.call.title = 'Call the module this gate is in, to see it as it is now and to set it';
    e.call.addEventListener('click', () => {
      called = reading.rows.find((g) => g.key === key)?.roomId ?? called;
      refresh();
    });
    e.undock.addEventListener('click', () => {
      const row = reading.rows.find((g) => g.key === key);
      if (row?.here) deps.docking?.undock(row.doorId);
      refresh();
    });
    e.row.append(top, e.set, e.note);
    return e;
  };

  const showChoices = (e: GateEls, row: StationGateRow): void => {
    // 🏗️ Nor is there anything to set while robots are at a module there.
    e.set.hidden = row.rights !== 'owner' || !!row.building;
    if (e.set.hidden) return;
    e.set.setAttribute('aria-label', `Who may dock at gate ${row.gate ?? '-'}`);
    for (const c of accessChoices(row)) {
      let b = e.choices.get(c.access);
      if (!b) {
        b = button('', c.label);
        b.addEventListener('click', () => {
          // The ship to reserve it for may have changed since it was drawn.
          const now = reading.rows.find((g) => g.key === row.key);
          const pressed = now && accessChoices(now).find((x) => x.access === c.access);
          if (pressed?.enabled) change(row.key, { kind: 'access', access: pressed.access, ...(pressed.reservedFor ? { reservedFor: pressed.reservedFor } : {}) });
        });
        e.choices.set(c.access, b);
        e.set.append(b);
      }
      b.title = c.title;
      b.disabled = !c.enabled || sending.has(row.key);
      b.classList.toggle('on', c.on);
      b.setAttribute('aria-pressed', String(c.on));
    }
  };

  const showAsks = (e: GateEls, row: StationGateRow): void => {
    const asks = row.rights === 'owner' ? row.asks : [];
    for (const [ship, a] of [...e.asks]) {
      if (asks.some((x) => x.ask.ship === ship)) continue;
      a.row.remove();
      e.asks.delete(ship);
    }
    let above: Element = e.set;
    for (const { ask, text, acts } of asks) {
      let a = e.asks.get(ask.ship);
      if (!a) {
        a = { row: el('div', 'sg-ask'), text: el('span'), btns: new Map() };
        a.row.append(a.text);
        e.asks.set(ask.ship, a);
      }
      // A name is another player's own words: text, never markup.
      setText(a.text, text);
      for (const [act, b] of [...a.btns]) {
        if (acts.includes(act)) continue;
        b.remove();
        a.btns.delete(act);
      }
      for (const act of acts) {
        let b = a.btns.get(act);
        if (!b) {
          b = button('', ASK_ACT_WORDS[act]);
          b.dataset.ask = act;
          b.addEventListener('click', () => change(row.key, { kind: 'ask', act, ship: ask.ship, shipName: ask.shipName }));
          a.btns.set(act, b);
          a.row.append(b);
        }
        b.disabled = sending.has(row.key);
      }
      // Moved only out of a wrong place: a move takes the keyboard off its
      // buttons, and this runs every second.
      if (above.nextElementSibling !== a.row) above.after(a.row);
      above = a.row;
    }
  };

  const showGate = (e: GateEls, row: StationGateRow, port: DockPortView | undefined): void => {
    setText(e.name, gateLabel(row));
    setText(e.module, row.module);
    setText(e.now, `${gateNow(row)}${row.live ? '' : ' · as last heard'}`);
    // Off the line only because others are looked at.
    e.call.hidden = row.live || !row.reachable || !link || link.state(row.roomId) !== null;
    e.undock.hidden = !(port?.state.kind === 'docked' && port.canOperate);
    e.undock.disabled = port?.busy === true;
    showChoices(e, row);
    showAsks(e, row);
    // Another player answers here: that somebody asks is still worth knowing.
    const waiting = row.rights === 'not-yours' ? row.asks.filter((a) => a.ask.answer === undefined).length : 0;
    const note = port?.note ?? (waiting > 0 ? `${waiting} asking to dock: the module's owner answers.` : '');
    setText(e.note, note);
    e.note.hidden = note === '';
  };

  /** What cannot be done from here, and where it can. */
  const hints = (rows: readonly StationGateRow[]): string => {
    if (rows.length === 0) return 'No gate is known here. A gate is a door with a dock port: its door panel fits one with +DOCK.';
    const out: string[] = [];
    if (rows.some((g) => g.rights === 'not-yours')) out.push("Only a module's owner sets its gates.");
    if (rows.some((g) => !g.reachable)) out.push('A gate in a module you hold no pass to is only looked at here. Add the pass in ACCESS on your phone, or set it at its door panel.');
    if (rows.some((g) => !g.here && g.joined && !g.joined.gangway)) out.push("A ship at another module's gate is undocked at that gate's door panel, or from the ship.");
    return out.join('\n');
  };

  function refresh(): void {
    if (gone) return;
    readT = 0;
    reading = read();
    const { rows, rooms, ports } = reading;
    // Behind another app of the computer, a page leaves the line to whichever
    // is on show: two of them would hang up on each other's rooms.
    if (wrap.getClientRects().length > 0) link?.want(rooms);
    if (flash && Date.now() >= flash.until) flash = null;
    setText(sum, rows.length > 0 ? gatesInAll(rows) : 'No gates');
    const states = rooms.map((r) => link?.state(r.roomId) ?? null);
    const failed = states.includes('failed');
    setText(line, failed ? 'Some modules did not answer' : states.some((s) => s !== 'live') ? 'Calling the other modules…' : '');
    again.hidden = !failed;
    setText(said, flash?.text ?? '');
    said.hidden = !flash;

    const keys = new Set(rows.map((g) => g.key));
    for (const [key, e] of [...gateEls]) {
      if (keys.has(key)) continue;
      e.row.remove();
      gateEls.delete(key);
    }
    rows.forEach((row, i) => {
      let e = gateEls.get(row.key);
      if (!e) {
        e = buildGate(row.key);
        gateEls.set(row.key, e);
      }
      if (list.children[i] !== e.row) list.insertBefore(e.row, list.children[i] ?? null);
      showGate(e, row, row.here ? ports.find((p) => p.doorId === row.doorId) : undefined);
    });
    setText(hint, hints(rows));
  }

  const offs = [
    deps.docking?.subscribe(() => refresh()),
    link?.subscribe(() => refresh()),
    subscribeDockAsks(() => refresh()),
    subscribeDoorPolicyRecords(() => refresh()),
  ];
  refresh();

  return {
    unmount() {
      if (gone) return;
      gone = true;
      for (const off of offs) off?.();
      if (--views === 0) link?.want([]);
      wrap.remove();
    },
    update(dt) {
      readT += dt;
      if (readT >= READ_EVERY_S) refresh();
    },
    lines: () => gateLines(reading.rows),
  };
}
