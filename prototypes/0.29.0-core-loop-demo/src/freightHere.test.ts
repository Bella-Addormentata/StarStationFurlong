// freightHere.ts tests: where a crate can be sent from a room, and what the players hear of one
// that was, whoever took it along, and whoever comes by again.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

const player = vi.hoisted(() => ({ me: { key: 'ann-key', name: 'Ann' } }));
vi.mock('./identity', () => ({ getPlayerId: () => player.me.name, getPlayerName: () => player.me.name }));
vi.mock('./keypair', () => ({ getIdentityPub: () => player.me.key, hasStoredIdentity: () => true }));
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
import { bindCratesDoc, crateOf, crates, isOnItsWay, noteFreighted, toldFreight, whoFreighted } from './cratesDoc';
import { leftForMe, letOpen, moveCargo, newCrate, sendTo, takeAway } from './cratesHere';
import { setRoomStateArrivedCheck } from './croupier';
import { dockReader, isAt, stopsHere, takenAlong, tendFreight } from './freightHere';
import { bindFurnitureDoc, deleteFurnitureItem, writeFurnitureItem } from './furnitureDoc';
import { goesTo } from './freight';
import { bindModuleBuildDoc } from './moduleBuildDoc';
import { bindMovesDoc, doMoves } from './movesDoc';
import { noOre, oreTotal } from './ore';
import { movesMade, noteOver, waysOver } from './orePack';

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
    const port = stop('port', 'Port', 'home');
    const ferry = (...stops: unknown[]) => ({ route: { startedAt: 1, stops } });
    said.ferries = [ferry(port, stop('moon', 'Moon base')), ferry(stop('mars', 'Mars'), port, stop('luna', 'The same dock', 'moon-dock'))];
    expect(names()).toEqual(['Moon base', 'Mars']);
    expect(stopsHere(now)[0]).toEqual(moon);
    // This room is in one of them, though it isn't where ferries dock.
    said.rooms = { mars: ['home', 'mars-dock'] };
    expect(names()).toEqual(['Moon base']);
  });

  it('are not those of a ferry whose route has ended, or that calls here no longer', () => {
    const [port, mars, pluto] = [stop('port', 'Port', 'home'), stop('mars', 'Mars'), stop('pluto', 'Pluto')];
    said.ferries = [{ route: { stops: [port, mars] } }, { route: { startedAt: 1, stops: [mars, pluto] } }, { route: { startedAt: 1, stops: [pluto, port] } }];
    expect(names()).toEqual(['Pluto']);
    // (The ship that this is has them before it leaves, too.)
    said.route = { stops: [mars] };
    expect(names()).toEqual(['Mars', 'Pluto']);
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

it('has arrived where that turns out to be the station in the very moment that it is set down', async () => {
  const id = await sentCrate();
  play(cy);
  await pickUp(id, rider);
  enter('moon-store');
  expect(isAt(moon)).toBe(false);
  said.rooms = { moon: ['moon-store'] };
  expect(isAt(moon)).toBe(false);
  // (Whatever `find` asks goes by that, too.)
  const seen: boolean[] = [];
  expect(await setDown(() => { seen.push(isAt(moon)); return { x: 2, z: 2 }; }, rider)).toMatchObject({ came: true });
  expect(seen).toEqual([true]);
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
    expect([hears(), hears()]).toEqual([[{ kind: 'took', id, place, who }], []]);
    enter('home');
    expect([hears(), takenAlong()]).toEqual([[], [{ id, place, who }]]);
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
    // Bo comes by where it is now, who can't open it, and Ann, who can.
    const kept: number[] = [];
    for (const who of [bo, ann]) {
      play(who);
      enter('moon-dock');
      const set = vi.spyOn(localStorage, 'setItem');
      for (let i = 0; i < 3; i++) hears();
      kept.push(set.mock.calls.length, waysOver().size);
      set.mockRestore();
    }
    expect(kept).toEqual([0, 0, 1, 1]);
    stores.delete(ann.key);
    play(ann);
    enter('home');
    expect([hears(), hears(), takenAlong()]).toEqual([[{ kind: 'there', id, place, who }], [], []]);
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
    expect(hears()).toEqual([{ kind: 'there', id, place: { ...moon, at: 9 }, who: cy }]);
  });

  const out = (id: string): Promise<unknown> => moveCargo(id, 'out', 'iron', 1, { left: () => Infinity, editsRoom: () => false, back: noOre() });
  /** What its owner did where it had arrived. */
  const been: Array<[string, (id: string) => unknown]> = [
    ['took something out of it', out], ['saw it', () => hears()],
    ['took it with them', async (id) => { hears(); await bring(id, 'home'); }], ['moved it about', async (id) => { hears(); await bring(id, 'moon-dock'); }],
    ['sent it on', (id) => { hears(); sendTo(id, place('mars', 'Mars'), 30); }],
  ];
  it.each(been.flatMap(([what, did]) => [true, false].map((again) => [what, again ? 'and who brought it was here again' : 'and nobody was here again', did, again] as const)))(
    'hears nothing any more once they %s there, %s', async (_what, _again, did, again) => {
      const id = await sentCrate();
      play(cy);
      const there = await bring(id, 'moon-dock');
      enter('home');
      if (again) hears();
      play(ann);
      enter('moon-dock');
      await did(there);
      enter('home');
      expect([hears(), takenAlong(), isOnItsWay(crateOf(id)!)]).toEqual([[], [], false]);
    });

  it('hears of it from who brought it, though they can open it, and have moved it about since', async () => {
    const id = await sentCrate();
    letOpen(id, 'all');
    play(cy);
    const there = await bring(id, 'moon-dock');
    await bring(there, 'moon-dock');
    expect(crateOf(there)?.label.to).toBeUndefined();
    enter('home');
    hears();
    play(ann);
    enter('home');
    expect(hears()).toEqual([{ kind: 'there', id, place: { ...moon, at: 9 }, who: cy }]);
  });

  it('hears nothing if they went the last part of the way themselves, at whichever computer, and whoever says so', async () => {
    const id = await sentCrate(0);
    letOpen(id, bo);
    play(cy);
    const half = await bring(id, 'ferry');
    play(ann);
    enter('ferry');
    await bring(half, 'moon-dock');
    // Bo sees it there, and is at home before Ann is.
    play(bo);
    enter('moon-dock');
    hears();
    enter('home');
    hears();
    expect(notes(id)).toEqual([cy, ann, null]);
    const before = Y.encodeStateAsUpdate(rooms.home);
    play(ann);
    enter('home');
    expect([hears(), takenAlong(), notes(id)]).toEqual([[], [], [cy, ann, { last: 'there', who: ann.key }]]);
    // Their other computer has another pack, which knows nothing of it.
    enter('again');
    Y.applyUpdate(rooms.again, before);
    stores.set(ann.key, new Map([['ssf-ore-pack', JSON.stringify({ iron: 1, id: 'other' })]]));
    enter('again');
    expect([waysOver().size, hears(), takenAlong()]).toEqual([0, [], []]);
    enter('moon-dock');
    expect([hears(), waysOver().size]).toEqual([[], 1]);
  });

  it('knows who brought it, too, where they send it on, or put it away, as soon as they get there', async () => {
    const [id, other] = [await sentCrate(), await sentCrate(0, 11)];
    play(cy);
    const there = [await bring(id, 'moon-dock')];
    enter('home');
    there.push(await bring(other, 'moon-dock'));
    play(ann);
    enter('moon-dock');
    sendTo(there[0], place('mars', 'Mars'), 30);
    takeAway(there[1], false);
    expect([...waysOver()]).toEqual([['9 ann-key', { who: cy, again: 0 }], ['11 ann-key', { who: cy, again: 0 }]]);
  });

  it.each([
    ['send it somewhere else', (id: string) => sendTo(id, place('mars', 'Mars'), 30)], ['keep it', (id: string) => sendTo(id, null, 30)],
    ['put it away, as it is empty', (id: string) => takeAway(id, false)],
  ])('hears nothing any more of a way that it does not go on, as they %s on the way', async (_, change) => {
    const id = await sentCrate(0);
    play(cy);
    const half = await bring(id, 'ferry');
    play(ann);
    enter('home');
    expect([hears().length, takenAlong().length]).toEqual([1, 1]);
    enter('ferry');
    change(half);
    expect(goesTo(crateOf(half)!.label)?.name === 'Moon base' && crateOf(half)!.stands).toBe(false);
    expect([...waysOver().values()]).toEqual([{ who: ann, again: 0 }]);
    enter('home');
    expect([hears(), takenAlong(), isOnItsWay(crateOf(id)!)]).toEqual([[], [], false]);
  });

  it('hears nothing of a way that goes on, or never began, where somebody else puts away what is empty', async () => {
    const id = await sentCrate(0);
    play(cy);
    const half = await bring(id, 'ferry');
    takeAway(half, true);
    expect([crateOf(half)?.stands, waysOver().size]).toEqual([false, 0]);
    play(ann);
    sendTo('crate-none', moon, 40);
    const own = await sentCrate(0, 11);
    sendTo(own, moon, 41);
    expect(waysOver().size).toBe(0);
  });

  it.each([['under another name', true], ['where it stood', false]])('hears nothing any more of one that is back here, %s, whatever becomes of it then', async (_, around) => {
    const id = await sentCrate(0);
    play(cy);
    const back = await bring(around ? await bring(id, 'ferry') : id, 'home');
    expect(back === id).toBe(!around);
    play(ann);
    enter('home');
    expect([hears(), takenAlong(), notes(id)]).toEqual([[], [], [null, null, null]]);
    deleteFurnitureItem(back);
    expect([hears(), takenAlong(), crates().filter(isOnItsWay)]).toEqual([[], [], []]);
  });

  it('hears it once more if whoever took it brought it back, and takes it along again', async () => {
    const id = await sentCrate();
    const way = { ...moon, at: 9 };
    // (Another one is on its way all the while, and stays so.)
    const other = await sentCrate(1, 12);
    play(cy);
    await bring(other, 'ferry');
    for (let i = 0; i < 2; i++) {
      play(cy);
      enter('home');
      await pickUp(id, rider);
      play(ann);
      expect(hears()).toEqual([{ kind: 'took', id, place: way, who: cy }, ...(i === 0 ? [{ kind: 'took', id: other, place: { ...moon, at: 12 }, who: cy }] : [])]);
      expect(takenAlong()).toEqual([{ id, place: way, who: cy }, { id: other, place: { ...moon, at: 12 }, who: cy }]);
      play(cy);
      await setDown(() => ({ x: 1, z: 1 }), rider);
      expect(notes(other)).toEqual([cy, null, { last: 'took', who: cy.key }]);
    }
  });

  it('hears of the next one who takes it, where who had brought it there took it back home, though they, and a friend, knew it was there', async () => {
    const [dee, id, way] = [{ key: 'dee-key', name: 'Dee' }, await sentCrate(), { ...moon, at: 9 }];
    letOpen(id, bo);
    const look = (who: typeof ann, room: string) => { play(who); enter(room); return hears(); };
    play(cy);
    const there = await bring(id, 'moon-dock');
    // Ann sees it there, and so does Bo, but where Cy has it back already.
    expect([look(ann, 'moon-dock'), look(cy, 'home'), look(ann, 'home')]).toEqual([[], [], []]);
    expect(notes(id)).toEqual([cy, cy, { last: 'there', who: cy.key }]);
    look(cy, 'moon-dock');
    await pickUp(there, rider);
    expect(look(bo, 'moon-dock')).toEqual([]);
    look(cy, 'home');
    const back = await setDown(() => ({ x: 2, z: 2 }), rider) as { id: string };
    expect(notes(id)).toEqual([null, null, null]);
    look(dee, 'home');
    await bring(back.id, 'ferry');
    for (const who of [cy, bo, ann]) look(who, 'moon-dock');
    expect([look(cy, 'home'), look(bo, 'home'), notes(back.id)]).toEqual([[], [], [dee, null, null]]);
    expect([look(ann, 'home'), takenAlong()]).toEqual([[{ kind: 'took', id: back.id, place: { ...way, again: 1 }, who: dee }], [{ id: back.id, place: { ...way, again: 1 }, who: dee }]]);
    // Now it is there once more.
    look(dee, 'ferry');
    await bring(crates().find(({ stands }) => stands)!.id, 'moon-dock');
    look(dee, 'home');
    expect([look(ann, 'home'), takenAlong()]).toEqual([[{ kind: 'there', id: back.id, place: { ...way, again: 1 }, who: dee }], []]);
  });

  it('hears where it was brought to who did that, once, if there is nothing in it, or it has left since', async () => {
    const [empty, other, full, away] = [await sentCrate(0, 9), await sentCrate(10, 10), await sentCrate(10, 11), await sentCrate(10, 12)];
    letOpen(other, bo);
    const there: string[] = [];
    for (const id of [empty, other, full, away]) {
      play(cy);
      enter('home');
      there.push(await bring(id, 'moon-dock'));
    }
    play(bo);
    enter('moon-dock');
    expect(hears()).toEqual([]);
    await bring(there[1], 'elsewhere');
    play(ann);
    enter('moon-dock');
    // (Whoever may edit the room put the last one away.)
    deleteFurnitureItem(there[3]);
    expect(oreTotal(crateOf(there[3])!.ore)).toBe(10);
    // (Of the third, which is there with something in it, cratesHere.ts tells them.)
    const said = ([[0, 9], [1, 10], [3, 12]] as const).map(([i, at]) => ({ kind: 'there', id: there[i], place: { ...moon, at }, who: cy }));
    const none = vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new Error('full'); });
    expect([hears(), hears(), waysOver().size]).toEqual([said, [], 0]);
    none.mockRestore();
    expect([hears(), waysOver().size, leftForMe().map(({ id }) => id)]).toEqual([[], 4, [there[2]]]);
    enter('home');
    expect([hears(), takenAlong()]).toEqual([[], []]);
    // At another computer they are told no more either.
    stores.set(ann.key, new Map([['ssf-ore-pack', JSON.stringify({ iron: 1, id: 'other' })]]));
    enter('moon-dock');
    expect(hears()).toEqual([]);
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

  it('hears nothing at their other computer of what they know at one, whoever else brought it once more', async () => {
    const id = await sentCrate();
    play(cy);
    await pickUp(id, rider);
    noteFreighted('there', crateOf(id)!, cy);
    play(ann);
    noteOver([['9 ann-key', { who: bo, again: 1 }]]);
    expect([hears(), notes(id)]).toEqual([[], [cy, cy, { last: 'there', who: cy.key }]]);
    stores.set(ann.key, new Map([['ssf-ore-pack', JSON.stringify({ iron: 1, id: 'other' })]]));
    expect([hears(), waysOver().size]).toEqual([[], 0]);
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
    expect([hears(), hears()]).toEqual([[{ kind: 'took', id, place: { ...moon, at: 9 }, who: bo }], []]);
    // (Dee, who had lost touch, took it, too.)
    noteFreighted('took', crateOf(id)!, { key: 'dee-key', name: 'Dee' });
    expect([hears().map((one) => one.kind === 'took' && one.who.name), hears()]).toEqual([['Dee'], []]);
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
