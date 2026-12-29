/**
 * 🛢️ The hose from one module's tanks into another's (hoseHere.ts), and what it goes by over there
 * (tanksTold.ts). At random, with several games: gasCanRandom.test.ts.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

const player = vi.hoisted(() => ({ me: { key: 'ann-key', name: 'Ann' } }));
vi.mock('./identity', () => ({ getPlayerId: () => player.me.name, getPlayerName: () => player.me.name }));
vi.mock('./keypair', () => ({ getIdentityPub: () => player.me.key, hasStoredIdentity: () => true }));
vi.mock('./armsTab', () => ({ hasArms: () => true }));

import { settleCo2 } from './co2Here';
import { crateOf } from './cratesDoc';
import { noteParts, settleCrates } from './cratesHere';
import { buildDoorPairing, buildDoorTombstone, writeDoorRecordTo } from './doorsDoc';
import * as ferryDoc from './ferryDoc';
import { writeFurnitureItem } from './furnitureDoc';
import { allTanks, pourOver } from './gasCanHere';
import { ann, at, bo, build, can, co2Is, dockIn, each, enter, game, passTo, piece, play, playTanks, rooms, stores, waterTankFor } from './gasCanTestKit';
import { bringOver, isOnItsWay, sendOver, sendable, tanksBeyond, type FarSide, type Flow } from './hoseHere';
import { noteIceFuel } from './iceFuelDoc';
import { buildRoomId } from './moduleBuildDoc';
import { noOre } from './ore';
import { readFuelLevel, writeFuelLevel } from './shipDoc';
import * as shipRoute from './shipRoute';
import { readAtlas } from './stationAtlas';
import { tapped } from './tapsDoc';
import { tanksThere, tellTanks } from './tanksTold';
import { noteMelted, ownWater } from './waterDoc';
import { waterHere } from './waterHere';

playTanks(player);

const docOf = (id: string): Y.Doc => rooms.get(id)!.doc;
/** A line to a module that is docked here, whose node has whatever is written there at once. */
const far = (id: string, more: Partial<FarSide> = {}): FarSide => {
  dockIn(docOf(id), buildRoomId(), more.joined);
  return { roomId: id, joined: false, doc: () => docOf(id), write: async (change) => change(docOf(id)), ...more };
};
/** A line that is cut off as something is written: nobody ever hears of it. */
const cutOff = (id: string): FarSide => {
  far(id);
  const copy = new Y.Doc();
  Y.applyUpdate(copy, Y.encodeStateAsUpdate(docOf(id)));
  return far(id, { doc: () => copy, write: async (change) => { change(copy); return false; } });
};
const send = (what: Flow, to: FarSide | string, most = Infinity, may = true) => sendOver(what, most, typeof to === 'string' ? far(to) : to, () => may);
const gone = (units: number, there = true) => ({ units, there });
/** A game that is in there says what the tanks have. */
const look = (id: string): void => { enter(id); tellTanks(true, false, 0, () => 0); };
const beyond = (id: string): Record<string, number[]> => Object.fromEntries(tanksThere(docOf(id))!.map(({ kind, has, holds, room }) => [kind, [has, holds, room]]));

describe('hydrogen and oxygen', () => {
  beforeEach(() => {
    writeFuelLevel(40, 300);
    look('ferry');
    build('station', { engine: 9 });
    noteIceFuel('Zoe', 700);
  });

  it('⛽ go over together, as far as there is room, and a game over there has them at once', async () => {
    expect([each(), beyond('ferry')]).toEqual([[700, 700], { hydrogen: [40, 300, 260], oxygen: [40, 300, 260] }]);
    expect(await send('fuel', 'ferry', 60)).toEqual(gone(60));
    // Nobody over there has to say it first.
    expect([each(), beyond('ferry')]).toEqual([[640, 640], { hydrogen: [100, 300, 200], oxygen: [100, 300, 200] }]);
    expect(await send('fuel', 'ferry')).toEqual(gone(200));
    expect(await send('fuel', 'ferry')).toEqual(gone(0));
    enter('ferry');
    expect([each(), readFuelLevel(300), tapped('out', 'oxygen')]).toEqual([[300, 300], 300, 260]);
    // What came in out of a hose may go on from there, and what REFUEL gives stays.
    look('station');
    enter('ferry');
    expect([await send('fuel', 'station'), each()]).toEqual([gone(200), [100, 100]]);
    enter('station');
    expect(each()).toEqual([640, 640]);
  });

  it('go one by one as well, and the last 100 of each stay', async () => {
    expect(await send('oxygen', 'ferry')).toEqual(gone(260));
    expect([each(), beyond('ferry')]).toEqual([[700, 440], { hydrogen: [40, 300, 260], oxygen: [300, 300, 0] }]);
    // (Of both together no more goes than of the one that there is less room for.)
    expect(await send('fuel', 'ferry')).toEqual(gone(0));
    build('big', { engine: 20 });
    look('big');
    enter('station');
    expect([await send('fuel', 'big'), await send('hydrogen', 'big'), each()]).toEqual([gone(340), gone(260), [100, 100]]);
    enter('big');
    expect([each(), readFuelLevel(2000)]).toEqual([[600, 340], 340]);
  });

  it('🚏 stay where they are while a ferry’s timetable flies on the tanks, on either side', async () => {
    const [here, there] = [vi.spyOn(shipRoute, 'routeRulesFlightNow').mockReturnValue(true), vi.spyOn(ferryDoc, 'routeRulesTanksIn').mockReturnValue(false)];
    expect(await send('fuel', 'ferry')).toEqual(gone(0));
    here.mockReturnValue(false);
    there.mockReturnValue(true);
    expect([await send('fuel', 'ferry'), tanksBeyond(far('ferry'), docOf('ferry'))]).toEqual([gone(0), { tanks: [], away: false, route: true, shares: false }]);
    there.mockReturnValue(false);
    expect(await send('fuel', 'ferry')).toEqual(gone(260));
    here.mockRestore();
    there.mockRestore();
  });

  it('go only out, for who may edit this module, and not before somebody over there has looked at the tanks', async () => {
    expect([await send('fuel', 'ferry', Infinity, false), await send('fuel', 'shuttle'), each()]).toEqual([gone(0), gone(0), [700, 700]]);
    expect(tanksBeyond(far('shuttle'), docOf('shuttle'))).toBeNull();
    look('shuttle');
    enter('station');
    expect(await send('fuel', 'shuttle', 5)).toEqual(gone(5));
    // Nor into the module itself, nor out of one that has no name, nor over a line that is down.
    look('station');
    expect([await send('fuel', 'station'), await send('fuel', far('ferry', { doc: () => null })), await send('fuel', far('ferry', { roomId: '' }))]).toEqual([gone(0), gone(0), gone(0)]);
    rooms.set('', rooms.get('station')!);
    enter('');
    expect(await send('fuel', 'ferry')).toEqual(gone(0));
  });

  it('stay where they are where the pack can’t be kept, or this room is not all there', async () => {
    game.full = true;
    expect([await send('fuel', 'ferry'), each(), beyond('ferry').oxygen]).toEqual(['unsaved', [700, 700], [40, 300, 260]]);
    game.full = false;
    game.arrived = false;
    expect([await send('fuel', 'ferry'), each()]).toEqual(['coming', [700, 700]]);
  });

  it('are gone from the tanks’ record at once, for a game that goes by that', async () => {
    await send('oxygen', 'ferry', 60);
    expect(docOf('station').getMap('ship').get('fuel')).toMatchObject({ level: 640, settled: { tapped: { went: { hydrogen: 0, oxygen: 60 } } } });
  });

  it('go in whole units, or the count of them would be none', async () => {
    expect([await send('fuel', 'ferry', 60.9), await send('oxygen', 'ferry', 0.9), each()]).toEqual([gone(60), gone(0), [640, 640]]);
  });

  it('leave the pack as it is where nothing goes', async () => {
    const book = (): string | undefined => stores.get(ann.key)!.get('ssf-ore-pack');
    await send('fuel', 'ferry');
    const was = book();
    expect([await send('fuel', cutOff('ferry')), book()]).toEqual([gone(0), was]);
  });
});

describe('water and CO₂', () => {
  it('💧 fills up the pools over there first, and then the tanks', async () => {
    for (const id of ['shuttle', 'ferry']) { waterTankFor(id); look(id); }
    writeFurnitureItem(piece('p', 'hot-tub'));
    tellTanks(true, false, 20_000, () => 0);
    enter('shuttle');
    noteMelted('Zoe', 60);
    expect(beyond('ferry')).toMatchObject({ water: [0, 80, 84] });
    expect([await send('water', 'ferry', 3), beyond('ferry').water]).toEqual([gone(3), [0, 80, 81]]);
    expect([await send('water', 'ferry', 11), beyond('ferry').water]).toEqual([gone(11), [10, 80, 70]]);
    expect([await send('water', 'ferry'), waterHere().left, ownWater().brought]).toEqual([gone(46), 0, 0]);
    enter('ferry');
    expect([waterHere().left, waterHere().lacks, ownWater().brought]).toEqual([56, 0, 60]);
    tellTanks(true, false, 40_000, () => 0);
    expect(beyond('ferry').water).toEqual([56, 80, 24]);
  });

  it('🌫️ goes out of the module’s own tanks, and the word on those over there has it as soon as a game is there', async () => {
    build('house', { co2: 20_000 });
    co2Is(4_300);
    look('house');
    build('garden', { co2: 48_000 });
    co2Is(30_700);
    expect([await send('carbondioxide', 'house', 10), readAtlas().garden.co2?.held, beyond('house').carbondioxide]).toEqual([gone(10), 20_700, [14, 19, 5]]);
    expect([await send('carbondioxide', 'house'), readAtlas().garden.co2?.held]).toEqual([gone(5), 15_700]);
    enter('house');
    settleCo2();
    expect(readAtlas().house.co2).toMatchObject({ held: 19_300, cans: 15_000 });
    // What somebody else poured in a moment ago goes on, too, as far as there was room for it.
    build('attic', { co2: 48_000 });
    look('attic');
    enter('house');
    noteParts('Zoe', { in: noOre(), out: { ...noOre(), carbondioxide: 3 } });
    expect(await send('carbondioxide', 'attic')).toEqual(gone(20));
  });

  it('need no hose between modules that are joined for good, which have both together', async () => {
    for (const id of ['shuttle', 'ferry']) { waterTankFor(id); look(id); }
    noteMelted('Zoe', 30);
    noteIceFuel('Zoe', 150);
    const joined = far('shuttle', { joined: true });
    expect([await send('water', joined), await send('fuel', joined), await send('water', 'shuttle', 7)]).toEqual([gone(0), gone(50), gone(7)]);
    expect(tanksBeyond(joined, docOf('shuttle'))!.tanks.map(({ kind }) => kind)).toEqual(['hydrogen', 'oxygen']);
  });
});

describe('🚢 a ship that this module still has at its door', () => {
  const FLIGHT = { status: 'in-flight', locationId: 'here', destinationId: 'there', departedAt: Date.now() - 1000, etaAt: Date.now() + 600_000 };
  let ferry: FarSide;
  const nothing = { tanks: [], away: true, route: false, shares: false };
  beforeEach(() => {
    waterTankFor('ferry');
    look('ferry');
    build('station', { engine: 9 });
    noteIceFuel('Zoe', 700);
    noteMelted('Zoe', 30);
    ferry = far('ferry');
    expect(tanksBeyond(ferry, docOf('ferry'))).toMatchObject({ tanks: [{ kind: 'hydrogen' }, { kind: 'oxygen' }, { kind: 'water' }], away: false });
  });
  const getsNothing = async (): Promise<void> => {
    expect(tanksBeyond(ferry, docOf('ferry'))).toEqual(nothing);
    expect([await send('fuel', ferry), await send('water', ferry), each(), waterHere().left]).toEqual([gone(0), gone(0), [700, 700], 30]);
  };

  it('gets nothing once it let go, or is docked somewhere else, as its own records have it', async () => {
    writeDoorRecordTo(docOf('ferry'), 'd:station', buildDoorTombstone(passTo('station')));
    await getsNothing();
    writeDoorRecordTo(docOf('ferry'), 'd:station', buildDoorPairing(passTo('harbor'), { transient: true }));
    await getsNothing();
    // Of what went out here before that it still hears.
    dockIn(docOf('ferry'), 'station');
    const cut = cutOff('ferry');
    await send('water', cut, 7);
    writeDoorRecordTo(docOf('ferry'), 'd:station', buildDoorTombstone(passTo('station')));
    expect([isOnItsWay(ferry), await bringOver(ferry), isOnItsWay(ferry), beyond('ferry').water]).toEqual([true, true, false, [7, 80, 73]]);
  });

  it('is taken at this module’s word where it has more doors than a look reads', async () => {
    const doors = docOf('ferry').getMap('doors');
    doors.delete('d:station');
    for (let i = 0; i < 63; i++) writeDoorRecordTo(docOf('ferry'), `d:old-${i}`, buildDoorTombstone(passTo('harbor')));
    await getsNothing();
    writeDoorRecordTo(docOf('ferry'), 'd:old-63', buildDoorTombstone(passTo('harbor')));
    dockIn(docOf('ferry'), 'station');
    expect([tanksBeyond(ferry, docOf('ferry'))?.away, await send('fuel', ferry, 5)]).toEqual([false, gone(5)]);
  });

  it('🔩 has not left where it is joined for good, whether it has the door down on its side or not', async () => {
    const joined = far('ferry', { joined: true });
    docOf('ferry').getMap('doors').clear();
    await getsNothing();
    expect([tanksBeyond(joined, docOf('ferry')), await send('fuel', joined, 40)]).toMatchObject([{ away: false, shares: false }, gone(40)]);
  });

  it('🚀 gets nothing while it is under way, unless both fly as one ship', async () => {
    docOf('ferry').getMap('ship').set('flight', FLIGHT);
    await getsNothing();
    docOf('ferry').getMap('ship').set('flight', { ...FLIGHT, etaAt: Date.now() - 1 });
    expect(await send('water', ferry, 5)).toEqual(gone(5));
    docOf('ferry').getMap('ship').set('flight', FLIGHT);
    const joined = far('ferry', { joined: true });
    expect([tanksBeyond(joined, docOf('ferry'))?.away, await send('fuel', joined, 40)]).toEqual([false, gone(40)]);
  });

  it('💧 tells whether it has its water together with others', () => {
    const shares = (one: FarSide): boolean | undefined => tanksBeyond(one, docOf('ferry'))?.shares;
    dockIn(docOf('ferry'), 'shuttle');
    expect(shares(ferry)).toBe(false);
    dockIn(docOf('ferry'), 'annex', true);
    expect(shares(ferry)).toBe(true);
    writeDoorRecordTo(docOf('ferry'), 'd:annex', buildDoorTombstone(passTo('annex')));
    expect([shares(ferry), shares(far('ferry', { joined: true }))]).toEqual([false, false]);
  });
});

describe('what was cut off on the way', () => {
  beforeEach(() => {
    look('ferry');
    build('station', { engine: 9 });
    noteIceFuel('Zoe', 700);
  });

  it('is gone here, and comes with the player’s next hose to there', async () => {
    const line = cutOff('ferry');
    expect([await send('fuel', line, 60), each(), beyond('ferry').hydrogen]).toEqual([gone(60, false), [640, 640], [0, 300, 300]]);
    const again = far('ferry');
    expect([isOnItsWay(line), isOnItsWay(again), isOnItsWay(far('ferry', { doc: () => null }))]).toEqual([false, true, true]);
    expect([await bringOver(again), isOnItsWay(again), beyond('ferry').hydrogen]).toEqual([true, false, [60, 300, 240]]);
    // Once is once.
    expect([await bringOver(again), beyond('ferry').hydrogen]).toEqual([true, [60, 300, 240]]);
    // Or with the next that they send.
    await send('hydrogen', cutOff('ferry'), 100);
    expect([await send('hydrogen', 'ferry', 1), beyond('ferry')]).toEqual([gone(1), { hydrogen: [161, 300, 139], oxygen: [60, 300, 240] }]);
  });

  it('…or when they go there, 💧 water too', async () => {
    for (const id of ['ferry', 'station']) { waterTankFor(id); look(id); }
    noteMelted('Zoe', 9);
    await send('fuel', cutOff('ferry'), 60);
    await send('water', cutOff('ferry'));
    enter('ferry');
    expect([each(), waterHere().left]).toEqual([[0, 0], 0]);
    settleCrates();
    expect([each(), waterHere().left]).toEqual([[60, 60], 9]);
    settleCrates();
    expect([each(), waterHere().left]).toEqual([[60, 60], 9]);
  });

  it('…as is what they took from there in a can', async () => {
    enter('ferry');
    noteIceFuel('Zoe', 200);
    tellTanks(true, false, 20_000, () => 0);
    const copy = new Y.Doc();
    Y.applyUpdate(copy, Y.encodeStateAsUpdate(docOf('ferry')));
    enter('ferry', copy);
    expect(await pourOver(can(), 'in', 'oxygen', 80, at())).toBe(80);
    enter('station');
    expect([isOnItsWay(far('ferry')), await bringOver(far('ferry')), isOnItsWay(far('ferry')), beyond('ferry').oxygen]).toEqual([true, true, false, [120, 300, 180]]);
  });

  it('is only the player’s own: nobody writes down what others sent', async () => {
    await send('fuel', cutOff('ferry'), 60);
    play(bo);
    expect(isOnItsWay(far('ferry'))).toBe(false);
    expect([await send('fuel', 'ferry', 7), beyond('ferry').hydrogen]).toEqual([gone(7), [7, 300, 293]]);
    play(ann);
    expect([await bringOver(far('ferry')), beyond('ferry').hydrogen]).toEqual([true, [67, 300, 233]]);
  });
});

it('of what two send at the same moment both sides have as much more as less', async () => {
  look('ferry');
  build('station', { engine: 9 });
  noteIceFuel('Zoe', 200);
  const [station, copy] = [docOf('station'), new Y.Doc()];
  Y.applyUpdate(copy, Y.encodeStateAsUpdate(station));
  expect(await send('fuel', 'ferry')).toEqual(gone(100));
  play(bo);
  enter('station', copy);
  expect(await send('fuel', cutOff('ferry'), 80)).toEqual(gone(80, false));
  Y.applyUpdate(station, Y.encodeStateAsUpdate(copy));
  enter('station');
  expect(each()).toEqual([20, 20]);
  await bringOver(far('ferry'));
  enter('ferry');
  expect(each()).toEqual([180, 180]);
});

it('goes on into a gas can over there, and out of one here', async () => {
  look('ferry');
  build('station', { engine: 9 });
  noteIceFuel('Zoe', 700);
  const id = can();
  await pourOver(id, 'in', 'hydrogen', 500, at());
  expect(await send('fuel', 'ferry')).toEqual(gone(100));
  await pourOver(id, 'out', 'hydrogen', 150, at());
  expect([await send('hydrogen', 'ferry'), each(), crateOf(id)!.ore.hydrogen]).toEqual([gone(150), [100, 600], 350]);
  enter('ferry');
  const there = can();
  expect([await pourOver(there, 'in', 'hydrogen', Infinity, at()), each()]).toEqual([150, [100, 100]]);
});

it('takes no more of each than there is room for, and of both what fits of the scarcer', () => {
  const [here, there] = [allTanks().map((one) => ({ ...one, out: one.kind === 'oxygen' ? 30 : 50 })), [{ kind: 'hydrogen', has: 0, holds: 90, room: 40 }, { kind: 'oxygen', has: 0, holds: 90, room: 90 }] as const];
  expect([sendable('fuel', here, there), sendable('hydrogen', here, there), sendable('oxygen', here, there), sendable('water', here, there)]).toEqual([30, 40, 30, 0]);
  expect(stores.has(ann.key)).toBe(true);
});
