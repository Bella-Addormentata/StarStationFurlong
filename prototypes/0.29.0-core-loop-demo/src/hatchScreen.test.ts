/** 📺 What the screens of an AIRLOCK HATCH show (hatchScreen.ts), and what its lever, its valve and the ends of its lines do, or why not. */
import { expect, it } from 'vitest';
import type { HatchPart } from './hatchParts';
import { hatchDoes, hatchWords, isFirstPart, paintHatch, type HatchView } from './hatchScreen';

const AT = { whyNot: null, suit: { air: 600, gas: 1 }, arms: false, away: null, line: 'rope' } as const;
const open: HatchView = { phase: 'space', open: true, air: 0, left: 0, never: null, others: [], isOutside: false, at: AT };
const view = ({ at, ...as }: Partial<Omit<HatchView, 'at'>> & { at?: Partial<NonNullable<HatchView['at']>> | null } = {}): HatchView => ({ ...open, ...as, at: at === null ? null : { ...AT, ...at } });
const FULL = { phase: 'air', open: false, air: 1 } as const;
/** What each does, or in brackets why it doesn't. */
const does = (is: HatchView): Partial<Record<HatchPart, string>> => Object.fromEntries(hatchDoes(is).map(({ act, label, why }) => [act, why ? `(${why})` : label]));
/** What is written on it, by a canvas that draws nothing. */
function written(is: HatchView): string {
  const texts: string[] = [];
  paintHatch(new Proxy({}, { get: (_, key) => (key === 'fillText' ? (text: string) => { texts.push(text); } : () => undefined), set: () => true }) as CanvasRenderingContext2D, is);
  return texts.filter(Boolean).join(' | ');
}

it('goes out in this order: the valve, the lever, a line, and through the door', () => {
  expect(does(view({ ...FULL, at: { line: 'free' } }))).toEqual({ lever: '(FIRST PUMP THE AIR OUT)', valve: 'PUMP THE AIR OUT', door: '(IT IS SHUT)' });
  expect(does(view({ phase: 'pumping', open: false, air: 0.5, left: 10, at: { line: 'free' } }))).toEqual({ lever: '(10 S TO GO)', valve: 'LET THE AIR IN', door: '(IT IS SHUT)' });
  expect(does(view({ open: false, at: { line: 'free' } }))).toEqual({ lever: 'OPEN THE HATCH', valve: 'LET THE AIR IN', door: '(IT IS SHUT)' });
  expect(does(view({ at: { line: 'free' } }))).toEqual({ lever: 'SHUT THE HATCH', valve: '(FIRST SHUT THE HATCH)', rope: 'CLIP ON THE TETHER 30 m', hose: 'CLIP ON THE AIR HOSE 15 m', door: 'GO OUTSIDE, NOT TIED ON' });
  expect(does(view())).toMatchObject({ rope: 'TAKE OFF THE TETHER', hose: 'CLIP ON THE AIR HOSE 15 m', door: 'GO OUTSIDE' });
  // The arrow keys begin where one goes on.
  const first = (is: HatchView): HatchPart | undefined => hatchDoes(is).map(({ act }) => act).find(isFirstPart(is));
  expect([view(FULL), view({ open: false }), view()].map(first)).toEqual(['valve', 'lever', 'door']);
});

it('outside it is the same, with the lines in reach all the time, and one always gets in', () => {
  expect(does(view({ isOutside: true, ...FULL }))).toEqual({ lever: '(FIRST PUMP THE AIR OUT)', valve: 'PUMP THE AIR OUT', rope: 'TAKE OFF THE TETHER', hose: 'CLIP ON THE AIR HOSE 15 m', door: 'GO IN' });
  // With somebody in there who has no suit on, the air stays in.
  expect(does(view({ isOutside: true, ...FULL, at: { whyNot: { without: ['Bo'] } } }))).toMatchObject({ valve: '(NO SUIT ON: BO)', door: 'GO IN' });
  // With nothing to burn nobody lets go of the last line.
  expect(does(view({ isOutside: true, at: { suit: { air: 600, gas: 0 } } }))).toMatchObject({ rope: '(NO FUEL)', hose: 'CLIP ON THE AIR HOSE 15 m' });
});

it('says in few words why somebody can’t go out', () => {
  for (const [at, why] of [[{ arms: true }, 'ARMS ARE FULL'], [{ away: 'moon' }, 'NOT ON THE MOON'], [{ away: 'flying' }, 'SHIP IS FLYING'], [{ suit: null }, 'NO SUIT ON'], [{ line: 'free', suit: { air: 600, gas: 0 } }, 'NO FUEL: TAKE A LINE']] as const) {
    expect(does(view({ at })).door).toBe(`(${why})`);
  }
  // With nothing to burn one can still go on a tether.
  expect(does(view({ at: { suit: { air: 600, gas: 0 } } })).door).toBe('GO OUTSIDE');
});

it('says why the pumps don’t run', () => {
  const is = (whyNot: NonNullable<HatchView['at']>['whyNot'], never: HatchView['never'] = null): string => written(view({ ...FULL, never, at: { whyNot } }));
  expect(is({ without: ['', 'Bo'] })).toContain('NO SUIT ON: YOU, BO');
  expect(is('power')).toContain('TOO LITTLE POWER');
  expect(is('big', 'big')).toMatch(/NO AIRLOCK.*MODULE TOO BIG: 6 × 6 M AT MOST/);
  // (Whoever only walks by learns that as well.)
  expect(written(view({ ...FULL, never: 'vat', at: null }))).toContain('CLONE VAT');
});

it('the screen only shows how it stands', () => {
  expect(written(view({ at: null, others: ['Bo', 'Cy'] }))).toBe('AIRLOCK | OPEN TO SPACE | AIR | 0% | INNER DOORS | LOCKED | HATCH | OPEN | OUTSIDE: BO, CY');
  expect(written(view({ open: false }))).toBe('AIRLOCK | NO AIR | AIR | 0% | INNER DOORS | LOCKED | HATCH | SHUT | SUIT AIR | 10 MIN | FUEL | 100% | TETHER 30 m');
  expect(written(view({ phase: 'pumping', open: false, air: 0.5, left: 10, isOutside: true, at: { line: 'hose', suit: { air: Infinity, gas: 0.42 } } }))).toMatch(/PUMPING OUT \| AIR INSIDE \| 10 S TO GO \| 50%.*SUIT AIR \| ON HOSE \| FUEL \| 42% \| AIR HOSE 15 m/);
  expect(hatchDoes(view({ at: null }))).toEqual([]);
  expect(hatchWords(view({ others: ['Bo'] }), 'door')).toBe('Air 0%, inner doors locked, hatch open, suit air 10 MIN, fuel 100%, TETHER 30 m, outside: Bo, selected: GO OUTSIDE');
  expect(hatchWords(view(), 'valve')).toMatch(/selected: LET THE AIR IN, FIRST SHUT THE HATCH$/);
});
