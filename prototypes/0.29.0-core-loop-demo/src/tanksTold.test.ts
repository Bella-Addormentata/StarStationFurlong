/**
 * 🛢️ What a module says of its tanks for a player next door (tanksTold.ts). What a hose makes of it:
 * hoseHere.test.ts.
 */
import { describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

const player = vi.hoisted(() => ({ me: { key: 'ann-key', name: 'Ann' } }));
vi.mock('./identity', () => ({ getPlayerId: () => player.me.name, getPlayerName: () => player.me.name }));
vi.mock('./keypair', () => ({ getIdentityPub: () => player.me.key, hasStoredIdentity: () => true }));

import { setAirHere } from './airState';
import { settleCo2 } from './co2Here';
import { noteParts } from './cratesHere';
import { writeFurnitureItem } from './furnitureDoc';
import { co2Is, build, enter, look, piece, playTanks, rooms, waterTankFor } from './gasCanTestKit';
import { noteIceFuel } from './iceFuelDoc';
import { noOre } from './ore';
import { writeFuelLevel } from './shipDoc';
import * as shipRoute from './shipRoute';
import { fluidsIn, noteFluidsIn, pouredOver, tanksThere, tellTanks } from './tanksTold';
import { noteMelted } from './waterDoc';

playTanks(player);

const docOf = (id: string): Y.Doc => rooms.get(id)!.doc;
const wordIn = (id: string): unknown => docOf(id).getMap('taps').get('tanks');
const says = (id: string, tanks: unknown): void => { docOf(id).getMap('taps').set('tanks', tanks); };
const there = (id: string): Record<string, number[]> | null => {
  const all = tanksThere(docOf(id));
  return all && Object.fromEntries(all.map(({ kind, has, holds, room }) => [kind, [has, holds, room]]));
};
const poured = (id: string, way: 'in' | 'out', of: Record<string, number>, pack = 'Zoe'): void =>
  noteFluidsIn(docOf(id), pack, { in: noOre(), out: noOre(), [way]: { ...noOre(), ...of } });

describe('a game that is there', () => {
  it('says what is in each of the tanks, what they hold, how much more goes in, and what was poured by then', () => {
    build('garden', { co2: 48_000 });
    waterTankFor('garden');
    enter('garden');
    co2Is(30_700);
    writeFuelLevel(120.5, 300);
    noteMelted('Zoe', 30);
    writeFurnitureItem(piece('p', 'hot-tub'));
    tellTanks(true, false, 0, () => 0);
    expect(wordIn('garden')).toEqual({ hydrogen: [120, 300, 179, 0], oxygen: [120, 300, 179, 0], water: [26, 80, 54, 0], carbondioxide: [30, 47, 17, 0], waterOut: 26 });
    noteParts('Zoe', { in: { ...noOre(), hydrogen: 20, water: 6, carbondioxide: 3 }, out: { ...noOre(), oxygen: 9 } });
    settleCo2();
    tellTanks(true, false, 20_000, () => 0);
    expect(wordIn('garden')).toEqual({ hydrogen: [100, 300, 199, -20], oxygen: [129, 300, 170, 9], water: [20, 80, 60, -6], carbondioxide: [27, 47, 20, -3], waterOut: 20 });
  });

  it('says nothing of what it has no tanks for', () => {
    tellTanks(true, false, 0, () => 0);
    expect(wordIn('ferry')).toEqual({ hydrogen: [0, 300, 300, 0], oxygen: [0, 300, 300, 0] });
    build('hall', { engine: 0 });
    tellTanks(true, false, 0, () => 0);
    expect([wordIn('hall'), there('hall')]).toEqual([{}, {}]);
  });

  it('🚏 says that there is no telling what is in the engine’s tanks while a timetable flies on them', () => {
    build('garden', { co2: 48_000 });
    noteIceFuel('Zoe', 40);
    tellTanks(true, false, 0, () => 0);
    const flies = vi.spyOn(shipRoute, 'routeRulesFlightNow').mockReturnValue(true);
    tellTanks(true, false, 20_000, () => 0);
    expect(wordIn('garden')).toEqual({ hydrogen: null, oxygen: null, carbondioxide: [0, 48, 48, 0] });
    // It stays so when that is over, whatever is poured in, until somebody is there to look.
    poured('garden', 'out', { hydrogen: 5 });
    expect(tanksThere(docOf('garden'))!.slice(0, 2)).toEqual([{ kind: 'hydrogen', has: 0, holds: 0, room: 0, unseen: true }, { kind: 'oxygen', has: 0, holds: 0, room: 0, unseen: true }]);
    flies.mockRestore();
    tellTanks(true, false, 40_000, () => 0);
    expect(tanksThere(docOf('garden'))!.slice(0, 2)).toEqual([{ kind: 'hydrogen', has: 45, holds: 300, room: 255 }, { kind: 'oxygen', has: 40, holds: 300, room: 260 }]);
    // One without any has nothing to say of them, even then.
    flies.mockReturnValue(true);
    build('hall', { engine: 0 });
    tellTanks(true, false, 0, () => 0);
    expect(wordIn('hall')).toEqual({});
    flies.mockRestore();
  });

  it('says it where there is a door to another module, once the station’s air is known', () => {
    tellTanks(false, false, 0, () => 0);
    setAirHere(null);
    tellTanks(true, false, 0, () => 0);
    expect(wordIn('ferry')).toBeUndefined();
    look();
    tellTanks(true, false, 0, () => 0);
    expect(wordIn('ferry')).toBeDefined();
  });

  it('waits a little before it does, so that one of them says it for all, and then some seconds', () => {
    let writes = 0;
    docOf('ferry').on('update', () => writes++);
    const tell = (now: number, wait = 2_000): unknown => {
      writes = 0;
      tellTanks(true, false, now, () => wait);
      return writes;
    };
    expect([tell(1_000), tell(2_900), tell(3_000), tell(4_000)]).toEqual([0, 0, 1, 0]);
    // It is right: nothing more to say, however long that is.
    expect([tell(60_000), tell(90_000)]).toEqual([0, 0]);
    noteIceFuel('Zoe', 40);
    expect([tell(90_100), tell(92_000)]).toEqual([0, 0]);
    // Another game says it first.
    says('ferry', { hydrogen: [40, 300, 260, 0], oxygen: [40, 300, 260, 0] });
    expect([tell(92_100), tell(99_000)]).toEqual([0, 0]);
    noteIceFuel('Zoe', 60);
    expect([tell(100_000), tell(102_000)]).toEqual([0, 1]);
    // And what changes all the time is said every ten seconds.
    noteIceFuel('Zoe', 80);
    expect([tell(103_000), tell(106_000), tell(111_900), tell(112_000)]).toEqual([0, 0, 0, 1]);
    // Another visit is another matter.
    noteIceFuel('Zoe', 100);
    enter('ferry');
    expect(tell(112_500, 0)).toBe(1);
  });

  it('waits for nothing when its player leaves, as there may be nobody else to say it', () => {
    let writes = 0;
    docOf('ferry').on('update', () => writes++);
    noteIceFuel('Zoe', 40);
    writes = 0;
    tellTanks(true, true, 1_000, () => 2_000);
    expect([writes, wordIn('ferry')]).toEqual([1, { hydrogen: [40, 300, 260, 0], oxygen: [40, 300, 260, 0] }]);
    // Right after it wrote as well; but nothing that is there, and nothing without a door.
    tellTanks(true, true, 1_010, () => 2_000);
    expect(writes).toBe(1);
    noteIceFuel('Zoe', 60);
    writes = 0;
    tellTanks(false, true, 1_020, () => 2_000);
    expect(writes).toBe(0);
    tellTanks(true, true, 1_030, () => 2_000);
    expect([writes, there('ferry')?.oxygen]).toEqual([1, [60, 300, 240]]);
  });

  it('leaves alone what a later version has in it as well', () => {
    says('ferry', { hydrogen: [0, 300, 300, 0], oxygen: [0, 300, 300, 0], helium: [1, 2, 3, 4], by: 'Bo' });
    let writes = 0;
    docOf('ferry').on('update', () => writes++);
    tellTanks(true, false, 0, () => 0);
    expect(writes).toBe(0);
  });
});

describe('one next door', () => {
  it('counts in what was poured since, whoever did it', () => {
    says('ferry', { hydrogen: [40, 300, 260, 0], oxygen: [290, 300, 10, 30] });
    poured('ferry', 'out', { hydrogen: 100, oxygen: 35 });
    poured('ferry', 'in', { hydrogen: 20 }, 'Yan');
    expect(there('ferry')).toEqual({ hydrogen: [120, 300, 180], oxygen: [295, 300, 5] });
    // More than there was room for waits there, and what more went out than was in there is owed.
    poured('ferry', 'out', { oxygen: 60 });
    poured('ferry', 'in', { hydrogen: 200 }, 'Yan');
    expect(there('ferry')).toEqual({ hydrogen: [0, 300, 360], oxygen: [320, 300, 0] });
  });

  it('💧 sees the pools filled first', () => {
    says('ferry', { water: [0, 80, 114, 5] });
    poured('ferry', 'out', { water: 25 });
    expect(there('ferry')).toEqual({ water: [0, 80, 94] });
    poured('ferry', 'out', { water: 45 });
    expect(there('ferry')).toEqual({ water: [6, 80, 74] });
    poured('ferry', 'in', { water: 42 }, 'Yan');
    expect(there('ferry')).toEqual({ water: [0, 80, 116] });
    // Where there is some in the tanks already, and where one of them was taken off since they were full.
    says('ferry', { water: [5, 80, 100, -7] });
    expect(there('ferry')).toEqual({ water: [5, 80, 90] });
    says('ferry', { water: [9, 5, 10, -9] });
    expect(there('ferry')).toEqual({ water: [11, 5, 0] });
  });

  it('hears nothing where nobody has said anything, or nothing that makes sense', () => {
    expect(there('ferry')).toBeNull();
    for (const junk of [null, 7, 'full']) { says('ferry', junk); expect(there('ferry')).toBeNull(); }
    for (const junk of [{}, { helium: [1, 2, 3, 4] }, { hydrogen: 5 }, { hydrogen: [1, 2, 3] }, { hydrogen: [1, 2, 3, 4, 5] }, { hydrogen: [-1, 2, 3, 4] }, { hydrogen: [1, 2, '3', 4] }, { hydrogen: [1, 2, 3, NaN] }, { hydrogen: [1e13, 2, 3, 4] }, { hydrogen: [1, 2, 0.5, 4] }]) {
      says('ferry', junk);
      expect(there('ferry'), JSON.stringify(junk)).toEqual({});
    }
    says('ferry', { hydrogen: [1, 2, 1, -4] });
    expect(there('ferry')).toEqual({ hydrogen: [5, 2, 0] });
  });
});

it('all that one pack ever poured in and took out is one count, 💧 with the water', () => {
  const doc = docOf('ferry');
  const count = (id: string) => { const { in: into, out } = fluidsIn(doc, id); return [into, out].map((all) => Object.fromEntries(Object.entries(all).filter(([, n]) => n > 0))); };
  expect(count('Zoe')).toEqual([{}, {}]);
  noteFluidsIn(doc, 'Zoe', { in: { ...noOre(), water: 5, hydrogen: 7, iron: 3 }, out: { ...noOre(), water: 2, carbondioxide: 4 } });
  expect(count('Zoe')).toEqual([{ water: 5, hydrogen: 7 }, { water: 2, carbondioxide: 4 }]);
  // It only ever goes up.
  noteFluidsIn(doc, 'Zoe', { in: { ...noOre(), water: 4, hydrogen: 9 }, out: { ...noOre(), water: 3 } });
  expect([count('Zoe'), count('Yan')]).toEqual([[{ water: 5, hydrogen: 9 }, { water: 3, carbondioxide: 4 }], [{}, {}]]);
  noteFluidsIn(doc, 'Yan', { in: { ...noOre(), water: 1 }, out: noOre() });
  const all = pouredOver(doc);
  expect(['hydrogen', 'oxygen', 'water', 'carbondioxide'].map((kind) => all(kind as 'water'))).toEqual([-9, 0, -3, 4]);
});
