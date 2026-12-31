/**
 * 🧶 What the KNITTING MACHINE's panel says (knittingPanel.ts), and the box of a roll (benchPanel.ts boxPart).
 */
import { expect, it } from 'vitest';
import { boxPart } from './benchPanel';
import { NO_YARNS, type Knit, type Loaded, type Seen } from './knit';
import { COLOURS, KNITS } from './knitTestKit';
import { KNIT_MS, PATTERNS, goodsOf } from './knitting';
import { knitRefusal, knittingPanelHtml, patternOf, placeRefusal, type KnittingState } from './knittingPanel';
import { noMaterials } from './moduleBuild';
import { noOre, type OreCount } from './ore';
import { plain } from './yarn';

const ANN = { key: 'ann-key', name: 'Ann <b>' };
const MINE: Knit = { ...KNITS[2], name: 'FOX <i>', by: ANN };
const [WHITE, RUST, BLUE, BLACK] = COLOURS;
/** All four on it, so many spools of each. */
const spools = (n: number): OreCount => ({ ...noOre(), [WHITE]: n, [RUST]: n, [BLUE]: n, [BLACK]: n });
const of = (over: Partial<KnittingState> = {}): KnittingState => ({
  on: null, me: ANN.key, now: 0, blocked: null, mayStop: false, sure: false, kept: [], places: NO_YARNS, spools: noOre(), hand: null, pack: noOre(), refused: '', picture: () => 'data:image/png;base64,AA', ...over,
});
const text = (html: string): string => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
const presses = (html: string): string[] => [...html.matchAll(/data-press="([^"]*)"/g)].map(([, what]) => what);
/** …but for those that put yarn on it. */
const knits = (html: string): string[] => presses(html).filter((what) => !/^(place|hold):/.test(what));

it('shows the patterns that it comes with, and how many spools each takes of what is on it', () => {
  const html = knittingPanelHtml(of({ places: [WHITE, RUST, null, BLACK], spools: { ...spools(0), [WHITE]: 4, [RUST]: 1 } }));
  expect(text(html)).toMatch(/PLAIN 4\/4 YARN 1 KNIT IT/);
  expect(text(html)).toMatch(/FAIR ISLE 1\/1 YARN 1 , 1\/1 YARN 2 , 0\/1 YARN 3 , 0\/1 YARN 4/);
  // Only what there is enough for can be begun.
  expect(knits(html)).toEqual(['knit:own0']);
  expect(text(html)).toMatch(/Draw a pattern of your own with KNIT-CAD/);
  // (What is on two places is there once.)
  expect(text(knittingPanelHtml(of({ places: [WHITE, WHITE, WHITE, WHITE], spools: { ...noOre(), [WHITE]: 2 } })))).toMatch(/FAIR ISLE 1\/1 YARN 1 , 1\/1 YARN 2 , 0\/1 YARN 3 , 0\/1 YARN 4/);
});

it('has the player’s own first, by the names that they gave them', () => {
  const html = knittingPanelHtml(of({ kept: [{ id: 'k1', knit: MINE }], places: COLOURS, spools: spools(4) }));
  expect(knits(html)).toEqual(['knit:k1', 'knit:own0', 'knit:own1', 'knit:own2']);
  expect(html).toContain('FOX &lt;i&gt;');
  expect(html).not.toContain('<i>');
  expect(text(html)).not.toMatch(/Draw a pattern/);
  expect([patternOf('k1', [{ id: 'k1', knit: MINE }]), patternOf('own1', []), patternOf('k1', [])]).toEqual([MINE, PATTERNS[1], undefined]);
});

it('has four places for yarn, and shows every pattern in what is on them', () => {
  const seen: Seen[] = [];
  const places: Loaded = [WHITE, null, plain('blue', 'synthetic'), null];
  const html = knittingPanelHtml(of({ places, spools: { ...noOre(), [WHITE]: 4, [plain('blue', 'synthetic')]: 1 }, kept: [{ id: 'k1', knit: MINE }], picture: (knit) => { seen.push(knit); return ''; } }));
  expect(presses(html).filter((what) => what.startsWith('place:'))).toEqual(['place:0', 'place:1', 'place:2', 'place:3']);
  expect(text(html)).toMatch(/YARN 1 white cotton 4 spools YARN 2 EMPTY YARN 3 Egyptian blue stretchy 1 spool YARN 4 EMPTY/);
  expect(seen).toEqual([MINE, ...PATTERNS].map(({ stitches }) => ({ stitches, yarns: places })));
});

it('says which yarn is in the player’s paws, which they have with them, and where to get some', () => {
  const pack = { ...noOre(), cotton: 9, [RUST]: 3, [BLUE]: 1 };
  const holds = (html: string): string[] => presses(html).filter((what) => what.startsWith('hold:'));
  const html = knittingPanelHtml(of({ pack, hand: RUST }));
  expect(text(html)).toMatch(/In your paws: rust red cotton yarn , 3 spools\. Click a place for it/);
  expect(holds(html).sort()).toEqual(['hold:', `hold:${BLUE}`, `hold:${RUST}`].sort());
  expect(html).toMatch(new RegExp(`data-press="hold:${RUST}" aria-pressed="true"`));
  expect(html).toMatch(/YARN 2: empty\. Press: put your yarn there\./);
  expect([holds(knittingPanelHtml(of({ pack }))).length, holds(knittingPanelHtml(of())).length]).toEqual([2, 0]);
  expect(text(knittingPanelHtml(of()))).toMatch(/You have no yarn with you\. Take some out of a crate, or spin some at a SPINNING MACHINE/);
  expect(text(knittingPanelHtml(of({ places: COLOURS, spools: spools(1) })))).toMatch(/Click yarn that is on the machine to take it off/);
});

it('says how far it is, for whom, and lets whoever may call it off, after a second press', () => {
  const on = { by: ANN, at: 0, box: 'crate-a', knit: MINE };
  const mine = knittingPanelHtml(of({ on, now: KNIT_MS / 2, mayStop: true }));
  expect(text(mine)).toMatch(/IT KNITS YOUR FOX.*24 \/ 48.*2 min to go/);
  expect(presses(mine)).toEqual(['off']);
  expect(text(knittingPanelHtml(of({ on, now: 5, mayStop: true, sure: true })))).toMatch(/PRESS AGAIN/);
  const theirs = knittingPanelHtml(of({ on, now: 5, me: 'bo-key' }));
  expect(theirs).toContain('IT KNITS FOR ANN &lt;B&gt;:');
  expect(presses(theirs)).toEqual([]);
  expect(text(knittingPanelHtml(of({ on, now: KNIT_MS, blocked: 'there is no free floor near the bench', mayStop: true })))).toMatch(/can’t be put down yet: there is no free floor/);
});

it('has words for whatever came of a button', () => {
  for (const why of ['coming', 'gone', 'busy', 'lacks', 'unsaved'] as const) expect(knitRefusal(why)).toMatch(/\.$/);
  for (const why of ['coming', 'gone', 'busy', 'none', 'enough', 'shut', 'full', 'unsaved'] as const) expect(placeRefusal(why)).toMatch(/\.$/);
});

it('a roll in its box says what it is, who drew it, and that it can lie as a rug', () => {
  const box = { kind: 'fabric', parts: noMaterials(), goods: goodsOf(MINE), knit: MINE };
  const open = boxPart(box, { why: null, open: true, sure: false });
  expect(text(open)).toMatch(/a roll of fabric, drawn by Ann &lt;b&gt;. It is made of 1 Egyptian blue cotton yarn, 1 rust red cotton yarn, 1 soot black cotton yarn and 1 white cotton yarn\. LAY IT OUT AS A RUG UNRAVEL IT/);
  expect(presses(open)).toEqual(['unpack', 'apart']);
  expect(presses(boxPart(box, { why: 'shut', open: false, sure: false }))).toEqual([]);
  const away = boxPart(box, { why: 'not yours', open: true, sure: true });
  expect(presses(away)).toEqual(['apart']);
  expect(text(away)).toMatch(/PRESS AGAIN/);
  expect(text(boxPart({ ...box, knit: KNITS[0], goods: goodsOf(KNITS[0]) }, { why: null, open: true, sure: false }))).not.toMatch(/drawn by/);
});
