// storesPanel.ts: what is said of a company's stores at a crate.

import { describe, expect, it } from 'vitest';
import { noOre, oreOf } from './ore';
import { allowedLines, didWords, givingPart, storesLines, storesWords } from './storesPanel';

const words = (html: string): string => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const ann = { key: 'ann-key', name: 'Ann' };

describe('what the player may take', () => {
  it('is said with what is left of it', () => {
    const says = (day: number, left: number): string => words(allowedLines('Acme <3', { day, left }));
    expect(says(Infinity, Infinity)).toBe('It belongs to the company Acme &lt;3, and you manage that: you can open it, and carry it.');
    expect(says(50, 50)).toBe('It belongs to the company Acme &lt;3. You can take 50 units out of its crates today.');
    expect(says(50, 1)).toBe('It belongs to the company Acme &lt;3. You can take 1 more of 50 units out of its crates today.');
    expect(says(50, 0)).toBe('It belongs to the company Acme &lt;3. You have taken the 50 units out of its crates that you can in a day. What you took counts for 24 hours.');
    expect(says(0, 0)).toBe('It belongs to the company Acme &lt;3. Its managers can open it, and whoever they let. You can put something in.');
    // What they can do, and what not any more, is in another colour each.
    const color = (day: number, left: number): string => /color:(#\w+)/.exec(allowedLines('Acme', { day, left }))![1];
    expect([color(Infinity, Infinity), color(5, 5)]).toEqual([color(5, 1), color(5, 1)]);
    expect(new Set([color(5, 5), color(5, 0), color(0, 0)]).size).toBe(3);
  });
});

describe('what somebody did', () => {
  const line = (did: 'in' | 'out' | 'put' | 'took', what = oreOf({ iron: 5 })) => ({ did, what, by: ann });

  it('is said of the crate in a rack', () => {
    expect((['in', 'out', 'put', 'took'] as const).map((did) => didWords(line(did), 'bo-key', 'BO’S CRATE'))).toEqual([
      'Ann put 5 iron ore in BO’S CRATE', 'Ann took 5 iron ore out of BO’S CRATE', 'Ann put BO’S CRATE in, with 5 iron ore in it', 'Ann took BO’S CRATE out, with 5 iron ore in it']);
    expect([didWords(line('put', noOre()), ann.key, 'YOUR CRATE'), didWords(line('took', noOre()), ann.key, 'YOUR CRATE')]).toEqual(['You put YOUR CRATE in, empty', 'You took YOUR CRATE out, empty']);
  });

  it('is said of one that the player is at', () => {
    expect((['in', 'out', 'put', 'took'] as const).map((did) => storesWords(line(did), 'bo-key'))).toEqual([
      'Ann put 5 iron ore in', 'Ann took 5 iron ore out', 'Ann set it down with 5 iron ore in it', 'Ann took it along, with 5 iron ore in it']);
    expect([storesWords(line('put', noOre()), ann.key), storesWords(line('took', noOre()), ann.key)]).toEqual(['You set it down', 'You took it along']);
    const at = { at: 0, crate: 'crate-1', no: 0, share: 0 };
    expect(words(storesLines([{ ...line('in'), ...at, by: { key: 'cy', name: 'Cy <b>' } }, { ...line('out'), ...at, at: -3_600_000 }], ann.key, 0))).toBe('just now · Cy &lt;b&gt; put 5 iron ore in 1 h ago · You took 5 iron ore out');
  });
});

describe('making it a company\'s', () => {
  it('is asked about once more', () => {
    expect(givingPart({ companies: [], sure: '' })).toBe('');
    const companies = [{ id: 'a', name: 'Acme' }, { id: 'b', name: 'Boo' }];
    expect(words(givingPart({ companies, sure: '' }))).toBe('MAKE IT A COMPANY’S, with all that is in it? 🚀 ACME 🚀 BOO');
    expect(words(givingPart({ companies, sure: 'b' }))).toBe('Give this crate to Boo, with all that is in it? You can’t take that back. Its managers say who takes something out from then on. ⚠ GIVE IT AWAY KEEP IT');
    expect(words(givingPart({ companies, sure: 'gone' }))).toContain('MAKE IT A COMPANY’S');
  });
});
