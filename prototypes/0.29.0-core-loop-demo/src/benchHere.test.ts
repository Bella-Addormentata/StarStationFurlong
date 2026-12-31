// benchHere.ts and benchUI.ts tests: what a player makes at a bench is made of the room's building materials
// or of what is in their own crates, comes out in a box, once, whoever is there and whoever goes, and is
// unpacked where they may edit the room; and none of what goes into it is ever lost or there twice.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

const player = vi.hoisted(() => ({ me: { key: 'ann-key', name: 'Ann' } }));
vi.mock('./identity', () => ({ getPlayerId: () => player.me.name, getPlayerName: () => player.me.name }));
vi.mock('./keypair', () => ({ getIdentityPub: () => player.me.key, hasStoredIdentity: () => true }));
vi.mock('./armsTab', () => ({ hasArms: () => true }));
/** 📈 What a beginner makes comes out broken when this is under what it asks for, of 1. */
const luck = vi.hoisted(() => ({ is: 0.999 }));
vi.mock('./skillsHere', async (original) => {
  const all = await original<typeof import('./skillsHere')>();
  return { ...all, begun: (...[recipe, tools, asks]: Parameters<typeof all.begun>) => all.begun(recipe, tools, asks, luck.is) };
});

import { getJack, pickUp, setDown, settleMoves, whyStays, type Around } from './armsHere';
import { armsWords } from './arms';
import { crateToFill, endMake, callOffMake, materialsAt, mayCallOff, ownMake, pieceOf, putTogether, repairBox, startMaking, takeApartBox, takeToolOut, tendMakes, tendSkills, toRepair, unpack, whyShut, workOn } from './benchHere';
import { workingAt } from './benchUI';
import { benchSteps, recipeFor } from './benchRecipes';
import { NO_GADGETS, asCargo, partsIn, type SomeCargo } from './cargo';
import { boxOf, type Named } from './crates';
import { bindCratesDoc, crateOf, crates, noteCrateCount, writeCrate } from './cratesDoc';
import { atHand, letOpen, mayPutOut, movable, moveCargo, newCrate, putOutAgain, settleCrates, type FindSpot } from './cratesHere';
import { setRoomStateArrivedCheck } from './croupier';
import { bindFurnitureDoc, deleteFurnitureItem, readAllFurniture, writeFurnitureItem } from './furnitureDoc';
import { HANDS_ON_MS, addMaterialsTo, anyMaterials, buildStatusText, jobIdOf, noMaterials, totalHours, type Materials } from './moduleBuild';
import { addMaterials, bindModuleBuildDoc, boxesInWork, makeBuilds, readRoomBuilds, startRobot } from './moduleBuildDoc';
import { bindMovesDoc } from './movesDoc';
import { noOre, oreOf, oreTotal } from './ore';
import { inArms, stowAll, withPack } from './orePack';
import { ROBOT } from './recipes';
import { bindRobotDoc, leaveDockEmpty, robotsAt, tendRobots, writeRobotConfig } from './robotDoc';
import { piecesFor } from './skills';
import { learn, piecesOf, skillLevel } from './skillsHere';
import { madeToolsIn, toolsHere } from './trunksHere';
import { bindWarehouseDoc } from './warehouseDoc';

const [ann, bo, cy] = ['Ann', 'Bo', 'Cy'].map((name): Named => ({ key: `${name.toLowerCase()}-key`, name }));
const MIN = 60_000;
const stores = new Map<string, Map<string, string>>();
let [full, arrived, clock] = [false, true, 0];
let room: Y.Doc;

const mats = (more: Partial<Materials>): Materials => ({ ...noMaterials(), ...more });
const NEEDS = recipeFor('workbench')!.needs;

/** This player's browser. Ann may edit the room. */
function play(who: Named, ore?: SomeCargo): void {
  player.me = who;
  if (!stores.has(who.key)) stores.set(who.key, new Map());
  if (ore) stores.get(who.key)!.set('ssf-ore-pack', JSON.stringify({ ...JSON.parse(stores.get(who.key)!.get('ssf-ore-pack') ?? '{}'), ...oreOf(ore), id: who.name }));
}
const edits = (): boolean => player.me.key === ann.key;
const around: Around = { editsRoom: edits, inUse: () => false, kept: () => null, barred: () => false, left: () => Infinity, isAt: () => false };
let spots = 0;
/** There is always floor somewhere. */
const beside: FindSpot = () => ({ x: 20 + (spots++) * 2, z: 2 });
const nowhere: FindSpot = () => null;

function enter(doc: Y.Doc, of = 'home'): void {
  room = doc;
  bindFurnitureDoc(doc);
  bindModuleBuildDoc(doc, of);
  bindCratesDoc(doc);
  bindMovesDoc(doc);
  bindWarehouseDoc(doc);
  bindRobotDoc(doc);
}
/** Another player's copy of the room as it is now. */
function copyOf(doc: Y.Doc): Y.Doc {
  const copy = new Y.Doc();
  Y.applyUpdate(copy, Y.encodeStateAsUpdate(doc));
  return copy;
}
function meet(a: Y.Doc, b: Y.Doc): void {
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
}

/** A crate of this player's with that in it, put there out of thin air. */
function crateWith(parts: Partial<Materials>): string {
  const { id } = newCrate(beside, clock) as { id: string };
  noteCrateCount(id, 'thinair', { in: asCargo(mats(parts)), out: noOre() });
  return id;
}
const inside = (id: string): Materials => partsIn(crateOf(id)!.ore);
const stock = (): Materials => readRoomBuilds().stock;
/** All building materials there are, in the room, in its crates and in what was unpacked. */
const allThereIs = (): Materials => [...readAllFurniture().values()].reduce((sum, { kind }) => (recipeFor(kind) && kind !== 'workbench' && kind !== 'storage-trunk' ? addMaterialsTo(sum, recipeFor(kind)!.needs) : sum),
  [...crates()].reduce((sum, { ore }) => addMaterialsTo(sum, partsIn(ore)), stock()));
/** What stands there, beside the trunk. */
const kinds = (): string[] => [...readAllFurniture()].filter(([id]) => id !== 'trunk').map(([, { kind }]) => kind).sort();
/** Work until it is done. */
function workDone(job: string): void {
  for (let i = 0; i < 40 && !workOn(job, MIN, clock); i++) clock += MIN;
}
/** Start one and have it made: its box, down on the floor. */
async function made(makes: string, bench = 'bench'): Promise<string> {
  expect(await startMaking(bench, makes, edits, clock)).toBeNull();
  const { record } = ownMake(bench)!;
  workDone(jobIdOf(record));
  expect(endMake(record, beside)).toBeNull();
  return record.box;
}

vi.spyOn(Date, 'now').mockImplementation(() => clock);

beforeEach(() => {
  stores.clear();
  [full, arrived, clock, luck.is] = [false, true, 1_000_000_000_000, 0.999];
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => stores.get(player.me.key)!.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (full) throw new Error('quota');
      stores.get(player.me.key)!.set(k, v);
    },
  });
  vi.stubGlobal('navigator', {});
  setRoomStateArrivedCheck(() => arrived);
  enter(new Y.Doc());
  writeFurnitureItem({ id: 'bench', kind: 'workbench', pos: { x: 0, z: 0 }, rot: 0, movable: true });
  writeFurnitureItem({ id: 'shop', kind: 'workshop', pos: { x: 6, z: 0 }, rot: 0, movable: true });
  writeFurnitureItem({ id: 'trunk', kind: 'storage-trunk', pos: { x: 9, z: 0 }, rot: 0, movable: true });
  play(ann, {});
  tendMakes();
});

describe('making something at a bench', () => {
  it('takes what it is made of out of the room at once, needs work, and comes out in a box beside the bench', async () => {
    addMaterials(mats({ beam: 5, plate: 5, insulation: 5, copper: 5 }));
    const before = allThereIs();
    expect(await startMaking('bench', 'workbench', edits, clock)).toBeNull();
    expect([stock(), allThereIs()]).toEqual([mats({ beam: 1, plate: 3, insulation: 5, copper: 5 }), before]);
    const { record, state, hours } = ownMake('bench')!;
    expect([record.makes, record.by, record.parts, state, hours]).toEqual(['workbench', ann, NEEDS, 'robots', 0]);
    expect([crateOf(record.box)!.stands, [...boxesInWork()], mayPutOut(crateOf(record.box)!, true)]).toEqual([false, [record.box], false]);

    // Four minutes of one player's work, and none of it done twice.
    const job = jobIdOf(record);
    clock += MIN;
    expect(workOn(job, MIN, clock)).toBe(false);
    expect(ownMake('bench')).toMatchObject({ hours: 1, state: 'working', hands: 1 });
    expect(workOn(job, 5 * MIN, clock)).toBe(false);
    expect(ownMake('bench')!.hours).toBe(1);
    clock += HANDS_ON_MS;
    expect(ownMake('bench')).toMatchObject({ hours: 1, state: 'robots' });
    clock += 3 * MIN - HANDS_ON_MS;
    expect(workOn(job, 3 * MIN, clock)).toBe(true);
    expect(ownMake('bench')!.state).toBe('built');
    expect(tendMakes()).toEqual([]);

    expect(endMake(record, beside)).toBeNull();
    const box = crateOf(record.box)!;
    expect([box.stands, box.label.by, boxOf(box), ownMake('bench'), [...boxesInWork()], allThereIs()]).toEqual([true, ann, { kind: 'workbench', parts: NEEDS }, null, [], before]);
    expect(armsWords({ kind: 'cargo-crate', crate: box })).toBe('a workbench in its box');
    // Whoever made it hears of it, once.
    expect(tendMakes()).toEqual(['🛠️ You made a workbench. It is in its box beside the bench: unpack it there, or carry it to where it is to stand.']);
    expect(tendMakes()).toEqual([]);
    // Another game that is as quick has the same one.
    endMake(record, beside);
    expect(crates()).toHaveLength(1);
  });

  it('is done by the robots in the room as well, which need nobody there', async () => {
    addMaterials(NEEDS);
    writeFurnitureItem({ id: 'dock', kind: 'charging-dock', pos: { x: -6, z: 0 }, rot: 0, movable: true });
    writeRobotConfig('dock', { routine: 'build' });
    expect(await startMaking('bench', 'workbench', edits, clock)).toBeNull();
    const { record } = ownMake('bench')!;
    expect(ownMake('bench')).toMatchObject({ state: 'working', crew: ['dock'] });
    // The player goes on beside it: two are twice as fast.
    clock += 2 * MIN;
    expect(workOn(jobIdOf(record), 2 * MIN, clock)).toBe(true);
    expect(makeBuilds('bench', clock)[0].state).toBe('built');
  });

  it('is told why not: too little, twice at one bench, or not made there', async () => {
    addMaterials(mats({ beam: 9, plate: 1 }));
    expect(await startMaking('bench', 'workbench', edits, clock)).toBe('lacks');
    addMaterials(mats({ beam: 9, plate: 9, insulation: 9, copper: 20 }));
    expect([await startMaking('shop', 'ore-cutter', edits), await startMaking('sofa', 'workbench', edits), await startMaking('bench', 'sofa-back', edits)]).toEqual(['gone', 'gone', 'gone']);
    full = true;
    const before = [stock(), crates()];
    expect([await startMaking('bench', 'workbench', edits), stock(), crates(), ownMake('bench')]).toEqual(['unsaved', ...before, null]);
    full = false;
    expect(await startMaking('bench', 'workbench', edits, clock)).toBeNull();
    expect(await startMaking('bench', 'cargo-rack', edits, clock)).toBe('busy');
    // At the other one there is a place for them.
    expect(await startMaking('shop', 'workbench', edits, clock + 1)).toBeNull();
    arrived = false;
    expect(await startMaking('bench', 'workbench', edits)).toBe('coming');
  });

  it('goes on where the box can’t be put down, and says why', async () => {
    addMaterials(NEEDS);
    await startMaking('bench', 'workbench', edits, clock);
    const { record } = ownMake('bench')!;
    workDone(jobIdOf(record));
    expect([endMake(record, nowhere), ownMake('bench')?.state, crateOf(record.box)!.stands]).toEqual(['there is no free floor near the bench', 'built', false]);
    arrived = false;
    expect(endMake(record, beside)).toBe('this room is still coming in');
    arrived = true;
    expect([endMake(record, beside), crateOf(record.box)!.stands]).toEqual([null, true]);
  });

  it('can be called off by whose it is, or who may edit the room: what went in is in a crate of theirs', async () => {
    play(bo, {});
    crateWith({ beam: 5, plate: 2 });
    const before = allThereIs();
    await startMaking('bench', 'workbench', edits, clock);
    const { record } = ownMake('bench')!;
    expect([mayCallOff(record, false), mayCallOff({ by: cy }, false), mayCallOff({ by: cy }, true)]).toEqual([true, false, true]);
    clock += MIN;
    workOn(jobIdOf(record), MIN, clock);
    callOffMake(record, beside);
    const crate = crateOf(record.box)!;
    expect([ownMake('bench'), crate.stands, crate.label.by, boxOf(crate), inside(record.box), allThereIs()]).toEqual([null, true, bo, null, NEEDS, before]);
    // They take it out again, like out of any other.
    expect(materialsAt(edits).crates).toEqual(mats({ beam: 5, plate: 2 }));

    // Where there is no floor, it is a crate that was put away, which its owner puts out later.
    clock += 1;
    await startMaking('bench', 'workbench', edits, clock);
    const again = ownMake('bench')!.record;
    callOffMake(again, nowhere);
    expect([ownMake('bench'), crateOf(again.box)!.stands, mayPutOut(crateOf(again.box)!, false)]).toEqual([null, false, true]);
    expect(putOutAgain(again.box, beside)).toEqual({ id: again.box });
    expect(allThereIs()).toEqual(before);
  });

  it('is over with the bench, too, and its materials are not lost with it', async () => {
    addMaterials(NEEDS);
    await startMaking('bench', 'workbench', edits, clock);
    const { box } = ownMake('bench')!.record;
    expect(whyStays('bench', around)).toBe('big');
    writeFurnitureItem({ id: 'jack', kind: 'pallet-jack', pos: { x: 9, z: 9 }, rot: 0, movable: true });
    expect(await getJack()).toBeNull();
    expect(whyStays('bench', around)).toBe('making');
    deleteFurnitureItem('bench');
    expect([makeBuilds(), crateOf(box)!.stands, inside(box), mayPutOut(crateOf(box)!, false)]).toEqual([[], false, NEEDS, true]);
  });
});

describe('at a bench in a room that is not theirs', () => {
  it('a player works out of their own crates, the small rests first, and leaves the room’s materials and those of others alone', async () => {
    addMaterials(mats({ beam: 9, plate: 9 }));
    play(cy, {});
    crateWith({ beam: 9, plate: 9 });
    play(bo, {});
    expect([materialsAt(edits), await startMaking('bench', 'workbench', edits, clock)]).toEqual([{ room: null, crates: noMaterials(), gadgets: NO_GADGETS }, 'lacks']);
    const [some, more] = [crateWith({ beam: 1, plate: 1 }), crateWith({ beam: 8, plate: 8 })];
    const before = allThereIs();
    expect(materialsAt(edits).crates).toEqual(mats({ beam: 9, plate: 9 }));
    expect(await startMaking('bench', 'workbench', edits, clock)).toBeNull();
    expect([inside(some), inside(more), stock(), allThereIs()]).toEqual([noMaterials(), mats({ beam: 5, plate: 7 }), mats({ beam: 9, plate: 9 }), before]);

    // They leave with it, and it is made without them: who comes next puts the box down, which is still Bo’s.
    const { record } = ownMake('bench')!;
    play(ann, {});
    expect(ownMake('bench')).toBeNull();
    workDone(jobIdOf(record));
    expect(endMake(record, beside)).toBeNull();
    expect([crateOf(record.box)!.label.by, tendMakes()]).toEqual([bo, []]);
  });

  it('each has their own there at the same time, and lends another a hand', async () => {
    play(bo, {});
    crateWith(NEEDS);
    play(cy, {});
    crateWith(NEEDS);
    play(bo);
    expect(await startMaking('bench', 'workbench', edits, clock)).toBeNull();
    play(cy);
    expect(await startMaking('bench', 'workbench', edits, clock + 1)).toBeNull();
    clock += 1;
    expect(makeBuilds('bench').map(({ record }) => record.by.name)).toEqual(['Bo', 'Cy']);
    const [bos, cys] = makeBuilds('bench').map(({ record }) => jobIdOf(record));
    clock += 2 * MIN;
    expect(workOn(bos, 2 * MIN, clock)).toBe(false);
    play(bo);
    expect([workOn(bos, 2 * MIN, clock), makeBuilds('bench').map(({ hours }) => hours)]).toEqual([true, [4, 0]]);
    expect(ownMake('bench')!.state).toBe('built');
    expect(cys).not.toBe(bos);
  });

  it('a workshop fills the crate of theirs with the most in it that has room, on the floor', () => {
    play(bo, {});
    expect(crateToFill()).toBe('none');
    const [first, second] = [crateWith({ beam: 3 }), crateWith({ beam: 12 })];
    expect(crateToFill()).toMatchObject({ id: second });
    const third = crateWith({ beam: 50 });
    expect(crateToFill()).toMatchObject({ id: second });
    for (const id of [first, second]) deleteFurnitureItem(id);
    expect([crateToFill(), oreTotal(crateOf(third)!.ore)]).toEqual(['full', 50]);
  });
});

describe('the box', () => {
  it('is no crate to put things into or take them out of, for the room neither', async () => {
    addMaterials(mats({ beam: 9, plate: 9 }));
    const id = await made('workbench');
    const at = { left: () => Infinity, editsRoom: edits, back: noOre() };
    const box = crateOf(id)!;
    expect([movable(box, 'out', 'beam', at, atHand(at)), movable(box, 'in', 'beam', at, atHand(at))]).toEqual([0, 0]);
    const before = allThereIs();
    await moveCargo(id, 'out', 'beam', 99, at);
    expect([inside(id), allThereIs(), materialsAt(edits).crates]).toEqual([NEEDS, before, noMaterials()]);
  });

  it('is unpacked where the player may edit the room: its materials are used up, and it stands there, once', async () => {
    addMaterials(recipeFor('ore-cutter')!.needs);
    const id = await made('ore-cutter');
    const box = crateOf(id)!;
    expect(whyShut(box, around)).toBeNull();
    const done = await unpack(id, beside, around);
    const piece = pieceOf(box, 'ore-cutter');
    expect(done).toEqual({ id: piece, kind: 'ore-cutter' });
    expect(readAllFurniture().get(piece)).toMatchObject({ kind: 'ore-cutter', movable: true });
    expect([kinds(), readAllFurniture().has(id), oreTotal(crateOf(id)?.ore ?? noOre()), crates().filter(({ stands }) => stands)]).toEqual([['ore-cutter', 'workbench', 'workshop'], false, 0, []]);
    expect(await unpack(id, beside, around)).toBe('gone');
    // What the pack knows of it makes nothing twice.
    settleMoves();
    settleCrates();
    expect(kinds()).toEqual(['ore-cutter', 'workbench', 'workshop']);
  });

  it('of a charging dock has no robot in it, and one that came to the dock since stays there', async () => {
    addMaterials(recipeFor('charging-dock')!.needs);
    const id = await made('charging-dock');
    const { id: dock } = await unpack(id, beside, around) as { id: string };
    expect([kinds(), robotsAt([dock]).get(dock)]).toEqual([['charging-dock', 'workbench', 'workshop'], []]);
    // A robot moves in, and the room loses the dock: it is put back as it was, with whoever is at it.
    room.getMap('robot').set(`bot:${dock}`, { dock, since: clock });
    room.getMap('furniture').delete(dock);
    room.getMap('moves').delete(dock);
    settleMoves();
    expect([kinds(), robotsAt([dock]).get(dock)]).toEqual([['charging-dock', 'workbench', 'workshop'], [dock]]);
  });

  it('stays shut to others, in a room of others, where the route bars it, and without floor', async () => {
    addMaterials(mats({ beam: 9, plate: 9 }));
    const id = await made('workbench');
    expect(await unpack(id, nowhere, around)).toBe('no floor');
    expect(await unpack(id, beside, { ...around, barred: () => true })).toBe('route');
    expect(await unpack(id, beside, around, () => false)).toBe('gone');
    full = true;
    expect(await unpack(id, beside, around)).toBe('unsaved');
    full = false;
    play(bo, {});
    const [box, all] = [crateOf(id)!, { editsRoom: () => true, barred: () => false }];
    expect([whyShut(box, all), await takeApartBox(id)]).toEqual(['shut', 'shut']);
    play(ann);
    expect(whyShut(box, { ...all, editsRoom: () => false })).toBe('not yours');
    letOpen(id, bo);
    play(bo);
    expect(whyShut(crateOf(id)!, all)).toBeNull();
    // Only a later game knows that one.
    writeCrate(id, { ...crateOf(id)!.label, holds: { kind: 'time-machine', parts: NEEDS } });
    expect([whyShut(crateOf(id)!, all), boxOf(crateOf(id)!)]).toEqual(['unknown', { kind: 'time-machine', parts: NEEDS }]);
    expect(kinds().filter((kind) => kind === 'workbench')).toHaveLength(1);
  });

  it('is a crate again once it is taken apart, with all of it in there', async () => {
    addMaterials(NEEDS);
    const id = await made('workbench');
    expect(await takeApartBox(id)).toBeNull();
    expect([boxOf(crateOf(id)!), crateOf(id)!.label.holds, inside(id), await takeApartBox(id)]).toEqual([null, undefined, NEEDS, 'gone']);
    expect(await moveCargo(id, 'out', 'beam', 99, { left: () => Infinity, editsRoom: edits, back: noOre() })).toBe(4);
    expect(stock().beam).toBe(4);
  });

  it('goes to another room in the arms, and is unpacked there', async () => {
    addMaterials(NEEDS);
    const id = await made('workbench');
    const home = room;
    expect(await pickUp(id, around)).toMatchObject({ kind: 'cargo-crate', crate: { label: { holds: { kind: 'workbench', parts: NEEDS } } } });
    expect(armsWords(inArms()!)).toBe('a workbench in its box');
    enter(new Y.Doc(), 'away');
    writeFurnitureItem({ id: 'sofa', kind: 'sofa-back', pos: { x: 3, z: 3 }, rot: 0, movable: true });
    expect(await setDown(beside, around)).toMatchObject({ what: { kind: 'cargo-crate' } });
    const [there] = crates();
    expect(boxOf(there)).toEqual({ kind: 'workbench', parts: NEEDS });
    expect(await unpack(there.id, beside, around)).toMatchObject({ kind: 'workbench' });
    expect([kinds(), crates().filter(({ stands }) => stands)]).toEqual([['sofa-back', 'workbench'], []]);
    enter(home);
    settleMoves();
    settleCrates();
    expect([kinds(), crates().filter(({ stands }) => stands)]).toEqual([['workbench', 'workshop'], []]);
  });
});

describe('📈 what a beginner makes', () => {
  const cutter = recipeFor('ore-cutter')!;
  const lots = mats({ beam: 20, plate: 20, insulation: 20, copper: 20 });
  /** One that came out broken, in its box. */
  async function brokenBox(makes = 'ore-cutter'): Promise<string> {
    luck.is = 0.1;
    const id = await made(makes);
    luck.is = 0.999;
    expect(boxOf(crateOf(id)!)).toEqual({ kind: makes, parts: recipeFor(makes)!.needs, broken: true });
    return id;
  }

  it('comes out broken at times, and has to be repaired before it is unpacked: with a third of its materials', async () => {
    addMaterials(lots);
    // (What never does, doesn't.)
    luck.is = 0;
    expect(boxOf(crateOf(await made('cargo-rack'))!)?.broken).toBeUndefined();
    expect(tendMakes()).toEqual([]);
    luck.is = 0.1;
    expect(await startMaking('bench', 'ore-cutter', edits, clock)).toBeNull();
    const { record } = ownMake('bench')!;
    tendMakes();
    workDone(jobIdOf(record));
    expect(endMake(record, beside)).toBeNull();
    expect(tendMakes()).toEqual(['🛠️ You made an ore cutter, and it came out broken. It is in its box beside the bench, and can be repaired there.']);
    const [id, before] = [record.box, stock()];
    expect([whyShut(crateOf(id)!, around), await unpack(id, beside, around), kinds().includes('ore-cutter')]).toEqual(['broken', 'broken', false]);

    const { needs, asks, level } = toRepair(crateOf(id)!, edits)!;
    expect([needs, asks, level]).toEqual([mats({ beam: 1, plate: 1, copper: 2 }), 40, 0]);
    expect(await repairBox(id, edits)).toBeNull();
    expect(addMaterialsTo(stock(), needs)).toEqual(before);
    expect([boxOf(crateOf(id)!), inside(id), toRepair(crateOf(id)!, edits), await repairBox(id, edits)]).toEqual([{ kind: 'ore-cutter', parts: cutter.needs }, cutter.needs, null, 'gone']);
    // They learned from it, and it is as good as any other.
    expect(piecesOf('assembly')).toBe(4);
    expect(await unpack(id, beside, around)).toMatchObject({ kind: 'ore-cutter' });
    expect(kinds()).toContain('ore-cutter');
  });

  it('is repaired with a single pipe by somebody who is good at it, out of a crate of their own', async () => {
    addMaterials(lots);
    const id = await brokenBox();
    play(bo, {});
    learn('assembly', piecesFor(40), 100);
    crateWith({ beam: 9 });
    expect(await repairBox(id, edits)).toBe('shut');
    play(ann);
    letOpen(id, bo);
    play(bo);
    expect(toRepair(crateOf(id)!, edits)).toMatchObject({ needs: mats({ copper: 1 }), level: 40, at: { room: null } });
    expect(await repairBox(id, edits)).toBe('lacks');
    const own = crateWith({ copper: 3 });
    const room = stock();
    full = true;
    expect([await repairBox(id, edits), boxOf(crateOf(id)!)?.broken]).toEqual(['unsaved', true]);
    full = false;
    arrived = false;
    expect(await repairBox(id, edits)).toBe('coming');
    arrived = true;
    expect(await repairBox(id, edits)).toBeNull();
    expect([inside(own), stock(), boxOf(crateOf(id)!)]).toEqual([mats({ copper: 2 }), room, { kind: 'ore-cutter', parts: cutter.needs }]);
    // It is Ann's as before, and she unpacks it.
    play(ann);
    expect([crateOf(id)!.label.by, await unpack(id, beside, around)]).toMatchObject([ann, { kind: 'ore-cutter' }]);
  });

  it('gives back all but what is of no use any more, taken apart, and nothing of it is there twice', async () => {
    addMaterials(lots);
    const id = await brokenBox('workshop');
    const [parts, before] = [recipeFor('workshop')!.needs, allThereIs()];
    full = true;
    expect([await takeApartBox(id), boxOf(crateOf(id)!)?.broken]).toEqual(['unsaved', true]);
    full = false;
    expect(await takeApartBox(id)).toBeNull();
    const lost = mats({ beam: 2, plate: 1, insulation: 1, copper: 1 });
    expect([boxOf(crateOf(id)!), addMaterialsTo(inside(id), lost), addMaterialsTo(allThereIs(), lost)]).toEqual([null, parts, before]);
    settleCrates();
    expect(addMaterialsTo(inside(id), lost)).toEqual(parts);
    // Whatever comes out of it can be used again.
    expect(await moveCargo(id, 'out', 'beam', 1, { left: () => Infinity, editsRoom: edits, back: noOre() })).toBeGreaterThan(0);
  });

  it('stays broken on its way to another room, and can be repaired there', async () => {
    addMaterials(lots);
    const id = await brokenBox();
    expect(await pickUp(id, around)).toMatchObject({ crate: { label: { holds: { broken: true } } } });
    enter(new Y.Doc(), 'away');
    writeFurnitureItem({ id: 'sofa', kind: 'sofa-back', pos: { x: 3, z: 3 }, rot: 0, movable: true });
    addMaterials(lots);
    expect(await setDown(beside, around)).toMatchObject({ what: { kind: 'cargo-crate' } });
    const [there] = crates();
    expect([boxOf(there)?.broken, await repairBox(there.id, edits), boxOf(crateOf(there.id)!)?.broken]).toEqual([true, null, undefined]);
  });

  it('counts for the skill of who made it as they find its box, once, however often it is opened', async () => {
    addMaterials(lots);
    expect(tendSkills()).toEqual([]);
    const id = await made('workbench');
    // Somebody else sees it first.
    play(bo, {});
    expect([tendSkills(), piecesOf('assembly')]).toEqual([[], 0]);
    play(ann);
    expect([tendSkills(), tendSkills(), skillLevel('assembly')]).toEqual([['📈 ASSEMBLY 6: you learned from what you made.'], [], 6]);
    expect(boxOf(crateOf(id)!)).toMatchObject({ kind: 'workbench' });
    // A broken one does, too, and what is easy to make teaches only so far.
    await brokenBox();
    expect([tendSkills().length, piecesOf('assembly')]).toEqual([1, 20]);
    learn('assembly', piecesFor(30), 30);
    await made('cargo-rack');
    expect([tendSkills(), skillLevel('assembly')]).toEqual([[], 30]);
  });

  it('counts as well as a robot that a dock built for them, and they hear of it if that came out broken', () => {
    addMaterials(lots);
    leaveDockEmpty('dock', clock);
    writeFurnitureItem({ id: 'dock', kind: 'charging-dock', pos: { x: 3, z: 3 }, rot: 0, movable: true });
    expect(startRobot('dock', ann, { ...ROBOT, broken: true }, clock)).toBeNull();
    expect(startRobot('dock', ann, ROBOT, clock)).toBeNull();
    clock += 8 * MIN;
    tendRobots(clock);
    expect(tendSkills()).toEqual(['🔧 The robot that you had built came out broken. It can be repaired at its charging dock.', '📈 ASSEMBLY 10: you learned from what you made.']);
    clock += 8 * MIN;
    tendRobots(clock);
    expect([tendSkills(), tendSkills()]).toEqual([['📈 ASSEMBLY 15: you learned from what you made.'], []]);
  });

  it('is done sooner by who is good at it, whoever helps them', async () => {
    addMaterials(lots);
    learn('assembly', piecesFor(100), 100);
    luck.is = 0;
    expect(await startMaking('bench', 'ore-cutter', edits, clock)).toBeNull();
    const { record } = ownMake('bench')!;
    expect([record.broken, totalHours(record.steps).toFixed(2)]).toEqual([undefined, (cutter.hours * 2 / 3).toFixed(2)]);
  });
});

describe('two games out of touch', () => {
  it('📈 repair one thing: both paid at most what one repair takes, and it is whole', async () => {
    addMaterials(mats({ beam: 20, plate: 20, insulation: 20, copper: 20 }));
    luck.is = 0.1;
    const id = await made('ore-cutter');
    const [a, b, before] = [room, copyOf(room), stock()];
    expect(await repairBox(id, edits)).toBeNull();
    enter(b);
    expect(await repairBox(id, edits)).toBeNull();
    meet(a, b);
    for (const doc of [a, b]) {
      enter(doc);
      expect([addMaterialsTo(stock(), mats({ beam: 1, plate: 1, copper: 2 })), boxOf(crateOf(id)!)?.broken]).toEqual([before, undefined]);
    }
  });

  it('unpack one machine, not two, and one crate is gone', async () => {
    addMaterials(NEEDS);
    const id = await made('workbench');
    letOpen(id, 'all');
    const [a, b] = [room, copyOf(room)];
    const all = { editsRoom: () => true, barred: () => false };
    await unpack(id, beside, all);
    enter(b);
    play(bo, {});
    await unpack(id, beside, all);
    meet(a, b);
    for (const doc of [a, b]) {
      enter(doc);
      settleMoves();
      settleCrates();
    }
    meet(a, b);
    for (const doc of [a, b]) {
      enter(doc);
      expect([kinds(), crates().filter(({ stands }) => stands)]).toEqual([['workbench', 'workbench', 'workshop'], []]);
    }
  });

  it('put one box down, and call one job off that the other has done, without a unit more or less', async () => {
    addMaterials(NEEDS);
    await startMaking('bench', 'workbench', edits, clock);
    const { record } = ownMake('bench')!;
    workDone(jobIdOf(record));
    const [a, b] = [room, copyOf(room)];
    endMake(record, beside);
    enter(b);
    callOffMake(record, beside);
    meet(a, b);
    for (const doc of [a, b]) {
      enter(doc);
      expect([ownMake('bench'), crates().length, crates()[0].stands, inside(record.box), [...readAllFurniture().values()].filter(({ kind }) => kind === 'cargo-crate').length]).toEqual([null, 1, true, NEEDS, 1]);
    }
  });

  it('start with the same materials: what both took is owed, as with any two who took the same', async () => {
    addMaterials(NEEDS);
    const [a, b] = [room, copyOf(room)];
    await startMaking('bench', 'workbench', edits, clock);
    enter(b);
    play(bo, {});
    await startMaking('bench', 'workbench', () => true, clock);
    meet(a, b);
    enter(a);
    expect([makeBuilds('bench').length, anyMaterials(stock())]).toEqual([2, false]);
    // What comes in next goes to that.
    addMaterials(NEEDS);
    expect(anyMaterials(stock())).toBe(false);
  });
});

describe('at the bench’s panel', () => {
  const at = (editsRoom = edits, find: FindSpot = beside) => workingAt({ itemId: 'bench', kind: 'workbench', editsRoom, find, blocked: () => null }, () => clock);
  const words = (bench: ReturnType<typeof at>): string => bench.panel.html().replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');

  it('whoever stands there works, and what they did counts to the end as they leave', async () => {
    addMaterials(NEEDS);
    const bench = at();
    expect(words(bench)).toContain('MAKE IT');
    await bench.panel.press('make:workbench');
    expect(words(bench)).toContain('YOU ARE MAKING A WORKBENCH · 0%');
    for (let i = 0; i < 61; i++) {
      clock += 1_000;
      bench.tend(clock);
    }
    // (Told every five seconds, and seen at every moment.)
    expect([ownMake('bench')!.hours, words(bench).includes('25%')]).toEqual([1, true]);
    clock += 3_000;
    bench.leave();
    expect(Math.round(ownMake('bench')!.hours * 60)).toBe(64);
    clock += 10 * MIN;
    bench.tend(clock);
    expect(Math.round(ownMake('bench')!.hours * 60)).toBe(64);

    // Back at it, up to the end.
    for (let i = 0; i < 200; i++) {
      clock += 1_000;
      bench.tend(clock);
    }
    const own = ownMake('bench')!;
    expect(own.state).toBe('built');
    endMake(own.record, beside);
    bench.tend(clock);
    expect(words(bench)).toContain('A workbench is in its box beside the bench');
  });

  it('📖 makes paper there, and binds pages, out of the player\'s pack', async () => {
    const bench = at(() => false);
    expect(words(bench)).toContain('PAPER AND BOOKS');
    expect(words(bench)).not.toContain('Cotton grows');
    await bench.panel.press('group:book');
    expect(words(bench)).toContain('You have 0 cotton, and 0 stacks of paper. Cotton grows on a plant rack.');
    expect(words(bench)).not.toContain('building materials');
    await withPack(() => stowAll({ cotton: 3 }));
    await bench.panel.press('paper:2');
    expect(words(bench)).toMatch(/✅ 4 stacks of paper are in your pack\. .* You have 1 cotton, and 4 stacks of paper\./);
    await bench.panel.press('group:bench');
    await bench.panel.press('group:book');
    expect(words(bench)).not.toContain('✅');
    // Whoever is making something there can still do that.
    addMaterials(NEEDS);
    const mine = at();
    await mine.panel.press('make:workbench');
    expect([words(mine).includes('YOU ARE MAKING'), words(mine).includes('MAKE 2')]).toEqual([true, true]);
    // A WORKSHOP makes none.
    expect(workingAt({ itemId: 'other', kind: 'workshop', editsRoom: edits, find: beside, blocked: () => null }, () => clock).panel.html()).not.toContain('PAPER');
  });

  it('calls it off at the second press, and lends a hand to others', async () => {
    addMaterials(NEEDS);
    const mine = at();
    await mine.panel.press('make:workbench');
    await mine.panel.press('off');
    expect([words(mine).includes('PRESS AGAIN'), ownMake('bench') !== null]).toEqual([true, true]);

    play(bo, {});
    const bos = at();
    expect(words(bos)).toContain('Ann makes a workbench here, 0%. LEND A HAND');
    const [{ record }] = makeBuilds('bench');
    await bos.panel.press(`help:${jobIdOf(record)}`);
    clock += MIN;
    bos.tend(clock);
    expect(makeBuilds('bench')[0].hours).toBe(1);
    expect(words(bos)).toContain('25%. You lend a hand.');
    await bos.panel.press('help:');
    clock += MIN;
    bos.tend(clock);
    expect(makeBuilds('bench')[0].hours).toBe(1);
    // Nor can Bo call it off.
    await bos.panel.press('off');
    await bos.panel.press('off');
    expect(makeBuilds('bench')).toHaveLength(1);

    play(ann);
    await mine.panel.press('off');
    expect([ownMake('bench'), crates()[0].stands, inside(record.box)]).toEqual([null, true, NEEDS]);
  });
});

it('what it is made of is in a box, and nothing else, or it is a crate', () => {
  const label = { by: ann, at: 1, opens: [], holds: { kind: 'workbench', parts: NEEDS } };
  expect([
    boxOf({ label, ore: asCargo(mats({ beam: 6 })) }), boxOf({ label, ore: { ...asCargo(NEEDS), iron: 1 } }), boxOf({ label, ore: noOre() }),
  ]).toEqual([null, null, null]);
  expect([boxOf({ label, ore: asCargo(NEEDS) }), boxOf({ label, ore: asCargo(mats({ beam: 5 })) }), boxOf({ label: { by: ann, at: 1, opens: [] }, ore: asCargo(NEEDS) })]).toEqual([label.holds, null, null]);
});

describe('what others wrote of a job at a bench', () => {
  /** One that somebody writes into the room as they like. */
  const write = (over: object): void => {
    const record = { kind: 'make', roomId: 'home', name: 'a workbench', dims: { cols: 1, rows: 1 }, steps: benchSteps({ hours: 4 }), startedAt: clock, bench: 'bench', box: 'crate-x', makes: 'workbench', parts: NEEDS, by: ann, ...over };
    room.getMap('moduleBuild').set(`build:home#make:${record.box}@${record.startedAt}`, record);
  };

  it('is read, also of what only a later game makes, and left alone where it is none', () => {
    write({});
    write({ box: 'crate-y', makes: 'time-machine', by: bo, bench: 'shop' });
    expect(makeBuilds().map(({ record }) => record.makes)).toEqual(['workbench', 'time-machine']);
    for (const [i, over] of [{ bench: 7 }, { bench: 'sofa' }, { makes: '' }, { parts: { beam: 1 } }, { parts: { ...NEEDS, beam: -1 } }, { by: { key: '' } }, { by: null }, { steps: [] }].entries()) {
      write({ box: `crate-${i}`, by: { key: `key-${i}`, name: 'X' }, ...over });
    }
    write({ box: 'sofa', by: cy });
    expect(makeBuilds()).toHaveLength(2);
    // And another one of the same player at the same bench waits for nobody: it is not there.
    write({ box: 'crate-z', startedAt: clock + 1 });
    expect(makeBuilds()).toHaveLength(2);
  });

  it('was not worked on for longer than it is there', async () => {
    addMaterials(NEEDS);
    await startMaking('bench', 'workbench', edits, clock);
    const { record } = ownMake('bench')!;
    clock += MIN;
    room.getMap('moduleBuild').set('labor:["home#make:' + record.box + '","hands:bo-key",' + record.startedAt + ',1]', { roomId: `home#make:${record.box}`, dockId: 'hands:bo-key', startedAt: record.startedAt, ms: 99 * MIN, asOf: clock, working: false });
    expect(ownMake('bench')!.hours).toBeLessThanOrEqual(1);
  });

  it('says who is at it', async () => {
    addMaterials(NEEDS);
    await startMaking('bench', 'workbench', edits, clock);
    const text = (): string => buildStatusText(ownMake('bench')!);
    const job = jobIdOf(ownMake('bench')!.record);
    expect(text()).toBe('Nobody is at work on it. Step up to the bench, or set a robot here to Construction.');
    clock += MIN;
    workOn(job, MIN, clock);
    expect(text()).toBe('1 player at work, about 3 min to go.');
    writeFurnitureItem({ id: 'dock', kind: 'charging-dock', pos: { x: -6, z: 0 }, rot: 0, movable: true });
    writeRobotConfig('dock', { routine: 'build' });
    expect(text()).toBe('1 player and 1 robot at work, about 2 min to go.');
  });
});

describe('🔧 tools', () => {
  const all = { beam: 40, plate: 40, insulation: 9, copper: 40 };
  const hoursOf = (): number => totalHours(ownMake('bench')!.record.steps);

  it('are asked for at a workbench: without a trunk only that can be made, and with it all the rest', async () => {
    addMaterials(all);
    deleteFurnitureItem('trunk');
    expect([await startMaking('bench', 'cargo-rack', edits, clock), toolsHere().size, stock()]).toEqual(['no tool', 0, all]);
    const box = await made('storage-trunk');
    // (At the workshop it takes none.)
    expect(await startMaking('shop', 'workbench', edits, clock)).toBeNull();
    const { id, kind } = await unpack(box, beside, around) as { id: string; kind: string };
    expect([kind, readAllFurniture().get(id)?.kind, [...toolsHere()]]).toEqual(['storage-trunk', 'storage-trunk', ['wrench', 'scanner', 'multitool']]);
    expect(await startMaking('bench', 'cargo-rack', edits, clock)).toBeNull();
  });

  it('that players made go into the trunk, whoever’s room it is, and help everybody there from then on', async () => {
    addMaterials(all);
    const before = allThereIs();
    learn('assembly', 1000, 100);
    for (const tool of ['driver', 'gauge']) {
      const box = await made(tool);
      letOpen(box, { ...bo });
      play(bo, {});
      expect([edits(), whyShut(crateOf(box), around)]).toEqual([false, null]);
      expect(await unpack(box, nowhere, around)).toEqual({ id: box, kind: tool });
      play(ann);
    }
    expect([[...toolsHere()], madeToolsIn('trunk').map(({ kind, crate }) => [kind, crate.label.by.name]), allThereIs()]).toEqual([['wrench', 'scanner', 'multitool', 'driver', 'gauge'], [['driver', 'Ann'], ['gauge', 'Ann']], before]);
    // It stands nowhere, and was not put away either.
    const [{ crate }] = madeToolsIn('trunk');
    expect([crate.stands, mayPutOut(crate, true), readAllFurniture().has(crate.id)]).toEqual([false, false, false]);
    // A beginner now is done a third sooner, and has half as many come out broken: 20 in 100 ore cutters.
    play(cy, {});
    crateWith(all);
    luck.is = 0.21;
    expect(await startMaking('bench', 'ore-cutter', edits, clock)).toBeNull();
    expect([hoursOf().toFixed(2), ownMake('bench')!.record.broken]).toEqual(['5.33', undefined]);
    callOffMake(ownMake('bench')!.record, beside);
    luck.is = 0.19;
    expect(await startMaking('bench', 'ore-cutter', edits, clock)).toBeNull();
    expect(ownMake('bench')!.record.broken).toBe(true);
  });

  it('stay in their box where there is no trunk, or one like it, and while they are broken', async () => {
    addMaterials(all);
    const [one, two] = [await made('shears'), await made('shears')];
    luck.is = 0;
    const broken = await made('driver');
    deleteFurnitureItem('trunk');
    expect([await unpack(one, beside, around), await unpack(broken, beside, around)]).toEqual(['no trunk', 'broken']);
    writeFurnitureItem({ id: 'trunk', kind: 'storage-trunk', pos: { x: 9, z: 0 }, rot: 0, movable: true });
    expect([await unpack(one, beside, around), await unpack(two, beside, around)]).toEqual([{ id: one, kind: 'shears' }, 'have']);
    expect(await repairBox(broken, edits)).toBeNull();
    expect(await unpack(broken, beside, around)).toEqual({ id: broken, kind: 'driver' });
    expect(crateOf(two)!.stands).toBe(true);
  });

  it('are taken out again, in their box, by whose they are or who may edit the room, and carried off', async () => {
    addMaterials(all);
    const before = allThereIs();
    const box = await made('shears');
    await unpack(box, beside, around);
    play(bo, {});
    expect([takeToolOut(box, beside, edits()), toolsHere().has('shears')]).toEqual(['somebody was quicker', true]);
    play(ann);
    expect([takeToolOut(box, nowhere, edits()), toolsHere().has('shears')]).toEqual(['there is no free floor near the trunk', true]);
    expect([takeToolOut(box, beside, edits()), toolsHere().has('shears'), crateOf(box)!.stands, crateOf(box)!.label.berth]).toEqual([null, false, true, undefined]);
    expect([takeToolOut(box, beside, edits()), boxOf(crateOf(box)!)?.kind, allThereIs()]).toEqual(['somebody was quicker', 'shears', before]);
  });

  it('are put away with their trunk, and come out of it for good as whose they are puts them out again', async () => {
    addMaterials(all);
    const box = await made('gauge');
    await unpack(box, beside, around);
    deleteFurnitureItem('trunk');
    expect([toolsHere().size, mayPutOut(crateOf(box)!, false)]).toEqual([0, true]);
    // Back in its place, the trunk has it again.
    const trunk = { id: 'trunk', kind: 'storage-trunk' as const, pos: { x: 9, z: 0 }, rot: 0 as const, movable: true };
    writeFurnitureItem(trunk);
    expect(toolsHere().has('gauge')).toBe(true);
    deleteFurnitureItem('trunk');
    expect(putOutAgain(box, beside)).toEqual({ id: box });
    writeFurnitureItem(trunk);
    deleteFurnitureItem(box);
    expect([toolsHere().has('gauge'), mayPutOut(crateOf(box)!, false)]).toEqual([false, true]);
  });

  it('teach whoever made them, also where somebody else was quicker to put them in the trunk', async () => {
    addMaterials(all);
    const box = await made('shears');
    await unpack(box, beside, around);
    expect([piecesOf('assembly'), tendSkills().length > 0, piecesOf('assembly')]).toEqual([0, true, 4]);
    expect([tendSkills(), piecesOf('assembly')]).toEqual([[], 4]);
  });

  it('is there once, whoever puts the same one in at the same time, out of touch with each other', async () => {
    addMaterials(all);
    const box = await made('driver');
    letOpen(box, 'all');
    const [here, there] = [room, copyOf(room)];
    await unpack(box, beside, around);
    enter(there);
    play(bo, {});
    // Bo takes it apart meanwhile, and has what it was made of.
    await takeApartBox(box);
    meet(here, there);
    for (const doc of [here, there]) {
      enter(doc);
      expect([madeToolsIn('trunk').length + (crateOf(box)!.label.holds ? 0 : 1), inside(box)]).toEqual([1, recipeFor('driver')!.needs]);
    }
  });
});

describe('🔌 motors and control boards', () => {
  const plenty = mats({ beam: 60, plate: 60, insulation: 60, copper: 60 });
  const lots = 20 * 60_000;
  beforeEach(() => { writeFurnitureItem({ id: 'fine', kind: 'electronics-bench', pos: { x: 12, z: 0 }, rot: 0, movable: true }); });
  /** What is in this crate, with nothing left out. */
  const all = (id: string): SomeCargo => Object.fromEntries(Object.entries(crateOf(id)!.ore).filter(([, n]) => n > 0));

  it('are in a crate as they are done, two at a time, instead of what they were made of, and stay in crates', async () => {
    addMaterials(plenty);
    const box = await made('motor', 'fine');
    expect([all(box), stock().beam, stock().copper, boxOf(crateOf(box)!), crateOf(box)!.stands]).toEqual([{ motor: 2 }, 58, 56, null, true]);
    expect(tendMakes()).toEqual([]);
    expect([movable(crateOf(box)!, 'out', 'motor', { left: () => Infinity, editsRoom: edits, back: noOre() }), await moveCargo(box, 'out', 'motor', 9, { left: () => Infinity, editsRoom: edits, back: noOre() })]).toEqual([0, 0]);
    // It is a crate like any other: iron goes in with them, and comes out again.
    play(ann, { iron: 3 });
    expect([await moveCargo(box, 'in', 'iron', 3, { left: () => Infinity, editsRoom: edits, back: noOre() }), all(box)]).toEqual([3, { iron: 3, motor: 2 }]);
  });

  it('are asked for with a hull scanner, and teach a skill of their own, by which one more comes out now and then', async () => {
    addMaterials(plenty);
    deleteFurnitureItem('trunk');
    expect(await startMaking('fine', 'motor', edits, clock)).toBe('no tool');
    writeFurnitureItem({ id: 'trunk', kind: 'storage-trunk', pos: { x: 9, z: 0 }, rot: 0, movable: true });
    expect([await startMaking('fine', 'scrubber-small', edits, clock), await startMaking('bench', 'motor', edits, clock)]).toEqual(['gone', 'gone']);
    luck.is = 0;
    const box = await made('motor', 'fine');
    // As many pieces as there were building materials in it. And from then on nothing on the crate says that they were made.
    expect([tendSkills(), piecesOf('electronics'), piecesOf('assembly'), crateOf(box)!.label.holds, tendSkills()]).toEqual([['📈 ELECTRONICS 6: you learned from what you made.'], 6, 0, undefined, []]);
    expect(all(box)).toEqual({ motor: 2 });
    learn('electronics', piecesFor(100), 100);
    const more = await made('board', 'fine');
    expect(all(more)).toEqual({ board: 3 });
    luck.is = 0.41;
    expect(all(await made('board', 'fine'))).toEqual({ board: 2 });
  });

  it('🪢 come out alone: the tubes and valves a hose is made of are in it, and not beside it in its crate', async () => {
    addMaterials(plenty);
    const { id } = newCrate(beside, clock) as { id: string };
    noteCrateCount(id, 'thinair', { in: { ...noOre(), roundtube: 3, valve: 2 }, out: noOre() });
    const box = await made('hose');
    expect([all(box), all(id), stock().insulation]).toEqual([{ hose: 1 }, { roundtube: 1 }, 58]);
  });

  it('go out of crates of one’s own into the box of a machine, whoever’s building materials the rest is', async () => {
    addMaterials(plenty);
    const [motors, boards] = [await made('motor', 'fine'), await made('board', 'fine')];
    expect(materialsAt(edits).gadgets).toEqual({ motor: 2, board: 2 });
    const box = await made('scrubber-small');
    const { needs, also } = recipeFor('scrubber-small')!;
    expect([all(motors), all(boards), all(box), boxOf(crateOf(box)!)?.kind]).toEqual([{ motor: 1 }, { board: 1 }, { beam: 2, plate: 1, insulation: 2, motor: 1, board: 1 }, 'scrubber-small']);
    // It is not short of anything on the way, or once it is unpacked.
    expect([inside(box), also]).toEqual([needs, { motor: 1, board: 1 }]);
    expect(await unpack(box, beside, around)).toMatchObject({ kind: 'scrubber-small' });
    expect([kinds().filter((kind) => kind !== 'cargo-crate'), all(box)]).toEqual([['electronics-bench', 'scrubber-small', 'workbench', 'workshop'], {}]);
    // Another one is made, out of a guest's own crates, and taken apart: all of it is there again.
    play(bo, {});
    expect(await startMaking('bench', 'scrubber-small', edits, clock)).toBe('lacks');
    const own = crateWith(needs);
    expect(await startMaking('bench', 'scrubber-small', edits, clock)).toBe('lacks');
    noteCrateCount(own, 'thinair', { in: { ...asCargo(needs), motor: 4, board: 1 }, out: noOre() });
    const second = await made('scrubber-small');
    expect([all(own), all(motors), await takeApartBox(second), all(second), boxOf(crateOf(second)!)]).toEqual([{ motor: 3 }, { motor: 1 }, null, { beam: 2, plate: 1, insulation: 2, motor: 1, board: 1 }, null]);
  });

  it('go into the crate of them that stands there already, so that there is one crate on the floor and not one more each time', async () => {
    addMaterials(plenty);
    const first = await made('motor', 'fine');
    tendSkills();
    expect([await putTogether(first), all(first)]).toEqual([false, { motor: 2 }]);
    const second = await made('board', 'fine');
    // As its maker finds it there.
    tendSkills();
    await vi.waitFor(() => expect([all(first), crateOf(second)!.stands, all(second)]).toEqual([{ motor: 2, board: 2 }, false, {}]));
    expect(materialsAt(edits).gadgets).toEqual({ motor: 2, board: 2 });
    // Not into one that others may open, or that has something else in it, or is all but full.
    letOpen(first, 'all');
    const third = await made('motor', 'fine');
    expect(await putTogether(third)).toBe(false);
    letOpen(first, 'nobody');
    noteCrateCount(first, 'thinair', { in: { ...noOre(), motor: 45 }, out: noOre() });
    expect(await putTogether(third)).toBe(false);
    noteCrateCount(first, 'thinair', { in: { ...noOre(), motor: 44 }, out: { ...noOre(), motor: 40 } });
    noteCrateCount(third, 'thinair', { in: { ...noOre(), iron: 1 }, out: noOre() });
    expect([await putTogether(third), crateOf(third)!.stands]).toEqual([false, true]);
    noteCrateCount(third, 'thinair', { in: { ...noOre(), iron: 1 }, out: { ...noOre(), iron: 1 } });
    // Nor by anybody but whose they are.
    play(bo, {});
    expect(await putTogether(third)).toBe(false);
    play(ann);
    expect([await putTogether(third), all(first).motor, crateOf(third)!.stands]).toEqual([true, 9, false]);
  });

  it('🚀 of metal go into an engine, which is fitted to the outside of a module straight out of its box', async () => {
    addMaterials(plenty);
    const own = crateWith({});
    const { needs, also } = recipeFor('main-engine')!;
    noteCrateCount(own, 'thinair', { in: { ...noOre(), ...also, valve: 3 }, out: noOre() });
    expect(await startMaking('bench', 'main-engine', edits, clock)).toBe('lacks');
    noteCrateCount(own, 'more', { in: { ...noOre(), valve: 2, nozzle: 1 }, out: noOre() });
    const box = await made('main-engine');
    expect([all(own), inside(box), all(box).bell, all(box).valve, all(box).cylinder]).toEqual([{ valve: 1, nozzle: 1 }, needs, 1, 4, 1]);
    // It hangs outside, or nowhere.
    expect(await unpack(box, nowhere, around)).toBe('no hull');
    const outside: FindSpot = () => ({ x: 6.5, z: 1, rot: 1 });
    const done = await unpack(box, outside, around);
    expect(done).toMatchObject({ kind: 'main-engine' });
    expect(readAllFurniture().get((done as { id: string }).id)).toMatchObject({ kind: 'main-engine', x: 6.5, z: 1, rot: 1 });
    expect([all(box), await unpack(box, outside, around)]).toEqual([{}, 'gone']);
  });

  it('come back in a crate as the work is called off, and are repaired around, without a new one', async () => {
    addMaterials(plenty);
    await made('motor', 'fine');
    await made('board', 'fine');
    expect(await startMaking('bench', 'air-scrubber', edits, clock)).toBeNull();
    const { record } = ownMake('bench')!;
    expect([record.also, materialsAt(edits).gadgets]).toEqual([{ motor: 2, board: 1 }, { motor: 0, board: 1 }]);
    callOffMake(record, beside);
    expect([all(record.box), materialsAt(edits).gadgets]).toEqual([{ beam: 4, plate: 2, insulation: 4, motor: 2, board: 1 }, { motor: 2, board: 2 }]);
    luck.is = 0;
    const broken = await made('air-scrubber');
    expect(await unpack(broken, beside, around)).toBe('broken');
    expect([toRepair(crateOf(broken)!, edits)!.needs, await repairBox(broken, edits), all(broken).motor]).toEqual([mats({ beam: 1, plate: 1, insulation: 1 }), null, 2]);
    expect(await unpack(broken, beside, around)).toMatchObject({ kind: 'air-scrubber' });
  });

  it('are there once, whoever’s games put them down at the same time, or call that off', async () => {
    addMaterials(plenty);
    expect(await startMaking('fine', 'motor', edits, clock)).toBeNull();
    const { record } = ownMake('fine')!;
    workDone(jobIdOf(record));
    const [here, there] = [room, copyOf(room)];
    endMake(record, beside);
    enter(there);
    play(bo, {});
    endMake(record, beside);
    meet(here, there);
    for (const doc of [here, there]) {
      enter(doc);
      expect(all(record.box)).toEqual({ motor: 2 });
    }
    // Called off by one as another finishes it: then they are motors all the same, and nothing else.
    play(ann);
    expect(await startMaking('fine', 'motor', edits, clock)).toBeNull();
    const second = ownMake('fine')!.record;
    clock += lots;
    workOn(jobIdOf(second), lots, clock);
    const [one, two] = [room, copyOf(room)];
    callOffMake(second, beside);
    enter(two);
    endMake(second, beside);
    meet(one, two);
    enter(one);
    expect([all(second.box), stock().beam, stock().copper]).toEqual([{ motor: 2 }, 56, 52]);
  });

  it('are said to be there by the panel and the news', async () => {
    addMaterials(plenty);
    const at = workingAt({ itemId: 'fine', kind: 'electronics-bench', editsRoom: edits, find: beside, blocked: () => null }, () => clock);
    await at.panel.press('make:motor');
    const { record } = ownMake('fine')!;
    tendMakes();
    at.tend();
    workDone(jobIdOf(record));
    endMake(record, beside);
    at.tend();
    expect(at.panel.html()).toContain('✅ 2 motors are in a crate of yours here.');
    expect(tendMakes()).toEqual(['🔌 You made 2 motors. They are in a crate of yours here: a WORKBENCH in the same room takes them out of that, or you sell them on the MARKET.']);
    deleteFurnitureItem('trunk');
    await at.panel.press('make:motor');
    expect(at.panel.html()).toContain('There is no hull scanner in this room any more.');
  });
});
