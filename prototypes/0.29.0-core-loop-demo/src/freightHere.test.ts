// freightHere.ts tests: where a crate can be sent from a room, and what the players hear of one
// that was, whoever took it along, and whoever comes by again.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

const player = vi.hoisted(() => ({ me: { key: 'ann-key', name: 'Ann' } }));
vi.mock('./identity', () => ({ getPlayerId: () => player.me.name, getPlayerName: () => player.me.name }));
vi.mock('./keypair', () => ({ getIdentityPub: () => player.me.key }));
vi.mock('./armsTab', () => ({ hasArms: () => true }));
/** What the ship and the station say: its route, the ferries that call there, and who is docked;
 *  and which rooms are in which station. */
const said = vi.hoisted(() => ({ route: null as unknown, ferries: [] as unknown[], docks: [] as string[], rooms: {} as Record<string, string[]>, asked: 0 }));
vi.mock('./shipRoute', () => ({ readShipRoute: () => said.route }));
vi.mock('./departuresDoc', () => ({ readDepartureFerries: () => said.ferries }));
vi.mock('./routeKeeper', () => ({
  liveBerthDocks: () => said.docks.map((roomId) => ({ roomId })),
  sameStationReader: () => {
    said.asked++;
    return ({ stationId, berth }: { stationId: string; berth: { roomId: string } }, room: string) => berth.roomId === room || !!said.rooms[stationId]?.includes(room);
  },
}));

import { pickUp, setDown, type Around } from './armsHere';
import type { Place } from './crates';
import { bindCratesDoc, crateOf, crates, isOnItsWay, toldFreight, whoFreighted } from './cratesDoc';
import { letOpen, moveCargo, newCrate, sendTo } from './cratesHere';
import { setRoomStateArrivedCheck } from './croupier';
import { dockReader, isAt, stopsHere, takenAlong, tendFreight } from './freightHere';
import { bindFurnitureDoc, writeFurnitureItem } from './furnitureDoc';
import { bindModuleBuildDoc } from './moduleBuildDoc';
import { bindMovesDoc, doMoves } from './movesDoc';
import { noOre } from './ore';
import { movesMade } from './orePack';

const [ann, bo, cy] = [{ key: 'ann-key', name: 'Ann' }, { key: 'bo-key', name: 'Bo' }, { key: 'cy-key', name: 'Cy' }];
const stores = new Map<string, Map<string, string>>();
let rooms: Record<string, Y.Doc> = {};

function play(who: typeof ann): void {
  player.me = who;
  if (!stores.has(who.key)) stores.set(who.key, new Map([['ssf-ore-pack', JSON.stringify({ iron: 40, id: who.name })]]));
}
/** Into the room that is called this. */
function enter(id: string): void {
  const doc = (rooms[id] ??= new Y.Doc());
  bindFurnitureDoc(doc);
  bindModuleBuildDoc(doc, id);
  bindCratesDoc(doc);
  bindMovesDoc(doc);
  writeFurnitureItem({ id: 'sofa', kind: 'sofa-back', pos: { x: 4, z: 4 }, rot: 0, movable: true });
}
const stop = (stationId: string, name: string, roomId = `${stationId}-dock`) => ({ stationId, name, berth: { roomId } });
const place = (station: string, name: string, room = `${station}-dock`): Place => ({ station, room, name });
const moon = place('moon', 'Moon base');
const rider: Around = { editsRoom: () => false, inUse: () => false, kept: () => null, barred: () => false, left: () => Infinity, isAt };

/** Ann's, with this much in it, sent to the Moon. (Each is a little younger than the one before.) */
let made = 0;
async function sentCrate(units = 10, at = 9): Promise<string> {
  const put = newCrate(() => ({ x: 1, z: 1 }), ++made);
  if (typeof put === 'string') throw new Error(put);
  if (units > 0) await moveCargo(put.id, 'in', 'iron', units, { left: () => Infinity, editsRoom: () => false, back: noOre() });
  sendTo(put.id, moon, at);
  return put.id;
}
/** This player takes it along from here to there. What it is called then. */
async function bring(id: string, to: string): Promise<string> {
  const got = await pickUp(id, rider);
  if (typeof got === 'string') throw new Error(got);
  enter(to);
  const put = await setDown(() => ({ x: 2, z: 2 }), rider);
  if (typeof put === 'string') throw new Error(put);
  return put.id;
}
const hears = () => tendFreight();
/** What this room has down of that crate: who took it along, who brought it there, and what its owner
 *  heard of last. */
const notes = (id: string) => {
  const crate = crateOf(id)!;
  return [whoFreighted('took', crate), whoFreighted('there', crate), toldFreight(crate)];
};

beforeEach(() => {
  stores.clear();
  rooms = {};
  Object.assign(said, { route: null, ferries: [], docks: [], rooms: {}, asked: 0 });
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => stores.get(player.me.key)!.get(k) ?? null,
    setItem: (k: string, v: string) => { stores.get(player.me.key)!.set(k, v); },
  });
  vi.stubGlobal('navigator', {});
  setRoomStateArrivedCheck(() => true);
  play(ann);
  enter('home');
  tendFreight(() => () => false);
});

describe('the stops to pick from', () => {
  let now = 10_000;
  const names = (): string[] => stopsHere(now += 5_000).map(({ name }) => name);

  it('are those of the ship, or of the ferries that call here, each once, and never this station', () => {
    expect(names()).toEqual([]);
    said.route = { stops: [stop('moon', 'Moon base'), stop('mars', 'Mars'), stop('moon', 'Moon base again', 'moon-other')] };
    expect(names()).toEqual(['Moon base', 'Mars']);
    said.route = null;
    said.ferries = [{ route: { stops: [stop('port', 'Port', 'home'), stop('moon', 'Moon base')] } }, { route: { stops: [stop('mars', 'Mars'), stop('luna', 'The same dock', 'moon-dock')] } }];
    expect(names()).toEqual(['Moon base', 'Mars']);
    expect(stopsHere(now)[0]).toEqual(moon);
    // This room is in one of them, though it isn't where ferries dock.
    said.rooms = { mars: ['home', 'mars-dock'] };
    expect(names()).toEqual(['Moon base']);
  });

  it('are a dozen at most, looked at once a second, and in the next room at once', () => {
    said.route = { stops: Array.from({ length: 20 }, (_, i) => stop(`s${i}`, `Stop ${i}`)) };
    expect(names()).toHaveLength(12);
    const asked = said.asked;
    said.route = null;
    expect([stopsHere(now + 999).length, said.asked]).toEqual([12, asked]);
    enter('ship');
    expect(stopsHere(now + 999)).toEqual([]);
    said.route = { stops: [stop('moon', 'Moon base')] };
    expect([stopsHere(now + 1_998).length, stopsHere(now + 1_999).length]).toEqual([0, 1]);
  });
});

it('is in that station in any of its rooms, and docked there at any of them', () => {
  said.rooms = { moon: ['moon-dock', 'moon-store'] };
  expect([isAt(moon), dockReader()(moon)]).toEqual([false, false]);
  said.docks = ['mars-dock'];
  expect(dockReader()(moon)).toBe(false);
  said.docks = ['mars-dock', 'moon-store'];
  expect([isAt(moon), dockReader()(moon)]).toEqual([false, true]);
  enter('moon-store');
  expect([isAt(moon), isAt(place('mars', 'Mars'))]).toEqual([true, false]);
});

it('looks up which rooms that station has once a second, and at once for another, or in another room', () => {
  let now = 50_000;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  const [mars, asked] = [place('mars', 'Mars'), said.asked];
  const looks = (one: Place): [boolean, number] => [isAt(one), said.asked - asked];
  expect([looks(moon), looks({ ...moon, name: 'The Moon' })]).toEqual([[false, 1], [false, 1]]);
  said.rooms = { moon: ['home'] };
  now += 999;
  expect(looks(moon)).toEqual([false, 1]);
  now += 1;
  expect([looks(moon), looks(mars), looks(moon), looks(moon)]).toEqual([[true, 2], [false, 3], [true, 4], [true, 4]]);
  enter('elsewhere');
  expect(looks(moon)).toEqual([false, 5]);
  expect([looks({ ...moon, station: 'mars' }), looks({ ...mars, room: moon.room }), looks(mars)]).toEqual([[false, 6], [false, 6], [false, 7]]);
  vi.mocked(performance.now).mockRestore();
});

describe('whose crate it is', () => {
  it('hears once who took it along, and once that it is there, from whoever brought it', async () => {
    const id = await sentCrate();
    expect([hears(), takenAlong()]).toEqual([[], []]);
    play(cy);
    await bring(id, 'moon-dock');
    expect(crates().map(({ label }) => label.came)).toEqual([cy]);
    play(ann);
    enter('home');
    const [place, who] = [{ ...moon, at: 9 }, cy];
    expect([hears(), hears()]).toEqual([[{ kind: 'took', place, who }], []]);
    enter('home');
    expect([hears(), takenAlong()]).toEqual([[], [{ place, who }]]);
    // Cy is back for the next one.
    play(cy);
    enter('home');
    expect([hears(), takenAlong()]).toEqual([[], []]);
    expect([notes(id), isOnItsWay(crateOf(id)!)]).toEqual([[cy, cy, { last: 'took', who: cy.key }], true]);
    // (That is written down once, however often they look.)
    let wrote = 0;
    rooms.home.on('update', () => wrote++);
    hears();
    expect(wrote).toBe(0);
    play(ann);
    enter('home');
    expect([hears(), hears(), takenAlong()]).toEqual([[{ kind: 'there', place, who }], [], []]);
    expect([notes(id), isOnItsWay(crateOf(id)!)]).toEqual([[cy, cy, { last: 'there', who: cy.key }], false]);
  });

  it('hears only that it is there where that came first', async () => {
    const id = await sentCrate();
    play(cy);
    await bring(id, 'moon-dock');
    enter('home');
    hears();
    play(ann);
    enter('home');
    expect([hears().map(({ kind }) => kind), hears()]).toEqual([['there'], []]);
  });

  it('hears it from a friend who was at the crate there, too, and who brought it', async () => {
    const id = await sentCrate();
    letOpen(id, bo);
    play(cy);
    const there = await bring(id, 'moon-dock');
    play(bo);
    enter('moon-dock');
    await moveCargo(there, 'out', 'iron', 1, { left: () => Infinity, editsRoom: () => false, back: noOre() });
    enter('home');
    hears();
    play(ann);
    enter('home');
    expect(hears()).toEqual([{ kind: 'there', place: { ...moon, at: 9 }, who: cy }]);
  });

  it.each([['and who brought it was here again', true], ['and nobody was here again', false]])('hears nothing any more if they have been at it there themselves, %s', async (_, again) => {
    const id = await sentCrate();
    play(cy);
    const there = await bring(id, 'moon-dock');
    enter('home');
    if (again) hears();
    play(ann);
    enter('moon-dock');
    await moveCargo(there, 'out', 'iron', 1, { left: () => Infinity, editsRoom: () => false, back: noOre() });
    enter('home');
    expect([hears(), takenAlong(), isOnItsWay(crateOf(id)!)]).toEqual([[], [], false]);
  });

  it('hears nothing of one that was set down on the way, or here again, or that nobody took', async () => {
    const id = await sentCrate();
    play(cy);
    const half = await bring(id, 'ferry');
    enter('home');
    hears();
    expect(notes(id)).toEqual([cy, null, null]);
    // It goes on from there with Bo, who never was here.
    play(bo);
    enter('ferry');
    await bring(half, 'moon-dock');
    enter('ferry');
    hears();
    expect(notes(half)).toEqual([bo, bo, null]);
    // Another is taken up, and set down where it was.
    play(ann);
    enter('home');
    hears();
    const other = await sentCrate(0, 12);
    play(cy);
    enter('home');
    await bring(other, 'home');
    play(ann);
    enter('home');
    expect([hears(), takenAlong().length]).toEqual([[], 1]);
  });

  it('hears nothing of an earlier way of the same crate', async () => {
    const id = await sentCrate();
    letOpen(id, bo);
    play(cy);
    const there = await bring(id, 'moon-dock');
    // Bo has it back home, and Ann sends it there once more.
    play(bo);
    enter('moon-dock');
    const back = await bring(there, 'home');
    play(ann);
    enter('home');
    hears();
    expect(crateOf(back)?.label.to).toBeUndefined();
    sendTo(back, moon, 20);
    play(cy);
    enter('home');
    await bring(back, 'ferry');
    enter('home');
    hears();
    expect(notes(back)).toEqual([cy, null, null]);
  });

  it('hears of whoever took it the last time, and nothing twice, though two tabs of theirs say so, and the owner has two games', async () => {
    const id = await sentCrate();
    const before = Y.encodeStateAsUpdate(rooms.home);
    play(cy);
    await pickUp(id, rider);
    const moves = movesMade();
    play(ann);
    expect([hears().map(({ kind }) => kind), hears()]).toEqual([['took'], []]);
    // Another tab of Cy's, that had lost touch, says so once more.
    const home = rooms.home;
    enter('tab');
    Y.applyUpdate(rooms.tab, before);
    play(cy);
    doMoves(moves.pack, moves.moves, () => {});
    expect(notes(id)).toEqual([cy, null, null]);
    for (const [to, from] of [[home, rooms.tab], [rooms.tab, home]]) Y.applyUpdate(to, Y.encodeStateAsUpdate(from));
    for (const room of ['home', 'tab']) {
      play(ann);
      enter(room);
      expect([hears(), notes(id)]).toEqual([[], [cy, null, { last: 'took', who: cy.key }]]);
    }
    // Cy sets it down again, and Bo takes it.
    play(cy);
    enter('home');
    await setDown(() => ({ x: 1, z: 1 }), rider);
    play(ann);
    expect([hears(), takenAlong()]).toEqual([[], []]);
    play(bo);
    await pickUp(id, rider);
    play(ann);
    expect([hears(), hears()]).toEqual([[{ kind: 'took', place: { ...moon, at: 9 }, who: bo }], []]);
    // …and then its owner: nobody else has it now.
    play(bo);
    await setDown(() => ({ x: 1, z: 1 }), rider);
    play(ann);
    await pickUp(id, rider);
    expect([hears(), takenAlong(), whoFreighted('took', crateOf(id)!)]).toEqual([[], [], null]);
  });
});

it('tells whoever is aboard which crates are for the stop, as the ship docks there, each time', async () => {
  enter('ferry');
  const [id, other] = [await sentCrate(), await sentCrate(5, 10)];
  sendTo(other, place('mars', 'Mars'), 11);
  const here = () => hears().map((one) => one.kind === 'here' && [one.place.name, one.crates.map((crate) => crate.id)]);
  play(cy);
  enter('ferry');
  expect(here()).toEqual([]);
  // (Where nothing is sent anywhere, nobody has to ask what is docked.)
  enter('elsewhere');
  const asked = said.asked;
  expect([here(), said.asked]).toEqual([[], asked]);
  enter('ferry');
  said.docks = ['moon-dock'];
  expect([here(), here()]).toEqual([[['Moon base', [id]]], []]);
  // One more is put down for it, while the ship is there.
  play(ann);
  const more = await sentCrate(0, 12);
  expect([here(), here()]).toEqual([[['Moon base', [more]]], []]);
  said.docks = [];
  expect(here()).toEqual([]);
  said.docks = ['mars-dock'];
  expect(here()).toEqual([['Mars', [other]]]);
  said.docks = ['moon-dock'];
  expect(here()).toEqual([['Moon base', [id, more]]]);
  // Whoever comes aboard hears of them, too; and nobody of what was taken out.
  enter('home');
  expect(here()).toEqual([]);
  play(cy);
  enter('ferry');
  await bring(id, 'moon-dock');
  enter('ferry');
  expect(here()).toEqual([['Moon base', [more]]]);
});

it('says and writes nothing on a copy of the room from before', async () => {
  const id = await sentCrate();
  play(cy);
  await bring(id, 'moon-dock');
  play(ann);
  enter('home');
  setRoomStateArrivedCheck(() => false);
  said.docks = ['moon-dock'];
  expect([hears(), notes(id)]).toEqual([[], [cy, null, null]]);
});
