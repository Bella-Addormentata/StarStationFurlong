// cratePanel.ts tests: what a crate's panel and its plate say, and which buttons there are.

import { describe, expect, it } from 'vitest';
import { cratePanelHtml, crateTitle, leftForYou, moveRefusal, opensLine, plateWords } from './cratePanel';
import type { CrateState } from './cratePanel';
import { MAX_NAMED } from './crates';
import type { Crate, CrateLabel } from './crates';
import { noOre, oreOf } from './ore';

const ann = { key: 'ann-key', name: 'Ann' };
const bo = { key: 'bo-key', name: 'Bo' };
const cy = { key: 'cy-key', name: 'Cy <3' };
const label = (opens: CrateLabel['opens'] = [], by = ann): CrateLabel => ({ by, at: 1, opens });
const crate = (ore: Parameters<typeof oreOf>[0] = {}, opens?: CrateLabel['opens'], more: Partial<Crate> = {}): Crate =>
  ({ id: 'crate-a', label: label(opens), ore: oreOf(ore), owes: noOre(), stands: true, ...more });
/** Ann at an empty crate of Ann’s own with an empty pack; as much of a kind fits as `over.fits` says. */
const at = (over: Partial<CrateState> = {}): CrateState => ({
  crate: crate(), me: ann.key, pack: noOre(), fits: () => 0, left: Infinity, amount: 'all', people: [], lift: false, away: false, refused: '', ...over,
});
const words = (over?: Partial<CrateState>): string => cratePanelHtml(at(over)).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const buttons = (over?: Partial<CrateState>): string[] => [...cratePanelHtml(at(over)).matchAll(/data-press="([^"]*)"/g)].map(([, what]) => what);
/** The buttons of which one holds, with that one marked. */
const picked = (over: Partial<CrateState>): string[] => [...cratePanelHtml(at(over)).matchAll(/data-press="([^"]*)" aria-pressed="true"/g)].map(([, what]) => what);

describe('the plate on a crate', () => {
  it('has its owner on it, and who else it is for, two of them by name', () => {
    expect(plateWords(label())).toEqual(['ANN', '']);
    expect(plateWords(label('all'))).toEqual(['ANN', 'FOR EVERYBODY']);
    expect(plateWords(label([bo]))).toEqual(['ANN', 'FOR BO']);
    expect(plateWords(label([bo, cy]))).toEqual(['ANN', 'FOR BO and CY <3']);
    expect(plateWords(label([bo, cy, ann]))).toEqual(['ANN', 'FOR BO, CY <3 +1']);
  });
});

describe('whose it is and who opens it', () => {
  it('is said to whoever is at it', () => {
    expect([crateTitle(label(), 'ann-key'), crateTitle(label(), 'bo-key')]).toEqual(['YOUR CRATE', 'ANN’S CRATE']);
    expect(opensLine(label(), 'ann-key')).toBe('Only you can open it.');
    expect(opensLine(label([bo, cy]), 'ann-key')).toBe('Only you, Bo and Cy <3 can open it.');
    expect(opensLine(label([bo]), 'bo-key')).toBe('Only you and Ann can open it.');
    expect(opensLine(label([bo]), 'cy-key')).toBe('Only Ann and Bo can open it. You can put something in.');
    expect(opensLine(label('all'), 'cy-key')).toBe('Everybody here can open it.');
  });

  it('is a friend’s to hear of as they come in', () => {
    expect(leftForYou([crate({ iron: 20, ice: 1 }, [bo])])).toBe('📦 Ann left a crate here for you: 20 iron ore and 1 ice.');
    expect(leftForYou([crate({ iron: 1 }, [bo]), crate({ iron: 2 }, [bo])])).toBe('📦 2 crates here have your name on them.');
  });
});

describe('the panel', () => {
  it('of an empty crate, to one with nothing on them, says where ore is', () => {
    expect(words({ away: true })).toMatch(/^📦 YOUR CRATE Only you can open it\. IT IS EMPTY 0 \/ 50 Your pack is empty\. Ore is dug .+\. WHO CAN OPEN IT, beside you\? NOBODY EVERYBODY TAKE THE CRATE AWAY$/);
    expect(buttons({ away: true })).toEqual(['for:nobody', 'for:all', 'away']);
    expect(buttons()).not.toContain('away');
  });

  it('lets ore in and out, by one, ten or all there is, as much as fits', () => {
    const state: Partial<CrateState> = {
      crate: crate({ iron: 20, ice: 2 }), pack: oreOf({ iron: 3, silica: 15 }),
      fits: (way, kind) => (way === 'in' ? { iron: 3, silica: 15, copper: 0, anorthite: 0, ice: 0 } : { iron: 20, silica: 0, copper: 0, anorthite: 0, ice: 2 })[kind],
    };
    expect(words(state)).toContain('IN IT 22 / 50 ◆ 20 iron ore ◆ 2 ice 1 10 ALL PUT IN, out of your pack (18 / 50) + 3 IRON ORE + 15 SILICA TAKE OUT − 20 IRON ORE − 2 ICE');
    expect(words({ ...state, amount: 10 })).toContain('+ 3 IRON ORE + 10 SILICA TAKE OUT − 10 IRON ORE − 2 ICE');
    expect(words({ ...state, amount: 1 })).toContain('+ 1 IRON ORE + 1 SILICA TAKE OUT − 1 IRON ORE − 1 ICE');
    expect(buttons(state)).toEqual(['amount:1', 'amount:10', 'amount:all', 'in:iron', 'in:silica', 'out:iron', 'out:ice', 'for:nobody', 'for:all']);
    expect(picked({ ...state, amount: 10 })).toEqual(['amount:10', 'for:nobody']);
    expect(cratePanelHtml(at(state))).toContain('width:44.0%');
  });

  it('says why nothing more goes in or out', () => {
    const [full, pack] = [crate({ iron: 50 }), oreOf({ silica: 50 })];
    expect(words({ crate: full, pack })).toContain('out of your pack (50 / 50) The crate is full. Your pack is full. WHO');
    expect(words({ crate: crate({ iron: 9 }), pack, left: 0 })).toContain('The ship can carry no more, in its crates and its robots’ hoppers together. Your pack is full.');
    expect(words({ pack })).not.toContain('Your pack is full.'); // (there is nothing to take out)
    // Full, whatever the ship can carry; and over full, once two had put something in while out of touch.
    expect(words({ crate: full, pack, left: 0 })).toContain('The crate is full.');
    expect(cratePanelHtml(at({ crate: crate({ iron: 80 }), pack }))).toContain('width:100.0%');
    expect(words({ refused: moveRefusal('unsaved') })).toContain('Your pack cannot be saved in this browser, so everything stays where it is.');
    expect(moveRefusal('coming')).toBe('This room is still coming in: try again in a moment.');
  });

  it('says what came out twice', () => {
    expect(words({ crate: crate({}, [], { owes: oreOf({ iron: 4 }) }) })).toContain('0 / 50 4 iron ore came out of it twice. What goes in next makes up for that first.');
  });

  it('to somebody it is not for, has only what they put in themselves to take back', () => {
    const theirs: Partial<CrateState> = { me: 'bo-key', people: [cy], crate: crate({ iron: 9 }), pack: oreOf({ ice: 1 }) };
    expect(words(theirs)).toMatch(/^📦 ANN’S CRATE Only Ann can open it\. You can put something in\. IN IT 9 \/ 50/);
    expect(words(theirs)).not.toMatch(/TAKE|WHO CAN OPEN IT/);
    expect(words({ ...theirs, fits: (way, kind) => (way === 'out' && kind === 'iron' ? 2 : 0) })).toContain('TAKE BACK what you just put in − 2 IRON ORE');
    // (Its owner's pack being full is not what keeps them from it.)
    expect(words({ ...theirs, pack: oreOf({ ice: 50 }) })).not.toContain('Your pack is full');
  });

  it('is picked up from there, or lifted with a jack, if it is not too heavy for the arms', () => {
    expect([buttons({ lift: true }), buttons({ lift: 'jack' }), buttons({ lift: 'heavy' }), buttons()].map((all) => all.includes('lift'))).toEqual([true, true, false, false]);
    expect(words({ lift: true })).toMatch(/✋ PICK IT UP$/);
    expect(words({ lift: 'jack' })).toMatch(/🛒 LIFT IT WITH YOUR PALLET JACK$/);
    expect(words({ lift: 'heavy' })).toMatch(/You can carry it in your arms with up to 25 units in it\. As it is, it takes a pallet jack: get one on the PACK page of your phone\.$/);
  });

  it('has a name on it as text, whatever is in that', () => {
    expect(cratePanelHtml(at({ me: bo.key, crate: crate({}, [], { label: { by: cy, at: 1, opens: [] } }) }))).toMatch(/CY &lt;3’S CRATE.*Only Cy &lt;3 can open it\./s);
  });

  it('has its owner say who else opens it: who is here, friends, and those already on it', () => {
    const mine = (opens: CrateLabel['opens']): Partial<CrateState> => ({ crate: crate({}, opens), people: [bo] });
    expect(buttons(mine([]))).toEqual(['for:nobody', 'for:bo-key', 'for:all']);
    expect(buttons(mine([cy]))).toEqual(['for:nobody', 'for:bo-key', 'for:cy-key', 'for:all']);
    expect([mine([]), mine([bo, cy]), mine('all')].map(picked)).toEqual([['for:nobody'], ['for:bo-key', 'for:cy-key'], ['for:all']]);
    expect(cratePanelHtml(at(mine([cy])))).toMatch(/Only you and Cy &lt;3 can open it.*CY &lt;3/s);
    expect(words(mine([cy]))).not.toContain('names fit on it');
  });

  it('has only those on it to take off once no more names fit', () => {
    const many = Array.from({ length: MAX_NAMED }, (_, i) => ({ key: `k${i}`, name: `N${i}` }));
    const state: Partial<CrateState> = { crate: crate({}, many), people: [bo, many[2]] };
    expect(buttons(state)).toEqual(['for:nobody', 'for:k2', ...many.filter(({ key }) => key !== 'k2').map(({ key }) => `for:${key}`), 'for:all']);
    expect(words(state)).toMatch(/EVERYBODY No more than 8 names fit on it\. Take one off to put another on\.$/);
    expect(buttons({ ...state, crate: crate({}, many.slice(1)) })).toContain('for:bo-key');
  });
});
