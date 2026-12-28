// freight.ts tests: who may carry a crate that is sent somewhere, what it says on it as it goes,
// and what the players hear.

import { describe, expect, it } from 'vitest';
import type { Crate, CrateLabel } from './crates';
import { arrivedWords, asEnded, broughtBy, endOf, freightWords, goesTo, goesWords, isBrought, lifted, mayCarry, paysNow, paysTo, priced, restWords, sent, sentWords, wayOf, whoEnded } from './freight';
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

  it('🧬 is no longer what somebody left where they beamed out, once it is picked up or sent', () => {
    const left = true as const;
    expect([lifted({ ...label, left }, 'ann-key'), lifted({ ...there, left }, 'bo-key'), lifted({ ...there, left }, 'cy-key')]).toEqual([label, label, lifted(there, 'cy-key')]);
    expect([sent({ ...label, left }, moon, 9), sent({ ...label, left }, null, 9)]).toEqual([going, label]);
  });

  it('says who brought it once it is there, whoever that was', () => {
    expect([broughtBy(going, cy, noOre()), broughtBy(going, ann, noOre())]).toEqual([there, { ...going, came: ann }]);
  });

  it('pays whoever sets it down there, but for whose it is, as much as they said and is still in it, and once', () => {
    const five = { ...going, pays: oreOf({ iron: 5 }) };
    expect([priced(going, oreOf({ iron: 5 })), priced(five, oreOf({ ice: 1 })), priced(five, noOre())]).toEqual([five, { ...going, pays: oreOf({ ice: 1 }) }, going]);
    const pay = (says: CrateLabel, iron: number) => paysNow({ label: says, ore: oreOf({ iron, ice: 3 }) }).iron;
    expect([pay(five, 30), pay(five, 5), pay(five, 2), pay(going, 30), pay({ ...five, came: cy }, 30)]).toEqual([5, 5, 2, 0, 0]);
    expect(['cy-key', 'bo-key', 'ann-key'].map((key) => paysTo({ label: five, ore: oreOf({ iron: 30 }) }, key))).toEqual([oreOf({ iron: 5 }), oreOf({ iron: 5 }), noOre()]);
    // It stays that as it is lifted, or sent elsewhere, and is over as it is no longer sent, or there.
    expect([lifted(five, 'cy-key'), sent(five, { ...moon, name: 'Moon' }, 12)]).toEqual([five, { ...five, to: { ...moon, name: 'Moon', at: 12 } }]);
    expect([sent(five, null, 12), broughtBy(five, cy, noOre()), broughtBy(five, ann, noOre())]).toEqual([label, there, { ...going, came: ann }]);
  });

  it('says who got what for it once it is there, and pays that once', () => {
    const got: CrateLabel = { ...there, paid: { who: cy, ore: oreOf({ iron: 4 }) } };
    expect(broughtBy({ ...going, pays: oreOf({ iron: 5 }) }, cy, oreOf({ iron: 4 }))).toEqual(got);
    // Picked up again by who brought it, or by who may open it, or sent on by whose it is.
    const again: CrateLabel = { ...going, to: { ...moon, at: 9, again: 1 }, paid: got.paid };
    expect([lifted(got, 'cy-key'), lifted(got, 'bo-key'), sent(got, moon, 9)]).toEqual([again, label, going]);
    expect([got, again].map((says) => paysNow({ label: says, ore: oreOf({ iron: 30 }) }))).toEqual([noOre(), noOre()]);
    // It goes on saying that, whoever brings it then, for as long as whose it is lets it pay nothing more.
    expect([cy, bo, ann].map((who) => broughtBy(again, who, noOre()))).toEqual([cy, bo, ann].map((who) => ({ ...again, came: who })));
    const more = priced(again, oreOf({ ice: 2 }));
    expect([more, broughtBy(more, bo, oreOf({ ice: 2 }))]).toEqual([{ ...again, pays: oreOf({ ice: 2 }) }, { ...again, came: bo, paid: { who: bo, ore: oreOf({ ice: 2 }) } }]);
    // And it is over with that way of it.
    expect([sent(again, { ...moon, name: 'Moon' }, 12), sent(again, null, 12)]).toEqual([{ ...going, to: { ...moon, name: 'Moon', at: 12 } }, label]);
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
    expect([label, going, there].map((says) => goesWords(crate(says)))).toEqual(['', 'It goes to Moon base. Whoever goes there can take it along.', 'Cy brought it here.']);
    // (Nobody has to know that whose it is did that themselves.)
    expect([label, going, there, { ...going, came: ann }].map(isBrought)).toEqual([false, false, true, false]);
    expect(goesWords(crate({ ...going, came: ann }))).toBe('');
    expect(arrivedWords(crate(there))).toBe("📮 Ann's crate has arrived. Thank you for bringing it!");
  });

  it('of what it pays: at the crate, and as they set it down, with what waits for them', () => {
    expect(goesWords(crate({ ...going, pays: oreOf({ iron: 40, ice: 2 }) }))).toBe('It goes to Moon base. Whoever takes it there gets 30 iron ore out of it.');
    const said = (got: Parameters<typeof oreOf>[0], rest = {}) => arrivedWords(crate(there), oreOf(got), oreOf(rest)).slice("📮 Ann's crate has arrived. Thank you for bringing it!".length);
    expect([said({ iron: 5 }), said({ iron: 4 }, { iron: 1 }), said({}, { iron: 3, ice: 2 })]).toEqual([
      ' You got 5 iron ore for that.',
      ' You got 4 iron ore for that. Your pack is full: 1 iron ore that you earned waits for you here, on the PACK page of your phone.',
      ' Your pack is full: 3 iron ore and 2 ice that you earned wait for you here, on the PACK page of your phone.']);
    expect(restWords(oreOf({ ice: 1 }))).toBe('1 ice that you earned waits for you here, on the PACK page of your phone.');
  });

  it('of who got what out of it for bringing it, this time or before', () => {
    const paid = { who: cy, ore: oreOf({ iron: 5 }) };
    const [here, away] = [{ ...there, paid }, { ...lifted(there, 'cy-key'), paid }];
    expect([here, away, { ...away, pays: oreOf({ ice: 2 }) }, { ...here, came: bo }, { ...here, came: ann }].map((says) => goesWords({ ...crate(says), ore: oreOf({ iron: 15, ice: 9 }) }))).toEqual([
      'Cy brought it here. They got 5 iron ore out of it for that.',
      'It goes to Moon base. Whoever goes there can take it along. Cy got 5 iron ore out of it for bringing it there before.',
      'It goes to Moon base. Whoever takes it there gets 2 ice out of it. Cy got 5 iron ore out of it for bringing it there before.',
      'Bo brought it here. Cy got 5 iron ore out of it for bringing it here before.',
      // (Whose it is did that themselves this time.)
      'Cy got 5 iron ore out of it for bringing it here before.']);
    expect([here, { ...here, came: bo }, { ...here, came: ann }].map((says) => sentWords(crate(says), 'ann-key'))).toEqual([
      '📮 Cy brought your crate here: 30 iron ore. They got 5 iron ore out of it for that.', '📮 Bo brought your crate here: 30 iron ore. Cy got 5 iron ore out of it for bringing it here before.', '']);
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
    // Nobody pays themselves.
    const [own, pays] = [{ ...going, pays: oreOf({ iron: 5 }) }, { ...going, by: bo, pays: oreOf({ ice: 1, iron: 5 }) }].map(crate);
    expect([here(own), here(pays)]).toEqual([
      '📮 Your crate is for this stop, Moon base. Take it along as you go out.', "📮 Bo's crate is for this stop, Moon base. Take it along as you go out, and you get 5 iron ore."]);
    expect([here(own, pays), here(own, pays, pays), here(pays, pays)].map((says) => says.split('as you go out')[1])).toEqual([': one of them pays something.', ': 2 of them pay something.', ': they all pay something.']);
    expect(freightWords({ kind: 'took', id: 'crate-1', place: moon, who: cy }, 'ann-key')).toBe('📮 Cy took your crate for Moon base along.');
    expect(freightWords({ kind: 'there', id: 'crate-1', place: moon, who: cy }, 'ann-key')).toBe('📮 Cy brought your crate to Moon base.');
  });

  it('🛢️ of a gas can, by that name, with what is in that', () => {
    const can = (says: CrateLabel): Crate => ({ ...crate(says), id: 'can-1', ore: { ...noOre(), hydrogen: 1000 } });
    expect([sentWords(can(going), 'bo-key'), sentWords(can(there), 'bo-key'), sentWords(can(there), 'ann-key'), arrivedWords(can(there))]).toEqual([
      '📮 Ann sends you a gas can to Moon base: 1,000 hydrogen.', '📮 Cy brought you a gas can from Ann: 1,000 hydrogen.', '📮 Cy brought your gas can here: 1,000 hydrogen.',
      "📮 Ann's gas can has arrived. Thank you for bringing it!"]);
    const here = (...crates: Crate[]): string => freightWords({ kind: 'here', place: moon, crates }, 'bo-key');
    expect([here(can(going)), here(can(going), can(going)), here(can(going), crate(going))]).toEqual([
      "📮 Ann's gas can is for this stop, Moon base. Take it along as you go out.",
      '📮 2 gas cans in here are for this stop, Moon base. Take one along as you go out.',
      '📮 2 crates and gas cans in here are for this stop, Moon base. Take one along as you go out.']);
    expect((['took', 'there'] as const).map((kind) => freightWords({ kind, id: 'can-1', place: moon, who: cy }, 'ann-key')))
      .toEqual(['📮 Cy took your gas can for Moon base along.', '📮 Cy brought your gas can to Moon base.']);
  });
});
