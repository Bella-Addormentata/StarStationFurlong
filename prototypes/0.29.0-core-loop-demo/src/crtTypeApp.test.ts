/**
 * ⌨️ What TYPE says on the desk computer (crtTypeApp.ts), and its small picture on the tube in the room. How a book gets written is in
 * writingHere.test.ts, and the window was tried in a browser.
 */
import { beforeEach, expect, it, vi } from 'vitest';

vi.mock('./identity', () => ({ getPlayerId: () => 'Ann', getPlayerName: () => 'Ann' }));
vi.mock('./keypair', () => ({ getIdentityPub: () => 'ann-key', hasStoredIdentity: () => true }));

import { PAPER } from './bookKinds';
import type { CrtScreenSurface } from './crtDeskScreen';
import { nowWhat, pageWords, paintTypeOnTube, printMs, printerWords, takesOf, thingWords, volumeWords } from './crtTypeApp';
import { KNITS } from './knitTestKit';
import { thingKey } from './recipeBook';
import { pickThing, recipeDraft, writeDown } from './recipeWriting';
import { VOLUMES } from './books';
import { ALL_SHEETS, stripOf } from './typeSheets';
import { callIt, manuscript, writeOn } from './writingHere';
import { noteFound } from './yarnsFound';

let store = new Map<string, string>();
beforeEach(() => {
  store = new Map();
  vi.stubGlobal('localStorage', { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => { store.set(key, value); } });
});
const which = { skill: 'metalwork', vol: 2 } as const;

it('a volume says which levels it is for, and how far it is', () => {
  const all = (level: number): string[] => VOLUMES.map(({ vol }) => volumeWords(manuscript({ skill: 'metalwork', vol }, level)));
  expect(all(40)).toEqual(['1 · 0 TO 25', '2 · 25 TO 50', '3 · 50 TO 75, FROM LEVEL 55', '4 · 75 TO 100, FROM LEVEL 80']);
  writeOn(which, 60_000, 40);
  writeOn({ ...which, vol: 1 }, Infinity, 40);
  expect(all(40).slice(0, 2)).toEqual(['1 · 0 TO 25, ✓', '2 · 25 TO 50, 41%']);
  writeOn(which, Infinity, 40);
  expect([all(40)[1], all(50)[1]]).toEqual(['2 · 25 TO 50, ✓ UP TO 40', '2 · 25 TO 50, 60%']);
});

it('and under the page is what there is to know of it', () => {
  const says = (level: number, writing = false): string => pageWords(manuscript(which, level), writing, level);
  expect([says(12), says(40), says(40, true)]).toEqual([
    'YOU WRITE THIS ONE ONCE YOU ARE AT LEVEL 30 IN METALWORK. YOU ARE AT 12.', 'IT HELPS UP TO LEVEL 40. 3 MINUTES TO GO.',
    '0%, 3 MINUTES TO GO, WHILE YOU SIT HERE. HITTING KEYS HELPS A LITTLE.',
  ]);
  writeOn(which, Infinity, 40);
  expect([says(40), says(50)]).toEqual(['ALL OF IT IS WRITTEN. IT HELPS UP TO LEVEL 40. GET BETTER, AND YOU CAN WRITE MORE.', 'WRITTEN UP TO LEVEL 40. BY NOW YOU COULD WRITE UP TO 50, 2 MINUTES TO GO.']);
  writeOn(which, Infinity, 50);
  expect(says(50)).toBe('ALL OF IT IS WRITTEN. IT HELPS UP TO LEVEL 50.');
});

it('📒 a recipe book is of what they pick', () => {
  const says = (writing = false): string => pageWords(recipeDraft(), writing, 0);
  const mix = { yarn: { cotton: 4, iron: 1, copper: 1 } };
  expect([says(), thingWords(mix, 0), thingWords({ knit: { ...KNITS[0], name: 'Stars' } }, 0.5), thingWords(mix, 1)]).toEqual([
    'PICK WHAT IS IN IT: UP TO 6 OF THE YARNS THAT YOU FOUND AND OF WHAT YOU DREW WITH KNIT-CAD AND SEW-CAD.', 'YARN: OXBLOOD AND VERDIGRIS TWEED COTTON YARN', 'KNIT: STARS, 50%', 'YARN: OXBLOOD AND VERDIGRIS TWEED COTTON YARN, ✓',
  ]);
  noteFound(mix.yarn);
  noteFound({ cotton: 4, gold: 1, iron: 1 });
  for (const yarn of [mix.yarn, { cotton: 4, gold: 1, iron: 1 }]) pickThing(thingKey({ yarn }));
  expect(says()).toBe('WHOEVER READS IT CAN MAKE THAT, TOO. 2 MINUTES TO GO.');
  writeDown(30_000);
  expect(says(true)).toBe('25%, 2 MINUTES TO GO, WHILE YOU SIT HERE. HITTING KEYS HELPS A LITTLE.');
  writeDown(90_000);
  expect(says()).toBe('ALL OF IT IS WRITTEN. WHOEVER READS IT CAN MAKE THAT, TOO.');
});

it('the printer says what it is short of', () => {
  expect([printerWords('away', 9, 2), printerWords('locked', 9, 2), printerWords('ready', 9, null), printerWords('ready', 1, 2), printerWords('ready', 2, 2)]).toEqual([
    'IT IS IN THE DRAWER. PUT IT ON THE DESK', 'IT IS IN THE DRAWER, AND THAT IS LOCKED', 'THERE IS NOTHING TO PRINT YET', 'THIS ONE TAKES 2 STACKS OF PAPER. A WORKBENCH MAKES PAPER OF COTTON', '',
  ]);
  expect([printMs(1), printMs(4)]).toEqual([5500, 13_000]);
});

it('the tube in the room has the page and the bar, inside its window', () => {
  const [boxes, rect]: [number[][], { x: number; y: number; w: number; h: number }] = [[], { x: 25, y: 26, w: 227, h: 150 }];
  const surface = { fillStyle: '', globalAlpha: 1, fillRect: (...box: number[]) => { boxes.push(box); } } as unknown as CrtScreenSurface;
  store.set('ssf-skills', JSON.stringify({ metalwork: 1000, assembly: 0, tailoring: 0, electronics: 0, saved: 0 }));
  callIt({ skill: 'metalwork', vol: 1 }, 'Wwwwwwww wwwwwwwwwwwwwwwwwwwwwwwww');
  paintTypeOnTube(surface, rect);
  const few = boxes.length;
  writeOn({ skill: 'metalwork', vol: 1 }, Infinity);
  paintTypeOnTube(surface, rect);
  expect(boxes.length - few).toBeGreaterThan(few * 3);
  for (const [x, y, w, h] of boxes) expect(x >= rect.x && y >= rect.y && x + w <= rect.x + rect.w && y + h <= rect.y + rect.h, `${[x, y, w, h]}`).toBe(true);
});

it('says of every single sheet what there is to do with it, and how many come out at once', () => {
  const by = { key: 'ann-key', name: 'Ann' };
  const poster = { what: 'poster', title: 'X', ink: 'black', look: 'plain', by } as const;
  const ticket = { what: 'ticket', good: 'party', title: 'X', ink: 'rust', day: 20_819, by, sig: 'x'.repeat(86) } as const;
  const card = { what: 'bizcard', ink: 'black', by, sig: 'x'.repeat(86) } as const;
  expect([nowWhat(poster, 1), nowWhat(poster, 5), nowWhat(ticket, 5), nowWhat(card, 1)]).toEqual([
    'PRINTED. IT IS IN YOUR PACK: HANG IT UP FROM THE PACK PAGE OF YOUR PHONE', 'PRINTED. ALL 5 ARE IN YOUR PACK: HANG THEM UP FROM THE PACK PAGE OF YOUR PHONE',
    'PRINTED. 25 TICKETS ARE IN YOUR PACK, TO GIVE AWAY OR TO SWAP', 'PRINTED. 5 CARDS ARE IN YOUR PACK, TO GIVE AWAY',
  ]);
  expect([takesOf(poster), takesOf(ticket), takesOf(card), stripOf(poster), stripOf(ticket)]).toEqual([{ [PAPER]: 1 }, { [PAPER]: 1, iron: 1 }, { [PAPER]: 1 }, 1, 5]);
  // (A page that says nothing would be a button that nobody understands.)
  for (const [, { button, called, then }] of ALL_SHEETS) expect([button, called, then].every((words) => words !== '' && words === words.toUpperCase())).toBe(true);
});
