/**
 * 🧑‍🚀 Parts out of crates in one room are fitted by hand to a module that another builds (handFitHere.ts): each comes out of its crate, is that
 * room's, and is on the module, once, also where that room hears of it only later.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

const player = vi.hoisted(() => ({ me: { key: 'ann-key', name: 'Ann' } }));
vi.mock('./identity', () => ({ getPlayerId: () => player.me.name, getPlayerName: () => player.me.name }));
vi.mock('./keypair', () => ({ getIdentityPub: () => player.me.key, hasStoredIdentity: () => true }));
vi.mock('./armsTab', () => ({ hasArms: () => true }));

import { unitsOfSteps } from './buildUnits';
import { unitsOf, type SomeCargo } from './cargo';
import type { Named } from './crates';
import { bindCratesDoc, crateOf, noteCrateCount, writeCrate } from './cratesDoc';
import { settleCrates } from './cratesHere';
import { setRoomStateArrivedCheck } from './croupier';
import { bindFurnitureDoc } from './furnitureDoc';
import { goesAs, isMadeToFit } from './fitKinds';
import { fitPart, partsToTake, settleFits, sitesIn, unitsAt, type BuildSite } from './handFitHere';
import { noMaterials, type DoorBuild } from './moduleBuild';
import { addMaterials, bindModuleBuildDoc, cancelModuleBuild, finishModuleBuild, readRoomBuilds, roomBuildsIn, skipBuildStep, startModuleBuild } from './moduleBuildDoc';
import { buildSteps, moduleBill } from './moduleSize';
import { bindMovesDoc } from './movesDoc';
import { noOre } from './ore';
import { bindRobotDoc, writeRobotConfig } from './robotDoc';
import { writeFurnitureItem } from './furnitureDoc';
import { bindWarehouseDoc } from './warehouseDoc';

const [ann, bo] = ['Ann', 'Bo'].map((name): Named => ({ key: `${name.toLowerCase()}-key`, name }));
const stores = new Map<string, Map<string, string>>();
const T = 1_766_000_000_000;
const steps = buildSteps({ cols: 1, rows: 1 });
const units = unitsOfSteps(steps);
const JOB = 'module-a';
let [lock, hub] = [new Y.Doc(), new Y.Doc()];

function play(who: Named): void {
  player.me = who;
  if (!stores.has(who.key)) stores.set(who.key, new Map());
}
function enter(doc: Y.Doc, room = doc === lock ? 'lock' : 'hub'): void {
  bindFurnitureDoc(doc);
  bindModuleBuildDoc(doc, room);
  for (const bind of [bindCratesDoc, bindMovesDoc, bindWarehouseDoc, bindRobotDoc]) bind(doc);
}
let spots = 0;
function crateWith(id: string, by: Named, cargo: SomeCargo, opens: 'all' | Named[] = []): void {
  writeCrate(id, { by, at: 1, opens }, { id, kind: 'cargo-crate', pos: { x: 1 + (spots++) * 2, z: 2 }, rot: 0, movable: true });
  noteCrateCount(id, 'stock', { in: { ...noOre(), ...cargo }, out: noOre() });
}
const start = (roomId = JOB, doorId = 'east'): void => {
  const build: Omit<DoorBuild, 'startedAt'> = {
    kind: 'new', roomId, name: 'Lab', dims: { cols: 1, rows: 1 }, doorId, steps,
    pairing: { paired: true, connectedRoomAddress: `ssf://room#room=${roomId}`, farDoor: 'd:1', farWall: 'x-', farLateral: 0 },
  };
  expect(startModuleBuild(build, T)).toBeNull();
};
const site = (doc = hub): BuildSite => ({ room: 'hub', doc, job: JOB });
const has = (id: string, kind: 'beam' | 'plate' | 'panel' | 'squaretube' | 'pipe' | 'roundtube' | 'insulation'): number => unitsOf(crateOf(id)!.ore, kind);
const now = (doc = hub) => sitesIn(doc, T + 5000)[0];

beforeEach(() => {
  stores.clear();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => stores.get(player.me.key)?.get(k) ?? null,
    setItem: (k: string, v: string) => { stores.get(player.me.key)!.set(k, v); },
  });
  vi.stubGlobal('navigator', {});
  setRoomStateArrivedCheck(() => true);
  [lock, hub] = [new Y.Doc(), new Y.Doc()];
  play(ann);
  enter(hub);
  start();
  enter(lock);
  crateWith('crate-a', ann, { squaretube: 20, panel: 20, roundtube: 10, insulation: 10, beam: 3 });
});

describe('fitting a part', () => {
  it('takes it out of its crate, and it is on the module, a material of the room that builds it', async () => {
    const first = unitsAt(now()).open[0];
    expect(first.kind).toBe('beam');
    expect(await fitPart(site(), first.no, { crate: 'crate-a', kind: 'squaretube' }, T + 5000)).toBeNull();
    expect(has('crate-a', 'squaretube')).toBe(19);
    expect(now().record.fitted).toEqual([first.no]);
    expect(roomBuildsIn(hub, T).stock).toEqual({ ...noMaterials(), beam: 1 });
    // The raw beam does as well, and nothing is there twice.
    const next = unitsAt(now()).open[0];
    expect(await fitPart(site(), next.no, { crate: 'crate-a', kind: 'beam' }, T + 5000)).toBeNull();
    expect([has('crate-a', 'beam'), roomBuildsIn(hub, T).stock.beam]).toEqual([2, 2]);
  });
  it('is only for its own place, the step that is next, and what is there to take', async () => {
    const [first] = unitsAt(now()).open;
    const later = units.find(({ step }) => step === 1)!;
    expect(await fitPart(site(), first.no, { crate: 'crate-a', kind: 'panel' }, T)).toBe('none');
    expect(await fitPart(site(), later.no, { crate: 'crate-a', kind: 'squaretube' }, T)).toBe('on');
    expect(await fitPart(site(), first.no, { crate: 'crate-x', kind: 'squaretube' }, T)).toBe('none');
    expect(await fitPart({ ...site(), job: 'module-b' }, first.no, { crate: 'crate-a', kind: 'squaretube' }, T)).toBe('gone');
    expect(await fitPart(site(), first.no, { crate: 'crate-a', kind: 'squaretube' }, T)).toBeNull();
    expect(await fitPart(site(), first.no, { crate: 'crate-a', kind: 'squaretube' }, T)).toBe('on');
    // Somebody else's crate is not to be opened.
    play(bo);
    expect(partsToTake(crateOf('crate-a'), 'squaretube')).toBe(0);
    expect(await fitPart(site(), unitsAt(now()).open[0].no, { crate: 'crate-a', kind: 'squaretube' }, T)).toBe('none');
  });
  it('goes on to the end by hand alone, and then the module can be joined to its door', async () => {
    const made = { beam: 'squaretube', plate: 'panel', copper: 'roundtube', insulation: 'insulation' } as const;
    crateWith('crate-b', ann, { squaretube: 30, panel: 30, roundtube: 30, insulation: 30 });
    for (let i = 0; i < units.length; i++) {
      const [unit] = unitsAt(now()).open;
      expect(await fitPart(site(), unit.no, { crate: 'crate-b', kind: made[unit.kind] }, T + 5000)).toBeNull();
    }
    expect(now().state).toBe('built');
    enter(hub);
    finishModuleBuild(JOB, T + 6000);
    expect([readRoomBuilds(T).builds, readRoomBuilds(T).stock]).toEqual([[], noMaterials()]);
    // Nothing of it is left behind, and the pack doesn't bring it back.
    settleCrates();
    expect([...hub.getMap('moduleBuild').keys()].filter((key) => key.startsWith('fit:'))).toEqual([]);
    expect(moduleBill({ cols: 1, rows: 1 }).beam).toBe(units.filter(({ kind }) => kind === 'beam').length);
  });
  it('in the room that builds it goes the same way', async () => {
    enter(hub);
    crateWith('crate-h', ann, { panel: 2, squaretube: 2 });
    expect(await fitPart(site(), 0, { crate: 'crate-h', kind: 'squaretube' }, T)).toBeNull();
    expect([has('crate-h', 'squaretube'), readRoomBuilds(T).stock.beam]).toEqual([1, 1]);
    settleCrates();
    expect([readRoomBuilds(T).stock.beam, now().record.fitted]).toEqual([1, [0]]);
  });
});

describe('the other room', () => {
  it('hears of it as soon as it can, where it was out of reach', async () => {
    // (What the player fits to is a copy that the room never gets.)
    const lost = new Y.Doc();
    Y.applyUpdate(lost, Y.encodeStateAsUpdate(hub));
    expect(await fitPart(site(lost), 0, { crate: 'crate-a', kind: 'squaretube' }, T)).toBeNull();
    expect(roomBuildsIn(hub, T).stock.beam).toBe(0);
    settleFits('hub', hub, T);
    settleFits('hub', hub, T);
    expect([roomBuildsIn(hub, T).stock.beam, now().record.fitted]).toEqual([1, [0]]);
  });
  it('or as the player comes in', async () => {
    const lost = new Y.Doc();
    Y.applyUpdate(lost, Y.encodeStateAsUpdate(hub));
    await fitPart(site(lost), 0, { crate: 'crate-a', kind: 'squaretube' }, T);
    enter(hub);
    settleCrates();
    expect([readRoomBuilds(T).stock.beam, now().record.fitted]).toEqual([1, [0]]);
  });
  it('has the parts back as materials when the build is called off', async () => {
    await fitPart(site(), 0, { crate: 'crate-a', kind: 'squaretube' }, T);
    enter(hub);
    cancelModuleBuild(JOB, T);
    settleCrates();
    expect(readRoomBuilds(T)).toMatchObject({ builds: [], spare: { beam: 1 } });
  });
  it('keeps the part of one of two who fitted the same one out of touch', async () => {
    const copy = new Y.Doc();
    Y.applyUpdate(copy, Y.encodeStateAsUpdate(hub));
    crateWith('crate-b', bo, { panel: 1, squaretube: 1 });
    await fitPart(site(), 0, { crate: 'crate-a', kind: 'squaretube' }, T);
    play(bo);
    expect(await fitPart(site(copy), 0, { crate: 'crate-b', kind: 'squaretube' }, T)).toBeNull();
    Y.applyUpdate(hub, Y.encodeStateAsUpdate(copy));
    expect([now().record.fitted, roomBuildsIn(hub, T).stock.beam]).toEqual([[0], 2]);
  });
});

describe('beside robots', () => {
  it('both work on it, and nobody does what the other did', async () => {
    enter(hub);
    addMaterials(moduleBill({ cols: 1, rows: 1 }), T);
    writeFurnitureItem({ id: 'dock-1', kind: 'charging-dock', pos: { x: 3, z: 3 }, rot: 0, movable: true });
    vi.spyOn(Date, 'now').mockReturnValue(T);
    writeRobotConfig('dock-1', { routine: 'build' });
    enter(lock);
    const { ms } = units[0];
    const later = T + 2 * ms;
    const { on, open } = unitsAt(sitesIn(hub, later)[0]);
    expect([[...on], open[0].no]).toEqual([[0, 1], 3]);
    expect(await fitPart(site(), 2, { crate: 'crate-a', kind: 'squaretube' }, later)).toBe('on');
    expect(await fitPart(site(), 3, { crate: 'crate-a', kind: 'squaretube' }, later)).toBeNull();
    // The robot goes on with its own, and leaves that one out.
    expect([...unitsAt(sitesIn(hub, later + ms)[0]).on].sort((a, b) => a - b)).toEqual([0, 1, 2, 3]);
    vi.restoreAllMocks();
  });
  it('a step that the DEV menu waves through is one step, however much of it was fitted', async () => {
    await fitPart(site(), 0, { crate: 'crate-a', kind: 'squaretube' }, T);
    enter(hub);
    skipBuildStep(undefined, T);
    expect(readRoomBuilds(T).builds[0].progress).toMatchObject({ step: 1, part: 0 });
  });
});

it('says what goes where', () => {
  expect((['beam', 'squaretube', 'plate', 'panel', 'pipe', 'roundtube', 'insulation', 'iron', 'nozzle'] as const).map(goesAs)).toEqual(['beam', 'beam', 'plate', 'plate', 'copper', 'copper', 'insulation', undefined, undefined]);
  expect((['beam', 'panel', 'insulation'] as const).map(isMadeToFit)).toEqual([false, true, true]);
});
