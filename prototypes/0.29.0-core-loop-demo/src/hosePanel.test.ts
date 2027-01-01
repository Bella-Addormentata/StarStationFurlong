// hosePanel.ts tests: what the hose at a door says, and which buttons there are.

import { describe, expect, it } from 'vitest';
import { FLUIDS, type Fluid } from './gasCan';
import type { TanksFor } from './gasCanHere';
import type { TanksBeyond } from './hoseHere';
import { hoseHtml, hoseShutHtml, sentWords, unitsOfShare, type HoseState } from './hosePanel';
import { TANKS_LOCK_REFUSAL } from './routeParts';
import type { TanksThere } from './tanksTold';

/** What this module's tanks have, of which all may go out, unless `more` says so. */
const here = (has: Partial<Record<Fluid, number>> = {}, more: Partial<Record<Fluid, Partial<TanksFor>>> = {}): TanksFor[] =>
  FLUIDS.map(({ kind }) => ({ kind, has: has[kind] ?? 0, holds: 2000, out: has[kind] ?? 0, room: 0, ...more[kind] }));
/** And those over there, which hold 5,000 each. */
const there = (has: Partial<Record<Fluid, number>>, route = false, more: Partial<Record<Fluid, Partial<TanksThere>>> = {}): TanksBeyond =>
  ({ tanks: FLUIDS.flatMap(({ kind }) => (has[kind] === undefined ? [] : [{ kind, has: has[kind], holds: 5000, room: 5000 - has[kind], ...more[kind] }])), route, away: false, shares: false });
const at = (over: Partial<HoseState> = {}): HoseState => ({ name: 'Ferry', line: 'live', there: there({}), joined: false, here: here(), share: 'all', said: null, ...over });
const words = (over?: Partial<HoseState>): string => hoseHtml(at(over)).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const buttons = (over?: Partial<HoseState>): string[] => [...hoseHtml(at(over)).matchAll(/data-press="([^"]*)"/g)].map(([, what]) => what);
const HEAD = '🛢️ HOSE TO FERRY The hose of the docking port is on it already. It fills the tanks on the other side out of this module’s. To get something from there, go over and use the hose at that door.';
const rest = (over?: Partial<HoseState>): string => words(over).replace(HEAD, '').replace(HEAD.replace('The hose of the docking port is on it already. ', ''), '').replace(/PUT IT AWAY$/, '').trim();
const SHARES = ['share:tenth', 'share:half', 'share:all'];

it('is a button at the door until somebody takes it, with the name of what is over there', () => {
  expect(hoseShutHtml('Bo <3')).toMatch(/data-press="open"[^>]*>🛢️ HOSE TO BO &lt;3</);
  expect(hoseHtml(at({ name: 'Bo <3' }))).toContain('HOSE TO BO &lt;3');
});

describe('while there is no telling what goes in over there', () => {
  it('says why', () => {
    const full = here({ hydrogen: 300 });
    expect([rest({ line: 'opening', there: null, here: full }), rest({ line: 'failed', there: null, here: full }), rest({ there: null, here: full })]).toEqual([
      'Fastening it on the other side…',
      'Nobody answers over there. It tries again by itself.',
      'Over there nobody has looked at the tanks yet. Go through the door once: your game does that, and then the hose knows how much goes in.']);
    for (const line of ['opening', 'failed', 'live'] as const) expect(buttons({ line, there: null, here: full })).toEqual(['shut']);
  });

  it('🚢 or that it has left', () => {
    const away = { there: { ...there({ hydrogen: 0 }), away: true }, here: here({ hydrogen: 300 }) };
    expect([rest(away), buttons(away)]).toEqual(['By its own log it isn’t docked here: it has left, or is on its way. If it is still at the door, go through once, and your game sets that right.', ['shut']]);
  });
});

describe('with a line to the other module', () => {
  it('shows what there is on both sides, and has a button for all that can go over', () => {
    const state = { here: here({ hydrogen: 1240, oxygen: 700, water: 20, carbondioxide: 3 }), there: there({ hydrogen: 300, oxygen: 4400, water: 0 }) };
    expect(rest(state)).toBe('HYDROGEN 1,240 here · 300 of 5,000 there OXYGEN 700 here · 4,400 of 5,000 there WATER 20 here · 0 of 5,000 there CO₂ 3 here · no tank there '
      + 'A TENTH HALF ALL THAT FITS → 600 FUEL (HYDROGEN AND OXYGEN) → 1,240 HYDROGEN → 600 OXYGEN → 20 WATER');
    expect(buttons(state)).toEqual([...SHARES, 'send:fuel:600', 'send:hydrogen:1240', 'send:oxygen:600', 'send:water:20', 'shut']);
    expect(buttons({ ...state, share: 'half' }).slice(3, -1)).toEqual(['send:fuel:300', 'send:hydrogen:620', 'send:oxygen:300', 'send:water:10']);
    expect(hoseHtml(at({ ...state, share: 'tenth' }))).toMatch(/data-press="share:tenth" aria-pressed="true"/);
  });

  it('💧 says how much the pools over there take, where they have no tank', () => {
    expect(rest({ here: here({ water: 9 }), there: there({ water: 0 }, false, { water: { holds: 0, room: 34 } }) })).toBe('WATER 9 here · room for 34 there A TENTH HALF ALL THAT FITS → 9 WATER');
  });

  it('says why no more goes out here', () => {
    const over = there({ hydrogen: 0, oxygen: 0, water: 0 });
    expect(rest({ here: here(), there: there({}) })).toBe('There is nothing in this module’s tanks to send.');
    expect(rest({ here: here({ hydrogen: 100, oxygen: 100 }, { hydrogen: { out: 0, kept: 'free' }, oxygen: { out: 0, kept: 'free' } }), there: over })).toBe(
      'HYDROGEN 100 here · 0 of 5,000 there OXYGEN 100 here · 0 of 5,000 there WATER 0 here · 0 of 5,000 there The last 100 of hydrogen and oxygen stay in the tanks: REFUEL gives that for nothing.');
    expect(rest({ here: here({ oxygen: 400 }, { oxygen: { out: 50, kept: 'given' } }), there: there({ oxygen: 0 }) })).toMatch(
      /→ 50 OXYGEN Of the oxygen only as much goes out as was made of ice here, or came in out of a can or a hose\.$/);
    expect(rest({ here: here({ water: 5 }, { water: { out: 0 } }), there: there({ water: 0 }) })).toMatch(/The water is all for the pools and plants here, or came in at another module\.$/);
    // Of what there is no room for anyway nothing needs to be said.
    expect(rest({ here: here({ oxygen: 400 }, { oxygen: { out: 50, kept: 'given' } }), there: there({ oxygen: 4960 }) })).toMatch(/→ 40 OXYGEN$/);
  });

  it('says why nothing goes in over there', () => {
    const state = { here: here({ hydrogen: 300, water: 5 }), there: there({ hydrogen: 5000, water: 5000 }) };
    expect([rest(state).replace(/^.*there (?=The)/, ''), buttons(state)]).toEqual(['The tanks over there have no more room for hydrogen and water.', ['shut']]);
    expect(rest({ here: here({ hydrogen: 300 }), there: there({}, true) })).toBe('HYDROGEN 300 here · in use there No hydrogen or oxygen now: a ferry’s timetable flies on the tanks over there.');
    // (Which is nothing to water.)
    expect(rest({ here: here({ water: 5 }), there: there({}, true) })).toBe('WATER 5 here · no tank there');
  });

  it('🚏 says so where nobody has looked at the tanks since a timetable flew on them', () => {
    const unseen = { has: 0, holds: 0, room: 0, unseen: true as const };
    const over = there({ hydrogen: 0, oxygen: 0, water: 0 }, false, { hydrogen: unseen, oxygen: unseen });
    const state = { here: here({ hydrogen: 300, water: 5 }), there: over };
    expect([rest(state), buttons(state)]).toEqual([
      'HYDROGEN 300 here · not looked at there OXYGEN 0 here · not looked at there WATER 5 here · 0 of 5,000 there A TENTH HALF ALL THAT FITS → 5 WATER '
      + 'Nobody has looked at the hydrogen and oxygen over there since a ferry’s timetable flew on them. Go through the door once: your game does that.',
      [...SHARES, 'send:water:5', 'shut']]);
    // (Where one flies on those here, that is enough to know; and who has none needs to know nothing.)
    expect(rest({ here: here({ hydrogen: 300 }, { hydrogen: { out: 0, kept: 'route' } }), there: over })).toMatch(/there No hydrogen or oxygen now: [^:]*\.$/);
    expect(rest({ here: here({ water: 5 }), there: over })).toMatch(/→ 5 WATER$/);
  });

  it('💧 says how old it is what it shows of the water and CO₂ that a module has together with others', () => {
    const [shares, says] = [{ ...there({ hydrogen: 0, water: 0 }), shares: true }, 'The water and CO₂ over there are as somebody last saw them in that module. It has them together with others, where they may have changed since.'];
    expect(rest({ here: here({ water: 5 }), there: shares })).toBe(`HYDROGEN 0 here · 0 of 5,000 there WATER 5 here · 0 of 5,000 there A TENTH HALF ALL THAT FITS → 5 WATER ${says}`);
    // Not to who has nothing for it, or where it takes none.
    expect([rest({ here: here({ hydrogen: 5 }), there: shares }), rest({ here: here({ carbondioxide: 5 }), there: shares })].join()).not.toContain(says);
  });

  it('🚏 says so where a ferry’s timetable flies on the tanks here', () => {
    const flies = { out: 0, kept: 'route' as const };
    expect(rest({ here: here({ hydrogen: 300, oxygen: 300 }, { hydrogen: flies, oxygen: flies }), there: there({ hydrogen: 0, oxygen: 0 }) })).toBe(
      `HYDROGEN 300 here · 0 of 5,000 there OXYGEN 300 here · 0 of 5,000 there No hydrogen or oxygen now: ${TANKS_LOCK_REFUSAL}.`);
    // Of one on either side this one's is enough to know.
    expect(rest({ here: here({ hydrogen: 300 }, { hydrogen: flies }), there: there({}, true) })).toBe(`HYDROGEN 300 here · in use there No hydrogen or oxygen now: ${TANKS_LOCK_REFUSAL}.`);
  });

  it('sends no water and no CO₂ to a module that is joined for good, and says why', () => {
    const state = { joined: true, here: here({ hydrogen: 300, water: 5 }), there: there({ hydrogen: 0 }) };
    expect([rest(state), buttons(state)]).toEqual([
      'HYDROGEN 300 here · 0 of 5,000 there A TENTH HALF ALL THAT FITS → 300 HYDROGEN Water and CO₂ are not for sending here: modules that are joined for good have them together, as far as a hose for them goes.',
      [...SHARES, 'send:hydrogen:300', 'shut']]);
    expect(rest({ joined: true, here: here({ hydrogen: 300 }), there: there({ hydrogen: 0 }) })).toMatch(/→ 300 HYDROGEN$/);
  });

  it('says what came of the last button', () => {
    expect(rest({ here: here(), said: { text: 'Ferry has it: 5 water.', good: true } })).toBe('There is nothing in this module’s tanks to send. Ferry has it: 5 water.');
    expect(hoseHtml(at({ said: { text: '<b>', good: false } }))).toContain('&lt;b&gt;');
  });
});

it('sends whole units, and at least one of what there is', () => {
  expect([unitsOfShare('tenth', 600), unitsOfShare('tenth', 4), unitsOfShare('half', 5), unitsOfShare('all', 7), unitsOfShare('tenth', 0)]).toEqual([60, 1, 2, 7, 0]);
  expect([sentWords('fuel', 1000), sentWords('carbondioxide', 3)]).toEqual(['1,000 hydrogen and 1,000 oxygen', '3 CO₂']);
});
