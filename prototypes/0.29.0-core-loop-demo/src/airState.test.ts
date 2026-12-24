/**
 * 🫧 How many players are here, and the air as last worked out (airState.ts).
 */
import { beforeEach, expect, it } from 'vitest';
import { COUNTS, COUNTS_NEEDED, airHere, countPlayers, leaveAir, onlyStay, playersHere, setAirHere } from './airState';

const count = (...of: number[]): void => of.forEach(countPlayers);
const times = (many: number, n: number): number[] => Array<number>(many).fill(n);

beforeEach(leaveAir);

it('until they have been counted, as many as the station last heard, and oneself at least', () => {
  expect(airHere()).toBeNull();
  // (One's own game is there first, and the others are heard of a second later.)
  count(1, 4, 4, 4);
  expect(playersHere()).toBe(1);
  expect(playersHere(3)).toBe(3);
  count(4);
  expect(playersHere(3)).toBe(4);
});

it('somebody walking through is no crowd, and a link that drops for a moment sends nobody away', () => {
  count(...times(COUNTS, 2), 3, 3, 3);
  expect(playersHere()).toBe(2);
  leaveAir();
  count(...times(COUNTS, 5), 1, 1, 1);
  expect(playersHere()).toBe(5);
});

it('who stays is counted within some seconds, and so is who goes', () => {
  count(...times(COUNTS, 2), 3, 3, 3, 3, 3);
  expect(playersHere()).toBe(3);
  count(1, 1, 1, 1, 1);
  expect(playersHere()).toBe(1);
});

it('one who leaves counts those that stay, nobody too, whatever was counted or heard before', () => {
  count(...times(COUNTS, 2));
  onlyStay(1);
  expect(playersHere(2)).toBe(1);
  onlyStay(0);
  expect(playersHere(2)).toBe(0);
  leaveAir();
  count(6);
  onlyStay(0);
  expect(playersHere(6)).toBe(0);
});

it('the next room starts anew', () => {
  count(...times(COUNTS_NEEDED, 6));
  setAirHere({ players: 6, here: 6, modules: 1, enoughFor: 2, builtIn: 2, plants: 0, machines: 0, lack: 4, scarcer: null, takes: 8000, takesHere: 8000 });
  leaveAir();
  expect(playersHere()).toBe(1);
  expect(airHere()).toBeNull();
});
