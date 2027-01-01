/**
 * ⛽ A ship that fills up by itself at a station of its owner's (autoRefuel.ts), and what it goes by
 * over there (tanksTold.ts toSpare).
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as Y from 'yjs';

const player = vi.hoisted(() => ({ me: { key: 'ann-key', name: 'Ann' } }));
vi.mock('./identity', () => ({ getPlayerId: () => player.me.name, getPlayerName: () => player.me.name }));
vi.mock('./keypair', () => ({ getIdentityPub: () => player.me.key, hasStoredIdentity: () => true }));
vi.mock('./armsTab', () => ({ hasArms: () => true }));

import { dockChain } from './adapter';
import { createAutoRefuel, evenly, refuelWords, type AutoRefuel } from './autoRefuel';
import { moveRefusal } from './cratePanel';
import { bindDoorPolicy, readDoorPolicy, refuelsAtIn, writeAutoRefuel, writeDoorPolicy } from './doorPolicy';
import { bindDoorsDoc, buildDoorPairing, buildDoorTombstone, writeDoorRecordTo } from './doorsDoc';
import * as ferryDoc from './ferryDoc';
import { writeFurnitureItem } from './furnitureDoc';
import { tanksFor } from './gasCanHere';
import { ann, bo, build, dockIn, each, enter, game, passTo, piece, play, playTanks, rooms } from './gasCanTestKit';
import type { GateRoom } from './gateLink';
import { sendOver } from './hoseHere';
import { bareDoor } from './hoseLine';
import { noteHoses } from './hosesDoc';
import { noteIceFuel } from './iceFuelDoc';
import { noOre } from './ore';
import { PROPELLANTS, ofEach } from './propellants';
import { readFuelLevel, writeFuelLevel } from './shipDoc';
import * as shipRoute from './shipRoute';
import { harvestIntoAtlas } from './stationAtlas';
import { filledAt, noteTaps } from './tapsDoc';
import { tellTanks, toSpare } from './tanksTold';

playTanks(player);

const docOf = (id: string): Y.Doc => rooms.get(id)!.doc;
/** The game of whoever plays is in there now. */
const goTo = (id: string): void => {
  enter(id);
  bindDoorsDoc(docOf(id));
  bindDoorPolicy(docOf(id));
};
/** Somebody's module, with small tanks in it, as its own records have them. */
function moduleOf(owner: typeof ann, id: string, engine: number, made = 0): void {
  build(id, { engine });
  goTo(id);
  docOf(id).getMap('roomInfo').set('owner', owner.name);
  docOf(id).getMap('players').set(owner.name, { keyB64: owner.key });
  for (let i = 0; i < engine; i++) writeFurnitureItem(piece(`tank-${i}`, 'fuel-tank'));
  if (made > 0) noteIceFuel('Zoe', made);
}
/** Two modules are joined for good, as every game there knows. */
function join(one: string, other: string): void {
  for (const [id, to] of [[one, other], [other, one]]) {
    harvestIntoAtlas({ roomId: id, name: id, doors: [{ doorId: `d:${to}`, targetSeed: passTo(to), farDoor: `d:${id}` }] });
  }
}
/** The ship docks with its north door at the gate's south one, as both have it. */
function dock(at: number, { gate = 'gate', there = true } = {}): void {
  const link = (to: string, farDoor: string) => buildDoorPairing(passTo(to), { segments: dockChain(), farDoor, transient: true, dockedAt: at });
  writeDoorRecordTo(docOf('ship'), 'north', link(gate, 'south'));
  if (there) writeDoorRecordTo(docOf(gate), 'south', link('ship', 'north'));
}
/** AUTO-REFUEL is on at that door, or off. */
function switchOn(id: string, door: string, on = true): void {
  bindDoorPolicy(docOf(id));
  bindDoorsDoc(docOf(id));
  writeDoorPolicy(door, { ...readDoorPolicy(door), adapter: true });
  writeAutoRefuel(door, on);
}
/** A game that is in there says what the tanks have. */
const look = (id: string): void => { goTo(id); tellTanks(true, false, 0, () => 0); };

/** The lines to the other modules, and those that don't answer. */
const line = { wanted: [] as readonly GateRoom[], mute: new Set<string>(), fails: new Set<string>(), cut: false, calls: [] as string[] };
const link = {
  want(all: readonly GateRoom[]): void {
    for (const { roomId } of all) if (!line.wanted.some((one) => one.roomId === roomId)) line.calls.push(roomId);
    line.wanted = [...all];
  },
  state: (id: string) => (!line.wanted.some(({ roomId }) => roomId === id) ? null : line.fails.has(id) ? 'failed' : line.mute.has(id) ? 'opening' : 'live'),
  doc: (id: string): Y.Doc | null => (link.state(id) === 'live' ? docOf(id) : null),
  write: async (id: string, change: (doc: Y.Doc) => boolean): Promise<boolean> => (link.doc(id) && !line.cut ? change(docOf(id)) : false),
} as const;

let clock = 0;
let told: string[] = [];
let refuel: AutoRefuel;
let ship: string | null = 'ship';
/** Has this player a pass for each of the modules? */
let passes = true;
const seconds = async (n: number): Promise<void> => {
  for (let i = 0; i < n; i++) {
    refuel.tend(clock += 1000);
    await new Promise((done) => { setTimeout(done, 0); });
  }
};
const fuel = (): number => readFuelLevel(300);

beforeEach(() => {
  Object.assign(line, { wanted: [], mute: new Set(), fails: new Set(), cut: false, calls: [] });
  [clock, told, ship, passes] = [0, [], 'ship', true];
  refuel = createAutoRefuel({
    ship: () => (ship ? { roomId: ship, doc: docOf(ship) } : null),
    me: () => player.me.key,
    passFor: (id) => (passes ? passTo(id) : undefined),
    link,
    tell: (words) => { told.push(words); },
    waits: (mine) => (mine ? 1000 : 5000),
  });
  // Ann's ship has 40 of 300, and her station 700 at the gate, all made of ice.
  moduleOf(ann, 'gate', 9, 700);
  moduleOf(ann, 'depot', 1);
  join('gate', 'depot');
  look('gate');
  moduleOf(ann, 'ship', 3);
  writeFuelLevel(40, 300);
  switchOn('gate', 'south');
  goTo('ship');
});

describe('a ship that has docked at its owner’s station', () => {
  it('gets what REFUEL gives for free, and the rest out of the station’s tanks', async () => {
    dock(500);
    await seconds(1);
    expect([fuel(), line.calls]).toEqual([40, []]);
    await seconds(1);
    expect([each(), told]).toEqual([[300, 300], ['⛽ The tanks are full: 60 fuel for free and 200 out of the station’s tanks.']]);
    // (Nobody else was called, and the line is hung up.)
    expect([line.calls, line.wanted]).toEqual([['gate'], []]);
    goTo('gate');
    expect(each()).toEqual([500, 500]);
  });

  it('does so once each time that it docks', async () => {
    dock(500);
    await seconds(5);
    writeFuelLevel(150, 300);
    await seconds(5);
    goTo('ship');
    await seconds(5);
    expect([fuel(), told.length, line.calls]).toEqual([150, 1, ['gate']]);
    dock(900);
    await seconds(5);
    expect([fuel(), told[1]]).toEqual([300, '⛽ The tanks are full: 150 fuel out of the station’s tanks.']);
  });

  it('gets nothing where AUTO-REFUEL is off, and is not looked at again before somebody comes aboard', async () => {
    switchOn('gate', 'south', false);
    goTo('ship');
    dock(500);
    await seconds(5);
    expect([fuel(), told, line.calls, line.wanted]).toEqual([40, [], ['gate'], []]);
    switchOn('gate', 'south');
    bindDoorsDoc(docOf('ship'));
    bindDoorPolicy(docOf('ship'));
    await seconds(5);
    expect([fuel(), line.calls.length]).toEqual([40, 1]);
    goTo('ship');
    await seconds(5);
    expect([fuel(), told.length]).toEqual([300, 1]);
  });

  it('does so for the switch at its own port as well, at every station of its owner’s', async () => {
    switchOn('gate', 'south', false);
    goTo('ship');
    dock(500);
    await seconds(5);
    expect(fuel()).toBe(40);
    // (Somebody aboard switches it on: the same dock is looked at again.)
    switchOn('ship', 'north');
    await seconds(5);
    expect([fuel(), told.length]).toEqual([300, 1]);
  });

  it('gets nothing of somebody else’s, whichever of the two is', async () => {
    docOf('gate').getMap('roomInfo').set('owner', bo.name);
    docOf('gate').getMap('players').set(bo.name, { keyB64: bo.key });
    dock(500);
    await seconds(5);
    expect([fuel(), told, line.calls]).toEqual([40, [], ['gate']]);
    // (One that is known to be Bo's isn't even called.)
    harvestIntoAtlas({ roomId: 'gate', name: 'gate', doors: [], owner: { id: bo.name, key: bo.key } });
    goTo('ship');
    await seconds(5);
    expect([fuel(), line.calls]).toEqual([40, ['gate']]);
    // Bo's ship at Ann's station: likewise, with Bo aboard or Ann.
    moduleOf(ann, 'gate', 9, 700);
    look('gate');
    switchOn('gate', 'south');
    docOf('ship').getMap('roomInfo').set('owner', bo.name);
    docOf('ship').getMap('players').set(bo.name, { keyB64: bo.key });
    harvestIntoAtlas({ roomId: 'gate', name: 'gate', doors: [], owner: null });
    goTo('ship');
    dock(900);
    await seconds(9);
    play(bo);
    goTo('ship');
    await seconds(9);
    expect([fuel(), told]).toEqual([40, []]);
  });

  it('gets nothing aboard what can’t fly, away from a dock, or behind a gangway', async () => {
    await seconds(5);
    writeDoorRecordTo(docOf('ship'), 'north', buildDoorPairing(passTo('gate'), { farDoor: 'south' }));
    await seconds(5);
    writeDoorRecordTo(docOf('ship'), 'north', buildDoorTombstone(passTo('gate')));
    await seconds(5);
    ship = null;
    dock(500);
    await seconds(5);
    expect([fuel(), told, line.calls]).toEqual([40, [], []]);
  });

  it('waits until the station has it down, too, that it is there', async () => {
    dock(500, { there: false });
    await seconds(10);
    expect([fuel(), line.wanted.length]).toEqual([40, 1]);
    dock(500);
    await seconds(3);
    expect(fuel()).toBe(300);
    // (Not for ever.)
    writeFuelLevel(40, 300);
    writeDoorRecordTo(docOf('gate'), 'south', buildDoorTombstone(passTo('ship')));
    dock(900, { there: false });
    await seconds(20);
    dock(900);
    await seconds(5);
    expect([fuel(), line.wanted]).toEqual([40, []]);
  });

  it('calls a station that doesn’t answer for a while', async () => {
    line.mute.add('gate');
    dock(500);
    await seconds(60);
    expect([fuel(), line.wanted.length]).toEqual([40, 1]);
    line.mute.clear();
    await seconds(3);
    expect(fuel()).toBe(300);
    line.fails.add('gate');
    writeFuelLevel(40, 300);
    dock(900);
    await seconds(190);
    expect([fuel(), line.wanted]).toEqual([40, []]);
  });
});

describe('the station', () => {
  it('may be one module that stands alone, if that can’t fly: of two ships neither is it', async () => {
    moduleOf(ann, 'hut', 9, 700);
    look('hut');
    switchOn('hut', 'south');
    goTo('ship');
    dock(500, { gate: 'hut' });
    await seconds(5);
    expect(fuel()).toBe(300);
    goTo('hut');
    writeFurnitureItem(piece('engine', 'engine-block'));
    writeFurnitureItem(piece('helm', 'helm-console'));
    goTo('ship');
    writeFuelLevel(40, 300);
    switchOn('ship', 'north');
    dock(900, { gate: 'hut' });
    await seconds(5);
    expect([fuel(), told.length]).toEqual([40, 1]);
    // (The gate of a station of more than one module is no ship, whatever it has.)
    goTo('gate');
    writeFurnitureItem(piece('engine', 'engine-block'));
    writeFurnitureItem(piece('helm', 'helm-console'));
    goTo('ship');
    dock(1300);
    await seconds(5);
    expect([fuel(), told.length]).toEqual([300, 2]);
  });

  it('keeps the last 100, and what was never made of ice', async () => {
    moduleOf(ann, 'gate', 9, 90);
    writeFuelLevel(800, 900);
    look('gate');
    switchOn('gate', 'south');
    goTo('ship');
    dock(500);
    await seconds(5);
    expect([fuel(), told]).toEqual([190, ['⛽ The ship got 60 fuel for free and 90 out of the station’s tanks. The station has no more to give just now, and there is room for 110 more: an ELECTROLYSIS MACHINE there makes it out of ice.']]);
    goTo('gate');
    expect(each()).toEqual([710, 710]);
  });

  it('gives it out of its other modules, too, once the one with the gate has no more', async () => {
    moduleOf(ann, 'gate', 2, 150);
    look('gate');
    moduleOf(ann, 'depot', 9, 700);
    look('depot');
    moduleOf(bo, 'lodge', 9, 700);
    look('lodge');
    moduleOf(ann, 'attic', 1);
    look('attic');
    join('gate', 'depot');
    harvestIntoAtlas({ roomId: 'gate', name: 'gate', doors: ['depot', 'lodge', 'attic', 'cellar'].map((to) => ({ doorId: `d:${to}`, targetSeed: passTo(to), farDoor: 'd:gate' })) });
    switchOn('gate', 'south');
    line.mute.add('cellar');
    goTo('ship');
    dock(500);
    await seconds(8);
    expect([fuel(), told]).toEqual([300, ['⛽ The tanks are full: 60 fuel for free and 200 out of the station’s tanks.']]);
    expect(line.wanted).toEqual([]);
    goTo('gate');
    expect(each()).toEqual([100, 100]);
    goTo('depot');
    expect(each()).toEqual([550, 550]);
    goTo('lodge');
    expect(each()).toEqual([700, 700]);
  });

  it('🪢 gives none out of a module that no hose goes to yet, until one does', async () => {
    moduleOf(ann, 'gate', 2, 150);
    moduleOf(ann, 'depot', 9, 700);
    look('depot');
    look('gate');
    const doors = [{ doorId: 'd:depot', targetSeed: passTo('depot'), farDoor: 'd:gate' }];
    const none = bareDoor('gate', 'depot', 5);
    // (It is down in the gate's own records as well, for whoever has never heard of the other.)
    writeDoorRecordTo(docOf('gate'), 'd:depot', buildDoorPairing(passTo('depot'), { farDoor: 'd:gate' }));
    noteHoses(docOf('gate'), [none]);
    harvestIntoAtlas({ roomId: 'gate', name: 'gate', doors, hoses: [none] });
    switchOn('gate', 'south');
    goTo('ship');
    dock(500);
    await seconds(8);
    expect([fuel(), line.calls]).toEqual([150, ['gate']]);
    const hose = { id: 'hose-1', at: 9, by: ann, ends: [{ room: 'gate', port: 0 }, { room: 'depot', port: 1 }], carries: 'all', to: 0 } as const;
    noteHoses(docOf('gate'), [hose]);
    harvestIntoAtlas({ roomId: 'gate', name: 'gate', doors, hoses: [none, hose] });
    dock(900);
    await seconds(8);
    expect([fuel(), line.calls.includes('depot')]).toEqual([300, true]);
  });

  it('🪢 finds out over there that no hose goes to a module, or none any more', async () => {
    moduleOf(ann, 'gate', 2, 150);
    moduleOf(ann, 'depot', 9, 700);
    look('depot');
    look('gate');
    join('gate', 'depot');
    switchOn('gate', 'south');
    // Only the records of the one that was built by hand have it.
    const none = bareDoor('gate', 'depot', 5);
    noteHoses(docOf('depot'), [none]);
    goTo('ship');
    dock(500);
    await seconds(8);
    expect([fuel(), line.calls]).toEqual([150, ['gate', 'depot']]);
    // There is one, and somebody shuts it as the ship waits for the second one's line.
    const hose = { id: 'hose-1', at: 9, by: ann, ends: [{ room: 'gate', port: 0 }, { room: 'depot', port: 1 }], carries: 'all' } as const;
    for (const id of ['gate', 'depot']) noteHoses(docOf(id), [none, { ...hose, to: 0 }]);
    line.mute.add('depot');
    Object.assign(line, { calls: [] });
    dock(900);
    await seconds(4);
    expect([fuel(), line.calls]).toEqual([150, ['gate', 'depot']]);
    noteHoses(docOf('depot'), [{ ...hose, at: 10, to: null }]);
    line.mute.clear();
    await seconds(4);
    expect([fuel(), line.wanted]).toEqual([150, []]);
  });

  it('🪢 gets none through a module in between whose hose was shut after it gave', async () => {
    moduleOf(ann, 'gate', 2, 150);
    moduleOf(ann, 'depot', 2, 150);
    moduleOf(ann, 'cellar', 9, 700);
    for (const id of ['cellar', 'depot', 'gate']) look(id);
    const on = (id: string, ...to: string[]) => harvestIntoAtlas({ roomId: id, name: id, doors: to.map((one) => ({ doorId: `d:${one}`, targetSeed: passTo(one), farDoor: `d:${id}` })) });
    on('gate', 'depot');
    on('depot', 'gate', 'cellar');
    on('cellar', 'depot');
    switchOn('gate', 'south');
    const none = bareDoor('gate', 'depot', 5);
    const hose = { id: 'hose-1', at: 9, by: ann, ends: [{ room: 'gate', port: 0 }, { room: 'depot', port: 1 }], carries: 'all' } as const;
    for (const id of ['gate', 'depot']) noteHoses(docOf(id), [none, { ...hose, to: 0 }]);
    goTo('ship');
    writeFuelLevel(0, 300);
    line.mute.add('cellar');
    dock(500);
    await seconds(5);
    const was = fuel();
    expect([was < 300, line.calls]).toEqual([true, expect.arrayContaining(['gate', 'depot', 'cellar'])]);
    // (Only the one in between has heard of that.)
    noteHoses(docOf('depot'), [{ ...hose, at: 10, to: null }]);
    line.mute.clear();
    await seconds(5);
    expect([fuel(), line.wanted]).toEqual([was, []]);
  });

  it('🪢 gets to a module whichever way hoses go there still, also where only the modules know of each other', async () => {
    for (const id of ['gate', 'attic', 'depot']) moduleOf(ann, id, 2, 150);
    moduleOf(ann, 'cellar', 9, 700);
    const none = bareDoor('gate', 'attic', 5);
    const hose = { id: 'hose-1', at: 9, by: ann, ends: [{ room: 'gate', port: 0 }, { room: 'attic', port: 1 }], carries: 'all' } as const;
    // The cellar is behind the attic, and behind the depot.
    for (const [one, other] of [['gate', 'attic'], ['gate', 'depot'], ['attic', 'cellar'], ['depot', 'cellar']]) {
      for (const [id, to] of [[one, other], [other, one]]) writeDoorRecordTo(docOf(id), `d:${to}`, buildDoorPairing(passTo(to), { farDoor: `d:${id}` }));
    }
    for (const id of ['cellar', 'attic', 'depot', 'gate']) look(id);
    for (const id of ['gate', 'attic']) noteHoses(docOf(id), [none, { ...hose, to: 0 }]);
    switchOn('gate', 'south');
    goTo('ship');
    passes = false;
    writeFuelLevel(0, 300);
    line.mute.add('cellar');
    dock(500);
    await seconds(8);
    const was = fuel();
    expect([was < 300, line.wanted[0].roomId]).toEqual([true, 'cellar']);
    noteHoses(docOf('attic'), [{ ...hose, at: 10, to: null }]);
    line.mute.clear();
    await seconds(5);
    expect([fuel(), line.wanted]).toEqual([300, []]);
  });

  it('is done with where none of its modules has any, though some don’t answer', async () => {
    moduleOf(ann, 'gate', 1);
    look('gate');
    harvestIntoAtlas({ roomId: 'gate', name: 'gate', doors: ['depot', 'cellar'].map((to) => ({ doorId: `d:${to}`, targetSeed: passTo(to), farDoor: 'd:gate' })) });
    switchOn('gate', 'south');
    line.mute.add('cellar');
    line.fails.add('depot');
    goTo('ship');
    dock(500);
    await seconds(20);
    expect([fuel(), told]).toEqual([100, []]);
    await seconds(50);
    expect([fuel(), told, line.wanted]).toEqual([100, ['⛽ The ship got 60 fuel for free. The station has no more to give just now, and there is room for 200 more: an ELECTROLYSIS MACHINE there makes it out of ice.'], []]);
  });

  it('has it down even if the line was cut off as it was written', async () => {
    line.cut = true;
    dock(500);
    await seconds(5);
    expect([fuel(), told, line.wanted.length]).toEqual([300, [], 1]);
    line.cut = false;
    await seconds(2);
    expect([told.length, line.wanted]).toEqual([1, []]);
    goTo('gate');
    expect(each()).toEqual([500, 500]);
  });

  it('gives nothing while a timetable flies on its tanks, 🚏 nor to a ferry on its route', async () => {
    const there = vi.spyOn(ferryDoc, 'routeRulesTanksIn').mockReturnValue(true);
    dock(500);
    await seconds(5);
    expect(fuel()).toBe(100);
    there.mockRestore();
    const here = vi.spyOn(shipRoute, 'routeRulesFlightNow').mockReturnValue(true);
    dock(900);
    await seconds(5);
    expect([fuel(), line.wanted]).toEqual([100, []]);
    here.mockRestore();
    await seconds(5);
    expect(fuel()).toBe(300);
  });
});

describe('who sees to it', () => {
  it('is the ship’s owner first, and one alone of all who are aboard', async () => {
    play(bo);
    goTo('ship');
    dock(500);
    await seconds(5);
    expect([fuel(), line.calls]).toEqual([40, []]);
    // Ann's game was first.
    docOf('ship').getMap('taps').set('dock:north', { roomId: 'gate', at: 500 });
    await seconds(5);
    expect([fuel(), line.calls]).toEqual([40, []]);
    dock(900);
    await seconds(8);
    expect([fuel(), told.length]).toEqual([300, 1]);
  });

  it('is a guest as well, who gets in by the doors that are for everybody', async () => {
    moduleOf(ann, 'gate', 1);
    look('gate');
    moduleOf(ann, 'depot', 2, 200);
    look('depot');
    moduleOf(ann, 'cellar', 9, 700);
    look('cellar');
    dockIn(docOf('gate'), 'depot', true);
    dockIn(docOf('depot'), 'gate', true);
    dockIn(docOf('depot'), 'cellar', true);
    switchOn('gate', 'south');
    // Bo has heard of none of them, and has a pass for none.
    play(bo);
    passes = false;
    goTo('ship');
    dock(500);
    await seconds(9);
    expect([fuel(), told, line.calls]).toEqual([300, ['⛽ The tanks are full: 60 fuel for free and 200 out of the station’s tanks.'], ['gate', 'depot', 'cellar']]);
    expect(filledAt('north', { roomId: 'gate', at: 500 })).toBe('all');
    expect([toSpare(docOf('depot')).oxygen, toSpare(docOf('cellar')).oxygen]).toEqual([0, 500]);
  });

  it('is the owner after a guest, where that one couldn’t get in everywhere', async () => {
    moduleOf(ann, 'gate', 1);
    look('gate');
    moduleOf(ann, 'depot', 9, 700);
    look('depot');
    dockIn(docOf('gate'), 'depot', true);
    docOf('gate').getMap('doorPolicy').set('d:depot', { passage: 'owner', construction: 'owner' });
    switchOn('gate', 'south');
    play(bo);
    passes = false;
    goTo('ship');
    dock(500);
    await seconds(9);
    expect([fuel(), told.length, line.calls, filledAt('north', { roomId: 'gate', at: 500 })]).toEqual([100, 1, ['gate'], 'some']);
    goTo('ship');
    await seconds(9);
    expect([fuel(), told.length, line.calls]).toEqual([100, 1, ['gate']]);
    play(ann);
    goTo('ship');
    await seconds(5);
    expect([fuel(), told[1]]).toEqual([300, '⛽ The tanks are full: 200 fuel out of the station’s tanks.']);
    writeFuelLevel(150, 300);
    goTo('ship');
    await seconds(5);
    expect([fuel(), told.length]).toEqual([150, 2]);
  });

  it('goes on where the owner’s own left off', async () => {
    moduleOf(ann, 'gate', 1);
    look('gate');
    moduleOf(ann, 'depot', 9, 700);
    look('depot');
    switchOn('gate', 'south');
    goTo('ship');
    line.mute.add('depot');
    dock(500);
    await seconds(9);
    expect([fuel(), told, filledAt('north', { roomId: 'gate', at: 500 })]).toEqual([100, [], 'some']);
    // Ann's game is closed. Bo's leaves the rest to it.
    play(bo);
    goTo('ship');
    line.mute.clear();
    await seconds(9);
    expect([fuel(), told]).toEqual([100, []]);
    play(ann);
    goTo('ship');
    await seconds(5);
    expect([fuel(), told]).toEqual([300, ['⛽ The tanks are full: 200 fuel out of the station’s tanks.']]);
    expect(filledAt('north', { roomId: 'gate', at: 500 })).toBe('all');
  });

  it('tries no more on this visit where something went wrong', async () => {
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const gate = docOf('gate').getMap('taps');
    const broken = vi.spyOn(gate, 'entries').mockImplementation(() => { throw new Error('broken'); });
    dock(500);
    await seconds(9);
    expect([warned.mock.calls.length, line.wanted]).toEqual([1, []]);
    broken.mockRestore();
    warned.mockRestore();
    await seconds(9);
    expect(told).toEqual([]);
    goTo('ship');
    await seconds(5);
    expect([fuel(), told.length]).toEqual([300, 1]);
  });

  it('stops as they leave the ship, and as the ship leaves the station', async () => {
    line.mute.add('gate');
    dock(500);
    await seconds(5);
    expect(line.wanted.length).toBe(1);
    goTo('gate');
    ship = null;
    line.mute.clear();
    await seconds(3);
    expect(line.wanted).toEqual([]);
    ship = 'ship';
    goTo('ship');
    line.mute.add('gate');
    await seconds(5);
    expect([fuel(), line.wanted.length]).toEqual([40, 1]);
    writeDoorRecordTo(docOf('ship'), 'north', buildDoorTombstone(passTo('gate')));
    line.mute.clear();
    await seconds(3);
    expect([fuel(), line.wanted, told]).toEqual([40, [], []]);
  });

  it('hears why where their pack can’t be kept: what is free is there all the same', async () => {
    game.full = true;
    dock(500);
    await seconds(5);
    expect([fuel(), told, line.wanted]).toEqual([100, [moveRefusal('unsaved')], []]);
    game.full = false;
    await seconds(5);
    goTo('gate');
    expect(each()).toEqual([700, 700]);
  });
});

it('leaves a full ship alone: what it brought the station doesn’t come back', async () => {
  noteIceFuel('Zoe', 260);
  dock(500);
  await seconds(1);
  expect([fuel(), filledAt('north', { roomId: 'gate', at: 500 }), line.calls, told]).toEqual([300, 'all', [], []]);
  const far = { roomId: 'gate', joined: false, doc: () => docOf('gate'), write: async (change: (doc: Y.Doc) => boolean) => change(docOf('gate')) };
  expect(await sendOver('fuel', 150, far, () => true)).toEqual({ units: 150, there: true });
  await seconds(9);
  expect([fuel(), line.calls]).toEqual([150, []]);
});

describe('how much goes in', () => {
  const tanks = (has: [number, number], holds: [number, number]) => ({ hydrogen: { has: has[0], room: holds[0] - has[0] }, oxygen: { has: has[1], room: holds[1] - has[1] } });

  it('comes to as much of the one as of the other', () => {
    expect(evenly(tanks([40, 40], [300, 300]), { hydrogen: 500, oxygen: 500 })).toEqual({ hydrogen: 260, oxygen: 260 });
    expect(evenly(tanks([40, 100], [300, 300]), { hydrogen: 500, oxygen: 150 })).toEqual({ hydrogen: 210, oxygen: 150 });
    expect(evenly(tanks([40, 100], [300, 300]), { hydrogen: 500, oxygen: 0 })).toEqual({ hydrogen: 60, oxygen: 0 });
    expect(evenly(tanks([40, 40], [300, 300]), { hydrogen: 500, oxygen: 0 })).toEqual({ hydrogen: 0, oxygen: 0 });
    expect(evenly(tanks([200, 40], [200, 500]), { hydrogen: 500, oxygen: 500 })).toEqual({ hydrogen: 0, oxygen: 160 });
  });

  it('is told in words, and nothing where nothing was needed', () => {
    expect(refuelWords({ free: 0, station: 0 }, 0)).toBe('');
    expect(refuelWords({ free: 100, station: 0 }, 0)).toBe('⛽ The tanks are full: 100 fuel for free.');
    expect(refuelWords({ free: 0, station: 12_345.4 }, 0.4)).toBe('⛽ The tanks are full: 12,345 fuel out of the station’s tanks.');
    expect(refuelWords({ free: 0, station: 0 }, 2300)).toBe('⛽ The station has no fuel to give just now, and there is room for 2,300 more: an ELECTROLYSIS MACHINE there makes it out of ice.');
  });
});

it('goes by a copy of the station as somebody at a can in there does (toSpare)', () => {
  let seed = 7;
  const random = (n: number): number => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  const same = (round: number): void => {
    const [spare, live] = [toSpare(docOf('yard')), ofEach((one) => tanksFor(one).out)];
    for (const one of PROPELLANTS) expect(spare[one], `round ${round}: ${one}`).toBe(live[one]);
  };
  for (let round = 0; round < 40; round++) {
    moduleOf(ann, 'yard', 3 + random(6), random(6) * 100);
    const { holds } = tanksFor('hydrogen');
    writeFuelLevel(random(holds - 200), holds);
    for (const pack of ['Bo', 'Cy']) {
      noteTaps(pack, { in: { ...noOre(), hydrogen: random(80) }, out: { ...noOre(), hydrogen: random(80), oxygen: random(50) } });
    }
    look('yard');
    same(round);
    // (What is written there after its game has spoken counts as well.)
    noteTaps('Dee', { in: { ...noOre(), oxygen: random(30) }, out: { ...noOre(), hydrogen: random(30) } });
    same(round);
  }
  // One that no game has spoken for, and one that has no tanks.
  expect(toSpare(docOf('shuttle'))).toEqual({ hydrogen: 0, oxygen: 0 });
  moduleOf(ann, 'hall', 0, 500);
  look('hall');
  expect(toSpare(docOf('hall'))).toEqual({ hydrogen: 0, oxygen: 0 });
});

describe('the switch', () => {
  it('is the dock’s, off until it is switched on, and goes with the port', () => {
    goTo('depot');
    expect(readDoorPolicy('north').refuel).toBeUndefined();
    writeAutoRefuel('north', true);
    expect([readDoorPolicy('north').refuel, refuelsAtIn(docOf('depot'), 'north')]).toEqual([undefined, false]);
    writeDoorPolicy('north', { ...readDoorPolicy('north'), adapter: true, gate: 2 });
    writeAutoRefuel('north', true);
    expect([readDoorPolicy('north'), refuelsAtIn(docOf('depot'), 'north')]).toEqual([expect.objectContaining({ gate: 2, refuel: true }), true]);
    writeAutoRefuel('north', false);
    expect([readDoorPolicy('north').refuel, readDoorPolicy('north').gate]).toEqual([undefined, 2]);
    writeAutoRefuel('north', true);
    writeDoorPolicy('north', { ...readDoorPolicy('north'), adapter: false });
    expect(readDoorPolicy('north').refuel).toBeUndefined();
    docOf('depot').getMap('doorPolicy').set('north', { adapter: true, refuel: 'yes' });
    expect(refuelsAtIn(docOf('depot'), 'north')).toBe(false);
  });
});

describe('the page', () => {
  const read = (name: string): string => readFileSync(fileURLToPath(new URL(name, import.meta.url)), 'utf8');
  const main = read('./main.ts');
  const of = (name: string): string => main.slice(main.indexOf(`function ${name}(`)).split('\n}\n')[0];

  it('looks once a second, aboard a ship that can fly, once the title is gone', () => {
    expect(of('tendBuilds')).toMatch(/\n    hose\.tend\(\);\n    world\?\.dockingSystem\?\.tendHose\(\);\n    autoRefuel\.tend\(\);\n/);
    expect(main).toMatch(/const autoRefuel = createAutoRefuel\(\{\n  ship: \(\) => \(yjsSync && activeBootstrap && !document\.body\.classList\.contains\("pre-entry"\) && flightCapable\(isShipReady\(\)\) \? \{ roomId: activeBootstrap\.roomId, doc: yjsSync\.doc \} : null\),/);
  });

  it('has a line of its own for it, which is hung up as the player leaves the ship', () => {
    expect(main).toMatch(/const refuelLink = createGateLink\(\{\n  open: \(address\) => \(roomSessionDeps \? openRoomSession\(roomSessionDeps, address\) : Promise\.resolve\(null\)\),\n  ship: \(\) => "",\n\}\);\n/);
    expect(main).toMatch(/\n  hoseLink\.wake\(\);\n  refuelLink\.wake\(\);\n/);
    expect(of('leaveRoomNow')).toMatch(/\n  refuelLink\.close\(\);/);
  });

  it('has the switch on the door’s panel, for the owner alone', () => {
    const docking = read('./docking.ts');
    expect(docking).toMatch(/dockAction === "auto-refuel"\) \{\n(?: *\/\/[^\n]*\n)+ *if \(!this\.isRoomOwner\(\)\) return;\n *writeAutoRefuel\(doorId, readDoorPolicy\(doorId\)\.refuel !== true\);/);
    expect(docking).toMatch(/const refuelBtn = owner\n *\? `<button type="button" data-dock-action="auto-refuel"/);
    expect(docking).toContain('⛽ AUTO-REFUEL:</span> ${refuelBtn}');
  });
});
