// yarn.ts tests: what comes out of which mix, and what goods that is.

import { describe, expect, it } from 'vitest';
import {
  COTTON_YARNS, DYES, MOST_SPOOLS, RECIPES, STRETCHY_YARNS, STUFFS, asMix, fitsIn, isAllIn, isYarn, kindOf, mixKey, plain, spoolsOf, spun, stretchOf, yarnInfo, yarnLook, yarnName, yarnOf,
  type Mix, type Yarn,
} from './yarn';

const nameOf = (mix: Mix): string => {
  const made = spun(mix);
  return made ? `${made.spools} ${yarnName(made.yarn)}` : 'nothing';
};

describe('the kinds of yarn', () => {
  it('has a name of its own for each, as goods in a count, and reads it again', () => {
    const all: Yarn[] = (['cotton', 'blend', 'synthetic'] as const).flatMap((fiber) => DYES.flatMap(({ id: dye }) => (dye === 'white' ? ['normal'] as const : ['pale', 'normal', 'deep'] as const).flatMap((shade) => (
      [null, ...DYES.map(({ id }) => id).filter((id) => id !== 'white' && id !== dye && dye !== 'white')].flatMap((fleck) => [false, true].flatMap((silky) => [false, true].map((fluffy): Yarn => ({ fiber, dye, shade, fleck, silky, fluffy }))))))));
    const kinds = all.map(kindOf);
    expect(new Set(kinds).size).toBe(all.length);
    // (ore.ts asOreCount keeps no other.)
    expect(kinds.every((kind) => /^[a-z]{1,16}$/.test(kind))).toBe(true);
    expect(kinds.map(yarnOf)).toEqual(all);
    expect(new Set(kinds.map(yarnName)).size).toBe(all.length);
  });

  it('makes nothing of what is no yarn, or says the same in another way', () => {
    for (const kind of ['cotton', 'yarn', 'yarncrnx', 'yarncrnxxx', 'yarnqrnxx', 'yarncqnxx', 'yarncrqxx', 'yarncrnqx', 'yarncrnxq', 'yarncrnrx', 'yarncrnwx', 'yarncwdxx', 'yarncwnrx', 7, null]) expect([kind, isYarn(kind)]).toEqual([kind, false]);
    expect(isYarn(plain('white'))).toBe(true);
  });

  it('stretches by how much of it is synthetic, and that is smooth', () => {
    expect((['cotton', 'blend', 'synthetic'] as const).map((fiber) => stretchOf(plain('rust', fiber)))).toEqual([0, 0.5, 1]);
    expect((['cotton', 'blend', 'synthetic'] as const).map((fiber) => yarnLook(plain('rust', fiber)).smooth)).toEqual([undefined, undefined, true]);
  });

  it('has a name that can be read on a dark screen, whatever its color', () => {
    for (const { id } of DYES) {
      for (const shade of ['pale', 'normal', 'deep'] as const) {
        const { css } = yarnInfo(id === 'white' ? plain(id) : plain(id, 'cotton', shade));
        const [r, g, b] = [1, 3, 5].map((i) => parseInt(css.slice(i, i + 2), 16));
        expect([css, 0.3 * r + 0.59 * g + 0.11 * b > 110]).toEqual([css, true]);
      }
    }
    expect(yarnInfo(plain('rust'))).toBe(yarnInfo(plain('rust')));
  });
});

describe('what a mix is spun into', () => {
  it('is nothing without cotton, or both CO₂ and hydrogen', () => {
    for (const mix of [{}, { iron: 4 }, { co2: 4 }, { hydrogen: 4, silica: 1 }]) expect(nameOf(mix)).toBe('nothing');
  });

  it('is a spool for each cotton, and for each CO₂ with hydrogen', () => {
    expect(nameOf({ cotton: 1 })).toBe('1 white cotton yarn');
    expect(nameOf({ co2: 3, hydrogen: 3 })).toBe('3 white stretchy yarn');
    expect(nameOf({ cotton: 2, co2: 2, hydrogen: 2 })).toBe('4 white half-stretchy yarn');
  });

  it('has the color that there is most of, with flecks of the next', () => {
    expect(nameOf({ cotton: 4, iron: 1 })).toBe('4 rust red cotton yarn');
    expect(nameOf({ cotton: 4, silica: 1, copper: 1, anorthite: 1 })).toBe('4 Egyptian blue cotton yarn');
    expect(nameOf({ cotton: 4, iron: 1, anorthite: 1 })).toBe('4 ochre cotton yarn');
    expect(nameOf({ cotton: 8, iron: 2, copper: 1 })).toBe('8 rust red and verdigris tweed cotton yarn');
    // Where there is as much of both, the rarer one shows more.
    expect(nameOf({ cotton: 8, iron: 1, gold: 1 })).toBe('8 gold and rust red tweed cotton yarn');
    // CO₂ that there is no hydrogen for is soot.
    expect(nameOf({ cotton: 4, co2: 1 })).toBe('4 soot black cotton yarn');
    expect(nameOf({ co2: 5, hydrogen: 4 })).toBe('4 soot black stretchy yarn');
  });

  it('is pale with little of it, and deep with a lot', () => {
    expect([8, 4, 2].map((cotton) => nameOf({ cotton, silica: 1, copper: 1, anorthite: 1 }))).toEqual(['8 sky blue cotton yarn', '4 Egyptian blue cotton yarn', '2 navy blue cotton yarn']);
    // Anorthite that is left over makes it paler, but no paler than pale.
    expect([1, 2, 5].map((iron) => nameOf({ cotton: 4, iron, anorthite: iron + 1 }))).toEqual(['4 straw yellow cotton yarn', '4 ochre cotton yarn', '4 ochre cotton yarn']);
  });

  it('is silky with silica left over, and fluffy with hydrogen', () => {
    expect(nameOf({ cotton: 4, silica: 1 })).toBe('4 white silky cotton yarn');
    expect(nameOf({ cotton: 4, iron: 1, hydrogen: 2 })).toBe('4 rust red fluffy cotton yarn');
    expect(nameOf({ co2: 2, hydrogen: 4, silica: 1, copper: 2, cotton: 1 })).toBe('3 sea green silky fluffy half-stretchy yarn');
  });

  it('is always one that there is a kind for', () => {
    // (Every mix of three of them, of none, one or three units.)
    const amounts = [0, 1, 3];
    for (const a of STUFFS) for (const b of STUFFS) for (const c of STUFFS) for (const x of amounts) for (const y of amounts) for (const z of amounts) {
      const made = spun({ cotton: 1, [a.stuff]: x, [b.stuff]: y, [c.stuff]: z });
      if (made && !isYarn(made.yarn)) throw new Error(made.yarn);
    }
  });
});

describe('putting it in', () => {
  it('takes no more than makes so many spools', () => {
    expect([fitsIn({}, 'cotton'), fitsIn({ cotton: 5 }, 'cotton'), fitsIn({ cotton: 5 }, 'iron')]).toEqual([MOST_SPOOLS, 3, 8]);
    // CO₂ is a spool only with hydrogen.
    expect([fitsIn({ cotton: 6, co2: 1, hydrogen: 1 }, 'cotton'), fitsIn({ cotton: 6, co2: 1, hydrogen: 1 }, 'co2')]).toEqual([1, 7]);
    expect([fitsIn({ cotton: 6, co2: 1, hydrogen: 4 }, 'co2'), fitsIn({ cotton: 6, co2: 7, hydrogen: 1 }, 'hydrogen')]).toEqual([1, 1]);
  });

  it('takes just what a recipe needs', () => {
    const needs = { cotton: 4, iron: 1 };
    expect([fitsIn({ cotton: 1 }, 'cotton', needs), fitsIn({ cotton: 5 }, 'cotton', needs), fitsIn({}, 'gold', needs)]).toEqual([3, 0, 0]);
    expect([isAllIn({ cotton: 4 }, needs), isAllIn({ cotton: 4, iron: 1 }, needs)]).toEqual([false, true]);
  });

  it('reads a mix that others wrote, or nothing', () => {
    expect(asMix({ cotton: 4, iron: 0, mud: 3 })).toEqual({ cotton: 4 });
    for (const bad of [null, 'cotton', { cotton: 9 }, { cotton: -1 }, { cotton: 1.5 }, { iron: '1' }]) expect(asMix(bad)).toBeNull();
    expect([mixKey({ iron: 1, cotton: 4 }), mixKey({ cotton: 4, iron: 1, gold: 0 })]).toEqual(['cotton4iron1', 'cotton4iron1']);
  });
});

it('comes with a recipe for each color, in cotton and synthetic, for as much as a roll of fabric takes', () => {
  expect(COTTON_YARNS.map(({ yarn }) => yarnName(yarn))).toEqual(['white', 'rust red', 'ochre', 'verdigris', 'Egyptian blue', 'soot black', 'cobalt violet', 'gold', 'glowing green'].map((color) => `${color} cotton yarn`));
  expect(STRETCHY_YARNS.map(({ yarn }) => yarn)).toEqual(DYES.map(({ id }) => plain(id, 'synthetic')));
  expect(RECIPES.every(({ needs }) => spoolsOf(needs) === 4)).toBe(true);
});
