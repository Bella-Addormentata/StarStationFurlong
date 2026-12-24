/**
 * 🫧 What the panel of an electrolysis machine says (electrolysisPanel.ts).
 */
import { expect, it } from 'vitest';
import { electrolysisPanelHtml, type ElectrolysisState } from './electrolysisPanel';
import { meltRefusal } from './waterPanel';

const NOW = Date.UTC(2026, 11, 28);
const html = (over: Partial<ElectrolysisState>, now = NOW): string => electrolysisPanelHtml({ fuel: 100, capacity: 600, ice: 0, last: 0, ...over }, now);
/** What it says between its first line and its last. */
const words = (over: Partial<ElectrolysisState>, now = NOW): string => {
  const all = html(over, now).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  const [, says] = /^🫧 ELECTROLYSIS MACHINE It splits the water of ice into hydrogen and oxygen, which together are rocket fuel: 20 out of each ice\. (.*) It makes air too, with an air scrubber on the station, and keeps hydrogen for a fuel cell while there is power to spare\.$/.exec(all)!;
  return says;
};

it('says how full the tanks are and what the ice in the pack makes', () => {
  expect(words({ ice: 12 })).toBe('FUEL 100 of 600 PUT IN 12 ICE FOR 240 FUEL');
  expect(html({ ice: 12 })).toMatch(/width:16\.7%.*data-press/s);
  expect(words({ ice: 50, capacity: 9600, fuel: 8900 })).toBe('FUEL 8,900 of 9,600 PUT IN 35 ICE FOR 700 FUEL');
});

it('without ice it says how much there could be, and where it is dug', () => {
  expect(words({})).toBe('FUEL 100 of 600 25 ice would fill the tanks. It is dug at the Silent Ring. Bring it here in your pack.');
  expect(html({})).not.toContain('data-press');
});

it('says that what REFUEL gives is free', () => {
  expect(words({ fuel: 35, ice: 1 })).toBe('FUEL 35 of 600 REFUEL at the helm first: it is free up to 100. PUT IN 1 ICE FOR 20 FUEL');
  expect(words({ fuel: 35, ice: 1, capacity: 100 })).toBe('FUEL 35 of 100 REFUEL at the helm fills the tanks for free. PUT IN 1 ICE FOR 20 FUEL');
  // Before there was ice to dig it gave all of it.
  expect(words({ ice: 1 }, Date.UTC(2026, 11, 26))).toContain('REFUEL at the helm fills the tanks for free.');
});

it('has no button where nothing fits', () => {
  expect(words({ fuel: 600, ice: 5 })).toBe('FUEL 600 of 600 The tanks are full.');
  expect(words({ fuel: 590, ice: 5 })).toBe('FUEL 590 of 600 The tanks have no room for another ice.');
  expect(html({ fuel: 590, ice: 5 })).not.toContain('data-press');
  expect(words({ capacity: 0, fuel: 0, ice: 5 })).toBe('There is no fuel tank in this module for it to fill.');
});

it('says what came of the last try', () => {
  expect(words({ fuel: 340, last: 12 })).toBe('FUEL 340 of 600 12 ice went in: 240 fuel. 13 ice would fill the tanks. It is dug at the Silent Ring. Bring it here in your pack.');
  expect(words({ ice: 2, last: meltRefusal('unsaved') })).toBe('FUEL 100 of 600 Your pack cannot be saved in this browser, so the ice stays in it. PUT IN 2 ICE FOR 40 FUEL');
});
