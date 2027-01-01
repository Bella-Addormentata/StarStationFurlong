/**
 * 🖼️ Posters (posters.ts), what they look like (posterPaint.ts), and the one that the player makes with TYPE (posterDraft.ts, crtPoster.ts).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./identity', () => ({ getPlayerId: () => 'Ann', getPlayerName: () => 'Ann' }));
vi.mock('./keypair', () => ({ getIdentityPub: () => 'ann-key', hasStoredIdentity: () => true }));

import { monthOf } from './almanac';
import { bookIn, kindOfPrint, learnPrint, sheetIn, sheetOn } from './books';
import { PAPER, isPages, printInfo } from './bookKinds';
import { bookBenchHtml, bindingOf } from './bookBench';
import { cropOf, photoWords } from './crtPhotos';
import { EMPTY_SHEET, inkName } from './crtPoster';
import { inkWords, printerWords, takesOf, takesWords } from './crtTypeApp';
import { oreOf } from './ore';
import { PIXEL_ADVANCE, PIXEL_LINE } from './pixelFont';
import { NEW, drafted, keepPoster, posterDraft } from './posterDraft';
import { paintPoster } from './posterPaint';
import { DOTS, INKS, LOOKS, MAX_HEADLINE, MAX_LINE, asPoster, dotsOf, inDots, isPicture, nameOfSheet, needsOf, pictureOf, type Poster } from './posters';
import { SHEET, setIn } from './sheetKit';
import { dyeOf } from './yarn';

const by = { key: 'ann-key', name: 'Ann' };
const poster: Poster = { what: 'poster', title: 'Race night', line: 'Saturday at the north gate', ink: 'rust', look: 'frame', by };
const { w, h } = DOTS;
const photo = (bright: (x: number, y: number) => number): number[] => Array.from({ length: w * h }, (_, i) => bright(i % w, Math.floor(i / w)));
const picture = pictureOf(inDots(photo((x) => x / w)));

let store = new Map<string, string>();
beforeEach(() => {
  store = new Map();
  vi.stubGlobal('localStorage', { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => { store.set(key, value); } });
});

describe('a poster', () => {
  it('is printed goods like the pages of a book, called by what is on it, and never bound as one', () => {
    const kind = kindOfPrint({ ...poster, title: 'To the moon' });
    expect([isPages(kind), printInfo(kind).name, (sheetIn(kind as never) as Poster).title, bookIn(kind as never)]).toEqual([true, 'poster “To the moon”', 'To the moon', null]);
    expect(kindOfPrint({ ...poster, title: 'To the moon', ink: 'black' })).not.toBe(kind);
    const pack = oreOf({ [kind]: 2, [PAPER]: 5 });
    expect([bindingOf(kind as never, 'card', 1, pack), bookBenchHtml(pack, null).includes('moon'), bookBenchHtml(pack, null).includes('Its pages are bound here')]).toEqual([null, false, true]);
    expect([sheetOn(pack), sheetOn(oreOf({ [PAPER]: 1 })), sheetOn(undefined)]).toEqual([kind, null, null]);
  });
  it('is only what makes sense of what others say, and is called by its own words', () => {
    expect(asPoster({ ...poster, picture })).toEqual({ ...poster, picture });
    expect(asPoster({ ...poster, title: `  a\n<b>${'x'.repeat(99)}`, line: '' })).toEqual({ what: 'poster', title: expect.stringMatching(/^a ?<b>x+$/), ink: 'rust', look: 'frame', by });
    expect([...asPoster({ ...poster, title: 'x'.repeat(99) })!.title].length).toBeLessThanOrEqual(MAX_HEADLINE);
    for (const odd of [null, 3, {}, { ...poster, by: {} }, { ...poster, ink: 'white' }, { ...poster, look: 'wild' }, { ...poster, picture: `${picture}A` }, { ...poster, picture: `<${picture.slice(1)}` }, { ...poster, title: '', line: ' ' }]) expect(asPoster(odd), JSON.stringify(odd)?.slice(0, 80)).toBeNull();
    const kind = kindOfPrint(poster);
    expect([learnPrint('pageaaaaaaaaaaaa', poster), learnPrint(kind, poster)]).toEqual([false, true]);
    expect([nameOfSheet(poster), nameOfSheet({ title: '', line: 'small' }), nameOfSheet({ title: '' })]).toEqual(['Race night', 'small', 'A POSTER']);
  });
  it('takes a stack of paper, and of each ore in its ink a unit', () => {
    expect([needsOf({ ink: 'black' }), needsOf({ ink: 'violet' }), needsOf({ ink: 'blue' })]).toEqual([{ [PAPER]: 1 }, { [PAPER]: 1, cobalt: 1 }, { [PAPER]: 1, silica: 1, copper: 1, anorthite: 1 }]);
    expect([INKS[0], INKS.length, new Set(INKS).size, (INKS as string[]).includes('white')]).toEqual(['black', 8, 8, false]);
  });
});

describe('its picture', () => {
  it('is dots, written down six to a letter', () => {
    const dots = inDots(photo((x, y) => ((x * 7 + y * 13) % 29) / 29));
    expect([isPicture(pictureOf(dots)), dotsOf(pictureOf(dots))]).toEqual([true, dots]);
    expect(pictureOf(dots).length).toBe(1800);
  });
  it('has as much ink as it is dark there, and makes the most of a dull photo', () => {
    const ink = (dots: boolean[], from: number, to: number): number => {
      const there = dots.filter((_, i) => i % w >= from && i % w < to);
      return there.filter(Boolean).length / there.length;
    };
    const ramp = inDots(photo((x) => x / w));
    expect(ink(ramp, 0, 20)).toBeGreaterThan(0.9);
    expect(ink(ramp, 50, 70)).toBeGreaterThan(0.35);
    expect(ink(ramp, 50, 70)).toBeLessThan(0.65);
    expect(ink(ramp, 100, 120)).toBeLessThan(0.1);
    const dull = inDots(photo((x) => 0.4 + (0.2 * x) / w));
    expect([ink(dull, 0, 20) > 0.9, ink(dull, 100, 120) < 0.1]).toEqual([true, true]);
    expect([ink(inDots(photo(() => 1)), 0, w), ink(inDots(photo(() => 0)), 0, w)]).toEqual([0, 1]);
  });
  it('is the middle of the photo, whatever its shape', () => {
    expect([cropOf(400, 300), cropOf(1600, 900), cropOf(300, 400)]).toEqual([{ x: 0, y: 0, w: 400, h: 300 }, { x: 200, y: 0, w: 1200, h: 900 }, { x: 0, y: 87.5, w: 300, h: 225 }]);
  });
});

describe('what it looks like', () => {
  it('has its words as big as they fit, whole, and cuts them only where not even the smallest letters do', () => {
    const fits = ({ lines, scale }: ReturnType<typeof setIn>, wide: number, high: number): boolean =>
      lines.length * PIXEL_LINE * scale <= high && lines.every((line) => [...line].length * PIXEL_ADVANCE * scale <= wide);
    expect(setIn('RACE', 224, 120, 9)).toEqual({ lines: ['RACE'], scale: 9 });
    expect(setIn('RACE NIGHT', 224, 120, 9)).toEqual({ lines: ['RACE', 'NIGHT'], scale: 6 });
    for (const text of ['W', 'Wwwwwwwwwwwwwwwwwwwwwwwwwwwwwwww', 'a b c d e f g h i j k l m n o p', 'x'.repeat(MAX_LINE)]) for (const [wide, high] of [[224, 300], [224, 100], [224, 40]]) expect(fits(setIn(text, wide, high, 9, 1), wide, high), `${text} ${high}`).toBe(true);
    expect(setIn('Wwwwwwwwwwwwwwwwwwwwwwwwwwwwwwww', 224, 300, 9, 2).lines.join('')).toBe('Wwwwwwwwwwwwwwwwwwwwwwwwwwwwwwww');
  });
  it('is never painted beyond its sheet, whatever is on it', () => {
    const long = 'Wwwwwwwwwwwwwwwwwwwwwwwwwwwwwwww';
    // (With a month of six weeks, one of four, and none.)
    for (const month of [undefined, monthOf(Date.UTC(2027, 0, 1)), monthOf(Date.UTC(2026, 1, 1))]) for (const title of ['', 'Go', 'Race night at the north gate', long]) for (const line of [undefined, 'Saturday', long + long]) for (const { look } of LOOKS) for (const pic of [undefined, picture]) {
      let out = 0;
      const colours = new Set<unknown>();
      const c2d = { fillStyle: '' as unknown, fillRect(x: number, y: number, wide: number, high: number) { colours.add(c2d.fillStyle); if (x < 0 || y < 0 || x + wide > SHEET.w || y + high > SHEET.h || wide <= 0 || high <= 0) out++; } };
      paintPoster(c2d as never, { ...poster, title, line, look, picture: pic, month });
      expect([out, colours.size], `${title} ${line} ${look} ${month}`).toEqual([0, 2]);
    }
  });
});

describe('🗓️ a calendar', () => {
  const month = monthOf(Date.UTC(2027, 0, 1));
  it('is a poster with a month on it, and needs nothing else', () => {
    const plain = asPoster({ ...poster, title: '', line: '', month })!;
    expect([plain, nameOfSheet(plain)]).toEqual([{ what: 'poster', title: '', ink: 'rust', look: 'frame', month, by }, 'A CALENDAR']);
    expect([printInfo(kindOfPrint(plain)).name, kindOfPrint({ ...plain, month: month + 1 }) === kindOfPrint(plain)]).toEqual(['calendar', false]);
    for (const odd of [1.5, -1, 1e9, '3', null]) expect(asPoster({ ...poster, month: odd }), `${odd}`).toBeNull();
  });
  it('is kept with the rest of what they make', () => {
    keepPoster({ ...NEW, month });
    expect([posterDraft(), drafted(posterDraft())]).toEqual([{ ...NEW, month }, { what: 'poster', title: '', ink: 'black', look: 'frame', month, by }]);
  });
});

describe('⌨️ the one that they make with TYPE', () => {
  it('is kept as they write it, for each player, and is none for as long as nothing is on it', () => {
    expect([posterDraft(), drafted(NEW)]).toEqual([NEW, null]);
    expect(keepPoster({ ...NEW, title: 'Race ', line: 'soon', ink: 'violet', look: 'dark', picture, photo: 'shot-1' })).toBe(true);
    expect(posterDraft()).toEqual({ title: 'Race ', line: 'soon', ink: 'violet', look: 'dark', picture, photo: 'shot-1' });
    expect(drafted(posterDraft())).toEqual({ what: 'poster', title: 'Race', line: 'soon', ink: 'violet', look: 'dark', picture, by });
    expect(drafted({ ...NEW, picture })).toMatchObject({ title: '', picture });
    for (const key of store.keys()) store.set(key, '{"title":7,"ink":"mud"}');
    expect(posterDraft()).toEqual(NEW);
    for (const key of store.keys()) store.set(key, 'no');
    expect(posterDraft()).toEqual(NEW);
  });
  it('says what each ink is made of, and what is missing for it', () => {
    expect(INKS.map(inkName).slice(0, 5)).toEqual(['SOOT BLACK', 'RUST RED: IRON ORE', 'OCHRE: IRON ORE AND ANORTHITE', 'VERDIGRIS: COPPER ORE', 'EGYPTIAN BLUE: SILICA, COPPER ORE AND ANORTHITE']);
    const takes = takesOf({ ...poster, ink: 'blue' });
    expect([takesWords(takes), inkWords(takes, { silica: 3 }), inkWords(takes, { silica: 1, copper: 1, anorthite: 1 })]).toEqual(['1 STACK OF PAPER, 1 SILICA, 1 COPPER ORE AND 1 ANORTHITE', 'YOU HAVE NO COPPER ORE OR ANORTHITE FOR THIS INK', '']);
    expect([takesWords(takesOf(poster)), takesWords(takesOf({ ...poster, ink: 'black' })), printerWords('ready', 0, 1)]).toEqual(['1 STACK OF PAPER AND 1 IRON ORE', '1 STACK OF PAPER', 'THIS ONE TAKES 1 STACK OF PAPER. A WORKBENCH MAKES PAPER OF COTTON']);
    expect(dyeOf('black').ores).toEqual([]);
  });
  it('calls a photo by its caption, or by when and where it was taken', () => {
    const shot = { caption: '', ts: new Date(2026, 11, 31, 9, 5).getTime(), roomName: 'The Annex' };
    expect([photoWords(shot, 'en-US'), photoWords({ ...shot, caption: 'My ship' })]).toEqual([expect.stringMatching(/^DEC 31 · 09:05 AM · THE ANNEX$/), 'MY SHIP']);
    expect(EMPTY_SHEET).toContain('BIG LETTERS');
  });
});
