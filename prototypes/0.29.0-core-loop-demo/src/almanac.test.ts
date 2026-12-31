/**
 * 🗓️ The almanac (almanac.ts): the weeks of a month as they are, and on them the days of the rare rocks that oreRocks.ts has.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { monthName, monthOf, monthsFrom, rareHeadline, rareIn, rareWords, stillToCome, weeksOf } from './almanac';
import { RARE_DAY, ROCK_DAY_MS, rareOn } from './oreRocks';

const JANUARY = monthOf(Date.UTC(2027, 0, 1));
afterEach(() => void vi.unstubAllEnvs());

it('a month is one by the clock of the rocks, and twelve can be printed', () => {
  expect([JANUARY, monthOf(Date.UTC(2027, 0, 1) - 1), monthOf(0)]).toEqual([57 * 12, 57 * 12 - 1, 0]);
  expect(monthsFrom(Date.UTC(2026, 11, 31)).map(monthName)).toEqual([
    'December 2026', 'January 2027', 'February 2027', 'March 2027', 'April 2027', 'May 2027', 'June 2027', 'July 2027', 'August 2027', 'September 2027', 'October 2027', 'November 2027',
  ]);
});
it('its weeks are whole, from Sunday on', () => {
  expect(weeksOf(JANUARY)).toEqual([[0, 0, 0, 0, 0, 1, 2], [3, 4, 5, 6, 7, 8, 9], [10, 11, 12, 13, 14, 15, 16], [17, 18, 19, 20, 21, 22, 23], [24, 25, 26, 27, 28, 29, 30], [31, 0, 0, 0, 0, 0, 0]]);
  // (One that fits just so, and a leap year's.)
  expect([weeksOf(JANUARY + 1).length, weeksOf(monthOf(Date.UTC(2026, 1, 1))).length, Math.max(...weeksOf(monthOf(Date.UTC(2028, 1, 1))).flat())]).toEqual([5, 4, 29]);
  for (let month = JANUARY; month < JANUARY + 60; month++) {
    const weeks = weeksOf(month);
    expect([weeks.every((week) => week.length === 7 && week.some((date) => date > 0)), weeks.flat().filter((date) => date > 0).map((date, i) => date - i).every((n) => n === 1)], monthName(month)).toEqual([true, true]);
  }
});
describe('the rare rocks', () => {
  it('are on the days that they are there, and none before there were any', () => {
    expect(rareIn(JANUARY)).toEqual([{ date: 5, ore: 'willemite', site: 'moon' }, { date: 13, ore: 'cobalt', site: 'ring' }, { date: 19, ore: 'gold', site: 'ring' }, { date: 22, ore: 'willemite', site: 'moon' }]);
    expect(rareIn(JANUARY - 1)).toEqual([]);
    // Every one of them is on some page.
    const year = Array.from({ length: 12 }, (_, i) => rareIn(JANUARY + i)).flat().length;
    expect(year).toBe(Array.from({ length: 365 }, (_, i) => rareOn(RARE_DAY + i)).filter(Boolean).length);
    expect(rareWords(rareIn(JANUARY)[2])).toBe('gold at the Silent Ring');
  });
  it('that are still to come are told by the clock of whoever asks', () => {
    vi.stubEnv('TZ', 'America/Chicago');
    const at = (date: number): string[] => stillToCome(JANUARY, Date.UTC(2027, 0, date, 12));
    expect(at(1)[0]).toBe('willemite on Half Crown from Jan 4, 18:00');
    expect([at(1).length, at(5)[0], at(6).length, at(23)]).toEqual([4, 'willemite on Half Crown until Jan 5, 18:00', 3, []]);
  });
  it('make a headline', () => {
    expect([rareHeadline(Date.UTC(2026, 11, 31)), rareHeadline(13 * ROCK_DAY_MS + Date.UTC(2027, 0, 1) - ROCK_DAY_MS + 5)]).toEqual(['Willemite on Half Crown on January 5', 'Cobalt ore at the Silent Ring today']);
  });
});
