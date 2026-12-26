/**
 * 📮 Freight: a crate that whose it is sends somewhere. It gets the name of a stop on it that a
 * ferry calls at, and anybody who goes there may take it along, on that ferry or some other way,
 * and set it down there. (A ferry stops only while somebody rides along, so there is always a
 * player to do it.) What is in it stays shut to who may not open it.
 *
 * It has arrived as soon as somebody sets it down in that station, whichever of its modules
 * that is: a ferry docks at another gate where its own is taken. From then on it is a crate like
 * any other that says who brought it. Those may still move it, as they set it down in a hurry,
 * and it is on its way again for as long as they have it.
 *
 * Where it goes and who brought it is on its label (crates.ts), and so goes wherever the crate
 * does. Who took it along is written down in the room that they took it from, for whose it is to
 * hear of, and so is that it arrived, by the next one who comes there and knows (freightHere.ts).
 * That it is over their pack knows (orePack.ts), as nothing on the crate says so any more once
 * somebody has it whom it is for.
 *
 * Pure: no DOM, no docs. Pinned by freight.test.ts.
 */

import { cargoList } from './cargo';
import { mayOpen } from './crates';
import type { Crate, CrateLabel, Named, Place } from './crates';

/** Where it is on its way to, or null. */
export const goesTo = ({ to, came }: CrateLabel): Place | null => (to && !came ? to : null);

/** May the player with this key pick it up? Who may open it; anybody while it is on its way; and
 *  who brought it. */
export const mayCarry = (label: CrateLabel, key: string): boolean => mayOpen(label, key) || goesTo(label) !== null || label.came?.key === key;

/** What it says on it once whose it is sends it there, or, with null, no longer sends it. */
export function sent({ to: _to, came: _came, ...label }: CrateLabel, place: Place | null, at: number): CrateLabel {
  return place ? { ...label, to: { ...place, at } } : label;
}

/** …once this player has picked it up. If it had arrived, who may open it has got it; and if not
 *  those, it was who brought it. */
export function lifted(label: CrateLabel, key: string): CrateLabel {
  const { came, ...going } = label;
  return came && mayOpen(label, key) ? sent(label, null, 0) : going;
}

/** …and once they have set it down, there or elsewhere. */
export const setDownBy = (label: CrateLabel, who: Named, isThere: (place: Place) => boolean): CrateLabel => (label.to && isThere(label.to) ? { ...label, came: who } : label);

/** Which way of whose crate this is, wherever that is by now, and whatever it is called there: a
 *  name for it, or '' for one that nobody sends. */
export const wayOf = ({ by, to }: CrateLabel): string => (to ? `${to.at} ${by.key}` : '');

// ── In words ─────────────────────────────────────────────────────────────────

/** Was it somebody else who brought it there? (Nobody has to be told that whose it is did.) */
export const isBrought = ({ by, came }: CrateLabel): boolean => came !== undefined && came.key !== by.key;

/** What there is to know of that for whoever is at the crate; '' for one that nobody sends. */
export function goesWords(label: CrateLabel): string {
  const { to, came } = label;
  if (came) return isBrought(label) ? `${came.name} brought it here.` : '';
  return to ? `It goes to ${to.name}. Whoever goes there can take it along.` : '';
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
  return more.length > 0
    ? `📮 ${news.crates.length} crates in here are for this stop, ${name}. Take one along as you go out.`
    : `📮 ${by.key === me ? 'Your' : `${by.name}'s`} crate is for this stop, ${name}. Take it along as you go out.`;
}

/** What whoever set it down where it goes is told. */
export const arrivedWords = ({ by }: CrateLabel): string => `📮 ${by.name}'s crate has arrived. Thank you for bringing it!`;

/** What a player is told of a crate that is for them, or their own, which somebody brought here,
 *  or that is on its way somewhere else; '' for any other. */
export function sentWords({ label, ore }: Pick<Crate, 'label' | 'ore'>, me: string): string {
  const { by, to, came } = label;
  if (came) return isBrought(label) ? `📮 ${came.name} brought ${by.key === me ? 'your crate here' : `you a crate from ${by.name}`}: ${cargoList(ore)}.` : '';
  return to ? `📮 ${by.name} sends you a crate to ${to.name}: ${cargoList(ore)}.` : '';
}
