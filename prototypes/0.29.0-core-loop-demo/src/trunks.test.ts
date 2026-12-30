// trunks.ts tests: what the panel of a room's trunk says, and which buttons it has.

import { describe, expect, it } from 'vitest';
import { THE_ROOM, type Crate, type CrateLabel } from './crates';
import { asThings } from './items';
import { noMaterials } from './moduleBuild';
import { noOre, oreOf } from './ore';
import { takesLine, trunkAwayWords, trunkNews, trunkPanelHtml } from './trunks';
import type { TrayState, TrunkState } from './trunks';

const [ann, bo] = [{ key: 'ann-key', name: 'Ann' }, { key: 'bo-key', name: 'Bo <b>' }];
const tray = (over: Partial<TrayState> = {}, ore = noOre(), opens: CrateLabel['opens'] = []): TrayState => {
  const crate: Crate = { id: 'trunk-a', label: { by: THE_ROOM, at: 0, opens, berth: 'trunk:0' }, ore, owes: noOre(), stands: true };
  return { crate, me: ann.key, pack: noOre(), spare: noMaterials(), stuck: noMaterials(), fits: () => 0, left: Infinity, amount: 10, refused: '', lets: false, people: [bo], ...over };
};
const state = (over: Partial<TrunkState> = {}): TrunkState => ({ things: asThings(undefined), made: [], stays: '', at: -1, wears: 'default', tray: tray(), ...over });
const words = (over?: Partial<TrunkState>): string => trunkPanelHtml(state(over)).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const buttons = (over?: Partial<TrunkState>): string[] => [...trunkPanelHtml(state(over)).matchAll(/data-press="([^"]*)"/g)].map(([, what]) => what);
const things = ['thing:0', 'thing:1', 'thing:2', 'thing:8', 'thing:9', 'thing:10', 'thing:11'];

describe('🧰 the panel of a trunk', () => {
  it('says what is in it, and that everybody finds the same', () => {
    expect(words()).toMatch(/^🧰 THE ROOM’S TRUNK Everybody here finds the same in it\. TOOLS 🔧 📡 🛠️ OUTFITS 🦊 🧢 🧣 🥽 IT IS EMPTY 0 \/ 50 Everybody can take out what they put in themselves\. Your pack is empty\. Ore is dug .+\.$/);
    expect(buttons()).toEqual(things);
    // (What each is called is there for whoever can't tell by the picture.)
    expect([...trunkPanelHtml(state()).matchAll(/aria-label="([^"]*)" title="([^"]*)"/g)].map(([, label, title]) => [label === title, label])).toEqual(
      ['Hex Wrench', 'Hull Scanner', 'Multitool', 'Station Standard', 'Midnight Courier', 'Ember Flightcrew', 'Snowdrift Scout'].map((name) => [true, name]),
    );
  });

  it('shows a tool closer, and an outfit to put on, or that it is on', () => {
    expect(words({ at: 1 })).toContain('🥽 HULL SCANNER · Reads micro-fractures through 40cm of plating. Battery at 62%. 🔧 What is made at an ELECTRONICS BENCH takes one. IT IS EMPTY');
    expect(words({ at: 10 })).toContain('🥽 EMBER FLIGHTCREW · Deep-red flight-deck fur and a knitted scarf. Smells of ozone. PUT IT ON IT IS EMPTY');
    expect([buttons({ at: 1 }), buttons({ at: 10 }), buttons({ at: 10, wears: 'ember' })]).toEqual([things, [...things, 'wear'], things]);
    expect(words({ at: 10, wears: 'ember' })).toContain('Smells of ozone. You are wearing it. IT IS EMPTY');
    // (The one that is looked at is lit, and it may be an empty slot by now.)
    expect(trunkPanelHtml(state({ at: 10 })).match(/data-press="([^"]*)" aria-pressed="true"/g)).toEqual(['data-press="thing:10" aria-pressed="true"']);
    expect(words({ at: 5 })).toBe(words());
  });

  it('🔧 has the tools that players made beside those, to take out again for who may', () => {
    const made = [{ id: 'crate-a', kind: 'driver' as const, by: 'Bo <b>', takes: true }, { id: 'crate-b', kind: 'shears' as const, by: 'Ann', takes: false }];
    expect([words({ made }).includes('TOOLS 🔧 📡 🛠️ ⚡ ✂️ OUTFITS'), buttons({ made }).slice(0, 5)]).toEqual([true, ['thing:0', 'thing:1', 'thing:2', 'made:crate-a', 'made:crate-b']]);
    const at = { made, at: 'crate-a' };
    expect(words(at)).toContain('POWERED DRIVER · Two speeds: loud, and through the wall. 🔧 Machines and robots are done a third sooner with it. It does what the hex wrench does, too. Made by Bo &lt;b&gt;. TAKE IT OUT, IN ITS BOX IT IS EMPTY');
    expect([buttons(at).includes('out-of'), buttons({ made, at: 'crate-b' }).includes('out-of')]).toEqual([true, false]);
    expect(words({ ...at, stays: 'there is no free floor near the trunk' })).toContain('It can’t be taken out now: there is no free floor near the trunk.');
    expect(trunkPanelHtml(state(at)).match(/data-press="([^"]*)" aria-pressed="true"/g)).toEqual(['data-press="made:crate-a" aria-pressed="true"']);
    // (Somebody else has taken it out by now.)
    expect(words({ at: 'crate-c', made: [] })).toBe(words());
  });

  it('moves ore and ice, and says whose the player can take out', () => {
    const fits = (way: string, kind: string): number => (kind === 'iron' ? (way === 'in' ? 4 : 8) : 0);
    const some = { tray: tray({ pack: oreOf({ iron: 4 }), fits }, oreOf({ iron: 12, ice: 2 })) };
    expect(words(some)).toContain('IN IT 14 / 50 ◆ 12 iron ore ◆ 2 ice Everybody can take out what they put in themselves. 1 10 ALL PUT IN, out of your pack (4 / 50) + 4 IRON ORE TAKE OUT what you put in − 8 IRON ORE');
    expect(buttons(some)).toEqual([...things, 'amount:1', 'amount:10', 'amount:all', 'in:iron', 'out:iron']);
    const all = { tray: tray({ pack: oreOf({ iron: 4 }), fits }, oreOf({ iron: 12, ice: 2 }), 'all') };
    expect(words(all)).toContain('Everybody here can take out whatever is in it. 1 10 ALL PUT IN, out of your pack (4 / 50) + 4 IRON ORE TAKE OUT, into your pack − 8 IRON ORE');
    expect(words({ tray: tray({ pack: oreOf({ iron: 4 }) }, oreOf({ iron: 50 })) })).toContain('The trunk is full.');
  });

  it('has who may edit the room say who can take out anything, themselves too', () => {
    expect(buttons({ tray: tray({ lets: true }) })).toEqual([...things, 'for:nobody', 'for:ann-key', 'for:bo-key', 'for:all']);
    const html = trunkPanelHtml(state({ tray: tray({ lets: true }, noOre(), [bo, { key: 'cy-key', name: 'Cy' }]) }));
    expect(html.match(/for:[^"]*" aria-pressed="[^"]*/g)).toEqual(['for:nobody" aria-pressed="false', 'for:ann-key" aria-pressed="false', 'for:bo-key" aria-pressed="true', 'for:cy-key" aria-pressed="true', 'for:all" aria-pressed="false']);
    // (Names are what other players say they are.)
    expect([html.includes('<b>'), html.includes('BO &lt;B&gt;')]).toEqual([false, true]);
    expect(words({ tray: tray({ lets: true }) })).toMatch(/You can edit this room, so you say WHO CAN TAKE OUT ANYTHING, whoever put it in: NOBODY YOU BO &lt;B&gt; EVERYBODY$/);
  });

  it('has nothing to put in or take out where nobody could keep that', () => {
    expect(words({ tray: null })).toMatch(/🥽 Ore and ice can go in here once you are online\.$/);
    expect(buttons({ tray: null })).toEqual(things);
  });
});

it('🧰 says who can take what out of a trunk, to each of them', () => {
  const [cy, dee] = ['Cy', 'Dee'].map((name) => ({ key: name, name }));
  expect([[], 'all' as const, [cy], [cy, ann], [cy, ann, dee]].map((opens) => takesLine({ opens }, ann.key))).toEqual([
    'Everybody can take out what they put in themselves.',
    'Everybody here can take out whatever is in it.',
    'Everybody can take out what they put in themselves, and Cy whatever is in it.',
    'Everybody can take out what they put in themselves, and you and Cy whatever is in it.',
    'Everybody can take out what they put in themselves, and you, Cy and Dee whatever is in it.',
  ]);
});

it('🧰 says what becomes of what is in a trunk that goes', () => {
  expect(trunkAwayWords(oreOf({ iron: 3, ice: 1 }))).toBe(' What players put into it was put away with it: 3 iron ore and 1 ice. They can take that out on the PACK page of their phones.');
  expect(trunkNews(oreOf({ iron: 3 }))).toBe('🧰 The trunk here was put away, with 3 iron ore in it for you. Take that out on the PACK page of your phone.');
});
