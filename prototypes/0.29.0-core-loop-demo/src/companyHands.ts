/**
 * 🖐 Through whose hands each of a company's numbered shares went, by its book (companyBook.ts): from the first line
 * on, as far as this game heard of it, or back from where they went to Chia (companyOnChia.ts).
 *
 * Pure. Pinned by companyBook.test.ts and companyOnChia.test.ts.
 */

import { SHARES, type Gave, type Goes, type Held, type Line, type Made } from './companyLines';

/** Somebody who had a share, by which line, and the one that gave it away. */
export interface Hand {
  had: string;
  who: string;
  gone?: [id: string, line: Gave];
}

export function* numbersIn(of: readonly Held[]): Generator<[had: string, n: number]> {
  for (const [had, first, last] of of) for (let n = first; n <= last; n += 1) yield [had, n];
}

/** Who had each of them first. */
const firstOf = ({ by, split = [[by, SHARES, '']] }: Made): string[] => split.flatMap(([to, shares]) => Array.from({ length: shares }, () => to));

/** The hands that each share went through. Of two lines that give the same one away, the first in `lines` counts. */
export function handsOf(co: string, made: Made, lines: ReadonlyMap<string, Line>): Hand[][] {
  const gifts = new Map<string, [id: string, line: Gave][]>();
  for (const [id, line] of lines) {
    if (line.k !== 'gave') continue;
    for (const [had, n] of numbersIn(line.of)) {
      const key = `${had}:${n}`;
      const more = gifts.get(key);
      if (more) more.push([id, line]);
      else gifts.set(key, [[id, line]]);
    }
  }
  return firstOf(made).map((to, i) => {
    const hands: Hand[] = [{ had: co, who: to }];
    // (No line can name one that names it, so there is an end to this.)
    for (let hand = hands[0]; ; hand = hands[hands.length - 1]) {
      const gone = gifts.get(`${hand.had}:${i + 1}`)?.find(([, line]) => line.by === hand.who);
      if (!gone) return hands;
      hand.gone = gone;
      hands.push({ had: gone[0], who: gone[1].to });
    }
  });
}

/** …and the ones that led to where these lines have them: what each hand signed says that, whatever else it signed. Null
 *  if they aren't all shares, each of them once, or somebody never had theirs. */
export function handsTo(co: string, made: Made, lines: ReadonlyMap<string, Line>, goes: readonly Goes[]): Hand[][] | null {
  const [first, ways] = [firstOf(made), new Map<number, Hand[]>()];
  for (const { by, of } of goes) {
    for (const [last, n] of numbersIn(of)) {
      const way: Hand[] = [{ had: last, who: by }];
      while (way[0].had !== co) {
        const [{ had, who }] = way;
        const gave = lines.get(had);
        const before = gave?.k === 'gave' && gave.to === who && gave.of.find(([, a, b]) => a <= n && n <= b);
        if (!before) return null;
        way.unshift({ had: before[0], who: gave.by, gone: [had, gave] });
      }
      if (way[0].who !== first[n - 1] || ways.has(n)) return null;
      ways.set(n, way);
    }
  }
  return ways.size === SHARES ? first.map((_, i) => ways.get(i + 1)!) : null;
}
