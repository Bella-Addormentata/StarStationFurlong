// freight.ts tests: who may carry a crate that is sent somewhere, what it says on it as it goes,
// and what the players hear.

import { describe, expect, it } from 'vitest';
import type { Crate, CrateLabel } from './crates';
import { arrivedWords, broughtBy, freightWords, goesTo, goesWords, isSameTrip, lifted, mayCarry, paysNow, paysTo, priced, restWords, sent, sentWords } from './freight';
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
    expect(lifted(there, 'cy-key')).toEqual(going);
    expect([lifted(there, 'bo-key'), lifted(there, 'ann-key')]).toEqual([label, label]);
  });

  it('says who brought it once it is there, but for whose it is', () => {
    expect([broughtBy(going, cy, noOre()), broughtBy(going, ann, noOre())]).toEqual([there, label]);
  });

  it('pays whoever sets it down there, but for whose it is, as much as they said and is still in it, and once', () => {
    const five = { ...going, pays: oreOf({ iron: 5 }) };
    expect([priced(going, oreOf({ iron: 5 })), priced(five, oreOf({ ice: 1 })), priced(five, null)]).toEqual([five, { ...going, pays: oreOf({ ice: 1 }) }, going]);
    // (Only one that is on its way has anywhere to be taken.)
    expect([priced(label, oreOf({ iron: 5 })), priced(there, oreOf({ iron: 5 }))]).toEqual([label, there]);
    const pay = (says: CrateLabel, iron: number) => paysNow({ label: says, ore: oreOf({ iron, ice: 3 }) }).iron;
    expect([pay(five, 30), pay(five, 5), pay(five, 2), pay(going, 30), pay({ ...five, came: cy }, 30)]).toEqual([5, 5, 2, 0, 0]);
    expect(['cy-key', 'bo-key', 'ann-key'].map((key) => paysTo({ label: five, ore: oreOf({ iron: 30 }) }, key))).toEqual([oreOf({ iron: 5 }), oreOf({ iron: 5 }), noOre()]);
    // It stays that as it is lifted, or sent elsewhere, and is over as it is no longer sent, or there.
    expect([lifted(five, 'cy-key'), sent(five, { ...moon, name: 'Moon' }, 12)]).toEqual([five, { ...five, to: { ...moon, name: 'Moon', at: 12 } }]);
    expect([sent(five, null, 12), broughtBy(five, cy, noOre()), broughtBy(five, ann, noOre())]).toEqual([label, there, label]);
  });

  it('says what they got for it once it is there, and pays that once', () => {
    const [five, paid] = [{ ...going, pays: oreOf({ iron: 5 }) }, { ...there, pays: oreOf({ iron: 4 }) }];
    expect(broughtBy(five, cy, oreOf({ iron: 4 }))).toEqual(paid);
    expect(paysNow({ label: paid, ore: oreOf({ iron: 30 }) })).toEqual(noOre());
    // Picked up again by who brought it, or by who may open it, or sent on by whose it is.
    expect([lifted(paid, 'cy-key'), lifted(paid, 'bo-key'), sent(paid, moon, 9)]).toEqual([going, label, going]);
  });

  it('is the same one on the same way, whatever else it says on it', () => {
    expect([isSameTrip(there, { ...going, opens: 'all' }), isSameTrip(going, { ...going, to: { ...moon, at: 10 } }), isSameTrip(going, { ...going, by: bo })]).toEqual([true, false, false]);
    expect([isSameTrip(label, label), isSameTrip(going, label), isSameTrip(label, going)]).toEqual([false, false, false]);
  });
});

describe('what players hear of it', () => {
  const crate = (says: CrateLabel): Crate => ({ id: 'crate-1', label: says, ore: oreOf({ iron: 30 }), owes: noOre(), stands: true });

  it('at the crate, and as they set it down', () => {
    expect([label, going, there, { ...there, pays: oreOf({ iron: 5 }) }].map((says) => goesWords(crate(says)))).toEqual([
      '', 'It goes to Moon base. Whoever goes there can take it along.', 'Cy brought it here.', 'Cy brought it here, and got 5 iron ore out of it for that.']);
    expect(arrivedWords(there)).toBe("📮 Ann's crate has arrived. Thank you for bringing it!");
  });

  it('of what it pays: at the crate, and as they set it down, with what waits for them', () => {
    expect(goesWords(crate({ ...going, pays: oreOf({ iron: 40, ice: 2 }) }))).toBe('It goes to Moon base. Whoever takes it there gets 30 iron ore out of it.');
    const said = (got: Parameters<typeof oreOf>[0], rest = {}) => arrivedWords(there, oreOf(got), oreOf(rest)).slice("📮 Ann's crate has arrived. Thank you for bringing it!".length);
    expect([said({ iron: 5 }), said({ iron: 4 }, { iron: 1 }), said({}, { iron: 3, ice: 2 })]).toEqual([
      ' You got 5 iron ore for that.',
      ' You got 4 iron ore for that. Your pack is full: 1 iron ore that you earned waits for you here, on the PACK page of your phone.',
      ' Your pack is full: 3 iron ore and 2 ice that you earned wait for you here, on the PACK page of your phone.']);
    expect(restWords(oreOf({ ice: 1 }))).toBe('1 ice that you earned waits for you here, on the PACK page of your phone.');
  });

  it('if it is for them, or theirs', () => {
    expect([sentWords(crate(label), 'bo-key'), sentWords(crate(going), 'bo-key'), sentWords(crate(there), 'bo-key'), sentWords(crate(there), 'ann-key')]).toEqual([
      '', '📮 Ann sends you a crate to Moon base: 30 iron ore.', '📮 Cy brought you a crate from Ann: 30 iron ore.', '📮 Cy brought your crate here: 30 iron ore.',
    ]);
    expect(sentWords(crate({ ...there, pays: oreOf({ iron: 5 }) }), 'ann-key')).toBe('📮 Cy brought your crate here: 30 iron ore. Cy got 5 iron ore out of it for that.');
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
    expect(freightWords({ kind: 'took', place: moon, who: cy }, 'ann-key')).toBe('📮 Cy took your crate for Moon base along.');
    expect(freightWords({ kind: 'there', place: moon, who: cy }, 'ann-key')).toBe('📮 Your crate is at Moon base: Cy brought it there.');
  });
});
