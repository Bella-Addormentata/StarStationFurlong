// drawers.ts tests: what is said of a drawer under a bunk bed, and which buttons its panel has.

import { describe, expect, it } from 'vitest';
import type { Crate } from './crates';
import { drawerNews, drawerPanelHtml, freeDrawerHtml, frontWords, putAwayWords } from './drawers';
import type { DrawerState } from './drawers';
import { noMaterials } from './moduleBuild';
import { noOre, oreOf } from './ore';

const [ann, bo] = [{ key: 'ann-key', name: 'Ann' }, { key: 'bo-key', name: 'Bo <b>' }];
const drawer = (over: Partial<Crate> = {}, by = ann): Crate => ({ id: 'drawer-a', label: { by, at: 1, opens: [], berth: 'bunk:0' }, ore: noOre(), owes: noOre(), stands: true, ...over });
const state = (over: Partial<DrawerState> = {}): DrawerState => ({
  crate: drawer(), me: ann.key, pack: noOre(), spare: noMaterials(), stuck: noMaterials(), fits: () => 0, left: Infinity, amount: 10, refused: '', free: false, ...over,
});
const words = (html: string): string => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const buttons = (html: string): string[] => [...html.matchAll(/data-press="([^"]*)"/g)].map(([, what]) => what);
const said = (over?: Partial<DrawerState>): string => words(drawerPanelHtml(state(over)));
const pressed = (over?: Partial<DrawerState>): string[] => buttons(drawerPanelHtml(state(over)));

it('🗄️ a drawer has its owner’s name on its front, or that it is free', () => {
  expect([frontWords(drawer()), frontWords(drawer({}, bo)), frontWords(undefined)]).toEqual(['ANN', 'BO <B>', 'FREE']);
});

describe('🗄️ the panel of a drawer', () => {
  it('shows its owner what is in it, and moves that', () => {
    const crate = drawer({ ore: oreOf({ iron: 8, ice: 2 }), owes: oreOf({ copper: 3 }) });
    const mine = { crate, pack: oreOf({ iron: 4 }), fits: (way: string, kind: string) => (kind === 'iron' ? (way === 'in' ? 4 : 8) : 0) };
    expect(said(mine)).toBe('🗄️ YOUR DRAWER Only you can open it. Others can put something in for you. IN IT 10 / 50 ◆ 8 iron ore ◆ 2 ice 3 copper ore came out of it twice. What goes in next makes up for that first. '
      + '1 10 ALL PUT IN, out of your pack (4 / 50) + 4 IRON ORE TAKE OUT, into your pack − 8 IRON ORE');
    expect(pressed(mine)).toEqual(['amount:1', 'amount:10', 'amount:all', 'in:iron', 'out:iron']);
  });

  it('is given up by its owner once it is empty', () => {
    expect(said({ free: true })).toMatch(/^🗄️ YOUR DRAWER Only you can open it\. .* IT IS EMPTY 0 \/ 50 Your pack is empty\. Ore is dug .* GIVE THE DRAWER UP$/);
    expect([pressed({ free: true }), pressed()]).toEqual([['free'], []]);
  });

  it('says when it is full, or the pack or the ship is', () => {
    const full = { crate: drawer({ ore: oreOf({ iron: 50 }) }), pack: oreOf({ ice: 5 }) };
    expect(said(full)).toContain('PUT IN, out of your pack (5 / 50) The drawer is full.');
    expect(said({ ...full, pack: oreOf({ ice: 50 }) })).toContain('Your pack is full.');
    expect(said({ pack: oreOf({ ice: 5 }), left: 0 })).toContain('The ship can carry no more ore');
    expect(said({ refused: 'It is raining.' })).toMatch(/ It is raining\.$/);
  });

  it('is shut for others, who can put something in and take that back', () => {
    const crate = drawer({ ore: oreOf({ iron: 8, ice: 2 }) }, bo);
    const theirs = { crate, pack: oreOf({ iron: 4 }), fits: (way: string, kind: string) => (kind === 'iron' ? (way === 'in' ? 4 : 1) : 0) };
    const says = said(theirs);
    expect(says).toBe('🗄️ BO &lt;B&gt;’S DRAWER Only Bo &lt;b&gt; can open it. You can put something in. IN IT 10 / 50 1 10 ALL PUT IN, out of your pack (4 / 50) + 4 IRON ORE TAKE BACK what you just put in − 1 IRON ORE');
    expect(says).not.toContain('◆');
  });

  it('can be freed by who may edit the room, and says what becomes of what is in it', () => {
    const crate = drawer({ ore: oreOf({ iron: 8 }) }, bo);
    expect(said({ crate, free: true })).toMatch(/ You can edit this room, so you can free it for somebody else\. What is in it stays Bo &lt;b&gt;’s\. FREE THIS DRAWER$/);
    expect(said({ crate: drawer({}, bo), free: true })).toMatch(/ for somebody else\. FREE THIS DRAWER$/);
    expect(pressed({ crate, free: true })).toEqual(['amount:1', 'amount:10', 'amount:all', 'free']);
  });
});

describe('🗄️ at a free drawer', () => {
  const free = (own?: Crate, refused = ''): string => words(freeDrawerHtml({ own, refused }));

  it('says what it is good for, and makes it the player’s', () => {
    expect(free()).toBe('🗄️ A FREE DRAWER Nobody has this one. Make it yours, and only you can open it. It holds 50 units of ore and ice. MAKE IT YOURS');
    expect(buttons(freeDrawerHtml({ own: undefined, refused: '' }))).toEqual(['claim']);
    // (Nor does one say more that they once had, with nothing in it.)
    expect(free(drawer({ stands: false }))).toBe(free());
    expect(free(undefined, 'It is raining.')).toMatch(/ It is raining\. MAKE IT YOURS$/);
  });

  it('has the player’s own move there, from another bed or from where it was put away, with all that is in it', () => {
    const ore = oreOf({ iron: 8, ice: 2 });
    expect(free(drawer())).toMatch(/ Nobody has this one\. Yours can move here: there is one for each player in a room\. MOVE YOUR DRAWER HERE$/);
    expect(free(drawer({ ore }))).toContain('Yours can move here, with 8 iron ore and 2 ice in it: there is one');
    expect(free(drawer({ ore, stands: false }))).toMatch(/ Nobody has this one\. Yours was put away, with 8 iron ore and 2 ice in it\. It can be here from now on\. MAKE IT YOURS$/);
  });
});

it('🗄️ tells its owner of what others put in, and when it was put away, and who did that whose it is', () => {
  expect(drawerNews({ more: oreOf({ iron: 8, ice: 2 }) })).toBe('🗄️ Something was put into your drawer here: 8 iron ore and 2 ice.');
  expect(drawerNews({ away: oreOf({ iron: 8 }) })).toBe('🗄️ Your drawer here was put away, with 8 iron ore in it. Claim another one under a bunk bed, or take that out on the PACK page of your phone.');
  expect(putAwayWords([])).toBe('');
  expect(putAwayWords([drawer({ ore: oreOf({ iron: 8 }) }), drawer({ ore: oreOf({ ice: 2 }) }, { key: 'cy-key', name: 'Cy' })]))
    .toBe(" Ann's drawer under it was put away, with 8 iron ore in it. Cy's drawer under it was put away, with 2 ice in it.");
});
