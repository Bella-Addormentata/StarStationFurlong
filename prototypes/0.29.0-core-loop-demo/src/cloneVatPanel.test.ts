/**
 * 🧬 What the panel of a clone vat says of the clones it can make (cloneVatPanel.ts).
 */
import { expect, it } from 'vitest';
import { cloneDayWords, type CloneStores } from './cloneCost';
import { vatNoticeHtml, vatStockHtml, type VatStock } from './cloneVatPanel';

const stores = (over: Partial<CloneStores> = {}): CloneStores => ({ vats: 1, full: 0, ice: 5, co2: 8, hydrogen: 5000, ...over });
const stock = (over: Partial<VatStock> = {}): VatStock => ({ free: false, stores: stores(), tanks: { co2: true, hydrogen: true }, wants: 0, ice: 0, refused: '', price: '', ...over });
const words = (over: Partial<VatStock> = {}): string => vatStockHtml(stock(over)).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const TAKES = "Whoever beams here has their clone made of 5 ice, 8 CO₂ and 5 kWh of hydrogen, out of what the station's modules share. Who starts the game here wakes up for free.";

it('ready, it says for how many, and what there is of each', () => {
  expect(words()).toBe(`Ready for 1 clone WATER 5 ice, for 1 CO₂ 8, for 1 HYDROGEN 5 kWh, for 1 ${TAKES}`);
  expect(words({ stores: stores({ ice: 12, co2: 20, hydrogen: 14_990 }) })).toBe(`Ready for 2 clones WATER 12 ice, for 2 CO₂ 20, for 2 HYDROGEN 14.9 kWh, for 2 ${TAKES}`);
});

it('short of something, it says of what, and where that comes from', () => {
  expect(words({ stores: stores({ co2: 3 }) })).toBe(`Needs 5 CO₂ WATER 5 ice, for 1 CO₂ 3 of 8 HYDROGEN 5 kWh, for 1 The CO₂ tanks outside fill with what the players aboard breathe out, where there is an air scrubber, and with CO₂ ice, which is dug at the Silent Ring. ${TAKES}`);
  expect(words({ stores: stores({ hydrogen: 1250 }) })).toContain('Needs 3.8 kWh of hydrogen');
  expect(words({ stores: stores({ hydrogen: 1250 }) })).toContain('HYDROGEN 1.2 of 5 kWh The electrolysis machine makes hydrogen while there is power to spare.');
  expect(vatStockHtml(stock({ stores: stores({ co2: 2, ice: 0 }) }))).toMatch(/width:0\.0%.*width:25\.0%.*width:100\.0%/s);
});

it('without the tanks and the ice, it says what it takes', () => {
  const none = words({ stores: stores({ ice: 0, co2: 0, hydrogen: 0 }), tanks: { co2: false, hydrogen: false }, wants: 5 });
  expect(none).toContain('Needs 5 ice, 8 CO₂ and 5 kWh of hydrogen');
  expect(none).toContain('Ice is dug at the Silent Ring. Bring it here in your pack. It takes a CO₂ tank outside, which fills with what the players aboard breathe out, where there is an air scrubber, and with CO₂ ice, which is dug at the Silent Ring. It takes an electrolysis machine, which makes hydrogen while there is power to spare.');
});

it('with ice in the pack it has a button for as much as goes in, ready or not', () => {
  const short = { stores: stores({ ice: 2 }), wants: 3 };
  expect(words({ ...short, ice: 40 })).toContain('PUT IN 3 ICE');
  expect(words({ ...short, ice: 40 })).not.toContain('is dug');
  expect(words({ ...short, ice: 1 })).toContain('PUT IN 1 ICE');
  expect(words(short)).toContain('Ice is dug at the Silent Ring');
  expect(words({ ice: 40 })).not.toContain('PUT IN');
  expect(vatStockHtml(stock({ ...short, ice: 40 }))).toContain('data-press="ice"');
  expect(words({ ...short, ice: 40, refused: 'Not now.' })).toContain('PUT IN 3 ICE Not now.');
});

it('🌫️ …and one for the CO₂ ice in it, for as much as the tanks here have room for', () => {
  expect(words({ thaws: 9 })).toContain('PUT IN 9 CO₂ ICE');
  expect(vatStockHtml(stock({ thaws: 9 }))).toContain('data-press="thaw"');
  for (const thaws of [0, undefined]) expect(words({ thaws })).not.toContain('PUT IN');
});

it('one that is full from before says that this takes nothing', () => {
  const before = { ice: 0, co2: 0, hydrogen: 0 };
  expect(words({ stores: stores({ ...before, full: 1 }) })).toContain('Ready for 1 clone');
  expect(words({ stores: stores({ ...before, full: 1 }) })).toContain('One vat stands full here from before: the first clone out of it takes nothing.');
  expect(words({ stores: stores({ full: 2 }) })).toContain('2 vats stand full here from before: the first clone out of each takes nothing.');
});

it('on the official station it says that clones are free, and nothing else', () => {
  for (const known of [null, stores()]) expect(words({ free: true, stores: known, ice: 40, wants: 5 })).toBe('Clones are free here, for everybody.');
  // (🌫️ But CO₂ ice goes into the tanks there as anywhere.)
  expect(words({ free: true, thaws: 3, refused: 'No.' })).toBe('Clones are free here, for everybody. PUT IN 3 CO₂ ICE No.');
});

it('while the room comes in it says nothing of what there is', () => {
  expect(words({ stores: null, ice: 40, wants: 5 })).toBe('What there is for clones here is still being counted.');
});

it('before the first day it says when that is, and what there is to get by then', () => {
  const notice = (co2: boolean, hydrogen: boolean): string => vatNoticeHtml('January 11', { co2, hydrogen }).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  const says = "From January 11 on a clone takes something. Whoever beams here then has theirs made of 5 ice, 8 CO₂ and 5 kWh of hydrogen, out of what the station's modules share. Each vat that stands by then is full for the first one. Who starts the game here wakes up for free, as ever.";
  expect(notice(true, true)).toBe(says);
  expect(notice(false, false)).toBe(`${says} It takes a CO₂ tank outside, which fills with what the players aboard breathe out, where there is an air scrubber, and with CO₂ ice, which is dug at the Silent Ring. It takes an electrolysis machine, which makes hydrogen while there is power to spare.`);
  // (By the clock of whoever reads it: that day begins at midnight in Greenwich.)
  expect(cloneDayWords(20_829)).toMatch(/^January 1[01](, \d\d:\d\d)?$/);
});

it('🧬 where a quad vat makes them, it goes by what one of those takes', () => {
  const quad = words({ stores: stores({ ice: 4, co2: 3, hydrogen: 9000, quad: true }) });
  expect(quad).toContain('Ready for 3 clones WATER 4 ice, for 4 CO₂ 3, for 3 HYDROGEN 9 kWh, for 4');
  expect(quad).toContain("has their clone made of 1 ice, 1 CO₂ and 2 kWh of hydrogen, out of what the station's modules share.");
  expect(vatNoticeHtml('January 11', { co2: true, hydrogen: true }, true)).toContain('made of 1 ice, 1 CO₂ and 2 kWh of hydrogen');
});
