/**
 * 🛢️ What a player does with the gas cans in a room (gasCanHere.ts): out of a module's tanks,
 * through a door on a pallet jack, and into another module's. At random, with several games:
 * gasCanRandom.test.ts.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

const player = vi.hoisted(() => ({ me: { key: 'ann-key', name: 'Ann' } }));
vi.mock('./identity', () => ({ getPlayerId: () => player.me.name, getPlayerName: () => player.me.name }));
vi.mock('./keypair', () => ({ getIdentityPub: () => player.me.key }));
vi.mock('./armsTab', () => ({ hasArms: () => true }));

import { setAirHere, setAirLook } from './airState';
import { getJack, pickUp, setDown, settleMoves, whyStays, type Around } from './armsHere';
import type { Cargo } from './cargo';
import { settleCo2 } from './co2Here';
import { MAX_CRATES } from './crates';
import { bindCratesDoc, crateOf, crates, isFullOfCrates, loadInCans, noteCrateCount, unitsInCrates, writeCrate } from './cratesDoc';
import { letOpen, mayTakeAway, moveCargo, newCrate, sendTo, settleCrates, takeAway, type AtCrate, type FindSpot } from './cratesHere';
import { setRoomStateArrivedCheck } from './croupier';
import { putOnHull } from './exteriorDoc';
import { FURNITURE, type FurnitureItem } from './furniture';
import { bindFurnitureDoc, deleteFurnitureItem, readAllFurniture, writeFurnitureItem } from './furnitureDoc';
import type { Fluid } from './gasCan';
import { TANKS, allTanks, pourOver, pourable, tanksFor } from './gasCanHere';
import type { GasWord } from './gasWords';
import { bindIceFuelDoc, noteIceFuel } from './iceFuelDoc';
import { noMaterials } from './moduleBuild';
import { bindModuleBuildDoc } from './moduleBuildDoc';
import { bindMovesDoc } from './movesDoc';
import { noOre, oreOf } from './ore';
import { inArms } from './orePack';
import { bindShipDoc, readFuelLevel, readPropellants, refoldFuel, writeFuelLevel } from './shipDoc';
import { shipTanks } from './shipTanks';
import type { AirHere } from './stationAir';
import { bindStationAtlasDoc, harvestIntoAtlas, readAtlas } from './stationAtlas';
import { bindTapsDoc, noteTaps, tapped } from './tapsDoc';
import { bindWarehouseDoc } from './warehouseDoc';
import { bindWaterDoc, noteMelted, ownWater } from './waterDoc';
import { setWaterBeside, waterHere } from './waterHere';

const [ann, bo, cy] = ['Ann', 'Bo', 'Cy'].map((name) => ({ key: `${name.toLowerCase()}-key`, name }));
const stores = new Map<string, Map<string, string>>();
let [full, arrived] = [false, true];
/** The modules by name, with the engine tanks and the CO₂ tanks that each has. */
const rooms = new Map<string, { doc: Y.Doc; engine: number; co2: number }>();
let room = '';

function play(who: typeof ann): void {
  player.me = who;
  if (!stores.has(who.key)) stores.set(who.key, new Map([['ssf-ore-pack', JSON.stringify({ id: who.name })]]));
}
const piece = (id: string, kind: FurnitureItem['kind']): FurnitureItem => ({ id, kind, pos: { x: 4, z: 4 }, rot: 0, movable: true });
const NOW = Date.now() - 60_000;

function enter(id: string, copy?: Y.Doc): void {
  const { doc, engine } = rooms.get(id)!;
  const here = copy ?? doc;
  room = id;
  bindModuleBuildDoc(here, id);
  bindWaterDoc(here);
  bindFurnitureDoc(here);
  bindCratesDoc(here);
  bindMovesDoc(here);
  bindWarehouseDoc(here);
  bindShipDoc(here);
  bindIceFuelDoc(here);
  bindTapsDoc(here);
  bindStationAtlasDoc(here, { roomId: id, isPassagePublic: () => true });
  FURNITURE.splice(0, FURNITURE.length, ...Array.from({ length: engine }, (_, i) => piece(`tank-${i}`, 'fuel-tank')));
  harvestIntoAtlas({ roomId: id, name: id, doors: [] });
  look();
}
/** The air of a station that is this module alone, as main.ts works it out. */
function look(): void {
  const { co2 } = rooms.get(room)!;
  const word = readAtlas()[room]?.co2;
  setAirHere({ co2: { held: word?.held ?? 0, hold: co2, scrubs: 0, rate: 0, tanks: [{ roomId: room, hold: co2, ...(word && { word }) }] } } as unknown as AirHere);
}
function build(id: string, { engine = 3, co2 = 0 } = {}): void {
  rooms.set(id, { doc: new Y.Doc(), engine, co2 });
  enter(id);
  writeFurnitureItem(piece('sofa', 'sofa-back'));
  writeFurnitureItem(piece('computer', 'wall-computer'));
}
/** The word on this module's CO₂. */
const co2Is = (held: number, more: Partial<GasWord> = {}): void => {
  const { doc, co2 } = rooms.get(room)!;
  const atlas = doc.getMap('atlas');
  atlas.set(room, { ...(atlas.get(room) as object), roomId: room, name: room, doors: {}, updatedAt: Date.now(), co2: { held, hold: co2, rate: 0, at: NOW, ...more } });
  look();
};
const beside: FindSpot = () => ({ x: 1, z: 2 });
const at = (over: Partial<AtCrate> = {}): AtCrate => ({ left: () => Infinity, editsRoom: () => true, back: noOre(), ...over });
function can(when = 5): string {
  const put = newCrate(beside, when, 'can');
  if (typeof put === 'string') throw new Error(put);
  return put.id;
}
const inIt = (id: string): Record<string, number> => Object.fromEntries(Object.entries(crateOf(id)!.ore).filter(([, n]) => n > 0));
const owes = (id: string): Record<string, number> => Object.fromEntries(Object.entries(crateOf(id)!.owes).filter(([, n]) => n > 0));
const holds = (): number => shipTanks().length * 100;
const each = (): [number, number] => { const { hydrogen, oxygen } = readPropellants(holds()); return [hydrogen, oxygen]; };
const tanks = (kind: Fluid): unknown[] => { const { has, out, room: free, kept } = tanksFor(kind); return [has, out, free, kept]; };
const fill = (id: string, kind: Fluid, most = Infinity, here = at()) => pourOver(id, 'in', kind, most, here);
const empty = (id: string, kind: Fluid, most = Infinity, here = at()) => pourOver(id, 'out', kind, most, here);
/** Somebody on their way with a pallet jack. */
const rider: Around = { editsRoom: () => false, inUse: () => false, kept: () => null, barred: () => false, left: () => Infinity, isAt: () => false };
async function take(id: string, to: string): Promise<string> {
  if (!inArms()) await getJack();
  expect(await pickUp(id, rider)).toMatchObject({ id });
  enter(to);
  const down = await setDown(beside, rider);
  if (typeof down === 'string') throw new Error(down);
  return down.id;
}

const before = FURNITURE.splice(0);
afterAll(() => {
  FURNITURE.splice(0, FURNITURE.length, ...before);
  setAirHere(null);
  setAirLook(() => {});
});
beforeEach(() => {
  stores.clear();
  rooms.clear();
  [full, arrived] = [false, true];
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => stores.get(player.me.key)!.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (full && k === 'ssf-ore-pack') throw new Error('quota');
      stores.get(player.me.key)!.set(k, v);
    },
    removeItem: (k: string) => { stores.get(player.me.key)!.delete(k); },
  });
  vi.stubGlobal('navigator', {});
  setRoomStateArrivedCheck(() => arrived);
  setAirLook(look);
  setWaterBeside([]);
  play(ann);
  build('shuttle');
  build('ferry');
});

describe('hydrogen and oxygen', () => {
  it('go into a can as far as they were made of ice there, and what REFUEL gives stays in the ship', async () => {
    writeFuelLevel(100, 300);
    expect(tanks('hydrogen')).toEqual([100, 0, 200, 'free']);
    noteIceFuel('Zoe', 160);
    expect([tanks('hydrogen'), tanks('oxygen')]).toEqual([[260, 160, 40, 'free'], [260, 160, 40, 'free']]);
    const [a, b] = [can(), can(6)];
    expect(await fill(a, 'hydrogen', 50)).toBe(50);
    expect(await fill(a, 'hydrogen')).toBe(110);
    expect([inIt(a), each(), readFuelLevel(300)]).toEqual([{ hydrogen: 160 }, [100, 260], 100]);
    // The ship's own record has that at once, for games that know nothing of cans.
    expect(rooms.get('ferry')!.doc.getMap('ship').get('fuel')).toMatchObject({ level: 100, settled: { onTop: { hydrogen: 0, oxygen: 160 } } });
    expect([tanks('hydrogen'), tanks('oxygen')]).toEqual([[100, 0, 200, 'free'], [260, 160, 40, 'free']]);
    expect(await fill(a, 'hydrogen')).toBe(0);
    // One thing at a time in a can, and the other one has a can of its own.
    expect([await fill(a, 'oxygen'), await fill(b, 'oxygen', 60)]).toEqual([0, 60]);
    expect([inIt(b), each()]).toEqual([{ oxygen: 60 }, [100, 200]]);
    // REFUEL brings both up to 100, and nothing of that comes out.
    writeFuelLevel(40, 300);
    writeFuelLevel(100, 300);
    expect([each(), tanks('hydrogen')[1], tanks('oxygen')[1]]).toEqual([[100, 140], 0, 40]);
  });

  it('are no more than was made of ice there, or poured in, where a ferry was filled for nothing', async () => {
    writeFuelLevel(300, 300);
    expect(tanks('hydrogen')).toEqual([300, 0, 0, 'given']);
    writeFuelLevel(250, 300);
    noteIceFuel('Zoe', 30);
    expect(tanks('hydrogen')).toEqual([280, 30, 20, 'given']);
    const id = can();
    expect(await fill(id, 'hydrogen')).toBe(30);
    expect([await fill(id, 'hydrogen'), inIt(id), each()]).toEqual([0, { hydrogen: 30 }, [250, 280]]);
    // What came back in may go out again, and no more.
    expect(await empty(id, 'hydrogen', 10)).toBe(10);
    expect([tanks('hydrogen'), tapped('in', 'hydrogen'), tapped('out', 'hydrogen')]).toEqual([[260, 10, 40, 'given'], 30, 10]);
  });

  it('go from ship to ship on a pallet jack, and are burnt there', async () => {
    build('station', { engine: 9 });
    noteIceFuel('Zoe', 900);
    const [h, o] = [can(), can(6)];
    expect([await fill(h, 'hydrogen'), await fill(o, 'oxygen')]).toEqual([800, 800]);
    expect([each(), loadInCans(rooms.get('station')!.doc), unitsInCrates()]).toEqual([[100, 100], 80, 80]);
    const there = await take(h, 'ferry');
    expect([there, inIt(there), readAllFurniture().get(there)?.kind, crateOf(there)!.label.by]).toEqual([expect.stringMatching(/^can-\w{6,10}$/), { hydrogen: 800 }, 'gas-can', ann]);
    writeFuelLevel(50, 300);
    expect(tanks('hydrogen')).toEqual([50, 0, 250, 'free']);
    expect(await empty(there, 'hydrogen')).toBe(250);
    expect([each(), readFuelLevel(300), inIt(there)]).toEqual([[300, 50], 50, { hydrogen: 550 }]);
    enter('station');
    expect([crateOf(h)?.stands, inIt(o)]).toEqual([false, { oxygen: 800 }]);
    const other = await take(o, 'ferry');
    expect(await empty(other, 'oxygen', 100)).toBe(100);
    expect([each(), readFuelLevel(300)]).toEqual([[300, 150], 150]);
    // What is left of it goes back home.
    enter('ferry');
    const back = await take(there, 'station');
    expect([inIt(back), await empty(back, 'hydrogen'), each()]).toEqual([{ hydrogen: 550 }, 550, [650, 100]]);
  });

  it('stay where they are while a ferry’s timetable flies the ship', async () => {
    noteIceFuel('Zoe', 300);
    const id = can();
    await fill(id, 'hydrogen', 60);
    const route = await import('./shipRoute');
    const flies = vi.spyOn(route, 'routeRulesFlightNow').mockReturnValue(true);
    expect([tanks('hydrogen'), await fill(id, 'hydrogen'), await empty(id, 'hydrogen')]).toEqual([[240, 0, 0, 'route'], 0, 0]);
    // (Into another can it goes all the same.)
    const other = can(6);
    expect(await pourOver(id, 'out', 'hydrogen', 10, at(), other)).toBe(10);
    flies.mockRestore();
    expect(await empty(id, 'hydrogen')).toBe(50);
  });

  it('are whole units, whatever part of one an engine burnt', async () => {
    noteIceFuel('Zoe', 300);
    writeFuelLevel(250.4, 300);
    expect(tanks('hydrogen')).toEqual([250, 150, 49, 'free']);
    const id = can();
    expect(await fill(id, 'hydrogen')).toBe(150);
    expect([inIt(id), each().map((n) => Math.round(n * 10) / 10)]).toEqual([{ hydrogen: 150 }, [100.4, 250.4]]);
    expect(await empty(id, 'hydrogen')).toBe(150);
    expect([inIt(id), tanks('hydrogen')]).toEqual([{}, [250, 150, 49, 'free']]);
  });
});

describe('water and CO₂', () => {
  const tankFor = (id: string): void => putOnHull(rooms.get(id)!.doc, { side: 'ridge', across: 3, long: 12, along: 0, kind: 'water', took: noMaterials(), job: 'hub@1' });

  it('💧 is what went into the module and no pool needs, and it is there for whoever builds or pours it in elsewhere', async () => {
    expect(allTanks().find(({ kind }) => kind === 'water')).toEqual({ kind: 'water', has: 0, holds: 0, out: 0, room: 0 });
    for (const id of ['shuttle', 'ferry']) { tankFor(id); enter(id); }
    noteMelted('Zoe', 60);
    const id = can();
    expect(await fill(id, 'water')).toBe(50);
    expect([inIt(id), waterHere().left, ownWater().brought, tanks('water')]).toEqual([{ water: 50 }, 10, 10, [10, 10, 70, undefined]]);
    const there = await take(id, 'shuttle');
    expect([await empty(there, 'water', 20), inIt(there), waterHere().left]).toEqual([20, { water: 30 }, 20]);
    // What came in at another module of the station goes out there.
    setWaterBeside([{ roomId: 'annex', name: 'Annex', water: { brought: 7, pools: [] } }]);
    expect(tanks('water')).toEqual([27, 20, 53, undefined]);
    setWaterBeside([]);
    // A pool that comes there takes what it needs, and that is nothing for a can.
    writeFurnitureItem(piece('p', 'lazy-pool'));
    expect([tanks('water'), await fill(can(9), 'water')]).toEqual([[0, 0, 90, undefined], 0]);
    expect([await empty(there, 'water'), inIt(there), waterHere().left]).toEqual([30, {}, 20]);
  });

  it('🌫️ is what is in the module’s own tanks, and a word on those keeps count', async () => {
    build('garden', { co2: 48_000 });
    build('house', { co2: 20_000 });
    enter('garden');
    co2Is(30_700);
    const id = can();
    expect(tanks('carbondioxide')).toEqual([30, 30, 17, undefined]);
    expect(await fill(id, 'carbondioxide', 25)).toBe(25);
    expect([inIt(id), readAtlas().garden.co2, tanks('carbondioxide')]).toEqual([
      { carbondioxide: 25 }, { held: 5_700, hold: 48_000, rate: 0, at: expect.any(Number), cans: -25_000 }, [5, 5, 42, undefined]]);
    const there = await take(id, 'house');
    expect(await empty(there, 'carbondioxide')).toBe(20);
    expect([inIt(there), readAtlas().house.co2, await empty(there, 'carbondioxide')]).toEqual([{ carbondioxide: 5 }, expect.objectContaining({ held: 20_000, cans: 20_000 }), 0]);
    // The word of a game that knows nothing of what went out comes in later, and is put right.
    enter('garden');
    co2Is(31_000, { at: Date.now() + 5, cans: 0 });
    expect(tanks('carbondioxide')[0]).toBe(31);
    settleCo2();
    expect([readAtlas().garden.co2, tanks('carbondioxide')[0]]).toEqual([expect.objectContaining({ held: 6_000, cans: -25_000 }), 6]);
    settleCo2();
    expect(tanks('carbondioxide')[0]).toBe(6);
    // One of a game from before gas cans says nothing of them: that is how it is.
    co2Is(12_000, { at: Date.now() + 10 });
    settleCo2();
    expect(tanks('carbondioxide')[0]).toBe(12);
  });

  it('🌫️ is right again where a game that had not heard of the last word on them put an older one there', async () => {
    build('garden', { co2: 48_000 });
    co2Is(30_000);
    expect(await fill(can(), 'carbondioxide', 25)).toBe(25);
    const last = readAtlas().garden.co2;
    // (Whose player has never been here, so that they know no other.)
    play(bo);
    localStorage.removeItem('ssf-station-atlas');
    rooms.get('garden')!.doc.getMap('atlas').delete('garden');
    enter('garden');
    co2Is(30_000);
    expect([readAtlas().garden.co2, tanks('carbondioxide')[0]]).toEqual([expect.objectContaining({ held: 30_000, at: NOW }), 5]);
    settleCo2();
    expect(readAtlas().garden.co2).toEqual(last);
    // And where nobody ever said how much of that is in it, none is.
    rooms.get('garden')!.doc.getMap('taps').delete('co2');
    localStorage.removeItem('ssf-station-atlas');
    rooms.get('garden')!.doc.getMap('atlas').delete('garden');
    enter('garden');
    co2Is(29_000);
    expect(tanks('carbondioxide')[0]).toBe(29);
    settleCo2();
    expect([readAtlas().garden.co2, tanks('carbondioxide')[0]]).toEqual([expect.objectContaining({ held: 4_000, cans: -25_000 }), 4]);
  });

  it('💧 is counted on from what the module has down, where the pack has lost its count, as v0.60.0 drops it', async () => {
    tankFor('ferry');
    enter('ferry');
    noteMelted('Zoe', 60);
    const id = can();
    await fill(id, 'water', 20);
    const pack = stores.get(ann.key)!;
    const { parts, ...rest } = JSON.parse(pack.get('ssf-ore-pack')!) as Record<string, unknown>;
    expect(Object.keys(parts as object)).toEqual(['ferry']);
    pack.set('ssf-ore-pack', JSON.stringify(rest));
    expect([await fill(id, 'water', 5), inIt(id), waterHere().left]).toEqual([5, { water: 25 }, 35]);
    expect([await empty(id, 'water'), inIt(id), waterHere().left]).toEqual([25, {}, 60]);
  });

  it('🌫️ goes out only as far as it is still there, though the word on the tanks is from before somebody else took some', async () => {
    build('garden', { co2: 48_000 });
    co2Is(30_000);
    // (Bo's game has written down that, and its new word on the tanks is on its way.)
    noteTaps('Bo', { in: { ...noOre(), carbondioxide: 22 }, out: noOre() });
    expect(tanks('carbondioxide')[0]).toBe(30);
    const id = can();
    expect([await fill(id, 'carbondioxide'), inIt(id), tanks('carbondioxide')[0]]).toEqual([8, { carbondioxide: 8 }, 0]);
  });

  it('🌫️ is nothing where there are no tanks for it, or the air is not known yet', async () => {
    const id = can();
    noteCrateCount(id, 'Zoe', { in: { ...noOre(), carbondioxide: 9 }, out: noOre() });
    expect([tanks('carbondioxide'), await empty(id, 'carbondioxide')]).toEqual([[0, 0, 0, undefined], 0]);
    setAirHere(null);
    expect([tanks('carbondioxide'), await empty(id, 'carbondioxide'), inIt(id)]).toEqual([[0, 0, 0, undefined], 0, { carbondioxide: 9 }]);
  });
});

describe('who may', () => {
  beforeEach(() => {
    enter('ferry');
    noteIceFuel('Zoe', 300);
  });

  it('fill it out of the tanks: who may edit the room, whosever the can is', async () => {
    const id = can();
    play(bo);
    const here = at({ editsRoom: () => false });
    expect(await fill(id, 'hydrogen', 60, here)).toBe(0);
    here.editsRoom = () => true;
    expect(await fill(id, 'hydrogen', 60, here)).toBe(60);
    // What they have just put in they may put back, and no more than that.
    play(cy);
    await fill(id, 'hydrogen', 20);
    play(bo);
    expect([await empty(id, 'hydrogen', Infinity, here), await empty(id, 'hydrogen', Infinity, here), inIt(id)]).toEqual([60, 0, { hydrogen: 20 }]);
  });

  it('empty it: whoever can open it, into the tanks or another can, whoever’s room it is', async () => {
    const [id, other] = [can(), can(6)];
    await fill(id, 'oxygen', 90);
    play(bo);
    const guest = (): AtCrate => at({ editsRoom: () => false });
    expect([await empty(id, 'oxygen', Infinity, guest()), await pourOver(id, 'out', 'oxygen', Infinity, guest(), other)]).toEqual([0, 0]);
    play(ann);
    letOpen(id, bo);
    play(bo);
    expect([await empty(id, 'oxygen', 40, guest()), await pourOver(id, 'out', 'oxygen', 30, guest(), other)]).toEqual([40, 30]);
    expect([inIt(id), inIt(other), each()]).toEqual([{ oxygen: 20 }, { oxygen: 30 }, [300, 250]]);
    // Out of one that is shut to them nothing is poured into theirs either.
    expect(await pourOver(id, 'in', 'oxygen', Infinity, guest(), other)).toBe(0);
  });

  it('carry it: whoever can open it, and anybody once it is sent somewhere', async () => {
    const id = can();
    expect(whyStays(id, rider)).toBe('big');
    await getJack();
    expect(whyStays(id, rider)).toBeNull();
    play(bo);
    await getJack();
    expect(whyStays(id, rider)).toBe('shut');
    play(ann);
    sendTo(id, { station: 'moon', room: 'moon-dock', name: 'Moon base' });
    play(bo);
    expect(whyStays(id, rider)).toBeNull();
  });

  it('take it away: whose it is, once it is empty', async () => {
    const id = can();
    await fill(id, 'hydrogen', 5);
    expect([mayTakeAway(crateOf(id)!, true), await empty(id, 'hydrogen'), mayTakeAway(crateOf(id)!, true)]).toEqual([false, 5, true]);
    takeAway(id, true);
    expect([readAllFurniture().has(id), crateOf(id)?.stands]).toEqual([false, false]);
    // It comes out again as the next one, and no crate does.
    const [crate, again] = [newCrate(beside, 7), newCrate(beside, 8, 'can')] as Array<{ id: string }>;
    expect([crate.id, again.id]).toEqual([expect.stringMatching(/^crate-/), id]);
  });
});

describe('a can', () => {
  beforeEach(() => {
    enter('ferry');
    noteIceFuel('Zoe', 300);
  });

  it('takes no ore, and a crate nothing out of the tanks', async () => {
    const [id, { id: crate }] = [can(), newCrate(beside, 6) as { id: string }];
    stores.get(ann.key)!.set('ssf-ore-pack', JSON.stringify({ id: 'Ann', iron: 9 }));
    expect([await moveCargo(id, 'in', 'iron', 5, at()), await fill(crate, 'hydrogen')]).toEqual([0, 0]);
    expect(await fill(id, 'hydrogen', 8)).toBe(8);
    // Nor does it go into a crate, or from one can into the same, or into one that is not there or was put away.
    const gone = can(7);
    takeAway(gone, true);
    for (const other of [crate, id, 'can-gone', gone]) {
      for (const way of ['in', 'out'] as const) expect([other, way, await pourOver(id, way, 'hydrogen', 5, at(), other)]).toEqual([other, way, 0]);
    }
    expect([inIt(id), inIt(crate), inIt(gone)]).toEqual([{ hydrogen: 8 }, {}, {}]);
  });

  it('is poured into another one beside it, as far as that holds', async () => {
    const [a, b] = [can(), can(6)];
    noteCrateCount(a, 'Zoe', { in: { ...noOre(), hydrogen: 700 }, out: noOre() });
    noteCrateCount(b, 'Zoe', { in: { ...noOre(), hydrogen: 600 }, out: noOre() });
    expect(pourable(crateOf(a)!, 'out', 'hydrogen', at(), b)).toBe(400);
    // (A ship that can carry no more: it is aboard already.)
    expect(await pourOver(a, 'out', 'hydrogen', Infinity, at({ left: () => 0 }), b)).toBe(400);
    expect([inIt(a), inIt(b)]).toEqual([{ hydrogen: 300 }, { hydrogen: 1000 }]);
    expect(await pourOver(a, 'in', 'hydrogen', 50, at({ left: () => 0 }), b)).toBe(50);
    expect([inIt(a), inIt(b), tapped('in', 'hydrogen')]).toEqual([{ hydrogen: 350 }, { hydrogen: 950 }, 0]);
  });

  it('is filled no further than a ship can carry', async () => {
    const id = can();
    expect(await fill(id, 'hydrogen', Infinity, at({ left: () => 4 }))).toBe(80);
    expect(await fill(id, 'hydrogen', Infinity, at({ left: () => 0 }))).toBe(0);
    // What isn't full of one unit is filled up.
    expect(await empty(id, 'hydrogen', 7)).toBe(7);
    expect([await fill(id, 'hydrogen', Infinity, at({ left: () => 0 })), inIt(id)]).toEqual([7, { hydrogen: 80 }]);
  });

  it('is one of the crates that stand in a room, for how many there may be', () => {
    for (let i = 0; i < MAX_CRATES - 1; i++) can(10 + i);
    expect(isFullOfCrates()).toBe(false);
    can(99);
    expect([isFullOfCrates(), newCrate(beside, 100, 'can'), newCrate(beside, 100)]).toEqual([true, 'many', 'many']);
  });

  it('stays as it is where nothing can be written down, or there is no telling whose tanks it would be', async () => {
    const id = can();
    full = true;
    expect([await fill(id, 'hydrogen'), inIt(id), each()]).toEqual(['unsaved', {}, [300, 300]]);
    full = false;
    arrived = false;
    expect(await fill(id, 'hydrogen')).toBe('coming');
    arrived = true;
    deleteFurnitureItem(id);
    expect(await fill(id, 'hydrogen')).toBe(0);
    rooms.set('', rooms.get('ferry')!);
    enter('');
    const nameless = can(8);
    expect(await fill(nameless, 'hydrogen')).toBe(0);
    // Who has walked off by the time it is their turn wants nothing of it.
    enter('ferry');
    const other = can(9);
    expect([await pourOver(other, 'in', 'hydrogen', 5, at(), TANKS, () => false), inIt(other)]).toEqual([0, {}]);
  });
});

describe('what a player was cut off from writing', () => {
  /** The room as it was before the last thing that somebody did there. */
  const copyOf = (id: string): Y.Doc => { const doc = new Y.Doc(); Y.applyUpdate(doc, Y.encodeStateAsUpdate(rooms.get(id)!.doc)); return doc; };

  it('is written down on their next visit, in the tanks and in the can', async () => {
    build('garden', { co2: 48_000 });
    putOnHull(rooms.get('garden')!.doc, { side: 'ridge', across: 3, long: 12, along: 0, kind: 'water', took: noMaterials(), job: 'hub@1' });
    enter('garden');
    noteIceFuel('Zoe', 300);
    noteMelted('Zoe', 40);
    co2Is(20_000);
    const kinds: Fluid[] = ['hydrogen', 'oxygen', 'water', 'carbondioxide'];
    const all = kinds.map((_, i) => can(5 + i));
    const [was, there] = [copyOf('garden'), [100, 60, 30, 15]];
    // They fill one with each, in a game that never gets a word out.
    enter('garden', was);
    for (const [i, kind] of kinds.entries()) expect(await fill(all[i], kind, there[i])).toBe(there[i]);
    enter('garden');
    co2Is(20_000);
    expect(all.map(inIt)).toEqual([{}, {}, {}, {}]);
    settleCrates();
    settleCo2();
    refoldFuel(300);
    expect(all.map(inIt)).toEqual(kinds.map((kind, i) => ({ [kind]: there[i] })));
    expect([each(), waterHere().left, tanks('carbondioxide')[0]]).toEqual([[200, 240], 10, 5]);
    // And that it was once, however often they look.
    let writes = 0;
    rooms.get('garden')!.doc.on('update', () => writes++);
    for (let i = 0; i < 3; i++) { settleCrates(); settleCo2(); refoldFuel(300); }
    expect(writes).toBe(0);
  });

  it('is in both or in neither, whichever tab they did it in', async () => {
    enter('ferry');
    noteIceFuel('Zoe', 300);
    const id = can();
    const other = copyOf('ferry');
    expect(await fill(id, 'hydrogen', 50)).toBe(50);
    // Their other tab has not heard of it, and knows it from the pack.
    enter('ferry', other);
    expect([await empty(id, 'hydrogen', Infinity), inIt(id), each()]).toEqual([50, {}, [300, 300]]);
    enter('ferry');
    settleCrates();
    refoldFuel(300);
    expect([inIt(id), each(), tapped('in', 'hydrogen'), tapped('out', 'hydrogen')]).toEqual([{}, [300, 300], 50, 50]);
  });

  it('makes up for what two took out of one can at the same moment', async () => {
    enter('ferry');
    noteIceFuel('Zoe', 300);
    const id = can();
    letOpen(id, 'all');
    await fill(id, 'hydrogen', 200);
    const other = copyOf('ferry');
    expect(await empty(id, 'hydrogen')).toBe(200);
    play(bo);
    enter('ferry', other);
    writeFuelLevel(50, 300);
    expect(await empty(id, 'hydrogen')).toBe(200);
    Y.applyUpdate(rooms.get('ferry')!.doc, Y.encodeStateAsUpdate(other));
    enter('ferry');
    expect([inIt(id), owes(id)]).toEqual([{}, { hydrogen: 200 }]);
    expect(pourable(crateOf(id)!, 'in', 'oxygen', at())).toBe(0);
    play(ann);
    refoldFuel(300);
    expect(await fill(id, 'hydrogen', 60)).toBe(60);
    expect([inIt(id), owes(id)]).toEqual([{}, { hydrogen: 140 }]);
  });

  it('…with one on a jack, as with a crate: it left, and it is there', async () => {
    enter('ferry');
    noteIceFuel('Zoe', 300);
    const id = can();
    await fill(id, 'hydrogen', 40);
    const was = copyOf('ferry');
    await getJack();
    await pickUp(id, rider);
    rooms.get('ferry')!.doc = was;
    enter('ferry');
    expect(readAllFurniture().has(id)).toBe(true);
    settleMoves();
    expect([readAllFurniture().has(id), crates().map((one) => [one.id, one.stands]), inArms()?.load?.crate?.ore]).toEqual([false, [[id, false]], { ...noOre(), hydrogen: 40 }]);
  });
});

it('is no can as long as there is only a label, and what is in one that was put away is still aboard', () => {
  writeCrate('can-x', { by: bo, at: 3, opens: [] });
  expect([crateOf('can-x')?.stands, pourable(crateOf('can-x')!, 'in', 'hydrogen', at())]).toEqual([false, 0]);
  const cargo: Cargo = { ...oreOf({ iron: 2 }), hydrogen: 5 };
  noteCrateCount('can-x', 'Zoe', { in: cargo, out: noOre() });
  expect([loadInCans(), pourable(crateOf('can-x')!, 'in', 'hydrogen', at())]).toEqual([1, 0]);
});
