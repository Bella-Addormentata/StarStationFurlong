// devices.ts tests: what the HELM console (createHelmUI) shows a commander,
// and what one render reads to show it. The panel is only a string of
// markup, so a stand-in for the little of the DOM render() touches is
// enough; DEPART is clicked through the listener render() wired to it.

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { FURNITURE } from './furniture';
import type { FurnitureItem } from './furniture';
import { dockChain } from './adapter';
import { classifyDockPort } from './dockRules';
import { bindDoorLayoutDoc, seedDoorLayoutEmpty, seedDoorLayoutSingle } from './doorLayoutDoc';
import {
  bindDoorsDoc, buildDoorPairing, buildDoorTombstone, readDoor, writeDoorPairing, writeDoorRecordTo,
  type DoorRecord,
} from './doorsDoc';
import { bindExteriorDoc, putOnHull } from './exteriorDoc';
import type { HullTank } from './hullTank';
import { bindIceFuelDoc, noteIceFuel } from './iceFuelDoc';
import { noMaterials } from './moduleBuild';
import { bindOreDoc } from './oreDoc';
import { bindRobotDigDoc, tendRobotDig } from './robotDigDoc';
import { bindRobotDoc, writeRobotConfig } from './robotDoc';
import {
  CAST_OFF_HOLD_MS, bindShipDoc, readCastOffHold, readFlightRecord, readFuelLevel, setFuelDrawMeter, writeFlightRecord, writeFuelLevel,
  writeRestPlace,
} from './shipDoc';
import { installRouteFlight, readRouteCheckpoints, readRouteFlight, type RouteStop } from './shipRoute';
import { startRouteFromHelm } from './helmRoute';
import {
  DEFAULT_STATIONS, TRAVEL_MS_MIN, adriftAt, directoryFromStationRecords, setStationDirectory, setStationRoomCheck,
} from './stationDirectory';
import { BURN_MS, MAX_LOG, TRIM_FUEL, bindStationKeepingDoc, isBurnLogFull, readFuelDrawn } from './stationKeeping';
import { harvestIntoAtlas } from './stationAtlas';
import { DEFAULT_PLANET_ID, listStations, registerStation, setStationRoomSource, siteAt } from './stations';
import type { HelmDockingDeps } from './devices';

// devices.ts hangs debug handles on window as it loads.
vi.stubGlobal('window', { addEventListener: () => {}, removeEventListener: () => {} });
let createHelmUI: typeof import('./devices').createHelmUI;
let noteShipArrival: typeof import('./devices').noteShipArrival;
let clearShipArrivalNote: typeof import('./devices').clearShipArrivalNote;
beforeAll(async () => {
  ({ createHelmUI, noteShipArrival, clearShipArrivalNote } = await import('./devices'));
  vi.stubGlobal('document', { activeElement: null, createElement: () => (panel = fakePanel()) });
});

/** The helm's panel: its markup as a string. An element exists when its id
 *  is in the markup, and the listeners render() wires are kept by selector,
 *  so a test can click them. `inPlace`: what was written into the parts of the
 *  fuel gauges since, by their names. */
function fakePanel() {
  const wired = new Map<string, () => void>();
  const inPlace: Record<string, { textContent: string; style: { width?: string } }> = {};
  const gaugePart = (name: string) => (p.innerHTML.includes(`data-helm-fuel="${name}"`) ? (inPlace[name] ??= { textContent: '', style: {} }) : null);
  const p = {
    id: '',
    style: { cssText: '' },
    innerHTML: '',
    addEventListener: () => {},
    contains: () => false,
    remove: () => {},
    querySelectorAll: () => [],
    querySelector: (sel: string): unknown => sel.startsWith('[data-helm-fuel=') ? gaugePart(sel.slice(17, -2))
      : p.innerHTML.includes(`id="${sel.slice(1)}"`)
        ? { addEventListener: (_type: string, fn: () => void) => { wired.set(sel, fn); }, getContext: () => null }
        : null,
    click: (sel: string) => wired.get(sel)?.(),
    inPlace,
  };
  return p;
}
let panel: ReturnType<typeof fakePanel>;

/** Open the helm (it renders once), hand its panel to `use`, close it. */
function withHelm<T>(use: (p: typeof panel) => T, docking?: HelmDockingDeps): T {
  const ui = createHelmUI(docking);
  ui.mount({ appendChild: () => {} } as unknown as HTMLElement);
  try {
    return use(panel);
  } finally {
    ui.unmount();
  }
}
const renderHelm = (docking?: HelmDockingDeps) => withHelm((p) => p.innerHTML, docking);
const departDisabled = (html: string) => html.includes('id="helm-depart-btn" disabled');

const STATION_CORE = 'ssf://room#room=station-core';
const VISITOR = 'ssf://room#room=visitor';
const JUNK = 'ssf://room#room=junk';

/** doorsDoc's read cap (MAX_PAIRINGS): its snapshot keeps the first 64 valid
 *  records, in the order they were written. */
const READ_CAP = 64;

const fitting = (kind: string): FurnitureItem =>
  ({ id: kind, kind: kind as FurnitureItem['kind'], pos: { x: 0, z: 0 }, rot: 0, movable: true });
let saved: FurnitureItem[] = [];
let doc: Y.Doc;

// Saved station records live in localStorage.
let store = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => { store.set(k, v); },
  removeItem: (k: string) => { store.delete(k); },
  clear: () => { store.clear(); },
};

/** A peer's flood: READ_CAP valid records, written ahead of anything real. */
function flood(record: DoorRecord): void {
  for (let i = 0; i < READ_CAP; i++) writeDoorRecordTo(doc, `d:flood-${i}`, record);
}

/** A visiting ship's dock: a guest berth, never structure. */
const DOCKED = { segments: dockChain(), transient: true, dockedAt: 1000 };

beforeEach(() => {
  // A fitted ship, tanks full, docked at home (the static table).
  saved = FURNITURE.splice(0, FURNITURE.length, fitting('engine-block'), fitting('fuel-tank'), fitting('helm-console'));
  doc = new Y.Doc();
  bindShipDoc(doc);
  bindDoorsDoc(doc);
  bindDoorLayoutDoc(doc); // unseeded: the four default doors
  writeFuelLevel(100, 100);
});
afterEach(() => {
  FURNITURE.splice(0, FURNITURE.length, ...saved);
  setStationDirectory(null);
  setStationRoomCheck(null);
  setStationRoomSource(() => '');
  store = new Map();
  clearShipArrivalNote();
});

describe('the helm, its doors map flooded past the read cap', () => {
  it('still refuses DEPART for a gangway on one of the default doors', () => {
    // The flood alone never stops a departure.
    flood(buildDoorPairing(JUNK, { transient: true }));
    expect(departDisabled(renderHelm())).toBe(false);
    writeDoorPairing('north', STATION_CORE);
    const html = renderHelm();
    expect(html).toContain('1 permanent link — cannot fly');
    expect(departDisabled(html)).toBe(true);
    // The status says what holds it too, never how to depart.
    expect(html).toContain('ALL SYSTEMS FITTED — but this module is chained to 1 permanent connector');
    expect(html).not.toContain('Pick a destination and DEPART');
  });

  it('still refuses DEPART for a gangway on a placed door', () => {
    seedDoorLayoutSingle('x+', 0, 'd:gangway');
    flood(buildDoorPairing(JUNK, { transient: true }));
    writeDoorPairing('d:gangway', STATION_CORE);
    const html = renderHelm();
    expect(html).toContain('1 permanent link — cannot fly');
    expect(departDisabled(html)).toBe(true);
  });

  it("releases a real door's dock at DEPART", async () => {
    vi.useFakeTimers();
    try {
      flood(buildDoorPairing(JUNK, { transient: true }));
      writeDoorPairing('north', VISITOR, DOCKED);
      withHelm((p) => p.click('#helm-depart-btn'));
      // DEPART casts off first, under the shared cast-off hold, and departs
      // once every berth has let go (each a tombstone of its release).
      await vi.advanceTimersByTimeAsync(5_000);
      expect(readFlightRecord().status).toBe('in-flight');
      expect(readDoor('north')).toMatchObject({ paired: false, retiredAddress: VISITOR });
      // The flood's pairings, on doors the room lacks, went with it.
      expect(readDoor('d:flood-0')).toMatchObject({ paired: false, retiredAddress: JUNK });
    } finally {
      vi.useRealTimers();
    }
  });

  it('still sees a live dock on a real door, and so where the ship is', () => {
    // The docks lead into High Orbit; the flight record still says home.
    setStationDirectory({ stations: () => DEFAULT_STATIONS, here: () => 'high-orbit' });
    flood(buildDoorTombstone(JUNK));
    writeDoorPairing('north', VISITOR, DOCKED);
    expect(renderHelm()).toContain('LOCATION</span><span>High Orbit</span>');
  });
});

describe('the helm, on doors the room does not have', () => {
  it('never counts a gangway or a dock on a door the room does not have', () => {
    // A doorless room (its owner removed every door): no record holds it.
    seedDoorLayoutEmpty();
    writeDoorPairing('d:ghost', STATION_CORE);
    writeDoorPairing('north', STATION_CORE);
    const html = renderHelm();
    expect(departDisabled(html)).toBe(false);
    expect(html).not.toContain('permanent link');
    // Nor is it docked anywhere: a dock on no door leads nowhere.
    setStationDirectory({ stations: () => DEFAULT_STATIONS, here: () => 'high-orbit' });
    writeDoorPairing('d:ghost-dock', VISITOR, DOCKED);
    expect(renderHelm()).not.toContain('LOCATION</span><span>High Orbit</span>');
  });
});

describe('one render of the helm', () => {
  it('reads the station list once, however many hops it plans', () => {
    // A full planet: sixteen stations, so fifteen hops to plan, and one each to
    // the moon and the Silent Ring.
    const records = Array.from({ length: 16 }, (_, i) => ({
      id: `st-${i}`, name: `ST ${i}`, planetId: 'planet-sovereign', orbitSlot: i, welcomeRoomId: `room-${i}`,
    }));
    let reads = 0;
    setStationDirectory(directoryFromStationRecords(() => { reads++; return records; }, () => undefined, () => null));
    const html = renderHelm();
    expect(reads).toBe(1);
    // …and still shows every hop it planned.
    expect(html.match(/<option /g)).toHaveLength(17);
    expect(html).toContain('Half Crown — 20 fuel · 60s flight');
    expect(html).toContain('The Silent Ring — 35 fuel · 90s flight');
    expect(html).not.toContain('no transfer from here');
    // Read afresh on the next render, never kept from the last.
    renderHelm();
    expect(reads).toBe(2);
  });
});

describe("a ship's mining robots", () => {
  afterEach(() => { vi.useRealTimers(); });

  it('are on its helm, with the ore they have of what it can carry, as they come and go and that comes in', () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'], now: 20_810.5 * 86_400_000 });
    for (const bind of [bindRobotDoc, bindOreDoc, bindRobotDigDoc]) bind(doc);
    doc.getMap('furniture').set('d1', { kind: 'charging-dock', x: 0, z: 0, rot: 0, movable: true });
    const set = (routine: 'dig' | 'idle'): void => {
      writeRobotConfig('d1', { routine });
      tendRobotDig({ site: 'ring' });
    };
    withHelm((p) => {
      const row = { innerHTML: '' };
      Object.assign(p, { querySelector: (sel: string) => (sel === '[data-helm-cargo]' && p.innerHTML.includes('data-helm-cargo') ? row : null) });
      expect(p.innerHTML).not.toContain('CARGO');
      set('dig');
      vi.advanceTimersByTime(1000);
      expect(p.innerHTML).toContain('1 robot mining · 0 of 100 units');
      set('idle');
      vi.advanceTimersByTime(1000);
      expect(p.innerHTML).not.toContain('CARGO');
      set('dig');
      vi.advanceTimersByTime(3 * 60_000);
      expect(row.innerHTML).toContain('1 robot mining · 3 of 100 units');
    });
  });
});

describe('🧊⛽ REFUEL at the helm, and ice at the Silent Ring from a day on', () => {
  const ICE = Date.UTC(2026, 11, 27);
  const CAP = 600;
  const clock = (now: number) => vi.useFakeTimers({ toFake: ['Date'], now });
  const button = (p: typeof panel) => {
    const [, off, label] = /id="helm-refuel-btn"( disabled)?[^>]*>([^<]*)</.exec(p.innerHTML)!;
    return `${label}${off ? ' (off)' : ''}`;
  };
  /** The button, what it says while it asks again, what it says after, and the
   *  fuel then. */
  const refuel = () => withHelm((p) => {
    const said = [button(p)];
    for (let press = 0; press < 2; press++) {
      p.click('#helm-refuel-btn');
      said.push(button(p));
    }
    return [...said, readFuelLevel(CAP)];
  });
  beforeEach(() => {
    for (let n = 1; n < CAP / 100; n++) FURNITURE.push(fitting('fuel-tank'));
    bindStationKeepingDoc(doc);
    bindIceFuelDoc(doc);
    writeFuelLevel(30, CAP);
  });
  afterEach(() => {
    vi.useRealTimers();
    setFuelDrawMeter('ice', null);
    setFuelDrawMeter('stationKeeping', null);
  });

  it('fills any tank until then', () => {
    clock(ICE - 1);
    expect(renderHelm()).not.toContain('ELECTROLYSIS');
    expect(refuel()).toEqual(['REFUEL', 'CONFIRM REFUEL', 'TANKS FULL (off)', 600]);
  });

  it('gives 100 from then on, and the helm says where more comes from', () => {
    clock(ICE);
    const more = 'An ELECTROLYSIS MACHINE in this module makes more, 20 out of each ice.';
    // ⛽ (Aboard a ship also that a station can do it: autoRefuel.ts.)
    const byStation = 'And a station of the same owner fills the ship up by itself, with AUTO-REFUEL on at its gate.';
    expect(renderHelm()).toContain(`🧊 REFUEL is free up to 100. ${more} ${byStation}`);
    setStationRoomCheck(() => 'lone-station');
    expect(renderHelm()).toContain(`🧊 REFUEL is free up to 100. ${more}</div>`);
    setStationRoomCheck(null);
    expect(refuel()).toEqual(['REFUEL', 'CONFIRM REFUEL', 'REFUEL IS FREE UP TO 100 (off)', 100]);
    expect(renderHelm()).toContain(`🧊 ${more}`); // (the button says the rest)
    noteIceFuel('ann', 500);
    expect(withHelm(button)).toBe('TANKS FULL (off)');
    expect(renderHelm()).not.toContain('ELECTROLYSIS');
  });

  it('fills one small tank as it always did', () => {
    clock(ICE);
    while (FURNITURE.filter((i) => i.kind === 'fuel-tank').length > 1) FURNITURE.pop();
    expect(renderHelm()).not.toContain('ELECTROLYSIS');
    expect(refuel()).toEqual(['REFUEL', 'CONFIRM REFUEL', 'TANKS FULL (off)', 100]);
  });

  it('asks no more once somebody put that much in, and never takes any out', () => {
    clock(ICE);
    withHelm((p) => {
      p.click('#helm-refuel-btn');
      expect(button(p)).toBe('CONFIRM REFUEL');
      noteIceFuel('ann', 240);
      expect(button(p)).toBe('REFUEL IS FREE UP TO 100 (off)');
    });
    expect(refuel()).toEqual([...Array(3).fill('REFUEL IS FREE UP TO 100 (off)'), 270]);
  });

  it('gives a ferry on its route as much, at a stop', () => {
    clock(ICE);
    const off = installRouteFlight({ capacity: () => CAP, clock: () => Date.now() });
    try {
      writeFlightRecord({ status: 'docked', locationId: 'st-0' });
      const stops = [0, 1].map((i): RouteStop => ({
        stationId: `st-${i}`, name: `Stop ${i}`, planetId: DEFAULT_PLANET_ID, orbitSlot: i,
        berth: { roomId: `room-${i}`, farDoor: 'x+', anyGate: true }, waitSecs: 60,
      }));
      const route = { stops, shape: 'backAndForth' as const, shipPort: 'x-', homeRefuel: true };
      expect(startRouteFromHelm({ route, now: ICE, startStop: 0, fuel: 40, capacity: CAP })).not.toBeNull();
      vi.setSystemTime(ICE + 1000);
      expect(refuel()).toEqual(['REFUEL', 'CONFIRM REFUEL', 'REFUEL IS FREE UP TO 100 (off)', 100]);
      expect(readRouteFlight(ICE + 1000)).toMatchObject({ status: 'docked', fuel: 100 });
    } finally {
      off();
    }
  });

  it('is there for a full log of trim burns, however much fuel there is', () => {
    clock(ICE);
    const full = MAX_LOG * TRIM_FUEL + CAP;
    for (let n = 0; n < full / 100; n++) FURNITURE.push(fitting('fuel-tank'));
    writeFuelLevel(full, full);
    doc.transact(() => {
      for (let i = 0; i < MAX_LOG; i++) {
        doc.getMap('stationKeeping').set(`burn:peer:${i}`, { planetId: DEFAULT_PLANET_ID, slot: 0, dir: 'ahead', at: ICE + i * BURN_MS, fuel: TRIM_FUEL });
      }
    });
    expect([isBurnLogFull(), readFuelDrawn()]).toEqual([true, MAX_LOG * TRIM_FUEL]);
    expect(refuel()).toEqual(['REFUEL', 'CONFIRM REFUEL', 'REFUEL IS FREE UP TO 100 (off)', CAP]);
    expect(isBurnLogFull()).toBe(false);
  });

  it('is what a hop beyond the fuel aboard is told to do, or to put ice in', () => {
    const far = (fuelCost: number) => setStationDirectory({
      stations: () => [DEFAULT_STATIONS[0], { id: 'far', name: 'FAR', planetId: DEFAULT_PLANET_ID, fuelCost, travelMs: TRAVEL_MS_MIN }],
    });
    const says = (now: number, fuelCost: number): string => {
      clock(now);
      far(fuelCost);
      return /Insufficient fuel — [^<]*/.exec(renderHelm())![0].trim();
    };
    const ice = 'REFUEL gives 100 at most. For more, put ice into an ELECTROLYSIS MACHINE in this module, and fit FUEL TANKs to hold it.';
    expect(says(ICE, 90)).toBe('Insufficient fuel — this hop needs 90, tanks hold 30. REFUEL first.');
    expect(says(ICE - 1, 160)).toBe('Insufficient fuel — this hop needs 160, tanks hold 30. REFUEL first.');
    expect(says(ICE, 160)).toBe(`Insufficient fuel — this hop needs 160, tanks hold 30. ${ice}`);
    expect(says(ICE - 1, 700)).toBe('Insufficient fuel — this hop needs 700, tanks hold 30. Fit more FUEL TANKs.');
  });
});

describe('⚗️ hydrogen and oxygen at the helm', () => {
  const mount = (side: HullTank['side'], kind?: HullTank['kind']) =>
    putOnHull(doc, { side, across: 3, long: 12, along: 0, ...(kind && { kind }), took: noMaterials(), job: `${side}@1` });
  /** Each gauge the panel has: its figures, and how far it is filled. */
  const gauges = (html: string): string[] =>
    [...html.matchAll(/data-helm-fuel="(\w+)-text"[^>]*>([^<]*)<[^]*?data-helm-fuel="\1-bar" style="width:(\d+%)/g)].map(([, id, says, full]) => `${id} ${says} ${full}`);
  const LINE = 'An engine burns as much of one as of the other.';
  const parts = (html: string) => /<span[^>]*>FUEL TANKS<\/span><span>(.*?)<\/span>\s*<\/div>/.exec(html)![1].replace(/<[^>]*>/g, '');
  beforeEach(() => bindExteriorDoc(doc));

  it('have no gauges of their own on a ship whose tanks are all for both', () => {
    mount('roof-neg');
    writeFuelLevel(1000, 2500);
    const html = renderHelm();
    expect([gauges(html), html.includes(LINE), parts(html)]).toEqual([['fuel 1,000 / 2,500 40%'], false, '✔ 1 × 100 + 1 × 2,400']);
  });

  it('have one each where a tank is for one of them alone', () => {
    mount('roof-neg', 'hydrogen');
    mount('roof-pos', 'oxygen');
    doc.getMap('ship').set('fuel', { level: 100, settled: { onTop: { hydrogen: 1125, oxygen: 4750 } } });
    const html = renderHelm();
    expect([gauges(html), html.includes(LINE), parts(html)]).toEqual([
      ['fuel 1,225 / 4,900 25%', 'hydrogen 1,225 / 4,900 25%', 'oxygen 4,850 / 9,700 50%'], true, '✔ 1 × 100, hydrogen 1 × 4,800, oxygen 1 × 9,600',
    ]);
  });

  it('hydrogen alone flies no ship', () => {
    FURNITURE.splice(FURNITURE.findIndex((i) => i.kind === 'fuel-tank'), 1);
    mount('roof-neg', 'hydrogen');
    const html = renderHelm();
    expect([gauges(html)[0], parts(html), html.includes('NOT SPACEWORTHY YET')]).toEqual(['fuel — NO TANK 0%', '✗ hydrogen 1 × 4,800', true]);
    mount('roof-pos', 'oxygen');
    const flies = renderHelm();
    // (The 100 it had went into the tank that was taken off.)
    expect([gauges(flies)[0], parts(flies), flies.includes('ALL SYSTEMS FITTED')]).toEqual(['fuel 100 / 4,800 2%', '✔ hydrogen 1 × 4,800, oxygen 1 × 9,600', true]);
  });

  it('are kept up in place while the ship flies free', () => {
    mount('roof-neg', 'hydrogen');
    mount('roof-pos', 'oxygen');
    writeFuelLevel(2450, 4900);
    writeFlightRecord({ status: 'free-flight', locationId: DEFAULT_STATIONS[0].id });
    withHelm((p) => {
      writeFuelLevel(2400, 4900); // (The first draws the panel anew.)
      const drawn = p.innerHTML;
      doc.getMap('ship').set('fuel', { level: 100, settled: { onTop: { hydrogen: 390, oxygen: 1840 } } });
      expect([p.innerHTML === drawn, p.inPlace]).toEqual([true, Object.fromEntries([
        ['fuel', '490 / 4,900', '10%'], ['hydrogen', '490 / 4,900', '10%'], ['oxygen', '1,940 / 9,700', '20%'],
      ].flatMap(([id, says, full]) => [
        [`${id}-text`, { textContent: says, style: { color: expect.any(String) } }],
        [`${id}-bar`, { textContent: '', style: { width: full, background: expect.any(String) } }],
      ]))]);
    });
  });
});

describe("the helm's arrival note", () => {
  it('names every reason no dock port could dock, not only a missing port', () => {
    noteShipArrival({ kind: 'none', stationName: 'High Orbit', reason: 'no-port' });
    const note = /Arrived at High Orbit — [^<]*/.exec(renderHelm())?.[0] ?? '';
    expect(note).toMatch(/fit/i);
    expect(note).toMatch(/busy/);
    expect(note).toMatch(/not yours/);
  });
});

describe("a fitted station room's helm", () => {
  /** A docking computer with one port, a visiting ship docked at it. */
  const shipDocked: HelmDockingDeps = {
    ports: () => [{
      doorId: 'north', label: 'DOOR 1', partnerName: 'VISITOR', canOperate: true, busy: false,
      state: classifyDockPort(buildDoorPairing(VISITOR, DOCKED)),
    }],
    connected: () => [],
    subscribe: () => () => {},
    undock: () => {},
    dock: () => {},
  };

  it("is placed at its own station, never at an empty ship record's default", () => {
    // A one-module station wearing ship fittings: its room is its station's,
    // as the holotable and the room resolver place it (followsFlightRecord).
    registerStation({ id: 'aris', name: 'ARIS', planetId: DEFAULT_PLANET_ID, orbitSlot: 3, welcomeRoomId: 'room-aris' });
    setStationRoomSource(() => 'room-aris');
    setStationDirectory({
      stations: () => [...DEFAULT_STATIONS, { id: 'aris', name: 'ARIS', planetId: DEFAULT_PLANET_ID, fuelCost: 0, travelMs: TRAVEL_MS_MIN }],
    });
    setStationRoomCheck(() => 'lone-station');
    const html = renderHelm();
    expect(html).toContain('LOCATION</span><span>ARIS</span>');
    expect(html).not.toContain('LOCATION</span><span>Furlong Station</span>');
  });

  it('says why it stays, as its DEPART line does, and never how to depart', () => {
    for (const why of ['lone-station', 'welcome-room'] as const) {
      setStationRoomCheck(() => why);
      for (const docking of [undefined, shipDocked]) {
        const html = renderHelm(docking);
        expect(departDisabled(html)).toBe(true);
        expect(html).not.toContain('Pick a destination and DEPART');
        expect(html).not.toContain('DEPART undocks it and flies');
        expect(html).toContain('ALL SYSTEMS FITTED — but this is the station\'s own room');
        expect(html).toContain('This is the station\'s own room');
      }
    }
  });
});

describe('🚏 the helm of a ferry that waits undocked at a stop', () => {
  it('names the stop its timetable has it at, and offers what lies beyond it', () => {
    vi.useFakeTimers();
    const t0 = Date.UTC(2026, 8, 27, 14, 0, 0);
    vi.setSystemTime(t0);
    const off = installRouteFlight({ capacity: () => 100, clock: () => Date.now() });
    try {
      registerStation({ id: 'aris', name: 'ARIS', planetId: DEFAULT_PLANET_ID, orbitSlot: 3, welcomeRoomId: 'room-aris' });
      setStationDirectory(directoryFromStationRecords(() => listStations(), () => undefined, () => null));
      const stop = (stationId: string): RouteStop => {
        const st = listStations().find(({ id }) => id === stationId)!;
        return {
          stationId, name: st.name, planetId: st.planetId, orbitSlot: st.orbitSlot,
          berth: { roomId: `room-${stationId}`, farDoor: 'x+', anyGate: true }, waitSecs: 60,
        };
      };
      writeFlightRecord({ status: 'docked', locationId: 'furlong-station' });
      const route = {
        stops: [stop('furlong-station'), stop('aris')], shape: 'backAndForth' as const, shipPort: 'x-', homeRefuel: true,
        robotDockId: 'dock-1',
      };
      expect(startRouteFromHelm({ route, now: t0, startStop: 0, fuel: 100, capacity: 100 })).not.toBeNull();
      const start = readRouteCheckpoints().find((e) => e.kind === 'start') as { departAt: number };
      // Cast off at Furlong as it left, which is what the ship's doc keeps of
      // where it rests: no berth at ARIS took it since.
      const home = listStations().find(({ id }) => id === 'furlong-station')!;
      expect(writeRestPlace({ at: adriftAt(home.planetId, home.orbitSlot, home.orbit), since: start.departAt })).toBe(true);
      vi.setSystemTime(start.departAt + 1000);
      expect(renderHelm()).toContain(`LOCATION</span><span>leaving ${home.name}</span>`);
      vi.setSystemTime(readRouteFlight(start.departAt + 1000)!.etaAt! + 30_000);
      expect(readRouteFlight(Date.now())).toMatchObject({ status: 'docked', locationId: 'aris' });
      const html = renderHelm();
      expect(html).toContain('LOCATION</span><span>ARIS</span>');
      expect(html).toContain(`<option value="furlong-station" selected>`);
    } finally {
      off();
      vi.useRealTimers();
    }
  });
});

describe("the route's own DEPART", () => {
  let off: (() => void) | null = null;
  afterEach(() => {
    off?.();
    off = null;
    vi.useRealTimers();
  });

  it('🚏 keeps its cast-off hold while a far room is slow to let a berth go, then flies the leg', async () => {
    vi.useFakeTimers();
    const t0 = Date.UTC(2026, 8, 27, 14, 0, 0);
    vi.setSystemTime(t0);
    off = installRouteFlight({ capacity: () => 100, clock: () => Date.now() });
    // A route people fly between two stops, started docked at the first.
    const stop = (i: number): RouteStop => ({
      stationId: `st-${i}`, name: `Stop ${i}`, planetId: 'planet-sovereign', orbitSlot: i,
      berth: { roomId: `room-${i}`, farDoor: 'x+', anyGate: true }, waitSecs: 60,
    });
    writeFlightRecord({ status: 'docked', locationId: 'st-0' });
    const route = { stops: [stop(0), stop(1)], shape: 'backAndForth' as const, shipPort: 'x-', homeRefuel: true };
    expect(startRouteFromHelm({ route, now: t0, startStop: 0, fuel: 100, capacity: 100 })).not.toBeNull();
    const start = readRouteCheckpoints().find((e) => e.kind === 'start') as { departAt: number };
    vi.setSystemTime(start.departAt - 10_000);
    // A legacy berth (a guest dock on a door that is no dock port) whose far
    // room answers only after the hold would have run out unrenewed.
    writeDoorPairing('north', VISITOR, DOCKED);
    const asked: Array<[string, number]> = [];
    const docking: HelmDockingDeps = {
      ports: () => [],
      connected: () => [],
      subscribe: () => () => {},
      undock: () => true,
      dock: () => true,
      releaseAllowed: (doorId, at) => {
        asked.push([doorId, at]);
        return new Promise((resolve) => setTimeout(() => resolve(true), CAST_OFF_HOLD_MS + 10_000));
      },
    };
    withHelm((p) => {
      // DEPART on the picker's route stop is the route's own.
      expect(p.innerHTML).toContain('DEPART FOR STOP 1');
      p.click('#helm-depart-btn');
    }, docking);
    await vi.advanceTimersByTimeAsync(CAST_OFF_HOLD_MS + 15_000);
    // Asked once, at the one release moment the berth's tombstone takes too.
    expect(asked).toEqual([['north', expect.any(Number)]]);
    expect(readDoor('north')).toMatchObject({ paired: false, retiredAddress: VISITOR, dock: { undockedAt: asked[0][1] } });
    expect(readFlightRecord()).toMatchObject({ status: 'in-flight', locationId: 'st-0', destinationId: 'st-1' });
    expect(readRouteCheckpoints().some((e) => e.kind === 'go')).toBe(true);
    // Its hold is let go once it has flown.
    expect(readCastOffHold()).toBeNull();
  });
});

describe('⛏️ an outpost among the rocks', () => {
  const RING = siteAt('ring', DEFAULT_PLANET_ID);
  /** What this game knows of the module, as the game of somebody aboard told it. */
  const module = (roomId: string, name: string, rocks?: string | null) => harvestIntoAtlas({ roomId, name, doors: [], ...(rocks !== undefined && { rocks }) });
  const plan = () => [...renderHelm().matchAll(/<option value="([^"]*)"[^>]*>\s*([^<]*?)\s*<\/option>/g)].map(([, id, text]) => ({ id, text }));
  beforeEach(() => {
    setStationDirectory(directoryFromStationRecords(() => listStations(), () => undefined, () => null));
    writeFlightRecord({ status: 'docked', locationId: 'furlong-station' });
  });

  it('is listed in the flight plan where it is, and not in the orbit that it left', () => {
    module('module-mine', 'MINE ONE');
    expect(plan().map(({ text }) => text)).toEqual([expect.stringMatching(/^MINE ONE — \d+ fuel/), 'Half Crown — 20 fuel · 60s flight', 'The Silent Ring — 35 fuel · 90s flight']);
    module('module-mine', 'MINE ONE', RING);
    expect(plan().map(({ text }) => text)).toEqual(['Half Crown — 20 fuel · 60s flight', 'The Silent Ring (MINE ONE) — 35 fuel · 90s flight']);
    module('module-ore', 'ORE HOUSE', RING);
    expect(plan().at(-1)).toEqual({ id: RING, text: 'The Silent Ring (MINE ONE and ORE HOUSE) — 35 fuel · 90s flight' });
    module('module-pit', 'THE PIT', RING);
    expect(plan().at(-1)?.text).toBe('The Silent Ring (MINE ONE and 2 more) — 35 fuel · 90s flight');
    // They have flown home.
    for (const [roomId, name] of [['module-mine', 'MINE ONE'], ['module-ore', 'ORE HOUSE'], ['module-pit', 'THE PIT']]) module(roomId, name, null);
    expect(plan().map(({ text }) => text)).toEqual(expect.arrayContaining([expect.stringMatching(/^MINE ONE — /), 'The Silent Ring — 35 fuel · 90s flight']));
  });

  it('is named on arrival, with how to dock there; the ship itself is not', () => {
    writeFlightRecord({ status: 'docked', locationId: RING });
    noteShipArrival({ kind: 'rocks', at: RING });
    expect(renderHelm()).toContain('Arrived at The Silent Ring. The rocks are in reach of the ore cutter.<');
    module('module-mine', 'MINE ONE', RING);
    module('module-here', 'THE SHIP', RING);
    setStationRoomSource(() => 'module-here');
    noteShipArrival({ kind: 'rocks', at: RING });
    expect(renderHelm()).toContain('MINE ONE is parked here: to dock, pick it under KNOWN MODULE at one of the ship');
    module('module-ore', 'ORE HOUSE', RING);
    noteShipArrival({ kind: 'rocks', at: RING });
    expect(renderHelm()).toContain('MINE ONE and ORE HOUSE are parked here: to dock, pick one under KNOWN MODULE');
  });
});
