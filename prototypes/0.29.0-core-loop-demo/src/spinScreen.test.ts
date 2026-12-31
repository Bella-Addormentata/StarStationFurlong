/**
 * 📺 What the CRT of a SPINNING MACHINE shows (spinScreen.ts): each thing with how much of it is in out of what it takes, and
 * buttons that are on the screen, apart from each other, and all to be reached by the arrow keys.
 */
import { expect, it } from 'vitest';
import { SCREEN_H, SCREEN_W } from './machineScreen';
import { SPOOL_MS } from './spinning';
import { outcomeOf, paintSpin, recipesOf, rowsOf, spinButtonAt, spinButtons, spinNav, spinWords, type SpinAct, type SpinView } from './spinScreen';
import type { SpinnerState } from './spinnerState';
import { COTTON_YARNS, STRETCHY_YARNS, spun, type Mix, type Recipe } from './yarn';

const ANN = { key: 'ann-key', name: 'Ann' };
const [RUST, BLUE] = [COTTON_YARNS[1], COTTON_YARNS[4]];
const state = (over: Partial<SpinnerState> = {}): SpinnerState => ({ needs: null, mix: {}, run: null, made: null, last: null, ...over });
const view = (over: Partial<SpinView> = {}): SpinView => ({
  state: state(), now: 0, tab: null, page: 0, found: [], knows: (yarn) => [...COTTON_YARNS, ...STRETCHY_YARNS].some((one) => one.yarn === yarn), isNew: false, here: () => 3, isAt: true, mayStart: true, mayTake: true, hover: null, focus: null, flash: null, ...over,
});
const found = (n: number): Recipe[] => Array.from({ length: n }, (_, i) => { const needs: Mix = { cotton: 1 + (i % 8), iron: 1 + Math.floor(i / 8), silica: 1 }; return { needs, yarn: spun(needs)!.yarn }; });
const acts = (is: SpinView): SpinAct[] => spinButtons(is).filter(({ live }) => live).map(({ act }) => act);
/** What is written on it, by a canvas that draws nothing. */
function written(is: SpinView): string {
  const texts: string[] = [];
  const c2d = new Proxy({}, { get: (_, key) => (key === 'measureText' ? (text: string) => ({ width: text.length * 8 }) : key === 'fillText' ? (text: string) => { texts.push(text); } : () => undefined), set: () => true });
  paintSpin(c2d as CanvasRenderingContext2D, is);
  return texts.join(' | ');
}

const VIEWS: Record<string, SpinView> = {
  empty: view(), mix: view({ state: state({ mix: { cotton: 3, iron: 1, hydrogen: 2 } }) }),
  recipe: view({ state: state({ needs: BLUE.needs, mix: { cotton: 2, copper: 1 } }) }),
  stretchy: view({ state: state({ needs: STRETCHY_YARNS[4].needs, mix: { co2: 1, iron: 1 } }) }),
  cotton: view({ tab: 'cotton' }), none: view({ tab: 'own' }), own: view({ tab: 'own', found: found(20), page: 1 }),
  done: view({ state: state({ made: { yarn: RUST.yarn, spools: 4 } }), isNew: true }),
};

it('each button is on the screen, and lies over no other one', () => {
  for (const [name, is] of Object.entries(VIEWS)) {
    const all = spinButtons(is);
    for (const [i, b] of all.entries()) {
      expect([b.x >= 0, b.y >= 47, b.x + b.w <= SCREEN_W, b.y + b.h <= SCREEN_H], `${name} ${b.act}`).toEqual([true, true, true, true]);
      expect(spinButtonAt(all, b.x + b.w / 2, b.y + b.h / 2)?.act).toBe(b.act);
      for (const c of all.slice(i + 1)) expect(b.x + b.w <= c.x || c.x + c.w <= b.x || b.y + b.h <= c.y || c.y + c.h <= b.y, `${name} ${b.act} ${c.act}`).toBe(true);
    }
  }
});

it('the arrow keys come to each that can be pressed', () => {
  for (const [name, is] of Object.entries(VIEWS)) {
    const all = spinButtons(is);
    const seen = new Set<SpinAct>();
    const next = [spinNav(all, null, 'down')!];
    while (next.length > 0) {
      const at = next.pop()!;
      if (seen.has(at)) continue;
      seen.add(at);
      for (const key of ['left', 'right', 'up', 'down'] as const) next.push(spinNav(all, at, key)!);
    }
    expect([...seen].sort(), name).toEqual(acts(is).sort());
  }
});

it('with a recipe it has a row for each thing that takes, and says how much of it is in, and what is missing', () => {
  const is = VIEWS.recipe;
  expect(rowsOf(is.state)).toEqual(['cotton', 'silica', 'copper', 'anorthite']);
  expect(written(is)).toMatch(/EGYPTIAN BLUE COTTON YARN.*COTTON \| 2\/4.*SILICA \| 0\/1.*COPPER ORE \| 1\/1.*ANORTHITE \| 0\/1/);
  expect(outcomeOf(is)).toBe('STILL NEEDS 2 COTTON, 1 SILICA, 1 ANORTHITE');
  expect(acts(is)).toEqual(['choose', 'out:cotton', 'in:cotton', 'in:silica', 'out:copper', 'in:anorthite', 'all']);
  // Only with all of it in, and no more, it begins.
  const full = view({ state: state({ needs: BLUE.needs, mix: BLUE.needs }) });
  expect([acts(full).at(-1), outcomeOf(full)]).toEqual(['spin', '4 SPOOLS OF EGYPTIAN BLUE COTTON YARN']);
  expect(acts({ ...full, mayStart: false, mayTake: false })).toEqual(['choose']);
  const more = view({ state: state({ needs: BLUE.needs, mix: { ...BLUE.needs, iron: 2 } }) });
  expect([rowsOf(more.state).includes('iron'), acts(more).includes('spin'), acts(more).includes('out:iron'), outcomeOf(more)]).toEqual([true, false, true, 'TAKE OUT WHAT IS TOO MUCH']);
});

it('without one it has all that there is, and doesn’t tell what a mix that nobody knows makes', () => {
  expect(rowsOf(state())).toHaveLength(10);
  expect(outcomeOf(VIEWS.mix)).toBe('3 SPOOLS OF A YARN THAT YOU DON’T KNOW YET');
  expect(outcomeOf(view({ state: state({ mix: { cotton: 1 } }) }))).toBe('1 SPOOL OF WHITE COTTON YARN');
  expect(outcomeOf(VIEWS.empty)).toMatch(/IT SPINS COTTON, OR CO₂ WITH HYDROGEN/);
  expect(acts(view({ here: () => 0 }))).toEqual(['choose']);
});

it('has the recipes on pages under three tabs, the player’s own ones too', () => {
  expect(acts(VIEWS.cotton)).toEqual(['tab:cotton', 'tab:stretchy', 'tab:own', ...COTTON_YARNS.map((_, i) => `recipe:${i}`), 'none', 'back']);
  const own = VIEWS.own;
  expect(acts(own).filter((act) => act.startsWith('recipe'))).toEqual(Array.from({ length: 9 }, (_, i) => `recipe:${9 + i}`));
  expect(acts(own).filter((act) => act.startsWith('page'))).toEqual(['page:-1', 'page:1']);
  expect(acts({ ...own, page: 7 }).filter((act) => act.startsWith('recipe'))).toEqual(['recipe:18', 'recipe:19']);
  expect(recipesOf('own', own.found)).toBe(own.found);
  expect(written(VIEWS.none)).toMatch(/NOTHING YET/);
});

it('shows how far it is, and what came out, to everybody in the room', () => {
  const run = { by: ANN, at: 0, mix: RUST.needs, load: 'crate-a' };
  const works = view({ isAt: false, state: state({ run, mix: run.mix }), now: 3 * SPOOL_MS });
  expect(written(works)).toMatch(/SPINNING 4 SPOOLS.*RUST RED COTTON YARN.*0:30 TO GO.*BEGUN BY ANN/);
  expect([spinButtons(works), spinWords(works)]).toEqual([[], 'It spins 4 SPOOLS. 75 percent done.']);
  expect(written({ ...works, knows: () => false })).toMatch(/NOBODY KNOWS YET/);
  expect(written(VIEWS.done)).toMatch(/YOU FOUND A NEW YARN!.*4 SPOOLS OF.*RUST RED COTTON YARN/);
  expect(acts(VIEWS.done)).toEqual(['take', 'down']);
  expect(acts({ ...VIEWS.done, mayTake: false })).toEqual([]);
  expect(written(view({ isAt: false, state: VIEWS.recipe.state }))).toMatch(/STEP UP TO USE IT.*2\/4.*ANYBODY CAN PUT SOME IN/);
});

it('says the same in words', () => {
  expect(spinWords({ ...VIEWS.recipe, focus: 'in:cotton', flash: 'YOUR PACK IS FULL' })).toBe('YOUR PACK IS FULL. Recipe: Egyptian blue cotton yarn. In it: COTTON 2 of 4, SILICA 0 of 1, COPPER ORE 1 of 1, ANORTHITE 0 of 1. STILL NEEDS 2 COTTON, 1 SILICA, 1 ANORTHITE. Selected: put in one cotton.');
  expect(spinWords(VIEWS.done)).toBe('Done: 4 SPOOLS of rust red cotton yarn. That is a new recipe of yours.');
});
