/**
 * 🎁 A sack in words. One player gives another something in it, and it waits there until they
 * take it (sacksHere.ts): what is written on it (sackBuild.ts), what it is called on the PACK
 * page (packApp.ts), and what the two of them are told.
 *
 * Pure. Pinned by sacks.test.ts.
 */

import { cargoList } from './cargo';
import type { Cargo } from './cargo';
import { isPlane, isSack, nameOf } from './crates';
import type { Crate, CrateLabel, Named } from './crates';
import { listed, oreTotal } from './ore';

/** Who it is for. (Null if what is written on it makes no sense.) */
export const forWhom = ({ opens }: CrateLabel): Named | null => (opens === 'all' ? null : opens[0] ?? null);
const theirName = (label: CrateLabel): string => forWhom(label)?.name ?? 'nobody';

/** What is written on it, in two lines. */
export const sackBand = (label: CrateLabel): [string, string] => [theirName(label).toUpperCase(), `FROM ${label.by.name.toUpperCase()}`];

/** "YOUR SACK FOR BO", or "ANN’S SACK FOR YOU". */
export function sackTitle(label: CrateLabel, me: string): string {
  const [whose, whom] = [label.by.key === me ? 'YOUR' : `${label.by.name.toUpperCase()}’S`, forWhom(label)?.key === me ? 'YOU' : theirName(label).toUpperCase()];
  return `${whose} SACK FOR ${whom}`;
}

/** Whose a crate or a sack is: "Ann's crate", "Ann's gas can", "Ann's sack for Bo". */
export const whoseWords = ({ id, label }: Pick<Crate, 'id' | 'label'>): string => `${label.by.name}'s ${nameOf(id)}${isSack(id) && !isPlane(id) ? ` for ${theirName(label)}` : ''}`;

/** To anybody else who wants what is in it. */
export const notForYou = (label: CrateLabel): string => `🎁 This sack is for ${theirName(label)}, from ${label.by.name}.`;

/** What a player is told of sacks that others put down for them. */
export function givenToYou(sacks: readonly Crate[]): string {
  const [{ label: { by }, ore }] = sacks;
  return sacks.length > 1
    ? `🎁 ${sacks.length} sacks here have your name on them. Click one to take what is in it.`
    : `🎁 ${by.name} has something for you: ${cargoList(ore)}. Click the sack with your name on it to take it.`;
}

/** What a player has out of a sack now, and what stays in there for want of room in their
 *  pack. `mine`: it was theirs, and they took that back. */
export function tookWords({ took, rest }: { took: Cargo; rest: Cargo }, { by }: CrateLabel, mine: boolean): string {
  const stays = oreTotal(rest) > 0 ? `Your pack is full, so ${cargoList(rest)} stay in the sack.` : '';
  if (oreTotal(took) === 0) return stays || 'There is nothing in it any more.';
  return [mine ? `🎁 You took ${cargoList(took)} back.` : `🎁 You have ${cargoList(took)} from ${by.name}.`, stays].filter(Boolean).join(' ');
}

/** What a player is told once their friends took all that they gave them. */
export const takenWords = (friends: readonly Named[]): string => `🎁 ${listed(friends.map(({ name }) => name))} took what you gave them.`;
