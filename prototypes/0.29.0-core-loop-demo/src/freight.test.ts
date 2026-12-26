// freight.ts tests: who may carry a crate that is sent somewhere, what it says on it as it goes,
// and what the players hear.

import { describe, expect, it } from 'vitest';
import type { Crate, CrateLabel } from './crates';
import { arrivedWords, asEnded, endOf, freightWords, goesTo, goesWords, isBrought, lifted, mayCarry, sent, sentWords, setDownBy, wayOf, whoEnded } from './freight';
import { noOre, oreOf } from './ore';

const [ann, bo, cy] = [{ key: 'ann-key', name: 'Ann' }, { key: 'bo-key', name: 'Bo' }, { key: 'cy-key', name: 'Cy' }];
const moon = { station: 'moon', room: 'moon-dock', name: 'Moon base' };
/** Ann's, and Bo may open it. */
const label: CrateLabel = { by: ann, at: 7, opens: [bo] };
const going: CrateLabel = { ...label, to: { ...moon, at: 9 } };
const there: CrateLabel = { ...going, came: cy };

describe('a crate that is sent somewhere', () => {
  it('goes there until it has arrived, and no other goes anywhere', () => {
    expect([goesTo(label), goesTo(going), goesTo(there)]).toEqual([null, { ...moon, at: 9 }, null]);
    expect(sent(label, moon, 9)).toEqual(going);
    // Sent on from there, or kept.
    expect(sent(there, { ...moon, name: 'Moon' }, 12)).toEqual({ ...label, to: { ...moon, name: 'Moon', at: 12 } });
    expect([sent(going, null, 12), sent(there, null, 12)]).toEqual([label, label]);
  });

  it('is carried by anybody on its way, and before and after that by who may open it', () => {
    const who = (one: CrateLabel): boolean[] => ['ann-key', 'bo-key', 'cy-key', 'dee-key'].map((key) => mayCarry(one, key));
    expect(who(label)).toEqual([true, true, false, false]);
    expect(who(going)).toEqual([true, true, true, true]);
    // (Cy brought it, and may not like where it stands.)
    expect(who(there)).toEqual([true, true, true, false]);
  });

  it('still goes there as somebody has it, unless it had arrived and is theirs to open', () => {
    expect([lifted(label, 'ann-key'), lifted(going, 'cy-key'), lifted(going, 'bo-key')]).toEqual([label, going, going]);
    expect([lifted(there, 'bo-key'), lifted(there, 'ann-key')]).toEqual([label, label]);
    // (Once more, for who brought it.)
    const more = (again: number): CrateLabel => ({ ...going, to: { ...moon, at: 9, again } });
    expect([lifted(there, 'cy-key'), lifted({ ...more(1), came: cy }, 'cy-key'), lifted(more(2), 'bo-key')]).toEqual([more(1), more(2), more(2)]);
  });

  it('has arrived where it is set down there, and says who did that', () => {
    const asked: unknown[] = [];
    const isThere = (yes: boolean) => (place: unknown): boolean => { asked.push(place); return yes; };
    expect([setDownBy(going, cy, isThere(false)), setDownBy(going, cy, isThere(true)), setDownBy(going, ann, isThere(true))]).toEqual([going, there, { ...going, came: ann }]);
    expect(asked).toEqual([going.to, going.to, going.to]);
    // One that nobody sends has nowhere to arrive.
    expect([setDownBy(label, cy, isThere(true)), asked.length]).toEqual([label, 3]);
  });

  it('is on the same way, whatever else it says on it, until it is sent once more', () => {
    const way = wayOf(going);
    expect([there, { ...going, opens: 'all' as const }, { ...going, at: 8 }].map(wayOf)).toEqual([way, way, way]);
    expect(new Set([way, wayOf({ ...going, to: { ...moon, at: 10 } }), wayOf({ ...going, by: bo })]).size).toBe(3);
    expect([wayOf(label), wayOf(lifted(there, 'cy-key')), way]).toEqual(['', way, '9 ann-key']);
  });

  it('has ended that way for whoever knows, but not once it has left there again since', () => {
    const [once, twice] = [lifted(there, 'cy-key'), lifted({ ...lifted(there, 'cy-key'), came: cy }, 'cy-key')];
    const by = (...over: Array<ReturnType<typeof endOf>>) => [label, going, once, twice].map((one) => whoEnded(one, new Map(over))?.name);
    expect(endOf(there, cy)).toEqual(['9 ann-key', { who: cy, again: 0 }]);
    expect([by(), by(endOf(there, cy)), by(endOf({ ...once, came: bo }, bo)), by(endOf({ ...there, by: bo }, cy))]).toEqual([
      [undefined, undefined, undefined, undefined], [undefined, 'Cy', undefined, undefined], [undefined, 'Bo', 'Bo', undefined], [undefined, undefined, undefined, undefined],
    ]);
    for (const [, end] of [endOf(there, cy), endOf(twice, bo)]) expect(asEnded(JSON.parse(JSON.stringify(end)))).toEqual(end);
    for (const junk of [null, 'cy', cy, { who: cy }, { who: 'Cy', again: 0 }, { who: cy, again: '0' }, { who: cy, again: 0.5 }]) expect(asEnded(junk)).toBeNull();
  });
});

describe('what players hear of it', () => {
  const crate = (says: CrateLabel): Crate => ({ id: 'crate-1', label: says, ore: oreOf({ iron: 30 }), owes: noOre(), stands: true });

  it('at the crate, and as they set it down', () => {
    expect([label, going, there].map(goesWords)).toEqual(['', 'It goes to Moon base. Whoever goes there can take it along.', 'Cy brought it here.']);
    // (Nobody has to know that whose it is did that themselves.)
    expect([label, going, there, { ...going, came: ann }].map(isBrought)).toEqual([false, false, true, false]);
    expect(goesWords({ ...going, came: ann })).toBe('');
    expect(arrivedWords(there)).toBe("📮 Ann's crate has arrived. Thank you for bringing it!");
  });

  it('if it is for them, or theirs', () => {
    expect([sentWords(crate(label), 'bo-key'), sentWords(crate(going), 'bo-key'), sentWords(crate(there), 'bo-key'), sentWords(crate(there), 'ann-key')]).toEqual([
      '', '📮 Ann sends you a crate to Moon base: 30 iron ore.', '📮 Cy brought you a crate from Ann: 30 iron ore.', '📮 Cy brought your crate here: 30 iron ore.',
    ]);
    expect(sentWords(crate({ ...going, came: ann }), 'bo-key')).toBe('');
  });

  it('as the ship docks where it goes, and once it was taken along, or is there', () => {
    const here = (...crates: Crate[]) => freightWords({ kind: 'here', place: moon, crates }, 'ann-key');
    expect(here(crate(going))).toBe('📮 Your crate is for this stop, Moon base. Take it along as you go out.');
    expect(here(crate({ ...going, by: bo }))).toBe("📮 Bo's crate is for this stop, Moon base. Take it along as you go out.");
    expect(here(crate(going), crate(going))).toBe('📮 2 crates in here are for this stop, Moon base. Take one along as you go out.');
    expect(freightWords({ kind: 'took', place: moon, who: cy }, 'ann-key')).toBe('📮 Cy took your crate for Moon base along.');
    expect(freightWords({ kind: 'there', place: moon, who: cy }, 'ann-key')).toBe('📮 Cy brought your crate to Moon base.');
  });
});
