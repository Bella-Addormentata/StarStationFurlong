/**
 * 📰 The newspaper (news.ts): what the MARKET puts on it (newsHere.ts), what the player does with TYPE (crtNews.ts), what it looks like
 * (newsPaint.ts), and that who is given one can read it (posterPanel.ts).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./identity', () => ({ getPlayerId: () => 'Ann', getPlayerName: () => 'Ann' }));
vi.mock('./keypair', () => ({ getIdentityPub: () => 'ann-key', hasStoredIdentity: () => true }));
const board = vi.hoisted(() => ({ view: null as unknown, jobs: [] as unknown[] }));
vi.mock('./marketBoard', () => ({ boardView: () => board.view, wantBoard: () => {}, boardWords: () => '' }));
vi.mock('./jobsHere', () => ({ jobsNow: () => board.jobs }));

import { bookIn, isSheet, kindOfPrint, learnPrint, sheetIn } from './books';
import { isPages, printInfo } from './bookKinds';
import { filledWords } from './crtNews';
import { nowWhat, takesOf, takesWords, timesMany } from './crtTypeApp';
import { priceOf, type Listing, type Where } from './market';
import type { OpenJob } from './marketJobs';
import { MAX_HEAD, MAX_NEWS_LINE, MAX_PAPER, MAX_STORY, MOST_LINES, asNews, dateOf, type News } from './news';
import { NOTHING, jobLines, keepNews, marketLines, newsDraft, newsNow, paperOf, plainPaper } from './newsHere';
import { paintNews } from './newsPaint';
import { oreOf } from './ore';
import { DOTS, nameOfSheet, pictureOf } from './posters';
import { sheetLines } from './posterPanel';
import { SHEET } from './sheetKit';

const by = { key: 'ann-key', name: 'Ann' };
const NOW = Date.UTC(2026, 11, 31, 12);
const DAY = NOW / 86_400_000 - 0.5;
const news: News = { what: 'news', title: 'The Furlong Times', head: 'Gold <soon>', story: 'Bring a drill.', day: DAY, market: ['10 iron ore for 1 O2'], jobs: ['Moon to Annex: 5 H2O'], by };
const picture = pictureOf(Array.from({ length: DOTS.w * DOTS.h }, (_, i) => i % 3 === 0));

let store = new Map<string, string>();
beforeEach(() => {
  store = new Map();
  [board.view, board.jobs] = [null, []];
  vi.stubGlobal('localStorage', { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => { store.set(key, value); } });
});

const place = (stationName: string): Where => ({ region: 'planet-sovereign', place: { room: stationName, roomName: '', station: stationName, stationName } });
/** 10 oxygen for 1 water, unless it says something else. */
const listing = (over: Partial<Listing> = {}): Listing => ({
  seller: 'bo', name: 'Bo', id: 'a', rev: 1, from: NOW, until: NOW + 9e6, sold: 0, side: 'sell', good: 'oxygen', units: 100, least: 10, price: priceOf('water', 1, 10), ...place('Furlong'), ...over,
});
const job = (pays: Parameters<typeof oreOf>[0], over: Partial<OpenJob> = {}): OpenJob =>
  ({ job: { sent: 1, again: 0, what: 'crate', from: place('Moonbase'), to: place('The Annex'), pays: oreOf(pays), owner: 'bo', name: 'Bo', entry: {} }, at: place('Moonbase'), has: null, last: 0, ...over }) as OpenJob;

describe('what comes onto it by itself', () => {
  it('is the best price of each good, in what is asked for it most often', () => {
    expect(marketLines([
      listing(), listing({ price: priceOf('water', 1, 20) }), listing({ price: priceOf('iron', 1, 90) }), listing({ side: 'want', price: priceOf('water', 5, 1) }),
      listing({ good: 'iron', side: 'want', price: priceOf('oxygen', 2, 1) }), listing({ good: 'iron', side: 'want', price: priceOf('oxygen', 3, 1) }),
      // (What somebody asks one player for is no news.)
      listing({ good: 'copper', side: 'want', asks: 'ann-key' }),
    ])).toEqual(['20 oxygen for 1 H2O', 'Wanted: 1 iron ore for 3 O2']);
    const kinds = ['iron', 'copper', 'ice', 'silica', 'oxygen', 'water', 'hydrogen'] as const;
    expect(marketLines([...kinds, 'hydrogen' as const].map((good) => listing({ good }))).map((line) => line.split(' ')[1])).toEqual(['hydrogen', 'iron', 'copper', expect.any(String), 'silica', 'oxygen']);
  });
  it('and the jobs that nobody has yet, with the best paid first', () => {
    expect(jobLines([job({ iron: 2 }), job({ iron: 3, gold: 4 }), job({}), job({ gold: 90 }, { has: {} as never })])).toEqual(['Moonbase to The Ann…: 3 FE-ORE, 4 AU-ORE', 'Moonbase to The Annex: 2 FE-ORE', 'Moonbase to The Annex: no pay']);
    expect(jobLines(Array.from({ length: 9 }, () => job({ iron: 1 }))).length).toBe(MOST_LINES.jobs);
  });
  it('with every number whole, however long the names are', () => {
    const far = (from: string, to: string, pays: Parameters<typeof oreOf>[0]): string => jobLines([{ ...job(pays), at: place(from), job: { ...job(pays).job, to: place(to) } }])[0];
    const [long, much] = ['The moon of all moons', { iron: 1250, copper: 1250, silica: 1250, gold: 1250 }];
    expect([far(long, long, { iron: 1250 }), far(long, 'Annex', { iron: 5 }), far('Annex', long, { iron: 5 }), far(long, long, much)]).toEqual([
      'The moon o… to The moon o…: 1,250 FE-ORE', 'The moon of all moons to Annex: 5 FE-ORE', 'Annex to The moon of all moons: 5 FE-ORE', 'The moon… to The moon …: 1,250 FE-ORE, …',
    ]);
    const wants = (pay: number): string[] => marketLines([listing({ side: 'want', good: 'copper', price: { good: 'iron', pay, for: 1000 } })]);
    expect([wants(11), wants(100_001), wants(1_000_001)]).toEqual([['Wanted: 1,000 copper ore for 11 FE-ORE'], ['Wanted: 1,000 CU-ORE for 100,001 FE-ORE'], []]);
    for (const pays of [{}, { iron: 1 }, { iron: 999_999 }, much]) for (const from of ['A', long, '月'.repeat(30)]) for (const to of ['', 'B', long]) {
      const line = far(from, to, pays);
      expect([...line].length <= MAX_NEWS_LINE && asNews({ ...news, jobs: [line] })!.jobs[0] === line, line).toBe(true);
    }
  });
  it('is said on the page of TYPE', () => {
    expect([filledWords(news, ''), filledWords({ market: [], jobs: [] }, 'LOOKING FOR THE BOARD...'), filledWords({ market: ['a', 'b'], jobs: [] }, 'READING THE BOARD...'), filledWords({ market: [], jobs: [] }, '')]).toEqual([
      '1 PRICE AND 1 JOB FROM THE MARKET ARE ON IT BY NOW.', 'LOOKING FOR THE BOARD...', '2 PRICES AND NO JOBS FROM THE MARKET ARE ON IT BY NOW. READING THE BOARD...', 'NO PRICES AND NO JOBS FROM THE MARKET ARE ON IT BY NOW.',
    ]);
  });
});

describe('⌨️ the one that they write', () => {
  it('is a whole one before they write a word, and theirs as they do', () => {
    expect(newsNow(NOTHING, NOW)).toEqual({ what: 'news', title: plainPaper(), head: 'Willemite on Half Crown on January 5', day: DAY, market: [], jobs: [], by });
    [board.view, board.jobs] = [{ listings: [listing()] }, [job({ iron: 2 })]];
    expect(keepNews({ title: 'The Bugle ', head: 'We won', story: 'Ann was first.\nBo was not.', picture, photo: 'shot-1' })).toBe(true);
    expect(newsNow(newsDraft(), NOW)).toEqual({ what: 'news', title: 'The Bugle', head: 'We won', story: expect.stringMatching(/^Ann was first\.\s?Bo was not\.$/), picture, day: DAY, market: ['10 oxygen for 1 H2O'], jobs: ['Moonbase to The Annex: 2 FE-ORE'], by });
    expect(newsDraft()).toMatchObject({ title: 'The Bugle ', story: 'Ann was first.\nBo was not.', photo: 'shot-1' });
    // (A name of letters that nobody can see is none.)
    expect(newsNow({ ...NOTHING, title: '\u200b', head: ' \u200b ' }, NOW)).toEqual(newsNow(NOTHING, NOW));
    for (const odd of ['no', 'null', '7', '{"title":7,"picture":"<b>"}']) {
      for (const key of store.keys()) store.set(key, odd);
      expect(newsDraft(), odd).toEqual(NOTHING);
    }
  });
  it('is called after the station, as far as that fits', () => {
    expect(['', 'FURLONG LOBBY STATION', 'The Annex', 'Station', 'Halfway house of the seven moons', 'W'.repeat(40)].map(paperOf)).toEqual(['The Station Times', 'The FURLONG LOBBY Times', 'The Annex Times', 'The Station Times', 'The Halfway house of Times', 'The Station Times']);
  });
  it('takes a stack of paper a copy, and nothing else', () => {
    expect([takesOf(news), timesMany(takesOf(news), 5), takesWords(timesMany(takesOf({ what: 'poster', title: 'X', ink: 'rust', look: 'plain', by }), 5))]).toEqual([{ pageblank: 1 }, { pageblank: 5 }, '5 STACKS OF PAPER AND 5 IRON ORE']);
    expect([nowWhat(news, 1), nowWhat(news, 5)]).toEqual(['PRINTED. IT IS IN YOUR PACK: GIVE IT AWAY OR HANG IT UP FROM THE PACK PAGE OF YOUR PHONE', 'PRINTED. ALL 5 ARE IN YOUR PACK: GIVE THEM AWAY OR HANG ONE UP FROM THE PACK PAGE OF YOUR PHONE']);
  });
});

describe('a printed one', () => {
  it('is printed goods as a poster is, called by the paper', () => {
    const kind = kindOfPrint(news) as never;
    expect([isPages(kind), isSheet(news), nameOfSheet(news), printInfo(kind).name, bookIn(kind), sheetIn(kind)]).toEqual([true, true, 'The Furlong Times', 'newspaper “The Furlong Times”', null, news]);
    expect(new Set([news, { ...news, day: DAY + 1 }, { ...news, market: [] }, { ...news, jobs: [] }, { ...news, story: 'No.' }, { ...news, head: 'No' }, { ...news, picture }].map(kindOfPrint)).size).toBe(7);
    // (What is a price can't pass for a job.)
    expect(kindOfPrint({ ...news, market: ['a', 'b'], jobs: [] })).not.toBe(kindOfPrint({ ...news, market: ['a'], jobs: ['b'] }));
    expect([learnPrint(kind, news), learnPrint('pagebbbbbbbbbbbb', news)]).toEqual([true, false]);
  });
  it('is only what makes sense of what others say', () => {
    expect(asNews({ ...news, picture })).toEqual({ ...news, picture });
    const long = asNews({ ...news, title: 'x'.repeat(999), head: 'y'.repeat(999), story: 'z'.repeat(999), market: ['w'.repeat(999)] })!;
    expect([[...long.title].length <= MAX_PAPER, [...long.head].length <= MAX_HEAD, [...long.story!].length <= MAX_STORY, [...long.market[0]].length <= MAX_NEWS_LINE]).toEqual([true, true, true, true]);
    for (const odd of [null, 3, {}, { ...news, what: 'poster' }, { ...news, by: {} }, { ...news, title: ' ' }, { ...news, head: 3 }, { ...news, day: 1.5 }, { ...news, day: 3 }, { ...news, picture: 'AAAA' }, { ...news, market: 'gold' }, { ...news, market: Array(7).fill('a') }, { ...news, jobs: Array(5).fill('a') }]) expect(asNews(odd), JSON.stringify(odd)?.slice(0, 90)).toBeNull();
  });
  it('is never painted beyond its sheet, nor one thing over another, whatever is on it', () => {
    const wide = 'W'.repeat(MAX_NEWS_LINE);
    for (const title of ['X', 'W'.repeat(MAX_PAPER), 'The Silent Ring Morning News']) for (const head of ['Go', 'w'.repeat(MAX_HEAD), 'Gold at the Silent Ring on January the nineteenth, they say']) for (const story of [undefined, 'Yes.', 'We dug and we dug '.repeat(15), 'w'.repeat(MAX_STORY)]) for (const pic of [undefined, picture]) for (const n of [0, 9]) {
      let out = 0;
      const all: number[][] = [];
      const c2d = { fillStyle: '' as unknown, fillRect(x: number, y: number, w: number, h: number) { all.push([x, y, w, h]); if (x < 0 || y < 0 || x + w > SHEET.w || y + h > SHEET.h || w <= 0 || h <= 0) out++; } };
      const is = asNews({ ...news, title, head, story, picture: pic, market: Array(Math.min(n, MOST_LINES.market)).fill(wide), jobs: Array(Math.min(n, MOST_LINES.jobs)).fill(wide) })!;
      paintNews(c2d as never, is);
      expect(out, `${title} ${head} ${story} ${n}`).toBe(0);
      // The bar over the prices: what the player put on it ends above that.
      const bar = all.findIndex(([, , w, h]) => w === SHEET.w - 16 && h === 11);
      if (n > 0) expect(all.slice(1, bar).every(([, y, , h]) => y + h <= all[bar][1]), `${title} ${head} ${story}`).toBe(true);
    }
  });
  it('is read in words on the PACK page, with a date', () => {
    const words = (html: readonly string[]): string => html.join('').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
    expect(dateOf(DAY)).toBe('DECEMBER 31, 2026');
    expect(words(sheetLines(news, NOW))).toBe('The Furlong Times DECEMBER 31, 2026 Gold &lt;soon&gt; Bring a drill. ON THE MARKET 10 iron ore for 1 O2 TO BE BROUGHT Moon to Annex: 5 H2O');
    expect(words(sheetLines({ ...news, story: undefined, market: [], jobs: [] }, NOW))).toBe('The Furlong Times DECEMBER 31, 2026 Gold &lt;soon&gt; No word from the market today.');
  });
});
