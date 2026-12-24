/**
 * ⚡ Power in words, and the one warning there is (powerPanel.ts).
 */
import { describe, expect, it } from 'vitest';
import { modulePower } from './power';
import { LOW_POWER, POWER_RED, powerSectionHtml, screenPower, shoreText } from './powerPanel';
import type { GridPower, ShoreLink } from './stationPower';

const own = modulePower({ cols: 2, rows: 2 }, ['slot-machine', 'slot-machine'], 0);
const link = (over: Partial<ShoreLink>): ShoreLink =>
  ({ here: { roomId: 'hub', doorId: 'e' }, far: { roomId: 'ship', name: 'Ship' }, state: 'on', comes: 0, ...over });
const grid = (over: Partial<GridPower> = {}): GridPower =>
  ({ modules: [{ roomId: 'hub', name: 'Hub', news: { use: own.use, make: own.make } }], use: own.use, make: own.make, shore: [], comes: 0, short: 0, ...over });
const text = (html: string): string => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

it('a module with enough: what it uses and makes, and no word of a warning', () => {
  const html = powerSectionHtml(own, grid(), 'hub', false);
  expect(text(html)).toBe('USES 6.6 kW: air 4 kW, lights 2 kW, 2 × slot machine 0.6 kW MAKES 16 kW: power cell 16 kW');
  expect(html).not.toContain(POWER_RED);
});

it('LOW POWER in red, with how much is lacking and what helps', () => {
  const html = powerSectionHtml(own, grid({ short: 3000 }), 'hub', true);
  expect(html).toContain(`color:${POWER_RED};">${LOW_POWER}</div>`);
  expect(text(html)).toMatch(/^LOW POWER 3 kW more is needed\./);
});

it('the modules it shares with, and what goes over the docks', () => {
  const shared = grid({
    modules: [{ roomId: 'hub', name: 'Hub', news: { use: 6000, make: 16000 } }, { roomId: 'lab', name: 'Lab', news: null }],
    shore: [link({ comes: -2500 }), link({ here: { roomId: 'lab', doorId: 'n' }, far: { roomId: 'tug', name: 'Tug' }, state: 'offThere' })],
  });
  const words = text(powerSectionHtml(own, shared, 'hub', false));
  expect(words).toContain('SHARED BY 2 MODULES');
  expect(words).toContain('Hub (here): uses 6 kW, makes 16 kW');
  expect(words).toContain('Lab: nothing heard yet');
  expect(words).toContain('SHORE POWER Ship: 2.5 kW goes out');
  expect(words).toContain('SHORE POWER Tug at Lab: switched off at the other side');
});

it('a name is only ever a name', () => {
  const html = powerSectionHtml(own, grid({
    modules: ['hub', 'lab'].map((roomId) => ({ roomId, name: '<img src=x onerror=alert(1)>', news: null })), shore: [link({ far: { roomId: 'x', name: '<b>' } })],
  }), 'hub', false);
  expect(html).not.toContain('<img');
  expect(html).toContain('&lt;b&gt;');
});

describe('what goes over a dock', () => {
  it.each([
    [link({ comes: 3000 }), '3 kW comes in'], [link({ comes: -500 }), '0.5 kW goes out'], [link({}), 'joined, nothing needed now'],
    [link({ state: 'offHere' }), 'switched off here'], [link({ state: 'offThere' }), 'switched off at the other side'],
    [link({ state: 'unheard' }), 'joined, nothing known of the other side yet'],
  ])('%j', (is, said) => expect(shoreText(is)).toBe(said));
});

it("the computer's own screen: the grid's, or what is lacking", () => {
  expect(screenPower(null, false)).toBeUndefined();
  expect(screenPower(grid({ comes: -1000 }), false)).toEqual({ low: false, text: '6.6 kW OF 16 kW' });
  expect(screenPower(grid({ use: 20000, comes: 4000 }), false)).toEqual({ low: false, text: '20 kW OF 20 kW' });
  expect(screenPower(grid({ short: 3200 }), true)).toEqual({ low: true, text: '3.2 kW MORE NEEDED' });
});
