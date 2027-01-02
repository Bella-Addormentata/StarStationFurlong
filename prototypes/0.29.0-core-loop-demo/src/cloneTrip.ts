/**
 * 🧬 The words around a beam from the day on that a clone takes anything (cloneCost.ts):
 * why there is none to be had, what was given for one, what stays behind, and which other vats
 * there are where the one at home isn't ready.
 *
 * Dorkmo (2026-12-26): "If home vat doesn't have enough resources, they can choose another
 * vat from their history that does have resources", "cloning should only be the player, they
 * cant transport the inventory they are carrying", and "if a station doesnt have a vat people
 * will have to travel there manually."
 *
 * Pure. main.ts asks the rooms (vatAsk.ts) and shows this. Pinned by cloneTrip.test.ts.
 */

import { armsWords } from './arms';
import { networkOfId } from './chiaNetwork';
import { amounts, clonesLack, readyWords, takesOf, type CloneStores, type CloneTerms } from './cloneCost';
import type { CloneTook } from './cloneHere';
import type { Things } from './leftBehind';
import { listed, orePiles, upper } from './ore';
import { NETWORK_FEE, coinsOf, whyWords, type PayReply } from './pay';
import type { Fee, Purchase } from './purchases';

/** What a beam to a module comes to, as far as it is known. */
export type VatAnswer = VatTerms | 'asking' | 'silent';
export interface VatTerms {
  terms: CloneTerms;
  stores: CloneStores;
  /** 🏷️ What the owner of the module asks of the player for it, beside what their station gives… */
  fee?: Fee;
  /** …or that in words, where no wallet on this computer can pay it. */
  unpayable?: string;
}

/** May the player go on such an answer? */
export const isReady = (answer: VatAnswer): boolean => typeof answer === 'object' && (answer.terms === 'free' || (answer.terms === 'paid' && answer.unpayable === undefined));

const OTHER_WAYS = 'by ship, by ferry or through a door';

/** Why there is no clone for the player there, or '' where there is one. `room`: its name, ''
 *  for one that isn't known. `late`: that is what was last heard, and there is no answer now. */
export function whyNoClone(answer: VatAnswer, room: string, late = false): string {
  const name = room || 'That module';
  if (answer === 'asking') return askingWords(room);
  const unheard = `${name} doesn't answer. Try again once a computer that has it is on.`;
  if (answer === 'silent' || answer.terms === 'unheard') return unheard;
  if (isReady(answer)) return '';
  const { terms, stores, unpayable } = answer;
  const says = terms === 'no vat' ? `${name} has no clone vat, so nobody can beam there. Go there ${OTHER_WAYS}.`
    : `${unpayable === undefined ? `${name} can't make a clone now: it needs ${amounts(clonesLack(stores))}` : `A clone in ${room || 'that module'} costs ${unpayable}, which no wallet on this computer can pay`}. You can still go there ${OTHER_WAYS}.`;
  return late ? `${says} That is what it said last, as it doesn't answer now.` : says;
}

/** While a room is asked for that. */
export const askingWords = (room: string): string => `Asking ${room || 'that module'} whether its clone vat is ready.`;

/** What the station gave for the player's clone, or '' for nothing. */
export function tookWords(took: CloneTook): string {
  if (took.full) return `Your clone took the water that this vat stood full of. The next one takes ${amounts(takesOf(took))}.`;
  const all = amounts(took);
  return all && `Your clone was made of ${all}, which this station gave.`;
}

/** What a trip home costs, for the page that asks before it. */
export const costWords = ({ terms, stores, fee }: VatTerms): string =>
  (terms !== 'paid' ? '' : ` ${stores.full > 0 ? 'The vat there stands full, so your clone takes nothing else.' : `The station there gives ${amounts(takesOf(stores))} for your clone.`}${feeWords(fee)}`);

// ── What the owner of a vat asks for it (purchases.ts) ───────────────────────

/** …for the page that asks before the trip, … */
export function feeWords(fee: Fee | undefined): string {
  if (!fee) return '';
  const { net, amount, owed } = fee;
  const before = owed > 0 ? `: ${coinsOf(owed, net)} of that is for one before, whose payment never arrived` : '';
  return ` Its owner asks ${coinsOf(amount, net)} for it${before}. Your wallet pays that once you are there, and about ${coinsOf(NETWORK_FEE, net)} to the network. Only the owner can give it back.`;
}

/** …where that is more than what the player said yes to, … */
export const dearerWords = ({ net, amount }: Fee, room: string): string => `A clone in ${room || 'that module'} costs ${coinsOf(amount, net)} now, so you stay here, and nothing was paid. Ask again to go at that price.`;

/** …while their wallet signs the payment, … */
export const signsWords = ({ net, amount }: Fee, room: string): string => `Your wallet signs a payment of ${coinsOf(amount, net)} for a clone in ${room || 'that module'}.`;

/** …where it can't, … */
export const unpaidWords = ({ net, amount }: Fee, room: string, why: PayReply): string => `A clone in ${room || 'that module'} costs ${coinsOf(amount, net)}. ${whyWords(why, net)}`;

/** …as they come out of the vat, … */
export const paysWords = (bought: Purchase): string => `You pay ${paidOf(bought)} for your clone.`;

/** …and where that never arrived. */
export const missedWords = (bought: Purchase, room: string): string =>
  `Your payment of ${paidOf(bought)} for a clone in ${room || 'a module without a name'} never arrived. Your next one there costs that much more.`;

const paidOf = ({ amount, net }: Purchase): string => coinsOf(amount, networkOfId(net)!);

// ── What stays behind (leftBehind.ts) ────────────────────────────────────────

/** "12 ice", "a sofa" and so on, 🧵 and "your clothes". */
const partsOf = ({ ore, held, clothes }: Things): string[] => [...orePiles(ore), ...held.map(armsWords), ...(clothes ? [CLOTHES] : [])];
const CLOTHES = 'your clothes';
const isOne = (parts: readonly string[]): boolean => parts.length === 1 && parts[0] !== CLOTHES;
/** "12 ice and a sofa stay here", with a `verb` for one thing, and another for more. */
function thingsSay(things: Things, one: string, more: string, rest: string): string {
  const parts = partsOf(things);
  return parts.length === 0 ? '' : `${upper(listed(parts))} ${isOne(parts) ? one : more} ${rest}.`;
}

/** What the player hears of that before they beam out, or '' where they carry nothing… */
export const staysHere = (things: Things): string => thingsSay(things, 'stays', 'stay', 'here until you come back');
/** …before the game starts somewhere else than in the room that they were in… */
export const staysThere = (things: Things, room: string): string => thingsSay(things, 'stays', 'stay', `in ${room || 'the room you were last in'} until you are there again`);
/** …after that… */
export const stayedThere = (things: Things, room: string): string => thingsSay(things, 'stayed', 'stayed', `in ${room || 'the module that you left'} until you are there again`);
/** …as they are elsewhere… */
export const waitsThere = (things: Things, room: string): string => thingsSay(things, 'waits', 'wait', `for you in ${room || 'a module without a name'}`);
/** …and as they come back. */
export function waitsHere(things: Things): string {
  const parts = partsOf(things);
  return `You left ${listed(parts)} here. Take ${isOne(parts) ? 'it' : 'them'} back on the PACK page of your phone.`;
}

// ── The other vats ───────────────────────────────────────────────────────────

/** A module whose vat the player may go to, with the way in where it is known. */
export interface VatToOffer {
  roomId: string;
  name: string;
  pass: string | null;
}

/** So many of them are asked, and shown. */
export const MOST_OFFERED = 8;

/** The vats to choose from: the ones that the player `used`, the latest first, then the ones
 *  they `picked` to wake up in, then the `rooms` they have a pass to that have one. Each once,
 *  and none that `isOut`: the room they are in, their home, or one that is gone. */
export function vatsToOffer(used: readonly VatToOffer[], picked: readonly VatToOffer[], rooms: readonly VatToOffer[], isOut: (roomId: string) => boolean): VatToOffer[] {
  const all = new Map<string, VatToOffer>();
  for (const { roomId, name, pass } of [...used, ...picked, ...rooms]) {
    if (isOut(roomId)) continue;
    const was = all.get(roomId);
    all.set(roomId, { roomId, name: was?.name || name, pass: was?.pass ?? pass });
  }
  return [...all.values()].slice(0, MOST_OFFERED);
}

/** What the list says of one. */
export function offerLine(answer: VatAnswer): string {
  if (answer === 'asking') return 'Asking…';
  if (answer === 'silent' || answer.terms === 'unheard') return 'Not answering';
  if (answer.terms === 'free') return 'Free, as you were there just now';
  if (answer.unpayable !== undefined) return `Costs ${answer.unpayable}, which you can't pay`;
  return `${readyWords(answer.stores)}${answer.terms === 'paid' && answer.fee ? `, at ${coinsOf(answer.fee.amount, answer.fee.net)}` : ''}`;
}
