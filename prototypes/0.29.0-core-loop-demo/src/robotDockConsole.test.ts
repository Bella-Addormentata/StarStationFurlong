/**
 * 🤖 The robot dock's console (devices.ts createRobotDockUI): each press asks
 * again for the right to program the robot, which may have gone since the
 * screen was drawn. ⛏️ And a mining robot's: the ore out of its hopper.
 */
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import * as Y from 'yjs';
import { setRoomStateArrivedCheck } from './croupier';
import { bindCratesDoc, noteCrateCount, writeCrate } from './cratesDoc';
import { cargoLeft, createRobotDockUI, tendMiners, watchMiners } from './devices';
import { bindDoorsDoc, writeDoorPairing } from './doorsDoc';
import { bindFloorPlan, writeRoomDims } from './floorPlanDoc';
import { FURNITURE } from './furniture';
import { bindFurnitureDoc } from './furnitureDoc';
import { addMaterials, bindModuleBuildDoc, readRoomBuilds } from './moduleBuildDoc';
import { oreOf, oreTotal } from './ore';
import { bindOreDoc } from './oreDoc';
import { readPack } from './orePack';
import { bindRobotDigDoc, diggerAt, shipLoad, tendRobotDig } from './robotDigDoc';
import { ROBOT } from './recipes';
import { bindRobotDoc, isBeingBuilt, isBroken, leaveDockEmpty, madeOf, readRobotConfig, robotHome, robotsAtDock, tendRobots, writeRobotConfig } from './robotDoc';
import { bindShipDoc, writeFlightRecord } from './shipDoc';
import { piecesFor } from './skills';
import { skillLevel } from './skillsHere';
import { DEFAULT_STATIONS, setStationDirectory } from './stationDirectory';
import { siteAt } from './stations';
import { startVat } from './vatJob';

const NOON = 20_810 * 86_400_000 + 43_200_000;

/** As much of an element as the console asks for, and what it hears. */
let press: Record<string, () => void>;
let panel: { innerHTML: string };
/** The parts of it that are redrawn on their own, and a press in there. */
let work: { innerHTML: string };
let making: { innerHTML: string };
let pressIn: (dataset: Record<string, string>) => void;

beforeEach(() => {
  for (const bind of [bindRobotDoc, bindShipDoc, bindDoorsDoc]) bind(new Y.Doc());
  press = {};
  const button = (name: string, value = '1') => ({
    dataset: { [name]: value },
    addEventListener: (_: string, heard: () => void) => { press[name] = heard; },
  });
  [work, making] = [0, 1].map(() => ({ innerHTML: '', style: {} }));
  let all = '';
  const drawn = {
    // Drawn as a whole, those parts are new and empty.
    get innerHTML() { return all; },
    set innerHTML(html: string) { [all, work.innerHTML, making.innerHTML] = [html, '', '']; },
    style: {}, remove: () => {},
    addEventListener: (_: string, heard: (e: unknown) => void) => {
      pressIn = (dataset) => heard({ stopPropagation: () => {}, target: { closest: () => ({ dataset }) } });
    },
    querySelector: (what: string) => (what === '[data-park]' ? button('park') : what === '[data-work]' ? work : what === '[data-making]' ? making : null),
    querySelectorAll: (what: string) =>
      what === '[data-routine]' ? [button('routine', 'idle')] : what === '[data-add]' ? [button('add', 'say')] : [],
  };
  panel = drawn;
  vi.stubGlobal('document', { createElement: () => drawn });
});
afterEach(() => {
  setStationDirectory(null);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('🧬 has a button for a clone vat and one for a quad vat, for whoever may, and says why one can\'t be built', () => {
  const doc = new Y.Doc();
  for (const bind of [bindFloorPlan, bindFurnitureDoc, bindRobotDoc]) bind(doc);
  bindModuleBuildDoc(doc, 'home');
  writeRobotConfig('d1', { routine: 'build' });
  let may = true;
  let refusal: string | null = 'there is no free place for it';
  const open = (buildVat?: (quad: boolean) => string | null) => {
    const ui = createRobotDockUI({ itemId: 'd1', canEdit: () => may, buildVat });
    ui.mount({ appendChild: () => {} } as unknown as HTMLElement);
    return work.innerHTML.includes('data-build-vat');
  };
  // Before the first day there is none.
  expect(open()).toBe(false);
  const built: string[] = [];
  const buildVat = (quad: boolean) => (refusal ??= startVat('home', `site-${built.push('')}`, { x: 0, z: 0, rot: 0 }, quad));
  may = false;
  expect(open(buildVat)).toBe(false);
  may = true;
  expect(open(buildVat)).toBe(true);
  pressIn({ buildVat: 'one' });
  expect(panel.innerHTML).toContain("A clone vat can't be built: there is no free place for it");
  pressIn({ buildVat: 'quad' });
  expect(panel.innerHTML).toContain("A quad vat can't be built: there is no free place for it");
  expect(work.innerHTML).toContain('data-build-vat');
  refusal = null;
  pressIn({ buildVat: 'quad' });
  expect([built.length, panel.innerHTML.includes("can't be built"), work.innerHTML.includes('data-build-vat')]).toEqual([1, false, false]);
  expect(work.innerHTML).toContain('BUILDING a quad vat, 0%');
});

it('leaves the robot as it is once the right to program it is gone', () => {
  const [parked, before] = [{ routine: 'serve', parked: true }, { routine: 'serve' }] as const;
  let may = true;
  const ui = createRobotDockUI({ itemId: 'd1', canEdit: () => may });
  writeRobotConfig('d1', before);
  ui.mount({ appendChild: () => {} } as unknown as HTMLElement);
  press.park();
  expect(readRobotConfig('d1')).toEqual(parked);
  expect(panel.innerHTML).toContain('Program this dock');

  may = false; // with the screen open, and nothing to draw it again
  for (const name of ['park', 'routine', 'add']) press[name]();
  expect(readRobotConfig('d1')).toEqual(parked);
  expect(panel.innerHTML).toContain('Only the room owner can program this robot');
  ui.unmount();
});

it('🔌 is about one of the robots that share the dock, moves it and brings the others', () => {
  const doc = new Y.Doc();
  for (const bind of [bindFurnitureDoc, bindRobotDoc]) bind(doc);
  const room = [...FURNITURE];
  onTestFinished(() => { FURNITURE.splice(0, FURNITURE.length, ...room); });
  const docks = ['d1', 'd2'].map((id) => ({ id, kind: 'charging-dock' as const, pos: { x: 0, z: 0 }, rot: 0 as const, movable: true }));
  FURNITURE.splice(0, FURNITURE.length, ...docks);
  for (const dock of docks) doc.getMap('furniture').set(dock.id, { kind: dock.kind, x: 0, z: 0, rot: 0, movable: true });
  writeRobotConfig('d2', { routine: 'dig' });
  let may = false;
  const ui = createRobotDockUI({ itemId: 'd1', canEdit: () => may, roomInLine: () => 1 });
  ui.mount({ appendChild: () => {} } as unknown as HTMLElement);
  pressIn({ bringAll: '' });
  expect(robotsAtDock('d1'), 'only for whoever may').toEqual(['d1']);
  may = true;
  pressIn({ bringAll: '' });
  expect(robotsAtDock('d1')).toEqual(['d1', 'd2']);
  expect(panel.innerHTML).toContain('room for 1 robot in line');
  pressIn({ pickRobot: 'd2' });
  press.park();
  expect([readRobotConfig('d1'), readRobotConfig('d2')]).toEqual([null, { routine: 'dig', parked: true }]);
  pressIn({ sendAway: '' });
  expect([robotsAtDock('d1').length, panel.innerHTML.includes('PRESS AGAIN')]).toEqual([2, true]);
  pressIn({ moveTo: 'd2' });
  expect([robotsAtDock('d1'), robotsAtDock('d2'), panel.innerHTML.includes('PRESS AGAIN')]).toEqual([['d1'], ['d2'], false]);
  pressIn({ bringAll: '' });
  pressIn({ pickRobot: 'd1' });
  pressIn({ sendAway: '' });
  pressIn({ sendAway: '' });
  expect([robotsAtDock('d1'), robotHome('d1')]).toEqual([['d2'], null]);
  ui.unmount();
});

describe('🔧 a dock that builds robots', () => {
  /** 📈 One of a beginner comes out broken when this is under 0.3. */
  let luck = 0.9;
  const storage = new Map<string, string>();
  beforeEach(() => {
    luck = 0.9;
    storage.clear();
    vi.spyOn(Math, 'random').mockImplementation(() => luck);
    vi.stubGlobal('localStorage', { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => void storage.set(k, v), removeItem: (k: string) => void storage.delete(k) });
    return () => vi.restoreAllMocks();
  });
  const doc = () => {
    const room = new Y.Doc();
    for (const bind of [bindFloorPlan, bindFurnitureDoc, bindRobotDoc]) bind(room);
    bindModuleBuildDoc(room, 'home');
    leaveDockEmpty('d1');
    room.getMap('furniture').set('d1', { kind: 'charging-dock', x: 0, z: 0, rot: 0, movable: true });
    return room;
  };
  const open = (canEdit: () => boolean = () => true) => {
    const ui = createRobotDockUI({ itemId: 'd1', canEdit });
    ui.mount({ appendChild: () => {} } as unknown as HTMLElement);
    return ui;
  };
  const spare = () => readRoomBuilds().spare;

  it('has one built of the room\'s materials, which has a job by the time that it is ready', () => {
    vi.useFakeTimers({ now: NOON });
    doc();
    const ui = open();
    expect(panel.innerHTML).toContain('No robot charges here yet');
    expect(panel.innerHTML, 'there is no robot to program').not.toContain('ROUTINE');
    expect(making.innerHTML).toContain('The room is short of');
    pressIn({ buildRobot: '' }); // (as if somebody had used the materials since that was drawn)
    expect(panel.innerHTML).toContain("A robot can't be built: the room is short of 3 steel beams");
    addMaterials({ ...ROBOT.takes, beam: 5 });
    expect(making.innerHTML).toContain('BUILD A ROBOT</button>');
    pressIn({ buildRobot: '' });
    const [robot] = robotsAtDock('d1');
    expect([isBeingBuilt(robot), spare(), panel.innerHTML.includes("can't be built")]).toEqual([true, { beam: 2, plate: 0, insulation: 0, copper: 0 }, false]);
    expect(making.innerHTML).toContain('ROBOT 1: 0%, ready in 8 min');
    expect(panel.innerHTML).toContain('isn&apos;t ready yet. Pick now what it does then.');
    expect(panel.innerHTML, 'nothing to stop yet').not.toContain('data-park');
    press.routine();
    expect([readRobotConfig(robot), isBeingBuilt(robot)]).toEqual([{ routine: 'idle' }, true]);
    // It says how far it is without a word from the room.
    vi.advanceTimersByTime(4 * 60_000);
    expect(making.innerHTML).toContain('ROBOT 1: 50%, ready in 4 min');
    vi.advanceTimersByTime(4 * 60_000);
    tendRobots();
    expect([isBeingBuilt(robot), readRobotConfig(robot)]).toEqual([false, { routine: 'idle' }]);
    expect(panel.innerHTML).toContain('data-park');
    expect(making.innerHTML).not.toContain('ready in');
    ui.unmount();
  });

  it('📈 has a beginner’s come out broken at times, which somebody repairs, or takes apart', () => {
    vi.useFakeTimers({ now: NOON });
    doc();
    addMaterials({ ...ROBOT.takes, beam: 5, plate: 5, copper: 9 });
    let may = true;
    const ui = open(() => may);
    expect(making.innerHTML).toContain('30 in 100 come out broken');
    luck = 0.2;
    pressIn({ buildRobot: '' });
    const [robot] = robotsAtDock('d1');
    vi.advanceTimersByTime(7 * 60_000);
    tendRobots();
    // (Nobody is told before it is done.)
    expect([making.innerHTML.includes('came out broken'), panel.innerHTML.includes('⚠️')]).toEqual([false, false]);
    vi.advanceTimersByTime(60_000);
    tendRobots();
    expect([isBeingBuilt(robot), isBroken(madeOf(robot)!), spare()]).toEqual([true, true, { beam: 2, plate: 3, insulation: 0, copper: 5 }]);
    expect(making.innerHTML).toContain('ROBOT 1 came out broken');
    expect(panel.innerHTML).toContain('has to be repaired first. Pick now what it does then.');
    // A guest who isn't good at it can't, and one who is needs a pipe.
    may = false;
    pressIn({ repairRobot: robot });
    expect([isBroken(madeOf(robot)!), making.innerHTML.includes('data-repair-robot')]).toEqual([true, false]);
    storage.set('ssf-skills', JSON.stringify({ metalwork: 0, assembly: piecesFor(30), saved: 0 }));
    pressIn({ pickRobot: robot });
    expect(making.innerHTML).toContain('data-repair-robot');
    pressIn({ repairRobot: robot });
    expect([isBeingBuilt(robot), spare(), panel.innerHTML.includes('✅ It is whole again.')]).toEqual([false, { beam: 2, plate: 3, insulation: 0, copper: 4 }, true]);
    // (And not a second time.)
    pressIn({ repairRobot: robot });
    expect([spare().copper, panel.innerHTML.includes('whole again')]).toEqual([4, false]);

    // The owner, who is no good at it, pays with a third of what it takes, and learns from it.
    may = true;
    storage.clear();
    addMaterials(ROBOT.takes);
    pressIn({ buildRobot: '' });
    const other = robotsAtDock('d1')[1];
    vi.advanceTimersByTime(8 * 60_000);
    tendRobots();
    const before = spare();
    pressIn({ repairRobot: other });
    expect([isBeingBuilt(other), before, spare(), skillLevel('assembly')]).toEqual([false, { beam: 2, plate: 3, insulation: 0, copper: 4 }, { beam: 1, plate: 2, insulation: 0, copper: 3 }, 3]);

    // One that is taken apart instead gives back all but that.
    addMaterials(ROBOT.takes);
    pressIn({ buildRobot: '' });
    const third = robotsAtDock('d1')[2];
    vi.advanceTimersByTime(8 * 60_000);
    tendRobots();
    pressIn({ cancelRobot: third });
    expect([making.innerHTML.includes('ALL COMES BACK BUT 1 STEEL BEAM, 1 HULL PLATE AND 1 COPPER PIPE'), robotsAtDock('d1').length]).toEqual([true, 3]);
    pressIn({ cancelRobot: third });
    expect([robotsAtDock('d1').length, madeOf(third), spare()]).toEqual([2, null, { beam: 3, plate: 3, insulation: 1, copper: 6 }]);
    ui.unmount();
  });

  it('gives the materials back for one that is called off, or taken apart, each with a second press', () => {
    doc();
    addMaterials(ROBOT.takes);
    const ui = open();
    for (const [press, asks] of [['cancelRobot', () => making.innerHTML], ['sendAway', () => panel.innerHTML]] as const) {
      pressIn({ buildRobot: '' });
      const [robot] = robotsAtDock('d1');
      if (press === 'sendAway') tendRobots(Date.now() + 8 * 60_000 + 1);
      expect(spare().beam).toBe(0);
      pressIn({ [press]: robot });
      expect([asks().includes('PRESS AGAIN'), robotsAtDock('d1')], press).toEqual([true, [robot]]);
      pressIn({ [press]: robot });
      expect([robotsAtDock('d1'), madeOf(robot), spare()], press).toEqual([[], null, ROBOT.takes]);
    }
    expect(panel.innerHTML).toContain('No robot charges here yet');
    ui.unmount();
  });

  it('is only for whoever may program its robots, and asks that with each press', () => {
    doc();
    addMaterials(ROBOT.takes);
    let may = true;
    const ui = open(() => may);
    may = false;
    pressIn({ buildRobot: '' });
    expect([robotsAtDock('d1'), making.innerHTML]).toEqual([[], '']);
    may = true;
    pressIn({ buildRobot: '' });
    const [robot] = robotsAtDock('d1');
    may = false;
    for (let i = 0; i < 2; i++) pressIn({ cancelRobot: robot });
    expect(robotsAtDock('d1')).toEqual([robot]);
    expect([making.innerHTML.includes('ROBOTS BEING BUILT'), making.innerHTML.includes('data-')]).toEqual([true, false]);
    ui.unmount();
  });
});

it('📦 offers to load ferries where one can dock, and says what a loader robot has there', () => {
  const shows = (routine: 'serve' | 'load', docks: number): [offers: boolean, says: string] => {
    writeRobotConfig('d1', { routine });
    const loads = () => ({ gates: [1], docks, racks: 1, out: 0, ferries: [{ name: 'THE SHUTTLE', load: null }] });
    const ui = createRobotDockUI({ itemId: 'd1', canEdit: () => true, loads });
    ui.mount({ appendChild: () => {} } as unknown as HTMLElement);
    ui.unmount();
    return [panel.innerHTML.includes('📦 Loader'), panel.innerHTML + work.innerHTML];
  };
  expect(shows('serve', 0)[0], 'nothing docks in this module').toBe(false);
  const [offers, says] = shows('serve', 1);
  expect(offers).toBe(true);
  expect(says, 'it has another job').not.toContain('LOADING FERRIES');
  expect(shows('load', 0)[0], 'what it does stays there').toBe(true);
  expect(shows('load', 1)[1]).toMatch(/LOADING FERRIES.*THE SHUTTLE/s);
});

it('leaves all else a robot is set to as it is while its script is edited', () => {
  writeRobotConfig('d1', { routine: 'custom', ore: 'iron', parked: true });
  const ui = createRobotDockUI({ itemId: 'd1', canEdit: () => true });
  ui.mount({ appendChild: () => {} } as unknown as HTMLElement);
  press.add();
  const { script, ...rest } = readRobotConfig('d1')!;
  expect([script?.length, rest]).toEqual([1, { routine: 'custom', ore: 'iron', parked: true }]);
  ui.unmount();
});

it('has a mining robot written down where its ship is, once the room is all here', () => {
  const ship = new Y.Doc();
  for (const bind of [bindRobotDoc, bindOreDoc, bindRobotDigDoc]) bind(ship);
  const off = watchMiners();
  ship.getMap('furniture').set('d1', { kind: 'charging-dock', x: 0, z: 0, rot: 0, movable: true });
  setRoomStateArrivedCheck(() => false);
  writeRobotConfig('d1', { routine: 'dig' });
  expect(diggerAt('d1')).toBeNull();
  setRoomStateArrivedCheck(() => true);
  tendMiners();
  expect(diggerAt('d1')?.doing).toBe('away'); // the ship is at a station
  off();
});

/** A ship that has lain at the Silent Ring for ten minutes with a robot digging,
 *  and what it dug. */
function atRingTenMinutes() {
  vi.useFakeTimers({ toFake: ['Date'], now: NOON });
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} });
  const ship = new Y.Doc();
  for (const bind of [bindRobotDoc, bindOreDoc, bindRobotDigDoc, bindShipDoc, bindDoorsDoc, bindFloorPlan]) bind(ship);
  writeFlightRecord({ status: 'docked', locationId: RING });
  ship.getMap('furniture').set('d1', { kind: 'charging-dock', x: 0, z: 0, rot: 0, movable: true });
  writeRobotConfig('d1', { routine: 'dig' });
  tendMiners();
  vi.setSystemTime(NOON + 10 * 60_000);
  const { got } = diggerAt('d1')!.robot;
  expect(oreTotal(got)).toBe(10);
  return { ship, got };
}
const RING = siteAt('ring', 'planet-sovereign');
const HOME = DEFAULT_STATIONS[0].id;
const flightHome = () => ({ status: 'in-flight', locationId: RING, destinationId: HOME, departedAt: Date.now(), etaAt: Date.now() + 90_000 }) as const;

it.each(['flies home', 'is docked by hand'])('has its mining robots written down in the moment the ship %s, though the player leaves right after', (how) => {
  const { got } = atRingTenMinutes();
  const off = watchMiners();
  if (how === 'flies home') writeFlightRecord(flightHome());
  else {
    setStationDirectory({ stations: () => DEFAULT_STATIONS, here: () => HOME });
    writeDoorPairing('north', '#room=station', { transient: true });
  }
  off();
  vi.setSystemTime(NOON + 60 * 60_000);
  expect(diggerAt('d1')).toMatchObject({ doing: 'away', robot: { got } });
});

it('has its mining robots go by the ship\'s new size from the moment that is changed, though the player leaves right after', () => {
  atRingTenMinutes();
  const off = watchMiners();
  writeRoomDims(1, 1);
  off();
  vi.setSystemTime(NOON + 60 * 60_000);
  expect(diggerAt('d1')?.doing).toBe('laden');
  expect(shipLoad()).toEqual({ robots: 1, units: 25, crates: 0, parts: 0, limit: 25 });
});

it('counts what is in the crates aboard with the robots’ ore, from the moment something is put into one', () => {
  const { ship } = atRingTenMinutes();
  bindCratesDoc(ship);
  bindFurnitureDoc(ship);
  const off = watchMiners();
  writeCrate('crate-a', { by: { key: 'ann-key', name: 'Ann' }, at: 1, opens: [] });
  expect(cargoLeft()).toBe(Infinity); // in a module that is no ship
  const fitted = (['helm-console', 'engine-block', 'fuel-tank'] as const).map((kind) => ({ id: kind, kind, pos: { x: 0, z: 0 }, rot: 0 as const, movable: true }));
  FURNITURE.push(...fitted);
  onTestFinished(() => { FURNITURE.splice(FURNITURE.length - fitted.length); });
  expect(cargoLeft()).toBe(90);
  noteCrateCount('crate-a', 'p', { in: oreOf({ iron: 50, silica: 30 }), out: oreOf({ iron: 5 }) });
  off();
  expect([shipLoad(), cargoLeft()]).toEqual([{ robots: 1, units: 85, crates: 75, parts: 0, limit: 100 }, 15]);
  // The robot goes on for as long as there is room beside them.
  vi.setSystemTime(NOON + 60 * 60_000);
  expect([diggerAt('d1')?.doing, shipLoad().units, cargoLeft()]).toEqual(['laden', 100, 0]);
});

it('counts the building materials aboard, too, from the moment there are more or fewer of them', () => {
  const { ship } = atRingTenMinutes();
  bindModuleBuildDoc(ship, 'ship');
  const off = watchMiners();
  addMaterials({ beam: 40, plate: 30, insulation: 5, copper: 0 });
  off();
  expect(shipLoad()).toEqual({ robots: 1, units: 85, crates: 0, parts: 75, limit: 100 });
  vi.setSystemTime(NOON + 60 * 60_000);
  expect([diggerAt('d1')?.doing, shipLoad().units]).toEqual(['laden', 100]);
});

it('leaves a flight home to the game that began it, for a second', () => {
  const { ship, got } = atRingTenMinutes();
  const theirs = new Y.Doc();
  Y.applyUpdate(theirs, Y.encodeStateAsUpdate(ship));
  theirs.getMap('ship').set('flight', flightHome());
  const written = ship.getMap('oreRobots').toJSON();
  const off = watchMiners();
  Y.applyUpdate(ship, Y.encodeStateAsUpdate(theirs));
  expect(ship.getMap('oreRobots').toJSON()).toEqual(written);
  off();
  tendMiners(); // the watch, as an older game writes none
  vi.setSystemTime(NOON + 60 * 60_000);
  expect(diggerAt('d1')).toMatchObject({ doing: 'away', robot: { got } });
});

it('starts and stops a mining robot at once, and gives its ore to the owner alone', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOON });
  const store = new Map<string, string>();
  let full = false;
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (full) throw new Error('quota');
      store.set(k, v);
    },
  });
  const ship = new Y.Doc();
  for (const bind of [bindRobotDoc, bindOreDoc, bindRobotDigDoc]) bind(ship);
  const off = watchMiners();
  ship.getMap('furniture').set('d1', { kind: 'charging-dock', x: 0, z: 0, rot: 0, movable: true });
  let may = true;
  const ui = createRobotDockUI({ itemId: 'd1', canEdit: () => may });
  ui.mount({ appendChild: () => {} } as unknown as HTMLElement);
  expect(work.innerHTML).toBe('');
  writeRobotConfig('d1', { routine: 'dig' });
  tendRobotDig({ site: 'ring' });
  expect(work.innerHTML).toContain('a unit a minute');
  expect(work.innerHTML).toContain('Hopper: 0 of 50, full in about 50 min.');
  expect(work.innerHTML).toContain('Ship: 0 of 100 units, all hoppers together.');
  pressIn({ digOre: 'iron' });
  expect(readRobotConfig('d1')).toEqual({ routine: 'dig', ore: 'iron' });
  tendRobotDig({ site: 'ring' }); // the console's own word is that this ship is at a station
  vi.setSystemTime(NOON + 12 * 60_000);
  press.park();
  expect(readRobotConfig('d1')).toEqual({ routine: 'dig', ore: 'iron', parked: true });
  vi.setSystemTime(NOON + 60 * 60_000);
  expect(diggerAt('d1')).toMatchObject({ doing: 'idle', ore: oreOf({ iron: 12 }) });

  // Set to something else, it still has the ore.
  press.routine();
  expect(work.innerHTML).toContain('It has ore in its hopper from when it was mining.');
  may = false;
  pressIn({ takeOre: 'iron' });
  pressIn({ digOre: '' });
  await Promise.resolve();
  expect([readPack().iron, readRobotConfig('d1')?.ore]).toEqual([0, 'iron']);
  may = true;
  setRoomStateArrivedCheck(() => false);
  pressIn({ takeOre: 'iron' });
  await vi.waitFor(() => expect(panel.innerHTML).toContain('This room is still coming in'));
  setRoomStateArrivedCheck(() => true);
  full = true;
  pressIn({ takeOre: 'iron' });
  await vi.waitFor(() => expect(panel.innerHTML).toContain('so the ore stays in the hopper'));
  expect(diggerAt('d1')?.ore.iron).toBe(12);
  full = false;
  pressIn({ takeOre: 'iron' });
  await vi.waitFor(() => expect(readPack().iron).toBe(12));
  expect(work.innerHTML).toBe('');
  pressIn({ digOre: '' });
  expect(readRobotConfig('d1')).toEqual({ routine: 'idle', parked: true });
  ui.unmount();
  off();
});
