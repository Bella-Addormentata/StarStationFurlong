// armsBar.ts tests: what the bar over the room says, and which buttons it has.

import { expect, it } from 'vitest';
import type { Held } from './arms';
import { barHtml, carriedWords, noSeatWords, notDownWords, staysWords, type BarState } from './armsBar';
import type { NotDown, Stays } from './armsHere';
import { noOre, oreOf } from './ore';

const words = (state: BarState): string => barHtml(state).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const buttons = (state: BarState): string[] => [...barHtml(state).matchAll(/data-press="([^"]*)"/g)].map(([, what]) => what);
const crate = (ore = noOre()): Held => ({ kind: 'cargo-crate', crate: { label: { by: { key: 'k', name: 'Ann <b>' }, at: 1, opens: [] }, ore } });

it('has the player pick something out, or leave it', () => {
  expect([words({ choosing: true }), buttons({ choosing: true })]).toEqual(['✋ Tap what you want to pick up. CANCEL', ['cancel']]);
});

it('says what is in the arms, and has it turned and set down', () => {
  const state = { choosing: false, held: { kind: 'armchair-left' }, why: null } as const;
  expect([words(state), buttons(state)]).toEqual(['✋ In your arms: an armchair. ↻ TURN SET IT DOWN', ['turn', 'down']]);
  expect(words({ ...state, held: crate(oreOf({ iron: 3, ice: 2 })) })).toContain('In your arms: a crate with 3 iron ore and 2 ice.');
  expect([carriedWords(crate()), carriedWords(crate(oreOf({ copper: 1 })))]).toEqual(['an empty crate', 'a crate with 1 copper ore']);
});

it('says why it stays there, and offers nothing that would not work', () => {
  const state = { choosing: false, held: crate(), why: 'load' } as const;
  expect(words(state)).toBe('✋ In your arms: an empty crate. The ship cannot carry what is in this crate. ↻ TURN');
  expect(buttons(state)).toEqual(['turn']);
});

it('has a sentence for every reason', () => {
  const stays: Stays[] = ['coming', 'bare', 'elsewhere', 'full', 'gone', 'big', 'heavy', 'shut', 'not yours', 'last', 'in use', 'unsaved'];
  const down: NotDown[] = ['coming', 'bare', 'elsewhere', 'empty', 'not yours', 'many', 'load', 'no floor', 'unsaved'];
  const all = [...stays.map(staysWords), ...down.map(notDownWords), noSeatWords('sit down')];
  for (const text of all) expect(text).toMatch(/^[A-Z][^<]+\.$/);
  // (The first three are the same either way.)
  expect(new Set(all).size).toBe(all.length - 3);
  expect(staysWords('heavy')).toContain('up to 25 units');
  expect(notDownWords('many')).toContain('24 crates');
});
