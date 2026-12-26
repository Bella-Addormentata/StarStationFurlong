/**
 * 📮 Freight: a crate that whose it is sends somewhere. It gets the name of a stop on it that a
 * ferry calls at, and anybody who goes there may take it along, on that ferry or some other way,
 * and set it down there. (A ferry stops only while somebody rides along, so there is always a
 * player to do it.) What is in it stays shut to who may not open it.
 *
 * It may pay: whoever takes it there gets some of what is in it, as much as its owner says, right
 * as they set it down. So nobody has to be there for it, and nobody owes anybody anything.
 *
 * It has arrived as soon as somebody sets it down in that station, whichever of its modules
 * that is: a ferry docks at another gate where its own is taken. From then on it is a crate like
 * any other that says who brought it. Those may still move it, as they set it down in a hurry,
 * and it is on its way again for as long as they have it.
 *
 * Where it goes and who brought it is on its label (crates.ts), and so goes wherever the crate
 * does. Who took it along is written down in the room that they took it from, for whose it is to
 * hear of, and so is that it arrived, by the next one who comes there and knows (freightHere.ts).
 *
 * Pure: no DOM, no docs. Pinned by freight.test.ts.
 */

import { cargoList } from './cargo';
import { mayOpen } from './crates';
import type { Crate, CrateLabel, Named, Place } from './crates';
import { leastOre, noOre, oreAndMore, oreTotal } from './ore';
import type { OreCount } from './ore';

/** Where it is on its way to, or null. */
export const goesTo = ({ to, came }: CrateLabel): Place | null => (to && !came ? to : null);

/** May the player with this key pick it up? Who may open it; anybody while it is on its way; and
 *  who brought it. */
export const mayCarry = (label: CrateLabel, key: string): boolean => mayOpen(label, key) || goesTo(label) !== null || label.came?.key === key;

/** What it says on it once whose it is sends it there, or, with null, no longer sends it. */
export function sent({ to: _to, came, pays, ...label }: CrateLabel, place: Place | null, at: number): CrateLabel {
  return place ? { ...label, to: { ...place, at }, ...(pays && !came && { pays }) } : label;
}

/** …and once they say what whoever takes it there gets, or, with null, that it pays nothing. */
export function priced({ pays: _pays, ...label }: CrateLabel, pays: OreCount | null): CrateLabel {
  return pays && goesTo(label) ? { ...label, pays } : label;
}
/** What that comes to: no more than there is in it by then. */
export const paysNow = ({ label, ore }: Pick<Crate, 'label' | 'ore'>): OreCount => (goesTo(label) && label.pays ? leastOre(label.pays, ore) : noOre());
/** …for the player with this key: nobody pays themselves. */
export const paysTo = (crate: Pick<Crate, 'label' | 'ore'>, key: string): OreCount => (crate.label.by.key === key ? noOre() : paysNow(crate));

/** …once this player has picked it up. If it had arrived, who may open it has got it; and if not
 *  those, it was who brought it, and has been paid. */
export function lifted(label: CrateLabel, key: string): CrateLabel {
  const { came, pays: _paid, ...going } = label;
  if (!came) return label;
  return mayOpen(label, key) ? sent(label, null, 0) : going;
}

/** …and once they have set it down where it goes, and it has paid them this. (Nobody has to tell the
 *  owner that they brought it themselves.) */
export function broughtBy({ pays: _pays, ...label }: CrateLabel, who: Named, paid: OreCount): CrateLabel {
  return who.key === label.by.key ? sent(label, null, 0) : { ...label, ...(oreTotal(paid) > 0 && { pays: paid }), came: who };
}

/** Is it the same crate on the same way there, wherever it is by now, and whatever it is called
 *  there? */
export const isSameTrip = (a: CrateLabel, b: CrateLabel): boolean => a.by.key === b.by.key && a.to !== undefined && a.to.at === b.to?.at;

// ── In words ─────────────────────────────────────────────────────────────────

/** What there is to know of that for whoever is at the crate; '' for one that nobody sends. */
export function goesWords(crate: Pick<Crate, 'label' | 'ore'>): string {
  const [{ to, came, pays = noOre() }, pay] = [crate.label, oreAndMore(paysNow(crate))];
  if (came) return `${came.name} brought it here${oreTotal(pays) > 0 ? `, and got ${oreAndMore(pays)} out of it for that` : ''}.`;
  return to ? `It goes to ${to.name}. Whoever ${pay ? `takes it there gets ${pay} out of it.` : 'goes there can take it along.'}` : '';
}

/** What a player hears of freight. */
export type FreightNews =
  /** The ship that they are in is where these are to go. */
  | { kind: 'here'; place: Place; crates: readonly Crate[] }
  /** Somebody took a crate of theirs along, or set it down where it goes. */
  | { kind: 'took' | 'there'; place: Place; who: Named };

export function freightWords(news: FreightNews, me: string): string {
  const { name } = news.place;
  if (news.kind !== 'here') return news.kind === 'took' ? `📮 ${news.who.name} took your crate for ${name} along.` : `📮 Your crate is at ${name}: ${news.who.name} brought it there.`;
  const [{ label: { by } }, ...more] = news.crates;
  const pays = news.crates.map((crate) => oreAndMore(paysTo(crate, me))).filter((pay) => pay !== '');
  return more.length > 0
    ? `📮 ${news.crates.length} crates in here are for this stop, ${name}. Take one along as you go out${pays.length > 0 ? `: ${pays.length === news.crates.length ? 'they all pay' : pays.length === 1 ? 'one of them pays' : `${pays.length} of them pay`} something` : ''}.`
    : `📮 ${by.key === me ? 'Your' : `${by.name}'s`} crate is for this stop, ${name}. Take it along as you go out${pays.length > 0 ? `, and you get ${pays[0]}` : ''}.`;
}

/** What whoever set it down where it goes is told: what they `got` for it, and what of that their
 *  pack had no room for. */
export function arrivedWords({ by }: CrateLabel, got = noOre(), rest = noOre()): string {
  const [has, waits] = [oreAndMore(got), oreTotal(rest) > 0 ? restWords(rest) : ''];
  return `📮 ${by.name}'s crate has arrived. Thank you for bringing it!${has ? ` You got ${has} for that.` : ''}${waits && ` Your pack is full: ${waits}`}`;
}
/** What still waits for a player where they earned it. */
export const restWords = (rest: OreCount): string => `${oreAndMore(rest)} that you earned ${oreTotal(rest) === 1 ? 'waits' : 'wait'} for you here, on the PACK page of your phone.`;

/** What a player is told of a crate that is for them, or their own, which somebody brought here,
 *  or that is on its way somewhere else; '' for any other. */
export function sentWords({ label, ore }: Pick<Crate, 'label' | 'ore'>, me: string): string {
  const { by, to, came, pays } = label;
  if (came) return `📮 ${came.name} brought ${by.key === me ? 'your crate here' : `you a crate from ${by.name}`}: ${cargoList(ore)}.${pays ? ` ${came.name} got ${oreAndMore(pays)} out of it for that.` : ''}`;
  return to ? `📮 ${by.name} sends you a crate to ${to.name}: ${cargoList(ore)}.` : '';
}
