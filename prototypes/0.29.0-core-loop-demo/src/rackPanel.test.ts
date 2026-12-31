// rackPanel.ts tests: what the panel at a rack says of its bays, of what went in and out, and of
// what holds for the racks of the room, and its buttons.

import { describe, expect, it } from 'vitest';
import type { Held } from './arms';
import type { Crate } from './crates';
import { KNITS } from './knitTestKit';
import { noOre, oreOf } from './ore';
import { rackPanelHtml } from './rackPanel';
import type { LogLine, RackState } from './rackPanel';
import { rollOf } from './rolls';

const [ann, bo] = [{ key: 'ann-key', name: 'Ann' }, { key: 'bo-key', name: 'Bo <b>' }];
const crate = (over: Partial<Crate> = {}): Crate => ({ id: 'crate-a', label: { by: ann, at: 1, opens: [] }, ore: noOre(), owes: noOre(), stands: true, ...over });
const html = (over: Partial<RackState> = {}): string => rackPanelHtml({
  page: 'bays', crates: new Map(), me: ann.key, held: null, why: null, due: 0, quote: 'told', uses: true, edits: false, out: false, who: 'all', share: 0, people: [], got: noOre(), fits: true, log: [], now: 0, rolls: [], refused: '', ...over,
});
const words = (over?: Partial<RackState>): string => html(over).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
/** What its buttons do, but for those that turn to another page. */
const buttons = (over?: Partial<RackState>): string[] => [...html(over).matchAll(/data-press="([^"]*)"/g)].map(([, what]) => what).filter((what) => !what.startsWith('page:'));
const pages = (over?: Partial<RackState>): string[] => [...html(over).matchAll(/data-press="page:([^"]*)"/g)].map(([, what]) => what);
/** What is picked of several. */
const picked = (over?: Partial<RackState>): string[] => [...html(over).matchAll(/data-press="([^"]*)" aria-pressed="true"/g)].map(([, what]) => what);
const held: Held = { kind: 'cargo-crate', crate: { label: { by: bo, at: 1, opens: [] }, ore: oreOf({ iron: 7 }) } };

describe('the panel at a rack', () => {
  it('has a line for each bay: whose crate is in it and how full that is, or room for a new one', () => {
    const crates = new Map<number, Crate | null>([[3, crate({ label: { by: bo, at: 1, opens: [] }, ore: oreOf({ ice: 48 }) })], [0, crate()]]);
    expect(words()).toMatch(/^🏬 RACK BAYS LOG Four crates stand in it, and take no floor\. .* BAY 1 free NEW CRATE BAY 2 free NEW CRATE BAY 3 free NEW CRATE BAY 4 free NEW CRATE$/);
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
    expect(words({ crates, held })).toMatch(/^🏬 RACK BAYS LOG ✋ In your arms: a crate with 7 iron ore\. BAY 1 .* BAY 2 free PUT IT HERE/);
    expect(buttons({ crates, held })).toEqual(['go:0', 'put:1:told', 'put:2:told', 'put:3:told']);
    const jack: Held = { kind: 'pallet-jack', load: held };
    expect([words({ held: jack }), buttons({ held: jack })]).toEqual([expect.stringContaining('🛒 On your pallet jack: a crate with 7 iron ore.'), ['put:0:told', 'put:1:told', 'put:2:told', 'put:3:told']]);
    // Nothing else goes in: with that a new one can be had.
    for (const other of [{ kind: 'parasol' }, { kind: 'pallet-jack' }, { kind: 'pallet-jack', load: { kind: 'sofa-back' } }] as Held[]) expect(buttons({ held: other, why: 'empty' })).toEqual(['new:0', 'new:1', 'new:2', 'new:3']);
    // 🛢️ Not a gas can either, which has a label like a crate's.
    const can: Held = { kind: 'pallet-jack', load: { ...held, kind: 'gas-can' } };
    expect([buttons({ held: can }), words({ held: can })]).toEqual([['new:0', 'new:1', 'new:2', 'new:3'], expect.stringContaining('A gas can is too tall for that. BAY 1 free NEW CRATE')]);
  });

  it('says why that can not be put in, and why nothing came of a button', () => {
    expect([words({ held, why: 'load' }), buttons({ held, why: 'load' })]).toEqual([expect.stringMatching(/iron ore\. The ship cannot carry what is in it\. BAY 1 free BAY 2/), []]);
    expect(words({ why: 'empty' })).not.toContain('nothing in your arms');
    expect(words({ refused: 'Somebody else was faster.' })).toMatch(/NEW CRATE Somebody else was faster\.$/);
  });

  it('says before anything goes in how much of that is for the room, and to nobody who edits it', () => {
    const says = 'Of every 20 units of ore and ice that you put in, 1 is for this room.';
    expect([words({ share: 20 }).includes(`up to ten on one another. ${says} BAY 1 free NEW CRATE`), words({ share: 20, edits: true }).includes('for this room')]).toEqual([true, false]);
    expect(words({ share: 20, held, due: 0 })).toContain(`${says} BAY 1 free PUT IT HERE`);
    expect(words({ share: 20, held, due: 1 })).toContain(`${says} 1 unit of what you have there is for this room. BAY 1`);
    expect(words({ share: 20, held, due: 2 })).toContain(`${says} 2 units of what you have there are for this room. BAY 1`);
    expect(words({ share: 0, held, due: 0 })).not.toContain('for this room');
    // (Nor is there an empty line where there is nothing to say.)
    for (const over of [{}, { held }, { share: 20 as const, edits: true }]) expect(html(over)).not.toMatch(/<div[^>]*>\s*<\/div>/);
  });

  it('has no button to put something in for who may not, but lets them go to what is there', () => {
    const crates = new Map([[0, crate()]]);
    const not = 'The racks here are not for you to put something in. This room’s owner says who may.';
    expect([words({ crates, uses: false, share: 20 }), buttons({ crates, uses: false })]).toEqual([expect.stringMatching(new RegExp(`up to ten on one another\\. ${not} BAY 1 YOUR CRATE empty GO TO IT BAY 2 free BAY 3 free BAY 4 free$`)), ['go:0']]);
    const why = { crates, held, uses: false, why: 'racks' } as const;
    expect([words(why).split(not).length, buttons(why)]).toEqual([2, ['go:0']]);
  });

  it('gives the room’s share to who may edit that, if they have room for it', () => {
    const got = oreOf({ iron: 3, ice: 2 });
    expect([words({ got }).includes('SHARE'), buttons({ got })]).toEqual([false, ['new:0', 'new:1', 'new:2', 'new:3']]);
    expect([words({ got, edits: true }), buttons({ got, edits: true }).at(-1)]).toEqual([expect.stringMatching(/ THE ROOM’S SHARE of what others put in its racks: 3 iron ore and 2 ice\. TAKE IT$/), 'take']);
    expect([words({ got, edits: true, fits: false }), buttons({ got, edits: true, fits: false }).at(-1)]).toEqual([expect.stringMatching(/ 2 ice\. Your pack is full\.$/), 'new:3']);
    expect(words({ edits: true })).not.toContain('SHARE');
  });

  it('has a page for what went in and out, and one more for who may edit the room', () => {
    expect([pages(), picked()]).toEqual([['bays', 'log'], ['page:bays']]);
    expect([pages({ edits: true }), picked({ edits: true, page: 'log' })]).toEqual([['bays', 'log', 'rules'], ['page:log']]);
    // (Somebody else may not edit it any more while they are at that.)
    expect([words({ page: 'rules' }), picked({ page: 'rules' })]).toEqual([words(), ['page:bays']]);
  });
});

describe('what went in and out', () => {
  const line = (over: Partial<LogLine>): LogLine => ({ did: 'in', at: 0, crate: 'crate-a', no: 0, what: oreOf({ iron: 5 }), share: 0, by: ann, label: { by: ann, at: 1, opens: [] }, ...over });
  const log = (...lines: Partial<LogLine>[]): string => words({ page: 'log', log: lines.map(line), now: 3 * 60_000 }).replace('🏬 RACK BAYS LOG RULES ', '').replace('🏬 RACK BAYS LOG ', '');

  it('is said in a sentence each, with the bay and how long ago', () => {
    expect(log({}, { at: 2.9 * 60_000, no: 3, by: bo, share: 1 })).toBe('BAY 1 · 3 min ago You put 5 iron ore in YOUR CRATE. BAY 4 · just now Bo &lt;b&gt; put 5 iron ore in YOUR CRATE. 1 of that went to this room.');
    expect(log({ did: 'out', by: bo, label: { by: bo, at: 1, opens: [] } })).toBe('BAY 1 · 3 min ago Bo &lt;b&gt; took 5 iron ore out of BO &lt;B&gt;’S CRATE.');
    expect(log({ did: 'put', share: 2 }, { did: 'put', what: noOre(), no: 1 })).toBe('BAY 1 · 3 min ago You put YOUR CRATE in, with 5 iron ore in it. 2 of that went to this room. BAY 2 · 3 min ago You put YOUR CRATE in, empty.');
    expect(log({ did: 'took', no: 5 }, { did: 'took', what: noOre(), label: null })).toBe('ON TOP · 3 min ago You took YOUR CRATE out, with 5 iron ore in it. BAY 1 · 3 min ago You took A CRATE out, empty.');
  });

  it('may be nothing yet', () => {
    expect([log(), buttons({ page: 'log' })]).toEqual(['Nothing went in or out so far.', []]);
    expect(words({ page: 'log', refused: 'Somebody else was faster.' })).toMatch(/so far\. Somebody else was faster\.$/);
  });
});

describe('what holds for the racks', () => {
  it('is said by who may edit the room: who else uses them, and the room’s share', () => {
    const rules = { page: 'rules', edits: true, people: [bo] } as const;
    expect(words(rules)).toMatch(/^🏬 RACK BAYS LOG RULES You can edit this room, so you say WHO ELSE CAN PUT SOMETHING IN ITS RACKS: NOBODY BO &lt;B&gt; EVERYBODY And how much of their ore and ice is FOR THE ROOM: NOTHING 1 IN 20 1 IN 10 They see that before they press a button\. .* marked OUT, loader robots put all that stands in it aboard a ferry that unloads everything at a later stop\./);
    expect([buttons(rules), picked(rules)]).toEqual([['for:nobody', 'for:bo-key', 'for:all', 'share:0', 'share:20', 'share:10', 'out:yes'], ['page:rules', 'for:all', 'share:0']]);
    expect(picked({ ...rules, who: [bo], share: 10 })).toEqual(['page:rules', 'for:bo-key', 'share:10']);
    expect(picked({ ...rules, who: [], share: 20 })).toEqual(['page:rules', 'for:nobody', 'share:20']);
  });

  it('🤖 says to everybody that it is marked OUT, and lets who may edit the room mark it', () => {
    expect(words()).not.toContain('OUT:');
    expect(words({ out: true })).toContain('This rack is marked OUT: loader robots put what stands in it aboard');
    expect(buttons({ out: true })).toEqual(['new:0', 'new:1', 'new:2', 'new:3']);
    const rules = { page: 'rules', edits: true } as const;
    expect(buttons(rules).at(-1)).toBe('out:yes');
    expect(buttons({ ...rules, out: true }).at(-1)).toBe('out:no');
    expect(picked({ ...rules, out: true })).toContain('out:no');
    expect(words({ page: 'rules', out: true })).toMatch(/^🏬 RACK BAYS LOG Four/);
  });
});

describe('🧶 rolls of fabric in a rack', () => {
  const [plain, , isle] = KNITS.map(rollOf);
  const pile = (many: number): Crate => crate({ label: { by: ann, at: 1, opens: [], pile: true }, ore: { ...noOre(), [isle]: many } });

  it('lie there without a crate: one goes into a free bay, or onto a pile that has room', () => {
    const crates = new Map([[0, pile(3)], [1, pile(10)], [2, crate()]]);
    expect(buttons({ crates, rolls: [isle] })).toEqual([`on:0:${isle}`, 'go:0', 'go:1', 'go:2', `lay:3:${isle}`, 'new:3']);
    expect(words({ crates, rolls: [isle] })).toMatch(/You have a roll of FAIR ISLE with you\. BAY 1 YOUR PILE OF FABRIC 3 \/ 10 🧶 LAY IT ON TOP GO TO IT BAY 2 YOUR PILE OF FABRIC 10 \/ 10 GO TO IT BAY 3 .* BAY 4 free 🧶 LAY IT HERE NEW CRATE$/);
  });

  it('the player chooses which, if they have more of them', () => {
    expect(buttons({ rolls: [plain, isle] }).slice(0, 3)).toEqual([`hold:${plain}`, `hold:${isle}`, `lay:0:${plain}`]);
    expect(picked({ rolls: [plain, isle] })).toContain(`hold:${plain}`);
  });

  it('stay with who may not use the rack, or has something in their arms', () => {
    const crates = new Map([[0, pile(3)]]);
    expect(buttons({ crates, rolls: [isle], uses: false })).toEqual(['go:0']);
    expect(buttons({ crates, rolls: [isle], held }).filter((what) => /^(lay|on|hold)/.test(what))).toEqual([]);
  });
});
