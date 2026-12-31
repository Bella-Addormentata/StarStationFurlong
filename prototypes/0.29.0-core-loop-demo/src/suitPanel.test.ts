/** 👩‍🚀 What a SUIT STAND says (suitPanel.ts). */
import { expect, it } from 'vitest';
import type { SuitPart } from './suit';
import { suitPanelHtml, type StandState } from './suitPanel';
import { layerOf, wholeSuit } from './suitTestKit';

const ann = { key: 'ann-key', name: '<Ann>' };
const all = wholeSuit(ann, 0.15);
const state = (more: Partial<StandState> = {}): StandState => ({
  on: new Map(), mayTake: new Set(), boxes: [], air: 450, gas: 0, hydrogen: null, fillTakes: 1000, wearer: null, whyNotIn: null, whyNotFilled: null, lets: false, mayLend: true, refused: '', picture: () => 'pic.png', ...more,
});
const says = (more?: Partial<StandState>): string => suitPanelHtml(state(more)).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
const presses = (more?: Partial<StandState>): string[] => [...suitPanelHtml(state(more)).matchAll(/data-press="([^"]*)"/g)].map(([, what]) => what);

it('says where each part comes from', () => {
  expect(says()).toMatch(/0 of its 6 parts are on it\..*Cooling suit .* It is cut and sewn at a SEWING BENCH, by hand\..*Space helmet It is made at a WORKBENCH: ASSEMBLY 60 or more/);
  expect(presses()).toEqual(['lend']);
});

it('hangs on what is here, once there is something under it', () => {
  const box = (id: string, part: SuitPart, broken = false) => ({ id, part, broken, garment: null });
  expect(presses({ boxes: [box('c1', 'cooling'), box('c2', 'pressure')] })).toEqual(['on:c1', 'lend']);
  expect(says({ boxes: [box('c2', 'pressure')] })).toContain('goes on once there is a cooling suit under it');
  expect(presses({ on: new Map([['cooling', layerOf('cooling', ann)]]), mayTake: new Set(['cooling']), boxes: [box('', 'pressure')] })).toEqual(['off:cooling', 'on:', 'lend']);
  expect(says({ boxes: [box('c1', 'cooling', true)] })).toMatch(/REPAIR|repair/);
});

it('lets one in once it is whole, and says how long its air lasts', () => {
  expect(says({ on: all })).toMatch(/A whole space suit.*GET INTO IT.*The air in it lasts 7 min 30 s/);
  expect(says({ on: all })).toContain('&lt;Ann&gt;');
  expect(says({ on: all })).toContain('75% tight');
  expect(presses({ on: all })).toEqual(['in', 'fill', 'lend']);
  expect(presses({ on: all, wearer: '' })).toContain('out');
  expect([says({ on: all, wearer: 'Bo' }).includes('Bo is in it now.'), presses({ on: all, wearer: 'Bo', mayTake: new Set(all.keys()) }).some((what) => what.startsWith('off') || what === 'in')]).toEqual([true, false]);
  expect(says({ on: all, whyNotIn: 'arms' })).toContain('Put down what you have in your arms first.');
});

it('says what there is to fill it with', () => {
  expect(says({ on: all, gas: 0.5 })).toContain('50% · 2 min of thrust');
  expect(says({ on: all, fillTakes: 500 })).toContain('FILL IT UP: 0.5 kWh');
  expect(says({ on: all, whyNotFilled: 'gas' })).toContain('an ELECTROLYSIS MACHINE has some');
  expect(says({ on: all, whyNotFilled: 'gas', hydrogen: 40 })).toContain('They have 0.0 kWh now.');
  expect(presses({ on: all, whyNotFilled: 'full' })).toEqual(['in', 'lend']);
});
