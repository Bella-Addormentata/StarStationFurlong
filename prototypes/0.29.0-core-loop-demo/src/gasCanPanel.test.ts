// gasCanPanel.ts tests: what a gas can's panel and its plate say, and which buttons there are.

import { describe, expect, it } from 'vitest';
import type { Cargo } from './cargo';
import type { Sending } from './cratePanel';
import type { Crate, CrateLabel, Place } from './crates';
import type { Asked } from './deliverHere';
import { FLUIDS } from './gasCan';
import type { Fluid } from './gasCan';
import type { TanksFor } from './gasCanHere';
import { canPlate, gasCanPanelHtml, insideBars, unitsAt } from './gasCanPanel';
import type { GasCanState } from './gasCanPanel';
import { noOre, oreOf } from './ore';
import { TANKS_LOCK_REFUSAL } from './routeParts';
import type { Deal } from './stallPanel';

const ann = { key: 'ann-key', name: 'Ann' };
const bo = { key: 'bo-key', name: 'Bo' };
const cy = { key: 'cy-key', name: 'Cy <3' };
const moon = { station: 'moon', room: 'moon-dock', name: 'Moon base' };
const label = (by = ann, more: Partial<CrateLabel> = {}): CrateLabel => ({ by, at: 1, opens: [], ...more });
const can = (inside: Partial<Cargo> = {}, by = ann, more: Partial<CrateLabel> = {}, id = 'can-a'): Crate => ({ id, label: label(by, more), ore: { ...noOre(), ...inside }, owes: noOre(), stands: true });
/** What the tanks of a module have in them, of which all may go out, unless `more` says so. */
const tanks = (has: Partial<Record<Fluid, number>> = {}, more: Partial<Record<Fluid, Partial<TanksFor>>> = {}): TanksFor[] =>
  FLUIDS.map(({ kind }) => ({ kind, has: has[kind] ?? 0, holds: has[kind] === undefined ? 0 : 2000, out: has[kind] ?? 0, room: has[kind] === undefined ? 0 : 2000 - has[kind], ...more[kind] }));
/** These are the stops to pick from. */
const to = (...stops: Place[]): Sending => ({ stops, calls: stops.map(({ room }) => room), asked: [], sells: [], list: 'off' });
/** Ann at an empty can of Ann’s own, in a module without tanks; as much fits as `over.fits` says. */
const at = (over: Partial<GasCanState> = {}): GasCanState =>
  ({ can: can(), me: ann.key, tanks: tanks(), edits: true, beside: [], fits: () => 0, left: Infinity, part: 'all', refused: '', people: [], sends: to(), pack: noOre(), lift: false, away: false, deals: [], ...over });
/** 20 oxygen for each ice, of which the player can buy all. */
const sale = { listing: { good: 'oxygen', price: { good: 'ice', pay: 1, for: 20 }, least: 20, id: 'abcdefghij-1', rev: 1 }, left: 400, there: 400, most: 400, needs: null } as Deal;
/** So much of each goes in out of the tanks, comes out into them, and goes over into other cans. */
const fits = (goes: Partial<Record<Fluid, number>>, comes: Partial<Record<Fluid, number>> = {}, over: Record<string, number> = {}): GasCanState['fits'] =>
  (way, kind, other) => (other ? over[other] : (way === 'in' ? goes : comes)[kind]) ?? 0;
const words = (over?: Partial<GasCanState>): string => gasCanPanelHtml(at(over)).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const buttons = (over?: Partial<GasCanState>): string[] => [...gasCanPanelHtml(at(over)).matchAll(/data-press="([^"]*)"/g)].map(([, what]) => what);
const picked = (over: Partial<GasCanState>): string[] => [...gasCanPanelHtml(at(over)).matchAll(/data-press="([^"]*)" aria-pressed="true"/g)].map(([, what]) => what);
const PARTS = ['part:tenth', 'part:half', 'part:all'];
const LETS = ['for:nobody', 'for:all'];

describe('the plate on a can', () => {
  it('says what is in it, and under that whose it is and who else it is for', () => {
    expect([canPlate(can()), canPlate(can({ hydrogen: 1000 }, bo)), canPlate(can({ carbondioxide: 7 }, ann, { opens: 'all' })), canPlate(can({ oxygen: 5, water: 2 }))]).toEqual([
      ['EMPTY', 'ANN'], ['1,000 HYDROGEN', 'BO'], ['7 CO₂', 'ANN, FOR EVERYBODY'], ['5 OXYGEN AND 2 WATER', 'ANN']]);
  });

  it('🏷️ says what somebody asks for it', () => {
    const oxygen = can({ oxygen: 400 }, ann, { opens: [bo] });
    expect([canPlate(oxygen, [sale]), canPlate(can({ oxygen: 400 }, ann, { to: { ...moon, at: 9 } }), [sale])]).toEqual([['400 OXYGEN', 'ANN, 20 O2 FOR 1 ICE'], ['TO MOON BASE', '400 OXYGEN, FROM ANN']]);
  });

  it('📮 says where it goes first, until it is there', () => {
    const to = { ...moon, at: 9 };
    expect([canPlate(can({ water: 20 }, ann, { to })), canPlate(can({}, bo, { to, opens: [cy] })), canPlate(can({ water: 20 }, ann, { to, came: bo }))]).toEqual([
      ['TO MOON BASE', '20 WATER, FROM ANN'], ['TO MOON BASE', 'EMPTY, FROM BO, FOR CY <3'], ['20 WATER', 'ANN']]);
  });
});

describe('what is in it', () => {
  const bars = (inside: Partial<Cargo>): string => insideBars({ ore: { ...noOre(), ...inside } }).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

  it('is on a bar, out of what a can holds of that', () => {
    expect([bars({}), bars({ hydrogen: 300 }), bars({ carbondioxide: 50 })]).toEqual(['IT IS EMPTY', 'HYDROGEN 300 of 1,000', 'CO₂ 50 of 50']);
    expect(insideBars({ ore: { ...noOre(), water: 25 } })).toMatch(/width:\s*50/);
  });

  it('may be two things, where two players each poured one in, or something newer than this game', () => {
    expect(bars({ hydrogen: 1200, water: 5 })).toBe('HYDROGEN 1,200 of 1,000 WATER 5 of 50 Two players each put something else in at the same moment. Nothing more goes in until one of them is out.');
    expect(bars({ neon: 4 } as Partial<Cargo>)).toBe('There is something in it that your game does not know yet.');
  });
});

describe('an empty one', () => {
  it('says whose it is, what it takes, and that there is nothing to fill it with', () => {
    expect(words()).toBe('🛢️ YOUR GAS CAN Only you can open it. IT IS EMPTY It takes one of them at a time: 1,000 hydrogen or oxygen, or 50 water or CO₂. A full one is as much of a load for a ship as a full crate. '
      + 'FILL IT, out of this module’s tanks This module has no tanks for hydrogen, oxygen, water and CO₂. WHO CAN OPEN IT, beside you? NOBODY EVERYBODY');
    expect(buttons()).toEqual(LETS);
    expect(words({ tanks: tanks({ water: 0 }) })).toContain('There is nothing in this module’s tanks.');
  });

  it('is filled with what there is, a tenth, half a can or all of it at a press', () => {
    const there = { tanks: tanks({ hydrogen: 800, water: 30 }), fits: fits({ hydrogen: 800, water: 30 }) };
    expect([buttons(there), picked(there)]).toEqual([[...PARTS, 'in:hydrogen', 'in:water', ...LETS], ['part:all', 'for:nobody']]);
    expect(words(there)).toContain('FILL IT, out of this module’s tanks + 800 HYDROGEN + 30 WATER WHO CAN');
    expect([words({ ...there, part: 'half' }), words({ ...there, part: 'tenth' })]).toEqual([expect.stringContaining('+ 500 HYDROGEN + 25 WATER'), expect.stringContaining('+ 100 HYDROGEN + 5 WATER')]);
    expect([picked({ ...there, part: 'half' }), unitsAt('all', 'water')]).toEqual([['part:half', 'for:nobody'], Infinity]);
  });

  it('says why not all of it goes in, or none', () => {
    const has = { hydrogen: 300, oxygen: 260, water: 9 };
    const some = (more: Parameters<typeof tanks>[1], goes: Partial<Record<Fluid, number>>, over: Partial<GasCanState> = {}): string => words({ tanks: tanks(has, more), fits: fits(goes), ...over });
    expect(some({ hydrogen: { out: 200, kept: 'free' }, oxygen: { out: 160, kept: 'free' } }, { hydrogen: 200, oxygen: 160, water: 9 })).toContain('The last 100 of hydrogen and oxygen stay in the tanks: REFUEL gives that for nothing.');
    expect(some({ hydrogen: { out: 200, kept: 'free' }, oxygen: { out: 0, kept: 'given' } }, { hydrogen: 200, water: 9 })).toContain(
      'The last 100 of hydrogen stays in the tanks: REFUEL gives that for nothing. Of the oxygen only as much goes out as was made of ice here, or came in out of a can or a hose.');
    // (A can that one fills to the top says nothing of what stays.)
    expect(some({ hydrogen: { has: 1500, out: 1400, kept: 'free' } }, { hydrogen: 1000 })).not.toContain('REFUEL');
    expect(some({ hydrogen: { out: 0, kept: 'route' }, oxygen: { out: 0, kept: 'route' } }, { water: 9 })).toContain(`+ 9 WATER Not now: ${TANKS_LOCK_REFUSAL}.`);
    expect(some({}, {}, { edits: false })).toContain('FILL IT, out of this module’s tanks What is in this module’s tanks is for those who may change this module.');
    expect(some({}, {}, { left: 0 })).toContain('The ship can carry no more. What is in its tanks is no load, but what is in a can is.');
    // (What weighs as much as 20 hydrogen is made up to that.)
    expect(some({}, { hydrogen: 15 }, { left: 0, can: can({ hydrogen: 5 }) })).toMatch(/\+ 15 HYDROGEN (?!The ship)/);
    expect(words({ tanks: tanks({ water: 9 }, { water: { out: 0 } }) })).toContain('The water is all for the pools and plants here, or came in at another module.');
  });
});

describe('one with something in it', () => {
  const full = can({ hydrogen: 1000 });

  it('takes no more, or nothing else', () => {
    const [there, last] = [tanks({ hydrogen: 800, water: 30 }), 'FILL IT, out of this module’s tanks '];
    expect(words({ can: full, tanks: there })).toContain(`${last}The can is full.`);
    expect(words({ can: can({ water: 5 }), tanks: tanks({ hydrogen: 800 }) })).toContain(`${last}There is water in it. Something else goes in once that is out.`);
    expect(words({ can: can({ hydrogen: 1, water: 5 }), tanks: there })).toContain(`${last}There is hydrogen in it. Something else goes in once that is out.`);
    expect(words({ can: can({ neon: 5 } as Partial<Cargo>), tanks: there })).toContain(`${last}Nothing goes into it now.`);
  });

  it('is emptied into the tanks as far as they have room, or says why not', () => {
    const there = { can: full, tanks: tanks({ hydrogen: 1400 }), fits: fits({}, { hydrogen: 600 }) };
    expect(buttons(there)).toEqual([...PARTS, 'out:hydrogen', ...LETS]);
    expect([words(there), words({ ...there, part: 'half' })]).toEqual([expect.stringContaining('EMPTY IT, into this module’s tanks − 600 HYDROGEN WHO'), expect.stringContaining('− 500 HYDROGEN')]);
    const not = 'EMPTY IT, into this module’s tanks ';
    expect(words({ can: full, tanks: tanks({ hydrogen: 2000 }) })).toContain(`${not}This module’s tanks have no more room for hydrogen.`);
    expect(words({ can: full })).toContain(`${not}This module has no tank for hydrogen.`);
    expect(words({ can: full, tanks: tanks({ hydrogen: 100 }, { hydrogen: { out: 0, room: 0, kept: 'route' } }) })).toContain(`${not}Not now: ${TANKS_LOCK_REFUSAL}.`);
  });

  it('is poured over into another beside it, which says whose that is and what is in it', () => {
    const beside = [can({ hydrogen: 100 }, ann, {}, 'can-b'), can({}, cy, {}, 'can-c'), can({ water: 3 }, bo, {}, 'can-d')];
    const there = { can: full, beside, fits: fits({}, {}, { 'can-b': 900, 'can-c': 1000 }) };
    expect(buttons(there)).toEqual([...PARTS, 'out:hydrogen:can-b', 'out:hydrogen:can-c', ...LETS]);
    expect(words(there)).toContain('POUR IT OVER, into a can beside it → 900 HYDROGEN INTO YOUR OTHER GAS CAN (100 HYDROGEN) → 1,000 HYDROGEN INTO CY &lt;3’S GAS CAN (EMPTY) WHO');
    // Bo, who may open Ann’s, sees whose they are from where they stand.
    expect(words({ ...there, me: bo.key, can: can({ hydrogen: 1000 }, ann, { opens: 'all' }), beside: [beside[0], { ...beside[1], label: label(bo) }] })).toContain(
      '→ 900 HYDROGEN INTO ANN’S OTHER GAS CAN (100 HYDROGEN) → 1,000 HYDROGEN INTO YOUR GAS CAN (EMPTY)');
  });

  it('is somebody else’s to empty, but for what one has just put in', () => {
    const theirs = { can: can({ oxygen: 500 }, bo), beside: [can({}, ann, {}, 'can-b')], tanks: tanks({ oxygen: 0 }) };
    expect([buttons(theirs), words(theirs)]).toEqual([PARTS, '🛢️ BO’S GAS CAN Only Bo can open it. You can put something in. OXYGEN 500 of 1,000 A TENTH HALF A CAN ALL FILL IT, out of this module’s tanks There is nothing in this module’s tanks.']);
    const mine = { ...theirs, fits: fits({}, { oxygen: 80 }, { 'can-b': 80 }) };
    expect(buttons(mine)).toEqual([...PARTS, 'out:oxygen']);
    expect(words(mine)).toContain('PUT BACK what you just took out of the tanks − 80 OXYGEN');
  });

  it('may hold two things, each of which can be emptied', () => {
    const two = { can: can({ hydrogen: 10, water: 5 }), tanks: tanks({ hydrogen: 0, water: 2000 }), fits: fits({}, { hydrogen: 10 }) };
    expect(buttons(two)).toEqual([...PARTS, 'out:hydrogen', ...LETS]);
    expect(words(two)).toContain('EMPTY IT, into this module’s tanks − 10 HYDROGEN This module’s tanks have no more room for water.');
  });
});

describe('what else can be done with it', () => {
  it('its owner lets others open it, and sends it to a stop of the ship', () => {
    const with_ = { people: [bo, cy], sends: to(moon) };
    expect(buttons(with_)).toEqual(['for:nobody', 'for:bo-key', 'for:cy-key', 'for:all', 'send:', 'send:moon-dock']);
    // (Nor does it matter who else may open it.)
    expect([buttons({ ...with_, me: bo.key }), buttons({ ...with_, me: bo.key, can: can({}, ann, { opens: 'all' }) })]).toEqual([[], []]);
    expect(words({ can: can({}, ann, { to: { ...moon, at: 9 } }), ...with_ })).toMatch(/^🛢️ YOUR GAS CAN Only you can open it\. .*Moon base/);
  });

  it('📮 has who asks for it, to its owner', () => {
    const sends = { ...to(moon), asked: [{ ask: { name: 'Cy <3', units: 1000, good: 'oxygen' }, of: {}, place: moon } as unknown as Asked] };
    expect(words({ can: can({ oxygen: 400 }), sends })).toContain('OXYGEN 400 of 1,000 📮 Cy &lt;3 asks you to send 1,000 oxygen to Moon base. SEND IT TO MOON BASE ');
    expect(words({ can: can({ oxygen: 400 }), sends, me: bo.key })).not.toContain('asks you');
  });

  it('📮 pays whoever takes it there out of its owner’s pack, and has what is still with it to take back', () => {
    const pays = (over: Partial<GasCanState>): string[] => buttons(over).filter((what) => what.startsWith('pay:'));
    const sent = (inside: Partial<Cargo>, more: Partial<CrateLabel> = {}) => ({ can: can({ oxygen: 400, ...inside }, ann, { to: { ...moon, at: 9 }, ...more }), sends: to(moon) });
    // Before it goes anywhere there is nothing to say, whatever is in the pack.
    expect(pays({ sends: to(moon), pack: oreOf({ iron: 12 }) })).toEqual([]);
    expect(pays({ ...sent({}), pack: oreOf({ iron: 12, ice: 5 }) })).toEqual(['pay:', 'pay:iron:5', 'pay:iron:10', 'pay:ice:5']);
    expect(words({ ...sent({}), pack: oreOf({ iron: 12 }) })).toMatch(/WHOEVER TAKES IT THERE GETS, out of your pack NOTHING 5 IRON ORE 10 IRON ORE Only who comes by here sees that it is to be brought\. PUT IT ON MARKET, UNDER JOBS$/);
    // What is with it already counts as well: the owner may give more of that, or something else.
    const paid = { ...sent({ iron: 5 }, { pays: oreOf({ iron: 5 }) }), pack: oreOf({ iron: 6, ice: 9 }) };
    expect([pays(paid), picked(paid)]).toEqual([['pay:', 'pay:iron:5', 'pay:iron:10', 'pay:ice:5'], ['part:all', 'for:nobody', 'send:moon-dock', 'pay:iron:5']]);
    expect(words(paid)).toMatch(/^🛢️ YOUR GAS CAN Only you can open it\. 📮 It goes to Moon base\. Whoever takes it there gets 5 iron ore .*OXYGEN 400 of 1,000/);
    // Something of it stayed behind.
    for (const [ore, says] of [[{ iron: 5, ice: 2 }, '5 iron ore and 2 ice of yours are still with it, for'], [{ ice: 1 }, '1 ice of yours is still with it, for']] as const) {
      const left = { can: can({ oxygen: 400, ...ore }), sends: to() };
      expect([words(left).includes(says), pays(left)]).toEqual([true, ['pay:']]);
      expect(pays({ ...left, me: bo.key })).toEqual([]);
    }
    expect(words({ can: can({ iron: 5 }) })).toContain('IT IS EMPTY');
  });

  it('is lifted with a pallet jack, or says that it takes one, and an empty one is taken away', () => {
    expect([buttons({ lift: true, away: true }), buttons({ lift: 'big' })]).toEqual([[...LETS, 'lift', 'away'], LETS]);
    expect(words({ lift: 'big' })).toContain('It goes anywhere on a pallet jack, through doors and aboard ships too: get one on the PACK page of your phone.');
  });

  it('says why nothing came of a button', () => {
    expect(words({ refused: 'Not now.' })).toContain('Not now. WHO CAN OPEN IT');
  });
});

describe('🏷️ one whose owner sells what is in it', () => {
  it('has a button for others to buy it, tells its owner so, and is open for their friends', () => {
    const of = (me: typeof ann, more: Partial<CrateLabel> = {}) => ({ can: can({ oxygen: 400 }, ann, more), me: me.key, deals: [sale] });
    expect(buttons(of(bo)).filter((what) => what.startsWith('buy:'))).toEqual([20, 200, 400].map((n) => `buy:abcdefghij-1:1:${n} oxygen for ${n / 20} ice`));
    expect(words(of(ann))).toContain('FOR SALE: 1 ice for each 20 oxygen. 400 left. Others buy it here without you. To change that, go to MARKET on a computer desk. Once a friend of yours can open this gas can, it is kept for them');
    expect(words(of(ann, { opens: 'all' }))).toContain('Everybody can open this gas can, so nobody has to pay for it.');
    expect(words(of(bo, { opens: [bo] }))).not.toContain('FOR SALE');
  });
});
