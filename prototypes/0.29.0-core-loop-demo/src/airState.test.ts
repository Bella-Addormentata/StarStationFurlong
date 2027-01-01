/**
 * 🫧 How many players are here, and the air as last worked out (airState.ts).
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeEach, expect, it } from 'vitest';
import { COUNTS, COUNTS_NEEDED, airHere, airNow, countPlayers, leaveAir, onlyStay, playersHere, setAirHere, setAirLook, stationHeard } from './airState';
import type { AirHere } from './stationAir';

const count = (...of: number[]): void => of.forEach(countPlayers);
const times = (many: number, n: number): number[] => Array<number>(many).fill(n);
const crowd: AirHere = { players: 6, here: 6, modules: 1, enoughFor: 2, builtIn: 2, plants: 0, machines: 0, lack: 4, scarcer: null, takes: 8000, takesHere: 8000 };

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
  setAirHere(crowd);
  leaveAir();
  expect(playersHere()).toBe(1);
  expect(airHere()).toBeNull();
});

it('is worked out at once for whoever asks for it as it is now', () => {
  setAirHere(crowd);
  const less = { ...crowd, players: 5 };
  setAirLook(() => setAirHere(less));
  expect(airHere()).toBe(crowd);
  expect(airNow()).toBe(less);
  expect(airHere()).toBe(less);
  // main.ts does it as it does every few seconds, but counts nobody a second time.
  const main = readFileSync(fileURLToPath(new URL('./main.ts', import.meta.url)), 'utf8');
  expect(main).toContain('\nsetAirLook(() => tendPower(true));\n');
  const tend = main.slice(main.indexOf('function tendPower(atOnce = false): void {'), main.indexOf('setAirLook('));
  expect(tend).toContain('if (!atOnce) countPlayers(');
  expect(tend).toContain('} else if (!atOnce && ++powerBeat % 3 !== 0) return;');
});

it('what it was worked out of is there with it, and gone with the room', () => {
  expect(stationHeard()).toBeNull();
  setAirHere(crowd, {});
  expect(stationHeard()).toEqual({});
  leaveAir();
  expect(stationHeard()).toBeNull();
});
