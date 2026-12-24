/**
 * 🧊⛽ The fuel that was made of ice, in a module's records and on top of what
 * is in its tanks (iceFuelDoc.ts, and shipDoc.ts's meter that adds).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { bindIceFuelDoc, iceFuelMade, iceFuelOf, noteIceFuel } from './iceFuelDoc';
import { FUEL_METER_MAX, bindShipDoc, foldAddedFuel, fuelCeiling, readAddedFuel, readFuelLevel, setFuelDrawMeter, subscribeShip, writeFuelLevel } from './shipDoc';

const CAP = 600;

/** The game with this copy of the room is the one at work from here on. */
function play(doc: Y.Doc): Y.Doc {
  bindShipDoc(doc);
  bindIceFuelDoc(doc);
  return doc;
}
const levelIn = (doc: Y.Doc, capacity = CAP): number => { play(doc); return readFuelLevel(capacity); };

/** Two games in one room, and all that either has goes to the other. */
function two(ids: readonly [number, number]): [Y.Doc, Y.Doc] {
  const docs = ids.map((clientID) => Object.assign(new Y.Doc(), { clientID })) as [Y.Doc, Y.Doc];
  play(docs[0]);
  writeFuelLevel(100, CAP);
  sync(docs);
  return docs;
}
function sync([a, b]: [Y.Doc, Y.Doc]): void {
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
}

beforeEach(() => { play(new Y.Doc()); });

describe('fuel made of ice', () => {
  it('is on top of the level until that is next written, and in it from then on', () => {
    writeFuelLevel(100, CAP);
    noteIceFuel('ann', 240);
    expect([readFuelLevel(CAP), readAddedFuel()]).toEqual([340, 240]);
    writeFuelLevel(readFuelLevel(CAP) - 35, CAP); // DEPART
    expect([readFuelLevel(CAP), readAddedFuel()]).toEqual([305, 0]);
    noteIceFuel('ann', 300);
    noteIceFuel('ben', 40);
    expect([readFuelLevel(CAP), readAddedFuel(), iceFuelMade()]).toEqual([405, 100, 340]);
  });

  it('goes into the level before it pays for a draw through a meter', () => {
    writeFuelLevel(100, CAP);
    noteIceFuel('ann', 240);
    expect(fuelCeiling('someone', CAP)).toBe(100);
    foldAddedFuel(CAP);
    expect([fuelCeiling('someone', CAP), readFuelLevel(CAP), readAddedFuel()]).toEqual([340, 340, 0]);
    let heard = 0;
    const stop = subscribeShip(() => { heard++; });
    foldAddedFuel(CAP); // (nothing is on top)
    expect(heard).toBe(0);
    stop();
  });

  it('is in tanks that nobody ever filled', () => {
    const doc = play(new Y.Doc());
    noteIceFuel('ann', 60);
    expect([CAP, 0, -5].map((capacity) => readFuelLevel(capacity))).toEqual([60, 0, 0]);
    writeFuelLevel(readFuelLevel(CAP) - 20, CAP);
    expect(readFuelLevel(CAP)).toBe(40);
    // Less than nothing is no level either.
    doc.getMap('ship').set('fuel', { level: -50 });
    noteIceFuel('ann', 90);
    expect(readFuelLevel(CAP)).toBe(30);
  });

  it('is what a pack says in all, and never less than it said before', () => {
    noteIceFuel('ann', 100);
    noteIceFuel('ann', 100);
    noteIceFuel('ann', 60);
    expect([iceFuelOf('ann'), iceFuelOf('ben'), readFuelLevel(CAP)]).toEqual([100, 0, 100]);
  });

  it('that the tanks have no room for is left out when the level is next written', () => {
    writeFuelLevel(80, 100);
    noteIceFuel('ann', 60);
    expect([readFuelLevel(100), readFuelLevel()]).toEqual([100, 140]);
    writeFuelLevel(readFuelLevel(100) - 35, 100);
    expect(readFuelLevel()).toBe(65);
  });

  it('is told to whoever shows the tanks, once a change', () => {
    let heard = 0;
    const stop = subscribeShip(() => { heard++; });
    noteIceFuel('ann', 20);
    expect(heard).toBe(1);
    noteIceFuel('ann', 20);
    expect(heard).toBe(1);
    stop();
  });

  it('is whole numbers of packs, and nothing else that stands there', () => {
    const doc = play(new Y.Doc());
    const map = doc.getMap('iceFuel');
    for (const junk of ['lots', -20, 0.5, Infinity, 2e9, null, { ann: 20 }]) map.set(`pack:${String(junk)}`, junk);
    map.set('ann', 40);
    expect([iceFuelMade(), iceFuelOf('-20'), readFuelLevel(CAP)]).toEqual([0, 0, 0]);
    map.set('pack:ann', 40);
    expect(readFuelLevel(CAP)).toBe(40);
  });

  it('counts whoever put it in, however many have, and never more than a meter reads', () => {
    const doc = play(new Y.Doc());
    const map = doc.getMap('iceFuel');
    doc.transact(() => { for (let i = 0; i < 5000; i++) map.set(`pack:${i}`, 20); });
    expect(iceFuelMade()).toBe(100_000);
    noteIceFuel('ann', 40);
    expect(iceFuelMade()).toBe(100_040);
    doc.transact(() => { for (let i = 0; i < 1001; i++) map.set(`pack:${i}`, 1e9); });
    expect([iceFuelMade(), readFuelLevel(CAP)]).toEqual([FUEL_METER_MAX, CAP]);
  });

  it('is of the room the player is in', () => {
    const last = play(new Y.Doc());
    noteIceFuel('ann', 40);
    play(new Y.Doc());
    expect(readFuelLevel(CAP)).toBe(0);
    last.getMap('iceFuel').set('pack:ann', 80);
    expect(readFuelLevel(CAP)).toBe(0);
    expect(levelIn(last)).toBe(80);
  });
});

// Whichever of two words on one key stands, by the numbers of the games.
describe.each([[[1, 2]], [[2, 1]]] as const)('two games that did not know of each other yet, %o', (ids) => {
  it('both put ice in: all of it counts', () => {
    const docs = two(ids);
    play(docs[0]);
    noteIceFuel('ann', 40);
    play(docs[1]);
    noteIceFuel('ben', 60);
    sync(docs);
    expect(docs.map((doc) => levelIn(doc))).toEqual([200, 200]);
  });

  it('one puts ice in and the other flies off: the flight is paid for, and the ice counts', () => {
    const docs = two(ids);
    play(docs[0]);
    noteIceFuel('ann', 40);
    play(docs[1]);
    writeFuelLevel(readFuelLevel(CAP) - 35, CAP);
    sync(docs);
    expect(docs.map((doc) => levelIn(doc))).toEqual([105, 105]);
    // …and once more, now that they know.
    writeFuelLevel(readFuelLevel(CAP) - 35, CAP);
    sync(docs);
    expect(docs.map((doc) => levelIn(doc))).toEqual([70, 70]);
  });

  it('two tabs of one player, who share a pack: the higher of their counts is all there was', () => {
    const docs = two(ids);
    play(docs[0]);
    noteIceFuel('ann', 40);
    play(docs[1]);
    noteIceFuel('ann', 60); // by then the pack had both on its list
    sync(docs);
    // The lower may stand for a moment, until the pack is next looked at.
    play(docs[0]);
    noteIceFuel('ann', 60);
    sync(docs);
    expect(docs.map((doc) => levelIn(doc))).toEqual([160, 160]);
  });
});

it('a game that knows nothing of it neither loses it nor counts it twice', () => {
  const doc = play(new Y.Doc());
  writeFuelLevel(100, CAP);
  noteIceFuel('ann', 40);
  writeFuelLevel(readFuelLevel(CAP), CAP); // some of it is in the level…
  // (`meter` is all that was drawn, for the versions that have no `meters`.)
  expect(doc.getMap('ship').get('fuel')).toEqual({ level: 140, meters: { ice: 40 }, meter: 0 });
  noteIceFuel('ann', 100); // …and some isn't yet
  expect(readFuelLevel(CAP)).toBe(200);
  // An older version draws on the tanks: it has no such meter, and keeps what
  // the record says of those it doesn't know.
  setFuelDrawMeter('ice', null);
  expect(readFuelLevel(CAP)).toBe(140);
  writeFuelLevel(readFuelLevel(CAP) - 35, CAP);
  expect(levelIn(doc)).toBe(165);
});
