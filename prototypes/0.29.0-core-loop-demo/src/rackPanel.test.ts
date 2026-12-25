// rackPanel.ts tests: what the panel at a rack says of its bays, and its buttons.

import { describe, expect, it } from 'vitest';
import type { Held } from './arms';
import type { Crate } from './crates';
import { noOre, oreOf } from './ore';
import { rackPanelHtml } from './rackPanel';
import type { RackState } from './rackPanel';

const [ann, bo] = [{ key: 'ann-key', name: 'Ann' }, { key: 'bo-key', name: 'Bo <b>' }];
const crate = (over: Partial<Crate> = {}): Crate => ({ id: 'crate-a', label: { by: ann, at: 1, opens: [] }, ore: noOre(), owes: noOre(), stands: true, ...over });
const html = (over: Partial<RackState> = {}): string => rackPanelHtml({ crates: new Map(), me: ann.key, held: null, why: null, refused: '', ...over });
const words = (over?: Partial<RackState>): string => html(over).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const buttons = (over?: Partial<RackState>): string[] => [...html(over).matchAll(/data-press="([^"]*)"/g)].map(([, what]) => what);
const held: Held = { kind: 'cargo-crate', crate: { label: { by: bo, at: 1, opens: [] }, ore: oreOf({ iron: 7 }) } };

describe('the panel at a rack', () => {
  it('has a line for each bay: whose crate is in it and how full that is, or room for a new one', () => {
    const crates = new Map<number, Crate | null>([[3, crate({ label: { by: bo, at: 1, opens: [] }, ore: oreOf({ ice: 48 }) })], [0, crate()]]);
    expect(words()).toMatch(/^🏬 RACK Four crates stand in it, and take no floor\. .* BAY 1 free NEW CRATE BAY 2 free NEW CRATE BAY 3 free NEW CRATE BAY 4 free NEW CRATE$/);
    expect(words({ crates })).toMatch(/ BAY 1 YOUR CRATE empty GO TO IT BAY 2 free NEW CRATE BAY 3 free NEW CRATE BAY 4 BO &lt;B&gt;’S CRATE 48 \/ 50 GO TO IT$/);
    expect(buttons({ crates })).toEqual(['go:0', 'new:1', 'new:2', 'go:3']);
  });

  it('knows of a crate that nothing says whose it is, and of those on top', () => {
    const crates = new Map([[5, crate()], [1, null], [4, crate({ ore: oreOf({ ice: 1 }) })]]);
    expect(words({ crates })).toMatch(/ BAY 1 free NEW CRATE BAY 2 A CRATE GO TO IT BAY 3 free NEW CRATE BAY 4 free NEW CRATE ON TOP YOUR CRATE 1 \/ 50 GO TO IT ON TOP YOUR CRATE empty GO TO IT$/);
    expect(buttons({ crates })).toEqual(['new:0', 'go:1', 'new:2', 'new:3', 'go:4', 'go:5']);
  });

  it('takes the crate that the player brought in place of a new one, in their arms or on a jack', () => {
    const crates = new Map([[0, crate()]]);
    expect(words({ crates, held })).toMatch(/^🏬 RACK ✋ In your arms: a crate with 7 iron ore\. BAY 1 .* BAY 2 free PUT IT HERE/);
    expect(buttons({ crates, held })).toEqual(['go:0', 'put:1', 'put:2', 'put:3']);
    const jack: Held = { kind: 'pallet-jack', load: held };
    expect([words({ held: jack }), buttons({ held: jack })]).toEqual([expect.stringContaining('🛒 On your pallet jack: a crate with 7 iron ore.'), ['put:0', 'put:1', 'put:2', 'put:3']]);
    // Nothing else goes in: with that a new one can be had.
    for (const other of [{ kind: 'parasol' }, { kind: 'pallet-jack' }, { kind: 'pallet-jack', load: { kind: 'sofa-back' } }] as Held[]) expect(buttons({ held: other, why: 'empty' })).toEqual(['new:0', 'new:1', 'new:2', 'new:3']);
  });

  it('says why that can not be put in, and why nothing came of a button', () => {
    expect([words({ held, why: 'load' }), buttons({ held, why: 'load' })]).toEqual([expect.stringMatching(/iron ore\. The ship cannot carry what is in this crate\. BAY 1 free BAY 2/), []]);
    expect(words({ why: 'empty' })).not.toContain('nothing in your arms');
    expect(words({ refused: 'Somebody else was faster.' })).toMatch(/NEW CRATE Somebody else was faster\.$/);
  });
});
