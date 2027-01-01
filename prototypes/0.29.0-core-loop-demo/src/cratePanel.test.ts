// cratePanel.ts tests: what a crate's panel and its plate say, and which buttons there are.

import { describe, expect, it } from 'vitest';
import { cratePanelHtml, crateTitle, leftForYou, moveRefusal, opensLine, plateWords } from './cratePanel';
import type { CrateState, Sending } from './cratePanel';
import { NO_GADGETS, type SomeCargo } from './cargo';
import { MAX_NAMED } from './crates';
import type { Crate, CrateLabel, Place } from './crates';
import type { Asked } from './deliverHere';
import type { Listing } from './market';
import { noMaterials } from './moduleBuild';
import type { Materials } from './moduleBuild';
import { KNITS } from './knitTestKit';
import { noOre, oreOf } from './ore';
import { PACK_LIMIT } from './orePack';
import { rollOf } from './rolls';
import type { Deal } from './stallPanel';

const ann = { key: 'ann-key', name: 'Ann' };
const bo = { key: 'bo-key', name: 'Bo' };
const cy = { key: 'cy-key', name: 'Cy <3' };
const label = (opens: CrateLabel['opens'] = [], by = ann): CrateLabel => ({ by, at: 1, opens });
/** The same on its way to the Moon. */
const moon = { station: 'moon', room: 'moon-dock', name: 'Moon base' };
const going = (opens?: CrateLabel['opens']): CrateLabel => ({ ...label(opens), to: { ...moon, at: 9 } });
const crate = (cargo: SomeCargo = {}, opens?: CrateLabel['opens'], more: Partial<Crate> = {}): Crate =>
  ({ id: 'crate-a', label: label(opens), ore: { ...noOre(), ...cargo }, owes: noOre(), stands: true, ...more });
const mats = (more: Partial<Materials>): Materials => ({ ...noMaterials(), ...more });
/** These are the stops to pick from. */
const to = (...stops: Place[]): Sending => ({ stops, calls: stops.map(({ room }) => room), asked: [], sells: [], list: 'off' });
/** Ann at an empty crate of Ann’s own, with an empty pack, in a room with no building materials;
 *  as much of a kind fits as `over.fits` says. */
const at = (over: Partial<CrateState> = {}): CrateState => ({
  crate: crate(), me: ann.key, pack: noOre(), spare: noMaterials(), stuck: noMaterials(), fits: () => 0, left: Infinity, amount: 'all', people: [], sends: to(), lift: false, away: false, rolls: { own: [], sure: null, lays: false }, refused: '', deals: [], stores: { companies: [], sure: '', log: [], now: 0 }, unpacks: { why: 'gone', sure: false }, ...over,
});
/** So much of each kind fits, one way and the other. */
const fits = (goes: SomeCargo, comes: SomeCargo = {}): CrateState['fits'] => (way, kind) => (way === 'in' ? goes : comes)[kind] ?? 0;
const words = (over?: Partial<CrateState>): string => cratePanelHtml(at(over)).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const buttons = (over?: Partial<CrateState>): string[] => [...cratePanelHtml(at(over)).matchAll(/data-press="([^"]*)"/g)].map(([, what]) => what);
/** The buttons of which one holds, with that one marked. */
const picked = (over: Partial<CrateState>): string[] => [...cratePanelHtml(at(over)).matchAll(/data-press="([^"]*)" aria-pressed="true"/g)].map(([, what]) => what);

describe('the plate on a crate', () => {
  const plate = (says: CrateLabel, ore: SomeCargo = {}): [string, string] => plateWords(crate(ore, undefined, { label: says }));

  it('has its owner on it, and who else it is for, two of them by name', () => {
    expect(plate(label())).toEqual(['ANN', '']);
    expect(plate(label('all'))).toEqual(['ANN', 'FOR EVERYBODY']);
    expect(plate(label([bo]))).toEqual(['ANN', 'FOR BO']);
    expect(plate(label([bo, cy]))).toEqual(['ANN', 'FOR BO and CY <3']);
    expect(plate(label([bo, cy, ann]))).toEqual(['ANN', 'FOR BO, CY <3 +1']);
  });

  it('📮 has where it goes on it first, and then whose it is, until it is there', () => {
    expect(plate(going())).toEqual(['MOON BASE', 'FROM ANN']);
    expect([plate(going([bo])), plate(going('all'))]).toEqual([['MOON BASE', 'FROM ANN, FOR BO'], ['MOON BASE', 'FROM ANN, FOR EVERYBODY']]);
    expect(plate({ ...going([bo]), came: cy })).toEqual(['ANN', 'FOR BO']);
  });

  it('📮 has on it what whoever takes it there gets, as far as that is in it', () => {
    const pays = { ...going(), pays: oreOf({ iron: 5, ice: 2 }) };
    expect([plate(pays, { iron: 9, ice: 1 }), plate(pays), plate({ ...pays, opens: [bo] }, { iron: 5 })]).toEqual([
      ['MOON BASE', 'FROM ANN, PAYS 5 IRON ORE AND 1 ICE'], ['MOON BASE', 'FROM ANN'], ['MOON BASE', 'FROM ANN, FOR BO, PAYS 5 IRON ORE']]);
    expect(plate({ ...pays, came: cy }, { iron: 9 })).toEqual(['ANN', '']);
  });
});

describe('whose it is and who opens it', () => {
  it('is said to whoever is at it', () => {
    const [of, can] = ['crate-1', 'can-1'].map((id) => ({ id, label: label() }));
    expect([crateTitle(of, 'ann-key'), crateTitle(of, 'bo-key')]).toEqual(['YOUR CRATE', 'ANN’S CRATE']);
    expect([crateTitle(can, 'ann-key'), crateTitle(can, 'bo-key')]).toEqual(['YOUR GAS CAN', 'ANN’S GAS CAN']);
    expect(opensLine(label(), 'ann-key')).toBe('Only you can open it.');
    expect(opensLine(label([bo, cy]), 'ann-key')).toBe('Only you, Bo and Cy <3 can open it.');
    expect(opensLine(label([bo]), 'bo-key')).toBe('Only you and Ann can open it.');
    expect(opensLine(label([bo]), 'cy-key')).toBe('Only Ann and Bo can open it. You can put something in.');
    expect(opensLine(label('all'), 'cy-key')).toBe('Everybody here can open it.');
    // 🧶 Nobody opens a pile of fabric.
    const pile = (opens?: CrateLabel['opens']): CrateLabel => ({ ...label(opens), pile: true });
    expect([opensLine(pile(), 'ann-key'), opensLine(pile([bo]), 'cy-key'), opensLine(pile('all'), 'cy-key')]).toEqual(['Only you can take from it.', 'Only Ann and Bo can take from it. You can lay one on top.', 'Everybody here can take from it.']);
  });

  it('🚀 is said of a company’s', () => {
    const of = { id: 'crate-1', label: { ...label([], { key: 'co-id', name: 'Acme <3' }), co: true as const } };
    expect([crateTitle(of, 'ann-key'), plateWords({ ...crate({ iron: 5 }), ...of })]).toEqual(['🚀 ACME <3’S CRATE', ['ACME <3', '🚀 COMPANY STORES']]);
    expect(opensLine(of.label, 'ann-key')).toBe('It belongs to the company Acme <3. Its managers can open it, and whoever they let.');
  });

  it('is a friend’s to hear of as they come in', () => {
    expect(leftForYou([crate({ iron: 20, ice: 1 }, [bo])], 'bo-key')).toBe('📦 Ann left a crate here for you: 20 iron ore and 1 ice.');
    expect(leftForYou([crate({ iron: 1 }, [bo]), crate({ iron: 2 }, [bo])], 'bo-key')).toBe('📦 2 crates here have your name on them.');
    // 🎁 Sacks have words of their own, but for those that they hear of together with a crate.
    const sack = { ...crate({ iron: 3 }, [bo]), id: 'sack-a' };
    expect(leftForYou([sack], 'bo-key')).toBe('🎁 Ann has something for you: 3 iron ore. Click the sack with your name on it to take it.');
    expect(leftForYou([crate({ iron: 1 }, [bo]), sack], 'bo-key')).toBe('📦 2 crates and sacks here have your name on them.');
    // 📮 And one that was sent has more to say.
    const sent = crate({ iron: 1 }, [], { label: { ...going([bo]), came: cy } });
    expect([leftForYou([sent], 'bo-key'), leftForYou([sent], 'ann-key'), leftForYou([sent, sent], 'bo-key')]).toEqual([
      '📮 Cy <3 brought you a crate from Ann: 1 iron ore.', '📮 Cy <3 brought your crate here: 1 iron ore.', '📦 2 crates here have your name on them.']);
  });
});

describe('🛠️ the box of a machine', () => {
  const parts = mats({ beam: 4, plate: 2 });
  const inBox = { beam: 4, plate: 2 } as const;
  const boxed = (opens?: CrateLabel['opens'], more: Partial<CrateLabel> = {}): Crate => {
    const one = crate(inBox, opens);
    return { ...one, label: { ...one.label, holds: { kind: 'workbench', parts }, ...more } };
  };

  it('has what is in it on its plate, whose it is, and where it goes', () => {
    expect([plateWords(boxed()), plateWords(boxed([bo])), plateWords(boxed('all'))]).toEqual([['WORKBENCH', 'BY ANN'], ['WORKBENCH', 'BY ANN, FOR BO'], ['WORKBENCH', 'BY ANN, FOR EVERYBODY']]);
    expect(plateWords(boxed([], { to: { ...moon, at: 9 } }))).toEqual(['MOON BASE', 'WORKBENCH, FROM ANN']);
    // 📈 What came out broken says so.
    const broken = { holds: { kind: 'workbench', parts, broken: true as const } };
    expect([plateWords(boxed([bo], broken)), plateWords(boxed([], { ...broken, to: { ...moon, at: 9 } }))]).toEqual([['WORKBENCH', 'BROKEN, BY ANN, FOR BO'], ['MOON BASE', 'BROKEN, WORKBENCH, FROM ANN']]);
    // With something else in it, or not all of it, it is a crate.
    expect(plateWords({ ...boxed(), ore: { ...noOre(), beam: 4 } })).toEqual(['ANN', '']);
  });

  it('is unpacked or taken apart, let to others, sent and picked up, but nothing goes in or out of it', () => {
    const state: Partial<CrateState> = { crate: boxed(), pack: oreOf({ iron: 9 }), fits: () => 9, lift: true, sends: to(moon), unpacks: { why: null, sure: false } };
    expect(words(state)).toMatch(/^🛠️ YOUR BOX Only you can open it\. 🛠️ A workbench , in its box\. It is made of 4 steel beams and 2 hull plates, and weighs as much\. UNPACK IT HERE TAKE IT APART WHO CAN UNPACK IT, beside you\?/);
    expect(buttons(state)).toEqual(expect.arrayContaining(['unpack', 'apart', 'for:nobody', 'for:all', 'send:moon-dock', 'lift']));
    expect(buttons(state).filter((what) => /^(in|out|amount|pays|sell)/.test(what))).toEqual([]);
    expect(words({ ...state, unpacks: { why: null, sure: true } })).toContain('PRESS AGAIN: ONLY ITS MATERIALS ARE LEFT THEN');
    expect(words({ ...state, refused: 'No.' })).toContain('No.');
  });

  it('📈 is repaired first if it came out broken, by whoever it is let to', () => {
    const crate = boxed([], { holds: { kind: 'workbench', parts, broken: true } });
    const repair = { needs: mats({ beam: 1, plate: 1 }), at: { room: mats({ beam: 3, plate: 3 }), crates: noMaterials(), gadgets: NO_GADGETS }, asks: 40, level: 2 };
    const state: Partial<CrateState> = { crate, unpacks: { why: 'broken', sure: false, repair } };
    expect([buttons(state).slice(0, 2), words(state).includes('WHO CAN REPAIR IT, beside you?'), words(state).includes('UNPACK')]).toEqual([['repair', 'apart'], true, false]);
    expect(words({ crate: boxed(), unpacks: { why: null, sure: false, repair: null, whole: true } })).toContain('✅ It is whole again. 🛠️ A workbench , in its box.');
  });

  it('stays shut to whoever it is not for, and where the room is not theirs', () => {
    const others = { crate: boxed(), me: cy.key, unpacks: { why: 'shut' as const, sure: false } };
    expect([buttons(others), words(others).includes('4 steel beams')]).toEqual([[], true]);
    const friend = { crate: boxed([bo]), me: bo.key, unpacks: { why: 'not yours' as const, sure: false } };
    expect([buttons(friend), words(friend).includes('It can only be unpacked where you may change the room.')]).toEqual([['apart'], true]);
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
      crate: crate({ iron: 20, ice: 2 }), pack: oreOf({ iron: 3, silica: 15 }), fits: fits({ iron: 3, silica: 15 }, { iron: 20, ice: 2 }),
    };
    expect(words(state)).toContain('IN IT 22 / 50 ◆ 20 iron ore ◆ 2 ice 1 10 ALL PUT IN, out of your pack (18 / 50) + 3 IRON ORE + 15 SILICA TAKE OUT, into your pack − 20 IRON ORE − 2 ICE');
    expect(words({ ...state, amount: 10 })).toContain('+ 3 IRON ORE + 10 SILICA TAKE OUT, into your pack − 10 IRON ORE − 2 ICE');
    expect(words({ ...state, amount: 1 })).toContain('+ 1 IRON ORE + 1 SILICA TAKE OUT, into your pack − 1 IRON ORE − 1 ICE');
    expect(buttons(state)).toEqual(['amount:1', 'amount:10', 'amount:all', 'in:iron', 'in:silica', 'out:iron', 'out:ice', 'for:nobody', 'for:all']);
    expect(picked({ ...state, amount: 10 })).toEqual(['amount:10', 'for:nobody']);
    expect(cratePanelHtml(at(state))).toContain('width:44.0%');
  });

  it('🚀 lets out of a company’s what the player may take in a day, and who did what', () => {
    const [says, now] = [{ ...label([], { key: 'co-id', name: 'Acme' }), co: true as const }, 9_000_000];
    const log = [{ did: 'out' as const, at: now - 3_600_000, crate: 'crate-a', no: 0, what: oreOf({ iron: 5 }), share: 0, by: bo }];
    const state = (left: number, day = 50, over: Partial<CrateState> = {}): Partial<CrateState> => ({
      crate: crate({ iron: 20 }, [], { label: says }), allowed: { day, left }, fits: fits({}, { iron: Math.min(20, left) }), stores: { companies: [{ id: 'other', name: 'Other' }], sure: '', log, now }, ...over,
    });
    expect(words(state(7))).toMatch(/^📦 🚀 ACME’S CRATE It belongs to the company Acme\. You can take 7 more of 50 units out of its crates today\. IN IT 20 \/ 50 .* TAKE OUT, into your pack − 7 IRON ORE 1 h ago · Bo took 5 iron ore out$/);
    expect(buttons(state(7))).toEqual(['amount:1', 'amount:10', 'amount:all', 'out:iron']);
    // Nothing left, but for what they just put in; and where they may take nothing at all.
    expect(words(state(0, 50, { fits: fits({}, { iron: 2 }) }))).toContain('TAKE BACK what you just put in − 2 IRON ORE');
    expect(words(state(0, 0))).toContain('Its managers can open it, and whoever they let. You can put something in.');
    // With a full pack.
    expect(words(state(7, 50, { fits: () => 0, pack: oreOf({ iron: PACK_LIMIT }) }))).toContain('Your pack is full.');
  });

  it('🚀 lets its owner make it a company’s', () => {
    const stores = { companies: [{ id: 'co-id', name: 'Acme <3' }], sure: '', log: [], now: 0 };
    expect(words({ stores })).toMatch(/ MAKE IT A COMPANY’S, with all that is in it\? 🚀 ACME &lt;3$/);
    expect(buttons({ stores }).at(-1)).toBe('company:ask:co-id');
    expect(buttons({ stores: { ...stores, sure: 'co-id' } }).slice(-2)).toEqual(['company:sure:co-id', 'company:']);
    expect(words({ stores, crate: crate({}, [], { label: label([], bo) }) })).not.toContain('COMPANY');
  });

  it('lets building materials in and out, too: the room’s, and never the pack’s', () => {
    const state: Partial<CrateState> = {
      crate: crate({ iron: 1, beam: 12, pipe: 1 }), pack: oreOf({ iron: 3 }), spare: mats({ beam: 30, plate: 1 }),
      fits: fits({ iron: 3, beam: 30, plate: 1 }, { iron: 1, beam: 12, pipe: 1 }),
    };
    expect(words(state)).toContain('IN IT 14 / 50 ◆ 1 iron ore ◆ 12 steel beams ◆ 1 copper pipe 1 10 ALL PUT IN, out of your pack (3 / 50) + 3 IRON ORE'
      + ' PUT IN, out of this room’s building materials + 30 STEEL BEAMS + 1 HULL PLATE'
      + ' TAKE OUT, into your pack − 1 IRON ORE TAKE OUT, for this room to build with − 12 STEEL BEAMS − 1 COPPER PIPE WHO');
    expect(words({ ...state, amount: 10 })).toContain('+ 10 STEEL BEAMS + 1 HULL PLATE');
    expect(buttons({ ...state, amount: 1 })).toEqual([
      'amount:1', 'amount:10', 'amount:all', 'in:iron', 'in:beam', 'in:plate', 'out:iron', 'out:beam', 'out:pipe', 'for:nobody', 'for:all',
    ]);
    // With nothing in the pack there is still something to put in, as long as it goes in.
    const bare = { crate: crate(), pack: noOre(), spare: mats({ beam: 30 }), fits: fits({ beam: 30 }) };
    expect(words(bare)).toContain('0 / 50 1 10 ALL PUT IN, out of this room’s building materials + 30 STEEL BEAMS WHO');
    expect(words({ ...bare, crate: crate({ beam: 50 }), fits: fits({}, { beam: 50 }) })).toContain('ALL The crate is full. TAKE OUT, for this room to build with − 50 STEEL BEAMS WHO');
    // The ship has them aboard already, and so they go in when no ore does; a full pack is no matter to them.
    expect(words({ ...bare, pack: oreOf({ ice: 50 }), left: 0 })).toContain('building materials together. PUT IN, out of this room’s building materials + 30 STEEL BEAMS WHO');
    expect(words({ crate: crate({ beam: 5 }), pack: oreOf({ ice: 50 }) })).not.toContain('Your pack is full.');
  });

  it('says which building materials stay where they are, as the room can note no more of them', () => {
    const why = 'there is no more space in this room’s building records.';
    // In the crate, to who could take them out: all of them, or some.
    expect(words({ crate: crate({ iron: 2, beam: 5 }), fits: fits({}, { iron: 2 }) })).toContain(`− 2 IRON ORE The crate’s steel beams cannot come out here: ${why} WHO`);
    expect(words({ crate: crate({ beam: 5, plate: 2, pipe: 1 }), fits: fits({}, { plate: 1 }) })).toContain(`− 1 HULL PLATE The crate’s steel beams and copper pipes cannot come out here: ${why} WHO`);
    expect(words({ crate: crate({ beam: 5 }), me: 'cy-key' })).not.toContain(why);
    expect(words({ crate: crate({ iron: 2 }) })).not.toContain(why);
    // In the room, to who could put them in, though there is nothing else to.
    const stay = `This room’s steel beams cannot go in: ${why}`;
    expect(words({ stuck: mats({ beam: 30 }) })).toMatch(new RegExp(`Your pack is empty\\. Ore is dug [^.]+\\. ${stay} WHO`));
    expect(words({ stuck: mats({ beam: 30 }), spare: mats({ plate: 1 }), fits: fits({ plate: 1 }) })).toContain(`+ 1 HULL PLATE ${stay} WHO`);
    expect(words({ stuck: mats({ beam: 30 }), pack: oreOf({ iron: 1 }), fits: fits({ iron: 1 }) })).toContain(`+ 1 IRON ORE ${stay} WHO`);
    // (Some of them still go in.)
    expect(words({ stuck: mats({ beam: 30 }), spare: mats({ beam: 4 }), fits: fits({ beam: 4 }) })).not.toContain(why);
  });

  it('says why nothing more goes in or out', () => {
    const [full, pack] = [crate({ iron: 50 }), oreOf({ silica: 50 })];
    expect(words({ crate: full, pack })).toContain('out of your pack (50 / 50) The crate is full. Your pack is full. WHO');
    expect(words({ crate: crate({ iron: 9 }), pack, left: 0 })).toContain('The ship can carry no more ore: that is all it can take in its crates, its robots’ hoppers and its building materials together. Your pack is full.');
    expect(words({ pack })).not.toContain('Your pack is full.'); // (there is nothing to take out)
    // Full, whatever the ship can carry; and over full, once two had put something in while out of touch.
    expect(words({ crate: full, pack, left: 0 })).toContain('The crate is full.');
    expect(cratePanelHtml(at({ crate: crate({ iron: 80 }), pack }))).toContain('width:100.0%');
    expect(words({ refused: moveRefusal('unsaved') })).toContain('Your pack cannot be saved in this browser, so everything stays where it is.');
    expect(moveRefusal('coming')).toBe('This room is still coming in: try again in a moment.');
  });

  it('🏬 says how much of what goes into one in a rack is for the room, of each kind as much as goes at a press', () => {
    const rack = { uses: true, share: 20 as const, due: (_: unknown, units: number) => Math.floor(units / 20) };
    const state: Partial<CrateState> = { crate: crate({ ice: 2 }), rack, pack: oreOf({ iron: 25, silica: 19 }), spare: mats({ beam: 40 }), fits: fits({ iron: 25, silica: 19 }, { ice: 2 }) };
    expect(words(state)).toContain('PUT IN, out of your pack (44 / 50). Of every 20 units of ore and ice that you put in, 1 is for this room. + 25 IRON ORE (1 FOR THE ROOM) + 19 SILICA TAKE OUT, into your pack − 2 ICE');
    expect(words({ ...state, amount: 10 })).toContain('for this room. + 10 IRON ORE + 10 SILICA TAKE OUT');
    // The button has it for the press, too, which does that or nothing.
    expect(buttons(state)).toEqual(['amount:1', 'amount:10', 'amount:all', 'in:iron:25/1/20', 'in:silica:19/0/20', 'out:ice', 'for:nobody', 'for:all']);
    // (It costs nothing to take something out.)
    expect(words({ ...state, fits: fits({ iron: 25 }, { ice: 40 }) })).toMatch(/TAKE OUT, into your pack − 40 ICE (?!\()/);
    // For nothing, and on the floor, there is nothing to say.
    for (const free of [{ ...state, rack: { uses: true, share: 0 as const, due: () => 0 } }, { ...state, rack: undefined }]) expect(words(free)).toContain('out of your pack (44 / 50) + 25 IRON ORE + 19 SILICA TAKE OUT');
  });

  it('🏬 has nothing put into one in a rack by who may not, who takes out of it what they could before', () => {
    const state: Partial<CrateState> = { crate: crate({ ice: 2 }), rack: { uses: false, share: 20, due: () => 1 }, pack: oreOf({ iron: 25 }), spare: mats({ beam: 40 }), fits: fits({}, { ice: 2 }) };
    expect(words(state)).toMatch(/ 1 10 ALL The racks here are not for you to put something in\. This room’s owner says who may\. TAKE OUT, into your pack − 2 ICE /);
    expect(buttons(state).filter((what) => /^(in|out):/.test(what))).toEqual(['out:ice']);
    expect(words({ ...state, pack: noOre(), spare: noMaterials() })).toContain('The racks here are not for you to put something in.');
  });

  it('says what came out twice', () => {
    expect(words({ crate: crate({}, [], { owes: { ...oreOf({ iron: 4 }), beam: 1 } }) })).toContain('0 / 50 4 iron ore and 1 steel beam came out of it twice. What goes in next makes up for that first.');
  });

  it('to somebody it is not for, has only what they put in themselves to take back', () => {
    const theirs: Partial<CrateState> = { me: 'bo-key', people: [cy], crate: crate({ iron: 9 }), pack: oreOf({ ice: 1 }) };
    expect(words(theirs)).toMatch(/^📦 ANN’S CRATE Only Ann can open it\. You can put something in\. IN IT 9 \/ 50/);
    expect(words(theirs)).not.toMatch(/TAKE|WHO CAN OPEN IT/);
    expect(words({ ...theirs, fits: fits({}, { iron: 2 }) })).toContain('TAKE BACK what you just put in − 2 IRON ORE');
    expect(words({ ...theirs, fits: fits({}, { beam: 3 }) })).toMatch(/TAKE BACK what you just put in − 3 STEEL BEAMS$/);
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

  it('📮 has its owner send it to a stop, if there is one to pick, or keep it here', () => {
    const mars = { station: 'mars', room: 'mars-dock', name: 'Mars <b>' };
    const sends = (over: Partial<CrateState>): string[] => buttons(over).filter((what) => what.startsWith('send:'));
    expect(sends({})).toEqual([]);
    expect(sends({ sends: to(moon, mars) })).toEqual(['send:', 'send:moon-dock', 'send:mars-dock']);
    expect(picked({ sends: to(moon, mars) })).toEqual(['for:nobody', 'send:']);
    expect(words({ sends: to(moon, mars) })).toMatch(/SEND IT TO a stop of a ferry\? NOWHERE MOON BASE MARS &lt;B&gt; Then anybody who goes there can take it along for you\.$/);
    const sent = { crate: crate({}, [], { label: going() }) };
    expect(picked({ ...sent, sends: to(mars, moon) })).toEqual(['for:nobody', 'send:moon-dock']);
    expect(words({ ...sent, sends: to(mars, moon) })).toMatch(/MOON BASE Anybody can pick it up now, to take it there\. It stays shut to who may not open it\. Only who comes by here sees that it is to be brought\. PUT IT ON MARKET, UNDER JOBS$/);
    // It was sent there from somewhere else, and there is no such stop here.
    expect([sends({ ...sent, sends: to(mars) }), sends(sent)]).toEqual([['send:', 'send:mars-dock', 'send:moon-dock'], ['send:', 'send:moon-dock']]);
    // Once it is there it goes nowhere any more.
    const there = { crate: crate({}, [], { label: { ...going(), came: bo } }) };
    expect([sends(there), picked({ ...there, sends: to(mars) })]).toEqual([[], ['for:nobody', 'send:']]);
    // That is for nobody else to say.
    expect(sends({ ...sent, me: 'bo-key', sends: to(mars, moon) })).toEqual([]);
  });

  it('📮 has its owner say what whoever takes it there gets, of what there is enough of in it', () => {
    const pays = (cargo: SomeCargo, pay?: SomeCargo, more: Partial<CrateLabel> = {}): Partial<CrateState> =>
      ({ crate: crate(cargo, [], { label: { ...going(), ...(pay && { pays: oreOf(pay) }), ...more } }) });
    const [all, on] = [buttons, picked].map((which) => (over: Partial<CrateState>): string[] => which(over).filter((what) => what.startsWith('pay:')));
    expect(all(pays({ iron: 12, ice: 5, silica: 4, beam: 30 }))).toEqual(['pay:', 'pay:iron:5', 'pay:iron:10', 'pay:ice:5']);
    expect(words(pays({ iron: 12, ice: 5 }))).toMatch(/to who may not open it\. WHOEVER TAKES IT THERE GETS, out of it NOTHING 5 IRON ORE 10 IRON ORE 5 ICE Only who comes by here sees that it is to be brought\. PUT IT ON MARKET, UNDER JOBS$/);
    expect(all(pays({ iron: 50 }))).toEqual(['pay:', 'pay:iron:5', 'pay:iron:10', 'pay:iron:20']);
    expect([on(pays({ iron: 20 })), on(pays({ iron: 20 }, { iron: 5 })), on(pays({ iron: 20, ice: 5 }, { ice: 5 }))]).toEqual([['pay:'], ['pay:iron:5'], ['pay:ice:5']]);
    // Of what it says by now there may be less, or it may be what a later version of the game lets one say.
    expect([all(pays({ iron: 2 }, { iron: 5 })), on(pays({ iron: 2 }, { iron: 5 })), on(pays({ iron: 20, ice: 5 }, { iron: 5, ice: 5 })), on(pays({ iron: 20 }, { iron: 7 }))]).toEqual([['pay:'], [], [], []]);
    expect(words(pays({ iron: 2 }, { iron: 5 }))).toContain('📮 It goes to Moon base. Whoever takes it there gets 2 iron ore out of it. IN IT');
    // There is nothing to say as long as there is not enough in it, or it goes nowhere, or by anybody else.
    expect([all(pays({ iron: 4 })), all({ sends: to(moon), crate: crate({ iron: 20 }) }), all(pays({ iron: 20 }, undefined, { came: bo })), all({ ...pays({ iron: 20 }, { iron: 5 }), me: 'bo-key' })]).toEqual([[], [], [], []]);
  });

  it('📮 has who asks for it, and where to send it for them, also where no ferry from here calls', () => {
    const mars = { station: 'mars', room: 'mars-dock', name: 'Mars <b>' };
    const asks = (name: string, units: number, place: Place): Asked => ({ ask: { name, units, good: 'iron' }, of: {}, place }) as unknown as Asked;
    const asked = { stops: [moon, mars], calls: ['moon-dock'], asked: [asks('Bo', 10, moon), asks('Cy <3', 1, mars), asks('Di', 2, moon)], sells: [], list: 'off' as const };
    expect(words({ sends: asked })).toMatch(new RegExp('📮 Bo asks you to send 10 iron ore to Moon base\\. 📮 Cy &lt;3 asks you to send 1 iron ore to Mars &lt;b&gt;\\. No ferry from here calls at Mars &lt;b&gt;\\.'
      + ' 📮 Di asks you to send 2 iron ore to Moon base\\. SEND IT TO MOON BASE SEND IT TO MARS &lt;B&gt; Your pack is empty'
      + '.* SEND IT TO a stop of a ferry\\? NOWHERE MOON BASE MARS &lt;B&gt; Then anybody who goes there can take it along for you\\.$'));
    expect(buttons({ sends: asked })).toEqual(['send:moon-dock', 'send:mars-dock', 'for:nobody', 'for:all', 'send:', 'send:moon-dock', 'send:mars-dock']);
    expect(words({ sends: { ...asked, calls: [], stops: [mars], asked: [] } })).toMatch(/ SEND IT THERE\? NOWHERE MARS/);
    expect(words({ sends: asked, me: 'bo-key' })).not.toContain('asks you');
  });

  it('📮 has what it is for sale for there, and that it is not for sale here any more', () => {
    const listing = { good: 'iron', units: 12, price: { good: 'copper', pay: 1, for: 2 }, least: 2, id: 'a', rev: 1 } as Listing;
    const deals = [{ listing, left: 12, there: 12, most: 0, needs: null } as unknown as Deal];
    expect(words({ sends: to(moon), deals })).toMatch(/can take it along for you\. It is no longer for sale here then, but there, for the same\.$/);
    const sent = { crate: crate({}, [], { label: going() }), sends: { ...to(moon), sells: [listing, { ...listing, good: 'ice' as const, units: 1, price: { good: 'silica' as const, pay: 3, for: 1 } }] } };
    expect(words(sent)).toMatch(/may not open it\. 🏷️ For sale there: 12 iron ore, 1 copper ore for each 2 iron ore\. What others pay waits for you there\. 🏷️ For sale there: 1 ice, 3 silica for each ice\. What others pay waits for you there\. Only who comes by here sees that it is to be brought\. PUT IT ON MARKET, UNDER JOBS$/);
  });

  it('📋 says whether everybody hears of it on MARKET, and has its owner say so', () => {
    const list = (is: Sending['list'], over: Partial<CrateState> = {}): Partial<CrateState> => ({ crate: crate({}, [], { label: going() }), sends: { ...to(moon), list: is }, ...over });
    const press = (over: Partial<CrateState>): string[] => buttons(over).filter((what) => what.startsWith('list:'));
    expect([press(list('off')), press(list('on')), press(list('full'))]).toEqual([['list:on'], ['list:off'], ['list:off']]);
    expect(words(list('on'))).toMatch(/📋 It is on MARKET, under JOBS, for everybody to see\. TAKE IT OFF THERE$/);
    expect(words(list('full'))).toMatch(/📋 It is not on MARKET yet: no more than 20 of yours can be under JOBS at a time\. TAKE IT OFF THERE$/);
    // It goes nowhere, or it is not theirs.
    expect([press(list('off', { crate: crate() })), press(list('on', { me: 'bo-key' }))]).toEqual([[], []]);
  });

  it('📮 says where it goes, or who brought it', () => {
    const says = (over: Partial<CrateLabel>): string => words({ me: 'bo-key', crate: crate({}, [], { label: { ...going([bo]), ...over } }) });
    expect(says({})).toContain('Only you and Ann can open it. 📮 It goes to Moon base. Whoever goes there can take it along. IT IS EMPTY');
    expect(says({ came: cy })).toContain('Only you and Ann can open it. 📮 Cy &lt;3 brought it here. IT IS EMPTY');
    expect(says({ to: undefined })).toContain('Only you and Ann can open it. IT IS EMPTY');
  });

  it('has only those on it to take off once no more names fit', () => {
    const many = Array.from({ length: MAX_NAMED }, (_, i) => ({ key: `k${i}`, name: `N${i}` }));
    const state: Partial<CrateState> = { crate: crate({}, many), people: [bo, many[2]] };
    expect(buttons(state)).toEqual(['for:nobody', 'for:k2', ...many.filter(({ key }) => key !== 'k2').map(({ key }) => `for:${key}`), 'for:all']);
    expect(words(state)).toMatch(/EVERYBODY No more than 8 names fit on it\. Take one off to put another on\.$/);
    expect(buttons({ ...state, crate: crate({}, many.slice(1)) })).toContain('for:bo-key');
  });
});

describe('🧶 a pile of fabric', () => {
  const [plain, , isle] = KNITS.map(rollOf);
  const pile = (cargo: SomeCargo, opens?: CrateLabel['opens']): Crate => crate(cargo, undefined, { label: { ...label(opens), pile: true } });

  it('is no crate: it says which rolls lie there, and lets its owner take one, or have others do so', () => {
    const over = { crate: pile({ [isle]: 2, [plain]: 1 }), people: [bo], rolls: { own: [plain], sure: null, lays: true } };
    expect(words(over)).toMatch(/^🧶 YOUR PILE OF FABRIC Only you can take from it\. ROLLS ON ONE ANOTHER 3 \/ 10 2 rolls of FAIR ISLE .* PUT ONE OF YOURS ON TOP PLAIN WHO CAN TAKE FROM IT, beside you\? NOBODY BO EVERYBODY/);
    expect(buttons(over).slice(0, 7)).toEqual([`out1:${isle}`, `rug:${isle}`, `ravel:${isle}`, `out1:${plain}`, `rug:${plain}`, `ravel:${plain}`, `in1:${plain}`]);
    // Nothing else goes in, whatever is in the pack.
    expect(buttons({ ...over, pack: { ...noOre(), iron: 9 } }).some((what) => what.includes('iron'))).toBe(false);
  });

  it('has nothing for others to take, but they may lay one on top', () => {
    const over = { crate: pile({ [isle]: 1 }), me: cy.key, rolls: { own: [plain], sure: null, lays: false } };
    expect(buttons(over)).toEqual([`in1:${plain}`]);
    expect(words(over)).toMatch(/^🧶 ANN’S PILE OF FABRIC Only Ann can take from it\. You can lay one on top\./);
    expect(buttons({ ...over, crate: pile({ [isle]: 1 }, 'all') })).toEqual([`out1:${isle}`, `ravel:${isle}`, `in1:${plain}`]);
  });

  it('is full with ten', () => {
    const over = { crate: pile({ [isle]: 10 }), rolls: { own: [plain], sure: isle, lays: false } };
    expect([words(over).includes('No more go on this pile.'), buttons(over).includes(`in1:${plain}`), words(over).includes('PRESS AGAIN')]).toEqual([true, false, true]);
  });

  it('a crate has them among other things, each with its picture', () => {
    const over = { crate: crate({ [isle]: 2, iron: 1 }), pack: { ...noOre(), [plain]: 1 }, fits: fits({ [plain]: 1 }, { [isle]: 2, iron: 1 }) };
    expect(words(over)).toMatch(/PUT IN, out of your pack .*\+ 1 ROLL OF PLAIN .*TAKE OUT.* − 1 IRON ORE .*− 2 ROLLS OF FAIR ISLE/);
  });
});

it('🏷️ says what is on a label on it, and lets its owner stick one on, or peel it off', () => {
  const kind = 'pageabcdefghijkl' as const;
  const tags = [{ kind, title: 'Ice <b>', copies: 3 }];
  const tagged = crate({}, undefined, { label: { ...label(), tag: { title: 'Copper <ore>', line: 'From <far> away', ink: 'black' } } });
  expect([words({ tags }), words({ tags: [] }).includes('LABEL')]).toEqual([expect.stringContaining('🏷️ STICK A LABEL ON IT “ICE &lt;B&gt;” (3)'), false]);
  expect(words({ crate: tagged, tags })).toMatch(/^📦 YOUR CRATE “COPPER &lt;ORE&gt;” Only you can open it\. 🏷️ From &lt;far&gt; away .* 🏷️ A LABEL IS ON IT PUT “ICE &lt;B&gt;” OVER IT \(3\) PEEL IT OFF/);
  expect(buttons({ crate: tagged, tags }).filter((what) => /stick|peel/.test(what))).toEqual([`stick:${kind}`, 'peel']);
  const theirs = { crate: tagged, me: bo.key };
  expect([words(theirs).includes('ANN’S CRATE “COPPER &lt;ORE&gt;”'), words(theirs).includes('🏷️ From &lt;far&gt; away'), buttons(theirs).some((what) => /stick|peel/.test(what))]).toEqual([true, true, false]);
});
