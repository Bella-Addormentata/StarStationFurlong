/**
 * 🤝 What a player does to swap something with another who is in this room (swaps.ts): lays out a
 * mat for the two of them, puts some of the ore and ice in their pack on their side of it, takes
 * it back, and says OK to what lies there.
 *
 * As far as the records go each side is a crate (cratesHere.ts): what is put there or comes from
 * there is written in the player's pack first, and the room follows. It is there whether the mat
 * is or not. As the swap is made nothing moves at all: what lies on either side is the other's
 * from then on. The game in which they said OK puts it into their pack as it hears of the swap,
 * as much as there is room for, and they take the rest themselves. The pack has the swap down
 * along with that: whoever is cut off right then tells the room of both on their next visit.
 *
 * A swap is only made while both are in the room, and see each other there. If the one who
 * decides has gone, the other's OK is off as soon as they take it back.
 *
 * Pinned by swapsHere.test.ts, and with several games by swapsRandom.test.ts.
 */

import { CRATE_LIMIT, isSwap } from './crates';
import type { CrateCount, Named } from './crates';
import { atOnce, countBy, crateOf, crates, cratesVisit, standOn, writeCrate } from './cratesDoc';
import { inTurn, me, thatFits, whereToStand, writeMove } from './cratesHere';
import type { AtCrate, FindSpot, Moved, NotOut, OutOf } from './cratesHere';
import { roomStateHere } from './croupier';
import { deleteFurnitureItem, readAllFurniture, writeFurnitureItem } from './furnitureDoc';
import { getIdentityPub } from './keypair';
import { buildRoomId } from './moduleBuildDoc';
import { lessOre, moreOre, noOre, oreList, oreTotal } from './ore';
import type { OreCount, OreKind } from './ore';
import { cratedAll, keepPack, packRoom, readPack } from './orePack';
import { canSwap, decided, isBound, isOk, otherSide, sameSides, shared, sideFor, sidesOf, swapIds } from './swaps';
import type { Deal, Offer, Said, Shared, Side, Sides } from './swaps';
import { dealAt, noteMade, noteOff, noteSaid, saidAt } from './swapsDoc';

/** What there is between the player and somebody else, as this room has it. */
export interface Swap extends Offer {
  mat: string;
  /** What either side is called (crates.ts). */
  on: Record<Side, string>;
  /** Is the mat out? */
  out: boolean;
  other: Named;
  /** Which side is the player's. */
  side: Side;
  deal: Deal;
  said: Partial<Record<Side, Said>>;
  /** What lies there to be swapped… */
  lie: Sides;
  /** …and what is the other's already, and waits for them on either side. */
  waits: Sides;
  /** What the player had twice, at two computers that had not heard of each other: this goes off
   *  what they put down next, and this off what they get. */
  owes: { put: OreCount; get: OreCount };
  /** Who says OK to what lies there now. */
  ok: Record<Side, boolean>;
  /** The player can't touch their side for now: they said OK, and it is for the other's game to
   *  say what comes of it. `asked`: they have taken it back, and wait to hear of that. */
  bound: boolean;
  asked: boolean;
}

export function swapWith(other: Named): Swap {
  const own = getIdentityPub();
  const side = sideFor(own, other.key);
  const { mat, ...on } = swapIds(buildRoomId(), own, other.key);
  const { are, said, ...offer } = whatIsOn(mat, on, side === 'a' ? { a: own, b: other.key } : { a: other.key, b: own });
  // (Whoever decides does so at the computer where they said OK. At another they have not.)
  if (side === 'a' && !isFromHere(said.a)) delete said.a;
  const bound = side === 'b' && isBound(said.b, offer.deal);
  return {
    mat, on, out: readAllFurniture().has(mat), other, side, said, ...offer, waits: { a: are.a.theirs, b: are.b.theirs },
    owes: { put: are[side].back, get: are[otherSide(side)].twice }, ok: whoSaysOk(said, offer), bound, asked: bound && said.b!.to === null,
  };
}
const isFromHere = (said: Said | undefined): boolean => said?.pack === cratedAll().pack;
const whoSaysOk = ({ a, b }: Swap['said'], offer: Offer): Swap['ok'] => ({ a: isOk(a, offer), b: isOk(b, offer) });

/** What there is on either side of a mat between the players with these `keys`, and what they
 *  said last. */
function whatIsOn(mat: string, on: Record<Side, string>, keys: Record<Side, string>): Offer & Pick<Swap, 'deal' | 'said'> & { are: Record<Side, Shared> } {
  const deal = dealAt(mat);
  const by = (side: Side, whose: Side): CrateCount => countBy(on[side], (key) => key === keys[whose]);
  const own = { a: by('a', 'a'), b: by('b', 'b') };
  const [a, b] = (['a', 'b'] as const).map((side) => shared(own[side], deal.gave[side], by(side, otherSide(side)).out));
  const put = oreTotal(own.a.in) + oreTotal(own.b.in);
  return { deal, lie: { a: a.lies, b: b.lies }, put, said: { a: saidAt(mat, 'a'), b: saidAt(mat, 'b') }, are: { a, b } };
}

/** What everybody sees of a mat: whose sides they are, all that is on them, and who says OK. Null
 *  if nothing says whose it is. */
export function onMat(mat: string): { of: Record<Side, Named>; ore: Sides; ok: Record<Side, boolean> } | null {
  const on = sidesOf(mat);
  const [a, b] = [crateOf(on.a), crateOf(on.b)];
  if (!a || !b) return null;
  const of = { a: a.label.by, b: b.label.by };
  const { said, ...offer } = whatIsOn(mat, on, { a: of.a.key, b: of.b.key });
  return { of, ore: { a: a.ore, b: b.ore }, ok: whoSaysOk(said, offer) };
}

/** What a player hears who has cleared a mat away: whose it was, and all that lies there. */
export function matAwayWords(mat: string): string {
  const on = onMat(mat);
  const all = on ? moreOre(on.ore.a, on.ore.b) : noOre();
  if (!on || oreTotal(all) === 0) return 'The empty mat is gone.';
  const { a, b } = on.of;
  const other = [a, b].find(({ key }) => key !== getIdentityPub())!;
  const [whose, phone] = [a, b].some(({ key }) => key === getIdentityPub()) ? [`your mat with ${other.name}`, 'your phone, or theirs'] : [`the mat of ${a.name} and ${b.name}`, 'their phones'];
  return `Rolled up ${whose}, with ${oreList(all)} on it. It comes out again from the PACK page of ${phone}.`;
}

/** All that there is between the player and others here. */
export function swaps(): Swap[] {
  return crates().flatMap(({ id, label: { opens } }) => {
    const swap = isSwap(id) && opens !== 'all' && opens[0] ? swapWith(opens[0]) : null;
    return swap?.on[swap.side] === id ? [swap] : [];
  });
}

/** Lay out the mat for the two, if it isn't. What it is called, or why it isn't out. */
export function layOut(other: Named, find: FindSpot, now = Date.now()): { mat: string } | NotOut {
  const { mat, on, out, side } = swapWith(other);
  if (out) return { mat };
  const item = whereToStand(mat, find);
  if (typeof item === 'string') return item;
  atOnce(() => {
    const label = (one: Side, by: Named, opens: Named): void => writeCrate(on[one], { by, at: now, opens: [opens] });
    label(side, me(), other);
    label(otherSide(side), other, me());
    writeFurnitureItem(item);
  });
  seenOut().add(mat);
  return { mat };
}

/** How many units of a kind the player can put on their side… (What makes up for some that they
 *  took back though they were given takes no room there, nor aboard the ship.) */
export function puttable({ out, bound, on, side, lie, waits, owes }: Swap, kind: OreKind, left: AtCrate['left']): number {
  if (!out || bound || !crateOf(on[side])) return 0;
  const room = Math.max(0, Math.min(CRATE_LIMIT - oreTotal(lie[side]) - oreTotal(waits[side]), left()));
  return Math.min(readPack()[kind], owes.put[kind] + room);
}
/** …and take back from there. */
export const takeable = ({ bound, side, lie }: Swap, kind: OreKind): number => (bound ? 0 : Math.min(lie[side][kind], packRoom()));

/** Do that, `most` at most, with as many as that is by the time it is this tab's turn at the
 *  pack. `still`: does the player want it even then? */
export async function movePart(other: Named, way: 'in' | 'out', kind: OreKind, most: number, left: AtCrate['left'], still = (): boolean => true): Promise<Moved> {
  return inTurn((): Moved => {
    const swap = swapWith(other);
    const units = still() ? Math.min(way === 'in' ? puttable(swap, kind, left) : takeable(swap, kind), most) : 0;
    if (units < 1) return 0;
    const also = (): void => {
      standOn(swap.mat);
      // (Whoever says OK, and then puts something else there, knows that it is off.)
      if (swap.side === 'a' && swap.said.a) noteSaid(swap.mat, 'a', null);
    };
    return writeMove(crateOf(swap.on[swap.side])!, way, { ...noOre(), [kind]: units }, { also }) ? units : 'unsaved';
  });
}

/** Say OK to what the player saw there, in the round that was on then. False if anything has
 *  changed there since, or they have said so already. */
export async function sayOk(other: Named, saw: Offer, still = (): boolean => true): Promise<boolean | 'coming' | 'unsaved'> {
  return inTurn(() => {
    const { mat, side, deal: { n }, lie, put, bound } = swapWith(other);
    if (!still() || bound || n !== saw.deal.n || put !== saw.put || !sameSides(lie, saw.lie) || !canSwap(lie)) return false;
    const pack = keepPack();
    if (!pack) return 'unsaved';
    noteSaid(mat, side, { n, to: lie, put, pack });
    return true;
  });
}

/** Take that back. Whoever decides has done so with that, and the other has asked for it. */
export async function takeOkBack(other: Named): Promise<void> {
  await inTurn(() => {
    const { mat, side, said, bound } = swapWith(other);
    if (side === 'a') noteSaid(mat, 'a', null);
    else if (bound) noteSaid(mat, 'b', { ...said.b!, to: null });
  });
}

/** Take what is the player's by now and still waits there, as much as fits into the pack. */
export async function takeWaiting(other: Named, still = (): boolean => true): Promise<OutOf | 'coming' | 'unsaved'> {
  return inTurn(() => (still() ? takeTheirs(other) ?? 'unsaved' : { took: noOre(), rest: noOre() }));
}
function takeTheirs(other: Named): OutOf | null {
  const { on, side, deal: { made }, waits } = swapWith(other);
  const [crate, all] = [crateOf(on[otherSide(side)]), waits[otherSide(side)]];
  const took = crate ? thatFits(all, packRoom()) : noOre();
  if (!crate || oreTotal(took) === 0) return { took, rest: all };
  return writeMove(crate, 'out', took, { along: { made: made.at(-1) } }) ? { took, rest: lessOre(all, took) } : null;
}

/** What the player hears of: that somebody wants to swap something with them; that their OK is
 *  off, as the other has changed something; that the swap is done, what they `gave` for what
 *  they `got`, and the `rest` of that which there was no room for; or, as they come back, that
 *  this still waits there. */
export type SwapNews = { other: Named } & ({ is: 'wants' } | { is: 'off' } | { is: 'done'; gave: OreCount; got: OreCount; rest: OreCount } | { is: 'waits'; rest: OreCount });

/** What the game knows of who is where. */
export interface Around {
  /** Is this player in the room? */
  isHere(key: string): boolean;
  /** Do the others see this player here, too, and will for a while yet? They don't once the
   *  game is in the background. */
  amHere(): boolean;
  /** Is either of the two at this mat, or right beside it? */
  isAt(mat: string, other: Named): boolean;
}

/** What there is for this game to do about one: to decide, or to let the player go themselves if
 *  they asked for it and the one who decides has left; as their OK is over to take that off, with
 *  what came of it; or to roll up a mat that nobody has any use of. */
function next(swap: Swap, { isHere, amHere, isAt }: Around): 'swap' | 'let go' | 'over' | 'roll up' | null {
  const { mat, out, other, side, deal, said, lie, waits, asked } = swap;
  const what = side === 'a' ? decided(swap, said) : asked && !isHere(other.key) ? 'let go' : null;
  if (what === 'let go' || (what === 'swap' && isHere(other.key) && amHere())) return what;
  const own = said[side];
  // (At another computer they may still be about to take what they got.)
  if (own && isFromHere(own) && (own.n < deal.n || (side === 'a' && !isOk(own, swap)))) return 'over';
  return out && [lie, waits].every(({ a, b }) => oreTotal(a) + oreTotal(b) === 0) && !isAt(mat, other) ? 'roll up' : null;
}

/** Looked at once a second (main.ts tendBuilds), and whenever either of two says something. */
export async function tendSwaps(around: Around): Promise<SwapNews[]> {
  if (!roomStateHere()) return [];
  const news = swaps().some((swap) => next(swap, around)) ? await inTurn(() => swaps().flatMap(({ other }) => tend(other, around))) : [];
  return news === 'coming' ? [] : [...news, ...noticed(news)];
}

/** Do what there is to do about one, and what comes of that right away: whoever has made the swap
 *  takes what they got. (The rest is done at the next look.) */
function tend(other: Named, around: Around): SwapNews[] {
  const news: SwapNews[] = [];
  for (let step = 0; step < 2; step++) {
    const swap = swapWith(other);
    const { mat, side, deal, said, lie, waits } = swap;
    const what = next(swap, around);
    if (what === 'roll up') deleteFurnitureItem(mat);
    else if (what === 'swap') noteMade(mat, { n: deal.n, ...lie, before: deal.gave });
    else if (what === 'let go') {
      atOnce(() => {
        noteOff(mat, deal.n);
        // (The OK of the one who decides goes on, whatever the other's was to.)
        if (side === 'a' && said.a) noteSaid(mat, 'a', { ...said.a, n: deal.n + 1 });
      });
    } else if (what === 'over') {
      const { n, to } = said[side]!;
      noteSaid(mat, side, null);
      const made = deal.made.find((round) => round.n === n);
      if (made) news.push({ other, is: 'done', gave: made[side], got: made[otherSide(side)], rest: (takeTheirs(other) ?? { rest: waits[otherSide(side)] }).rest });
      else if (to) news.push({ other, is: 'off' });
    }
  }
  return news;
}

/** The mats that were out at the last look, on which visit. */
let last = { visit: -1, out: new Set<string>() };
const seenOut = (): Set<string> => (last.visit === cratesVisit() ? last.out : (last = { visit: cratesVisit(), out: new Set() }).out);

function noticed(news: readonly SwapNews[]): SwapNews[] {
  const first = last.visit !== cratesVisit();
  const [before, now] = [new Set(seenOut()), swaps()];
  last.out = new Set(now.filter(({ out }) => out).map(({ mat }) => mat));
  return now.flatMap(({ mat, out, other, side, lie, waits }): SwapNews[] => {
    const [rest, theirs] = [waits[otherSide(side)], lie[otherSide(side)]];
    if (news.some((one) => one.other.key === other.key)) return [];
    if (first && oreTotal(rest) > 0) return [{ other, is: 'waits', rest }];
    return out && !before.has(mat) && (!first || oreTotal(theirs) > 0) ? [{ other, is: 'wants' }] : [];
  });
}
