// armsBar.ts tests: what the bar over the room says, and which buttons it has.

import { expect, it } from 'vitest';
import type { Held } from './arms';
import { barHtml, noSeatWords, notDownWords, staysWords, wasWithThem, withThem, type BarState } from './armsBar';
import type { NotDown, Stays } from './armsHere';
import type { Cargo, SomeCargo } from './cargo';
import { noOre, oreOf } from './ore';

const words = (state: BarState): string => barHtml(state).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const buttons = (state: BarState): string[] => [...barHtml(state).matchAll(/data-press="([^"]*)"/g)].map(([, what]) => what);
const crate = (ore: Cargo = noOre()): Held => ({ kind: 'cargo-crate', crate: { label: { by: { key: 'k', name: 'Ann <b>' }, at: 1, opens: [] }, ore } });
const jack = (load?: Held): Held => ({ kind: 'pallet-jack', ...(load && { load }) });

it('has the player pick something out, or leave it', () => {
  expect([words({ choosing: 'arms' }), buttons({ choosing: 'arms' })]).toEqual(['✋ Tap what you want to pick up. CANCEL', ['cancel']]);
  expect([words({ choosing: 'jack' }), buttons({ choosing: 'jack' })]).toEqual(['🛒 Tap what you want to lift. CANCEL', ['cancel']]);
});

it('says what is in the arms, and has it turned and set down', () => {
  const state = { held: { kind: 'armchair-left' }, why: null } as const;
  expect([words(state), buttons(state)]).toEqual(['✋ In your arms: an armchair. ↻ TURN SET IT DOWN', ['turn', 'down']]);
  expect(words({ ...state, held: crate(oreOf({ iron: 3, ice: 2 })) })).toContain('In your arms: a crate with 3 iron ore and 2 ice.');
  expect([withThem(crate()), withThem(crate({ ...oreOf({ copper: 1 }), beam: 2 }))]).toEqual(['✋ In your arms: an empty crate.', '✋ In your arms: a crate with 1 copper ore and 2 steel beams.']);
});

it('🛢️ says how much of what is in a gas can, and where that goes', () => {
  const can = (inside: SomeCargo = {}, more = {}): Held => jack({ kind: 'gas-can', crate: { label: { by: { key: 'k', name: 'Ann' }, at: 1, opens: [], ...more }, ore: { ...noOre(), ...inside } } });
  const to = { station: 'moon', room: 'moon-dock', name: 'Moon base', at: 9 };
  expect([can(), can({ hydrogen: 1000 }), can({ carbondioxide: 7 }, { to })].map(withThem)).toEqual([
    '🛒 On your pallet jack: an empty gas can.', '🛒 On your pallet jack: a gas can with 1,000 hydrogen.', '🛒 On your pallet jack: a gas can with 7 CO₂ for Moon base.']);
});

it('says what is on a pallet jack, or has the player lift something, or let go of it', () => {
  expect([words({ held: jack(), why: null }), buttons({ held: jack(), why: null })]).toEqual(['🛒 You have a pallet jack. LET GO LIFT SOMETHING', ['leave', 'choose']]);
  const sofa = { held: jack({ kind: 'sofa-back' }), why: null } as const;
  expect([words(sofa), buttons(sofa)]).toEqual(['🛒 On your pallet jack: a sofa. ↻ TURN SET IT DOWN', ['turn', 'down']]);
  expect(withThem(jack(crate(oreOf({ iron: 50 }))))).toBe('🛒 On your pallet jack: a crate with 50 iron ore.');
  // …or had, before they beamed out.
  expect([crate(), jack(crate(oreOf({ iron: 50 })))].map(wasWithThem)).toEqual(['✋ An empty crate.', '🛒 A crate with 50 iron ore.']);
  // It takes a moment, and there is nothing to press then.
  expect([words({ lifting: { kind: 'bunk-bed' } }), buttons({ lifting: { kind: 'bunk-bed' } })]).toEqual(['🛒 Lifting a bunk bed… CANCEL', ['cancel']]);
});

it('says why it stays there, and offers nothing that would not work', () => {
  for (const [held, what] of [[crate(), '✋ In your arms'], [jack(crate()), '🛒 On your pallet jack']] as const) {
    const state = { held, why: 'load' } as const;
    expect([words(state), buttons(state)]).toEqual([`${what}: an empty crate. The ship cannot carry what is in it. ↻ TURN`, ['turn']]);
  }
});

it('🏬 has a crate put in the bay of a rack, or in another one', () => {
  for (const [held, what] of [[crate(), '✋ In your arms'], [jack(crate()), '🛒 On your pallet jack']] as const) {
    const state = { held, why: null, bay: 2 };
    expect([words(state), buttons(state)]).toEqual([`${what}: an empty crate. ↻ ANOTHER BAY PUT IT IN BAY 3`, ['turn', 'down']]);
  }
  expect(words({ held: crate(), why: null, bay: 0 })).toMatch(/PUT IT IN BAY 1$/);
  const putting = { putting: 0, kind: 'cargo-crate' } as const;
  expect([words(putting), buttons(putting)]).toEqual(['🏬 Putting it in bay 1… CANCEL', ['cancel']]);
});

it('📮 says where a crate goes that somebody sends, and that this is it', () => {
  const to = { station: 'moon', room: 'moon-dock', name: 'Moon <b>', at: 9 };
  const { kind, crate: { label, ore } } = crate(oreOf({ iron: 3 })) as Required<Held>;
  const sent: Held = { kind, crate: { label: { ...label, to }, ore } };
  expect([withThem(sent), withThem(jack(sent))]).toEqual(['✋ In your arms: a crate with 3 iron ore for Moon &lt;b&gt;.', '🛒 On your pallet jack: a crate with 3 iron ore for Moon &lt;b&gt;.']);
  const state = { held: sent, why: null, there: noOre() };
  expect([words(state), words({ ...state, there: null })]).toEqual([
    '✋ In your arms: a crate with 3 iron ore for Moon &lt;b&gt;. It goes here: set it down anywhere in this station. ↻ TURN SET IT DOWN',
    '✋ In your arms: a crate with 3 iron ore for Moon &lt;b&gt;. ↻ TURN SET IT DOWN']);
  // And what they get for it, in a rack beside what the room gets.
  const pays = { ...state, there: oreOf({ iron: 2 }) };
  expect([words(pays), words({ ...pays, bay: 1, due: 1 }), words({ ...state, bay: 1, due: 1 })].map((says) => says.slice('✋ In your arms: a crate with 3 iron ore for Moon &lt;b&gt;. '.length))).toEqual([
    'It goes here: set it down anywhere in this station. You get 2 iron ore for bringing it. ↻ TURN SET IT DOWN',
    '1 unit of that is for this room. You get 2 iron ore for bringing it. ↻ ANOTHER BAY PUT IT IN BAY 2',
    '1 unit of that is for this room. ↻ ANOTHER BAY PUT IT IN BAY 2']);
  // What keeps it there comes first.
  expect(words({ ...pays, why: 'many' })).not.toMatch(/It goes here|You get/);
  // Who may open it has it, once it is there.
  expect(withThem({ kind, crate: { label: { ...label, to, came: { key: 'cy', name: 'Cy' } }, ore } })).toBe('✋ In your arms: a crate with 3 iron ore.');
});

it('🏬 says how much of it is for the room then, or that the racks are not for the player', () => {
  const state = { held: crate(oreOf({ iron: 20 })), why: null, bay: 2 };
  expect([words({ ...state, due: 1 }), words({ ...state, due: 2 }), words({ ...state, due: 0 })].map((said) => said.replace('✋ In your arms: a crate with 20 iron ore. ', ''))).toEqual([
    '1 unit of that is for this room. ↻ ANOTHER BAY PUT IT IN BAY 3', '2 units of that are for this room. ↻ ANOTHER BAY PUT IT IN BAY 3', '↻ ANOTHER BAY PUT IT IN BAY 3']);
  // (Nor is there an empty line where there is nothing to say.)
  expect([barHtml({ ...state, due: 1 }).includes('<br>'), barHtml({ ...state, due: 0 }).includes('<br>')]).toEqual([true, false]);
  const not = { held: state.held, why: 'racks', due: 2 } as const;
  expect([words(not), buttons(not)]).toEqual([expect.stringMatching(/20 iron ore\. The racks here are not for you to put something in\. This room’s owner says who may\. ↻ TURN$/), ['turn']]);
});

it('has a sentence for every reason', () => {
  const stays: Stays[] = ['coming', 'bare', 'elsewhere', 'full', 'loaded', 'second', 'gone', 'fixed', 'big', 'heavy', 'shut', 'not yours', 'drawers', 'crates', 'last', 'in use', 'route', 'unsaved'];
  const down: NotDown[] = ['coming', 'bare', 'elsewhere', 'empty', 'not yours', 'route', 'many', 'racks', 'share', 'load', 'no floor', 'unsaved'];
  const seats = [{ kind: 'parasol' } as const, jack(), jack({ kind: 'sofa-back' })].map((held) => noSeatWords(held, 'sit down'));
  const all = [...stays.map(staysWords), ...down.map(notDownWords), ...seats];
  for (const text of all) expect(text).toMatch(/^[A-Z][^<]+\.$/);
  // (The first three are the same either way.)
  expect(new Set(all).size).toBe(all.length - 3);
  expect(staysWords('heavy')).toContain('more than 25 units');
  // What is too much for the arms is not for a jack.
  for (const why of ['big', 'heavy'] as const) expect(staysWords(why)).toContain('A pallet jack can lift it');
  expect(notDownWords('many')).toContain('24 crates');
});
