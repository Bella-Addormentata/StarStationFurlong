/**
 * 🫧 Air in words, and its warning (airPanel.ts).
 */
import { expect, it } from 'vitest';
import { AIR_LOW, airSectionHtml, screenAir } from './airPanel';
import { POWER_RED } from './powerPanel';
import type { AirHere, Co2Here } from './stationAir';

const air = (over: Partial<AirHere> = {}): AirHere =>
  ({ players: 1, here: 1, modules: 1, enoughFor: 2, builtIn: 2, plants: 0, machines: 0, lack: 0, scarcer: null, takes: 0, takesHere: 0, ...over });
const text = (html: string): string => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

it('nothing while it is not known', () => {
  expect(airSectionHtml(null)).toBe('');
  expect(screenAir(null)).toBeUndefined();
});

it('enough: how many it is for, how many are here and where it comes from, and no word of a warning', () => {
  expect(text(airSectionHtml(air()))).toBe('AIR for 2 players, 1 is here. The module comes with air for 2.');
  expect(text(airSectionHtml(air({ players: 5, here: 5, enoughFor: 6, machines: 4, takes: 2250 }))))
    .toBe('AIR for 6 players, 5 are here. The module comes with air for 2, the machines make it for 4 more.');
  expect(airSectionHtml(air({ players: 5, enoughFor: 6 }))).not.toContain(POWER_RED);
  expect(screenAir(air())).toEqual({ low: false, text: 'FOR 2, 1 ABOARD' });
});

it('plants have a word of their own', () => {
  expect(text(airSectionHtml(air({ players: 3, here: 3, enoughFor: 8, plants: 2, machines: 4 }))))
    .toBe('AIR for 8 players, 3 are here. The module comes with air for 2, the plants make it for 2 more, the machines make it for 4 more.');
});

it("a station's modules share it, and so do those at its docks", () => {
  const station = air({ players: 5, here: 3, modules: 9, enoughFor: 22, builtIn: 18, machines: 4 });
  expect(text(airSectionHtml(station)))
    .toBe('AIR for 22 players, 5 are aboard, 3 in this module. The 9 modules that share it come with air for 18, the machines make it for 4 more.');
  expect(text(airSectionHtml(air({ ...station, enoughFor: 24 })))).toContain('for 4 more, air for 2 comes over a dock.');
  expect(text(airSectionHtml(air({ ...station, enoughFor: 19 })))).toContain('for 4 more, air for 3 goes out over a dock.');
});

it('AIR LOW in red, what it does, that it harms nobody, and what helps', () => {
  const short = air({ players: 4, here: 4, lack: 2, takes: 4000 });
  const html = airSectionHtml(short);
  expect(html).toContain(`color:${POWER_RED};">${AIR_LOW}</div>`);
  expect(text(html)).toMatch(/^AIR LOW Nobody is harmed\. With 2 too many aboard, life support works harder: it takes 4 kW more for the crowd, and gets that before anything else does\. An electrolysis machine and an air scrubber together/);
  expect(text(html)).toContain('AIR for 2 players, 4 are here.');
  expect(screenAir(short)).toEqual({ low: true, text: 'FOR 2, 4 ABOARD' });
});

it('with more of one of the two machines it says which is missing, also while there is air enough', () => {
  expect(text(airSectionHtml(air({ scarcer: 'scrubs' })))).toBe(
    'AIR for 2 players, 1 is here. The module comes with air for 2. The machines make oxygen for more players than the air scrubbers take the carbon of, and that alone does nothing for the air: add a scrubber.');
  const short = { players: 4, here: 4, lack: 2, takes: 4000 };
  expect(text(airSectionHtml(air({ ...short, scarcer: 'scrubs' })))).toMatch(/that alone does nothing for the air: add a scrubber\. AIR for 2 players, 4 are here\. The module comes with air for 2\.$/);
  expect(text(airSectionHtml(air({ ...short, scarcer: 'oxygen' })))).toContain('The air scrubbers take the carbon of more players than the machines make oxygen for, and that alone does nothing for the air: add an electrolysis machine.');
});

const co2 = (over: Partial<Co2Here> = {}): Co2Here => ({ rooms: [], tanks: [], held: 12_000, hold: 48_000, scrubs: 4, rate: 1000, ...over });

it('🌫️ how much CO₂ is in the tanks, and who fills them', () => {
  const says = (over: Partial<AirHere>, gas: Partial<Co2Here> = {}) => /CO₂ (?!.*AIR).*/.exec(text(airSectionHtml(air({ enoughFor: 6, machines: 4, ...over, co2: co2(gas) }))))?.[0];
  expect(says({})).toBe('CO₂ 12 of 48 is in the tanks. The air scrubbers put in what the one player aboard breathes out: 1 an hour.');
  expect(says({ players: 3, here: 3 }, { held: 999, rate: 3000 })).toBe('CO₂ 0 of 48 is in the tanks. The air scrubbers put in what the 3 players aboard breathe out: 3 an hour.');
  expect(says({ players: 4, here: 4 }, { rate: 4000 })).toContain('put in what the 4 players aboard breathe out: 4 an hour.');
  expect(says({ players: 6, here: 6 }, { rate: 4000 })).toContain('put in what 4 of the 6 aboard breathe out: 4 an hour.');
  expect(says({}, { held: 1_440_000, hold: 1_440_000, rate: 0 })).toBe('CO₂ 1,440 of 1,440 is in the tanks. No more goes in.');
  expect(says({}, { held: 0, scrubs: 0, rate: 0 })).toBe('CO₂ 0 of 48 is in the tanks. An air scrubber fills them with what the players aboard breathe out, and there is none.');
});

it('🌫️ and no word of it without a tank for it', () => {
  expect(airSectionHtml(air({ players: 5, enoughFor: 6 }))).not.toContain('CO₂');
});
