/**
 * 🫧 How many players are here, and the air as last worked out (airState.ts).
 */
import { beforeEach, expect, it } from 'vitest';
import { COUNTS, airHere, countPlayers, leaveAir, playersHere, setAirHere } from './airState';

const count = (...of: number[]): void => of.forEach(countPlayers);

beforeEach(leaveAir);

it('somebody is here, whoever that is', () => {
  expect(playersHere()).toBe(1);
  expect(airHere()).toBeNull();
});

it('the first count holds at once', () => {
  count(4);
  expect(playersHere()).toBe(4);
});

it('somebody walking through is no crowd, and a link that drops for a moment sends nobody away', () => {
  count(2, 2, 2, 2, 2, 2, 2, 2, 2, 3, 3, 3);
  expect(playersHere()).toBe(2);
  leaveAir();
  count(5, 5, 5, 5, 5, 5, 5, 5, 5, 1, 1, 1);
  expect(playersHere()).toBe(5);
});

it('who stays is counted within some seconds, and so is who goes', () => {
  count(...Array<number>(COUNTS).fill(2), 3, 3, 3, 3, 3);
  expect(playersHere()).toBe(3);
  count(1, 1, 1, 1, 1);
  expect(playersHere()).toBe(1);
});

it('one who comes in on the heels of the first count is not held up by it', () => {
  // (One's own game is there first, and the others are heard of a second later.)
  count(1, 4, 4, 4);
  expect(playersHere()).toBe(4);
});

it('the next room starts anew', () => {
  count(6, 6, 6);
  setAirHere({ players: 6, enoughFor: 2, builtIn: 2, oxygen: 0, scrubs: 0, lack: 4, takes: 8000 });
  leaveAir();
  expect(playersHere()).toBe(1);
  expect(airHere()).toBeNull();
});
