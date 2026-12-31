// swapPanel.ts tests: what the panel at a mat says to either of two players, with no more buttons
// than there is something for, and what they hear of.

import { describe, expect, it, vi } from 'vitest';
import { KNITS } from './knitTestKit';
import type { OreCount } from './ore';
import { noOre, oreAndMore, oreOf } from './ore';
import { rollOf } from './rolls';
import { betweenTwo, okTo, swapLines, swapPanelHtml, swapWords } from './swapPanel';
import type { SwapState } from './swapPanel';
import type { Swap } from './swapsHere';

const bo = { key: 'bo-key', name: 'Bo <b>' };
const none = noOre();
const swapOf = (over: Partial<Swap> = {}): Swap => ({
  mat: 'mat-x', on: { a: 'swap-xa', b: 'swap-xb' }, out: true, other: bo, side: 'a', deal: { n: 3, made: new Map(), gave: { a: none, b: none } }, said: {}, at: 'p',
  put: 6, lie: { a: none, b: none }, waits: { a: none, b: none }, owes: { put: none, get: none }, ok: { a: false, b: false }, bound: false, asked: false, ...over,
});
const state = (swap: Partial<Swap> = {}, over: Partial<SwapState> = {}): SwapState =>
  ({ swap: swapOf(swap), here: true, pack: none, fits: () => 0, left: Infinity, amount: 10, refused: '', ...over });
const words = (...of: Parameters<typeof state>): string => swapPanelHtml(state(...of)).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const buttons = (...of: Parameters<typeof state>): string[] => [...swapPanelHtml(state(...of)).matchAll(/data-press="([^"]*)"/g)].map(([, what]) => what.replace(/&quot;/g, '"'));

/** Four of iron ore on the one side, for two of ice on the other. */
const lie = { a: oreOf({ iron: 4 }), b: oreOf({ ice: 2 }) };

describe('the panel at a mat', () => {
  it('says what either side gives, and what there is to do before the two can say OK', () => {
    expect(words()).toBe('🤝 SWAP WITH BO &lt;B&gt; YOU GIVE Nothing yet. There is nothing in your pack to put here. BO &lt;B&gt; GIVES Nothing yet. '
      + 'Once there is something on both sides, both of you say OK to it. Then they change hands at the same moment. YOUR PACK 0 / 50');
    expect(words({ lie: { ...lie, b: none } })).toContain('YOU GIVE 4 iron ore. There');
    // What is on whose side is the same to both of them.
    expect(words({ lie, side: 'b' })).toMatch(/YOU GIVE 2 ice\..* GIVES 4 iron ore\./);
    expect(buttons()).toEqual([]);
  });

  it('has a picture of what is on each roll of fabric, on either side', () => {
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => null, toDataURL: () => 'data:image/png;base64,x' }) });
    const [plain, , isle] = KNITS.map(rollOf);
    const html = swapPanelHtml(state({ lie: { a: oreOf({ [isle]: 1 }), b: oreOf({ [plain]: 2, iron: 1 }) } }));
    const [mine, theirs] = html.split('GIVES<');
    expect([mine, theirs].map((side) => side.match(/<img /g)?.length)).toEqual([1, 1]);
    expect(swapPanelHtml(state({ lie }))).not.toContain('<img');
    vi.unstubAllGlobals();
  });

  it('has a button for each kind that can go there, or come back, with as much as goes at a press', () => {
    const fits: SwapState['fits'] = (way, kind) => (way === 'in' ? { iron: 30, ice: 3 } : { iron: 4 } as Partial<OreCount>)[kind as 'iron'] ?? 0;
    const some = { fits, pack: oreOf({ iron: 30, ice: 3 }) };
    expect(buttons({}, some)).toEqual(['amount:1', 'amount:10', 'amount:all', 'in:iron:10', 'in:ice:3', 'out:iron:4']);
    expect(words({}, some)).toContain('Nothing yet. 1 10 ALL + 10 IRON ORE + 3 ICE − 4 IRON ORE BO');
    expect(words({}, { ...some, amount: 'all' })).toContain('+ 30 IRON ORE + 3 ICE');
    // Or says why nothing can.
    expect(words({}, { pack: oreOf({ iron: 5 }) })).toContain('There is no more room on your side.');
    expect(words({}, { pack: oreOf({ iron: 5 }), left: 0 })).toContain('The ship can carry no more ore, on a mat either.');
    expect(words({}, { ...some, fits: (way, kind) => (way === 'in' ? 0 : fits(way, kind)) })).toContain('no more room on your side. − 4 IRON ORE');
  });

  it('names both sides on the button that says OK, which is to that and to nothing else', () => {
    const swap = swapOf({ lie });
    expect(words({ lie })).toContain('OK: 4 IRON ORE FOR 2 ICE Nothing changes hands until both of you have said OK to the same.');
    expect(words({ lie, side: 'b' })).toContain('OK: 2 ICE FOR 4 IRON ORE');
    expect(buttons({ lie })).toEqual([okTo(swap)]);
    expect(words({ lie, ok: { a: false, b: true } })).toContain('Bo &lt;b&gt; says OK to this. If you do, too, both sides change hands.');
    const other = [{ lie: { ...lie, b: oreOf({ ice: 3 }) } }, { lie: { a: lie.b, b: lie.a } }, { deal: { ...swap.deal, n: 4 } }, { put: 8 }].map((over) => okTo(swapOf({ lie, ...over })));
    expect(new Set([okTo(swap), ...other]).size).toBe(5);
    // Nor is there one while only one of them gives something.
    for (const one of ['a', 'b'] as const) expect(buttons({ lie: { ...lie, [one]: none } })).toEqual([]);
  });

  it('has nothing more to press for who said OK, but to take that back', () => {
    const fits = () => 9;
    expect(buttons({ lie, ok: { a: true, b: false } }, { fits })).toEqual(['not']);
    expect(words({ lie, ok: { a: true, b: false } })).toContain('You said OK. Both sides change hands as soon as Bo &lt;b&gt; says OK, too. TAKE BACK YOUR OK');
    expect(words({ lie, ok: { a: true, b: false } }, { here: false })).toMatch(/is not here now\..*You said OK\. Bo &lt;b&gt; has to be here for the swap\./);
    // The other game has the last word on that. Until then they can touch nothing.
    const bound = { lie, side: 'b' as const, bound: true };
    expect([buttons({ ...bound, ok: { a: false, b: true } }, { fits }), buttons({ ...bound, asked: true }, { fits }), buttons(bound, { fits })]).toEqual([['not'], [], ['not']]);
    expect(words(bound)).toContain('Bo &lt;b&gt; has changed something. TAKE BACK YOUR OK');
    expect(words({ ...bound, asked: true })).toContain('You take your OK back. Bo &lt;b&gt;’s game will let you go in a moment.');
    expect(words({ ...bound, asked: true }, { here: false })).toContain('You take your OK back. YOUR PACK');
  });

  it('has them take what they got, if there was no room for that, and says so of the other', () => {
    const waits = { a: oreOf({ copper: 5 }), b: oreOf({ silica: 1 }) };
    expect(words({ waits })).toContain('1 silica on Bo &lt;b&gt;’s side: that is yours now. TAKE IT Bo &lt;b&gt; still has to take 5 copper ore from your side. YOU GIVE');
    expect(words({ waits, side: 'b' })).toContain('5 copper ore on Bo &lt;b&gt;’s side: that is yours now.');
    expect([buttons({ waits }), buttons({ waits: { ...waits, b: none } })]).toEqual([['take'], []]);
    const full = { pack: oreOf({ iron: 50 }) };
    expect([buttons({ waits }, full), words({ waits }, full)]).toEqual([[], expect.stringContaining('Your pack is full.')]);
  });

  it('says where that goes which they had twice, at two computers', () => {
    expect(words({ owes: { put: oreOf({ ice: 3 }), get: none } })).toContain('You took back 3 ice that you had given away by then. What you put down makes up for that first. YOU GIVE');
    expect(words({ owes: { put: none, get: oreOf({ iron: 2 }) } })).toContain('You took 2 iron ore from Bo &lt;b&gt;’s side twice. That goes off what you get next. YOU GIVE');
  });

  it('says why nothing came of the last button', () => {
    expect(words({}, { refused: 'Your pack cannot be saved.' })).toContain('Your pack cannot be saved. YOUR PACK');
  });

  it('names what only a later version of the game knows as that, and never says OK to it unsaid', () => {
    const [more, only] = [{ ...oreOf({ iron: 4 }), helium: 3 } as OreCount, { ...none, helium: 1 } as OreCount];
    expect([oreAndMore(more), oreAndMore(only), oreAndMore(none)]).toEqual([
      '4 iron ore and 3 units of something that your game does not know yet', '1 unit of something that your game does not know yet', '']);
    expect(words({ lie: { a: more, b: only } })).toContain(
      'OK: 4 IRON ORE AND 3 UNITS OF SOMETHING THAT YOUR GAME DOES NOT KNOW YET FOR 1 UNIT OF SOMETHING THAT YOUR GAME DOES NOT KNOW YET');
    expect(okTo(swapOf({ lie: { ...lie, a: more } }))).not.toBe(okTo(swapOf({ lie })));
  });
});

describe('a swap elsewhere', () => {
  it('is told in a few lines, for as far as something lies there', () => {
    expect(swapLines({ swap: swapOf() })).toEqual([]);
    expect(swapLines({ swap: swapOf({ side: 'b', lie, waits: { a: oreOf({ iron: 1 }), b: oreOf({ ice: 7 }) } }) })).toEqual([
      'You put down 2 ice.', 'Bo &lt;b&gt; put down 4 iron ore.', '1 iron ore on Bo &lt;b&gt;’s side: that is yours now.', 'Bo &lt;b&gt; still has to take 7 ice.']);
    const only = (over: Partial<Swap>): string[] => swapLines({ swap: swapOf(over) });
    expect([only({ waits: { a: none, b: oreOf({ ice: 7 }) } }), only({ waits: { a: oreOf({ iron: 1 }), b: none } }), only({ lie: { ...lie, a: none } }), only({ lie: { ...lie, b: none } })]).toEqual([
      ['7 ice on Bo &lt;b&gt;’s side: that is yours now.'], ['Bo &lt;b&gt; still has to take 1 iron ore.'], ['Bo &lt;b&gt; put down 2 ice.'], ['You put down 4 iron ore.']]);
  });

  it('is nothing for others', () => {
    expect(betweenTwo(['Ann', 'Bo'])).toBe('🤝 This is between Ann and Bo.');
  });

  it('is news: that somebody wants one, that an OK is off, what came of it, and what still waits', () => {
    const [other, rest] = [{ key: 'bo-key', name: 'Bo' }, noOre()];
    expect(swapWords({ other, is: 'wants' })).toBe('🤝 Bo wants to swap something with you. Click the mat on the floor.');
    expect(swapWords({ other, is: 'off' })).toBe('🤝 Bo has changed something at your swap, so your OK is off.');
    expect(swapWords({ other, is: 'done', gave: lie.a, got: lie.b, rest })).toBe('🤝 You gave Bo 4 iron ore and got 2 ice.');
    expect(swapWords({ other, is: 'done', gave: lie.a, got: lie.b, rest: oreOf({ ice: 1 }) })).toBe('🤝 You gave Bo 4 iron ore and got 2 ice. Your pack is full, so 1 ice waits on the mat.');
    expect(swapWords({ other, is: 'waits', rest: oreOf({ ice: 1 }) })).toBe('🤝 There is something for you on the mat from your swap with Bo: 1 ice.');
  });
});
