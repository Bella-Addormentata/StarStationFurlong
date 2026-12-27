// tellNews.ts tests: news that come while a player is still reading the last are told with those.

import { expect, it, vi } from 'vitest';

const hints = vi.hoisted(() => [] as Array<[string, number]>);
vi.mock('./hud', () => ({ showHint: (text: string, ms: number) => { hints.push([text, ms]); } }));

import { forgetNews, tellNews } from './tellNews';

const tell = (at: number, ...says: string[]): void => tellNews(says.map((one) => ({ says: one })), at);

it('tells the player what is new, and once more what they may not have read yet', () => {
  tell(0, 'Ann left you 3 ice.');
  // Nothing new says nothing, and what was there stays.
  tell(10);
  tell(6999, 'Your drawer was emptied.', 'The room got 1 iron ore.');
  expect(hints.splice(0)).toEqual([['Ann left you 3 ice.', 7000], ['Ann left you 3 ice. Your drawer was emptied. The room got 1 iron ore.', 15000]]);
  // Each only once, though it comes again, and no longer than it was to be read.
  tell(7000, 'Your drawer was emptied.');
  tell(21999, 'Cy left you 1 ice.');
  expect(hints.splice(0)).toEqual([
    ['Ann left you 3 ice. The room got 1 iron ore. Your drawer was emptied.', 15000],
    ['Ann left you 3 ice. The room got 1 iron ore. Your drawer was emptied. Cy left you 1 ice.', 19000],
  ]);
  tell(21999 + 19000, 'Done.');
  expect(hints.splice(0)).toEqual([['Done.', 7000]]);
});

it('says only the last of what is about the same', () => {
  const swap = (says: string, about: string, at: number): void => tellNews([{ says, about }], at);
  swap('Bo wants to swap.', 'bo', 1e6);
  swap('Cy wants to swap.', 'cy', 1e6 + 1);
  tell(1e6 + 2, 'Ann left you 3 ice.');
  swap('You gave Bo 1 ice.', 'bo', 1e6 + 3);
  tell(1e6 + 4, 'The room got 1 iron ore.');
  expect(hints.splice(0).at(-1)![0]).toBe('Cy wants to swap. Ann left you 3 ice. You gave Bo 1 ice. The room got 1 iron ore.');
});

it('says nothing again of a room that the player has left', () => {
  tell(1.5e6, 'Ann left you 3 ice.');
  forgetNews();
  tell(1.5e6 + 1, 'The room got 1 iron ore.');
  expect(hints.splice(0).at(-1)).toEqual(['The room got 1 iron ore.', 7000]);
});

it('does not go on for ever about what was before', () => {
  for (let i = 0; i < 9; i++) tell(2e6 + i, `${i}.`);
  expect(hints.at(-1)).toEqual(['4. 5. 6. 7. 8.', 23000]);
  // All that is new is told, however much that is.
  tell(2e6 + 10, 'a.', 'b.', 'c.', 'd.', 'e.', 'f.');
  expect(hints.at(-1)).toEqual(['5. 6. 7. 8. a. b. c. d. e. f.', 43000]);
});
