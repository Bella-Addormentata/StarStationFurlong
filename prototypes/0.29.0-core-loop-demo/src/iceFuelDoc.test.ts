/**
 * 🧊⛽ The fuel that was made of ice, in a module's records and on top of what
 * is in its tanks (iceFuelDoc.ts, and shipDoc.ts's meter that adds).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { bindIceFuelDoc, iceFuelMade, iceFuelOf, noteIceFuel } from './iceFuelDoc';
import {
  FUEL_METER_MAX, bindShipDoc, fuelCeiling, metersNow, raiseStoredFuelLevel, readFuelAboard, readFuelLevel, readyFuel, refoldFuel, setFuelDrawMeter,
  shipDocHandle, subscribeShip, writeFuelLevel, type FuelRecord,
} from './shipDoc';

const CAP = 600;

/** The game with this copy of the room is the one at work from here on. (What
 *  its trims and moves burn is a count of each game's here.) */
function play(doc: Y.Doc): Y.Doc {
  bindShipDoc(doc);
  bindIceFuelDoc(doc);
  const burnt = doc.getMap<number>('burnt');
  setFuelDrawMeter('burnt', {
    read: () => [...burnt.values()].reduce((sum, n) => sum + n, 0),
    subscribe: (listener) => { burnt.observe(listener); return () => burnt.unobserve(listener); },
  });
  return doc;
}
const levelIn = (doc: Y.Doc, capacity = CAP): number => { play(doc); return readFuelLevel(capacity); };
const added = (): number => readFuelAboard(CAP).added;
/** Did the last to write the record only take ice in? */
const folded = (): boolean => (shipDocHandle()!.map.get('fuel') as FuelRecord).after !== undefined;
/** A draw through a meter, as a trim burn or a move is one. */
const burn = (doc: Y.Doc, amount: number, capacity = CAP): void => doc.transact(() => {
  readyFuel(amount, capacity);
  const burnt = doc.getMap<number>('burnt');
  burnt.set(String(doc.clientID), (burnt.get(String(doc.clientID)) ?? 0) + amount);
});
const depart = (cost = 35, capacity = CAP): void => writeFuelLevel(readFuelLevel(capacity) - cost, capacity);

/** What a game from before the ice reads there: the record as it stands, less
 *  what was burnt since. */
function seenBefore(doc: Y.Doc, capacity = CAP): number {
  const alone = new Y.Doc();
  alone.getMap('ship').set('fuel', doc.getMap('ship').get('fuel'));
  doc.getMap<number>('burnt').forEach((n, game) => alone.getMap<number>('burnt').set(game, n));
  return levelIn(alone, capacity);
}

/** Two games in one room, and all that either has goes to the other. */
function two(ids: readonly [number, number], level = 100, ice = 0): [Y.Doc, Y.Doc] {
  const docs = ids.map((clientID) => Object.assign(new Y.Doc(), { clientID })) as [Y.Doc, Y.Doc];
  play(docs[0]);
  writeFuelLevel(level, CAP);
  if (ice > 0) noteIceFuel('ann', ice);
  sync(docs);
  return docs;
}
function sync([a, b]: [Y.Doc, Y.Doc]): void {
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
}

beforeEach(() => {
  setFuelDrawMeter('flown', null);
  play(new Y.Doc());
});

describe('fuel made of ice', () => {
  it('is on top of the level until that is next written, and in it from then on', () => {
    writeFuelLevel(100, CAP);
    noteIceFuel('ann', 240);
    expect([readFuelLevel(CAP), added()]).toEqual([340, 240]);
    depart();
    expect([readFuelLevel(CAP), added()]).toEqual([305, 0]);
    noteIceFuel('ann', 300);
    noteIceFuel('ben', 40);
    expect([readFuelLevel(CAP), added(), iceFuelMade()]).toEqual([405, 100, 340]);
  });

  it('goes into the level when that alone cannot pay for a draw through a meter', () => {
    writeFuelLevel(100, CAP);
    noteIceFuel('ann', 240);
    let heard = 0;
    const stop = subscribeShip(() => { heard++; });
    readyFuel(100, CAP); // (the level can)
    expect([heard, folded(), fuelCeiling('someone', CAP)]).toEqual([0, false, 100]);
    readyFuel(101, CAP);
    expect([folded(), fuelCeiling('someone', CAP), readFuelLevel(CAP), added()]).toEqual([true, 340, 340, 0]);
    heard = 0;
    readyFuel(500, CAP); // (nothing is on top)
    expect(heard).toBe(0);
    stop();
    // Neither does what there is no room for: it would be written every time.
    noteIceFuel('ann', 600);
    readyFuel(601, CAP);
    expect(readFuelAboard(CAP)).toEqual({ level: 600, own: 600, seen: 600, added: 100, waiting: 100, drawn: 0, owing: 0, tookIn: 500, takesIn: 500 });
    const stored = play(new Y.Doc()).getMap('ship');
    writeFuelLevel(CAP, CAP);
    noteIceFuel('ann', 20);
    const full = stored.get('fuel');
    readyFuel(601, CAP);
    expect(stored.get('fuel')).toBe(full);
  });

  it('in the level is a level like any other from then on, for whoever writes it next', () => {
    writeFuelLevel(10, CAP);
    noteIceFuel('ann', 100);
    readyFuel(50, CAP);
    raiseStoredFuelLevel(300, CAP);
    expect([folded(), readFuelLevel(CAP)]).toEqual([true, 300]);
    depart();
    expect([folded(), readFuelLevel(CAP)]).toEqual([false, 265]);
  });

  it('in the level stands, whatever else is written where the last level write is kept', () => {
    const doc = play(new Y.Doc());
    noteIceFuel('ann', 100);
    readyFuel(50, CAP);
    for (const junk of [null, 'x', 7, [], {}, { name: 5, fuel: { level: 1 } }, { name: 'x' }, { name: 'x', fuel: { level: 'full' } }]) {
      doc.getMap('ship').set('fuelWrite', junk);
      expect([folded(), readFuelLevel(CAP)]).toEqual([true, 100]);
    }
  });

  it('is in tanks that nobody ever filled', () => {
    const doc = play(new Y.Doc());
    noteIceFuel('ann', 60);
    expect([CAP, 0, -5].map((capacity) => readFuelLevel(capacity))).toEqual([60, 0, 0]);
    writeFuelLevel(readFuelLevel(CAP) - 20, CAP);
    expect(readFuelLevel(CAP)).toBe(40);
    // Less than nothing is what is owing, until a level is written.
    doc.getMap('ship').set('fuel', { level: -50 });
    noteIceFuel('ann', 90);
    expect([readFuelLevel(CAP), readFuelAboard(CAP).owing]).toEqual([0, 20]);
    noteIceFuel('ann', 120);
    expect([readFuelLevel(CAP), readFuelAboard(CAP).owing]).toEqual([10, 0]);
  });

  it('is what a pack says in all, and never less than it said before', () => {
    noteIceFuel('ann', 100);
    noteIceFuel('ann', 100);
    noteIceFuel('ann', 60);
    expect([iceFuelOf('ann'), iceFuelOf('ben'), readFuelLevel(CAP)]).toEqual([100, 0, 100]);
  });

  it('that the tanks have no room for waits until they do, whatever is written', () => {
    const doc = play(new Y.Doc());
    writeFuelLevel(80, 100);
    noteIceFuel('ann', 60);
    expect([readFuelLevel(100), readFuelAboard(100).waiting, readFuelLevel()]).toEqual([100, 40, 140]);
    writeFuelLevel(100, 100); // REFUEL
    expect([readFuelLevel(100), readFuelAboard(100).waiting]).toEqual([100, 40]);
    depart(35, 100);
    expect([readFuelLevel(100), readFuelAboard(100).waiting]).toEqual([100, 5]);
    burn(doc, 98, 100);
    expect([readFuelLevel(100), readFuelAboard(100).waiting]).toEqual([7, 0]);
    // A pack that says less than it did, for a moment, brings nothing twice.
    doc.getMap('iceFuel').set('pack:ann', 20);
    depart(1, 100);
    doc.getMap('iceFuel').set('pack:ann', 60);
    expect(readFuelLevel(100)).toBe(6);
  });

  it('is not what draws of before a tank came off are paid with', () => {
    const doc = play(new Y.Doc());
    writeFuelLevel(150, CAP);
    burn(doc, 120);
    expect([readFuelLevel(CAP), readFuelLevel(100)]).toEqual([30, 0]);
    noteIceFuel('ann', 20);
    expect([readFuelLevel(CAP), readFuelLevel(100)]).toEqual([50, 20]);
  });

  it.each([[100, 20, 100], [150, 20, 50]])('burnt while a tank is off leaves what that one has in it for when it is back: %i of 180 drawn before', (drawn, now, back) => {
    const doc = play(new Y.Doc());
    const levels = (): number[] => [readFuelLevel(100), readFuelLevel(200)];
    /** The same as a game from before the ice has it. */
    const before = (): number[] => {
      const seen = [seenBefore(doc, 100), seenBefore(doc, 200)];
      play(doc);
      return seen;
    };
    writeFuelLevel(180, 200);
    setFuelDrawMeter('flown', { read: () => 40, subscribe: () => () => {} }); // (some of it through a meter of its own)
    burn(doc, drawn - 40, 200);
    noteIceFuel('ann', 20);
    expect(levels()).toEqual([now, back]);
    burn(doc, 1, 100);
    expect([folded(), levels(), before()]).toEqual([true, [now - 1, back - 1], [now - 1, back - 1]]);
    burn(doc, 19, 100);
    expect(levels()).toEqual([0, back - 20]);
    // More than there is room for now, in the tanks that are there.
    noteIceFuel('ann', 140);
    expect([levels(), readFuelAboard(100).waiting]).toEqual([[100, back + 100], 20]);
    burn(doc, 30, 100);
    expect([levels(), before()]).toEqual([[90, back + 70], [70, back + 50]]);
    // Whoever flies off without it, or fills up, has forgotten it, as ever.
    depart(35, 100);
    expect(levels()).toEqual([55, 55]);
  });

  it('leaves draws to come off of what each meter drew since, and no more', () => {
    const doc = play(new Y.Doc());
    let flown = 10;
    setFuelDrawMeter('flown', { read: () => flown, subscribe: () => () => {} });
    burn(doc, 50);
    writeFuelLevel(100, CAP);
    burn(doc, 5);
    flown = 40;
    const left = (n: number): unknown => Object.fromEntries(metersNow(7, n));
    expect(left(0)).toEqual({ ice: 7, burnt: 55, flown: 40 });
    expect(left(15)).toEqual({ ice: 7, burnt: 50, flown: 30 });
    expect(left(35)).toEqual({ ice: 7, burnt: 50, flown: 10 });
    // One that says less than it did stays where it was, and the others pay nothing for that.
    doc.getMap('burnt').set(String(doc.clientID), 45);
    expect([left(0), left(15)]).toEqual([{ ice: 7, burnt: 50, flown: 40 }, { ice: 7, burnt: 50, flown: 25 }]);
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
    depart();
    sync(docs);
    expect(docs.map((doc) => levelIn(doc))).toEqual([105, 105]);
    // …and once more, now that they know.
    depart();
    sync(docs);
    expect(docs.map((doc) => levelIn(doc))).toEqual([70, 70]);
  });

  it('both put in what there was room for once: the rest waits for the next flight', () => {
    const docs = two(ids, 80);
    play(docs[0]);
    noteIceFuel('ann', 20);
    play(docs[1]);
    noteIceFuel('ben', 20);
    sync(docs);
    expect(docs.map((doc) => levelIn(doc, 100))).toEqual([100, 100]);
    depart(35, 100);
    sync(docs);
    expect(docs.map((doc) => levelIn(doc, 100))).toEqual([85, 85]);
  });

  it.each([
    ['flies off', () => depart(), 110 - 50 - 35],
    ['refuels', () => writeFuelLevel(300, CAP), 300 - 50],
  ])('one burns what was made of ice and the other %s: both count', (_, act, left) => {
    const docs = two(ids, 10, 100);
    play(docs[0]);
    burn(docs[0], 50);
    expect([folded(), readFuelLevel(CAP)]).toEqual([true, 60]);
    play(docs[1]);
    act();
    sync(docs);
    expect(docs.map((doc) => levelIn(doc))).toEqual([left, left]);
    // For a game that goes by the record as it stands, both look after that.
    for (const doc of docs) {
      play(doc);
      refoldFuel(CAP);
    }
    sync(docs);
    expect(docs.map((doc) => seenBefore(doc))).toEqual([left, left]);
    expect(docs.map((doc) => levelIn(doc))).toEqual([left, left]);
    // The next to burn some goes on from there.
    noteIceFuel('ben', 200);
    burn(docs[1], left + 100);
    sync(docs);
    expect(docs.map((doc) => levelIn(doc))).toEqual([100, 100]);
    expect(folded()).toBe(true);
  });

  it('the record is written again only where a fold stands that gave way, also with less room than there is fuel', () => {
    const docs = two(ids, 10, 100);
    const [folds, flies] = ids[0] > ids[1] ? docs : [...docs].reverse();
    const stored = (): unknown => folds.getMap('ship').get('fuel');
    const stays = (capacity = CAP): void => {
      play(folds);
      const was = stored();
      refoldFuel(capacity);
      expect(stored()).toBe(was);
    };
    stays();
    burn(folds, 50);
    stays();
    play(flies);
    depart();
    sync(docs);
    expect(seenBefore(folds)).toBe(60);
    setFuelDrawMeter('route', { read: () => 0, subscribe: () => () => {}, owed: true, rules: () => ({}) });
    stays(); // 🚏 a ferry's level is its timetable's
    setFuelDrawMeter('route', null);
    // (It was 75 after DEPART: a tank comes off, and one unit with that.)
    for (const [capacity, left] of [[74, 24], [CAP, 25]]) {
      play(folds);
      const was = stored();
      refoldFuel(capacity);
      expect([folded(), ...[74, CAP].flatMap((room) => [seenBefore(folds, room), levelIn(folds, room)])]).toEqual([true, left, left, 25, 25]);
      stays();
      folds.getMap('ship').set('fuel', was);
    }
  });

  it('one burns all there is and the other flies off: what comes in next pays for the rest first', () => {
    const docs = two(ids, 10, 100);
    burn(play(docs[0]), 110);
    play(docs[1]);
    depart();
    sync(docs);
    const all = (): [number, number, number][] => docs.map((doc) => {
      play(doc);
      const { level, owing } = readFuelAboard(CAP);
      return [level, owing, seenBefore(doc)];
    });
    // Also once they have looked after the record.
    for (const look of [() => undefined, refoldFuel]) {
      for (const doc of docs) {
        play(doc);
        look(CAP);
      }
      sync(docs);
      expect(all()).toEqual([[0, 35, 0], [0, 35, 0]]);
    }
    play(docs[0]);
    noteIceFuel('ann', 120);
    sync(docs);
    expect(all()).toEqual([[0, 15, 0], [0, 15, 0]]);
    // (A pack that says less than it did, for a moment, adds nothing to it.)
    docs[1].getMap('iceFuel').set('pack:ann', 20);
    expect(all()[1]).toEqual([0, 35, 0]);
    play(docs[1]);
    noteIceFuel('ann', 160);
    sync(docs);
    expect(all().map(([level, owing]) => [level, owing])).toEqual([[25, 0], [25, 0]]);
    burn(play(docs[1]), 5);
    sync(docs);
    expect(all()).toEqual([[20, 0, 20], [20, 0, 20]]);
    // A level that is written settles it, as ever.
    burn(play(docs[0]), 20);
    play(docs[1]);
    depart(20);
    sync(docs);
    expect(all()).toEqual([[0, 20, 0], [0, 20, 0]]);
    play(docs[1]);
    writeFuelLevel(100, CAP);
    sync(docs);
    expect(all()).toEqual([[100, 0, 100], [100, 0, 100]]);
  });

  it('one burns what was made of ice and the other flies off before it heard of that: both are paid for', () => {
    const docs = two(ids);
    play(docs[0]);
    noteIceFuel('ann', 300);
    burn(docs[0], 335);
    expect(readFuelLevel(CAP)).toBe(65);
    play(docs[1]);
    depart();
    expect(readFuelLevel(CAP)).toBe(65);
    sync(docs);
    expect(docs.map((doc) => levelIn(doc))).toEqual([30, 30]);
    depart(30);
    sync(docs);
    expect(docs.map((doc) => levelIn(doc))).toEqual([0, 0]);
    // Nothing of it is owed any more.
    noteIceFuel('ann', 320);
    expect(readFuelLevel(CAP)).toBe(20);
  });

  it('both burn what was made of ice: both count', () => {
    const docs = two(ids, 10, 100);
    play(docs[0]);
    burn(docs[0], 50);
    play(docs[1]);
    noteIceFuel('ben', 20);
    burn(docs[1], 40);
    sync(docs);
    expect(docs.map((doc) => levelIn(doc))).toEqual([40, 40]);
    depart(40);
    sync(docs);
    expect(docs.map((doc) => levelIn(doc))).toEqual([0, 0]);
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
