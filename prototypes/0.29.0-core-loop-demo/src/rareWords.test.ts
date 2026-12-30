/**
 * 🌟 When there is something rare to dig, in words (rareWords.ts).
 */
import { expect, it } from 'vitest';
import { RARE } from './ore';
import { RARE_DAY, ROCK_DAY_MS, nextRare } from './oreRocks';
import { rareAtSite, rareWhere } from './rareWords';

const noon = (day: number): number => (day + 0.5) * ROCK_DAY_MS;
/** As this computer's clock has the beginning of a day. */
const begins = (day: number, as: Intl.DateTimeFormatOptions = { weekday: 'long', month: 'long', day: 'numeric' }): string => {
  const at = new Date(day * ROCK_DAY_MS);
  return `${at.toLocaleDateString('en-US', as)}, ${[at.getHours(), at.getMinutes()].map((n) => `${n}`.padStart(2, '0')).join(':')}`;
};

it('a pilot is told what comes next at a place, and what is there today', () => {
  const gold = nextRare(RARE_DAY, 'gold').day;
  expect(rareAtSite('ring', noon(gold))).toBe(`🌟 One of the rocks has gold in it, until ${begins(gold + 1)}. Robots leave that to you.`);
  const willemite = nextRare(RARE_DAY, 'willemite').day;
  // (Whatever there is at the Ring meanwhile.)
  for (const day of [RARE_DAY - 3, willemite - 1]) expect(rareAtSite('moon', noon(day))).toBe(`🌟 A rock with willemite in it is there for a day from ${begins(willemite)} on.`);
  const next = nextRare(gold + 1);
  if (next.site === 'ring') expect(rareAtSite('ring', noon(gold + 1))).toContain(begins(next.day));
  // The day after, it is another one's turn.
  expect(rareAtSite('moon', noon(willemite + 1))).toContain(begins(nextRare(willemite + 1, 'willemite').day));
});

it('whoever wants one of them is told where and when, in few words', () => {
  const short = { month: 'short', day: 'numeric' } as const;
  for (const { kind, site } of RARE) {
    const { day } = nextRare(RARE_DAY, kind);
    const at = site === 'ring' ? 'at the Silent Ring' : 'on Half Crown';
    expect(rareWhere(kind, noon(day))).toBe(`${at} until ${begins(day + 1, short)}`);
    expect(rareWhere(kind, noon(RARE_DAY - 5))).toBe(`${at} from ${begins(day, short)}`);
  }
});
