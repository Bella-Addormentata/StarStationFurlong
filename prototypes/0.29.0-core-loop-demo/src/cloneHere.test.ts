/**
 * 🧬 What a station has for clones and gives for one (cloneHere.ts), and ice put in at a vat
 * (vatStock.ts).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const packs = vi.hoisted(() => {
  const kept = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => { kept.set(k, v); },
    removeItem: (k: string) => { kept.delete(k); },
  };
  return kept;
});

import * as Y from 'yjs';
import { airNow, leaveAir, setAirHere, setAirLook } from './airState';
import { CLONE_DAY, RETURN_MS, tryCloneRules } from './cloneCost';
import { beamTerms, cloneStoresHere, cloneStoresOf, payForClone } from './cloneHere';
import { BEFORE_CLONES_COST, playBeforeClonesCost } from './cloneTestKit';
import { setRoomStateArrivedCheck } from './croupier';
import type { FurnitureKind } from './furniture';
import { bindFurnitureDoc, writeFurnitureItem } from './furnitureDoc';
import { bindModuleBuildDoc } from './moduleBuildDoc';
import { readPack } from './orePack';
import { setGridHere } from './powerState';
import { TESTNET11 } from './chiaNetwork';
import { DEFAULT_STATION } from './defaultStation';
import type { GasWord } from './gasWords';
import { bareDoor, type Carries, type HoseWord } from './hoseLine';
import { getIdentityPub, importRecoveryKey } from './keypair';
import { setPayLane } from './pay';
import type { PowerNews } from './power';
import { writeTag } from './salesDoc';
import { airAndPowerAt, type AirHere } from './stationAir';
import { readAtlas, type AtlasEntry } from './stationAtlas';
import type { GridPower } from './stationPower';
import { bindWaterDoc, noteMelted, vatsHere, waterOf } from './waterDoc';
import { iceToFill } from './water';
import { setWaterBeside, waterBeside, waterIn, waterOwed } from './waterHere';
import { vatStock } from './vatStock';

const air = (held?: number): AirHere => ({
  players: 1, here: 1, modules: 1, enoughFor: 2, builtIn: 2, plants: 0, machines: 0, lack: 0, scarcer: null, takes: 0, takesHere: 0,
  ...(held !== undefined && { co2: { rooms: ['spa'], held, hold: 48_000, scrubs: 4, rate: 0, tanks: [{ roomId: 'spa', hold: 48_000 }] } }),
});
const grid = (held?: number): GridPower => ({
  modules: [], use: 0, make: 0, shore: [], comes: 0, short: 0,
  ...(held !== undefined && { hydrogen: { rooms: ['spa'], held, hold: 10_000, gives: 0, most: 0, takes: 0, rate: 0, tanks: [] } }),
});
const put = (id: string, kind: FurnitureKind): void => writeFurnitureItem({ id, kind, pos: { x: 0, z: 0 }, rot: 0, movable: true });
const enter = (free = false): Y.Doc => {
  const doc = new Y.Doc();
  bindModuleBuildDoc(doc, 'spa');
  bindWaterDoc(doc, free);
  bindFurnitureDoc(doc);
  return doc;
};
const words = (id: string, free = false): string => vatStock(id, free)!.html().replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');

playBeforeClonesCost();
beforeEach(() => {
  packs.clear();
  vi.stubGlobal('navigator', {});
  setRoomStateArrivedCheck(() => true);
  setWaterBeside([]);
  enter();
  put('old', 'clone-vat');
  tryCloneRules(true);
  setAirHere(air(16_500));
  setGridHere(grid(6000));
});
afterEach(() => {
  tryCloneRules(false);
  leaveAir();
  setGridHere(null);
});

it('is added up from its vats, its water past the plants, its CO₂ and its hydrogen', () => {
  expect(cloneStoresHere()).toEqual({ vats: 1, full: 1, ice: 0, co2: 16, hydrogen: 6000 });
  put('new', 'clone-vat');
  put('r', 'plant-rack');
  noteMelted('a', 7);
  setWaterBeside([{ roomId: 'lab', water: { brought: 4, pools: [{ needs: 30, at: 1 }] } }]);
  expect(cloneStoresHere()).toEqual({ vats: 2, full: 1, ice: 10, co2: 16, hydrogen: 6000 });
});

it('is none of a gas that there is no tank for', () => {
  setAirHere(air());
  setGridHere(grid());
  expect(cloneStoresHere()).toMatchObject({ co2: 0, hydrogen: 0 });
  expect(words('old')).toContain('stands full here');
  put('new', 'clone-vat');
  expect(words('new')).not.toContain('It takes a CO₂ tank'); // (one of the two is ready)
});

it('is not known while the room is still coming in, or its air or power', () => {
  setRoomStateArrivedCheck(() => false);
  expect(cloneStoresHere()).toBeNull();
  setRoomStateArrivedCheck(() => true);
  setGridHere(null);
  expect(cloneStoresHere()).toBeNull();
  setGridHere(grid());
  leaveAir();
  expect(cloneStoresHere()).toBeNull();
});

it('until the first day all there is to say of it is when that is, and on the official station that it is free from then on', () => {
  expect(words('old', true)).toContain('Clones are free here');
  tryCloneRules(false);
  expect(vatStock('old', true)).toBeNull();
  if (CLONE_DAY === null) expect(vatStock('old', false)).toBeNull();
  else expect(words('old')).toMatch(/^ From January .* on a clone takes something\. /);
});

it('ice goes in at the vat, as much as it takes, out of the pack', async () => {
  packs.set('ssf-ore-pack', JSON.stringify({ ice: 12 }));
  put('new', 'clone-vat');
  const stock = vatStock('new', false)!;
  expect(stock.html()).toContain('PUT IN 5 ICE');
  await stock.press('ice');
  expect([readPack().ice, waterIn('new')]).toEqual([7, expect.objectContaining({ has: 5, wants: 0 })]);
  expect(stock.html()).not.toContain('PUT IN');
  // The room is not there: nothing goes in, and it says so.
  put('newer', 'clone-vat');
  const other = vatStock('newer', false)!;
  setRoomStateArrivedCheck(() => false);
  await other.press('ice');
  setRoomStateArrivedCheck(() => true);
  expect(readPack().ice).toBe(7);
  expect(other.html()).toContain('still coming in');
});

const NOW = BEFORE_CLONES_COST;
const HOUR = 3_600_000;
const word = (held: number, hold: number, rate = 0): GasWord => ({ held, hold, rate, at: NOW });
/** A module as the station's map has it, joined to these. */
const module = (roomId: string, power: Partial<PowerNews>, more: Partial<AtlasEntry> = {}, ...joined: string[]): AtlasEntry => ({
  roomId, name: roomId, dims: { cols: 2, rows: 2 }, lastSeen: NOW, ...more,
  doors: Object.fromEntries(joined.map((id) => [`d-${id}`, { targetRoomId: id, targetSeed: '', farDoor: `d-${roomId}` }])) as AtlasEntry['doors'],
  power: { use: 1000, make: 9000, at: NOW, ...power },
});
/** With CO₂ and hydrogen in its tanks. */
const gas = (co2: GasWord, hydrogen: GasWord): Partial<AtlasEntry> => ({ co2, hydrogen });
const FULL = { co2Tank: 48_000, split: 2000, fuelCells: 5000, tank: 10_000 };

describe('another station', () => {
  /** A copy of a room there, with what stands in it and the modules of its station. */
  const copyOf = (things: Record<string, FurnitureKind>, ...modules: AtlasEntry[]): Y.Doc => {
    const doc = new Y.Doc();
    for (const [id, kind] of Object.entries(things)) doc.getMap('furniture').set(id, { id, kind });
    for (const { lastSeen, ...entry } of modules) doc.getMap('atlas').set(entry.roomId, { ...entry, updatedAt: lastSeen });
    return doc;
  };

  it('has what all its joined modules have, with the vats in any of them', () => {
    const doc = copyOf({ old: 'clone-vat', new: 'clone-vat' },
      module('den', FULL, gas(word(9_500, 48_000), word(2000, 10_000)), 'lab'),
      module('lab', { ...FULL, vats: 1, water: { brought: 7, pools: [] } }, gas(word(4_000, 48_000), word(3500, 10_000)), 'den'),
      module('far', { ...FULL, vats: 5, water: { brought: 90, pools: [] } }));
    doc.getMap('water').set('pack:start', 4);
    doc.getMap('water').set('pool:new', 5);
    expect(cloneStoresOf(doc, 'den', NOW)).toEqual({ vats: 3, full: 1, ice: 11, co2: 13, hydrogen: 5500 });
  });

  it('🪢 has nothing out of a module that no hose goes to, but a vat there gives what it has to who comes out next door', () => {
    const none = { hoses: [bareDoor('den', 'lab', 5)] };
    const modules = [
      module('den', FULL, { ...gas(word(9_500, 48_000), word(2000, 10_000)), ...none }, 'lab'),
      module('lab', { ...FULL, vats: 1, water: { brought: 7, pools: [] } }, gas(word(4_000, 48_000), word(3500, 10_000)), 'den'),
    ];
    const own = copyOf({ new: 'clone-vat' }, ...modules);
    own.getMap('water').set('pack:start', 4);
    own.getMap('water').set('pool:new', 5);
    expect(cloneStoresOf(own, 'den', NOW)).toEqual({ vats: 2, full: 0, ice: 4, co2: 9, hydrogen: 2000 });
    expect(cloneStoresOf(copyOf({}, ...modules), 'den', NOW)).toEqual({ vats: 1, full: 0, ice: 7, co2: 4, hydrogen: 3500 });
  });

  it('🪢 has the ice that just melted in the room itself, also where it is the vat next door that it goes by', () => {
    const wet = [bareDoor('den', 'lab', 5), { id: 'hose-1', at: 6, ends: [{ room: 'den', port: 0 }, { room: 'lab', port: 1 }], carries: 'water', to: 1 }] as AtlasEntry['hoses'];
    const doc = copyOf({},
      module('den', { ...FULL, water: { brought: 1, pools: [] } }, { hoses: wet }, 'lab'),
      module('lab', { ...FULL, vats: 1, water: { brought: 2, pools: [] } }, gas(word(9_000, 48_000), word(6000, 10_000)), 'den'));
    doc.getMap('water').set('pack:start', 4);
    expect(cloneStoresOf(doc, 'den', NOW)).toEqual({ vats: 1, full: 0, ice: 6, co2: 9, hydrogen: 6000 });
  });

  it('🪢 is read with where its modules stand, by a game that was never there: a hose that is too short brings nothing', () => {
    /** The lab is on the den's east side, and the hose goes between their far ends. */
    const at = (cols: number): Y.Doc => {
      const joined = (one: string, other: string, wall: string, more: Partial<AtlasEntry>): AtlasEntry => ({
        ...module(one, { ...FULL, vats: one === 'lab' ? 1 : 0, water: { brought: 3, pools: [] } }, more), dims: { cols, rows: 1 },
        doors: { d: { targetRoomId: other, targetSeed: '', farDoor: 'd', wall, lateral: 0 } } as unknown as AtlasEntry['doors'],
      });
      const hoses = [bareDoor('den', 'lab', 5), { id: 'hose-1', at: 6, ends: [{ room: 'den', port: 0 }, { room: 'lab', port: 2 }], carries: 'water', to: 1 }] as AtlasEntry['hoses'];
      const doc = copyOf({}, joined('den', 'lab', 'x+', { hoses }), joined('lab', 'den', 'x-', {}));
      doc.getMap('water').set('pack:start', 3);
      return doc;
    };
    expect([1, 3].map((cols) => cloneStoresOf(at(cols), 'den', NOW).ice)).toEqual([6, 3]);
  });

  it('has what its tanks hold by now, and what its plants leave', () => {
    const doc = copyOf({ rack: 'plant-rack', vat: 'clone-vat' }, module('den', FULL, gas(word(0, 48_000), word(1000, 10_000, 500))));
    doc.getMap('water').set('pack:start', 40);
    doc.getMap('water').set('pool:rack', 3);
    doc.getMap('water').set('pool:vat', 1);
    expect(cloneStoresOf(doc, 'den', NOW + 2 * HOUR)).toMatchObject({ ice: 40 - iceToFill('plant-rack'), hydrogen: 2000 });
  });

  it('is known by an empty copy to have nothing', () => {
    expect(beamTerms(new Y.Doc(), 'den', NOW)).toEqual({ terms: 'no vat', stores: { vats: 0, full: 0, ice: 0, co2: 0, hydrogen: 0 } });
  });

  it('makes a clone where it has a vat and all that it takes, or one that stands full', () => {
    const has = gas(word(8000, 48_000), word(5000, 10_000));
    const terms = (doc: Y.Doc): string => beamTerms(doc, 'den', NOW).terms;
    expect(terms(copyOf({ old: 'clone-vat' }, module('den', {})))).toBe('paid');
    const used = copyOf({ old: 'clone-vat' }, module('den', FULL, has));
    used.getMap('water').set('pool:old', 1);
    expect(terms(used)).toBe('short');
    used.getMap('water').set('pack:start', 5);
    expect(terms(used)).toBe('paid');
    expect(terms(copyOf({}, module('den', FULL, has)))).toBe('no vat');
  });

  it('🏷️ costs the player what its owner asks, unless it is free of itself', () => {
    const doc = copyOf({ old: 'clone-vat' }, module('den', {}));
    doc.getMap('players').set('me', { name: 'Kim', keyB64: getIdentityPub() });
    doc.getMap('roomInfo').set('owner', 'me');
    writeTag(doc, 'den', 'clone', { prices: [{ coin: 'xch', net: 'testnet11', amount: 20_000_000_000, key: 'ab'.repeat(48) }], free: [] });
    expect(beamTerms(doc, 'den', NOW)).toEqual({ terms: 'paid', stores: expect.anything() }); // (their own)
    const seen = new Y.Doc();
    Y.applyUpdate(seen, Y.encodeStateAsUpdate(doc));
    importRecoveryKey(Buffer.alloc(32, 7).toString('base64url')); // (somebody else)
    expect(beamTerms(seen, 'den', NOW)).toMatchObject({ terms: 'paid', unpayable: '0.02 TXCH' });
    setPayLane({ net: () => TESTNET11, ask: async () => null });
    expect(beamTerms(seen, 'den', NOW)).toMatchObject({ terms: 'paid', fee: { net: TESTNET11, key: 'ab'.repeat(48), amount: 20_000_000_000, owed: 0 } });
    seen.getMap('furniture').delete('old');
    expect(beamTerms(seen, 'den', NOW)).toEqual({ terms: 'no vat', stores: expect.anything() });
    setPayLane(null);
  });

  it('is the official one, or was paid a moment ago: free', () => {
    const doc = copyOf({}, module('den', {}));
    expect(beamTerms(doc, DEFAULT_STATION.welcomeRoomId as string, NOW).terms).toBe('free');
    packs.set('ssf-clones-paid', JSON.stringify({ v: 1, pub: '', rooms: { den: NOW - 1000 } }));
    // (By whoever plays here: this one has another key.)
    expect(beamTerms(doc, 'den', NOW).terms).toBe('no vat');
  });
});

describe('🧬 a quad vat', () => {
  const copyOf = (kind: FurnitureKind | null, ...modules: AtlasEntry[]): Y.Doc => {
    const doc = new Y.Doc();
    if (kind) doc.getMap('furniture').set('v', { id: 'v', kind });
    for (const { lastSeen, ...entry } of modules) doc.getMap('atlas').set(entry.roomId, { ...entry, updatedAt: lastSeen });
    return doc;
  };
  const has = gas(word(3000, 48_000), word(4000, 10_000));
  const lab = (power: Partial<PowerNews>): AtlasEntry => module('lab', { ...FULL, ...power }, {}, 'den');

  it('makes the clones of its module for less, and those of a module of its station that has no vat of its own', () => {
    const wet = (doc: Y.Doc): Y.Doc => { doc.getMap('water').set('pack:start', 3); doc.getMap('water').set('pool:v', 1); return doc; };
    expect(beamTerms(wet(copyOf('clone-vat', module('den', FULL, has))), 'den', NOW).terms).toBe('short');
    expect(beamTerms(wet(copyOf('quad-vat', module('den', FULL, has))), 'den', NOW)).toEqual({ terms: 'paid', stores: { vats: 1, full: 0, ice: 3, co2: 3, hydrogen: 4000, quad: true } });
    expect(cloneStoresOf(wet(copyOf(null, module('den', FULL, has, 'lab'), lab({ vats: 1, quads: 1 }))), 'den', NOW)).toMatchObject({ vats: 1, quad: true });
    // (A clone vat there makes its own.)
    expect(cloneStoresOf(wet(copyOf('clone-vat', module('den', FULL, has, 'lab'), lab({ vats: 1, quads: 1 }))), 'den', NOW)).not.toHaveProperty('quad');
  });

  it('goes before the clone vats of its station, where either could make it', () => {
    const three = (a: Partial<PowerNews>, b: Partial<PowerNews>): Y.Doc =>
      copyOf(null, module('den', {}, {}, 'east', 'west'), module('east', { ...FULL, ...a }, has, 'den'), module('west', { ...FULL, ...b }, has, 'den'));
    expect(cloneStoresOf(three({ vats: 1 }, { vats: 1, quads: 1 }), 'den', NOW)).toMatchObject({ vats: 2, quad: true });
    expect(cloneStoresOf(three({ vats: 1, quads: 1 }, { vats: 1 }), 'den', NOW)).toMatchObject({ vats: 2, quad: true });
    expect(cloneStoresOf(three({ vats: 1 }, { vats: 1 }), 'den', NOW)).not.toHaveProperty('quad');
  });
});

describe('the clone that the player is now', () => {
  let doc: Y.Doc;
  /** The station they came out on: its map, its tanks, and what is worked out of them. */
  const arrive = (co2: number, hydrogen: number): void => {
    packs.set('ssf-station-atlas', JSON.stringify({ spa: module('spa', FULL, gas(word(co2, 48_000), word(hydrogen, 10_000))) }));
    const look = (): void => {
      const { air: airIn, power } = airAndPowerAt(readAtlas(), 'spa', { cols: 2, rows: 2 }, 1, Date.now());
      setAirHere(airIn);
      setGridHere(power);
    };
    setAirLook(look);
    look();
  };
  const left = (): object => cloneStoresHere()!;

  beforeEach(() => {
    doc = enter();
    put('new', 'clone-vat');
    arrive(20_000, 9000);
  });
  afterEach(() => setAirLook(() => {}));

  it('is made of what its station gives, which is gone then', async () => {
    noteMelted('a', 12);
    expect(left()).toMatchObject({ full: 0, ice: 12, co2: 20, hydrogen: 9000 });
    expect(await payForClone('spa', 'new')).toEqual({ ice: 5, co2: 8, hydrogen: 5000 });
    expect(left()).toMatchObject({ vats: 1, ice: 7, co2: 12, hydrogen: 4000 });
    // And a second one of the same player counts beside the first.
    expect(await payForClone('spa', 'new')).toEqual({ ice: 5, co2: 8, hydrogen: 4000 });
    expect(left()).toMatchObject({ ice: 2, co2: 4, hydrogen: 0 });
    expect([...doc.getMap('water').keys()].filter((key) => key.startsWith('took:'))).toHaveLength(1);
  });

  it('goes without what somebody else was faster with, and leaves the plants theirs', async () => {
    put('rack', 'plant-rack');
    noteMelted('a', waterOf(doc).pools.find(({ first }) => first)!.needs + 2);
    arrive(3_400, 0);
    expect(await payForClone('spa', 'new')).toEqual({ ice: 2, co2: 3, hydrogen: 0 });
    expect(waterIn('rack')).toMatchObject({ wants: 0 });
    expect(await payForClone('spa', 'new')).toEqual({ ice: 0, co2: 0, hydrogen: 0 });
  });

  it('empties the vat that they came out of where it stood full from before, and takes nothing else', async () => {
    tryCloneRules(false);
    put('old', 'clone-vat');
    put('older', 'clone-vat');
    tryCloneRules(true);
    noteMelted('a', 12);
    expect(vatsHere()).toEqual({ vats: ['new', 'old', 'older'], full: ['old', 'older'] });
    expect(await payForClone('spa', 'older')).toEqual({ ice: 0, co2: 0, hydrogen: 0, full: true });
    expect(vatsHere().full).toEqual(['old']);
    expect(left()).toMatchObject({ co2: 20, hydrogen: 9000 });
    // Out of which one isn't known: another one that stands full.
    expect(await payForClone('spa', null)).toMatchObject({ full: true });
    expect([vatsHere().full, await payForClone('spa', 'old')]).toEqual([[], { ice: 5, co2: 8, hydrogen: 5000 }]);
  });

  it('🧬 takes less out of a quad vat, by whichever of its tanks they came', async () => {
    put('four', 'quad-vat');
    noteMelted('a', 12);
    expect(left()).toMatchObject({ vats: 2, quad: true });
    expect(await payForClone('spa', 'four#3')).toEqual({ ice: 1, co2: 1, hydrogen: 2000 });
    expect(left()).toMatchObject({ ice: 11, co2: 19, hydrogen: 7000 });
    // …and out of the clone vat beside it.
    expect(await payForClone('spa', 'new')).toEqual({ ice: 1, co2: 1, hydrogen: 2000 });
  });

  it('🧬 empties a quad vat that stood full from before the first day on', async () => {
    tryCloneRules(false);
    put('four', 'quad-vat');
    put('old', 'clone-vat');
    tryCloneRules(true);
    expect(vatsHere().full).toEqual(['four', 'old']);
    expect(await payForClone('spa', 'four#2')).toMatchObject({ full: true, quad: true });
    expect(vatsHere().full).toEqual(['old']);
    expect(waterIn('four')).toMatchObject({ needs: 4 });
  });

  it('is paid for once the room is there, and never by another one', async () => {
    setRoomStateArrivedCheck(() => false);
    expect(await payForClone('spa', 'new')).toBeNull();
    setRoomStateArrivedCheck(() => true);
    expect(await payForClone('den', 'new')).toBeNull();
    leaveAir();
    expect(await payForClone('spa', 'new')).toBeNull();
    expect(doc.getMap('water').size).toBe(1); // (the vat's own place in the line for water)
  });

  it('🪢 is made at the vat next door where no hose goes there, and out of its tanks', async () => {
    doc = enter();
    const none = { hoses: [bareDoor('spa', 'den', 5)] };
    packs.set('ssf-station-atlas', JSON.stringify({
      spa: module('spa', {}, none, 'den'),
      den: module('den', { ...FULL, vats: 1, water: { brought: 9, pools: [] } }, gas(word(20_000, 48_000), word(9000, 10_000)), 'spa'),
    }));
    const look = (): void => {
      const { air: airIn, power } = airAndPowerAt(readAtlas(), 'spa', { cols: 2, rows: 2 }, 1, Date.now());
      setAirHere(airIn);
      setGridHere(power);
    };
    setAirLook(look);
    look();
    expect(left()).toMatchObject({ vats: 0, ice: 0, co2: 0, hydrogen: 0 });
    expect(await payForClone('spa', null)).toEqual({ ice: 5, co2: 8, hydrogen: 5000 });
    const { co2, hydrogen } = readAtlas().den;
    expect([co2!.held, Math.round(hydrogen!.held)]).toEqual([12_000, 4000]);
    expect(waterOf(doc)).toMatchObject({ owes: 5 });
  });

  it('🪢 takes no ice from next door where somebody shut the hose a moment ago', async () => {
    const stored = (to: 1 | null): void => {
      const hoses = [bareDoor('spa', 'den', 5), { id: 'hose-1', at: 6, ends: [{ room: 'spa', port: 0 }, { room: 'den', port: 1 }], carries: 'all', to }];
      packs.set('ssf-station-atlas', JSON.stringify({
        spa: module('spa', { ...FULL, vats: 1 }, { ...gas(word(20_000, 48_000), word(9000, 10_000)), hoses } as Partial<AtlasEntry>, 'den'),
        den: module('den', { water: { brought: 9, pools: [] } }, {}, 'spa'),
      }));
    };
    const look = (): void => {
      const { air: airIn, power } = airAndPowerAt(readAtlas(), 'spa', { cols: 2, rows: 2 }, 1, Date.now());
      setAirHere(airIn);
      setGridHere(power);
      setWaterBeside(waterBeside(readAtlas(), 'spa'), waterOwed(readAtlas(), 'spa'));
    };
    stored(1);
    setAirLook(look);
    look();
    expect(left()).toMatchObject({ ice: 9 });
    stored(null);
    expect(await payForClone('spa', null)).toMatchObject({ ice: 0, co2: 8 });
    expect([...doc.getMap('water').keys()].filter((key) => key.startsWith('took:'))).toEqual([]);
  });

  it('🪢 takes all of it from around the one vat, whatever there is elsewhere', async () => {
    // The spa has gases of its own and a hose for water to the den, where the vat is; the far module has no hose at all, and plenty.
    const hoses = [bareDoor('spa', 'den', 5), { id: 'hose-1', at: 6, ends: [{ room: 'spa', port: 0 }, { room: 'den', port: 1 }], carries: 'water', to: 1 }] as AtlasEntry['hoses'];
    const stored = (den: Partial<PowerNews>): void => {
      doc = enter();
      packs.set('ssf-station-atlas', JSON.stringify({
        spa: module('spa', FULL, { ...gas(word(20_000, 48_000), word(9000, 10_000)), hoses }, 'den'),
        den: module('den', { ...FULL, vats: 1, ...den }, { ...gas(word(9_000, 48_000), word(3000, 10_000)), hoses: [...hoses!, bareDoor('den', 'far', 5)] }, 'spa', 'far'),
        far: module('far', FULL, gas(word(40_000, 48_000), word(9500, 10_000)), 'den'),
      }));
      setWaterBeside(waterBeside(readAtlas(), 'spa'), waterOwed(readAtlas(), 'spa'));
      airNow();
    };
    const gases = (): number[][] => ['spa', 'den', 'far'].map((id) => [Math.round(readAtlas()[id].co2!.held), Math.round(readAtlas()[id].hydrogen!.held)]);
    stored({ water: { brought: 9, pools: [] } });
    noteMelted('a', 3);
    expect(await payForClone('spa', null)).toEqual({ ice: 5, co2: 8, hydrogen: 3000 });
    expect(gases()).toEqual([[20_000, 9000], [1000, 0], [40_000, 9500]]);
    // (Its own ice goes first, and the rest was the den's.)
    expect(waterOf(doc)).toMatchObject({ owes: 2, lent: { den: 2 } });
  });

  it('🪢 takes it where the hoses go by the latest that the rooms next door know, whatever we have down', async () => {
    const hose = (port: number, carries: Carries, to: 1 | null): HoseWord => ({ id: `hose-${port}`, at: to ? 6 : 7, ends: [{ room: 'spa', port }, { room: 'den', port }], carries, to });
    const atlasWith = (to: 1 | null): Record<string, AtlasEntry> => ({
      spa: module('spa', FULL, { ...gas(word(20_000, 48_000), word(9000, 10_000)), hoses: [bareDoor('spa', 'den', 5), hose(0, 'water', 1), hose(1, 'fuel', to)] }, 'den'),
      den: module('den', { ...FULL, vats: 1, water: { brought: 2, pools: [] } }, gas(word(9000, 48_000), word(3000, 10_000)), 'spa'),
    });
    packs.set('ssf-station-atlas', JSON.stringify(atlasWith(1)));
    doc = enter();
    // (Somebody in the den has shut the one for fuel.)
    setAirLook(() => {
      const now = atlasWith(null);
      const { air: airIn, power } = airAndPowerAt(now, 'spa', { cols: 2, rows: 2 }, 1, Date.now());
      setAirHere(airIn, now);
      setGridHere(power);
      setWaterBeside(waterBeside(now, 'spa'), waterOwed(now, 'spa'));
    });
    airNow();
    expect(await payForClone('spa', null)).toEqual({ ice: 2, co2: 8, hydrogen: 3000 });
    expect(['spa', 'den'].map((id) => [readAtlas()[id].co2!.held, readAtlas()[id].hydrogen!.held].map(Math.round))).toEqual([[20_000, 9000], [1000, 0]]);
  });

  it('comes back within ten minutes for nothing', async () => {
    const copy = new Y.Doc();
    const terms = (now: number): string => beamTerms(copy, 'spa', now).terms;
    expect(terms(NOW)).toBe('no vat');
    await payForClone('spa', 'new', NOW);
    expect([terms(NOW + RETURN_MS - 1), terms(NOW + RETURN_MS)]).toEqual(['free', 'no vat']);
  });
});
