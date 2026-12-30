/**
 * 🍅 Picking what is ripe on a plant rack, and giving the rest CO₂ out of the station's
 * tanks (plantsHere.ts, co2Here.ts), as the room and the station have it then.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  const store = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
    removeItem: (k: string) => { store.delete(k); },
  };
});

import * as Y from 'yjs';
import { airHere, setAirHere, setAirLook } from './airState';
import { CO2_UNIT } from './co2';
import { co2Here, co2ToTell } from './co2Here';
import { setRoomStateArrivedCheck } from './croupier';
import type { GasWord } from './gasWords';
import { SHELVES, hoursLeft } from './plants';
import { createPlantRackUI } from './plantRackUI';
import { readPack, stowOre } from './orePack';
import { feedPlants, pickCotton, pickCrop, sowCotton, sowFood } from './plantsHere';
import { dismantleInAtlas, harvestIntoAtlas, notePowerInAtlas, readAtlas } from './stationAtlas';
import { airAndPowerAt } from './stationAir';
import { bindWaterDoc, growsCotton, noteShelves, noteSown, sownOn } from './waterDoc';

const HOUR = 3_600_000;
const NOW = 1_800_000_000_000;
const power = { use: 0, make: 0, air: { builtIn: 2, oxygen: 0, scrubs: 4, plants: 0, players: 2 } };
const word = (units: number, over: Partial<GasWord> = {}): GasWord => ({ held: units * CO2_UNIT, hold: 48 * CO2_UNIT, rate: 0, at: Date.now(), ...over });

/** What main.ts does every few seconds, and at once before anything is taken out. */
const lookAgain = (): void => setAirHere(airAndPowerAt(readAtlas(), 'module-a', { cols: 2, rows: 2 }, 2, Date.now()).air);
const tell = (tank?: number): void => harvestIntoAtlas({ roomId: 'module-a', name: 'A', power: { ...power, ...(tank && { co2Tank: tank * CO2_UNIT }) }, doors: [] });
const hold = (tank?: number): void => {
  tell(tank);
  lookAgain();
};
const left = (): number[] => SHELVES.map((crop) => hoursLeft(crop, sownOn('r')[crop.name]!, Date.now()));

let doc: Y.Doc;
beforeEach(() => {
  localStorage.removeItem('ssf-station-atlas');
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  setAirHere(null);
  setAirLook(lookAgain);
  setRoomStateArrivedCheck(() => true);
  bindWaterDoc(doc = new Y.Doc());
  doc.getMap('water').set('pool:r', NOW - 6 * HOUR);
  noteSown(['r'], NOW - 5 * HOUR);
});

describe('picking', () => {
  it('takes what is ripe, once, and that grows again', () => {
    expect([pickCrop('r', 'lettuce'), pickCrop('r', 'lettuce'), pickCrop('r', 'basil')]).toEqual([true, false, false]);
    expect(left()).toEqual([19, 5, 4]);
    vi.setSystemTime(NOW + 5 * HOUR);
    expect([pickCrop('r', 'basil'), pickCrop('r', 'lettuce')]).toEqual([true, true]);
    expect(left()).toEqual([14, 7, 4]);
  });

  it('waits, as giving CO₂ does, until the room says what somebody else did there meanwhile', () => {
    // The room's own document: the lettuce was picked an hour ago. Here is the copy from before.
    const host = new Y.Doc();
    Y.applyUpdate(host, Y.encodeStateAsUpdate(doc));
    bindWaterDoc(host);
    noteShelves('r', { lettuce: NOW - HOUR });
    bindWaterDoc(doc);
    let arrived = false;
    setRoomStateArrivedCheck(() => arrived);
    hold(48);
    notePowerInAtlas({ 'module-a': { co2: word(12) } });
    lookAgain();
    const wrote = vi.fn();
    doc.on('update', wrote);
    expect([pickCrop('r', 'lettuce'), feedPlants('r')]).toEqual(['coming', 'coming']);
    expect([wrote.mock.calls.length, co2Here()]).toEqual([0, 12]);
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(host));
    arrived = true;
    expect(pickCrop('r', 'lettuce')).toBe(false);
    expect(left()).toEqual([19, 5, 3]);
    expect([feedPlants('r'), left(), co2Here()]).toEqual([true, [16, 2, 0], 9]);
  });

  it('is nothing at a rack that is still dry', () => {
    const wrote = vi.fn();
    doc.on('update', wrote);
    expect(pickCrop('dry', 'lettuce')).toBe(false);
    expect(wrote).not.toHaveBeenCalled();
  });
});

describe('the CO₂ of the station', () => {
  it('is none to give while the air is not known, or without a tank for it', () => {
    expect(co2Here()).toBeUndefined();
    hold();
    expect(co2Here()).toBeNull();
    feedPlants('r');
    expect(left()).toEqual([19, 5, 0]);
    // Nor once the robots have taken off the last one.
    hold(48);
    notePowerInAtlas({ 'module-a': { co2: word(12) } });
    lookAgain();
    expect(co2Here()).toBe(12);
    vi.setSystemTime(NOW + 1000);
    hold();
    expect(co2Here()).toBeNull();
  });

  it('puts the plants ahead and is gone from the tanks at once, for the others too', () => {
    hold(48);
    notePowerInAtlas({ 'module-a': { co2: word(12.5) } });
    lookAgain();
    expect(co2Here()).toBe(12);
    feedPlants('r');
    expect(left()).toEqual([14, 0, 0]);
    expect(co2Here()).toBe(7);
    lookAgain();
    expect(airHere()!.co2!.held).toBeCloseTo(7500, 3);
    // The next to be ripe are the tomatoes, which take more than there is.
    feedPlants('r');
    expect([left(), co2Here()]).toEqual([[7, 0, 0], 0]);
    feedPlants('r');
    expect([left(), co2Here()]).toEqual([[7, 0, 0], 0]);
  });

  it('that somebody else has just used up is not there twice', () => {
    hold(48);
    notePowerInAtlas({ 'module-a': { co2: word(12) } });
    lookAgain();
    notePowerInAtlas({ 'module-a': { co2: word(2, { at: NOW + 1 }) } });
    feedPlants('r');
    expect([left(), co2Here()]).toEqual([[19, 5, 0], 2]);
    feedPlants('r');
    expect([left(), co2Here()]).toEqual([[17, 3, 0], 0]);
  });

  it('that has just gone with its tank, or with its module, is not there any more', () => {
    hold(48);
    notePowerInAtlas({ 'module-a': { co2: word(12) } });
    lookAgain();
    // Robots put one half as big in its place, and nobody has looked again since.
    vi.setSystemTime(NOW + 1000);
    tell(24);
    feedPlants('r');
    expect(co2Here()).toBe(1);
    tell();
    feedPlants('r');
    expect(co2Here()).toBeNull();
    expect(left().map(Math.round)).toEqual([14, 0, 0]);
    // The tank of a module next door, joined for good, which is taken apart.
    const door = (targetRoomId: string, farDoor: string) => ({ targetRoomId, targetSeed: '', farDoor });
    const entry = (roomId: string, doors: object, over: object = {}) => ({ roomId, name: roomId, lastSeen: NOW, power: { ...power, at: Date.now(), ...over }, doors });
    localStorage.setItem('ssf-station-atlas', JSON.stringify({
      'module-a': entry('module-a', { n: door('module-b', 's') }),
      'module-b': { ...entry('module-b', { s: door('module-a', 'n') }, { co2Tank: 48 * CO2_UNIT }), co2: word(12) },
    }));
    lookAgain();
    expect(co2Here()).toBe(12);
    dismantleInAtlas('module-b', Date.now());
    feedPlants('r');
    expect(co2Here()).toBeNull();
    expect(left().map(Math.round)).toEqual([14, 0, 0]);
  });

  it('is taken from what working the air out anew has just said of a tank', () => {
    hold(48);
    notePowerInAtlas({ 'module-a': { co2: word(12) } });
    lookAgain();
    // (As main.ts does then, in the same millisecond.)
    vi.setSystemTime(NOW + 1000);
    setAirLook(() => { lookAgain(); notePowerInAtlas({ 'module-a': { co2: word(12, { at: NOW + 1000 }) } }); });
    feedPlants('r');
    expect(left().map(Math.round)).toEqual([14, 0, 0]);
    expect(readAtlas()['module-a'].co2!.held).toBeCloseTo(7 * CO2_UNIT, 6);
    expect(co2Here()).toBe(7);
  });

  it('goes into every tank that has room again, at once', () => {
    const door = (targetRoomId: string, farDoor: string) => ({ targetRoomId, targetSeed: '', farDoor });
    const entry = (roomId: string, doors: object, units: number) => ({ roomId, name: roomId, lastSeen: NOW, power: { ...power, at: NOW, co2Tank: 48 * CO2_UNIT }, doors, co2: word(units) });
    // A module with a full tank has just been joined to one whose tank is half full.
    localStorage.setItem('ssf-station-atlas', JSON.stringify({
      'module-a': entry('module-a', { n: door('module-b', 's') }, 48),
      'module-b': entry('module-b', { s: door('module-a', 'n') }, 24),
    }));
    const rates = (): number[] => ['module-a', 'module-b'].map((id) => readAtlas()[id].co2!.rate);
    // (As main.ts does.)
    const look = (): void => {
      lookAgain();
      notePowerInAtlas(co2ToTell(airHere()) ?? {});
    };
    setAirLook(look);
    look();
    expect(rates()).toEqual([0, airHere()!.co2!.rate]);
    vi.setSystemTime(NOW + 60_000);
    feedPlants('r');
    // 5 of 72 are gone, the same part of each: the first has room for 3.3 now, and the other for 25.6.
    const [first, other] = rates();
    expect(first + other).toBe(airHere()!.co2!.rate);
    expect(first / other).toBeCloseTo(3.33 / 25.6, 2);
    // What somebody else says after that is not put right at once.
    notePowerInAtlas({ 'module-a': { co2: word(44, { at: Date.now() + 5 }) } });
    look();
    expect(rates()).toEqual([0, other]);
  });

  it('goes on filling as it did', () => {
    hold(48);
    notePowerInAtlas({ 'module-a': { co2: word(48, { rate: 2 * CO2_UNIT }) } });
    lookAgain();
    expect(airHere()!.co2!.rate).toBe(0);
    vi.setSystemTime(NOW + 60_000);
    feedPlants('r');
    vi.setSystemTime(NOW + 6 * 60_000);
    lookAgain();
    expect(airHere()!.co2!).toMatchObject({ rate: 2 * CO2_UNIT });
    expect(airHere()!.co2!.held).toBeCloseTo(43 * CO2_UNIT + (2 * CO2_UNIT * 5) / 60, 3);
  });
});

describe('the panel of the rack', () => {
  /** It, as far as it needs a document, and what was picked at it. */
  function atRack() {
    const picked: string[] = [];
    let press: ((e: unknown) => Promise<void>) | undefined;
    const panel = { style: {}, innerHTML: '', addEventListener: (_: string, on: typeof press) => { press = on; }, querySelector: () => null, contains: () => false, remove: () => undefined };
    vi.stubGlobal('document', { activeElement: null, createElement: () => panel });
    createPlantRackUI('r', (crop) => picked.push(crop)).mount({ appendChild: () => undefined } as unknown as HTMLElement);
    return { panel, picked, press: (what: string) => press!({ stopPropagation() {}, target: { closest: () => ({ getAttribute: () => what }) } }) };
  }

  it('has a crop eaten that was picked, and no other', async () => {
    const { panel, picked, press } = atRack();
    expect(panel.innerHTML).toContain('PICK AND EAT THE LETTUCE');
    await press('pick:lettuce');
    await press('pick:lettuce');
    expect([picked, left()]).toEqual([['lettuce'], [19, 5, 4]]);
    expect(panel.innerHTML).not.toContain('PICK AND EAT');
  });

  it('says why nothing comes of a button while the room is coming in, and no longer than that', async () => {
    hold(48);
    notePowerInAtlas({ 'module-a': { co2: word(12) } });
    lookAgain();
    const WHY = 'This room is still coming in: try again in a moment.';
    const { panel, picked, press } = atRack();
    expect(panel.innerHTML).not.toContain(WHY);
    for (const what of ['pick:lettuce', 'co2']) {
      setRoomStateArrivedCheck(() => false);
      await press(what);
      expect(panel.innerHTML).toContain(WHY);
      expect([picked, left(), co2Here()]).toEqual([[], [19, 5, 0], 12]);
      setRoomStateArrivedCheck(() => true);
      await press('pick:basil');
      expect(panel.innerHTML).not.toContain(WHY);
    }
    await press('co2');
    expect([picked, left(), co2Here()]).toEqual([[], [14, 0, 0], 7]);
  });
});

describe('🧶 cotton', () => {
  let said = 0;
  const co2 = (units: number): void => {
    hold(48);
    notePowerInAtlas({ 'module-a': { co2: word(units, { at: Date.now() + ++said }) } });
    lookAgain();
  };
  const cotton = (): number => readPack().cotton;
  beforeEach(() => localStorage.removeItem('ssf-ore-pack'));

  it('takes 4 CO₂ out of the tanks as it is sown, and none grows with less', () => {
    co2(3);
    expect([sowCotton('r'), growsCotton('r'), co2Here()]).toEqual([false, false, 3]);
    co2(9);
    expect([sowCotton('r'), growsCotton('r'), co2Here(), sownOn('r')]).toEqual([true, true, 5, { cotton: NOW }]);
    // It grows already.
    expect([sowCotton('r'), co2Here()]).toEqual([false, 5]);
  });

  it('picked, it is in the pack, and the next crop takes its CO₂ or waits for that', async () => {
    co2(9);
    sowCotton('r');
    expect(await pickCotton('r')).toBe(false);
    vi.setSystemTime(NOW + 24 * HOUR);
    co2(5);
    expect([await pickCotton('r'), cotton(), sownOn('r'), co2Here()]).toEqual([true, 8, { cotton: NOW + 24 * HOUR }, 1]);
    expect([await pickCotton('r'), cotton()]).toEqual([false, 8]);
    vi.setSystemTime(NOW + 48 * HOUR);
    co2(1);
    expect([await pickCotton('r'), cotton(), sownOn('r'), growsCotton('r'), co2Here()]).toEqual([true, 16, {}, true, 1]);
    co2(4);
    expect([sowCotton('r'), sownOn('r')]).toEqual([true, { cotton: NOW + 48 * HOUR }]);
  });

  it('stays on the rack where the pack is full, and CO₂ makes it ripe sooner', async () => {
    co2(40);
    sowCotton('r');
    expect([feedPlants('r'), co2Here()]).toEqual([true, 12]);
    for (let i = 0; i < 43; i++) stowOre('iron');
    expect([await pickCotton('r'), cotton()]).toEqual(['full', 0]);
  });

  it('food can grow there again, from seed, and a rack that was moved starts with food', () => {
    co2(9);
    sowCotton('r');
    expect([sowFood('r'), sowFood('r'), growsCotton('r')]).toEqual([true, false, false]);
    expect(left()).toEqual([24, 10, 4]);
    sowCotton('r');
    doc.getMap('water').set('pool:r', NOW + 1);
    noteSown(['r'], NOW + 1);
    expect([growsCotton('r'), Object.keys(sownOn('r'))]).toEqual([false, ['tomatoes', 'basil', 'lettuce']]);
  });
});
