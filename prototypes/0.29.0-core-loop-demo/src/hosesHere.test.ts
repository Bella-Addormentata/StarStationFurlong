/** 🪢 A hose out of a crate goes on between two modules, is opened and shut, and comes off into a crate again (hosesHere.ts): there is one of it, once. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

const player = vi.hoisted(() => ({ me: { key: 'ann-key', name: 'Ann' }}));
vi.mock('./identity', () => ({ getPlayerId: () => player.me.name, getPlayerName: () => player.me.name }));
vi.mock('./keypair', () => ({ getIdentityPub: () => player.me.key, hasStoredIdentity: () => true }));
vi.mock('./armsTab', () => ({ hasArms: () => true }));

import type { SomeCargo } from './cargo';
import type { Named } from './crates';
import { crateOf, crates, noteCrateCount, writeCrate } from './cratesDoc';
import { buildDoorPairing, writeDoorRecordTo } from './doorsDoc';
import { settleCrates } from './cratesHere';
import { ann, beside, bo, build, docOf, enter, game, passTo, play, playTanks, rooms } from './gasCanTestKit';
import { FORGET_MS, bareDoor, isOff, type Hose, type HoseEnd } from './hoseLine';
import { hoseNewsIn, hoseRecordsIn, hosesOn, noteHoses } from './hosesDoc';
import { agreeOn, fitHose, hosesToTake, mayEdit, setHose, settleHoses, takeHoseOff, type HoseRoom } from './hosesHere';
import { hoseModules, isJoined, isOnBoth, keepsTo, spotsAt } from './hoseSpots';
import { noOre } from './ore';
import { harvestIntoAtlas } from './stationAtlas';

playTanks(player);

const T = 1_766_000_000_000;
const [A, B]: HoseEnd[] = [{ room: 'shuttle', port: 1 }, { room: 'ferry', port: 2 }];
/** Over a line to it, whose node has it at once; or never, where that is cut off. */
const to = (room: string, isUp = true): HoseRoom => ({ room, doc: docOf(room), tell: (change) => { if (isUp) change(docOf(room)); } });
const both = (): [HoseRoom, HoseRoom] => [to('shuttle'), to('ferry')];
const owns = (room: string, who: Named | null): void => {
  docOf(room).getMap('players').set(who?.name ?? 'x', { keyB64: who?.key });
  docOf(room).getMap('roomInfo').set('owner', who?.name ?? 'x');
};
function crateWith(id: string, cargo: SomeCargo, by = ann): void {
  writeCrate(id, { by, at: 1, opens: [] }, { id, kind: 'cargo-crate', pos: { x: 1, z: 2 }, rot: 0, movable: true });
  noteCrateCount(id, 'stock', { in: { ...noOre(), ...cargo }, out: noOre() });
}
const hosesIn = (id: string): number => crateOf(id)?.ore.hose ?? 0;
const on = (room: string): Array<Omit<Hose, 'by' | 'id' | 'at'>> => hosesOn(room, docOf(room)).map(({ ends, carries, to: way }) => ({ ends, carries, to: way }));
const fit = async (ends: [HoseEnd, HoseEnd] = [A, B], at = both(), now = T): Promise<Hose> => {
  const is = await fitHose(hosesToTake()[0], ends, at, now);
  if (typeof is === 'string') throw new Error(is);
  return is;
};

beforeEach(() => {
  build('lock');
  for (const room of ['shuttle', 'ferry']) owns(room, ann);
  crateWith('crate-a', { hose: 2, beam: 3 });
});

describe('fitting one', () => {
  it('takes it out of the crate in the airlock, and both modules have it', async () => {
    expect(hosesToTake()).toEqual(['crate-a', 'crate-a']);
    const hose = await fit();
    expect([hosesIn('crate-a'), crateOf('crate-a')!.ore.beam, hose.by]).toEqual([1, 3, ann]);
    const is = { ends: [A, B], carries: 'all', to: null };
    expect([on('shuttle'), on('ferry'), on('lock')]).toEqual([[is], [is], []]);
  });
  it('goes on a free port, for who may edit one of the two', async () => {
    await fit();
    expect(await fitHose('crate-a', [{ room: 'shuttle', port: 0 }, B], both(), T)).toBe('taken');
    owns('shuttle', bo);
    expect(typeof await fitHose('crate-a', [{ room: 'shuttle', port: 0 }, { ...B, port: 0 }], both(), T)).toBe('object');
    crateWith('crate-b', { hose: 1 });
    owns('ferry', bo);
    expect(await fitHose('crate-b', [{ room: 'shuttle', port: 2 }, { ...B, port: 1 }], both(), T)).toBe('not yours');
    expect([hosesIn('crate-a'), hosesIn('crate-b')]).toEqual([0, 1]);
  });
  it('comes to nothing without a hose, or where the pack can’t be kept', async () => {
    expect(await fitHose('crate-x', [A, B], both(), T)).toBe('none');
    game.full = true;
    expect([await fitHose('crate-a', [A, B], both(), T), hosesIn('crate-a'), on('ferry')]).toEqual(['unsaved', 2, []]);
    game.full = false;
    game.arrived = false;
    expect(await fitHose('crate-a', [A, B], both(), T)).toBe('coming');
  });
  it('is heard of later where a module was out of reach, as somebody has it on the line, or comes in', async () => {
    await fit([A, B], [to('shuttle', false), to('ferry')]);
    expect([on('shuttle'), on('ferry').length]).toEqual([[], 1]);
    settleHoses('shuttle', docOf('shuttle'));
    expect(on('shuttle')).toEqual(on('ferry'));
    // …also from the other one, by a player who had no hand in it.
    const other = new Y.Doc();
    play(bo);
    agreeOn({ room: 'shuttle', doc: other }, to('ferry'));
    expect(hosesOn('shuttle', other)).toHaveLength(1);
  });
  it('and so is that there is none yet along the tube between the two, but of no others', () => {
    noteHoses(docOf('ferry'), [bareDoor('ferry', 'shuttle', T), bareDoor('ferry', 'lock', T)], T);
    agreeOn(to('ferry'), to('shuttle'));
    expect(hoseRecordsIn(docOf('shuttle'))).toEqual([bareDoor('shuttle', 'ferry', T)]);
  });
  it('of which the station hears however many went to others before', () => {
    noteHoses(docOf('ferry'), [bareDoor('ferry', 'shuttle', T), ...Array.from({ length: 60 }, (_, i) => bareDoor('ferry', `was-${i}`, T + 1 + i))], T);
    writeDoorRecordTo(docOf('ferry'), 'north', buildDoorPairing(passTo('shuttle'), { farDoor: 'south' }));
    const news = hoseNewsIn(docOf('ferry'), 'ferry');
    expect([news[0], news.length < 60]).toEqual([bareDoor('shuttle', 'ferry', T), true]);
    // …more than are ever read, and that one the last of them.
    const full = new Y.Doc();
    for (let i = 0; i < 400; i++) full.getMap('hoses').set(bareDoor('ferry', `was-${i}`, 1).id, bareDoor('ferry', `was-${i}`, 1));
    full.getMap('hoses').set(bareDoor('ferry', 'shuttle', T).id, bareDoor('ferry', 'shuttle', T));
    writeDoorRecordTo(full, 'north', buildDoorPairing(passTo('shuttle'), { farDoor: 'south' }));
    expect(hoseNewsIn(full, 'ferry')[0]).toEqual(bareDoor('shuttle', 'ferry', T));
  });
  it('counts what came out of the crate also where this game was cut off right after it was written down', async () => {
    const copy = new Y.Doc();
    Y.applyUpdate(copy, Y.encodeStateAsUpdate(docOf('lock')));
    enter('lock', copy);
    await fit([A, B], [to('shuttle', false), to('ferry', false)]);
    enter('lock');
    expect(hosesIn('crate-a')).toBe(2);
    settleCrates();
    expect(hosesIn('crate-a')).toBe(1);
  });
});

describe('its valves', () => {
  it('are opened by who may edit the module that it flows out of, and shut by either', async () => {
    const hose = await fit();
    expect([await setHose(hose, { to: 1 }, both(), T + 1), on('ferry')[0].to, on('shuttle')[0].to]).toEqual([null, 1, 1]);
    play(bo);
    owns('ferry', bo);
    expect(await setHose(hose, { to: null }, both(), T + 2)).toBeNull();
    // Into theirs they can't let anything: that is the shuttle's owner's to give. Out of theirs they can.
    expect([await setHose(hose, { to: 1 }, both(), T + 3), await setHose(hose, { to: 0 }, both(), T + 4), on('shuttle')[0].to]).toEqual(['not yours', null, 0]);
    play(ann);
    expect([await setHose(hose, { to: null }, both(), T + 5), on('ferry')[0].to]).toEqual([null, null]);
    owns('shuttle', bo);
    owns('ferry', bo);
    // (Whoever fitted it can always shut it.)
    expect([await setHose(hose, { to: 0 }, both(), T + 6), await setHose(hose, { to: null }, both(), T + 7)]).toEqual(['not yours', null]);
  });
  it('are shut while it is set what goes through', async () => {
    const hose = await fit();
    expect([await setHose(hose, { carries: 'water' }, both(), T + 1), on('ferry')[0].carries]).toEqual([null, 'water']);
    await setHose(hose, { to: 1 }, both(), T + 2);
    expect(await setHose(hose, { carries: 'fuel' }, both(), T + 3)).toBe('open');
  });
  it('open between modules that are joined for good as well, but not where another hose brings the fuel back', async () => {
    harvestIntoAtlas({ roomId: 'shuttle', name: 'shuttle', doors: [{ doorId: 'east', targetSeed: buildDoorPairing(passTo('ferry')).connectedRoomAddress }] });
    expect(isJoined('shuttle', 'ferry')).toBe(true);
    const hose = await fit();
    await setHose(hose, { carries: 'water' }, both(), T + 1);
    const second = await fit([{ room: 'ferry', port: 0 }, { room: 'shuttle', port: 0 }], [to('ferry'), to('shuttle')], T + 2);
    // (Water they have together then, whichever way the valves are.)
    expect([await setHose(hose, { to: 1 }, both(), T + 2), await setHose(second, { to: 1 }, both(), T + 2)]).toEqual([null, null]);
    for (const one of [hose, second]) {
      await setHose(one, { to: null }, both(), T + 3);
      await setHose(one, { carries: 'fuel' }, both(), T + 4);
    }
    expect([await setHose(hose, { to: 1 }, both(), T + 5), await setHose(second, { to: 1 }, both(), T + 6), await setHose(second, { to: 0 }, both(), T + 7)]).toEqual([null, 'back', null]);
  });
  it('are where they were turned last, also by a clock that is behind', async () => {
    const hose = await fit([A, B], both(), T + 60_000);
    expect([await setHose(hose, { to: 1 }, both(), T), on('ferry')[0].to]).toEqual([null, 1]);
  });
});

describe('taking it off', () => {
  it('puts it back into a crate in the airlock, wherever it came from', async () => {
    const hose = await fit();
    expect(await takeHoseOff(hose, both(), beside, T + 1)).toEqual({ crate: 'crate-a' });
    expect([hosesIn('crate-a'), on('shuttle'), on('ferry')]).toEqual([2, [], []]);
    // It is off for good, whatever a copy says that is older.
    noteHoses(docOf('ferry'), [hose]);
    expect([on('ferry'), await takeHoseOff(hose, both(), beside, T + 2), await setHose(hose, { to: 1 }, both(), T + 2)]).toEqual([[], 'gone', 'gone']);
    // And its port is free again.
    expect((await fit([A, B], both(), T + 3)).id).not.toBe(hose.id);
  });
  it('takes a new crate where there is none of theirs with room, if there is a place for that', async () => {
    const hose = await fit();
    build('hatch');
    crateWith('crate-b', { beam: 50 });
    crateWith('crate-c', { hose: 1 }, bo);
    expect(await takeHoseOff(hose, both(), () => null, T + 1)).toBe('no floor');
    expect(on('ferry')).toHaveLength(1);
    const off = await takeHoseOff(hose, both(), beside, T + 2);
    const { crate } = off as { crate: string };
    expect([hosesIn(crate), crateOf(crate)!.stands, crateOf(crate)!.label.by, crates()].slice(0, 3)).toEqual([1, true, ann]);
  });
  it('is for who may edit one of the two, or fitted it', async () => {
    const hose = await fit();
    owns('shuttle', null);
    owns('ferry', null);
    play(bo);
    expect([both().map(mayEdit), await takeHoseOff(hose, both(), beside, T + 1)]).toEqual([[false, false], 'not yours']);
    play(ann);
    expect(await takeHoseOff(hose, both(), beside, T + 2)).toEqual({ crate: 'crate-a' });
  });
  it('is for who may edit the module that they are in, too, if it is on that', async () => {
    const [here, there] = [{ room: 'lock', port: 3 }, B];
    const own = (edits: boolean): [HoseRoom, HoseRoom] => [{ room: 'lock', doc: docOf('lock'), edits: () => edits }, to('ferry')];
    owns('ferry', bo);
    const hose = await fit([here, there], own(true));
    expect([on('lock').length, await setHose(hose, { to: 1 }, own(false), T + 1), await setHose(hose, { to: 1 }, own(true), T + 2)]).toEqual([1, 'not yours', null]);
  });
  it('is forgotten after a while', async () => {
    const hose = await fit();
    await takeHoseOff(hose, both(), beside, T + 1);
    expect(hoseRecordsIn(docOf('ferry')).map(isOff)).toEqual([true]);
    noteHoses(docOf('ferry'), [{ id: 'hose-2', at: 5, off: true }, { ...hose, id: 'hose-3' }], T + FORGET_MS + 9);
    expect(hoseRecordsIn(docOf('ferry')).map(({ id }) => id)).toEqual(['hose-3']);
  });
});

describe('where it hangs', () => {
  it('is on both modules while they are near enough to each other, and on the first of them otherwise', () => {
    const door = (target: string, far: string) => [{ doorId: 'east', targetSeed: buildDoorPairing(passTo(target)).connectedRoomAddress, farDoor: far }];
    harvestIntoAtlas({ roomId: 'ferry', name: 'ferry', dims: { cols: 2, rows: 2 }, doors: [] });
    harvestIntoAtlas({ roomId: 'shuttle', name: 'shuttle', dims: { cols: 2, rows: 2 }, doors: door('ferry', 'west') });
    enter('shuttle');
    harvestIntoAtlas({ roomId: 'shuttle', name: 'shuttle', dims: { cols: 2, rows: 2 }, doors: door('ferry', 'west') });
    const spot = spotsAt(hoseModules('shuttle'));
    expect(hoseModules('shuttle').map(({ room, ports }) => [room, ports.length])).toEqual([['shuttle', 4], ['ferry', 4]]);
    expect([isOnBoth({ ends: [A, B] }, spot), isOnBoth({ ends: [A, { room: 'gone', port: 0 }] }, spot), keepsTo({ ends: [A, B] })]).toEqual([true, false, 0]);
    expect(rooms.size).toBe(3);
  });
});
