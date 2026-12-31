/**
 * 🛢️ The hose hangs at the doors (docking.ts setHose, beyondOpenDoor): on the panel of whichever is
 * open, into the module that is behind that one. And the page keeps it going (main.ts).
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/** The panel of the doors, as far as the hose needs it. */
const page = vi.hoisted(() => {
  const g = globalThis as Record<string, unknown>;
  const pane = { style: { display: 'none' }, activeDoorId: undefined as string | undefined };
  const place = { innerHTML: '', contains: () => false, addEventListener: (_what: string, press: (e: unknown) => unknown) => { place.press = press; }, press: (_e: unknown): unknown => undefined };
  g.window = {
    __ssfRoomId: 'ship-room', addEventListener() {}, removeEventListener() {}, setInterval, clearInterval, setTimeout, clearTimeout,
    location: { search: '', hash: '' }, localStorage: { getItem: () => null, setItem() {} },
  };
  g.document = { activeElement: null, getElementById: (id: string) => ({ 'docking-control-pane': pane, 'docking-hose': place })[id] ?? null };
  return { pane, place, atlas: {} as Record<string, unknown> };
});
vi.mock('./stationAtlas', async (original) => ({ ...(await original<object>()), readAtlas: () => page.atlas }));

import * as THREE from 'three';
import * as Y from 'yjs';
import { dockChain } from './adapter';
import { DoorDockingPortSystem } from './docking';
import { bindDoorPolicy } from './doorPolicy';
import { bindDoorsDoc, buildDoorPairing, writeDoorPairing, writeDoorTombstone } from './doorsDoc';
import { bindShipDoc } from './shipDoc';

const seedOf = (roomId: string) => `ssf://room#room=${roomId}`;
const [SHIP, STATION] = ['ship-room', 'station-room'];
let docking: DoorDockingPortSystem;

/** The panel of this door is open. */
const open = (door: string | undefined): void => { Object.assign(page.pane, { activeDoorId: door, style: { display: door ? 'block' : 'none' } }); };
const dockTo = (room: string): void => writeDoorPairing('north', seedOf(room), buildDoorPairing(seedOf(room), { segments: dockChain(), farDoor: 'south', transient: true, dockedAt: 500 }));

beforeEach(() => {
  const doc = new Y.Doc();
  bindShipDoc(doc);
  bindDoorsDoc(doc);
  bindDoorPolicy(doc);
  page.atlas = { [SHIP]: { roomId: SHIP, name: 'Shuttle', doors: {} }, [STATION]: { roomId: STATION, name: 'Harbor', doors: {} } };
  docking = new DoorDockingPortSystem(new THREE.Group());
  open(undefined);
});

describe('what is behind the open door', () => {
  it('is the module that is docked there, for as long as it is', () => {
    expect(docking.beyondOpenDoor()).toBeNull();
    dockTo(STATION);
    expect(docking.beyondOpenDoor()).toBeNull();
    open('north');
    expect(docking.beyondOpenDoor()).toEqual({ roomId: STATION, address: seedOf(STATION), name: 'Harbor', joined: false });
    open('east');
    expect(docking.beyondOpenDoor()).toBeNull();
    open('north');
    writeDoorTombstone('north', seedOf(STATION), { undockedAt: 600 });
    expect(docking.beyondOpenDoor()).toBeNull();
  });

  it('is told apart from one that is joined for good', () => {
    dockTo(STATION);
    Object.assign(page.atlas[SHIP] as object, { doors: { north: { targetSeed: seedOf(STATION), targetRoomId: STATION, farDoor: 'south', segments: dockChain() } } });
    open('north');
    expect(docking.beyondOpenDoor()).toMatchObject({ roomId: STATION, joined: false });
    writeDoorPairing('north', seedOf(STATION), buildDoorPairing(seedOf(STATION), { farDoor: 'south' }));
    Object.assign(page.atlas[SHIP] as object, { doors: { north: { targetSeed: seedOf(STATION), targetRoomId: STATION, farDoor: 'south' } } });
    Object.assign(page.atlas[STATION] as object, { doors: { south: { targetSeed: seedOf(SHIP), targetRoomId: SHIP, farDoor: 'north' } } });
    expect(docking.beyondOpenDoor()).toMatchObject({ roomId: STATION, joined: true });
  });

  it('has a name for one that nobody here has heard of', () => {
    dockTo('module-new');
    open('north');
    expect(docking.beyondOpenDoor()).toMatchObject({ roomId: 'module-new', name: 'the other module', joined: false });
  });

  it('is nothing where it leads back here, or to what the robots take apart', () => {
    dockTo(SHIP);
    open('north');
    expect(docking.beyondOpenDoor()).toBeNull();
    dockTo(STATION);
    expect(docking.beyondOpenDoor()).not.toBeNull();
    vi.spyOn(docking, 'comingApart').mockReturnValue('north@1');
    expect(docking.beyondOpenDoor()).toBeNull();
  });
});

it('shows the hose on the panel, and brings it up to date', async () => {
  let says = 'HOSE';
  const pressed: string[] = [];
  docking.setHose({ html: () => says, press: (what) => { pressed.push(what); says = 'HELD'; } });
  expect(page.place.innerHTML).toBe('HOSE');
  await page.place.press({ stopPropagation: () => undefined, target: { closest: () => ({ getAttribute: () => 'open' }) } });
  expect([pressed, page.place.innerHTML]).toEqual([['open'], 'HELD']);
  says = 'SENT';
  docking.tendHose();
  expect(page.place.innerHTML).toBe('SENT');
});

describe('the page', () => {
  const main = readFileSync(fileURLToPath(new URL('./main.ts', import.meta.url)), 'utf8');
  const of = (name: string): string => main.slice(main.indexOf(`function ${name}(`)).split('\n}\n')[0];

  it('has each module say what its tanks have, once all that was poured is counted, and keeps the hose going', () => {
    expect(of('tellNextDoor')).toMatch(/\n  settleCo2\(\);\n  const door = \[\.\.\.readAllDoors\(\)\.values\(\)\]\.some\(\(\{ paired \}\) => paired\) \|\| hosesHere\(\)\.length > 0;\n/);
    // ⛽ (A ship may come to a gate of the station's as nobody is there: it goes by that, too.)
    expect(of('tellNextDoor')).toMatch(/\n  tellTanks\(door \|\| \(!flightCapable\(isShipReady\(\)\) && !!yjsSync && dockPortsIn\(yjsSync\.doc\)\.length > 0\), leaves\);$/);
    expect(of('tendBuilds')).toMatch(/\n    tellNextDoor\(\);\n    hose\.tend\(\);\n    world\?\.dockingSystem\?\.tendHose\(\);\n/);
    expect(of('wireAdapterTransit')).toContain('world.dockingSystem?.setHose(hose);');
  });

  it('has it said once more as its player leaves, while there is still a room to say it in', () => {
    const leaves = of('leaveRoomNow');
    expect(leaves).toMatch(/\n  try \{\n    if \(roomStateArrivedNow\(\)\) tellNextDoor\(true\);\n  \} catch \(err\) \{/);
    expect(leaves.indexOf('tellNextDoor(true)')).toBeLessThan(leaves.indexOf('yjsSync = null;'));
  });

  it('has a line for it that opens other rooms as the flight computer’s does, and is hung up with that', () => {
    expect(main).toMatch(/const hoseLink = createGateLink\(\{\n  open: \(address\) => \(roomSessionDeps \? openRoomSession\(roomSessionDeps, address\) : Promise\.resolve\(null\)\),\n  ship: \(\) => "",\n\}\);\nconst hose = createHoseUI\(\{\n  beyond: \(\) => world\?\.dockingSystem\?\.beyondOpenDoor\(\) \?\? null,\n  editsRoom: \(\) => canEditRoom\(\)\.ok,\n  link: hoseLink,\n\}\);/);
    expect(main).toMatch(/\n  gateLink\.wake\(\);[^\n]*\n  hoseLink\.wake\(\);\n/);
    expect(main).toMatch(/\n  gateLink\.close\(\);[^\n]*\n  hoseLink\.close\(\);/);
  });
});
