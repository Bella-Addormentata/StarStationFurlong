/**
 * 🫧 Air in words, and its warning (airPanel.ts).
 */
import { expect, it } from 'vitest';
import { AIR_LOW, airSectionHtml, screenAir } from './airPanel';
import { POWER_RED } from './powerPanel';
import type { AirHere } from './stationAir';

const air = (over: Partial<AirHere> = {}): AirHere => ({ players: 1, enoughFor: 2, builtIn: 2, oxygen: 0, scrubs: 0, lack: 0, takes: 0, ...over });
const text = (html: string): string => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

it('nothing while it is not known', () => {
  expect(airSectionHtml(null)).toBe('');
  expect(screenAir(null)).toBeUndefined();
});

it('enough: how many it is for and how many are here, and no word of a warning', () => {
  expect(text(airSectionHtml(air()))).toBe('AIR for 2 players, 1 is here. The module itself has air for 2.');
  expect(text(airSectionHtml(air({ players: 5, enoughFor: 6, oxygen: 4, scrubs: 8, takes: 2250 }))))
    .toBe('AIR for 6 players, 5 are here. The module itself has air for 2, the machines for 4 more.');
  // (A ship without any, at a station that has them.)
  expect(text(airSectionHtml(air({ players: 5, enoughFor: 5, takes: 2250 })))).toContain('The module itself has air for 2, the machines for 3 more.');
  expect(airSectionHtml(air({ players: 5, enoughFor: 6 }))).not.toContain(POWER_RED);
  expect(screenAir(air())).toEqual({ low: false, text: 'FOR 2, 1 HERE' });
});

it('AIR LOW in red, what it does, that it harms nobody, and what helps', () => {
  const short = air({ players: 4, lack: 2, takes: 4000 });
  const html = airSectionHtml(short);
  expect(html).toContain(`color:${POWER_RED};">${AIR_LOW}</div>`);
  expect(text(html)).toMatch(/^AIR LOW Nobody is harmed: for the 2 too many, life support works harder\. It takes 4 kW more and gets that before anything else does\. An electrolysis machine and an air scrubber together/);
  expect(text(html)).toContain('AIR for 2 players, 4 are here.');
  expect(screenAir(short)).toEqual({ low: true, text: 'FOR 2, 4 HERE' });
});

it('with one of the two machines it says which is missing', () => {
  const short = { players: 4, lack: 2, takes: 4000 };
  expect(text(airSectionHtml(air({ ...short, oxygen: 4 })))).toContain('Your electrolysis machine needs an air scrubber to go with it.');
  expect(text(airSectionHtml(air({ ...short, scrubs: 4 })))).toContain('Your air scrubber needs an electrolysis machine to go with it.');
});
