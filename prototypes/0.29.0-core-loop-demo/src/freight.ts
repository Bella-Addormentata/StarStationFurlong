/**
 * 📮 Freight: a crate that whose it is sends somewhere, 🛢️ or a gas can. It gets the name of a
 * stop on it that a ferry calls at, and anybody who goes there may take it along, on that ferry
 * or some other way, and set it down there. 🤖 So do the loader robots at a gate, with a crate, for
 * the ferries that dock there (loaderDoc.ts). What is in it stays shut to who may not open it.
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
 * That it is over their pack knows (orePack.ts), as nothing on the crate says so any more once
 * somebody has it whom it is for.
 *
 * Pure: no DOM, no docs. Pinned by freight.test.ts.
 */

import { asNamed, boxOf, isCan, mayOpen, nameOf } from './crates';
import type { Crate, CrateLabel, Named, Place } from './crates';
import { contentsOf } from './gasCan';
import { leastOre, noOre, oreAndMore, oreTotal } from './ore';
import type { OreCount } from './ore';

/** Where it is on its way to, or null. */
export const goesTo = ({ to, came }: CrateLabel): Place | null => (to && !came ? to : null);

/** May the player with this key pick it up? Who may open it; anybody while it is on its way; and
 *  who brought it. */
export const mayCarry = (label: CrateLabel, key: string): boolean => mayOpen(label, key) || goesTo(label) !== null || label.came?.key === key;

/** What it says on it once whose it is sends it there, or, with null, no longer sends it. */
export function sent({ to: _to, came: _came, pays, paid: _paid, left: _left, ...label }: CrateLabel, place: Place | null, at: number): CrateLabel {
  return place ? { ...label, to: { ...place, at }, ...(pays && { pays }) } : label;
}

/** …and with this for whoever takes it there. */
export const priced = ({ pays: _pays, ...label }: CrateLabel, pays: OreCount): CrateLabel => (oreTotal(pays) > 0 ? { ...label, pays } : label);
/** What that comes to: no more than there is in it by then. (🛠️ Nothing comes out of a machine's box.) */
export const paysNow = ({ label, ore }: Pick<Crate, 'label' | 'ore'>): OreCount => (goesTo(label) && label.pays && !boxOf({ label, ore }) ? leastOre(label.pays, ore) : noOre());
/** …for the player with this key: nobody pays themselves. */
export const paysTo = (crate: Pick<Crate, 'label' | 'ore'>, key: string): OreCount => (crate.label.by.key === key ? noOre() : paysNow(crate));

/** …once this player has picked it up. If it had arrived, who may open it has got it; and if not
 *  those, it was who brought it, and it is on its way once more. (That pays nothing any more, but
 *  still says who got what.) 🧬 And it is no longer what somebody left where they beamed out. */
export function lifted({ left: _left, ...label }: CrateLabel, key: string): CrateLabel {
  const { to, came, paid, ...rest } = label;
  if (!to || !came) return label;
  return mayOpen(label, key) ? rest : { ...rest, to: { ...to, again: (to.again ?? 0) + 1 }, ...(paid && { paid }) };
}

/** …and once they have set it down where it goes, and got this out of it. */
export function broughtBy(label: CrateLabel, who: Named, ore: OreCount): CrateLabel {
  return { ...priced(label, noOre()), came: who, ...(oreTotal(ore) > 0 && { paid: { who, ore } }) };
}

/** Which way of whose crate this is, wherever that is by now, and whatever it is called there: a
 *  name for it, or '' for one that nobody sends. */
export const wayOf = ({ by, to }: CrateLabel): string => (to ? `${to.at} ${by.key}` : '');

/** A way that is over: who ended it, and how often it had left there again before. (Who saw it
 *  there knows nothing of one that has left once more since.) */
export interface Ended {
  who: Named;
  again: number;
}

/** What there is to keep of that, once this player has ended the way that it is on… */
export const endOf = (label: CrateLabel, who: Named): [string, Ended] => [wayOf(label), { who, again: label.to?.again ?? 0 }];

/** …and who it was, as far as this list of them goes; or null. */
export function whoEnded(label: CrateLabel, over: ReadonlyMap<string, Ended>): Named | null {
  const end = over.get(wayOf(label));
  return end && end.again >= (label.to?.again ?? 0) ? end.who : null;
}

/** One of them as it was stored, or null for anything else. */
export function asEnded(value: unknown): Ended | null {
  const { who, again } = (value ?? {}) as Partial<Record<keyof Ended, unknown>>;
  const named = asNamed(who);
  return named && Number.isSafeInteger(again) ? { who: named, again: again as number } : null;
}

// ── In words ─────────────────────────────────────────────────────────────────

/** Was it somebody else who brought it there? (Nobody has to be told that whose it is did.) */
export const isBrought = ({ by, came }: CrateLabel): boolean => came !== undefined && came.key !== by.key;

/** Who got what for bringing it, after what else there is to say of that; '' if nobody did. */
function paidWords({ came, paid }: CrateLabel): string {
  if (!paid) return '';
  const isThey = paid.who.key === came?.key;
  return ` ${isThey ? 'They' : paid.who.name} got ${oreAndMore(paid.ore)} out of it for ${isThey ? 'that' : `bringing it ${came ? 'here' : 'there'} before`}.`;
}

/** What there is to know of that for whoever is at the crate; '' for one that nobody sends. */
export function goesWords(crate: Pick<Crate, 'label' | 'ore'>): string {
  const { label } = crate;
  const [{ to, came }, pay] = [label, oreAndMore(paysNow(crate))];
  const says = came ? (isBrought(label) ? `${came.name} brought it here.` : '')
    : to ? `It goes to ${to.name}. Whoever ${pay ? `takes it there gets ${pay} out of it.` : 'goes there can take it along.'}` : '';
  return `${says}${paidWords(label)}`.trim();
}

/** What a player hears of freight. */
export type FreightNews =
  /** The ship that they are in is where these are to go. */
  | { kind: 'here'; place: Place; crates: readonly Crate[] }
  /** Somebody took a crate of theirs along, or set it down where it goes: the one with this id. */
  | { kind: 'took' | 'there'; id: string; place: Place; who: Named };

/** "crates", "gas cans", or both. */
export function namesOf(crates: ReadonlyArray<Pick<Crate, 'id'>>): string {
  const cans = crates.filter(({ id }) => isCan(id)).length;
  return cans === 0 ? 'crates' : cans === crates.length ? 'gas cans' : 'crates and gas cans';
}

export function freightWords(news: FreightNews, me: string): string {
  const { name } = news.place;
  if (news.kind !== 'here') return `📮 ${news.who.name} ${news.kind === 'took' ? `took your ${nameOf(news.id)} for ${name} along` : `brought your ${nameOf(news.id)} to ${name}`}.`;
  const [{ id, label: { by } }, ...more] = news.crates;
  const pays = news.crates.map((crate) => oreAndMore(paysTo(crate, me))).filter((pay) => pay !== '');
  return more.length > 0
    ? `📮 ${news.crates.length} ${namesOf(news.crates)} in here are for this stop, ${name}. Take one along as you go out${pays.length > 0 ? `: ${pays.length === news.crates.length ? 'they all pay' : pays.length === 1 ? 'one of them pays' : `${pays.length} of them pay`} something` : ''}.`
    : `📮 ${by.key === me ? 'Your' : `${by.name}'s`} ${nameOf(id)} is for this stop, ${name}. Take it along as you go out${pays.length > 0 ? `, and you get ${pays[0]}` : ''}.`;
}

/** What whoever set it down where it goes is told: what they `got` for it, and what of that their
 *  pack had no room for. */
export function arrivedWords({ id, label: { by } }: Pick<Crate, 'id' | 'label'>, got = noOre(), rest = noOre()): string {
  const [has, waits] = [oreAndMore(got), oreTotal(rest) > 0 ? restWords(rest) : ''];
  return `📮 ${by.name}'s ${nameOf(id)} has arrived. Thank you for bringing it!${has ? ` You got ${has} for that.` : ''}${waits && ` Your pack is full: ${waits}`}`;
}
/** What still waits for a player where they earned it. */
export const restWords = (rest: OreCount): string => `${oreAndMore(rest)} that you earned ${oreTotal(rest) === 1 ? 'waits' : 'wait'} for you here, on the PACK page of your phone.`;

/** What a player is told of a crate that is for them, or their own, which somebody brought here,
 *  or that is on its way somewhere else; '' for any other. */
export function sentWords(crate: Pick<Crate, 'id' | 'label' | 'ore'>, me: string): string {
  const [{ id, label }, has] = [crate, contentsOf(crate)];
  const { by, to, came } = label;
  if (came) return isBrought(label) ? `📮 ${came.name} brought ${by.key === me ? `your ${nameOf(id)} here` : `you a ${nameOf(id)} from ${by.name}`}: ${has}.${paidWords(label)}` : '';
  return to ? `📮 ${by.name} sends you a ${nameOf(id)} to ${to.name}: ${has}.` : '';
}
