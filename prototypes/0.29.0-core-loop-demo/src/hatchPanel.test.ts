/** 🚪 What an AIRLOCK HATCH says (hatchPanel.ts). */
import { expect, it } from 'vitest';
import { hatchPanelHtml, notPumpedWords, type HatchPanel } from './hatchPanel';

const open: HatchPanel = { phase: 'space', air: 0, left: 0, whyNot: null, suit: { air: 600, gas: 1 }, arms: false, away: null, line: 'rope' };
const panel = (as: Partial<HatchPanel> = {}): string => hatchPanelHtml({ ...open, ...as });
const pressesOf = (html: string): string[] => [...html.matchAll(/data-(?:press|act|do)="([^"]+)"/g)].map(([, what]) => what);

it('pumps the air out, lets it in again, and lets somebody in a suit out', () => {
  expect(pressesOf(panel({ phase: 'air', air: 1 }))).toEqual(['out']);
  expect(pressesOf(panel({ phase: 'pumping', air: 0.5, left: 10 }))).toEqual(['in']);
  expect(panel({ phase: 'pumping', air: 0.5, left: 10 })).toContain('10 s');
  expect(pressesOf(panel())).toEqual(['in', 'line:rope', 'line:hose', 'line:free', 'go']);
  expect(pressesOf(panel({ suit: null }))).toEqual(['in']);
  expect(pressesOf(panel({ phase: 'filling', air: 0.2, left: 8 }))).toEqual(['out']);
});

it('says why somebody can’t go out, and still lets the air in', () => {
  for (const as of [{ arms: true }, { away: 'moon' }, { away: 'flying' }, { line: 'free', suit: { air: 600, gas: 0 } }] as const) {
    expect(pressesOf(panel(as))).toEqual(['in', 'line:rope', 'line:hose', 'line:free']);
  }
  // With nothing to burn one can still go on a rope.
  expect(pressesOf(panel({ suit: { air: 600, gas: 0 } }))).toContain('go');
});

it('says why the pumps don’t run', () => {
  expect(pressesOf(panel({ phase: 'air', air: 1, whyNot: 'big' }))).toEqual([]);
  expect(notPumpedWords('big')).toContain('6 × 6 m');
  expect(notPumpedWords({ without: [''] })).toMatch(/^You need a space suit on/);
  expect(notPumpedWords({ without: ['Bo'] })).toBe('Bo has no space suit on.');
  expect(notPumpedWords({ without: ['', 'Bo', 'Cy', 'Di'] })).toContain('Bo, Cy and Di have no space suit on.');
  expect(panel({ phase: 'air', air: 1, whyNot: { without: ['<b>Bo'] } })).not.toContain('<b>Bo');
});
