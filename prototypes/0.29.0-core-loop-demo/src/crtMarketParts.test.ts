// crtMarketParts.ts: the buttons to choose by, and the numbers to fill in, that the pages of the MARKET app are made of.
// (What the pages do with them is in crtMarketShares.test.ts.)

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { choiceOf, numberField } from './crtMarketParts';
import { beginPages, type FakeElement } from './pageTestKit';

beforeEach(beginPages);
afterEach(() => void vi.unstubAllGlobals());
const fake = (one: HTMLElement): FakeElement => one as unknown as FakeElement;

it('some buttons to choose by say which one is on, in the words of the moment', () => {
  let [on, many]: [string | null, number] = [null, 5];
  const choice = choiceOf(['O2', 'H2'], (one) => `${many} ${one}`, () => on, (one) => { on = one; });
  const seen = (): [string, boolean][] => {
    choice.show();
    return fake(choice.box).children.map((one) => [one.textContent, one.classList.contains('on')]);
  };
  expect(seen()).toEqual([['5 O2', false], ['5 H2', false]]);
  fake(choice.box).children[1].happens('click');
  many = 7;
  expect(seen()).toEqual([['7 O2', false], ['7 H2', true]]);
});

describe('a number to fill in', () => {
  it('is found by the arrow keys: the button before it puts the cursor in there, and Enter and Escape lead back', () => {
    const { label, input } = numberField('HOW MANY', () => '5', () => {});
    const did: string[] = [];
    Object.assign(input, { focus: () => did.push('in there'), select: () => did.push('all of it') });
    Object.assign(label, { focus: () => did.push('back') });
    fake(label).happens('click');
    expect(did.splice(0)).toEqual(['in there', 'all of it']);
    const press = (key: string): void => fake(input).happens('keydown', { key, preventDefault: () => did.push('not sent'), stopPropagation: () => did.push('not heard') });
    for (const key of ['5', 'Backspace', 'ArrowLeft', 'Tab']) press(key);
    expect(did).toEqual([]);
    // (The window behind it would take an Escape as well, and go a page back.)
    for (const key of ['Enter', 'Escape']) {
      press(key);
      expect([key, did.splice(0)]).toEqual([key, ['not sent', 'not heard', 'back']]);
    }
  });

  it('has the keys of a phone for it, and room for so many letters', () => {
    const has = ({ input }: ReturnType<typeof numberField>): unknown[] => [input.inputMode, input.maxLength, input.getAttribute('aria-label')];
    expect(has(numberField('HOW MANY', () => '', () => {}))).toEqual(['numeric', 9, 'HOW MANY']);
    expect(has(numberField('EACH', () => '', () => {}, { mode: 'decimal', most: 20 }))).toEqual(['decimal', 20, 'EACH']);
  });

  it('is left alone while they type, and says something else once it is something else', () => {
    let text = '5';
    const { input, show } = numberField('HOW MANY', () => text, (typed) => { text = typed; });
    const [written, now] = [[] as string[], { value: '' }];
    Object.defineProperty(input, 'value', { get: () => now.value, set: (to: string) => void written.push(now.value = to) });
    show();
    show();
    now.value = '57';
    fake(input).happens('input');
    show();
    expect([text, written]).toEqual(['57', ['5']]);
    text = '4';
    show();
    expect(written).toEqual(['5', '4']);
  });
});
