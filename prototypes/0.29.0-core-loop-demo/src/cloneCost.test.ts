/**
 * 🧬 What a clone takes and who gets one for nothing (cloneCost.ts): first of all, that a
 * new player always gets into the game, and back to the welcome center.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CLONE_DAY, CLONE_TAKES, QUAD_TAKES, RETURN_MS, amounts, clonesCost, clonesIn, clonesLack, cloneTerms, readyWords, tryCloneRules, type CloneStores, type CloneTrip } from './cloneCost';
import { DEFAULT_STATION, defaultStationAtlas, isOfficialRoom } from './defaultStation';
import { ICE_DAY, ROCK_DAY_MS } from './oreRocks';

const NOW = 1_800_000_000_000;
const has = (over: Partial<CloneStores> = {}): CloneStores => ({ vats: 1, full: 0, ice: 5, co2: 8, hydrogen: 5000, ...over });
const EMPTY = has({ ice: 0, co2: 0, hydrogen: 0 });
const NO_VAT = has({ vats: 0 });
const terms = (trip: Partial<CloneTrip>) => cloneTerms({ how: 'beam', official: false, stores: has(), ...trip }, NOW);

beforeEach(() => tryCloneRules(true));
afterEach(() => tryCloneRules(false));

describe('until the first day', () => {
  /** Its last moment before that. */
  const before = CLONE_DAY === null ? NOW : CLONE_DAY * ROCK_DAY_MS - 1;

  it('nothing is asked for, wherever anybody goes and whatever there is', () => {
    tryCloneRules(false);
    for (const how of ['start', 'wake', 'beam'] as const) for (const official of [true, false]) for (const stores of [null, NO_VAT, EMPTY, has()]) {
      expect(cloneTerms({ how, official, stores }, before)).toBe('free');
    }
  });

  it('which is a day on the calendar, and one after the first of the ice', () => {
    tryCloneRules(false);
    expect(clonesCost(before + 1)).toBe(CLONE_DAY !== null);
    expect(CLONE_DAY === null || (Number.isInteger(CLONE_DAY) && CLONE_DAY > ICE_DAY && CLONE_DAY < ICE_DAY + 3650)).toBe(true);
  });

  it('they can be tried on one computer', () => {
    expect(clonesCost(0)).toBe(true);
    tryCloneRules(false);
    expect(clonesCost(before)).toBe(false);
  });
});

/** What each of them does, and what comes of it: none of this may ever turn one away, or have them pay. */
describe('a new player', () => {
  const WELCOME = DEFAULT_STATION.welcomeRoomId;

  it('starts the game for the first time, also while the welcome center has not answered yet', () => {
    for (const stores of [null, EMPTY, NO_VAT, has()]) expect(terms({ how: 'start', official: isOfficialRoom(WELCOME), stores })).toBe('free');
  });

  it('closes the game and comes back later, to whatever room they were in last', () => {
    for (const stores of [null, EMPTY, NO_VAT, has()]) expect(terms({ how: 'start', stores })).toBe('free');
  });

  it("starts from a friend's invite link, also where the friend has no vat", () => {
    expect(terms({ how: 'start', stores: NO_VAT })).toBe('free');
  });

  it('beams back to the welcome center, or to another module of its station, answer or not', () => {
    const modules = defaultStationAtlas().map(({ roomId }) => roomId);
    expect(modules).toContain(WELCOME);
    for (const roomId of modules) for (const stores of [null, EMPTY, NO_VAT, has()]) expect(terms({ official: isOfficialRoom(roomId), stores })).toBe('free');
  });

  it("goes to a friend: the friend's station gives the clone if it can, and they stay where they are if not", () => {
    expect(terms({ stores: null })).toBe('unheard');
    expect(terms({ stores: has() })).toBe('paid');
    expect(terms({ stores: EMPTY })).toBe('short');
    expect(terms({ stores: NO_VAT })).toBe('no vat');
  });

  it('gets home to a first module without a vat by a start of the game, and back into the vat of one that is empty', () => {
    expect(terms({ stores: NO_VAT })).toBe('no vat');
    expect(terms({ how: 'start', stores: NO_VAT })).toBe('free');
    expect(terms({ how: 'wake', stores: EMPTY })).toBe('free');
  });
});

it("nobody's own module is one of the official station, and nor is no room at all", () => {
  for (const id of ['', 'home-1', 'module-1', 'constructor', '__proto__']) expect(isOfficialRoom(id)).toBe(false);
});

it('one who is back within ten minutes has nothing taken again, whatever there is', () => {
  for (const stores of [null, EMPTY, NO_VAT, has()]) expect(terms({ paidAt: NOW - RETURN_MS + 1, stores })).toBe('free');
  expect(terms({ paidAt: NOW - RETURN_MS })).toBe('paid');
  // (A clock that was set back.)
  expect(terms({ paidAt: NOW + 1 })).toBe('paid');
});

describe('how many clones there are in what a station has', () => {
  it('is as many as the scarcest of the three is enough for', () => {
    expect([has(), has({ ice: 12, co2: 24, hydrogen: 10_000 }), has({ ice: 50, co2: 15, hydrogen: 90_000 }), EMPTY].map(clonesIn)).toEqual([1, 2, 1, 0]);
    expect(clonesIn(has({ ice: -3 }))).toBe(0);
    // Worked out from the clock, the gases are never quite even.
    expect(clonesIn(has({ hydrogen: 4999.9999 }))).toBe(1);
    expect(clonesIn(has({ hydrogen: 4990 }))).toBe(0);
  });

  it('and one more for each vat that is full from before, though there is nothing else; without a vat it is none', () => {
    expect(clonesIn({ ...EMPTY, full: 1 })).toBe(1);
    expect(clonesIn(has({ full: 2 }))).toBe(3);
    expect(clonesIn(NO_VAT)).toBe(0);
  });

  it('lacks what is missing for the next one', () => {
    expect(clonesLack(has({ ice: 2, co2: 8, hydrogen: 1000 }))).toEqual({ ice: 3, co2: 0, hydrogen: 4000 });
    expect(clonesLack(has({ ice: 7, co2: 0 }))).toEqual({ ice: 0, co2: 8, hydrogen: 0 });
    expect(clonesLack({ ...EMPTY, full: 1 })).toEqual({ ice: 0, co2: 0, hydrogen: 0 });
  });
});

describe('in words', () => {
  it('a vat says how many it is ready for, or what it needs', () => {
    expect(readyWords(has())).toBe('Ready for 1 clone');
    expect(readyWords(has({ ice: 10, co2: 16, hydrogen: 10_000 }))).toBe('Ready for 2 clones');
    expect(readyWords(has({ co2: 0 }))).toBe('Needs 8 CO₂');
    expect(readyWords(EMPTY)).toBe('Needs 5 ice, 8 CO₂ and 5 kWh of hydrogen');
    expect(readyWords(NO_VAT)).toBe('No clone vat');
  });

  it('what is lacking never looks like less than it is', () => {
    expect(amounts({ ice: 0, co2: 0, hydrogen: 2410 })).toBe('2.5 kWh of hydrogen');
    expect(amounts({ ice: 0, co2: 0, hydrogen: 1 })).toBe('0.1 kWh of hydrogen');
    expect(amounts({ ice: 0, co2: 0, hydrogen: 0 })).toBe('');
    expect(amounts({ ice: 1, co2: 0, hydrogen: 5000 })).toBe('1 ice and 5 kWh of hydrogen');
  });
});

it('🧬 out of a quad vat one takes less of everything, and its station makes as many more', () => {
  for (const what of ['ice', 'co2', 'hydrogen'] as const) expect(QUAD_TAKES[what]).toBeLessThan(CLONE_TAKES[what] / 2);
  const plenty = { ice: 40, co2: 40, hydrogen: 40_000 };
  expect([clonesIn(has(plenty)), clonesIn(has({ ...plenty, quad: true }))]).toEqual([5, 20]);
  const short = has({ ice: 1, co2: 0, hydrogen: 500, quad: true });
  expect([clonesIn(short), clonesLack(short), readyWords(short)]).toEqual([0, { ice: 0, co2: 1, hydrogen: 1500 }, 'Needs 1 CO₂ and 1.5 kWh of hydrogen']);
  expect(terms({ stores: short })).toBe('short');
  expect(terms({ stores: has({ ice: 1, co2: 1, hydrogen: 2000, quad: true }) })).toBe('paid');
});
